// FLITO — viajes ADICIONALES de logística de un trámite (HU #12619, Feature #12617, épica #12244).
//
// El viaje 1 va incluido en la tarifa de logística; aquí viven los que se cobran aparte, en
// `flito_tramite_viajes_logistica`. Fichero hermano de flito-logistica.service.ts (que está contra
// su techo de max-lines y además su guarda de `escanear` ignora la excepción de autogestión).
//
// RN-01 — QUIÉN GESTIONA: solo se registran viajes si FLITO gestiona la logística del trámite
//         (`gestiona-logistica.ts`, el mismo predicado de la liquidación: la compañía no autogestiona
//         o hay excepción viva). Si no: 409 LOGISTICA_AUTOGESTIONADA; el GET responde
//         `gestionaLogistica: false` con cero viajes (ni el incluido).
// RN-02 — PRECIO: `inicial` copia la tarifa de logística vigente HOY de la compañía (snapshot en
//         `tarifa_vigente`, valor = tarifa; sin tarifa, o con tarifa en cero, → 422 y no se inserta).
//         `manual` fija el precio a mano, mayor que cero, y guarda la tarifa como referencia (NULL si no hay).
// RN-03 — Solo un trámite NO liquidado cambia de viajes: con fila en `flito_liquidaciones` (cualquier
//         estado; la reversa la borra) registrar y quitar son 409 TRAMITE_LIQUIDADO.
// RN-04 — La comprobación de RN-03, la de RN-01, el MAX(numero) y la escritura van en la MISMA
//         transacción, serializadas con `SELECT … FOR UPDATE` sobre `flito_tramites` (ADR-0017): la
//         liquidación toma el mismo bloqueo. Leer con `db` en vez de `tx` rompe la serialización
//         (mutante nombrado).
// RN-05 — NUMERACIÓN: `COALESCE(MAX(numero), 1) + 1` bajo el bloqueo; sin tope; no se renumera al
//         quitar (el 4 puede quedar sin 3). El UNIQUE (tramite_id, numero) es la red: un 23505 NO se
//         traduce a 409, se relanza (bajo el FOR UPDATE no debería ocurrir; si ocurre es un bug).
// RN-06 — Quitar es DELETE físico por (id, tramite_id); cero filas = inexistente, de otro trámite o
//         id que no es uuid, todos el mismo 404 VIAJE_NO_ENCONTRADO. El rastro queda en `audit`.
// RN-07 — Nada de esto sale en las actas ni en su PDF: es información de cobro, no de entrega.
//
// Épica #15055, B3 (ADR-0065, R1–R21):
//   · Cada viaje lleva una CAUSAL del catálogo «Motivos de viaje» (activa, de viaje adicional y que no sea del sistema) y
//     un GESTOR: el proveedor de logística, por id, o un tercero, con el nombre de su transportadora. Nunca los dos.
//   · Las filas de antes conservan su `motivo` por clave y quedan sin gestor: aquí no se escribe `motivo` nunca más.
//   · BLOQUEOS de `registrar`: compañía `FOR SHARE` → trámite `FOR UPDATE` → causal y proveedor `FOR SHARE`. La compañía va
//     primero porque quien quita un trámite de la cuenta la toma antes de contar sus viajes (R22).
//   · IDEMPOTENCIA: la clave se mira con el trámite ya bloqueado y se guarda en la misma transacción del viaje. Dos envíos
//     a la vez con la misma clave crean uno, y el segundo recibe el mismo viaje.

