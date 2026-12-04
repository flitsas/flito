// Finanzas — Consolidado del reporte de costos por cliente y periodo (HU #12433, Feature #12404).
//
// Es una AGREGACIÓN del mismo universo que el detalle, no una segunda definición de ese universo:
// el WHERE es `and(...condiciones(f))` tal cual, los joins son `conJoins()` y las sumas son de las
// mismas `EXPR_*` que alimentan cada celda (CF-13). Lo único que añade es el eje: cliente × periodo
// de aprobación (mes o trimestre, S-03), agrupado en SQL, y el plegado de los NITs a un cliente en
// JS con la MISMA identidad que la faceta de empresas (`claveEmpresa`, RN-06).
//
// Convive con el detalle en un archivo hermano —como `finanzas.facturacion-electronica.ts` y
// `finanzas.reporte-columnas.ts`— porque `finanzas.service.ts` ya está en el límite de líneas y
// porque lo que vive aquí (el eje de agregación) no lo usa ninguna otra consulta. Su `.xlsx` vive en
// `finanzas.export-excel.ts` (HU #12531).

import { and, sql, type SQL } from 'drizzle-orm';
import type { PgColumn, PgSelect } from 'drizzle-orm/pg-core';
import { db } from '../../db/client.js';
import { clients, flitoTramites } from '../../db/schema.js';
import { conJoinsConcesion, expresionesConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { selectCostosProveedorConsolidado, sinJit, type CostosProveedorConsolidado } from './finanzas.costos-proveedor.js';
import {
  claveEmpresa, condiciones, conJoinsReporte, COSTOS_PROVEEDOR, indiceEmpresas, SELECT_TOTALES,
  type EmpresaMaestro, type FiltrosReporte, type TotalesReporte,
} from './finanzas.service.js';

export const PERIODOS_CONSOLIDADO = ['mes', 'trimestre'] as const;
export type PeriodoConsolidado = (typeof PERIODOS_CONSOLIDADO)[number];

/**
 * Periodo pedido por la pantalla. Uno desconocido cae en `mes`, igual que `etapa()` ignora una etapa
 * desconocida: un enlace guardado con un valor viejo tiene que seguir abriendo, no romperse con 400.
 */
export function periodoConsolidado(v: unknown): PeriodoConsolidado {
  return v === 'trimestre' ? 'trimestre' : 'mes';
}

/**
 * Los mismos numéricos que `TotalesReporte` —el consolidado agrega exactamente lo que el detalle totaliza—, más el
 * costo de proveedor como grupo APARTE (sin margen). `TotalesReporte` no se toca (RN-CP-01).
 */
export type TotalesConsolidado = TotalesReporte & CostosProveedorConsolidado;

export interface FilaConsolidado extends TotalesConsolidado {
  /** La clave de `claveEmpresa`: `c<id>` si hay empresa registrada, `n<raíz del NIT>` si no. */
  clienteClave: string;
  clienteNombre: string;
  /**
   * Épica #14821: concesión del cliente (cabeza de red) o null. Es INFORMATIVA: la agrupación sigue por cliente y
   * no cambia ninguna suma. Va junto a «Cliente» en la pantalla y en el Excel.
   */
  concesion: string | null;
  /** `'YYYY-MM'` o `'YYYY-Tn'`; `null` = sin fecha de aprobación (se rotula «Sin aprobar»). */
  periodo: string | null;
  tramites: number;
}

export interface ConsolidadoReporte {
  periodo: PeriodoConsolidado;
  items: FilaConsolidado[];
  totales: TotalesConsolidado;
}

// ── El periodo, en SQL ──────────────────────────────────────────────────────
//
// En UTC, como `periodoDe()` del detalle (HU #12432, AC7): el mismo instante tiene que caer en el
// mismo mes en la celda y en el consolidado, o una aprobación de las 23:30 de Colombia del 30-sep
// se contaría en septiembre en una y en octubre en la otra.
//
// SIN parámetros, a propósito: `'YYYY-MM'` va como literal dentro del template y no interpolado.
// Drizzle no deduplica literales, así que un `${'YYYY-MM'}` en el SELECT y otro en el GROUP BY
// serían `$1` y `$2`, y Postgres —que compara el árbol, no el valor— rechazaría la consulta con
// 42803 en toda llamada (Bug #12058). Por lo mismo la instancia que va al SELECT y la del GROUP BY
// es UNA: `EXPR_PERIODO[periodo]`.
const APROBADO_UTC = sql`(${flitoTramites.fechaAprobacion} AT TIME ZONE 'UTC')`;

export const EXPR_PERIODO: Record<PeriodoConsolidado, SQL> = {
  mes: sql`to_char(${APROBADO_UTC}, 'YYYY-MM')`,
  // Trimestre CALENDARIO (RN-05): `EXTRACT(QUARTER …)`, no una división del mes. Concatenado con
  // `||` da `'2026-T3'`, la misma forma que `periodoDe()`.
  trimestre: sql`(to_char(${APROBADO_UTC}, 'YYYY') || '-T' || EXTRACT(QUARTER FROM ${APROBADO_UTC}))`,
};

/**
 * La proyección REAL del consolidado, exportada para que el test afirme sobre ella. Las tres claves
 * de agrupación van primero; las sumas son `SELECT_TOTALES` tal cual —las mismas expresiones, el
 * mismo `COALESCE` por término (RN-02) y el mismo contador de incompletas—, por lo que cada celda
 * del consolidado es exactamente `totalesDe()` restringido a ese (cliente, periodo).
 */
export function selectConsolidado(periodo: PeriodoConsolidado) {
  return {
    companiaId: flitoTramites.companiaId,
    companiaNit: flitoTramites.companiaNit,
    periodo: EXPR_PERIODO[periodo],
    // DISTINCT, como el conteo del detalle: los joins pueden multiplicar en teoría, y un grupo con
    // más «trámites» que trámites descuadraría con la tabla.
    tramites: sql<number>`COUNT(DISTINCT ${flitoTramites.id})::int`,
    ...SELECT_TOTALES,
    // Costo de proveedor: grupo aparte, informativo. No lo lee ninguna suma de `SELECT_TOTALES` (RN-CP-01).
    ...selectCostosProveedorConsolidado(COSTOS_PROVEEDOR, sql`${flitoTramites.id}`),
  } as const;
}

/** Las tres claves del GROUP BY, con la MISMA instancia de la expresión de periodo que el SELECT. */
export const clavesAgrupacion = (periodo: PeriodoConsolidado): Array<PgColumn | SQL> => [
  flitoTramites.companiaId, flitoTramites.companiaNit, EXPR_PERIODO[periodo],
];

/**
 * Joins, predicado y agrupación sobre un `select(selectConsolidado(periodo)).from(flitoTramites)`
 * ya abierto. Recibe la consulta en vez de crearla —como `resumenFacturacionElectronica` recibe
 * `conJoins`— para que el test la abra con `QueryBuilder` y lea el SQL renderizado de ESTA función,
 * no de una copia: el CI no tiene Postgres, y el mock ignora joins, `where` y `groupBy`.
 */
export function ensamblarConsolidado<Q extends PgSelect>(q: Q, f: FiltrosReporte, periodo: PeriodoConsolidado) {
  const conds = condiciones(f);
  return conJoinsReporte(q)
    .where(conds.length ? and(...conds) : undefined)
    .groupBy(...clavesAgrupacion(periodo));
}

/** Un grupo tal como lo devuelve la consulta: (compañía, NIT, periodo) con sus sumas como texto. */
export interface GrupoConsolidado {
  companiaId: number | null; companiaNit: string | null; periodo: string | null;
  tramites: number | string;
  soat: string | number; impuesto: string | number; derechoTramite: string | number;
  tramiteDigital: string | number; logistica: string | number; gmf: string | number;
  serviciosAdicionales: string | number;
  total: string | number; totalReintegro: string | number; totalServicio: string | number;
  filasIncompletas: number | string;
  costoProveedorSoat: string | number; costoProveedorLogistica: string | number; costoProveedorTotal: string | number;
  tramitesCostoSinConfigurar: number | string;
}

// `serviciosAdicionales` está en las dos listas por la MISMA razón (HU #12546): la de arriba es la
// que se pliega —sin ella el consolidado no sumaría la columna— y la de abajo es el punto de partida
// del pliegue, donde una clave que falte deja `Number(undefined)` = NaN en todo un grupo. `build:api`
// no typechequea los tests, así que aquí no hay red: las dos se editan juntas.
const NUMERICOS = [
  'soat', 'impuesto', 'derechoTramite', 'logistica', 'tramiteDigital', 'serviciosAdicionales',
  'gmf', 'total', 'totalReintegro', 'totalServicio', 'filasIncompletas',
  'costoProveedorSoat', 'costoProveedorLogistica', 'costoProveedorTotal', 'tramitesCostoSinConfigurar',
] as const satisfies ReadonlyArray<keyof TotalesConsolidado>;

const totalesEnCero = (): TotalesConsolidado => ({
  soat: 0, impuesto: 0, derechoTramite: 0, logistica: 0, tramiteDigital: 0, serviciosAdicionales: 0,
  gmf: 0, total: 0, totalReintegro: 0, totalServicio: 0, filasIncompletas: 0,
  costoProveedorSoat: 0, costoProveedorLogistica: 0, costoProveedorTotal: 0, tramitesCostoSinConfigurar: 0,
});

/** Las sumas vienen de `numeric`; al sumarlas en JS se redondea a centavos como `subtotalesDe`. */
export const redondear = (v: number): number => Math.round(v * 100) / 100;

/**
 * Los grupos SQL (compañía, NIT, periodo) plegados a (cliente, periodo).
 *
 * Un cliente puede llegar en varios grupos del mismo periodo —el NIT con y sin dígito de
 * verificación, unos trámites emparejados por el sync y otros no—, y aquí caen juntos por
 * `claveEmpresa`, que es la misma regla de la faceta (RN-06). Los grupos con periodo `null` NO se
 * descartan: son trámites que el filtro dejó pasar sin fecha de aprobación, y quitarlos haría que
 * el pie del consolidado sumara menos que el del detalle (CF-13). No se rellenan celdas en cero:
 * solo existe la fila que tuvo trámites (CF-15).
 *
 * Orden: cliente por nombre y, dentro, periodo ascendente con «Sin aprobar» al final.
 */
export function plegarConsolidado(
  grupos: GrupoConsolidado[],
  maestro: EmpresaMaestro[],
  /** Épica #14821: concesión por `clients.id` de la compañía del grupo. Sin ella, todas las filas van en «—». */
  concesiones: ReadonlyMap<number, string | null> = new Map(),
): { items: FilaConsolidado[]; totales: TotalesConsolidado } {
  const indice = indiceEmpresas(maestro);
  const filas = new Map<string, FilaConsolidado>();
  const totales = totalesEnCero();

  for (const g of grupos) {
    const { clave, nombre } = claveEmpresa({ nit: g.companiaNit, companiaId: g.companiaId }, indice);
    const periodo = g.periodo ?? null;
    const id = `${clave}|${periodo ?? ''}`;
    const fila = filas.get(id) ?? {
      clienteClave: clave, clienteNombre: nombre, periodo, tramites: 0, concesion: null, ...totalesEnCero(),
    };
    // Un cliente puede llegar en varios grupos; la concesión es la del primero que la tenga (es la misma en todos).
    fila.concesion = fila.concesion ?? (g.companiaId != null ? concesiones.get(g.companiaId) ?? null : null);
    fila.tramites += Number(g.tramites);
    for (const k of NUMERICOS) {
      const v = Number(g[k]);
      fila[k] = redondear(fila[k] + v);
      totales[k] = redondear(totales[k] + v);
    }
    filas.set(id, fila);
  }

  const items = [...filas.values()].sort((a, b) => {
    const porNombre = a.clienteNombre.localeCompare(b.clienteNombre, 'es');
    if (porNombre !== 0) return porNombre;
    if (a.periodo === b.periodo) return 0;
    if (a.periodo === null) return 1;
    if (b.periodo === null) return -1;
    return a.periodo < b.periodo ? -1 : 1;
  });
  return { items, totales };
}

export async function consolidadoReporte(
  f: FiltrosReporte = {},
  periodo: PeriodoConsolidado = 'mes',
): Promise<ConsolidadoReporte> {
  const [grupos, maestro, concesionRows] = await Promise.all([
    // Sin JIT: el costo de proveedor por grupo arrastra el mismo plan caro que los totales (ver `sinJit`).
    sinJit((ej) => ensamblarConsolidado(ej.select(selectConsolidado(periodo)).from(flitoTramites).$dynamic(), f, periodo)),
    db.select({ id: clients.id, nombre: clients.name, documento: clients.document }).from(clients),
    // Épica #14821: una fila por compañía (sin GROUP BY: la concesión no entra en la agrupación ni en su SQL).
    conJoinsConcesion(db.select({ id: clients.id, concesion: expresionesConcesion().concesionNombre }).from(clients).$dynamic(), clients.id),
  ]);
  const concesiones = new Map<number, string | null>(
    (concesionRows as { id: number; concesion: string | null }[]).map((r) => [r.id, r.concesion ?? null]),
  );
  return { periodo, ...plegarConsolidado(grupos as GrupoConsolidado[], maestro, concesiones) };
}

/** Rótulo del periodo `null` en la hoja: el grupo existe, solo que aún nadie lo aprobó. */
export const SIN_APROBAR = 'Sin aprobar';
