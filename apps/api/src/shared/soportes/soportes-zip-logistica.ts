// Épica #14682 (ADR-0058 D12, diseño §13.7) — el ACTA DE ENTREGA AL CLIENTE para el tipo `logistica_entrega` del ZIP.
//
// `logistica_entrega` significa en todas partes «acta de entrega firmada `punto='cliente'`» (`flito_logistica_actas`,
// PDF). No vive en `flito_soportes`: se llega a ella por los documentos del trámite (`flito_logistica_documentos.acta_id`).
//   · El acta de organismo es multi-compañía y no sale nunca (HU #14109).
//   · La foto de `flito_logistica_documentos.foto_storage_key` es la FOTO DEL PROPIETARIO embebida en el código de la LT
//     (dato biométrico): no se lee ni se proyecta (decisión de David, 2026-12-11, AGENTS §16).
// Se lee por LOTE (`tramite_id IN anclas`), en UNA consulta. Un acta cubre varios documentos del mismo trámite: se
// deduplica por `acta_id`. Orden dentro del trámite: `created_at, id` del acta.
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoLogisticaActas, flitoLogisticaDocumentos } from '../../db/schema.js';

/**
 * Cupo DECLARADO por acta para el presupuesto del ZIP: la tabla no guarda el tamaño. El tope real lo sigue imponiendo
 * `leerConTope` en la consolidación (422 con los bytes reales). Sin variable de entorno nueva.
 */
export const CUPO_DOCUMENTO_LOGISTICA_BYTES = 4 * 1024 * 1024;

/** Un acta de entrega al cliente lista para abrir desde storage. */
export interface ActaEntregaZip {
  /** `flito_logistica_actas.id`. */
  id: string;
  storageKey: string;
}

/** Actas `punto='cliente'` por trámite, deduplicadas y en orden. Sin anclas → mapa vacío, sin consulta. */
export async function actasEntregaDeLote(tramiteIds: readonly string[]): Promise<Map<string, ActaEntregaZip[]>> {
  const salida = new Map<string, ActaEntregaZip[]>();
  if (tramiteIds.length === 0) return salida;
  const filas = await db.select({
    tramiteId: flitoLogisticaDocumentos.tramiteId, actaId: flitoLogisticaActas.id, actaPdf: flitoLogisticaActas.pdfStorageKey,
  }).from(flitoLogisticaDocumentos)
    .innerJoin(flitoLogisticaActas, and(eq(flitoLogisticaDocumentos.actaId, flitoLogisticaActas.id), eq(flitoLogisticaActas.punto, 'cliente')))
    .where(inArray(flitoLogisticaDocumentos.tramiteId, [...tramiteIds]))
    .orderBy(asc(flitoLogisticaActas.createdAt), asc(flitoLogisticaActas.id));

  for (const f of filas) {
    if (!f.tramiteId || !f.actaId || !f.actaPdf) continue;
    const lista = salida.get(f.tramiteId) ?? [];
    if (!lista.some((a) => a.id === f.actaId)) lista.push({ id: f.actaId, storageKey: f.actaPdf });
    salida.set(f.tramiteId, lista);
  }
  return salida;
}