import { and, asc, desc, eq, gt, isNull, notInArray, sql, type SQL } from 'drizzle-orm';
import {
  nombreMotivoViaje,
  type GestorViaje, type GestorViajeCuerpo, type ModoPrecioViaje, type MotivoViajeLegado, type PrecioViajeCuerpo,
  type ViajeLogistica, type ViajesLogisticaDeTramite,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoExcepcionesAutogestion, flitoLiquidaciones, flitoLogisticaDocumentos, flitoLogisticaMotivosLlegada,
  flitoLogisticaTrasladoLts, flitoLogisticaTraslados, flitoProveedores, flitoProveedoresLogistica, flitoTramiteViajesLogistica,
  flitoTramites, users, vehicles,
} from '../../db/schema.js';
import { TRAMITE_VIVO, TramiteNoVigenteError } from '../../shared/tramite-vigente.js';
import { estadoPoolSql, normPlaca } from './flito-logistica.aprobado.js';
import { buscarIdempotencia, guardarIdempotencia } from './flito-logistica.idempotencia.js';
import { causalDeViajeSql } from './flito-logistica-motivos.service.js';
import {
  bloquearTramite, bloquearTramiteVivo, tramiteLiquidado, TramiteNoEncontradoError, type Ejecutor, type Tx,
} from '../finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js';
import { excepcionLogisticaViva, gestionaLogistica } from '../flito-liquidacion/gestiona-logistica.js';
import {
  ProveedorLogisticaNoUsableError, exigirProveedorLogisticaUsable,
} from '../flito-parametrizacion/flito-logistica-proveedor-compania.service.js';
import { tarifaDe } from '../flito-parametrizacion/flito-tarifas.service.js';

export { TramiteNoEncontradoError };

/** Error de dominio de los viajes; cada subclase fija el HTTP y el `codigo` del cuerpo. */
export class ViajeLogisticaError extends Error {
  constructor(mensaje: string, readonly status: number, readonly codigo: string) { super(mensaje); }
}
/** El trámite tiene liquidación (409, RN-03). */
export class TramiteLiquidadoViajeError extends ViajeLogisticaError {
  constructor() { super('Reversa la liquidación para cambiar los viajes', 409, 'TRAMITE_LIQUIDADO'); }
}
/** La compañía autogestiona la logística y el trámite no tiene excepción viva (409, RN-01). */
export class LogisticaAutogestionadaError extends ViajeLogisticaError {
  constructor() { super('La logística de esta compañía la gestiona el cliente; FLITO no registra viajes', 409, 'LOGISTICA_AUTOGESTIONADA'); }
}
/** `inicial` sin tarifa de logística vigente (422, RN-02). */
export class TarifaLogisticaNoConfiguradaError extends ViajeLogisticaError {
  constructor() { super('La compañía no tiene tarifa de logística vigente; fija el precio a mano o configura la tarifa', 422, 'TARIFA_LOGISTICA_NO_CONFIGURADA'); }
}
/** `inicial` con la tarifa en cero (422, R4): un viaje no se cobra en $0. */
export class TarifaEnCeroError extends ViajeLogisticaError {
  constructor() { super('La tarifa de la compañía está en $0. Escriba el valor', 422, 'TARIFA_EN_CERO'); }
}
/** La causal no existe, está inactiva, no es de viaje adicional o es del sistema (422, R5). */
export class CausalNoDisponibleError extends ViajeLogisticaError {
  constructor() { super('La causal no está disponible. Elija otra', 422, 'CAUSAL_NO_DISPONIBLE'); }
}
/** La causal pide texto («Otro») y no vino (400, R6). */
export class CausalRequeridaError extends ViajeLogisticaError {
  constructor() { super('Escriba la causal', 400, 'CAUSAL_REQUERIDA'); }
}
/** El proveedor elegido no existe, está inactivo o no presta logística (422, R7). */
export class ProveedorNoDisponibleError extends ViajeLogisticaError {
  constructor() { super('El proveedor de logística no está disponible. Elija otro', 422, 'PROVEEDOR_NO_DISPONIBLE'); }
}
/** Solo en el masivo (R17): se pidió el proveedor de la compañía y no tiene uno activo. */
export class SinProveedorError extends ViajeLogisticaError {
  constructor() { super('La compañía no tiene un proveedor de logística activo', 422, 'SIN_PROVEEDOR'); }
}
/** El viaje no existe en este trámite (404, RN-06). */
export class ViajeNoEncontradoError extends ViajeLogisticaError {
  constructor() { super('El viaje no existe en este trámite', 404, 'VIAJE_NO_ENCONTRADO'); }
}

const V = flitoTramiteViajesLogistica;
const M = flitoLogisticaMotivosLlegada;

