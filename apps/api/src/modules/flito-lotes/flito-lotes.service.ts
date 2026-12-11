// FLITO Lotes — lote «entregado» para FLIT 2: FLITO arma, FLIT 2 aplica (Épica #14782, ADR-0057; supersede en parte
// ADR-0046). FLITO nunca escribe estado en FLIT 2: arma un lote de trámites listos, muestra un texto copiable que el
// operador pega en FLIT 2, y la lectura incremental de FLIT 2 trae el estado nuevo que `conciliarLotes()` reconcilia.
//
// RN-LOT-01/02: la regla de entrada vive en `flito-lotes.elegibilidad.ts` (SQL) y `motivoLote()`/`elegibleParaLote()`
//   (TS, junto a `decidir()`). La generación filtra en SQL y REVALIDA en TS; una fila que no pasa en TS se descarta con
//   un `log.warn` de paridad sin PII.
// RN-LOT-09: universo = la selección de la bandeja (ids) o «todo el filtro actual» (mismo parseo y mismos joins que el
//   listado: `filtrosDesdeQuery` + `idsListado`). Sin tope. n = universo, k = ítems del lote.
// RN-LOT-10: generación, anulación y conciliación se serializan con `pg_advisory_xact_lock`; además la base garantiza
//   a lo sumo un ítem `pendiente` por trámite (índice único parcial).
// RN-LOT-11: el texto copiable lleva solo `idFlit2` y radicado (sin placa, cédula ni nombre).
//   El texto copiable solo existe con el lote abierto (`generado`/`parcial`); anulado, expirado o aplicado → `texto: ''`.
// RN-LOT-12 (R2): «Anular lote» solo sobre un lote abierto: concilia primero (lo ya aplicado queda aplicado), libera
//   los pendientes (`retirado`) y cierra el lote como `anulado`. Los liberados pueden entrar a otro lote de inmediato.
import { and, asc, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import {
  codigoLote, ESTADO_DESTINO_LOTE, ESTADOS_LOTE_ABIERTO, VIGENCIA_LOTE_DIAS,
  type EstadoLote, type ItemLote, type ListadoItemsLote, type ListadoLotes, type LoteDetalle, type LoteResumen,
  type MotivoDescarteLote, type PrevisualizacionLote, type ResultadoItemLote,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoImpuestos, flitoLotesCambioEstado, flitoLotesCambioEstadoItems, flitoSoat, flitoTramites, users, vehicles,
} from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { elegibleParaLote, proyeccionCompuerta } from '../flito-compuerta/flito-compuerta.service.js';
import { idsListado, construirCondiciones, umbralBorradorDe, type FiltrosListado } from '../flito-tramites/flito-tramites.service.js';
import { condicionAlcanceTramites } from '../flito-tramites/flito-tramites.alcance.js';
import { ENTRADA_ESTADO_ACTUAL } from '../flito-tramites/flito-tramites.borrador.js';
import { CAMPOS_LOTE_FILA } from '../flito-tramites/flito-tramites.filtros-lote.js';
import { conJoinsConcesion, expresionesConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { MOTIVO_LOTE, ELEGIBLE_LOTE } from './flito-lotes.elegibilidad.js';
import { conciliarLotes, tomarCandadoLotes, type EjecutorLotes } from './flito-lotes.conciliacion.js';

const log = loggerFor('flito-lotes');
const T = flitoTramites, L = flitoLotesCambioEstado, IT = flitoLotesCambioEstadoItems;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface LotesCtx { userId: number; username: string; alcance: AlcanceResuelto }

/** Universo de la selección, ya parseado por la ruta. */
export type UniversoLote = { tipo: 'ids'; tramiteIds: string[] } | { tipo: 'filtro'; filtros: FiltrosListado };

export class LoteError extends Error {
  constructor(public status: number, message: string) { super(message); this.name = 'LoteError'; }
}
export class LoteVacioError extends LoteError {
  constructor(public previsualizacion: PrevisualizacionLote) {
    super(422, 'Ningún trámite de la selección cumple para entrar al lote');
    this.name = 'LoteVacioError';
  }
}
export class LoteNoEncontradoError extends LoteError {
  constructor() { super(404, 'El lote no existe'); this.name = 'LoteNoEncontradoError'; }
}
export class LoteCerradoError extends LoteError {
  constructor() { super(409, 'El lote ya está cerrado'); this.name = 'LoteCerradoError'; }
}
export class LoteConflictoError extends LoteError {
  constructor() { super(409, 'Otro lote tomó alguno de estos trámites. Vuelve a intentarlo.'); this.name = 'LoteConflictoError'; }
}

const TANDA_ITEMS = 1000;

// ───────────────────────────── Texto copiable ─────────────────────────────

/** Texto que el operador pega en FLIT 2. Cabecera + una línea `idFlit2<TAB>radicado` por ítem, en `orden`. */
export function textoLote(numero: number, items: readonly { idFlit2: string; radicado: string }[], destino = ESTADO_DESTINO_LOTE): string {
  const cabecera = `LOTE ${codigoLote(numero)} · destino=${destino} · n=${items.length}`;
  return [cabecera, ...items.map((i) => `${i.idFlit2}\t${i.radicado}`)].join('\n');
}

// ───────────────────────────── Universo y previsualización ─────────────────────────────

async function condicionUniverso(u: UniversoLote, alcance: AlcanceResuelto): Promise<SQL> {
  const porAlcance = condicionAlcanceTramites(alcance);
  if (u.tipo === 'ids') {
    // UN solo parámetro array (forma de `retirar-pendientes-autogestion.ts`): `inArray` emite un `$n` por id y pasado
    // de 65 535 revienta el límite de binds de Postgres (la selección no tiene tope).
    const ids = sql`${T.id} = ANY(${sql.param([...new Set(u.tramiteIds)])}::uuid[])`;
    return porAlcance ? and(ids, porAlcance)! : ids;
  }
  const conds = construirCondiciones(u.filtros, await umbralBorradorDe(u.filtros.alerta));
  if (porAlcance) conds.push(porAlcance);
  return inArray(T.id, idsListado().where(and(...conds)));
}

async function previsualizarEn(exec: EjecutorLotes, universo: SQL): Promise<PrevisualizacionLote> {
  // GROUP BY 1: el motivo lleva parámetros y repetir la expresión en el GROUP BY renumeraría los `$n`.
  const filas = await exec.select({
    motivo: MOTIVO_LOTE,
    n: sql<number>`count(*)::int`,
    nCompanias: sql<number>`count(DISTINCT ${T.companiaId})::int`,
  }).from(T)
    .leftJoin(clients, eq(T.companiaId, clients.id))
    .innerJoin(vehicles, eq(T.vehiculoId, vehicles.id))
    .leftJoin(flitoSoat, eq(T.soatId, flitoSoat.id))
    .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, T.id))
    .where(universo)
    .groupBy(sql`1`);
  const descartes: Partial<Record<MotivoDescarteLote, number>> = {};
  let n = 0, k = 0, nCompanias = 0;
  for (const f of filas) {
    n += f.n;
    if (f.motivo === 'elegible') { k = f.n; nCompanias = f.nCompanias; } else descartes[f.motivo as MotivoDescarteLote] = f.n;
  }
  return { n, k, nCompanias, descartes };
}

