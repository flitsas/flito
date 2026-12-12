// Épica #14911 (ADR-0061, PR b) — portada del informe (siempre presente, D-b8). Logo de FLIT (D-b10), cliente
// (razón social, sin documento), compañías del alcance y periodo. Sin pie de producto.
import type { PortadaInforme, SeccionDatosInforme } from '@operaciones/shared-types';
import { esc, fmtFecha } from '../escapar.js';
import { LOGO_FLIT_DATA_URI } from '../recursos.js';

export function pintarPortada(s: SeccionDatosInforme<PortadaInforme> | undefined, generadoEn: string): string {
  const p = s?.estado === 'ok' ? s.datos : null;
  const companias = p && p.companias.length > 1
    ? `<p class="portada__companias">Incluye: ${p.companias.map((c) => esc(c)).join(' · ')}</p>`
    : '';
  return `<section class="portada" data-seccion="portada">
<div><img class="portada__logo" src="${LOGO_FLIT_DATA_URI}" alt="FLIT"></div>
<div>
<h1 class="portada__titulo">Informe de operación</h1>
<p class="portada__cliente">${esc(p?.cliente ?? '')}</p>
${companias}
<p class="portada__periodo">Periodo: ${p ? `${fmtFecha(p.periodo.desde)} al ${fmtFecha(p.periodo.hasta)}` : '—'}</p>
</div>
<p class="portada__pie">Generado el ${fmtFecha(generadoEn)}.</p>
</section>`;
}