/** Fila de la tabla con el nombre de quien registró, el de la causal y el del proveedor (LEFT JOIN). */
export interface FilaViaje {
  id: string; numero: number; modo: string; valor: string; tarifaVigente: string | null;
  /** Solo los viajes de antes de B3. */
  motivo: string | null;
  motivoId: string | null; motivoNombreCatalogo: string | null; motivoDetalle: string | null;
  gestor: string | null; proveedorId: string | null; proveedorNombre: string | null; transportadora: string | null;
  registradoPorId: number | null; registradoPorNombre: string | null; registradoEn: Date;
}

/** Quién hace el viaje. `proveedor_de_la_compania` es solo del masivo: cada placa toma el de su compañía (R17). */
export type GestorEntrada = GestorViajeCuerpo | { gestor: 'proveedor_de_la_compania' };
/** La causal y el gestor: en el masivo, comunes a la tanda. */
export type CausalYGestor = GestorEntrada & { motivoId: string; motivoDetalle?: string };
/** Lo que pide la ruta para registrar: la forma ya validada por Zod. */
export type EntradaViaje = PrecioViajeCuerpo & CausalYGestor;

const redondear = (n: number): number => Math.round(n * 100) / 100;
const aNumeric = (n: number): string => n.toFixed(2);

/**
 * La fila en la forma del contrato: `numeric` → `Number()`, fecha → ISO, nulos explícitos. Un viaje de antes de B3 sale con
 * su causal de siempre y sin gestor, aunque el catálogo cambie (ADR-0065, R28).
 */
export function aDto(f: FilaViaje): ViajeLogistica {
  return {
    id: f.id, numero: f.numero, modo: f.modo as ModoPrecioViaje, valor: Number(f.valor),
    tarifaVigente: f.tarifaVigente === null ? null : Number(f.tarifaVigente),
    motivoId: f.motivoId ?? null,
    motivoNombre: nombreMotivoViaje({ motivo: f.motivo as MotivoViajeLegado | null, motivoNombre: f.motivoNombreCatalogo }),
    motivoDetalle: f.motivoDetalle ?? null,
    gestor: (f.gestor ?? null) as GestorViaje | null, proveedorId: f.proveedorId ?? null, proveedorNombre: f.proveedorNombre ?? null,
    transportadora: f.transportadora ?? null,
    registradoPorId: f.registradoPorId ?? null, registradoPorNombre: f.registradoPorNombre ?? null,
    registradoEn: f.registradoEn.toISOString(),
  };
}

/** El trámite con lo que decide RN-01: su compañía, si autogestiona y si hay excepción viva. */
export interface ContextoLogistica { id: string; idFlit: string; companiaId: number | null; gestiona: boolean }

/**
 * Lee el trámite con su compañía y la excepción viva de logística (el mismo LEFT JOIN de la
 * liquidación), o TramiteNoEncontradoError. Sin bloqueo: en las mutaciones va DESPUÉS de
 * `bloquearTramite(tx)`, así que corre ya serializada.
 */
export async function contextoLogisticaDe(ejecutor: Ejecutor, tramiteId: string): Promise<ContextoLogistica> {
  const [f] = await ejecutor.select({
    id: flitoTramites.id, idFlit: flitoTramites.idFlit, companiaId: flitoTramites.companiaId,
    logisticaAutogestionable: clients.logisticaAutogestionable,
    excepcionViva: sql<boolean>`${flitoExcepcionesAutogestion.id} IS NOT NULL`,
  }).from(flitoTramites)
    .leftJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .leftJoin(flitoExcepcionesAutogestion, excepcionLogisticaViva())
    .where(eq(flitoTramites.id, tramiteId))
    .limit(1);
  if (!f) throw new TramiteNoEncontradoError();
  return {
    id: f.id, idFlit: f.idFlit, companiaId: f.companiaId ?? null,
    gestiona: gestionaLogistica(f.logisticaAutogestionable ?? null, Boolean(f.excepcionViva)),
  };
}

/** La tarifa de logística vigente HOY para la compañía (RN-02); null si no está configurada. */
async function tarifaLogisticaHoy(companiaId: number | null): Promise<number | null> {
  return (await tarifaDe(companiaId, 'logistica', null, null)).valor;
}