/** k de n y descartes por motivo. No escribe (la conciliación perezosa no corre aquí: `EN_LOTE_ABIERTO` mira `vence_en`). */
export async function previsualizarLote(u: UniversoLote, ctx: LotesCtx): Promise<PrevisualizacionLote> {
  return previsualizarEn(db, await condicionUniverso(u, ctx.alcance));
}

// ───────────────────────────── Lectura ─────────────────────────────

const N_PENDIENTES = sql<number>`(SELECT count(*)::int FROM ${IT} WHERE ${IT.loteId} = ${L.id} AND ${IT.resultado} = 'pendiente')`;
const ANULADO_POR = sql<string | null>`(SELECT ${users.name} FROM ${users} WHERE ${users.id} = ${L.anuladoPorId})`;

function seleccionResumen(exec: EjecutorLotes) {
  return exec.select({
    id: L.id, numero: L.numero, estado: L.estado, modoSeleccion: L.modoSeleccion, destino: L.estadoDestino,
    nSeleccionados: L.nSeleccionados, nItems: L.nItems, nAplicados: L.nAplicados, nCompanias: L.nCompanias,
    nPendientes: N_PENDIENTES, creadoPor: L.creadoPorNombre, creadoEn: L.creadoEn, venceEn: L.venceEn,
    cerradoEn: L.cerradoEn, anuladoPor: ANULADO_POR,
  }).from(L);
}
type FilaResumen = Awaited<ReturnType<ReturnType<typeof seleccionResumen>['where']>>[number];

