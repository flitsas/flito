// Épica #15021 (ADR-0062, bloque 2, B2a; delta docs/diseno/epica-15021-bloque2-ruta-delta.md §2 G2, §11 PT4 y PT7) — El
// extra del mensajero (un documento que no venía en la OT) y la regla de la recogida física, que reusa la corrección
// «No estaba» → «La recogí» de `flito-logistica-recogida.ruta.ts`.
//
// Reglas:
//   · Lo físico manda (PT7): el documento que el mensajero tiene en la mano se queda en su parada. Si estaba excluido
//     («Lo gestiona el cliente» / «Llega por correo»), se revierte la exclusión (novedad `recogido_excluido`); si estaba
//     `esperado` en otra OT, ese ítem pasa a `reubicado` (novedad `extra_reubicado`). Si ya salió en otra recogida, el
//     extra deja una novedad `duplicado` y la corrección responde 409 `DOCUMENTO_YA_RECOGIDO`.
//   · [P4] PT4: el extra por placa toma la licencia esperada en una OT (primero la de esta parada) y, si no hay, la de
//     entrada más antigua (`fechaEntradaSql`). La placa física por extra a mano queda fuera: el extra resuelve a la licencia.
//   · Sin trámite aprobado del vehículo: LT pendiente de trámite (`tramite_id` NULL, sin dueño, como el escaneo de hoy) y
//     novedad `extra_sin_tramite`, que se cierra sola al «Asignar trámite» en «LT pendientes».
//   · Alcance: al proveedor, solo licencias y trámites de su proveedor; lo ajeno cuenta como no encontrado (422
//     `LICENCIA_NO_ENCONTRADA`), sin revelar de quién es. [B2] También el vehículo con algún trámite en logística fuera
//     de su alcance: ni LT pendiente ni novedad. `pendiente_tramite` es solo del vehículo sin ningún trámite en logística.
//   · [B1] Si ESTA OT ya tiene un ítem del documento (cualquiera menos `devuelto`, el único parcial
//     `uq_flito_log_rec_items_ot_doc`), el extra es su «La recogí»: también el `reubicado` revive, nunca se inserta otro.
//   · Bloqueo: las dos OT `ORDER BY id` (la de la parada y, en un reubicado, la otra) → compañías `FOR SHARE` (solo al
//     materializar la licencia, `asegurarDocumentos`) → ítems → documento. Nunca el candado del pool. [N2] Un ítem de
//     otra OT solo se reubica si esa OT está bloqueada; si no, se repite la operación (`conOtraParadaBloqueada`).
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { ExtraResultadoDto, PrevioExtra } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoLogisticaDocumentos, flitoLogisticaRecogidaExclusiones, flitoLogisticaRecogidaItems, flitoTramites, vehicles,
} from '../../db/schema.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { LT, insertarEvento, normPlaca, type DbOrTx, type LogisticaCtx, type Tx } from './flito-logistica.base.js';
import { condicionDocumentosLogistica, condicionTramitesLogistica } from './flito-logistica.alcance.js';
import { asegurarDocumentos, claveDocumento, fechaEntradaSql, tramiteEnLogisticaSql } from './flito-logistica.elegibilidad.js';
import { dePlaca, leerEscaneo, type Lectura } from './flito-logistica.escaneo.js';
import { ESTADOS_EN_POOL, revertirExclusionFisica } from './flito-logistica-recogida.comun.js';
import { DocumentoYaRecogidoError, LicenciaNoEncontradaError, OtraParadaSinBloquearError } from './flito-logistica-recogida.errors.js';
import { crearNovedad } from './flito-logistica-recogida.novedades.js';
import {
  bloquearOtsDeRuta, conOtraParadaBloqueada, enTransaccionDeRuta, itemParadaDto, type OtDeRuta, type ResultadoRuta,
} from './flito-logistica-recogida.ruta.js';

const D = flitoLogisticaDocumentos;
const I = flitoLogisticaRecogidaItems;
const E = flitoLogisticaRecogidaExclusiones;
const T = flitoTramites;

const MOTIVO_LO_FISICO_MANDA = 'El mensajero la recogió en la ruta: lo físico manda.';

// ── La recogida física (PT7) ────────────────────────────────────────────────────────────────────────────────────────

export type RecogidaFisica =
  | { tipo: 'libre'; estado: string }
  | { tipo: 'excluido'; estado: string; exclusionId: string; exclusionTipo: 'in_house' | 'por_correo' }
  | { tipo: 'en_otra_ot'; estado: string; itemId: string; otId: string }
  | { tipo: 'ya_recogido'; itemAnteriorId: string | null };