/** Los viajes que cumplen la condición, por `numero`, con los nombres del actor, la causal y el proveedor. */
async function consultarViajes(ejecutor: Ejecutor, donde: SQL): Promise<FilaViaje[]> {
  return ejecutor.select({
    id: V.id, numero: V.numero, modo: V.modo, valor: V.valor, tarifaVigente: V.tarifaVigente,
    motivo: V.motivo, motivoId: V.motivoId, motivoNombreCatalogo: M.nombre, motivoDetalle: V.motivoDetalle,
    // El perfil de logística comparte el id de su proveedor (tabla padre), que es quien tiene el nombre.
    gestor: V.gestor, proveedorId: V.proveedorLogisticaId, proveedorNombre: flitoProveedores.nombre, transportadora: V.transportadora,
    registradoPorId: V.registradoPorId, registradoPorNombre: users.name, registradoEn: V.registradoEn,
  }).from(V)
    .leftJoin(users, eq(users.id, V.registradoPorId))
    .leftJoin(M, eq(M.id, V.motivoId))
    .leftJoin(flitoProveedores, eq(flitoProveedores.id, V.proveedorLogisticaId))
    .where(donde)
    .orderBy(asc(V.numero));
}

/** Los viajes adicionales de un trámite, `ORDER BY numero ASC`. La liquidación los lee con su `tx` (HU #12618). */
export async function viajesDe(ejecutor: Ejecutor, tramiteId: string): Promise<FilaViaje[]> {
  return consultarViajes(ejecutor, eq(V.tramiteId, tramiteId));
}

/** El proveedor de logística de la compañía, para sugerirlo (R7): null si no tiene o si no se podría registrar con él. */
async function proveedorSugeridoDe(companiaId: number | null): Promise<ViajesLogisticaDeTramite['proveedorSugerido']> {
  if (companiaId === null) return null;
  const [p] = await db.select({ id: flitoProveedores.id, nombre: flitoProveedores.nombre }).from(clients)
    .innerJoin(flitoProveedores, eq(flitoProveedores.id, clients.flitoProveedorLogisticaId))
    .innerJoin(flitoProveedoresLogistica, eq(flitoProveedoresLogistica.id, flitoProveedores.id))
    .where(and(eq(clients.id, companiaId), eq(flitoProveedores.activo, true), isNull(flitoProveedores.deletedAt), isNull(flitoProveedoresLogistica.deletedAt)))
    .limit(1);
  return p ?? null;
}

/**
 * R12: el envío por paquetería o correo que el trámite ya tiene cobrado, el más reciente; null si no tiene. Es un aviso para
 * no cobrar dos veces lo mismo: no impide registrar. Un envío anulado o devuelto no cuenta, ni uno que no se cobra.
 */
export async function envioExternoDe(ejecutor: Ejecutor, tramiteId: string): Promise<ViajesLogisticaDeTramite['envioExterno']> {
  const L = flitoLogisticaTrasladoLts;
  const T = flitoLogisticaTraslados;
  const [envio] = await ejecutor.select({ medio: T.medio, transportadora: T.transportadora, valor: L.precio }).from(L)
    .innerJoin(T, eq(T.id, L.trasladoId))
    .innerJoin(flitoLogisticaDocumentos, eq(flitoLogisticaDocumentos.id, L.documentoId))
    .where(and(
      eq(flitoLogisticaDocumentos.tramiteId, tramiteId), eq(L.conceptoPrecio, 'costo_externo'), gt(L.precio, '0'),
      notInArray(L.estado, ['devuelto', 'anulado']), eq(T.legado, false),
    ))
    .orderBy(desc(L.createdAt), desc(L.id))
    .limit(1);
  if (!envio) return null;
  return { medio: envio.medio as 'paqueteria' | 'correo_externo', transportadora: envio.transportadora, valor: Number(envio.valor) };
}

/**
 * RN-03 para quien lee: la misma fila única de `flito_liquidaciones` que mira `tramiteLiquidado`, con su estado. Cualquier
 * fila bloquea; solo `facturado` se distingue, porque esa liquidación ya no se puede reversar.
 */
async function bloqueoDe(tramiteId: string): Promise<ViajesLogisticaDeTramite['bloqueo']> {
  const [fila] = await db.select({ estado: flitoLiquidaciones.estado }).from(flitoLiquidaciones)
    .where(eq(flitoLiquidaciones.tramiteId, tramiteId)).limit(1);
  if (!fila) return null;
  return fila.estado === 'facturado' ? 'facturado' : 'liquidado';
}

