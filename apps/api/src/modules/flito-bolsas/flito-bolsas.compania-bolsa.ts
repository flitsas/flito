// FLITO — lecturas de las bolsas de COMPAÑÍA por bolsa (Bug #14815, ADR-0053, diseño D.4; migración 0322).
//
// Desde la 0322 una compañía puede tener VARIAS bolsas, así que saldo, libro, cierres y extracto se leen por
// `bolsa_id`, no por compañía. Las rutas heredadas `/:companiaId/*` siguen funcionando: reciben un `bolsaId`
// opcional y lo resuelve `bolsaIdDeCompania` (libro): con UNA bolsa se usa esa (compatibilidad 1:1 intacta);
// con varias y sin `bolsaId` → 409 `bolsa_ambigua` con las bolsas elegibles.
// `consolidado`, `riesgo` y `alertas` dan UNA fila por bolsa, con su `id` y su nombre propio (`bolsaNombre`).
//
// Archivo aparte de `flito-bolsas.service.ts`, que está sobre el techo de max-lines (solo puede bajar): este
// archivo no importa de él (el servicio importa y re-exporta de aquí).
import { and, desc, eq, getTableColumns, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { clients, flitoBolsasUnicas, flitoBolsasUnicasCierres, flitoBolsasUnicasMovimientos, flitoTramites } from '../../db/schema.js';
import { aIso } from '../../shared/utils/fecha-rango.js';
import {
  type AlertaBolsa, type BolsaConRiesgo, type BolsaDto, type CierreDto, CLAVE_AGRUPACION_SIN_ASIGNAR, type ExtractoCliente,
  type LineaAgrupada, type MovimientoBolsaDto, NIVEL_RIESGO_BOLSA_LABEL, nivelRiesgoDe, NivelRiesgoBolsa, porcentajeSaldo,
} from '@operaciones/shared-types';
import { conExtras } from './flito-bolsas.movimiento-extras.js';
import { aMovimientoDto, bolsaIdDeCompania, num, redondear } from './flito-bolsas.libro.js';

/**
 * HU #13426 (AC2/AC9): acota un AGREGADO a la compañía del enlace. `undefined` = global (sin enlace);
 * `null` = cero filas (enlace sin compañía, o que no es de compañía). Lo calcula `companiaDeAlcance`.
 */
export type CompaniaDeAlcance = number | null | undefined;
export function soloCompania(col: AnyColumn, companiaId: CompaniaDeAlcance): SQL | undefined {
  if (companiaId === undefined) return undefined;
  return companiaId === null ? sql`false` : eq(col, companiaId);
}

/** Movimientos del libro de la bolsa (join a la bolsa: el libro no lleva compania_id). */
export const MOV_DE_BOLSA = eq(flitoBolsasUnicasMovimientos.bolsaId, flitoBolsasUnicas.id);

/** Suma de entradas o salidas del libro, para los agregados. */
export const sumaDe = (tipo: 'entrada' | 'salida') =>
  sql<string>`coalesce(sum(case when ${flitoBolsasUnicasMovimientos.tipo} = ${tipo} then ${flitoBolsasUnicasMovimientos.valor} else 0 end), 0)`;

/**
 * Bug #14815: `BolsaDto` con el nombre PROPIO de la bolsa. `bolsaNombre` viaja en el JSON aunque el contrato
 * (`BolsaDto`/`BolsaConRiesgo` en shared-types) aún no lo declare: es aditivo y la UI lo necesita para distinguir
 * dos bolsas de la misma compañía.
 */
export type BolsaNombrada = BolsaDto & { bolsaNombre: string };
export type BolsaConRiesgoNombrada = BolsaConRiesgo & { bolsaNombre: string };

const COLUMNAS_BOLSA_DTO = {
  id: flitoBolsasUnicas.id,
  nombre: flitoBolsasUnicas.nombre,
  companiaId: flitoBolsasUnicas.companiaId,
  companiaNombre: clients.name,
  saldo: flitoBolsasUnicas.saldo,
  ultimaRecargaValor: flitoBolsasUnicas.ultimaEntradaValor,
  ultimaRecargaEn: flitoBolsasUnicas.ultimaEntradaEn,
};

type FilaBolsaDto = {
  id: string; nombre: string; companiaId: number | null; companiaNombre: string; saldo: string;
  ultimaRecargaValor: string | null; ultimaRecargaEn: Date | null;
};

function aBolsaDto(f: FilaBolsaDto): BolsaNombrada {
  return {
    id: f.id,
    bolsaNombre: f.nombre,
    companiaId: f.companiaId as number, // alcance 'compania' ⇒ no nulo (CHECK de forma)
    companiaNombre: f.companiaNombre,
    saldo: num(f.saldo),
    ultimaRecargaValor: f.ultimaRecargaValor === null ? null : num(f.ultimaRecargaValor),
    // aIso y no .toISOString(): el tipo declarado no garantiza que la columna llegue como Date.
    ultimaRecargaEn: aIso(f.ultimaRecargaEn),
  };
}

/** Bolsa `bolsaId` de la compañía (o su única bolsa) con el nombre de la compañía; null si no tiene ninguna. */
export async function bolsaDe(companiaId: number, bolsaId?: string): Promise<BolsaNombrada | null> {
  const id = await bolsaIdDeCompania(db, companiaId, bolsaId);
  if (!id) return null;
  const [fila] = await db.select(COLUMNAS_BOLSA_DTO).from(flitoBolsasUnicas)
    .innerJoin(clients, eq(flitoBolsasUnicas.companiaId, clients.id))
    .where(eq(flitoBolsasUnicas.id, id)).limit(1);
  return fila ? aBolsaDto(fila) : null;
}

export interface FiltroMovimientos {
  periodo?: string;
  limite?: number;
}

/** Libro de la bolsa, del movimiento más reciente al más antiguo. Sin bolsa → vacío. */
export async function movimientosDe(
  companiaId: number, filtro: FiltroMovimientos = {}, bolsaId?: string,
): Promise<MovimientoBolsaDto[]> {
  const id = await bolsaIdDeCompania(db, companiaId, bolsaId);
  if (!id) return [];
  const condiciones = [eq(flitoBolsasUnicasMovimientos.bolsaId, id)];
  if (filtro.periodo) condiciones.push(eq(flitoBolsasUnicasMovimientos.periodo, filtro.periodo));
  // El join trae el id de FLIT, que es como Operaciones nombra el trámite.
  const filas = await db
    .select({ m: flitoBolsasUnicasMovimientos, idFlit: flitoTramites.idFlit })
    .from(flitoBolsasUnicasMovimientos)
    .leftJoin(flitoTramites, eq(flitoBolsasUnicasMovimientos.tramiteId, flitoTramites.id))
    .where(and(...condiciones))
    .orderBy(desc(flitoBolsasUnicasMovimientos.createdAt))
    .limit(Math.min(filtro.limite ?? 200, 500));
  return conExtras(filas.map((f) => aMovimientoDto(f.m, companiaId, f.idFlit)));
}

export function aCierreDto(c: typeof flitoBolsasUnicasCierres.$inferSelect, companiaId: number): CierreDto {
  return {
    id: c.id,
    companiaId,
    periodo: c.periodo,
    saldoInicial: num(c.saldoInicial),
    totalEntradas: num(c.totalEntradas),
    totalSalidas: num(c.totalSalidas),
    saldoFinal: num(c.saldoFinal),
    movimientos: c.movimientos,
    observaciones: c.observaciones,
    cerradoPorNombre: c.cerradoPorNombre,
    cerradoEn: aIso(c.cerradoEn) ?? '',
  };
}

/** Cierres de la bolsa, del más reciente al más antiguo. Sin bolsa → vacío. */
export async function cierresDe(companiaId: number, bolsaId?: string): Promise<CierreDto[]> {
  const id = await bolsaIdDeCompania(db, companiaId, bolsaId);
  if (!id) return [];
  const filas = await db.select(getTableColumns(flitoBolsasUnicasCierres)).from(flitoBolsasUnicasCierres)
    .where(eq(flitoBolsasUnicasCierres.bolsaId, id))
    .orderBy(desc(flitoBolsasUnicasCierres.periodo));
  return filas.map((f) => aCierreDto(f, companiaId));
}

/** Agrupa el libro de UNA bolsa por una columna, sumando entradas y salidas por separado. */
async function agrupar(
  bolsaId: string,
  columna: typeof flitoBolsasUnicasMovimientos.organismoCodigo | typeof flitoBolsasUnicasMovimientos.concepto,
  periodo?: string,
): Promise<LineaAgrupada[]> {
  const condiciones = [eq(flitoBolsasUnicasMovimientos.bolsaId, bolsaId)];
  if (periodo) condiciones.push(eq(flitoBolsasUnicasMovimientos.periodo, periodo));
  const filas = await db
    .select({ clave: columna, entradas: sumaDe('entrada'), salidas: sumaDe('salida'), movimientos: sql<number>`count(*)::int` })
    .from(flitoBolsasUnicasMovimientos)
    .where(and(...condiciones))
    .groupBy(columna);
  return filas.map((f) => ({
    // `null` es una agrupación legítima: las recargas no tienen organismo ni concepto.
    clave: f.clave ?? CLAVE_AGRUPACION_SIN_ASIGNAR,
    entradas: redondear(num(f.entradas)),
    salidas: redondear(num(f.salidas)),
    movimientos: f.movimientos,
  }));
}

/**
 * Extracto de la bolsa: el saldo con su consumo desglosado por organismo y por concepto (HU #11124 AC1). Los
 * desgloses salen del mismo libro que produce el saldo, así que cuadran por construcción. Sin bolsa → ceros.
 */
export async function extractoDe(companiaId: number, periodo?: string, bolsaId?: string): Promise<ExtractoCliente> {
  const id = await bolsaIdDeCompania(db, companiaId, bolsaId);
  if (!id) return { companiaId, saldoActual: 0, totalEntradas: 0, totalSalidas: 0, porOrganismo: [], porConcepto: [] };
  const condiciones = [eq(flitoBolsasUnicasMovimientos.bolsaId, id)];
  if (periodo) condiciones.push(eq(flitoBolsasUnicasMovimientos.periodo, periodo));
  const [totales] = await db.select({ entradas: sumaDe('entrada'), salidas: sumaDe('salida') })
    .from(flitoBolsasUnicasMovimientos).where(and(...condiciones));
  const [porOrganismo, porConcepto, bolsa] = await Promise.all([
    agrupar(id, flitoBolsasUnicasMovimientos.organismoCodigo, periodo),
    agrupar(id, flitoBolsasUnicasMovimientos.concepto, periodo),
    bolsaDe(companiaId, id),
  ]);
  return {
    companiaId,
    saldoActual: bolsa?.saldo ?? 0,
    totalEntradas: redondear(num(totales?.entradas ?? '0')),
    totalSalidas: redondear(num(totales?.salidas ?? '0')),
    porOrganismo,
    porConcepto,
  };
}

// ─────────────── Nivel de riesgo del saldo y alertas (HU #11125) ─────────────

function conRiesgo(b: BolsaNombrada): BolsaConRiesgoNombrada {
  return {
    ...b,
    nivel: nivelRiesgoDe(b.saldo, b.ultimaRecargaValor),
    porcentaje: porcentajeSaldo(b.saldo, b.ultimaRecargaValor),
    // Los totales del periodo solo los calcula el listado del tablero; `null` = «no se preguntó».
    entradasPeriodo: null,
    salidasPeriodo: null,
  };
}

/** Bolsa (`bolsaId` o la única) con su nivel de riesgo ya clasificado. */
export async function bolsaConRiesgoDe(companiaId: number, bolsaId?: string): Promise<BolsaConRiesgoNombrada | null> {
  const b = await bolsaDe(companiaId, bolsaId);
  return b === null ? null : conRiesgo(b);
}

const ORDEN_NIVEL: Record<NivelRiesgoBolsa, number> = { agotada: 0, critico: 1, bajo: 2, normal: 3, sin_recargas: 4 };

/**
 * Todas las bolsas de compañía con su nivel, UNA fila por bolsa (Bug #14815), las de peor riesgo primero (AC1).
 * El orden lo pone el servidor: es la lista que Financiera abre para decidir a quién recargar.
 */
export async function bolsasConRiesgo(periodo?: string, companiaId?: CompaniaDeAlcance): Promise<BolsaConRiesgoNombrada[]> {
  const deAlcance = and(eq(flitoBolsasUnicas.alcance, 'compania'), soloCompania(flitoBolsasUnicas.companiaId, companiaId));
  const filas = await db.select(COLUMNAS_BOLSA_DTO).from(flitoBolsasUnicas)
    .innerJoin(clients, eq(flitoBolsasUnicas.companiaId, clients.id)).where(deAlcance);

  // Totales del periodo en UNA consulta agrupada POR BOLSA (no por compañía: una compañía puede tener varias).
  const totales = new Map<string, { entradas: number; salidas: number }>();
  if (periodo) {
    const agregados = await db
      .select({ bolsaId: flitoBolsasUnicas.id, entradas: sumaDe('entrada'), salidas: sumaDe('salida') })
      .from(flitoBolsasUnicasMovimientos)
      .innerJoin(flitoBolsasUnicas, MOV_DE_BOLSA)
      .where(and(eq(flitoBolsasUnicasMovimientos.periodo, periodo), deAlcance))
      .groupBy(flitoBolsasUnicas.id);
    for (const a of agregados) totales.set(a.bolsaId, { entradas: redondear(num(a.entradas)), salidas: redondear(num(a.salidas)) });
  }

  return filas
    .map((f) => {
      const t = totales.get(f.id);
      return {
        ...conRiesgo(aBolsaDto(f)),
        // `null` cuando no se pidió periodo: distinto de cero, que sí significa «ese mes no se movió».
        entradasPeriodo: periodo ? (t?.entradas ?? 0) : null,
        salidasPeriodo: periodo ? (t?.salidas ?? 0) : null,
      };
    })
    .sort((a, b) => ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel]
      // A igual nivel, primero el que más lejos está de su base: es el que antes se queda sin saldo.
      || (a.porcentaje ?? Infinity) - (b.porcentaje ?? Infinity));
}

