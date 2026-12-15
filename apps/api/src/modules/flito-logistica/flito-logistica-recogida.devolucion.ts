// Épica #15021 (ADR-0062; diseño §3.6 «Devolver a pendientes y "Liberar OT"», D2 y [OT-ABIERTA]) — Sacar documentos de
// una OT `enviada` y devolverlos a «Hoy». David: «cambiar la recogida después de enviar se puede hasta que el mensajero
// empiece ese organismo».
//
// Dos entradas, una sola operación (`devolverItems`):
//   · `POST …/recogida/devoluciones { documentos, motivo? }`: documentos sueltos, de una o varias OT (motivo opcional);
//   · `POST …/recogida/ots/:otId/liberar { motivo }` [OT-ABIERTA]: todos los documentos vigentes de esa OT (motivo
//     obligatorio, lo exige la ruta). Sin corte automático: la liberación es manual.
//
// TODO O NADA, en una transacción. Orden de bloqueos de §3.12: candado del pool → OT (`ORDER BY id FOR UPDATE`) → ítems
// → compañías `FOR SHARE` → documentos. Con el mensajero que hace su primera escritura (bloque 2) se cruza en la OT.
//
// Épica #15055: mientras iba en la OT, el documento no cambiaba de dueño aunque la compañía cambiara de proveedor
// (`sinOtViva`). Al salir de ella pasa al vigente; si no, el proveedor nuevo no lo vería en «Hoy».
//
// El ítem pasa a `devuelto` (no se borra) y el documento vuelve a `por_enviar` con su contador intacto: su estado no
// cambia (sigue `generado`). Cascada: la OT sin documentos vigentes pasa a `liberada`; la recogida con todas sus OT
// `liberada`, a `anulada` (su número del día no se reutiliza).
//
// La `version` de la OT NO sube con una devolución parcial: la UI de «Cambiar mensajero» manda primero la devolución y
// después el `PUT …/mensajero` con la versión que leyó (supuesto 24). Sí sube cuando la OT pasa a `liberada`.
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { DevolucionCuerpo, DevolucionDto, DocumentoNoDevolvible, LlaveDocumento, MotivoNoDevolvible } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  flitoLogisticaDocumentos, flitoLogisticaRecogidaItems, flitoLogisticaRecogidaOts, flitoLogisticaRecogidas,
} from '../../db/schema.js';
import { bloquearCompaniasDeDocumentos, pasarAlProveedorVigente, type LogisticaCtx, type Tx } from './flito-logistica.base.js';
import { claveDocumento, llavesUnicas } from './flito-logistica.elegibilidad.js';
import { bloquearDocumentos, insertarEventosRecogida, tomarCandadoPool } from './flito-logistica-recogida.comun.js';
import {
  DocumentosNoDevolviblesError, OtCerradaError, OtIniciadaError, OtLiberadaError, OtNoEncontradaError,
} from './flito-logistica-recogida.errors.js';

const O = flitoLogisticaRecogidaOts;
const I = flitoLogisticaRecogidaItems;
const R = flitoLogisticaRecogidas;
const D = flitoLogisticaDocumentos;

/** Un ítem `esperado` ya bloqueado, con su OT. */
interface ItemBloqueado { id: string; otId: string; documentoId: string }

/** OT bloqueada: id → (estado, recogida). */
type OtsBloqueadas = Map<string, { estado: string; recogidaId: string }>;

/** Un solo instante para toda la devolución (`devuelto_en`, `liberada_en`, `anulada_en`), tomado bajo el candado. */
async function ahoraDb(tx: Tx): Promise<Date> {
  const filas = await tx.execute(sql`SELECT clock_timestamp() AS t`);
  return new Date((filas as unknown as Array<{ t: string | Date }>)[0]!.t);
}

async function bloquearOts(tx: Tx, ids: readonly string[]): Promise<OtsBloqueadas> {
  const unicos = [...new Set(ids)];
  if (!unicos.length) return new Map();
  const filas = await tx.select({ id: O.id, estado: O.estado, recogidaId: O.recogidaId }).from(O)
    .where(inArray(O.id, unicos)).orderBy(O.id).for('update');
  return new Map(filas.map((f) => [f.id, { estado: f.estado, recogidaId: f.recogidaId }]));
}

