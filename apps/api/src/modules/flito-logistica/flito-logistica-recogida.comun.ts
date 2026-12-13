// Épica #15021 (ADR-0062, bloque 1; diseño §3.12) — Piezas que comparten el envío, la devolución y el lote: el candado
// del pool, el bloqueo de documentos, el estado de recogida de un documento ya bloqueado y la bitácora en bloque.
//
// Orden global de bloqueos (§3.12), sin excepciones: candado del pool → OT → ítems → documentos. Las compañías las toma
// `asegurarDocumentos` (`FOR SHARE`) ANTES de los documentos, con la regla «cliente antes que licencias» de
// `flito-logistica.base.ts`: el PATCH de compañía bloquea el cliente y después actualiza sus LT, así que pedir el
// cliente con una LT ya bloqueada cerraría el ciclo inverso.
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { tipoEventoEfectivo } from '@operaciones/shared-types';
import {
  flitoLogisticaDocumentos, flitoLogisticaEventos, flitoLogisticaRecogidaExclusiones, flitoLogisticaRecogidaItems, flitoLogisticaRecogidaOts,
} from '../../db/schema.js';
import type { LogisticaCtx, Tx } from './flito-logistica.base.js';

/**
 * El candado del pool: transaccional y BLOQUEANTE (espera en vez de fallar, a diferencia de `withLock`). Lo toman las
 * operaciones de Operaciones que cambian el pool (envío, lote, devolución y «Liberar OT»; recepción por correo en el
 * bloque 3), y siempre ANTES de bloquear una OT o un documento.
 */
export async function tomarCandadoPool(tx: Tx): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('flito_logistica_recogida_pool'))`);
}

export interface DocumentoBloqueado {
  id: string; tramiteId: string | null; tipo: string; estado: string; organismoCodigo: string; companiaId: number | null;
}

/** Bloquea los documentos `ORDER BY id FOR UPDATE` y los devuelve por id (las copias de los ítems salen de aquí, N5). */
export async function bloquearDocumentos(tx: Tx, ids: readonly string[]): Promise<Map<string, DocumentoBloqueado>> {
  const unicos = [...new Set(ids)];
  if (!unicos.length) return new Map();
  const D = flitoLogisticaDocumentos;
  const filas = await tx.select({
    id: D.id, tramiteId: D.tramiteId, tipo: D.tipo, estado: D.estado, organismoCodigo: D.organismoCodigo, companiaId: D.companiaId,
  }).from(D).where(inArray(D.id, unicos)).orderBy(D.id).for('update');
  return new Map(filas.map((f) => [f.id, f]));
}

export interface EstadoRecogida {
  /** documentoId → su exclusión viva (como máximo una, `uq_flito_log_rec_excl_viva`). */
  exclusionViva: Map<string, { id: string; tipo: string }>;
  /** Documentos con un ítem `esperado` (en una sola OT, `uq_flito_log_rec_items_doc_esperado`) o `recogido` en una OT abierta [R2]. */
  enOt: Set<string>;
}

/** Exclusión viva e ítem esperado de unos documentos. Se lee con los documentos ya bloqueados (nueva verificación). */
export async function estadoRecogidaDe(tx: Tx, ids: readonly string[]): Promise<EstadoRecogida> {
  const unicos = [...new Set(ids)];
  if (!unicos.length) return { exclusionViva: new Map(), enOt: new Set() };
  const E = flitoLogisticaRecogidaExclusiones;
  const I = flitoLogisticaRecogidaItems;
  // Predicados literales de los índices parciales (nota N3 de albert): `revertida_en IS NULL`, `estado = 'esperado'`.
  const exclusiones = await tx.select({ documentoId: E.documentoId, id: E.id, tipo: E.tipo }).from(E)
    .where(and(inArray(E.documentoId, unicos), isNull(E.revertidaEn)));
  const esperados = await tx.select({ documentoId: I.documentoId }).from(I)
    .where(and(inArray(I.documentoId, unicos), sql`${I.estado} = 'esperado'`));
  // [R2] Épica #15021, bloque 2: el `recogido` de una OT abierta también la ocupa (sigue `generado` hasta el cierre).
  const recogidos = await tx.select({ documentoId: I.documentoId }).from(I)
    .innerJoin(flitoLogisticaRecogidaOts, eq(flitoLogisticaRecogidaOts.id, I.recogidaOtId))
    .where(and(inArray(I.documentoId, unicos), sql`${I.estado} = 'recogido'`, sql`${flitoLogisticaRecogidaOts.estado} IN ('enviada', 'iniciada')`));
  return {
    exclusionViva: new Map(exclusiones.map((e) => [e.documentoId, { id: e.id, tipo: e.tipo }])),
    enOt: new Set([...esperados, ...recogidos].map((e) => e.documentoId)),
  };
}

export interface EventoRecogida {
  documentoId: string;
  estadoAnterior: string | null;
  estadoNuevo: string;
  tipo: 'enviado_a_ot' | 'devuelto_de_ot' | 'exclusion_creada' | 'exclusion_revertida';
  motivo?: string | null;
  /** Solo ids y códigos: nunca PII. */
  payload?: Record<string, unknown> | null;
}

/** Bitácora en bloque: un evento por documento, en un solo INSERT (mismos campos que `insertarEvento`). */
export async function insertarEventosRecogida(tx: Tx, eventos: readonly EventoRecogida[], ctx: LogisticaCtx): Promise<void> {
  if (!eventos.length) return;
  await tx.insert(flitoLogisticaEventos).values(eventos.map((e) => ({
    documentoId: e.documentoId, estadoAnterior: e.estadoAnterior, estadoNuevo: e.estadoNuevo, actorId: ctx.userId,
    lat: null, lng: null, motivo: e.motivo ?? null, origen: 'usuario',
    tipo: tipoEventoEfectivo(e.tipo, e.estadoNuevo), trasladoId: null, actaId: null, destino: null, payload: e.payload ?? null,
  })));
}
