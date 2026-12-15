// Épica #15021 (ADR-0062, bloque 2, B2a; delta docs/diseno/epica-15021-bloque2-ruta-delta.md §2 G1, G8 y G9) — La ruta
// del mensajero: las paradas de «Mi ruta», marcar un documento y el avance de la OT en «Hoy».
//
// Reglas:
//   · [CONFIRMA-LIDER] `otVisibleEnRuta`: OT `enviada` o `iniciada` cuyo mensajero es el usuario; con `operaAjenas`,
//     todas las de su alcance. Al proveedor, solo las de su proveedor (el mismo criterio que «Hoy»).
//   · Las tres escrituras del mensajero (marcar, extra y cierre) van en UNA transacción, sin el candado del pool (§7.2),
//     con el candado consultivo de su `Idempotency-Key` y SOLO los 2xx bajo la clave (G8, R3): `enTransaccionDeRuta`.
//   · Orden de bloqueo: OT (dos OT, `ORDER BY id`) → ítems → compañías `FOR SHARE` → documentos (ADR-0039 §6.3).
//   · [N2] La otra OT de un reubicado sale de una lectura sin bloqueo. Si dentro de la transacción la licencia resulta
//     esperada en una OT que no se bloqueó, se deshace y se repite una vez (`conOtraParadaBloqueada`); si vuelve a
//     cambiar, 409 `VERSION_OT`. Nunca se reubica el ítem de una OT sin bloquearla.
//   · R9 / PT5: quien no es el mensajero de la OT ni opera ajenas recibe 409 `OT_REASIGNADA` si es mensajero del
//     proveedor de la OT (R14), y 403 en cualquier otro caso.
//   · [P2] Marcar: `esperado → recogido | no_estaba` y `recogido ↔ no_estaba` mientras la OT no esté cerrada; marcar lo
//     mismo dos veces es un 200 sin cambios. Marcar solo toca el ítem (y la primera escritura pasa la OT a `iniciada`): el
//     estado del documento cambia en el cierre. [PT7] `→ recogido` aplica las reglas del extra (`clasificarRecogidaFisica`).
//     [N6] El número de sustrato solo se escribe con `recogido`; `escaneado` solo si lo leído es de ESE documento (su
//     placa o su n.º de licencia): si no, se marca igual, sin `escaneado` y sin error.
//   · Sin propietario, cédula ni contacto del titular: placa y compañía, como «Hoy» del bloque 1 (sin `logPiiAccess`).
import { and, asc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type {
  ExtraParadaDto, ItemOtDto, ItemParadaDto, MarcarItemCuerpo, ParadaRutaDto, PrevioExtra, ResultadoExtra,
  DestinoLogistica, EscaneoCuerpo, EstadoItemParada, OrigenItemRecogida,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoLogisticaDocumentos, flitoLogisticaRecogidaExclusiones, flitoLogisticaRecogidaItems, flitoLogisticaRecogidaNovedades,
  flitoLogisticaRecogidaOts, flitoLogisticaRecogidas, flitoTramites, organismosTransitoConfig, users, vehicles,
} from '../../db/schema.js';
import { AlcanceAjenoError, condicionPorProveedor } from '../../shared/alcance-filas.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { patearDespachoPush } from '../flito-avisos/flito-avisos-push.despacho.js';
import { nombreDocumentoSql } from './flito-logistica-documentos-catalogo.service.js';
import { LogisticaError, log, type DbOrTx, type LogisticaCtx, type Tx } from './flito-logistica.base.js';
import { dePlaca, leerEscaneo, type Lectura } from './flito-logistica.escaneo.js';
import { buscarIdempotencia, guardarIdempotencia } from './flito-logistica.idempotencia.js';
import { exigirMensajeroDeOt } from './flito-logistica.mensajeros.js';
import {
  ItemDevueltoError, ItemNoEncontradoError, ItemReubicadoError, OtCerradaEnRutaError, OtLiberadaEnRutaError, OtNoEncontradaError,
  OtReasignadaError, OtraParadaSinBloquearError, ParadaCambiadaError, type ErrorRutaRecogida,
} from './flito-logistica-recogida.errors.js';
import { nombreParaAlcance } from './flito-logistica-recogida.ots.js';
// Ciclo de imports a propósito (ruta ↔ extras): solo se usan dentro de funciones, nunca al evaluar el módulo.
import { recogerFisicamente } from './flito-logistica-recogida.extras.js';

const O = flitoLogisticaRecogidaOts;
const I = flitoLogisticaRecogidaItems;
const R = flitoLogisticaRecogidas;
const N = flitoLogisticaRecogidaNovedades;
const T = flitoTramites;

/** Ítems vivos de una parada: fuera `devuelto` (lo devolvió Operaciones) y `reubicado` (lo recogió otro mensajero). */
export const ESTADOS_ITEM_VIVOS: readonly EstadoItemParada[] = ['esperado', 'recogido', 'no_estaba'];

// ── Transacción de las escrituras del mensajero (G8, R3) ───────────────────────────────────────────────────────────

/**
 * Lo que devuelve una escritura: su respuesta, o un error que se responde DESPUÉS de confirmar lo escrito (`error`: la
 * novedad que deja un `DOCUMENTO_YA_RECOGIDO`). `push`: hay avisos con push pendiente (bloque 5).
 */
export type EscrituraRuta<T> = { status: number; body: T; push?: boolean } | { error: ErrorRutaRecogida; push?: boolean };
export interface ResultadoRuta<T> { status: number; body: T; replica: boolean }

/**
 * Una escritura del mensajero. Con clave: candado consultivo por clave (R3 b: dos envíos simultáneos de la misma
 * operación se turnan y el segundo replica al primero), réplica de un 2xx ya guardado, y solo un 2xx queda bajo la
 * clave, en la misma transacción (R3 a, G8: un 409 no se guarda, así «Reintentar» con la misma clave vuelve a ejecutar).
 * Un error lanzado revierte todo; uno devuelto (`error`) confirma y se lanza tras el commit. El push de los avisos
 * (bloque 5) se patea después del commit.
 */
export async function enTransaccionDeRuta<T>(clave: string | null, run: (tx: Tx) => Promise<EscrituraRuta<T>>): Promise<ResultadoRuta<T>> {
  let push = false;
  let errorTrasCommit: ErrorRutaRecogida | null = null;
  const r = await db.transaction(async (tx): Promise<ResultadoRuta<T> | null> => {
    if (clave) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${clave}))`);
      const previa = await buscarIdempotencia(clave, tx);
      if (previa) return { status: previa.status, body: previa.body as T, replica: true };
    }
    const salida = await run(tx);
    push = salida.push === true;
    if ('error' in salida) {
      errorTrasCommit = salida.error;
      return null;
    }
    if (clave && salida.status >= 200 && salida.status < 300) await guardarIdempotencia(clave, salida.status, salida.body, tx);
    return { status: salida.status, body: salida.body, replica: false };
  });
  if (push) patearDespachoPush();
  if (errorTrasCommit) throw errorTrasCommit;
  return r!;
}

/**
 * [N2] Una escritura que puede reubicar el ítem de otra OT (marcar `→ recogido` y el extra). Esa OT sale de una lectura
 * SIN bloqueo, antes de la transacción; si dentro, ya bloqueadas las OT, la licencia resulta esperada en otra
 * (`OtraParadaSinBloquearError` deshace la transacción), la operación ENTERA (lectura + transacción) se repite una vez.
 * Si vuelve a pasar, 409 `VERSION_OT` (`ParadaCambiadaError`): los datos cambian más rápido de lo que se registran.
 */
export async function conOtraParadaBloqueada<T>(otId: string, operar: () => Promise<T>): Promise<T> {
  try {
    return await operar();
  } catch (e) {
    if (!(e instanceof OtraParadaSinBloquearError)) throw e;
    log.info({ otId }, 'ruta: la licencia cambió de parada entre la lectura y el bloqueo; se reintenta una vez');
  }
  try {
    return await operar();
  } catch (e) {
    if (e instanceof OtraParadaSinBloquearError) throw new ParadaCambiadaError(otId);
    throw e;
  }
}

// ── La OT de la ruta ────────────────────────────────────────────────────────────────────────────────────────────────

/** [CONFIRMA-LIDER] Las OT que el usuario ve en su ruta. */
export function otVisibleEnRuta(ctx: LogisticaCtx): SQL {
  return and(
    inArray(O.estado, ['enviada', 'iniciada']),
    ctx.operaAjenas ? undefined : eq(O.mensajeroId, ctx.userId),
    condicionPorProveedor(O.proveedorLogisticaId, ctx.alcance),
  )!;
}

export interface OtDeRuta {
  id: string; recogidaId: string; organismoCodigo: string; proveedorLogisticaId: string; mensajeroId: number; estado: string;
  firmanteId: string | null;
}

const COLUMNAS_OT = {
  id: O.id, recogidaId: O.recogidaId, organismoCodigo: O.organismoCodigo, proveedorLogisticaId: O.proveedorLogisticaId,
  mensajeroId: O.mensajeroId, estado: O.estado, firmanteId: O.firmanteId,
};

const fueraDelProveedor = (a: AlcanceResuelto, proveedorId: string): boolean =>
  a.enlace === 'proveedor' && (a.proveedorId == null || a.proveedorId !== proveedorId);

/** R14 para el proveedor de la OT, sin lanzar: ¿es un mensajero de ese proveedor? */
async function esMensajeroDelProveedor(tx: Tx, ctx: LogisticaCtx, proveedorId: string): Promise<boolean> {
  try {
    await exigirMensajeroDeOt(tx, ctx.userId, ctx.alcance, proveedorId);
    return true;
  } catch (e) {
    if (e instanceof LogisticaError) return false;
    throw e;
  }
}

/** Fuera del alcance → 403. R9 (PT5): no es su OT → 409 `OT_REASIGNADA` al mensajero del proveedor; si no, 403. */
async function exigirOtEscribible(tx: Tx, ot: OtDeRuta, ctx: LogisticaCtx): Promise<void> {
  if (fueraDelProveedor(ctx.alcance, ot.proveedorLogisticaId)) throw new AlcanceAjenoError();
  if (!ctx.operaAjenas && ot.mensajeroId !== ctx.userId) {
    if (await esMensajeroDelProveedor(tx, ctx, ot.proveedorLogisticaId)) throw new OtReasignadaError(ot.id);
    throw new AlcanceAjenoError();
  }
  if (ot.estado === 'cerrada') throw new OtCerradaEnRutaError(ot.id);
  if (ot.estado === 'liberada') throw new OtLiberadaEnRutaError(ot.id);
}

/**
 * Bloquea las OT `ORDER BY id FOR UPDATE` (la del mensajero y, en un reubicado, la otra) y valida la escribible. La
 * primera escritura del mensajero pasa su OT de `enviada` a `iniciada`.
 */
export async function bloquearOtsDeRuta(tx: Tx, otId: string, otras: readonly string[], ctx: LogisticaCtx): Promise<{ ot: OtDeRuta; otras: Map<string, OtDeRuta> }> {
  const ids = [...new Set([otId, ...otras])];
  const filas = await tx.select(COLUMNAS_OT).from(O).where(inArray(O.id, ids)).orderBy(O.id).for('update');
  const ot = filas.find((f) => f.id === otId);
  if (!ot) throw new OtNoEncontradaError();
  await exigirOtEscribible(tx, ot, ctx);
  if (ot.estado === 'enviada') {
    const ahora = new Date();
    await tx.update(O).set({ estado: 'iniciada', iniciadaEn: ahora, iniciadaPorId: ctx.userId, version: sql`${O.version} + 1`, updatedAt: ahora })
      .where(eq(O.id, ot.id));
    ot.estado = 'iniciada';
  }
  return { ot, otras: new Map(filas.filter((f) => f.id !== otId).map((f) => [f.id, f])) };
}

// ── DTO de los ítems ────────────────────────────────────────────────────────────────────────────────────────────────

/** Ítems con su placa y su compañía (por el trámite del ítem), en el orden en que entraron a la OT. */
export async function itemsParadaDe(exec: DbOrTx, donde: SQL): Promise<Array<ItemParadaDto & { otId: string; documentoId: string }>> {
  const filas = await exec.select({
    otId: I.recogidaOtId, documentoId: I.documentoId, itemId: I.id, tramiteId: I.tramiteId, tipoDocumento: I.tipoDocumento,
    nombreDocumento: nombreDocumentoSql(I.tipoDocumento),
    placa: vehicles.plate, companiaId: clients.id, companiaNombre: clients.name, logisticaDestino: clients.logisticaDestino,
    estado: I.estado, origen: I.origen, marcadoEn: I.marcadoEn,
  }).from(I)
    .innerJoin(T, eq(T.id, I.tramiteId))
    .innerJoin(vehicles, eq(vehicles.id, T.vehiculoId))
    .innerJoin(clients, eq(clients.id, T.companiaId))
    .where(donde)
    .orderBy(asc(I.recogidaOtId), asc(I.createdAt), asc(I.id));
  return filas.map((f) => ({
    otId: f.otId, documentoId: f.documentoId, itemId: f.itemId, tramiteId: f.tramiteId,
    // `vehicles.plate` admite NULL en el esquema; un trámite en logística siempre trae placa (el contrato es `string`).
    tipoDocumento: f.tipoDocumento, nombreDocumento: f.nombreDocumento, placa: f.placa ?? '',
    compania: { id: f.companiaId, nombre: f.companiaNombre, logisticaDestino: f.logisticaDestino as DestinoLogistica },
    estado: f.estado as EstadoItemParada, origen: f.origen as OrigenItemRecogida, marcadoEn: f.marcadoEn ? f.marcadoEn.toISOString() : null,
  }));
}

const sinRuta = <X extends { otId: string; documentoId: string }>(x: X): Omit<X, 'otId' | 'documentoId'> => {
  const { otId: _o, documentoId: _d, ...resto } = x;
  return resto;
};

/** El `ItemParadaDto` de un ítem (la respuesta de marcar y del extra). */
export async function itemParadaDto(exec: DbOrTx, itemId: string): Promise<ItemParadaDto> {
  const [x] = await itemsParadaDe(exec, eq(I.id, itemId));
  if (!x) throw new ItemNoEncontradoError();
  return sinRuta(x);
}

// ── Paradas de «Mi ruta» (G1, G2) ───────────────────────────────────────────────────────────────────────────────────

/** Los extras de unas OT, como los relee la parada (G2): ítems `origen = 'extra'` y novedades del mensajero de la OT. */
async function extrasDe(exec: DbOrTx, ots: ReadonlyArray<{ id: string; mensajeroId: number }>): Promise<Map<string, ExtraParadaDto[]>> {
  const salida = new Map<string, ExtraParadaDto[]>(ots.map((o) => [o.id, []]));
  if (!ots.length) return salida;
  const ids = ots.map((o) => o.id);
  const mensajeroDe = new Map(ots.map((o) => [o.id, o.mensajeroId]));
  const items = await exec.select({ otId: I.recogidaOtId, itemId: I.id, documentoId: I.documentoId, placa: vehicles.plate, creadoEn: I.createdAt })
    .from(I).innerJoin(T, eq(T.id, I.tramiteId)).innerJoin(vehicles, eq(vehicles.id, T.vehiculoId))
    .where(and(inArray(I.recogidaOtId, ids), sql`${I.origen} = 'extra'`, inArray(I.estado, [...ESTADOS_ITEM_VIVOS])));
  const novedades = await exec.select({
    otId: N.recogidaOtId, id: N.id, tipo: N.tipo, documentoId: N.documentoId, creadoPorId: N.creadoPorId, creadoEn: N.creadoEn,
    placa: vehicles.plate, exclusionTipo: flitoLogisticaRecogidaExclusiones.tipo,
  }).from(N)
    .leftJoin(flitoLogisticaDocumentos, eq(flitoLogisticaDocumentos.id, N.documentoId))
    .leftJoin(vehicles, eq(vehicles.id, flitoLogisticaDocumentos.vehiculoId))
    .leftJoin(flitoLogisticaRecogidaExclusiones, eq(flitoLogisticaRecogidaExclusiones.id, N.exclusionId))
    .where(inArray(N.recogidaOtId, ids))
    .orderBy(asc(N.creadoEn), asc(N.id));
  const delMensajero = novedades.filter((n) => n.creadoPorId === mensajeroDe.get(n.otId));
  for (const it of items) {
    const suyas = delMensajero.filter((n) => n.otId === it.otId && n.documentoId === it.documentoId);
    const reubicada = suyas.find((n) => n.tipo === 'extra_reubicado');
    const excluida = suyas.find((n) => n.tipo === 'recogido_excluido');
    const previo: PrevioExtra | null = reubicada ? 'otra_parada' : excluida ? (excluida.exclusionTipo as PrevioExtra | null) : null;
    salida.get(it.otId)!.push({
      resultado: reubicada ? 'reubicado' : 'enlazado', previo, placa: it.placa ?? '', itemId: it.itemId,
      novedadId: (reubicada ?? excluida)?.id ?? null, creadoEn: it.creadoEn.toISOString(),
    });
  }
  const RESULTADO_DE_NOVEDAD: Readonly<Record<string, ResultadoExtra>> = { duplicado: 'duplicado', extra_sin_tramite: 'pendiente_tramite' };
  for (const n of delMensajero) {
    const resultado = RESULTADO_DE_NOVEDAD[n.tipo];
    if (!resultado) continue;
    salida.get(n.otId)!.push({ resultado, previo: null, placa: n.placa ?? '', itemId: null, novedadId: n.id, creadoEn: n.creadoEn.toISOString() });
  }
  for (const lista of salida.values()) lista.sort((a, b) => a.creadoEn.localeCompare(b.creadoEn));
  return salida;
}

/** Las paradas de «Mi ruta»: OT visibles con sus ítems vivos y sus extras. Tres consultas, sin N+1. */
export async function paradasDeRuta(ctx: LogisticaCtx): Promise<ParadaRutaDto[]> {
  const ots = await db.select({
    otId: O.id, mensajeroId: O.mensajeroId, estado: O.estado, iniciadaEn: O.iniciadaEn,
    recogidaId: R.id, recogidaNumero: R.numero, enviadaEn: R.enviadaEn,
    organismoCodigo: O.organismoCodigo, organismoNombre: organismosTransitoConfig.alias,
    mensajeroNombre: users.name, mensajeroProveedor: users.flitoProveedorId,
  }).from(O)
    .innerJoin(R, eq(R.id, O.recogidaId))
    .innerJoin(users, eq(users.id, O.mensajeroId))
    .leftJoin(organismosTransitoConfig, eq(organismosTransitoConfig.codigo, O.organismoCodigo))
    .where(otVisibleEnRuta(ctx))
    .orderBy(asc(R.enviadaEn), asc(O.organismoCodigo), asc(O.id));
  if (!ots.length) return [];
  const ids = ots.map((o) => o.otId);
  const items = await itemsParadaDe(db, and(inArray(I.recogidaOtId, ids), inArray(I.estado, [...ESTADOS_ITEM_VIVOS]))!);
  const extras = await extrasDe(db, ots.map((o) => ({ id: o.otId, mensajeroId: o.mensajeroId })));
  return ots.map((o) => ({
    otId: o.otId,
    recogida: { id: o.recogidaId, numero: o.recogidaNumero, enviadaEn: o.enviadaEn.toISOString() },
    organismo: { codigo: o.organismoCodigo, nombre: o.organismoNombre ?? o.organismoCodigo },
    estado: o.estado as ParadaRutaDto['estado'],
    iniciadaEn: o.iniciadaEn ? o.iniciadaEn.toISOString() : null,
    mensajero: { id: o.mensajeroId, nombre: nombreParaAlcance(ctx.alcance, o.mensajeroNombre, o.mensajeroProveedor) },
    documentos: items.filter((x) => x.otId === o.otId).map(sinRuta),
    extras: extras.get(o.otId) ?? [],
  }));
}

// ── Avance de la OT en «Hoy» (G9) [P11] ─────────────────────────────────────────────────────────────────────────────

/** «Ver documentos»: los ítems vivos de una OT. Al proveedor, solo OT de su proveedor (404 si no es suya). */
export async function itemsDeOt(otId: string, alcance: AlcanceResuelto): Promise<ItemOtDto[]> {
  const [ot] = await db.select({ id: O.id }).from(O)
    .where(and(eq(O.id, otId), condicionPorProveedor(O.proveedorLogisticaId, alcance))).limit(1);
  if (!ot) throw new OtNoEncontradaError();
  const items = await itemsParadaDe(db, and(eq(I.recogidaOtId, otId), inArray(I.estado, [...ESTADOS_ITEM_VIVOS]))!);
  return items.map((x) => ({
    itemId: x.itemId, tramiteId: x.tramiteId, tipoDocumento: x.tipoDocumento, nombreDocumento: x.nombreDocumento, placa: x.placa, companiaNombre: x.compania.nombre,
    estado: x.estado, origen: x.origen, marcadoEn: x.marcadoEn,
  }));
}

// ── Marcar un documento (G1) ────────────────────────────────────────────────────────────────────────────────────────

export interface ItemBloqueado { id: string; recogidaOtId: string; documentoId: string; tramiteId: string; estado: string; origen: string }

export async function bloquearItems(tx: Tx, ids: readonly string[]): Promise<ItemBloqueado[]> {
  if (!ids.length) return [];
  return tx.select({ id: I.id, recogidaOtId: I.recogidaOtId, documentoId: I.documentoId, tramiteId: I.tramiteId, estado: I.estado, origen: I.origen })
    .from(I).where(inArray(I.id, [...ids])).orderBy(I.id).for('update');
}

/** Documento del ítem y, si está `esperado` en otra OT, esa OT: hay que bloquearla con la suya, `ORDER BY id`. */
export async function otDeOtroItemEsperado(exec: DbOrTx, documentoId: string, otId: string): Promise<string | null> {
  const [x] = await exec.select({ otId: I.recogidaOtId }).from(I)
    .where(and(eq(I.documentoId, documentoId), sql`${I.estado} = 'esperado'`, sql`${I.recogidaOtId} <> ${otId}`)).limit(1);
  return x?.otId ?? null;
}

/** [N6] ¿Lo escaneado es ESTE documento? Su placa (la del vehículo del documento o de su trámite) o su n.º de licencia. Ilegible = no. */
async function escaneoDelDocumento(tx: Tx, documentoId: string, escaneo: EscaneoCuerpo): Promise<boolean> {
  let l: Lectura;
  try {
    l = leerEscaneo(escaneo);
  } catch (e) {
    if (e instanceof LogisticaError) return false;
    throw e;
  }
  const D = flitoLogisticaDocumentos;
  const coincide = [l.placa ? dePlaca(l.placa) : null, l.numeroLicencia ? eq(D.numeroLicencia, l.numeroLicencia) : null].filter((x): x is SQL => x !== null);
  if (!coincide.length) return false;
  const [x] = await tx.select({ id: D.id }).from(D)
    .leftJoin(T, eq(T.id, D.tramiteId))
    .leftJoin(vehicles, sql`${vehicles.id} = coalesce(${D.vehiculoId}, ${T.vehiculoId})`)
    .where(and(eq(D.id, documentoId), or(...coincide))).limit(1);
  return x !== undefined;
}

/**
 * [P2] Marca un documento de la parada. Respuesta `ItemParadaDto`. 404 si el ítem no existe; 403/409 de la OT (R9);
 * 409 `ITEM_DEVUELTO`, `ITEM_REUBICADO` y, en `→ recogido`, `DOCUMENTO_YA_RECOGIDO` (PT7), que deja la novedad
 * `duplicado` confirmada (el ítem no cambia), y `VERSION_OT` si la otra parada cambia dos veces (N2).
 */
export async function marcarItem(itemId: string, c: MarcarItemCuerpo, ctx: LogisticaCtx, clave: string | null): Promise<ResultadoRuta<ItemParadaDto>> {
  // Sin bloqueo: la OT del ítem (no cambia) y, para `→ recogido`, la otra OT que hay que bloquear con ella (orden de id).
  const [ref] = await db.select({ otId: I.recogidaOtId, documentoId: I.documentoId }).from(I).where(eq(I.id, itemId)).limit(1);
  if (!ref) throw new ItemNoEncontradoError();
  return conOtraParadaBloqueada(ref.otId, async () => {
    const otra = c.resultado === 'recogido' ? await otDeOtroItemEsperado(db, ref.documentoId, ref.otId) : null;
    return enTransaccionDeRuta<ItemParadaDto>(clave, async (tx) => {
      const { ot, otras } = await bloquearOtsDeRuta(tx, ref.otId, otra ? [otra] : [], ctx);
      const [item] = await bloquearItems(tx, [itemId]);
      if (!item) throw new ItemNoEncontradoError();
      if (item.estado === 'devuelto') throw new ItemDevueltoError(ot.id, item.id);
      if (item.estado === 'reubicado') throw new ItemReubicadoError(ot.id, item.id);
      let push = false;
      if (item.estado !== c.resultado) {
        // [PT7] El documento pudo salir en otra OT o excluirse mientras estaba `no_estaba`: lo físico manda.
        if (c.resultado === 'recogido') {
          const fisica = await recogerFisicamente(tx, ot, item.documentoId, item.id, new Set([ot.id, ...otras.keys()]), ctx);
          if (fisica.yaRecogido) return { error: fisica.yaRecogido, push: fisica.push };
          push = fisica.push;
        }
        const ahora = new Date();
        const escaneado = c.escaneo ? await escaneoDelDocumento(tx, item.documentoId, c.escaneo) : false;
        await tx.update(I).set({
          estado: c.resultado, marcadoPorId: ctx.userId, marcadoEn: ahora, updatedAt: ahora,
          ...(escaneado ? { escaneado: true } : {}),
        }).where(eq(I.id, item.id));
        // El número de sustrato leído completa el documento solo con `recogido` y solo si estaba vacío; el estado del
        // documento no cambia hasta el cierre.
        if (c.resultado === 'recogido' && c.numeroLt) {
          await tx.update(flitoLogisticaDocumentos).set({ numeroLt: c.numeroLt, updatedAt: ahora })
            .where(and(eq(flitoLogisticaDocumentos.id, item.documentoId), sql`${flitoLogisticaDocumentos.numeroLt} IS NULL`));
        }
      }
      return { status: 200, body: await itemParadaDto(tx, item.id), push };
    });
  });
}
