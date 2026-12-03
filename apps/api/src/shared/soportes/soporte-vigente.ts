// Épica #14783 (ADR-0052): «soporte vigente» en UN solo sitio. Vigente = ni descartado (cola de revisión OCR,
// registro descartado por trámite muerto) ni retirado (Reemplazar/Eliminar/reversa: queda como evidencia).
// Las consultas de VIGENCIA (listados, dedup, elegir comprobante, sostiene un estado…) usan estos helpers; la
// retención y las purgas NO (recorren todas las filas). El barrido de los sitios que hoy filtran por
// `descartado = false` es del sub-bloque B1.
import { sql, type SQL } from 'drizzle-orm';
import { flitoSoportes } from '../../db/schema.js';

/** Predicado Drizzle sobre `flito_soportes` (sin alias): `descartado = false AND retirado_en IS NULL`. */
export function soporteVigente(): SQL {
  return sql`(${flitoSoportes.descartado} = false AND ${flitoSoportes.retiradoEn} IS NULL)`;
}

const ALIAS_VALIDO = /^[a-z_][a-z0-9_]*$/;

/**
 * El mismo predicado para SQL crudo con alias (`FROM flito_soportes sp … WHERE ${soporteVigenteEn('sp')}`).
 * El alias es un identificador del código, nunca un dato de usuario: se valida y se inyecta con `sql.raw`.
 */
export function soporteVigenteEn(alias: string): SQL {
  if (!ALIAS_VALIDO.test(alias)) throw new Error(`soporteVigenteEn: alias inválido «${alias}»`);
  return sql.raw(`(${alias}.descartado = false AND ${alias}.retirado_en IS NULL)`);
}