function aResumen(f: FilaResumen): LoteResumen {
  const estado = f.estado as EstadoLote;
  return {
    id: f.id, numero: f.numero, codigo: codigoLote(f.numero), estado, abierto: ESTADOS_LOTE_ABIERTO.includes(estado),
    destino: ESTADO_DESTINO_LOTE, modoSeleccion: f.modoSeleccion,
    nSeleccionados: f.nSeleccionados, nItems: f.nItems, nAplicados: f.nAplicados, nPendientes: Number(f.nPendientes ?? 0),
    nCompanias: f.nCompanias, creadoPor: f.creadoPor, creadoEn: f.creadoEn.toISOString(), venceEn: f.venceEn.toISOString(),
    cerradoEn: f.cerradoEn ? f.cerradoEn.toISOString() : null, anuladoPor: f.anuladoPor ?? null,
  };
}

/** Lotes enviados, más recientes primero. `estados` vacío = todos. Concilia antes (perezoso). */
export async function listarLotes(q: { estados?: EstadoLote[]; page: number; pageSize: number }): Promise<ListadoLotes> {
  await conciliarLotes();
  const cond = q.estados?.length ? inArray(L.estado, q.estados) : undefined;
  const [{ total }] = await db.select({ total: count() }).from(L).where(cond);
  const filas = await seleccionResumen(db).where(cond).orderBy(desc(L.creadoEn), desc(L.id))
    .limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  return { items: filas.map(aResumen), total: Number(total), page: q.page, pageSize: q.pageSize };
}

async function detalleEn(exec: EjecutorLotes, loteId: string): Promise<LoteDetalle | null> {
  const [f] = await seleccionResumen(exec).where(eq(L.id, loteId)).limit(1);
  if (!f) return null;
  const resumen = aResumen(f);
  // RN-LOT-11: cerrado (anulado/expirado/aplicado) no hay texto; pegarlo movería trámites ya liberados.
  if (!resumen.abierto) return { ...resumen, texto: '' };
  const lineas = await exec.select({ idFlit2: IT.idFlit2, radicado: IT.radicado }).from(IT)
    .where(eq(IT.loteId, loteId)).orderBy(asc(IT.orden));
  return { ...resumen, texto: textoLote(f.numero, lineas) };
}

/** Detalle con el texto copiable. `null` si no existe. Concilia antes (perezoso). */
export async function detalleLote(loteId: string): Promise<LoteDetalle | null> {
  await conciliarLotes();
  return detalleEn(db, loteId);
}

