// FLITO Impuestos — condición del impuesto en SQL (Épica #14713, bloque 1; ADR-0056 §1–§3, decisiones 1 y 3).
//
// La regla tiene UN intérprete: `condicionImpuesto()` de `@operaciones/shared-types`. Este archivo solo le acerca los
// datos y la reproduce en SQL donde hace falta filtrar en el servidor:
//
//   · `normalizarClaseSql`  — la ÚNICA normalización de la clase (mayúsculas, sin tildes, espacios colapsados). La usan
//     el `EXISTS` de la lista blanca y el alta de la lista (`INSERT … VALUES (normalizar($1))`), así que lo que se
//     guarda y lo que se compara se escriben igual por construcción.
//   · `claseEnListaBlancaSql` — `EXISTS` correlacionado sobre `flito_impuesto_clases_bajo_cilindraje`, proyectado como
//     booleano. Es subconsulta en el SELECT, no JOIN: no multiplica ni descarta filas.
//   · `CAMPOS_CONDICION` / `camposCondicionPorVehiculo` — proyección de lo que la función pura necesita: con
//     `vehicles` y `flito_tramites` ya unidos (cola, trámites, compuerta, envío), o por subconsulta desde el id del
//     vehículo (liquidación, que no une `vehicles`).
//   · `condicionDeFila` — adaptador fila → `{ condicion, motivo }`.
//   · `impuestoNoAplica` — el helper que comparten la compuerta y la liquidación (decisión 1 del humano): un impuesto
//     `pendiente` cuya condición es `no_aplica` cuenta como RESUELTO y no bloquea. `verificar` y `sin_factura`, no.
//   · `exprCondicionImpuesto` / `EXPR_CONDICION_IMPUESTO` — CASE SQL espejo de `condicionImpuesto()` (decisión 3: la
//     cola excluye siempre los `pendiente` no habilitados, y el conteo/facetas/export/ZIP lo heredan). Precedente:
//     `EXPR_ESTANCADO_IMP` / `estaEstancado`. La paridad la cubre `__tests__/db/flito-impuestos.condicion-paridad.pg.test.ts`.
//
// Sin PII: lee `vehicles.vehicle_class`, `cilindraje`, `tipo_servicio` y la PRESENCIA de `factura_venta_flit_id`.

import { sql, type SQL, type AnyColumn } from 'drizzle-orm';
import {
  CILINDRAJE_MAXIMO_NO_APLICA, EstadoImpuesto, condicionImpuesto,
  type MotivoCondicionImpuesto, type ResultadoCondicionImpuesto,
} from '@operaciones/shared-types';
import { flitoImpuestoClasesBajoCilindraje, flitoTramites, vehicles } from '../../db/schema.js';

type ExprSql = SQL | AnyColumn;

// Vocales con tilde, diéresis o grave, en minúscula y mayúscula, a su vocal plana. `translate` es inmutable y no
// depende de la extensión `unaccent`. Se traduce ANTES de `upper` para no depender de la intercalación de la BD.
const CON_TILDE = 'áéíóúäëïöüàèìòùÁÉÍÓÚÄËÏÖÜÀÈÌÒÙ';
const SIN_TILDE = 'aeiouaeiouaeiouAEIOUAEIOUAEIOU';

/** Clase normalizada: sin tildes, mayúsculas, sin espacios en los extremos y con los internos colapsados a uno. */
export function normalizarClaseSql(expr: ExprSql): SQL<string | null> {
  return sql<string | null>`upper(btrim(regexp_replace(translate(${expr}, ${CON_TILDE}, ${SIN_TILDE}), '[[:space:]]+', ' ', 'g')))`;
}

/** `EXISTS` de la clase (columna o expresión) en la lista blanca. Clase nula → `false`. */
export function claseEnListaBlancaSql(clase: ExprSql): SQL<boolean> {
  return sql<boolean>`EXISTS (SELECT 1 FROM ${flitoImpuestoClasesBajoCilindraje} lbc WHERE lbc.clase = ${normalizarClaseSql(clase)})`;
}

/** Lo que `condicionImpuesto()` necesita, con `vehicles` y `flito_tramites` ya unidos en la consulta. */
export const CAMPOS_CONDICION = {
  tipoServicio: vehicles.tipoServicio,
  cilindraje: vehicles.cilindraje,
  claseEnListaBlanca: claseEnListaBlancaSql(vehicles.vehicleClass),
  facturaVentaFlitId: flitoTramites.facturaVentaFlitId,
} as const;

/** Igual que `CAMPOS_CONDICION`, pero sin unir `vehicles`: subconsultas por el id del vehículo (por clave primaria). */
export function camposCondicionPorVehiculo(vehiculoId: ExprSql) {
  return {
    tipoServicio: sql<string | null>`(SELECT cv.tipo_servicio FROM ${vehicles} cv WHERE cv.id = ${vehiculoId})`,
    cilindraje: sql<string | null>`(SELECT cv.cilindraje FROM ${vehicles} cv WHERE cv.id = ${vehiculoId})`,
    claseEnListaBlanca: sql<boolean>`EXISTS (SELECT 1 FROM ${vehicles} cv WHERE cv.id = ${vehiculoId}
      AND EXISTS (SELECT 1 FROM ${flitoImpuestoClasesBajoCilindraje} lbc WHERE lbc.clase = ${normalizarClaseSql(sql.raw('cv.vehicle_class'))}))`,
    facturaVentaFlitId: flitoTramites.facturaVentaFlitId,
  } as const;
}

