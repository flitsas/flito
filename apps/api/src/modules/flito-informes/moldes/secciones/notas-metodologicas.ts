// Épica #14911 (ADR-0061, PR b) — «Notas metodológicas»: cómo leer las cifras del informe.
import type { NotasMetodologicasInforme, SeccionDatosInforme } from '@operaciones/shared-types';
import { esc } from '../escapar.js';
import { pintar, seccion } from './comun.js';

export function pintarNotasMetodologicas(s: SeccionDatosInforme<NotasMetodologicasInforme> | undefined): string {
  return pintar('notas_metodologicas', s, (d) => seccion('notas_metodologicas',
    `<dl class="notas">${d.notas.map((n) => `<dt>${esc(n.titulo)}</dt><dd>${esc(n.texto)}</dd>`).join('')}</dl>`));
}
