// Épica #14911 (ADR-0061, PR b) — piezas comunes de las secciones del molde. Reciben texto YA escapado (los
// formateadores de `../escapar.ts` escapan) salvo `titulo` y `motivo`, que se escapan aquí.
import { ETIQUETAS_SECCION_INFORME, type SeccionDatosInforme, type SeccionInforme } from '@operaciones/shared-types';
import { esc } from '../escapar.js';

/** `<section>` con su `h2` (la etiqueta del catálogo). `cuerpo` ya viene escapado. */
export function seccion(clave: SeccionInforme, cuerpo: string, larga = false): string {
  return `<section class="seccion${larga ? ' seccion--larga' : ''}" data-seccion="${esc(clave)}"><h2>${esc(ETIQUETAS_SECCION_INFORME[clave])}</h2>${cuerpo}</section>`;
}

/** Q-2: «Sin dato en FLITO» y el motivo; nunca una cifra inventada. */
export function seccionSinDato(clave: SeccionInforme, motivo: string): string {
  return seccion(clave, `<p class="sin-dato">Sin dato en FLITO. ${esc(motivo)}</p>`);
}

/** Despacha `ok` al pintor y `sin_dato` (o ausente) al aviso. */
export function pintar<T>(clave: SeccionInforme, s: SeccionDatosInforme<T> | undefined, pintor: (d: T) => string): string {
  if (!s) return seccionSinDato(clave, 'No se calculó al generar el informe.');
  return s.estado === 'ok' ? pintor(s.datos) : seccionSinDato(clave, s.motivo);
}

export interface Columna { titulo: string; numerica?: boolean }

/** Tabla con celdas YA escapadas. `total` opcional como última fila destacada. */
export function tabla(columnas: readonly Columna[], filas: readonly (readonly string[])[], total?: readonly string[]): string {
  const cls = (c: Columna) => (c.numerica ? ' class="n"' : '');
  const th = columnas.map((c) => `<th${cls(c)}>${esc(c.titulo)}</th>`).join('');
  const fila = (f: readonly string[], extra = '') => `<tr${extra}>${f.map((v, i) => `<td${cls(columnas[i] ?? { titulo: '' })}>${v}</td>`).join('')}</tr>`;
  const cuerpo = filas.length
    ? filas.map((f) => fila(f)).join('')
    : `<tr><td colspan="${columnas.length}" class="sin-dato">Sin registros en el periodo.</td></tr>`;
  return `<table><thead><tr>${th}</tr></thead><tbody>${cuerpo}${total ? fila(total, ' class="total"') : ''}</tbody></table>`;
}
