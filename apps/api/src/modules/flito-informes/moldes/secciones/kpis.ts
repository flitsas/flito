// Épica #14911 (ADR-0061, PR b) — «Indicadores clave»: una tarjeta por indicador del modelo, con la comparación contra
// el periodo anterior de igual duración.
import type { KpiInforme, SeccionDatosInforme } from '@operaciones/shared-types';
import { esc, fmtDias, fmtN, fmtPct, fmtVar } from '../escapar.js';
import { pintar, seccion } from './comun.js';

const valorDe = (k: Pick<KpiInforme, 'unidad'>, v: number | null): string =>
  (k.unidad === 'pct' ? fmtPct(v) : k.unidad === 'dias' ? fmtDias(v) : fmtN(v));

export function pintarKpis(s: SeccionDatosInforme<{ indicadores: KpiInforme[] }> | undefined): string {
  return pintar('kpis', s, (d) => {
    if (!d.indicadores.length) return seccion('kpis', '<p class="sin-dato">El modelo no tiene indicadores.</p>');
    const tarjetas = d.indicadores.map((k) => {
      const comparacion = k.anterior == null ? '' : `<div class="kpi__comparacion">Periodo anterior: ${valorDe(k, k.anterior)} ${fmtVar(k.variacionPct)}</div>`;
      return `<div class="kpi"><div class="kpi__etiqueta">${esc(k.etiqueta)}</div><div class="kpi__valor">${valorDe(k, k.valor)}</div>${comparacion}</div>`;
    }).join('');
    return seccion('kpis', `<div class="kpis">${tarjetas}</div>`);
  });
}