/** El GET: contexto, viajes, liquidación, tarifa de hoy y lo que se sugiere y se avisa al registrar. 404 si el trámite no existe. */
export async function listar(tramiteId: string): Promise<ViajesLogisticaDeTramite> {
  const ctx = await contextoLogisticaDe(db, tramiteId);
  const [bloqueo, tarifaVigente, proveedorSugerido, envioExterno] = await Promise.all([
    bloqueoDe(tramiteId), tarifaLogisticaHoy(ctx.companiaId), proveedorSugeridoDe(ctx.companiaId), envioExternoDe(db, tramiteId),
  ]);
  const base = {
    tramiteId: ctx.id, idFlit: ctx.idFlit, gestionaLogistica: ctx.gestiona, liquidado: bloqueo !== null, bloqueo, tarifaVigente,
    proveedorSugerido, envioExterno,
  };
  // Sin gestión no hay viajes, ni siquiera el incluido: la logística la hace el cliente.
  if (!ctx.gestiona) return { ...base, items: [], totalViajes: 0, totalAdicionales: 0 };
  const items = (await viajesDe(db, tramiteId)).map(aDto);
  return {
    ...base, items, totalViajes: 1 + items.length,
    totalAdicionales: redondear(items.reduce((acc, i) => acc + i.valor, 0)),
  };
}

/**
 * Lo que devuelve una mutación: el resultado y el `idFlit` para el `detail` de la auditoría. `replica`: la clave ya se había
 * usado y `viaje` es el de entonces; no se creó nada, así que no se audita otra vez.
 */
export interface Registrado { viaje: ViajeLogistica; idFlit: string; replica: boolean }
export interface Quitado { numero: number; modo: string; valor: number; idFlit: string }

/**
 * RN-03 y RN-01 del estado PROPIO del trámite (liquidado / logística autogestionada): el error de
 * dominio que `registrar` lanzaría, o null si es elegible. Fuente única: `registrar` y el masivo.
 */
export async function motivoNoElegible(
  ejecutor: Ejecutor, tramiteId: string,
): Promise<{ error: ViajeLogisticaError | null; ctx: ContextoLogistica | null }> {
  if (await tramiteLiquidado(ejecutor, tramiteId)) return { error: new TramiteLiquidadoViajeError(), ctx: null };
  const ctx = await contextoLogisticaDe(ejecutor, tramiteId);
  return { error: ctx.gestiona ? null : new LogisticaAutogestionadaError(), ctx };
}

/** La compañía, `FOR SHARE`, con su proveedor de logística. `id`: un número, o la subconsulta que lo lee del trámite. */
async function compartirCompania(tx: Tx, id: number | SQL): Promise<{ id: number; proveedorId: string | null } | null> {
  const [compania] = await tx.select({ id: clients.id, proveedorId: clients.flitoProveedorLogisticaId })
    .from(clients).where(eq(clients.id, id)).for('share').limit(1);
  return compania ?? null;
}

/** R5 y R6. `FOR SHARE` hasta el commit: no se desactiva mientras se registra. */
async function exigirCausal(tx: Tx, { motivoId, motivoDetalle }: Pick<CausalYGestor, 'motivoId' | 'motivoDetalle'>): Promise<void> {
  const [causal] = await tx.select({ exigeDetalle: M.exigeDetalle }).from(M)
    .where(and(eq(M.id, motivoId), causalDeViajeSql())).for('share').limit(1);
  if (!causal) throw new CausalNoDisponibleError();
  if (causal.exigeDetalle && motivoDetalle === undefined) throw new CausalRequeridaError();
}

/** R7, R8 y R17: las tres columnas del gestor. El proveedor, elegido o de la compañía, tiene que estar activo. */
async function resolverGestor(
  tx: Tx, entrada: GestorEntrada, proveedorDeLaCompania: string | null,
): Promise<{ gestor: GestorViaje; proveedorLogisticaId: string | null; transportadora: string | null }> {
  if (entrada.gestor === 'tercero') return { gestor: 'tercero', proveedorLogisticaId: null, transportadora: entrada.transportadora };
  const elegido = entrada.gestor === 'proveedor';
  const proveedorLogisticaId = elegido ? entrada.proveedorId : proveedorDeLaCompania;
  if (proveedorLogisticaId === null) throw new SinProveedorError();
  try {
    await exigirProveedorLogisticaUsable(tx, proveedorLogisticaId);
  } catch (e) {
    if (e instanceof ProveedorLogisticaNoUsableError) throw elegido ? new ProveedorNoDisponibleError() : new SinProveedorError();
    throw e;
  }
  return { gestor: 'proveedor', proveedorLogisticaId, transportadora: null };
}