/**
 * Qué pasa con un documento que el mensajero tiene en la mano en la OT `otId`. Bloquea sus ítems vivos de otras OT y
 * luego el documento (ítems antes que documentos). `ya_recogido`: salió en otra recogida (ítem `recogido` en otra OT,
 * el más reciente, o el documento ya no está en el pool).
 */
export async function clasificarRecogidaFisica(tx: Tx, documentoId: string, otId: string): Promise<RecogidaFisica> {
  const otros = await tx.select({ id: I.id, otId: I.recogidaOtId, estado: I.estado, marcadoEn: I.marcadoEn }).from(I)
    .where(and(eq(I.documentoId, documentoId), sql`${I.recogidaOtId} <> ${otId}`, inArray(I.estado, ['esperado', 'recogido'])))
    .orderBy(I.id).for('update');
  const [doc] = await tx.select({ estado: D.estado }).from(D).where(eq(D.id, documentoId)).for('update');
  if (!doc) throw new Error(`Invariante rota: no existe el documento ${documentoId}`);
  const recogidos = otros.filter((x) => x.estado === 'recogido')
    .sort((a, b) => (b.marcadoEn?.getTime() ?? 0) - (a.marcadoEn?.getTime() ?? 0));
  if (recogidos.length || !ESTADOS_EN_POOL.includes(doc.estado)) return { tipo: 'ya_recogido', itemAnteriorId: recogidos[0]?.id ?? null };
  const enOtra = otros.find((x) => x.estado === 'esperado');
  if (enOtra) return { tipo: 'en_otra_ot', estado: doc.estado, itemId: enOtra.id, otId: enOtra.otId };
  const [excl] = await tx.select({ id: E.id, tipo: E.tipo }).from(E)
    .where(and(eq(E.documentoId, documentoId), isNull(E.revertidaEn))).limit(1).for('update');
  if (excl) return { tipo: 'excluido', estado: doc.estado, exclusionId: excl.id, exclusionTipo: excl.tipo as 'in_house' | 'por_correo' };
  return { tipo: 'libre', estado: doc.estado };
}

export interface RecogidaAplicada { previo: PrevioExtra | null; novedadId: string | null; push: boolean }

/**
 * Aplica «lo físico manda» (revierte la exclusión) o el reubicado (el ítem de la otra OT), con su novedad. [N2] El
 * reubicado exige la otra OT entre las `bloqueadas`; si no está, `OtraParadaSinBloquearError` (se repite la operación).
 */
export async function aplicarRecogidaFisica(
  tx: Tx, ot: OtDeRuta, documentoId: string, c: Exclude<RecogidaFisica, { tipo: 'ya_recogido' }>, bloqueadas: ReadonlySet<string>, ctx: LogisticaCtx,
): Promise<RecogidaAplicada> {
  if (c.tipo === 'excluido') {
    await revertirExclusionFisica(tx, {
      documentoId, estado: c.estado, exclusionId: c.exclusionId, exclusionTipo: c.exclusionTipo, motivo: MOTIVO_LO_FISICO_MANDA,
      payload: { otId: ot.id, recogidaId: ot.recogidaId },
    }, ctx);
    const n = await crearNovedad(tx, { ot, tipo: 'recogido_excluido', documentoId, exclusionId: c.exclusionId }, ctx);
    return { previo: c.exclusionTipo, novedadId: n.id, push: n.push };
  }
  if (c.tipo === 'en_otra_ot') {
    if (!bloqueadas.has(c.otId)) throw new OtraParadaSinBloquearError();
    await tx.update(I).set({ estado: 'reubicado', updatedAt: new Date() }).where(and(eq(I.id, c.itemId), sql`${I.estado} = 'esperado'`));
    const n = await crearNovedad(tx, { ot, tipo: 'extra_reubicado', documentoId, itemRelacionadoId: c.itemId }, ctx);
    return { previo: 'otra_parada', novedadId: n.id, push: n.push };
  }
  return { previo: null, novedadId: null, push: false };
}

/**
 * [PT7] «La recogí» sobre un ítem de la parada (la corrección de P2): lo físico manda. Si el documento ya salió en otra
 * recogida, deja la novedad `duplicado` (como el extra: «Operaciones verá la novedad», copy de PT2) y devuelve el 409
 * `DOCUMENTO_YA_RECOGIDO` que la ruta responde DESPUÉS de confirmar la novedad; el ítem no cambia.
 */