/** Ítems del lote, filtrados por resultado. Proyecta la placa del trámite (la ruta registra el acceso PII). */
export async function itemsLote(
  loteId: string, q: { resultado: ResultadoItemLote[]; page: number; pageSize: number },
): Promise<ListadoItemsLote | null> {
  const [lote] = await db.select({ id: L.id }).from(L).where(eq(L.id, loteId)).limit(1);
  if (!lote) return null;
  const cond = and(eq(IT.loteId, loteId), inArray(IT.resultado, q.resultado));
  const [{ total }] = await db.select({ total: count() }).from(IT).where(cond);
  const filas = await conJoinsConcesion(db.select({
    tramiteId: IT.tramiteId, orden: IT.orden, idFlit2: IT.idFlit2, radicado: IT.radicado,
    companiaNombre: clients.name, concesion: expresionesConcesion().concesionNombre, transito: T.transitoNombreFlit,
    placa: T.plateComplete, resultado: IT.resultado,
    asignadoDesde: CAMPOS_LOTE_FILA.loteAsignadoDesde, flitEstadoActual: T.flitEstado,
    flitEstadoFinal: IT.flitEstadoFinal, conciliadoEn: IT.conciliadoEn,
  }).from(IT).$dynamic()
    .innerJoin(T, eq(T.id, IT.tramiteId))
    .leftJoin(clients, eq(clients.id, IT.companiaId)), IT.companiaId)
    .where(cond).orderBy(asc(IT.orden)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  const items: ItemLote[] = filas.map((f) => ({
    ...f, companiaNombre: f.companiaNombre ?? '—', concesion: f.concesion ?? null, asignadoDesde: f.asignadoDesde ?? null,
    conciliadoEn: f.conciliadoEn ? f.conciliadoEn.toISOString() : null,
  }));
  return { items, total: Number(total), page: q.page, pageSize: q.pageSize };
}

// ───────────────────────────── Generación ─────────────────────────────

const esUnicidad = (e: unknown): boolean => {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === '23505' || err?.cause?.code === '23505';
};

async function nombreDe(tx: Tx, userId: number, porDefecto: string): Promise<string> {
  const [u] = await tx.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  return (u?.name || porDefecto).slice(0, 150);
}

/**
 * Genera el lote: candado → conciliación → universo → elegibles (SQL + revalidación TS) → INSERT lote e ítems.
 * Lanza `LoteVacioError` (422) si k = 0. Devuelve el detalle con el texto copiable.
 */
export async function generarLote(u: UniversoLote, ctx: LotesCtx): Promise<LoteDetalle> {
  const universo = await condicionUniverso(u, ctx.alcance);
  try {
    return await db.transaction(async (tx) => {
      await tomarCandadoLotes(tx);
      await conciliarLotes(tx);
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(T).where(universo);
      const filas = await proyeccionCompuerta(tx)
        .where(and(universo, ELEGIBLE_LOTE))
        .orderBy(asc(ENTRADA_ESTADO_ACTUAL), asc(T.id))
        .for('share', { of: T });
      const elegibles = filas.filter((f) => elegibleParaLote(f));
      if (elegibles.length !== filas.length) {
        log.warn({ sql: filas.length, ts: elegibles.length }, 'paridad MOTIVO_LOTE/elegibleParaLote: filas descartadas en TS');
      }
      if (elegibles.length === 0) throw new LoteVacioError(await previsualizarEn(tx, universo));

      const companias = new Set(elegibles.map((f) => f.companiaId!));
      const [lote] = await tx.insert(L).values({
        modoSeleccion: u.tipo, nSeleccionados: n, nItems: elegibles.length,
        nCompanias: companias.size, creadoPorId: ctx.userId,
        creadoPorNombre: await nombreDe(tx, ctx.userId, ctx.username),
        venceEn: sql`now() + make_interval(days => ${VIGENCIA_LOTE_DIAS})`,
      }).returning({ id: L.id });
      for (let i = 0; i < elegibles.length; i += TANDA_ITEMS) {
        await tx.insert(IT).values(elegibles.slice(i, i + TANDA_ITEMS).map((f, j) => ({
          loteId: lote.id, tramiteId: f.tramiteId, orden: i + j + 1,
          idFlit2: f.idFlit2!, radicado: f.idFlit, companiaId: f.companiaId!,
        })));
      }
      return (await detalleEn(tx, lote.id))!;
    });
  } catch (e) {
    if (esUnicidad(e)) throw new LoteConflictoError();
    throw e;
  }
}

// ───────────────────────────── Anulación (R2) ─────────────────────────────

export interface ResultadoAnulacion { lote: LoteDetalle; liberados: number }

/** «Anular lote» (RN-LOT-12). 404 si no existe; 409 si ya está cerrado (también si la conciliación lo cerró). */
export async function anularLote(loteId: string, ctx: Pick<LotesCtx, 'userId'>): Promise<ResultadoAnulacion> {
  return db.transaction(async (tx) => {
    await tomarCandadoLotes(tx);
    const [antes] = await tx.select({ id: L.id }).from(L).where(eq(L.id, loteId)).limit(1);
    if (!antes) throw new LoteNoEncontradoError();
    await conciliarLotes(tx);
    const [lote] = await tx.select({ cerradoEn: L.cerradoEn }).from(L).where(eq(L.id, loteId)).limit(1);
    if (lote.cerradoEn) throw new LoteCerradoError();
    const liberados = await tx.update(IT).set({ resultado: 'retirado', conciliadoEn: sql`now()` })
      .where(and(eq(IT.loteId, loteId), eq(IT.resultado, 'pendiente'))).returning({ tramiteId: IT.tramiteId });
    await tx.update(L).set({
      estado: 'anulado', cerradoEn: sql`now()`, anuladoPorId: ctx.userId, actualizadoEn: sql`now()`,
    }).where(eq(L.id, loteId));
    return { lote: (await detalleEn(tx, loteId))!, liberados: liberados.length };
  });
}

/** Para el detalle del audit: «LT-0007 generado: 42 de 50 trámites, 3 compañías, destino entregado, selección filtro». */
export function detalleAuditGenerado(l: LoteDetalle): string {
  return `${l.codigo} generado: ${l.nItems} de ${l.nSeleccionados} trámites, ${l.nCompanias} compañías, ` +
    `destino ${l.destino}, selección ${l.modoSeleccion}`;
}