/** RN-02, R2–R4: `inicial` copia la tarifa; `manual` trae su valor, que la ruta ya exige mayor que cero. */
function valorDe(entrada: PrecioViajeCuerpo, tarifa: number | null): number {
  if (entrada.modo === 'manual') return entrada.valor;
  if (tarifa === null) throw new TarifaLogisticaNoConfiguradaError();
  if (tarifa === 0) throw new TarifaEnCeroError();
  return tarifa;
}

/**
 * Registrar, todo en una transacción (RN-01..RN-05; ADR-0065 «Concurrencia»): compañía → trámite vivo → clave de idempotencia
 * → liquidado y quién gestiona → causal y proveedor → tarifa de hoy → MAX(numero)+1 → INSERT → guardar la clave.
 *
 * `clave`: la de la base, ya con el usuario y el trámite (la arma la ruta, o el masivo). Sin ella no hay réplica.
 */
export async function registrar(
  tramiteId: string, entrada: EntradaViaje, usuarioId: number | null, clave?: string,
): Promise<Registrado> {
  return db.transaction(async (tx: Tx) => {
    let compania = await compartirCompania(tx,
      sql`(SELECT ${flitoTramites.companiaId} FROM ${flitoTramites} WHERE ${flitoTramites.id} = ${tramiteId})`);
    const tramite = await bloquearTramiteVivo(tx, tramiteId); // Épica #14707 (T): sin viajes para un trámite muerto (409).
    const previa = clave === undefined ? null : await buscarIdempotencia(clave, tx);
    if (previa) return { viaje: previa.body as ViajeLogistica, idFlit: tramite.idFlit, replica: true };

    let { error, ctx } = await motivoNoElegible(tx, tramiteId);
    if (ctx !== null && ctx.companiaId !== null && ctx.companiaId !== compania?.id) {
      // FLIT le cambió la compañía al trámite entre los dos bloqueos: se bloquea la de ahora y se vuelve a mirar quién gestiona.
      compania = await compartirCompania(tx, ctx.companiaId);
      ({ error, ctx } = await motivoNoElegible(tx, tramiteId));
    }
    if (error || !ctx) throw error!;

    await exigirCausal(tx, entrada);
    const gestor = await resolverGestor(tx, entrada, compania?.proveedorId ?? null);
    const tarifa = await tarifaLogisticaHoy(ctx.companiaId);
    const valor = valorDe(entrada, tarifa);
    const [{ siguiente }] = await tx.select({ siguiente: sql<number>`COALESCE(MAX(${V.numero}), 1) + 1` })
      .from(V).where(eq(V.tramiteId, tramiteId));
    // Un 23505 del UNIQUE (tramite_id, numero) se RELANZA (RN-05): bajo el bloqueo no debería darse.
    const [{ id }] = await tx.insert(V).values({
      tramiteId, numero: Number(siguiente), modo: entrada.modo, valor: aNumeric(valor),
      tarifaVigente: tarifa === null ? null : aNumeric(tarifa),
      motivoId: entrada.motivoId, motivoDetalle: entrada.motivoDetalle ?? null, ...gestor, registradoPorId: usuarioId,
    }).returning({ id: V.id });
    const [fila] = await consultarViajes(tx, eq(V.id, id));
    const viaje = aDto(fila!);
    if (clave !== undefined) await guardarIdempotencia(clave, 201, viaje, tx);
    return { viaje, idFlit: tramite.idFlit, replica: false };
  });
}

/**
 * Quitar: bloqueo del trámite → guarda de liquidado → DELETE por (id, tramite_id) con RETURNING para
 * auditar (RN-06). Cero filas = inexistente o de otro trámite. No renumera (RN-05).
 */