/** «la bolsa SOAT de TESLA» o, si la bolsa se llama como la compañía (1:1 migradas por la 0322), «la bolsa de TESLA». */
function mismoNombre(b: BolsaConRiesgoNombrada): boolean {
  const bolsa = (b.bolsaNombre ?? '').trim().toLowerCase();
  return bolsa === '' || bolsa === b.companiaNombre.trim().toLowerCase();
}
function rotulo(b: BolsaConRiesgoNombrada): string {
  return mismoNombre(b) ? `La bolsa de ${b.companiaNombre}` : `La bolsa ${b.bolsaNombre} de ${b.companiaNombre}`;
}

/**
 * Alertas de saldo: las bolsas que no están en nivel normal (AC2), UNA por bolsa (Bug #14815 R2) con `bolsaId` y
 * `bolsaNombre` = el nombre propio. `sin_recargas` NO alerta: un cliente sin primera recarga no tiene un problema de saldo.
 */
export async function alertasDeSaldo(companiaId?: CompaniaDeAlcance): Promise<AlertaBolsa[]> {
  const bolsas = await bolsasConRiesgo(undefined, companiaId);
  return bolsas
    .filter((b) => b.nivel !== NivelRiesgoBolsa.NORMAL && b.nivel !== NivelRiesgoBolsa.SIN_RECARGAS)
    .map((b) => ({
      tipo: 'saldo' as const,
      bolsaId: b.id,
      bolsaNombre: b.bolsaNombre,
      nivel: b.nivel,
      companiaId: b.companiaId,
      companiaNombre: b.companiaNombre,
      saldo: b.saldo,
      porcentaje: b.porcentaje,
      mensaje: b.nivel === NivelRiesgoBolsa.AGOTADA
        ? `${rotulo(b)} está agotada (saldo ${b.saldo}).`
        : `${mismoNombre(b) ? b.companiaNombre : rotulo(b)} tiene ${NIVEL_RIESGO_BOLSA_LABEL[b.nivel].toLowerCase()}: ${b.porcentaje} % de su última recarga.`,
    }));
}

/**
 * Saldo total prepago de las bolsas de compañía (tablero de la HU #11127). Bug #14815: `clientes` cuenta
 * COMPAÑÍAS distintas, no bolsas (una compañía puede tener varias); el saldo suma todas.
 */
export async function saldoConsolidado(companiaId?: CompaniaDeAlcance): Promise<{ clientes: number; saldoTotal: number }> {
  const [fila] = await db
    .select({
      clientes: sql<number>`count(distinct ${flitoBolsasUnicas.companiaId})::int`,
      saldoTotal: sql<string>`coalesce(sum(${flitoBolsasUnicas.saldo}), 0)`,
    })
    .from(flitoBolsasUnicas)
    // HU #13426: solo las bolsas de C. HU #13899: solo alcance compañía (tránsito tiene su consolidado).
    .where(and(eq(flitoBolsasUnicas.alcance, 'compania'), soloCompania(flitoBolsasUnicas.companiaId, companiaId)));
  return { clientes: fila?.clientes ?? 0, saldoTotal: num(fila?.saldoTotal ?? '0') };
}
