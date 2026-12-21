// Épica #14712 (ADR-0060 + delta D1/D7) + Bug #15200 — outbox: encolar con `config_id` (automático) o sin él
// (manual libre #15151). Uniques parciales duales + ON CONFLICT alineado. Toma: JOIN por config_id (no N abiertas).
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
  configId: string | null;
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
  /** Automático / slot: siempre la programación. Manual libre: null. */
  configId?: string | null;
  solicitadoPorId?: number | null;
  ahora?: Date;
  tiposSoporte?: readonly string[] | null;
  destinatariosOverride?: { para: string[]; cc: string[] } | null;
  tramitesAgrupados?: readonly string[] | null;
}

/**
 * Sentencia de encolado. Con `configId`: unique `(tramite_id, config_id)` pendiente.
 * Sin `configId`: unique `(tramite_id, compania_id)` pendiente (manual libre).
 */
export function sentenciaEncolar(e: EntradaEncolar & { promoverAutomatica?: boolean }) {
  const ahora = (e.ahora ?? new Date()).toISOString();
  const tipos = e.tiposSoporte == null
    ? sql`NULL`
    : sql`${sql.param([...e.tiposSoporte])}::text[]`;
  const agrupados = e.tramitesAgrupados == null
    ? sql`NULL`
    : sql`${sql.param([...e.tramitesAgrupados])}::uuid[]`;
  const override = e.destinatariosOverride
    ? sql`${JSON.stringify(e.destinatariosOverride)}::jsonb`
    : sql`NULL`;
  const configIdSql = e.configId
    ? sql`${e.configId}::uuid`
    : sql`NULL`;
  const onConflict = e.configId
    ? (e.promoverAutomatica
      ? sql`ON CONFLICT (tramite_id, config_id) WHERE estado = 'pendiente' AND config_id IS NOT NULL DO UPDATE
      SET origen_cola = EXCLUDED.origen_cola, solicitado_por_id = EXCLUDED.solicitado_por_id,
          proximo_intento_en = EXCLUDED.proximo_intento_en, updated_at = EXCLUDED.updated_at
      WHERE flito_envio_soportes_outbox.origen_cola = 'automatico'`
      : sql`ON CONFLICT (tramite_id, config_id) WHERE estado = 'pendiente' AND config_id IS NOT NULL DO NOTHING`)
    : (e.promoverAutomatica
      ? sql`ON CONFLICT (tramite_id, compania_id) WHERE estado = 'pendiente' AND config_id IS NULL DO UPDATE
      SET origen_cola = EXCLUDED.origen_cola, solicitado_por_id = EXCLUDED.solicitado_por_id,
          proximo_intento_en = EXCLUDED.proximo_intento_en, updated_at = EXCLUDED.updated_at
      WHERE flito_envio_soportes_outbox.origen_cola = 'automatico'`
      : sql`ON CONFLICT (tramite_id, compania_id) WHERE estado = 'pendiente' AND config_id IS NULL DO NOTHING`);
  return sql`
    INSERT INTO flito_envio_soportes_outbox (
      tramite_id, compania_id, config_id, estado, origen_cola, firma_soportes, proximo_intento_en, solicitado_por_id,
      tipos_soporte, destinatarios_override, tramites_agrupados, created_at, updated_at
    ) VALUES (
      ${e.tramiteId}::uuid, ${e.companiaId}, ${configIdSql}, 'pendiente', ${e.origenCola}, ${e.firmaSoportes},
      ${ahora}::timestamptz, ${e.solicitadoPorId ?? null},
      ${tipos}, ${override}, ${agrupados}, ${ahora}::timestamptz, ${ahora}::timestamptz
    )
    ${onConflict}
    RETURNING id`;
}

export async function encolarEnvioSoportes(e: EntradaEncolar): Promise<{ insertado: boolean; id: string | null }> {
  const promoverAutomatica = e.origenCola !== 'automatico' && !(await motorEnvioHabilitado());
  const filas = filasDe(await db.execute(sentenciaEncolar({ ...e, promoverAutomatica })));
  return filas.length === 0 ? { insertado: false, id: null } : { insertado: true, id: String(filas[0].id) };
}

/**
 * Toma: CTE FOR UPDATE SKIP LOCKED + arrendamiento.
 * · Con `config_id`: la programación anclada debe estar abierta en activa|en_prueba.
 * · Sin `config_id` (manual libre): se toma sin exigir config (el motor valida al enviar).
 */
export function sentenciaTomaEnvioSoportes(entrada: {
  limite: number; tomadoPor: string; ahora: Date; incluirAutomaticos?: boolean;
}) {
  const ahora = entrada.ahora.toISOString();
  const corte = new Date(entrada.ahora.getTime() - ARRENDAMIENTO_ENVIO_SOPORTES_MIN * 60_000).toISOString();
  return sql`
    WITH candidatas AS (
      SELECT o.id
        FROM flito_envio_soportes_outbox o
        LEFT JOIN flito_envio_soportes_config c
          ON c.id = o.config_id AND c.vigente_hasta IS NULL
       WHERE o.estado = 'pendiente'
         AND o.proximo_intento_en <= ${ahora}::timestamptz
         AND (o.tomado_en IS NULL OR o.tomado_en < ${corte}::timestamptz)
         AND (${entrada.incluirAutomaticos ?? true} OR o.origen_cola <> 'automatico')
         AND (
           (o.config_id IS NOT NULL AND c.estado IN ('activa', 'en_prueba'))
           OR (o.config_id IS NULL AND o.origen_cola IN ('manual', 'reenvio'))
         )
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
    RETURNING x.id, x.tramite_id, x.compania_id, x.config_id, x.origen_cola, x.firma_soportes, x.intentos, x.version,
              x.solicitado_por_id, x.tipos_soporte, x.destinatarios_override, x.tramites_agrupados`;
}

/**
 * ¿Hay pendiente para este trámite?
 * · Con `configId`: solo esa programación (automático multi-línea).
 * · Sin `configId`: cualquier pendiente de la compañía (manual / detalle).
 */
export async function hayPendienteEnvioSoportes(
  tramiteId: string,
  companiaId: number,
  configId?: string | null,
): Promise<boolean> {
  const filtroConfig = configId
    ? sql`AND config_id = ${configId}::uuid`
    : sql``;
  const [f] = filasDe(await db.execute(sql`
    SELECT 1 AS si FROM flito_envio_soportes_outbox
     WHERE compania_id = ${companiaId} AND estado = 'pendiente'
       AND (tramite_id = ${tramiteId}::uuid OR ${tramiteId}::uuid = ANY(COALESCE(tramites_agrupados, ARRAY[]::uuid[])))
       ${filtroConfig}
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
    configId: f.config_id == null ? null : String(f.config_id),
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
