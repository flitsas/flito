// Épica #15142 — prenda de FLIT 2 (ADR-0068). Filtro SQL y proyección compartida por las tres colas.
import { eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import { flitoSoat, flitoTramites } from '../../db/schema.js';

export const FILTROS_PRENDA = ['si', 'no'] as const;
export type FiltroPrenda = (typeof FILTROS_PRENDA)[number];

export const esFiltroPrenda = (v: unknown): v is FiltroPrenda =>
  v === 'si' || v === 'no';

/** «Sí» = solo confirmados. «No» = sin prenda o desconocido (FLIT 1 / NULL). */
export function condicionFiltroPrenda(prenda?: FiltroPrenda): SQL | undefined {
  if (prenda === 'si') return eq(flitoTramites.tienePrenda, true);
  if (prenda === 'no') return or(eq(flitoTramites.tienePrenda, false), isNull(flitoTramites.tienePrenda));
  return undefined;
}

/** SOAT: un VIN puede agrupar varios trámites. Sí = alguno con prenda; No = ninguno confirmado. */
export function condicionFiltroPrendaSoat(prenda?: FiltroPrenda): SQL | undefined {
  if (prenda === 'si') {
    return sql`EXISTS (SELECT 1 FROM ${flitoTramites} ft WHERE ft.soat_id = ${flitoSoat.id} AND ft.tiene_prenda = true)`;
  }
  if (prenda === 'no') {
    return sql`NOT EXISTS (SELECT 1 FROM ${flitoTramites} ft WHERE ft.soat_id = ${flitoSoat.id} AND ft.tiene_prenda = true)`;
  }
  return undefined;
}

export function prendaDeColumnas(
  tienePrenda: boolean | null | undefined,
  referencia: string | null | undefined,
  acreedor: string | null | undefined,
): { tienePrenda: boolean | null; prenda: { referencia: string | null; acreedor: string | null } | null } {
  const tiene = tienePrenda ?? null;
  return {
    tienePrenda: tiene,
    prenda: tiene === true
      ? { referencia: referencia ?? null, acreedor: acreedor ?? null }
      : null,
  };
}

export const textoExcelPrenda = (tiene: boolean | null | undefined): string =>
  (tiene === true ? 'Sí' : 'No');

/** Un SOAT puede servir a varios trámites: Sí si alguno confirma; null si ninguno informa. */
export function tienePrendaDeLista(vals: (boolean | null | undefined)[]): boolean | null {
  if (vals.some((v) => v === true)) return true;
  if (vals.length === 0 || vals.every((v) => v == null)) return null;
  return false;
}
