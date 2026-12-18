// Épica #14712 (ADR-0060 + delta D1/D7) — outbox: encolar (una pendiente viva por trámite+compañía) y tomar con
// FOR UPDATE SKIP LOCKED + arrendamiento. Solo referencias: la config, los soportes y los correos se re-resuelven
// al enviar. La toma exige la config ABIERTA de la compañía en `activa | en_prueba` (pausada no se toma).
import { sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { ARRENDAMIENTO_ENVIO_SOPORTES_MIN, LOTE_ENVIO_SOPORTES } from './flito-envio-soportes.tipos.js';
import { filasDe } from './flito-envio-soportes.elegibilidad.js';
import { motorEnvioHabilitado } from './flito-envio-soportes.ajustes.js';

export type OrigenColaEnvio = 'automatico' | 'manual' | 'reenvio';

export interface FilaOutboxTomada {
  id: string;
  tramiteId: string;
  companiaId: number;
  origenCola: OrigenColaEnvio;
  firmaSoportes: string;
  intentos: number;
  version: number;
  solicitadoPorId: number | null;
  tiposSoporte: string[] | null;
  destinatariosOverride: { para: string[]; cc: string[] } | null;
  tramitesAgrupados: string[] | null;
}

export interface EntradaEncolar {
  tramiteId: string;
  companiaId: number;
  firmaSoportes: string;
  origenCola: OrigenColaEnvio;
  solicitadoPorId?: number | null;
  ahora?: Date;
  tiposSoporte?: readonly string[] | null;
  destinatariosOverride?: { para: string[]; cc: string[] } | null;
  tramitesAgrupados?: readonly string[] | null;
}

/** Sentencia de encolado: el índice parcial `uq_flito_envio_soportes_outbox_pendiente` hace el no-op. */
export function sentenciaEncolar(e: EntradaEncolar & { promoverAutomatica?: boolean }) {
  const ahora = (e.ahora ?? new Date()).toISOString();
  // sql.param + ::text[]/::uuid[]: drizzle expande un array JS suelto a ($1,$2) (record) y PG
  // responde 500 «cannot cast type record to text[]» — mismo anti-patrón que siigo facturación.
  const tipos = e.tiposSoporte == null
    ? sql`NULL`
    : sql`${sql.param([...e.tiposSoporte])}::text[]`;
  const agrupados = e.tramitesAgrupados == null
    ? sql`NULL`
    : sql`${sql.param([...e.tramitesAgrupados])}::uuid[]`;
  const override = e.destinatariosOverride
    ? sql`${JSON.stringify(e.destinatariosOverride)}::jsonb`
    : sql`NULL`;
  return sql`
    INSERT INTO flito_envio_soportes_outbox (
      tramite_id, compania_id, estado, origen_cola, firma_soportes, proximo_intento_en, solicitado_por_id,
      tipos_soporte, destinatarios_override, tramites_agrupados, created_at, updated_at
    ) VALUES (
      ${e.tramiteId}::uuid, ${e.companiaId}, 'pendiente', ${e.origenCola}, ${e.firmaSoportes},
      ${ahora}::timestamptz, ${e.solicitadoPorId ?? null},
      ${tipos}, ${override}, ${agrupados}, ${ahora}::timestamptz, ${ahora}::timestamptz
    )
    ${e.promoverAutomatica
      ? sql`ON CONFLICT (tramite_id, compania_id) WHERE estado = 'pendiente' DO UPDATE
      SET origen_cola = EXCLUDED.origen_cola, solicitado_por_id = EXCLUDED.solicitado_por_id,
          proximo_intento_en = EXCLUDED.proximo_intento_en, updated_at = EXCLUDED.updated_at
      WHERE flito_envio_soportes_outbox.origen_cola = 'automatico'`
      : sql`ON CONFLICT (tramite_id, compania_id) WHERE estado = 'pendiente' DO NOTHING`}
    RETURNING id`;
}

export async function encolarEnvioSoportes(e: EntradaEncolar): Promise<{ insertado: boolean; id: string | null }> {
  // Con el motor APAGADO la toma excluye las `automatico` (ver `tomarLoteEnvioSoportes`): una acción manual o un reenvío
  // sobre un trámite con una automática pendiente la PROMUEVE a su origen y la deja vencida ya, aunque esperara un
  // reintento (si no, quedaría absorbida: la toma apagada ignora las automáticas). El latido apagado no encola pero sí
  // drena, así que lo promovido (y los reintentos de lo manual) sale en el siguiente latido.
  // Una pendiente manual/reenvío previa sigue siendo `ya_en_cola`. Con el motor encendido todo queda como antes.
  const promoverAutomatica = e.origenCola !== 'automatico' && !(await motorEnvioHabilitado());
  const filas = filasDe(await db.execute(sentenciaEncolar({ ...e, promoverAutomatica })));
  return filas.length === 0 ? { insertado: false, id: null } : { insertado: true, id: String(filas[0].id) };
}

/** Toma: CTE FOR UPDATE SKIP LOCKED + arrendamiento; `version` sube para invalidar a un tomador vencido. */
export function sentenciaTomaEnvioSoportes(entrada: {
  limite: number; tomadoPor: string; ahora: Date; incluirAutomaticos?: boolean;
}) {
  const ahora = entrada.ahora.toISOString();
  const corte = new Date(entrada.ahora.getTime() - ARRENDAMIENTO_ENVIO_SOPORTES_MIN * 60_000).toISOString();
  return sql`
    WITH candidatas AS (
      SELECT o.id
        FROM flito_envio_soportes_outbox o
        JOIN flito_envio_soportes_config c
          ON c.compania_id = o.compania_id AND c.vigente_hasta IS NULL AND c.estado IN ('activa','en_prueba')
       WHERE o.estado = 'pendiente'
         AND o.proximo_intento_en <= ${ahora}::timestamptz
         AND (o.tomado_en IS NULL OR o.tomado_en < ${corte}::timestamptz)
         AND (${entrada.incluirAutomaticos ?? true} OR o.origen_cola <> 'automatico')
       ORDER BY o.proximo_intento_en, o.created_at
       LIMIT ${entrada.limite}
       FOR UPDATE OF o SKIP LOCKED
    )
    UPDATE flito_envio_soportes_outbox x
       SET tomado_por = ${entrada.tomadoPor},
           tomado_en = ${ahora}::timestamptz,
           version = x.version + 1,
           updated_at = ${ahora}::timestamptz
      FROM candidatas k
     WHERE x.id = k.id
    RETURNING x.id, x.tramite_id, x.compania_id, x.origen_cola, x.firma_soportes, x.intentos, x.version,
              x.solicitado_por_id, x.tipos_soporte, x.destinatarios_override, x.tramites_agrupados`;
}

/** ¿Hay una pendiente para este trámite (fila propia o agrupada)? */
export async function hayPendienteEnvioSoportes(tramiteId: string, companiaId: number): Promise<boolean> {
  const [f] = filasDe(await db.execute(sql`
    SELECT 1 AS si FROM flito_envio_soportes_outbox
     WHERE compania_id = ${companiaId} AND estado = 'pendiente'
       AND (tramite_id = ${tramiteId}::uuid OR ${tramiteId}::uuid = ANY(COALESCE(tramites_agrupados, ARRAY[]::uuid[])))
     LIMIT 1`));
  return Boolean(f);
}

export async function tomarLoteEnvioSoportes(entrada: {
  tomadoPor: string; limite?: number; ahora?: Date; incluirAutomaticos?: boolean;
}): Promise<FilaOutboxTomada[]> {
  const limite = entrada.limite ?? LOTE_ENVIO_SOPORTES;
  if (limite <= 0) return [];
  const r = await db.execute(sentenciaTomaEnvioSoportes({
    limite, tomadoPor: entrada.tomadoPor, ahora: entrada.ahora ?? new Date(), incluirAutomaticos: entrada.incluirAutomaticos,
  }));
  return filasDe(r).map((f) => ({
    id: String(f.id),
    tramiteId: String(f.tramite_id),
    companiaId: Number(f.compania_id),
    origenCola: String(f.origen_cola) as OrigenColaEnvio,
    firmaSoportes: String(f.firma_soportes),
    intentos: Number(f.intentos) || 0,
    version: Number(f.version) || 1,
    solicitadoPorId: f.solicitado_por_id == null ? null : Number(f.solicitado_por_id),
    tiposSoporte: f.tipos_soporte == null ? null : (f.tipos_soporte as string[]),
    destinatariosOverride: f.destinatarios_override == null ? null
      : (f.destinatarios_override as { para: string[]; cc: string[] }),
    tramitesAgrupados: f.tramites_agrupados == null ? null : (f.tramites_agrupados as string[]).map(String),
  }));
}

/** Suelta el arrendamiento sin tocar el estado (falla inesperada: la fila vuelve a la cola en el próximo drenaje). */
export async function liberarEnvioSoportes(fila: Pick<FilaOutboxTomada, 'id' | 'version'>): Promise<void> {
  await db.execute(sql`
    UPDATE flito_envio_soportes_outbox
       SET tomado_por = NULL, tomado_en = NULL
     WHERE id = ${fila.id}::uuid AND version = ${fila.version}`);
}