/** Por qué un ítem `esperado` no se puede devolver según el estado de su OT (`null` = sí: OT `enviada`). */
export function motivoNoDevolvible(estadoOt: string | undefined): MotivoNoDevolvible | null {
  switch (estadoOt) {
    case 'enviada': return null;
    case 'iniciada': return 'ot_iniciada';
    case 'cerrada': return 'ot_cerrada';
    // Sin OT bloqueada o `liberada` (sus ítems ya están `devuelto`): no está esperado en ninguna OT.
    default: return 'no_en_ot';
  }
}

/**
 * Pasos 4–6 de la devolución, con OT e ítems ya bloqueados (en ese orden). Devuelve los ítems, bloquea sus documentos, los
 * pasa al proveedor vigente, liquida la cascada y deja la traza. Los ítems deben ser `esperado` de OT `enviada` (lo
 * verificó quien llama).
 */
async function devolverItems(tx: Tx, items: readonly ItemBloqueado[], ots: OtsBloqueadas, motivo: string | null, ctx: LogisticaCtx): Promise<DevolucionDto> {
  const ahora = await ahoraDb(tx);
  const docIds = items.map((i) => i.documentoId);

  if (items.length) {
    await tx.update(I).set({ estado: 'devuelto', devueltoEn: ahora, devueltoPorId: ctx.userId, motivoDevolucion: motivo, updatedAt: ahora })
      .where(and(inArray(I.id, items.map((i) => i.id)), sql`${I.estado} = 'esperado'`));
  }
  // Compañías → documentos por id, y con los ítems ya `devuelto` (fuera de la OT viva), al proveedor vigente.
  await bloquearCompaniasDeDocumentos(tx, docIds);
  const documentos = await bloquearDocumentos(tx, docIds);
  await pasarAlProveedorVigente(tx, docIds);

  // Cascada 1: OT sin documentos vigentes (`esperado` o `recogido`) → `liberada`. Todas estas OT están bloqueadas.
  const otIds = [...ots.keys()];
  const conVigentes = new Set((await tx.select({ otId: I.recogidaOtId }).from(I)
    .where(and(inArray(I.recogidaOtId, otIds), inArray(I.estado, ['esperado', 'recogido'])))
    .groupBy(I.recogidaOtId)).map((f) => f.otId));
  const aLiberar = otIds.filter((id) => !conVigentes.has(id) && ots.get(id)!.estado === 'enviada').sort();
  if (aLiberar.length) {
    await tx.update(O).set({ estado: 'liberada', liberadaEn: ahora, liberadaPorId: ctx.userId, version: sql`${O.version} + 1`, updatedAt: ahora })
      .where(and(inArray(O.id, aLiberar), eq(O.estado, 'enviada')));
  }

  // Cascada 2: recogida con todas sus OT `liberada` → `anulada`. Solo la devolución libera OT, y corre bajo el candado
  // del pool: ninguna otra OT de la recogida puede pasar a `liberada` mientras tanto.
  const recogidaIds = [...new Set(aLiberar.map((id) => ots.get(id)!.recogidaId))];
  let recogidasAnuladas: string[] = [];
  if (recogidaIds.length) {
    const conOtViva = new Set((await tx.select({ recogidaId: O.recogidaId }).from(O)
      .where(and(inArray(O.recogidaId, recogidaIds), ne(O.estado, 'liberada')))
      .groupBy(O.recogidaId)).map((f) => f.recogidaId));
    recogidasAnuladas = recogidaIds.filter((id) => !conOtViva.has(id)).sort();
    if (recogidasAnuladas.length) {
      await tx.update(R).set({ estado: 'anulada', anuladaEn: ahora, anuladaPorId: ctx.userId })
        .where(and(inArray(R.id, recogidasAnuladas), eq(R.estado, 'enviada')));
    }
  }

  // Traza: un evento por documento (sin cambio de estado: el documento sigue donde estaba, ahora `por_enviar`).
  await insertarEventosRecogida(tx, items.map((i) => {
    const estado = documentos.get(i.documentoId)?.estado ?? 'generado';
    return {
      documentoId: i.documentoId, estadoAnterior: estado, estadoNuevo: estado, tipo: 'devuelto_de_ot' as const, motivo,
      payload: { recogidaId: ots.get(i.otId)!.recogidaId, otId: i.otId },
    };
  }), ctx);

  return { devueltos: items.length, otsLiberadas: aLiberar, recogidasAnuladas };
}