/** Fila con los campos de la condición. Opcionales: un llamador que no los proyecta queda como hoy (sin factura). */
export interface CamposCondicionFila {
  tipoServicio?: string | null;
  cilindraje?: string | null;
  claseEnListaBlanca?: boolean | null;
  facturaVentaFlitId?: string | null;
}

/** Adaptador fila → condición. El ÚNICO intérprete es `condicionImpuesto()`. */
export function condicionDeFila(f: CamposCondicionFila): ResultadoCondicionImpuesto {
  return condicionImpuesto({
    tipoServicio: f.tipoServicio ?? null,
    claseEnListaBlanca: f.claseEnListaBlanca === true,
    cilindraje: f.cilindraje ?? null,
    tieneFacturaVenta: f.facturaVentaFlitId != null && f.facturaVentaFlitId !== '',
  });
}

const DETALLE_NO_APLICA: Partial<Record<MotivoCondicionImpuesto, string>> = {
  bajo_cilindraje: 'No aplica: moto de 125 cc o menos',
  servicio_publico: 'No aplica: servicio público',
};

/**
 * Compuerta y liquidación (decisión 1 del humano). Devuelve el detalle («No aplica: …») si el impuesto está
 * `pendiente` y su condición es `no_aplica`: cuenta como resuelto y no bloquea. `null` en cualquier otro caso
 * (estado distinto de `pendiente`, `verificar`, `sin_factura`, `habilitado`): lo ya enviado o pagado no se reinterpreta.
 */
export function impuestoNoAplica(estado: string | null | undefined, f: CamposCondicionFila): string | null {
  if (estado !== EstadoImpuesto.PENDIENTE) return null;
  const { condicion, motivo } = condicionDeFila(f);
  if (condicion !== 'no_aplica' || !motivo) return null;
  return DETALLE_NO_APLICA[motivo] ?? 'No aplica';
}

// ───────────── Espejo SQL de `condicionImpuesto()` (decisión 3: exclusión de la cola en el servidor) ─────────────

export interface ColumnasCondicionSql {
  tipoServicio: ExprSql;
  claseEnListaBlanca: ExprSql;
  cilindraje: ExprSql;
  facturaVentaFlitId: ExprSql;
}

/**
 * `normalizarTipoServicio(x) === 'publico'` en SQL: `plano` (minúsculas, sin tildes, espacios colapsados y recortados)
 * y sin el prefijo «servicio ».
 */
function esPublicoSql(tipoServicio: ExprSql): SQL {
  const plano = sql`btrim(regexp_replace(lower(translate(${tipoServicio}, ${CON_TILDE}, ${SIN_TILDE})), '[[:space:]]+', ' ', 'g'))`;
  return sql`(regexp_replace(${plano}, '^servicio[[:space:]]+', '') = 'publico')`;
}

/** `parsearCilindraje(x)` en SQL (ADR-0056 §3): `numeric` o `NULL`. Dígitos ASCII (`[0-9]`), como `\d` en JS. */
function cilindrajeSql(cilindraje: ExprSql): SQL {
  const t = sql`regexp_replace(regexp_replace(upper(${cilindraje}), '[[:space:]]+', '', 'g'), '(CC|C\\.C\\.|CM3)$', '')`;
  return sql`(CASE
    WHEN ${t} ~ '^[0-9]+$' THEN (${t})::numeric
    WHEN ${t} ~ '^[0-9]{1,2}([.,][0-9]{3})+$' THEN replace(replace(${t}, '.', ''), ',', '')::numeric
    WHEN ${t} ~ '^[0-9]+[.,][0-9]+$' THEN replace(${t}, ',', '.')::numeric
    ELSE NULL END)`;
}

/** CASE SQL que devuelve la `CondicionImpuesto` como texto, con la misma precedencia que la función pura. */
export function exprCondicionImpuesto(c: ColumnasCondicionSql): SQL<string> {
  const cc = cilindrajeSql(c.cilindraje);
  return sql<string>`(CASE
    WHEN ${esPublicoSql(c.tipoServicio)} IS TRUE THEN 'no_aplica'
    WHEN ${c.claseEnListaBlanca} IS TRUE AND (${cc} IS NULL OR ${cc} < 1) THEN 'verificar'
    WHEN ${c.claseEnListaBlanca} IS TRUE AND ${cc} <= ${sql.raw(String(CILINDRAJE_MAXIMO_NO_APLICA))} THEN 'no_aplica'
    WHEN ${c.facturaVentaFlitId} IS NULL OR ${c.facturaVentaFlitId} = '' THEN 'sin_factura'
    ELSE 'habilitado' END)`;
}

/** La condición sobre las columnas de la cola (`vehicles` y `flito_tramites` unidos por `conJoinsColaImpuestos`). */
export const EXPR_CONDICION_IMPUESTO = exprCondicionImpuesto({
  tipoServicio: vehicles.tipoServicio,
  claseEnListaBlanca: CAMPOS_CONDICION.claseEnListaBlanca,
  cilindraje: vehicles.cilindraje,
  facturaVentaFlitId: flitoTramites.facturaVentaFlitId,
});
