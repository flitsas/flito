// Épica #14712 (delta D3) — avisos DERIVADOS en lectura: filas del outbox en `error` / `omitido` sin reconocer, más
// dos avisos globales (sin remitente con cola pendiente; compañía que envía a sus correos y no tiene ninguno). No se
// escribe en `flito_avisos_usuario` (aviso por usuario, `motivo` NOT NULL con CHECK): un cron no tiene a quién avisar.
// Sin PII: ids, compañía y códigos (los correos solo viven en el registro).
import { sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { isSmtpConfigured } from '../../services/email.js';
import { remitenteEnvioSoportes } from './flito-envio-soportes.ajustes.js';
import { filasDe } from './flito-envio-soportes.elegibilidad.js';
import { FlitoEnvioSoportesError } from './flito-envio-soportes.errors.js';

export const MAX_AVISOS_ENVIO_SOPORTES = 100;

export interface AvisoEnvioSoportes {
  id: string;
  tramiteId: string;
  companiaId: number;
  estado: 'error' | 'omitido';
  codigo: string | null;
  intentos: number;
  fecha: string;
}

export interface AvisoGlobalEnvioSoportes {
  codigo: 'sin_remitente' | 'smtp_sin_configurar' | 'compania_sin_correos';
  companiaId?: number;
}

export async function listarAvisosEnvioSoportes(entrada: { companiaId?: number; limite?: number } = {}): Promise<{
  avisos: AvisoEnvioSoportes[];
  globales: AvisoGlobalEnvioSoportes[];
}> {
  const limite = Math.min(Math.max(entrada.limite ?? 50, 1), MAX_AVISOS_ENVIO_SOPORTES);
  const filtroCompania = entrada.companiaId == null ? sql`` : sql`AND o.compania_id = ${entrada.companiaId}`;
  const filas = filasDe(await db.execute(sql`
    SELECT o.id, o.tramite_id, o.compania_id, o.estado, o.ultimo_resultado, o.intentos, o.updated_at
      FROM flito_envio_soportes_outbox o
     WHERE o.estado IN ('error','omitido') AND o.reconocido_en IS NULL ${filtroCompania}
     ORDER BY o.updated_at DESC, o.id
     LIMIT ${limite}`));
  const avisos = filas.map((f) => ({
    id: String(f.id),
    tramiteId: String(f.tramite_id),
    companiaId: Number(f.compania_id),
    estado: String(f.estado) as 'error' | 'omitido',
    codigo: f.ultimo_resultado == null ? null : String(f.ultimo_resultado),
    intentos: Number(f.intentos) || 0,
    fecha: new Date(String(f.updated_at)).toISOString(),
  }));

  const globales: AvisoGlobalEnvioSoportes[] = [];
  const gate = !isSmtpConfigured() ? 'smtp_sin_configurar' : (await remitenteEnvioSoportes()) === null ? 'sin_remitente' : null;
  if (gate) {
    const [p] = filasDe(await db.execute(sql`
      SELECT EXISTS (SELECT 1 FROM flito_envio_soportes_outbox WHERE estado = 'pendiente') AS hay`));
    if (p?.hay === true || p?.hay === 't') globales.push({ codigo: gate });
  }
  const sinCorreos = filasDe(await db.execute(sql`
    SELECT DISTINCT c.compania_id
      FROM flito_envio_soportes_config c
      JOIN clients cl ON cl.id = c.compania_id
     WHERE c.vigente_hasta IS NULL AND c.estado IN ('activa','en_prueba')
       AND ('compania' = ANY(c.para_origenes) OR 'compania' = ANY(c.cc_origenes))
       AND cardinality(cl.correos_envio_soportes) = 0
       ${entrada.companiaId == null ? sql`` : sql`AND c.compania_id = ${entrada.companiaId}`}
     ORDER BY c.compania_id
     LIMIT ${MAX_AVISOS_ENVIO_SOPORTES}`));
  for (const f of sinCorreos) globales.push({ codigo: 'compania_sin_correos', companiaId: Number(f.compania_id) });
  return { avisos, globales };
}

/** Reconocer = «ya lo vi». Idempotente: reconocer dos veces responde igual. 404 si no es un aviso. */
export async function reconocerAvisoEnvioSoportes(id: string, userId: number, ahora: Date = new Date()): Promise<void> {
  const r = filasDe(await db.execute(sql`
    UPDATE flito_envio_soportes_outbox
       SET reconocido_en = COALESCE(reconocido_en, ${ahora.toISOString()}::timestamptz),
           reconocido_por_id = COALESCE(reconocido_por_id, ${userId})
     WHERE id = ${id}::uuid AND estado IN ('error','omitido')
    RETURNING id`));
  if (r.length === 0) throw new FlitoEnvioSoportesError('Aviso no encontrado', 'no_encontrado', 404);
}