export async function quitar(tramiteId: string, viajeId: string): Promise<Quitado> {
  return db.transaction(async (tx: Tx) => {
    const tramite = await bloquearTramite(tx, tramiteId);
    if (await tramiteLiquidado(tx, tramiteId)) throw new TramiteLiquidadoViajeError();
    const [borrado] = await tx.delete(V)
      .where(and(eq(V.id, viajeId), eq(V.tramiteId, tramiteId)))
      .returning({ numero: V.numero, modo: V.modo, valor: V.valor });
    if (!borrado) throw new ViajeNoEncontradoError();
    return { numero: borrado.numero, modo: borrado.modo, valor: Number(borrado.valor), idFlit: tramite.idFlit };
  });
}

// ── Registro masivo (HU #14127, ADR-0030 §17.2; ADR-0065, R15–R21) ─────────────
// Varias LT en una operación, cada una con su valor (modo `manual`); la causal y el gestor son los mismos para todas.
// La LT pertenece a un VEHÍCULO: cada ítem trae la placa y se resuelve el TRÁMITE del vehículo, Entregado o Aprobado, vivo y
// no retenido (los del pool de «Hoy»). Uno elegible → se usa; ninguno → NO_ENCONTRADO; varios → VARIOS_TRAMITES_APROBADOS con
// los candidatos (ids opacos + idFlit, sin PII). El código conserva su nombre de cuando solo entraban los aprobados.
// El masivo NUNCA crea LT pendientes. NO es todo-o-nada: cada LT corre por `registrar` (RN-01..RN-05, su propia transacción y
// bloqueo), así que una liquidada o autogestionada se rechaza sola. Lo común (la causal y el proveedor elegido) se mira antes:
// si no sirve, falla toda la petición. La placa es PII cuasi-identificante: llega en el body, se devuelve solo a quien la envió
// y nunca se loguea ni entra a la clave de idempotencia.

/** Tope de LT por operación masiva (AC4; a confirmar con el PO). */
export const MAX_LT_POR_OPERACION = 200;

export interface ItemMasivo { placa: string; valor: number }
export interface CandidatoMasivo { tramiteId: string; idFlit: string }
export interface RechazoMasivo { placa: string; motivo: string; codigo: string; candidatos?: CandidatoMasivo[] }
export interface CreadoMasivo {
  placa: string; tramiteId: string; idFlit: string; viaje: ViajeLogistica;
  /** R21: el trámite ya tenía un envío cobrado por paquetería o correo. */
  envioExterno: boolean;
}
export interface ResultadoMasivo { creados: CreadoMasivo[]; rechazados: RechazoMasivo[] }
export interface OpcionesMasivo {
  /** El alcance por compañía: un trámite ajeno ni se usa ni se lista como candidato (sin oráculo). */
  permitido?: (tramiteId: string) => Promise<boolean>;
  /** La clave general de la tanda, ya con el usuario. Cada viaje guarda la suya, con el trámite detrás (R20). */
  clave?: string;
  /** Tras el commit de cada viaje nuevo, antes del siguiente: si la tanda se corta, lo creado ya quedó auditado. */
  alCrear?: (creado: Pick<CreadoMasivo, 'idFlit' | 'viaje'>) => Promise<void>;
}

/** Trámites Entregados o Aprobados del vehículo con esa placa (normalizada), vivos y no retenidos (R15). */
async function tramitesDePlaca(placaNorm: string): Promise<CandidatoMasivo[]> {
  if (placaNorm === '') return [];
  return db.select({ tramiteId: flitoTramites.id, idFlit: flitoTramites.idFlit })
    .from(flitoTramites)
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .where(and(estadoPoolSql, TRAMITE_VIVO(), sql`upper(replace(${vehicles.plate}, '-', '')) = ${placaNorm}`))
    .orderBy(asc(flitoTramites.idFlit));
}

/** Por qué una placa no se registra, o null si el error no es de dominio (y entonces se relanza). */
function rechazoDe(e: unknown): Omit<RechazoMasivo, 'placa'> | null {
  if (e instanceof TramiteNoEncontradoError) return { motivo: 'No encontrado: el trámite ya no existe', codigo: 'NO_ENCONTRADO' };
  // Se anuló en FLIT entre buscarlo y bloquearlo: se rechaza esa placa, no la tanda entera.
  if (e instanceof TramiteNoVigenteError) return { motivo: e.message, codigo: e.code };
  if (e instanceof ViajeLogisticaError) return { motivo: e.message, codigo: e.codigo };
  return null;
}

