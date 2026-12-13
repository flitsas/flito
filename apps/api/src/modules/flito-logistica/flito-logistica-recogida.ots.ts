// Épica #15021 (ADR-0062, bloque 1; diseño §3.6 y §7.1) — Lecturas de recogidas y OT: las tarjetas de «Hoy», las OT
// del envío y la del cambio de mensajero comparten aquí su DTO (`OtRecogidaDto`, `RecogidaResumenDto`).
//
// «Las de hoy» se leen por `enviada_en` en hora de Bogotá: ninguna consulta asume una recogida por fecha (§12).
// Alcance: al proveedor, solo sus OT (y las recogidas que tienen alguna suya, contadas sobre las suyas). El nombre de un
// actor ajeno a su proveedor le llega vacío (ADR-0039 §7.2), con la misma forma del DTO.
import { and, asc, desc, eq, gte, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { EstadoOtRecogida, EstadoRecogida, OtRecogidaDto, RecogidaResumenDto } from '@operaciones/shared-types';
import {
  flitoLogisticaFestivos, flitoLogisticaRecogidaItems, flitoLogisticaRecogidaOts, flitoLogisticaRecogidas, flitoProveedores,
  organismosTransitoConfig, users,
} from '../../db/schema.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { condicionPorProveedor } from '../../shared/alcance-filas.js';
import type { DbOrTx } from './flito-logistica.base.js';
import { diasDesdeEntrada, fechaBogota, type Festivos } from './flito-logistica.dias-habiles.js';

const O = flitoLogisticaRecogidaOts;
const I = flitoLogisticaRecogidaItems;
const R = flitoLogisticaRecogidas;

export const ESTADOS_OT_ABIERTA: readonly EstadoOtRecogida[] = ['enviada', 'iniciada'];

/** Festivos (`AAAA-MM-DD`) entre dos fechas, ambas incluidas. Pocos: se leen una vez por petición. */
export async function festivosEntre(exec: DbOrTx, desde: string, hasta: string): Promise<Set<string>> {
  if (desde > hasta) return new Set();
  const filas = await exec.select({ fecha: flitoLogisticaFestivos.fecha }).from(flitoLogisticaFestivos)
    .where(and(gte(flitoLogisticaFestivos.fecha, desde), lte(flitoLogisticaFestivos.fecha, hasta)));
  return new Set(filas.map((f) => f.fecha));
}

/** ADR-0039 §7.2: al proveedor, el nombre de un actor que no es de su proveedor le llega vacío. */
export function nombreParaAlcance(a: AlcanceResuelto, nombre: string | null, actorProveedorId: string | null): string {
  if (a.enlace === 'proveedor' && (a.proveedorId === null || actorProveedorId !== a.proveedorId)) return '';
  return nombre ?? '';
}

/** `dia` de Bogotá de un instante como literal SQL comparable con `${col} AT TIME ZONE 'America/Bogota'`. */
export const diaBogotaSql = (col: SQL | typeof R.enviadaEn): SQL => sql`(${col} AT TIME ZONE 'America/Bogota')::date`;

/**
 * Las OT que cumplen `donde`, ya con el alcance aplicado, como `OtRecogidaDto`. `diasAbierta` = días hábiles desde el
 * envío (hasta hoy si sigue abierta; hasta su cierre o liberación si no). [OT-ABIERTA]: alerta desde el día hábil
 * siguiente al envío mientras siga `enviada` o `iniciada` (el aviso llega con el bloque 5; la liberación es manual).
 */
export async function otsDto(exec: DbOrTx, donde: SQL, alcance: AlcanceResuelto, ahora: Date, festivos?: Festivos): Promise<OtRecogidaDto[]> {
  const um = alias(users, 'um');
  const ua = alias(users, 'ua');
  const filas = await exec.select({
    id: O.id, recogidaId: O.recogidaId, numero: R.numero, enviadaEn: R.enviadaEn,
    organismoCodigo: O.organismoCodigo, organismoNombre: organismosTransitoConfig.alias,
    proveedorId: O.proveedorLogisticaId, proveedorNombre: flitoProveedores.nombre,
    mensajeroId: O.mensajeroId, mensajeroNombre: um.name, mensajeroProveedor: um.flitoProveedorId,
    asignadoPorNombre: ua.name, asignadoPorProveedor: ua.flitoProveedorId, asignadoEn: O.asignadoEn,
    estado: O.estado, iniciadaEn: O.iniciadaEn, cerradaEn: O.cerradaEn, liberadaEn: O.liberadaEn, version: O.version,
  }).from(O)
    .innerJoin(R, eq(R.id, O.recogidaId))
    .innerJoin(um, eq(um.id, O.mensajeroId))
    .innerJoin(ua, eq(ua.id, O.asignadoPorId))
    .leftJoin(organismosTransitoConfig, eq(organismosTransitoConfig.codigo, O.organismoCodigo))
    .leftJoin(flitoProveedores, eq(flitoProveedores.id, O.proveedorLogisticaId))
    .where(and(donde, condicionPorProveedor(O.proveedorLogisticaId, alcance)))
    .orderBy(desc(R.enviadaEn), asc(O.organismoCodigo), asc(O.id));
  if (!filas.length) return [];

  const cuentas = await exec.select({ otId: I.recogidaOtId, estado: I.estado, n: sql<number>`count(*)::int` })
    .from(I).where(inArray(I.recogidaOtId, filas.map((f) => f.id))).groupBy(I.recogidaOtId, I.estado);
  const cifra = (otId: string, estado: string) => cuentas.find((c) => c.otId === otId && c.estado === estado)?.n ?? 0;

  const hoy = fechaBogota(ahora);
  const desde = filas.reduce((min, f) => { const d = fechaBogota(f.enviadaEn); return d < min ? d : min; }, hoy);
  const fest = festivos ?? await festivosEntre(exec, desde, hoy);
  return filas.map((f) => {
    const abierta = ESTADOS_OT_ABIERTA.includes(f.estado as EstadoOtRecogida);
    const fin = abierta ? hoy : fechaBogota(f.cerradaEn ?? f.liberadaEn ?? ahora);
    const diasAbierta = diasDesdeEntrada(f.enviadaEn, fin, fest);
    return {
      id: f.id, recogidaId: f.recogidaId, recogidaNumero: f.numero, enviadaEn: f.enviadaEn.toISOString(),
      organismoCodigo: f.organismoCodigo, organismoNombre: f.organismoNombre ?? f.organismoCodigo,
      proveedor: { id: f.proveedorId, nombre: f.proveedorNombre ?? '' },
      mensajero: { id: f.mensajeroId, nombre: nombreParaAlcance(alcance, f.mensajeroNombre, f.mensajeroProveedor) },
      asignadoPorNombre: nombreParaAlcance(alcance, f.asignadoPorNombre, f.asignadoPorProveedor),
      asignadoEn: f.asignadoEn.toISOString(),
      estado: f.estado as EstadoOtRecogida, iniciadaEn: f.iniciadaEn ? f.iniciadaEn.toISOString() : null,
      cerradaEn: f.cerradaEn ? f.cerradaEn.toISOString() : null, // Épica #15021, bloque 2 (G9) [P11]: avance de la OT en «Hoy»
      diasAbierta, alerta: abierta && diasAbierta >= 1, version: f.version,
      cifras: { esperados: cifra(f.id, 'esperado'), recogidos: cifra(f.id, 'recogido'), noEstaba: cifra(f.id, 'no_estaba'), devueltos: cifra(f.id, 'devuelto') },
    };
  });
}

/** Las OT de «Hoy»: las `enviada` e `iniciada` de cualquier día, y las cerradas o liberadas hoy (Bogotá). */
export const otsDeHoySql = (hoy: string): SQL => or(
  inArray(O.estado, [...ESTADOS_OT_ABIERTA]),
  sql`(COALESCE(${O.cerradaEn}, ${O.liberadaEn}) AT TIME ZONE 'America/Bogota')::date = ${hoy}::date`,
)!;

/**
 * Tarjetas de recogida: las de hoy (también las anuladas) y las de días anteriores que siguen con una OT abierta.
 * `documentos` = los vigentes (ítems esperados o recogidos), `devueltos` = los que Operaciones devolvió, `ots` = cuántas tiene.
 */
export async function recogidasResumen(exec: DbOrTx, alcance: AlcanceResuelto, hoy: string): Promise<RecogidaResumenDto[]> {
  const delAlcance = condicionPorProveedor(O.proveedorLogisticaId, alcance);
  const filas = await exec.select({
    id: R.id, numero: R.numero, estado: R.estado, enviadaEn: R.enviadaEn,
    enviadaPorNombre: users.name, enviadaPorProveedor: users.flitoProveedorId,
  }).from(R).innerJoin(users, eq(users.id, R.enviadaPorId))
    .where(and(
      or(
        sql`${diaBogotaSql(R.enviadaEn)} = ${hoy}::date`,
        sql`EXISTS (SELECT 1 FROM ${O} WHERE ${O.recogidaId} = ${R.id} AND ${O.estado} IN ('enviada', 'iniciada'))`,
      ),
      delAlcance ? sql`EXISTS (SELECT 1 FROM ${O} WHERE ${O.recogidaId} = ${R.id} AND ${delAlcance})` : undefined,
    ))
    .orderBy(desc(R.enviadaEn));
  if (!filas.length) return [];
  const cuentas = await exec.select({
    recogidaId: O.recogidaId,
    ots: sql<number>`count(DISTINCT ${O.id})::int`,
    documentos: sql<number>`(count(${I.id}) FILTER (WHERE ${I.estado} IN ('esperado', 'recogido')))::int`,
    devueltos: sql<number>`(count(${I.id}) FILTER (WHERE ${I.estado} = 'devuelto'))::int`,
  }).from(O).leftJoin(I, eq(I.recogidaOtId, O.id))
    .where(and(inArray(O.recogidaId, filas.map((f) => f.id)), delAlcance))
    .groupBy(O.recogidaId);
  return filas.map((f) => {
    const c = cuentas.find((x) => x.recogidaId === f.id);
    return {
      id: f.id, numero: f.numero, estado: f.estado as EstadoRecogida, enviadaEn: f.enviadaEn.toISOString(),
      enviadaPorNombre: nombreParaAlcance(alcance, f.enviadaPorNombre, f.enviadaPorProveedor),
      documentos: c?.documentos ?? 0, devueltos: c?.devueltos ?? 0, ots: c?.ots ?? 0,
    };
  });
}