export async function recogerFisicamente(
  tx: Tx, ot: OtDeRuta, documentoId: string, itemId: string, bloqueadas: ReadonlySet<string>, ctx: LogisticaCtx,
): Promise<RecogidaAplicada & { yaRecogido?: DocumentoYaRecogidoError }> {
  const c = await clasificarRecogidaFisica(tx, documentoId, ot.id);
  if (c.tipo === 'ya_recogido') {
    const n = await crearNovedad(tx, {
      ot, tipo: 'duplicado', documentoId, documentoExistenteId: documentoId, itemRelacionadoId: c.itemAnteriorId,
    }, ctx);
    return { previo: null, novedadId: n.id, push: n.push, yaRecogido: new DocumentoYaRecogidoError(ot.id, itemId, n.nueva ? n.id : undefined) };
  }
  return aplicarRecogidaFisica(tx, ot, documentoId, c, bloqueadas, ctx);
}

// ── A qué documento resuelve el extra ───────────────────────────────────────────────────────────────────────────────

type CandidatoExtra =
  | { tipo: 'documento'; documentoId: string; otraOt: string | null }
  | { tipo: 'tramite'; tramiteId: string }
  | { tipo: 'sin_tramite'; vehiculoId: number }
  | { tipo: 'nada' };

const otEsperadaSql = sql<string | null>`(SELECT i.recogida_ot_id FROM flito_logistica_recogida_items i
  WHERE i.documento_id = ${D.id} AND i.estado = 'esperado' LIMIT 1)`;

/** Sin escribir. Primero el número de licencia del escaneo; luego la placa (PT4); luego el vehículo (sin trámite). */
async function candidatoExtra(exec: DbOrTx, placa: string, numeroLicencia: string | null, alcance: AlcanceResuelto, otId: string): Promise<CandidatoExtra> {
  const otra = (x: string | null): string | null => (x && x !== otId ? x : null);
  if (numeroLicencia) {
    const [d] = await exec.select({ id: D.id, otEsperada: otEsperadaSql }).from(D)
      .where(and(eq(D.tipo, LT), eq(D.numeroLicencia, numeroLicencia), condicionDocumentosLogistica(alcance))).limit(1);
    if (d) return { tipo: 'documento', documentoId: d.id, otraOt: otra(d.otEsperada) };
  }
  const filas = await exec.select({ tramiteId: T.id, documentoId: D.id, estado: D.estado, otEsperada: otEsperadaSql, entrada: fechaEntradaSql() })
    .from(T)
    .innerJoin(vehicles, eq(vehicles.id, T.vehiculoId))
    .innerJoin(clients, eq(clients.id, T.companiaId))
    .leftJoin(D, and(eq(D.tramiteId, T.id), eq(D.tipo, LT)))
    .where(and(dePlaca(placa), tramiteEnLogisticaSql(), condicionTramitesLogistica(alcance)))
    .orderBy(asc(fechaEntradaSql()), asc(T.id));
  const enPool = filas.filter((f) => f.documentoId === null || ESTADOS_EN_POOL.includes(f.estado ?? ''));
  // PT4: la esperada en esta parada, luego la esperada en otra OT, luego la de entrada más antigua.
  const elegida = enPool.find((f) => f.otEsperada === otId) ?? enPool.find((f) => f.otEsperada !== null) ?? enPool[0];
  if (elegida) {
    return elegida.documentoId
      ? { tipo: 'documento', documentoId: elegida.documentoId, otraOt: otra(elegida.otEsperada) }
      : { tipo: 'tramite', tramiteId: elegida.tramiteId };
  }
  // Todas ya salieron: el extra es un duplicado de la más reciente.
  const salida = filas.filter((f) => f.documentoId !== null).at(-1);
  if (salida?.documentoId) return { tipo: 'documento', documentoId: salida.documentoId, otraOt: null };
  const [v] = await exec.select({ id: vehicles.id }).from(vehicles).where(dePlaca(placa)).limit(1);
  if (!v) return { tipo: 'nada' };
  // [B2] ADR-0039 §6.4: con alcance, un vehículo con algún trámite en logística FUERA de él cuenta como no encontrado
  // (ni LT pendiente ni novedad; el 200 frente al 422 revelaría que existe). Los de su alcance ya salieron en `filas`.
  // `IS NOT TRUE`: la condición del proveedor puede dar NULL (trámite sin aprobar), y NULL también es «fuera».
  const enAlcance = condicionTramitesLogistica(alcance);
  if (enAlcance) {
    const [ajeno] = await exec.select({ id: T.id }).from(T)
      .innerJoin(vehicles, eq(vehicles.id, T.vehiculoId))
      .innerJoin(clients, eq(clients.id, T.companiaId))
      .where(and(dePlaca(placa), tramiteEnLogisticaSql(), sql`(${enAlcance}) IS NOT TRUE`)).limit(1);
    if (ajeno) return { tipo: 'nada' };
  }
  return { tipo: 'sin_tramite', vehiculoId: v.id };
}

