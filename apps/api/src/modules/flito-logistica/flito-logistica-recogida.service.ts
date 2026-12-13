// Épica #15021 (ADR-0062, bloque 1; diseño §7.1) — Configuración de la recogida: parámetros (D4, §14, Q1), festivos
// (D4), organismos en ruta y reapertura de un cierre histórico (depuración P-B). Lo operativo (pool, envío, devolución,
// lote, asignación) vive en sus propios archivos `flito-logistica-recogida.*.ts`.
//
// Ninguna de estas escrituras toma el candado del pool: no crean ni mueven documentos. Un festivo, un parámetro o un
// organismo fuera de ruta corrigen «Hoy» en la siguiente lectura (nada se guarda derivado).
import { and, asc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import type {
  FestivoCuerpo, FestivoDto, OrganismoEnRutaDto, OrganismoRutaDto, ParametrosRecogidaCuerpo, ParametrosRecogidaDto, ReabrirCierreHistoricoDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  flitoLogisticaCierresHistoricos, flitoLogisticaFestivos, flitoLogisticaRecogidaParametros, organismosTransitoConfig, users,
} from '../../db/schema.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import type { DbOrTx, LogisticaCtx } from './flito-logistica.base.js';
import {
  CierreHistoricoNoEncontradoError, FestivoDuplicadoError, FestivoNoEncontradoError, OrganismoNoEncontradoError,
} from './flito-logistica-recogida.errors.js';
import { nombreParaAlcance } from './flito-logistica-recogida.ots.js';

const P = flitoLogisticaRecogidaParametros;
const F = flitoLogisticaFestivos;
const SIN_ENLACE: AlcanceResuelto = { enlace: 'ninguno' };

// ── Parámetros ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** La fila única de parámetros (la siembra la 0359). Sin fila, los valores por defecto del esquema. */
export async function leerParametros(exec: DbOrTx = db, alcance: AlcanceResuelto = SIN_ENLACE): Promise<ParametrosRecogidaDto> {
  const [p] = await exec.select({
    diasAlertaSinRecoger: P.diasAlertaSinRecoger, diasAlertaEnFlit: P.diasAlertaEnFlit, tiposTramiteConPlaca: P.tiposTramiteConPlaca,
    actualizadoEn: P.actualizadoEn, nombre: users.name, proveedor: users.flitoProveedorId,
  }).from(P).leftJoin(users, eq(users.id, P.actualizadoPorId)).limit(1);
  if (!p) return { diasAlertaSinRecoger: 3, diasAlertaEnFlit: 3, tiposTramiteConPlaca: [], actualizadoEn: new Date(0).toISOString(), actualizadoPorNombre: null };
  return {
    diasAlertaSinRecoger: p.diasAlertaSinRecoger, diasAlertaEnFlit: p.diasAlertaEnFlit, tiposTramiteConPlaca: p.tiposTramiteConPlaca,
    actualizadoEn: p.actualizadoEn.toISOString(),
    actualizadoPorNombre: p.nombre === null ? null : (nombreParaAlcance(alcance, p.nombre, p.proveedor) || null),
  };
}

/** `PUT /parametros`. Los tipos de trámite se recortan y se deduplican: el orden de la lista no significa nada. */
export async function guardarParametros(c: ParametrosRecogidaCuerpo, ctx: LogisticaCtx): Promise<ParametrosRecogidaDto> {
  const tipos = [...new Set(c.tiposTramiteConPlaca.map((t) => t.trim()).filter(Boolean))];
  const valores = {
    diasAlertaSinRecoger: c.diasAlertaSinRecoger, diasAlertaEnFlit: c.diasAlertaEnFlit, tiposTramiteConPlaca: tipos,
    actualizadoPorId: ctx.userId, actualizadoEn: new Date(),
  };
  await db.insert(P).values({ unica: true, ...valores }).onConflictDoUpdate({ target: P.unica, set: valores });
  return leerParametros(db, ctx.alcance);
}

// ── Festivos (D4) ───────────────────────────────────────────────────────────────────────────────────────────────────

function aFestivo(f: { fecha: string; nombre: string; creadoEn: Date; creadoPor: string | null; proveedor: string | null }, a: AlcanceResuelto): FestivoDto {
  return { fecha: f.fecha, nombre: f.nombre, creadoEn: f.creadoEn.toISOString(), creadoPorNombre: nombreParaAlcance(a, f.creadoPor, f.proveedor) };
}

const columnasFestivo = { fecha: F.fecha, nombre: F.nombre, creadoEn: F.creadoEn, creadoPor: users.name, proveedor: users.flitoProveedorId };

export async function listarFestivos(anio: number, alcance: AlcanceResuelto = SIN_ENLACE): Promise<FestivoDto[]> {
  const filas = await db.select(columnasFestivo).from(F).leftJoin(users, eq(users.id, F.creadoPorId))
    .where(and(gte(F.fecha, `${anio}-01-01`), lte(F.fecha, `${anio}-12-31`))).orderBy(asc(F.fecha));
  return filas.map((f) => aFestivo(f, alcance));
}

/** 409 si el día ya está marcado (la fecha es la llave). */
export async function crearFestivo(c: FestivoCuerpo, ctx: LogisticaCtx): Promise<FestivoDto> {
  const [creado] = await db.insert(F).values({ fecha: c.fecha, nombre: c.nombre.trim(), creadoPorId: ctx.userId })
    .onConflictDoNothing({ target: F.fecha }).returning({ fecha: F.fecha });
  if (!creado) throw new FestivoDuplicadoError();
  const [f] = await db.select(columnasFestivo).from(F).leftJoin(users, eq(users.id, F.creadoPorId)).where(eq(F.fecha, c.fecha)).limit(1);
  return aFestivo(f!, ctx.alcance);
}

export async function borrarFestivo(fecha: string): Promise<{ fecha: string; nombre: string }> {
  const [borrado] = await db.delete(F).where(eq(F.fecha, fecha)).returning({ fecha: F.fecha, nombre: F.nombre });
  if (!borrado) throw new FestivoNoEncontradoError();
  return borrado;
}

// ── Organismos en ruta ──────────────────────────────────────────────────────────────────────────────────────────────

/** Tope defensivo del catálogo: hoy son ~120 organismos (todo el país anda por ~200). Solo evita una lista sin cota. */
export const MAX_ORGANISMOS_RUTA = 1000;

/** `GET /organismos` (§7.1): los activos con su bandera de ruta, por nombre; sin alias, al final y por código. */
export async function listarOrganismosRuta(): Promise<OrganismoRutaDto[]> {
  const O = organismosTransitoConfig;
  return db.select({ codigo: O.codigo, nombre: O.alias, enRuta: O.logisticaEnRuta }).from(O)
    .where(eq(O.activo, true)).orderBy(sql`${O.alias} ASC NULLS LAST`, asc(O.codigo)).limit(MAX_ORGANISMOS_RUTA);
}

/** Sin exclusiones automáticas: el «por correo» de un organismo fuera de ruta es derivado (situación 5 de §3.5). */
export async function cambiarOrganismoEnRuta(codigo: string, enRuta: boolean): Promise<OrganismoEnRutaDto> {
  const [o] = await db.update(organismosTransitoConfig).set({ logisticaEnRuta: enRuta })
    .where(eq(organismosTransitoConfig.codigo, codigo))
    .returning({ codigo: organismosTransitoConfig.codigo, enRuta: organismosTransitoConfig.logisticaEnRuta });
  if (!o) throw new OrganismoNoEncontradoError();
  return o;
}

// ── Cierres históricos (depuración P-B) ─────────────────────────────────────────────────────────────────────────────

/** Reabre el cierre vivo del trámite: vuelve a «Hoy» en la siguiente lectura si sigue cumpliendo la entrada. */
export async function reabrirCierreHistorico(tramiteId: string, motivo: string, ctx: LogisticaCtx): Promise<ReabrirCierreHistoricoDto> {
  const C = flitoLogisticaCierresHistoricos;
  const filas = await db.update(C).set({ revertidoEn: new Date(), revertidoPorId: ctx.userId, motivoReversion: motivo })
    .where(and(eq(C.tramiteId, tramiteId), isNull(C.revertidoEn))).returning({ id: C.id });
  if (!filas.length) throw new CierreHistoricoNoEncontradoError();
  return { reabierto: true };
}