/**
 * `POST /recogida/devoluciones`. Cada documento debe tener su ítem `esperado` en una OT `enviada`; si uno no, 409
 * `DOCUMENTOS_NO_DEVOLVIBLES` con la lista (`ot_iniciada`, `ot_cerrada`, `no_en_ot`) y no se devuelve ninguno.
 */
export async function devolverDocumentos(cuerpo: DevolucionCuerpo, ctx: LogisticaCtx): Promise<DevolucionDto> {
  const llaves = llavesUnicas(cuerpo.documentos);
  const motivo = cuerpo.motivo?.trim() || null;
  return db.transaction(async (tx) => {
    await tomarCandadoPool(tx);

    // Documentos de las llaves (por `uq_flito_log_doc_tramite_tipo`) y las OT de sus ítems esperados, sin bloquear aún.
    const pedidas = new Set(llaves.map(claveDocumento));
    const docs = (await tx.select({ id: D.id, tramiteId: D.tramiteId, tipo: D.tipo }).from(D)
      .where(inArray(D.tramiteId, [...new Set(llaves.map((l) => l.tramiteId))])))
      .filter((d) => d.tramiteId !== null && pedidas.has(claveDocumento({ tramiteId: d.tramiteId, tipoDocumento: d.tipo } as LlaveDocumento)));
    const docDeLlave = new Map(docs.map((d) => [`${d.tramiteId}|${d.tipo}`, d.id]));
    const docIds = docs.map((d) => d.id);
    const otsPrevias = docIds.length
      ? await tx.select({ otId: I.recogidaOtId }).from(I).where(and(inArray(I.documentoId, docIds), sql`${I.estado} = 'esperado'`))
      : [];

    // OT → ítems → (documentos, dentro de `devolverItems`).
    const ots = await bloquearOts(tx, otsPrevias.map((f) => f.otId));
    const items = docIds.length
      ? await tx.select({ id: I.id, otId: I.recogidaOtId, documentoId: I.documentoId }).from(I)
        .where(and(inArray(I.documentoId, docIds), sql`${I.estado} = 'esperado'`)).orderBy(I.id).for('update')
      : [];
    const itemDeDoc = new Map(items.map((i) => [i.documentoId, i]));

    const noDevolvibles: DocumentoNoDevolvible[] = llaves.flatMap((l) => {
      const id = docDeLlave.get(claveDocumento(l));
      const item = id ? itemDeDoc.get(id) : undefined;
      const motivoNo = item ? motivoNoDevolvible(ots.get(item.otId)?.estado) : 'no_en_ot';
      return motivoNo ? [{ ...l, motivo: motivoNo }] : [];
    });
    if (noDevolvibles.length) throw new DocumentosNoDevolviblesError(noDevolvibles);

    return devolverItems(tx, llaves.map((l) => itemDeDoc.get(docDeLlave.get(claveDocumento(l))!)!), ots, motivo, ctx);
  });
}

/**
 * `POST /recogida/ots/:otId/liberar` [OT-ABIERTA]: todos los documentos vigentes de la OT. La OT va en el path, así que
 * el rechazo es de la OT: 404 `OT_NO_ENCONTRADA`, 409 `OT_INICIADA` / `OT_CERRADA` / `OT_LIBERADA`.
 */
export async function liberarOt(otId: string, motivo: string, ctx: LogisticaCtx): Promise<DevolucionDto> {
  return db.transaction(async (tx) => {
    await tomarCandadoPool(tx);
    const ots = await bloquearOts(tx, [otId]);
    const ot = ots.get(otId);
    if (!ot) throw new OtNoEncontradaError();
    if (ot.estado === 'iniciada') throw new OtIniciadaError();
    if (ot.estado === 'cerrada') throw new OtCerradaError();
    if (ot.estado === 'liberada') throw new OtLiberadaError();

    const items = await tx.select({ id: I.id, otId: I.recogidaOtId, documentoId: I.documentoId }).from(I)
      .where(and(eq(I.recogidaOtId, otId), sql`${I.estado} = 'esperado'`)).orderBy(I.id).for('update');
    return devolverItems(tx, items, ots, motivo.trim(), ctx);
  });
}
