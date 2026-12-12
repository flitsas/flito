// Épica #14911 (ADR-0061, PR b) — «Hallazgos y recomendaciones»: el texto de la fila (IA o editado), escapado y con
// sus saltos de línea. D-b3: con el texto vacío la sección NO sale (devuelve '').
import { esc } from '../escapar.js';
import { seccion } from './comun.js';

export function pintarHallazgos(texto: string): string {
  const limpio = texto.trim();
  if (!limpio) return '';
  return seccion('hallazgos', `<div class="hallazgos">${esc(limpio)}</div>`, true);
}