/**
 * Registra cada item en orden. Un reintento con la misma `clave` devuelve en `creados` lo que el primer intento alcanzó a
 * registrar, sin crearlo ni auditarlo otra vez. Un error que no sea de dominio se relanza.
 */
export async function registrarMasivo(
  items: ItemMasivo[], comun: CausalYGestor, usuarioId: number | null,
  { permitido = async () => true, clave, alCrear = async () => {} }: OpcionesMasivo = {},
): Promise<ResultadoMasivo> {
  await db.transaction(async (tx: Tx) => {
    await exigirCausal(tx, comun);
    if (comun.gestor === 'proveedor') await resolverGestor(tx, comun, null);
  });

  const claveDe = (tramiteId: string) => (clave === undefined ? undefined : `${clave}:${tramiteId}`);
  const resultado: ResultadoMasivo = { creados: [], rechazados: [] };
  const agregar = async (placa: string, tramiteId: string, { viaje, idFlit }: Pick<Registrado, 'viaje' | 'idFlit'>) => {
    resultado.creados.push({ placa, tramiteId, idFlit, viaje, envioExterno: await envioExternoDe(db, tramiteId) !== null });
  };

  for (const { placa: bruta, valor } of items) {
    const placa = normPlaca(bruta);
    const rechazar = (r: Omit<RechazoMasivo, 'placa'>) => { resultado.rechazados.push({ placa, ...r }); };
    try {
      const permitidos: CandidatoMasivo[] = [];
      for (const c of await tramitesDePlaca(placa)) if (await permitido(c.tramiteId)) permitidos.push(c);

      // Antes que la elegibilidad: lo ya registrado con esta clave sigue siendo suyo aunque desde entonces se haya liquidado.
      const registrado = await registradoConClave(permitidos, claveDe);
      if (registrado) { await agregar(placa, registrado.tramiteId, registrado); continue; }

      // Solo cuentan los ELEGIBLES (mismo predicado que `registrar`: no liquidado y logística gestionada por FLITO). 0
      // elegibles: con un único trámite se rechaza con el motivo de su RN; con varios y ninguno elegible, NO_ENCONTRADO
      // (no hay a cuál apuntar; lo más simple).
      const candidatos: CandidatoMasivo[] = [];
      let unicoError: ViajeLogisticaError | null = null;
      for (const c of permitidos) {
        const { error } = await motivoNoElegible(db, c.tramiteId);
        if (error) unicoError = error; else candidatos.push(c);
      }
      if (candidatos.length > 1) {
        rechazar({
          codigo: 'VARIOS_TRAMITES_APROBADOS', candidatos,
          motivo: 'La placa tiene varios trámites. Registre el viaje desde el detalle del que corresponda',
        });
        continue;
      }
      const [elegido] = candidatos;
      if (!elegido) {
        rechazar(permitidos.length === 1 && unicoError
          ? { motivo: unicoError.message, codigo: unicoError.codigo }
          : { motivo: 'No encontramos un trámite entregado o aprobado con esta placa', codigo: 'NO_ENCONTRADO' });
        continue;
      }
      const nuevo = await registrar(elegido.tramiteId, { modo: 'manual', valor, ...comun }, usuarioId, claveDe(elegido.tramiteId));
      if (!nuevo.replica) await alCrear(nuevo);
      await agregar(placa, elegido.tramiteId, nuevo);
    } catch (e) {
      const rechazo = rechazoDe(e);
      if (!rechazo) throw e;
      rechazar(rechazo);
    }
  }
  return resultado;
}

/** El viaje que esta misma clave ya registró en alguno de esos trámites, o null. */
async function registradoConClave(
  tramites: CandidatoMasivo[], claveDe: (tramiteId: string) => string | undefined,
): Promise<(CandidatoMasivo & { viaje: ViajeLogistica }) | null> {
  for (const t of tramites) {
    const clave = claveDe(t.tramiteId);
    const previa = clave === undefined ? null : await buscarIdempotencia(clave);
    if (previa) return { ...t, viaje: previa.body as ViajeLogistica };
  }
  return null;
}