// ── El extra (G2) ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface ExtraCuerpoValidado {
  escaneo?: { rawValue?: string; numeroLt?: string; placa?: string; numeroLicencia?: string };
  placa?: string;
}

/** La LT pendiente de trámite del vehículo (una por vehículo): la que ya hay, o una nueva en `recogido`, sin dueño. */
async function ltPendienteDe(tx: Tx, ot: OtDeRuta, vehiculoId: number, placa: string, l: Lectura | null, ctx: LogisticaCtx): Promise<string> {
  const [creado] = await tx.insert(D).values({
    tramiteId: null, tipo: LT, estado: 'recogido', organismoCodigo: ot.organismoCodigo, companiaId: null, companiaNit: null,
    vehiculoId, identificador: placa, numeroLicencia: l?.numeroLicencia ?? null, numeroLt: l?.numeroLt ?? null,
    propietarioNombre: l?.propietarioNombre ?? null, propietarioDocumento: l?.propietarioDocumento ?? null,
    combustible: l?.combustible ?? null, flitRaw: l?.flitRaw ?? { extraRuta: true }, proveedorLogisticaId: null,
  }).onConflictDoNothing({ target: [D.vehiculoId, D.tipo], where: sql`tramite_id IS NULL` })
    .returning({ id: D.id });
  if (creado) {
    // El primer evento del documento es el de la recogida (como el escaneo): `estado_anterior` NULL.
    await insertarEvento(tx, { id: creado.id, estado: null }, 'recogido', ctx, {
      tipo: 'recogida', payload: { otId: ot.id, recogidaId: ot.recogidaId, origen: 'ruta', pendienteTramite: true },
    });
    return creado.id;
  }
  const [previa] = await tx.select({ id: D.id }).from(D)
    .where(and(eq(D.vehiculoId, vehiculoId), eq(D.tipo, LT), isNull(D.tramiteId))).limit(1);
  if (!previa) throw new Error('Invariante rota: la LT pendiente del vehículo no aparece tras el conflicto');
  return previa.id;
}

/**
 * Agrega un extra a la parada. Respuesta `ExtraResultadoDto` (`enlazado`, `reubicado`, `pendiente_tramite` o
 * `duplicado`). 422 `LICENCIA_NO_ENCONTRADA`; los 403/409 de la OT (R9) como en marcar.
 */
export async function agregarExtra(otId: string, c: ExtraCuerpoValidado, ctx: LogisticaCtx, clave: string | null): Promise<ResultadoRuta<ExtraResultadoDto>> {
  const lectura = c.escaneo ? leerEscaneo(c.escaneo) : null; // los 4xx de lectura, antes de abrir la transacción
  const placa = normPlaca(lectura?.placa ?? c.placa ?? '');
  const numeroLicencia = lectura?.numeroLicencia ?? null;
  return conOtraParadaBloqueada(otId, async () => {
    // Sin bloqueo: la OT donde la licencia está `esperada`, para bloquearla junto con la parada (`ORDER BY id`).
    const previo = await candidatoExtra(db, placa, numeroLicencia, ctx.alcance, otId);
    const otraPrevia = previo.tipo === 'documento' ? previo.otraOt : null;
    return enTransaccionDeRuta(clave, async (tx) => {
      const { ot, otras } = await bloquearOtsDeRuta(tx, otId, otraPrevia ? [otraPrevia] : [], ctx);
      const bloqueadas: ReadonlySet<string> = new Set([ot.id, ...otras.keys()]);
      const cand = await candidatoExtra(tx, placa, numeroLicencia, ctx.alcance, otId);
      // [N2] Ya bloqueadas, la licencia está esperada en una OT que la lectura previa no vio: se deshace y se repite.
      if (cand.tipo === 'documento' && cand.otraOt !== null && !bloqueadas.has(cand.otraOt)) throw new OtraParadaSinBloquearError();
      if (cand.tipo === 'nada') throw new LicenciaNoEncontradaError(ot.id);
      if (cand.tipo === 'sin_tramite') {
        const documentoId = await ltPendienteDe(tx, ot, cand.vehiculoId, placa, lectura, ctx);
        const n = await crearNovedad(tx, { ot, tipo: 'extra_sin_tramite', documentoId }, ctx);
        return { status: 200, body: { resultado: 'pendiente_tramite', previo: null, item: null, novedadId: n.id }, push: n.push };
      }
      let documentoId: string;
      if (cand.tipo === 'tramite') {
        const llave = { tramiteId: cand.tramiteId, tipoDocumento: LT };
        const asegurados = await asegurarDocumentos(tx, [llave], { fisico: true }); // compañías FOR SHARE antes que el documento; lo físico no se bloquea por el catálogo (ADR-0063 §4)
        const id = asegurados.ids.get(claveDocumento(llave));
        if (!id) throw new LicenciaNoEncontradaError(ot.id);
        documentoId = id;
      } else {
        documentoId = cand.documentoId;
      }
      return extraDeDocumento(tx, ot, documentoId, lectura, c.escaneo !== undefined, bloqueadas, ctx);
    });
  });
}

