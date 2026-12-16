// FLITO Lotes — conciliación del lote «entregado» contra el estado que trae la lectura de FLIT 2 (Épica #14782,
// ADR-0057 §4, alternativa A1). Barrido idempotente: no le importa cuántas veces ni en qué orden pase el sync.
//
// RN-LOT-03: ítem pendiente cuyo trámite llegó a entregado/aprobado → `aplicado` (con el flit_estado de ese momento).
// RN-LOT-04: ítem pendiente cuyo trámite dejó `asignado` sin llegar a entregado/aprobado (anulado, rechazado, null)
//   → `retirado`. Un trámite que retrocede en FLIT 2 (Preparado…) conserva `estado = asignado` (RN-06 del sync) y su
//   ítem sigue `pendiente` (R1).
// RN-LOT-05: ítem pendiente de un lote vencido → `expirado`. Vencer no depende de FLIT 2.
// RN-LOT-06: el estado del lote lo da `estadoLote()` (shared-types); el CASE de abajo es su espejo (test de paridad en
//   `flito-lotes.conciliacion.test.ts`). `anulado` no se deriva: es terminal y solo lo pone «Anular lote». Los lotes
//   cerrados no se tocan.
//
// Corre bajo el candado `pg_advisory_xact_lock(hashtext('flito_lotes_cambio_estado'))`, el mismo de la generación y
// la anulación (forma de una clave: no choca con los pares `[k1, k2]` de `candado-advisory.ts`). Lo llaman el tick de
// FLIT 2 (`conciliarLotesSeguro`), la generación (dentro de su transacción) y las lecturas (perezoso).
//
// SQL estático, sin parámetros de usuario. Sin PII: ids, estados y conteos.
import { sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { loggerFor } from '../../shared/logger.js';

const log = loggerFor('flito-lotes');

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type EjecutorLotes = Tx | typeof db;

/** Candado único del módulo: generación, anulación y conciliación se serializan en él. */
export async function tomarCandadoLotes(tx: Tx): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('flito_lotes_cambio_estado'))`);
}

export interface ResultadoConciliacion { aplicados: number; retirados: number; expirados: number; lotesActualizados: number }

async function barrer(tx: Tx): Promise<ResultadoConciliacion> {
  await tomarCandadoLotes(tx);
  const aplicados = await tx.execute(sql`
    UPDATE flito_lotes_cambio_estado_items i
       SET resultado = 'aplicado', conciliado_en = now(), flit_estado_final = t.flit_estado
      FROM flito_tramites t, flito_lotes_cambio_estado l
     WHERE i.tramite_id = t.id AND l.id = i.lote_id AND l.cerrado_en IS NULL
       AND i.resultado = 'pendiente' AND t.estado IN ('entregado', 'aprobado')
    RETURNING 1`);
  const retirados = await tx.execute(sql`
    UPDATE flito_lotes_cambio_estado_items i
       SET resultado = 'retirado', conciliado_en = now(), flit_estado_final = t.flit_estado
      FROM flito_tramites t, flito_lotes_cambio_estado l
     WHERE i.tramite_id = t.id AND l.id = i.lote_id AND l.cerrado_en IS NULL
       AND i.resultado = 'pendiente' AND t.estado IS DISTINCT FROM 'asignado'
       AND (t.estado IS NULL OR t.estado NOT IN ('entregado', 'aprobado'))
    RETURNING 1`);
  const expirados = await tx.execute(sql`
    UPDATE flito_lotes_cambio_estado_items i
       SET resultado = 'expirado', conciliado_en = now()
      FROM flito_lotes_cambio_estado l
     WHERE l.id = i.lote_id AND l.cerrado_en IS NULL AND i.resultado = 'pendiente' AND l.vence_en <= now()
    RETURNING 1`);
  // Recálculo de los lotes abiertos. `pe` = ítems sin cerrar al vencer (pendiente o expirado en este barrido).
  // Espejo de `estadoLote()`. Solo escribe el lote cuyo estado o conteo cambió (sin churn de `actualizado_en`).
  const lotes = await tx.execute(sql`
    WITH c AS (
      SELECT l.id,
             count(*) FILTER (WHERE i.resultado = 'aplicado')::int AS ap,
             count(*) FILTER (WHERE i.resultado IN ('pendiente', 'expirado'))::int AS pe,
             (l.vence_en <= now()) AS vencido
        FROM flito_lotes_cambio_estado l
        JOIN flito_lotes_cambio_estado_items i ON i.lote_id = l.id
       WHERE l.cerrado_en IS NULL
       GROUP BY l.id
    ), n AS (
      SELECT id, ap, CASE
               WHEN pe > 0 AND NOT vencido THEN CASE WHEN ap > 0 THEN 'parcial' ELSE 'generado' END
               WHEN pe > 0 THEN 'expirado'
               WHEN ap > 0 THEN 'aplicado'
               ELSE 'expirado' END AS estado
        FROM c
    )
    UPDATE flito_lotes_cambio_estado l
       SET n_aplicados = n.ap, estado = n.estado,
           cerrado_en = CASE WHEN n.estado IN ('generado', 'parcial') THEN NULL ELSE now() END,
           actualizado_en = now()
      FROM n
     WHERE l.id = n.id AND (l.n_aplicados IS DISTINCT FROM n.ap OR l.estado IS DISTINCT FROM n.estado)
    RETURNING 1`);
  return {
    aplicados: aplicados.length, retirados: retirados.length, expirados: expirados.length, lotesActualizados: lotes.length,
  };
}

/**
 * Concilia los lotes abiertos. Con `exec = db` abre su propia transacción; con una transacción, corre dentro de ella
 * (el candado xact es reentrante en la misma transacción).
 */
export async function conciliarLotes(exec: EjecutorLotes = db): Promise<ResultadoConciliacion> {
  if (exec === db) return db.transaction((tx) => barrer(tx));
  return barrer(exec as Tx);
}

/** Para el tick de FLIT 2: nunca lanza (un fallo aquí no puede tumbar la lectura). Log sin PII. */
export async function conciliarLotesSeguro(): Promise<ResultadoConciliacion | null> {
  try {
    const r = await conciliarLotes();
    if (r.aplicados || r.retirados || r.expirados || r.lotesActualizados) log.info(r, 'lotes FLIT 2 conciliados');
    return r;
  } catch (error) {
    log.warn({ err: error instanceof Error ? error.message : String(error) }, 'conciliación de lotes FLIT 2 falló');
    return null;
  }
}
