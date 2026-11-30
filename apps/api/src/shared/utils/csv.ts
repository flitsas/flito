// Épica #14548 (ADR-0051, bloque B) — CSV de exportación que Excel es-CO abre sin asistente: UTF-8 con BOM, separador
// `;` y fin de línea CRLF. Cada celda lleva la guarda anti-fórmula (OWASP «CSV injection») y el escape RFC 4180.
// La base es `celda` de `modules/flito-impuestos/certificados-zip.ts`: esa duplicación es la Nota R17, fuera de esta
// Épica, y aquí no se refactoriza. No usar `csvCell` de LAFT: no tiene la guarda anti-fórmula.
// Puro: ni E/S ni dependencias.

/** U+FEFF: sin él, Excel abre el UTF-8 como ANSI y rompe las tildes. */
export const CSV_BOM = '\uFEFF';
export const CSV_SEP = ';';
export const CSV_EOL = '\r\n';

/** Lo que admite una celda. `null` y `undefined` son celda vacía. */
export type ValorCsv = string | number | boolean | null | undefined;

/** Un texto que Excel tomaría por fórmula: empieza por `=`, `+`, `-`, `@`, tabulador o retorno de carro. */
const INICIO_DE_FORMULA = /^[=+\-@\t\r]/;
/** Un valor que rompería la fila si no va entre comillas. */
const NECESITA_COMILLAS = /[;"\r\n]/;

/**
 * Una celda CSV. La guarda anti-fórmula solo aplica a los textos: un número negativo no es una fórmula y no se toca.
 * Después, si el valor lleva `;`, `"`, CR o LF, va entre comillas con las comillas internas dobladas (RFC 4180).
 */
export function celdaCsv(valor: ValorCsv): string {
  if (valor === null || valor === undefined) return '';
  const texto = typeof valor === 'string' ? (INICIO_DE_FORMULA.test(valor) ? `'${valor}` : valor) : String(valor);
  return NECESITA_COMILLAS.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/** Una línea CSV, sin el fin de línea. */
function lineaCsv(valores: readonly ValorCsv[]): string {
  return valores.map(celdaCsv).join(CSV_SEP);
}

/** El documento completo: BOM, cabecera y filas, cada línea terminada en CRLF (también la última). */
export function csvDesdeFilas(cabecera: readonly string[], filas: readonly (readonly ValorCsv[])[]): string {
  return CSV_BOM + [lineaCsv(cabecera), ...filas.map(lineaCsv)].map((linea) => linea + CSV_EOL).join('');
}