/** El extra ya resuelto a un documento: enlazar, reubicar, «lo físico manda» o duplicado. */
async function extraDeDocumento(
  tx: Tx, ot: OtDeRuta, documentoId: string, lectura: Lectura | null, escaneado: boolean, bloqueadas: ReadonlySet<string>, ctx: LogisticaCtx,
): Promise<{ status: number; body: ExtraResultadoDto; push: boolean }> {
  const ahora = new Date();
  // [B1] El ítem del documento en ESTA OT, con el mismo predicado del único parcial `uq_flito_log_rec_items_ot_doc`
  // (todo menos `devuelto`): si existe, se actualiza; insertar otro daría 23505.
  const [propio] = await tx.select({ id: I.id, estado: I.estado }).from(I)
    .where(and(eq(I.recogidaOtId, ot.id), eq(I.documentoId, documentoId), sql`${I.estado} <> 'devuelto'`))
    .orderBy(I.id).for('update');
  if (propio?.estado === 'recogido') {
    return { status: 200, body: { resultado: 'enlazado', previo: null, item: await itemParadaDto(tx, propio.id), novedadId: null }, push: false };
  }
  const c = await clasificarRecogidaFisica(tx, documentoId, ot.id);
  if (c.tipo === 'ya_recogido') {
    const n = await crearNovedad(tx, {
      ot, tipo: 'duplicado', documentoId, documentoExistenteId: documentoId, itemRelacionadoId: c.itemAnteriorId,
    }, ctx);
    return { status: 200, body: { resultado: 'duplicado', previo: null, item: null, novedadId: n.id }, push: n.push };
  }
  const aplicada = await aplicarRecogidaFisica(tx, ot, documentoId, c, bloqueadas, ctx);
  let itemId: string;
  if (propio) {
    // Ya venía en la parada (`esperado`, `no_estaba` o `reubicado`: otro mensajero se la llevó como extra y luego la
    // corrigió a «No estaba»): el extra es su «La recogí» y la fila revive, marcada por quien la tiene en la mano.
    await tx.update(I).set({ estado: 'recogido', marcadoPorId: ctx.userId, marcadoEn: ahora, updatedAt: ahora, ...(escaneado ? { escaneado: true } : {}) })
      .where(eq(I.id, propio.id));
    itemId = propio.id;
  } else {
    const [doc] = await tx.select({ tramiteId: D.tramiteId, tipo: D.tipo }).from(D).where(eq(D.id, documentoId));
    if (!doc?.tramiteId) throw new Error(`Invariante rota: el documento ${documentoId} del extra no tiene trámite`);
    const [nuevo] = await tx.insert(I).values({
      recogidaOtId: ot.id, documentoId, tramiteId: doc.tramiteId, tipoDocumento: doc.tipo, origen: 'extra', estado: 'recogido',
      marcadoPorId: ctx.userId, marcadoEn: ahora, escaneado, agregadoPorId: ctx.userId,
    }).returning({ id: I.id });
    itemId = nuevo.id;
  }
  // Lo leído en la licencia completa el documento solo donde estaba vacío; su estado no cambia hasta el cierre.
  if (lectura?.numeroLicencia) {
    await tx.update(D).set({ numeroLicencia: lectura.numeroLicencia, updatedAt: ahora }).where(and(eq(D.id, documentoId), isNull(D.numeroLicencia)));
  }
  if (lectura?.numeroLt) {
    await tx.update(D).set({ numeroLt: lectura.numeroLt, updatedAt: ahora }).where(and(eq(D.id, documentoId), isNull(D.numeroLt)));
  }
  const resultado = c.tipo === 'en_otra_ot' ? 'reubicado' : 'enlazado';
  return {
    status: 200,
    body: { resultado, previo: aplicada.previo, item: await itemParadaDto(tx, itemId), novedadId: aplicada.novedadId },
    push: aplicada.push,
  };
}
