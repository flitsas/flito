// Épica #14911 (ADR-0061, PR b) — «Por orden de trámite» (Q-3: OT = trámites creados en el periodo y cómo están hoy).
import type { PorOtInforme, SeccionDatosInforme } from '@operaciones/shared-types';
import { esc, fmtN } from '../escapar.js';
import { pintar, seccion, tabla } from './comun.js';

export function pintarPorOt(s: SeccionDatosInforme<PorOtInforme> | undefined): string {
  return pintar('por_ot', s, (d) => {
    const resumen = `<div class="kpis">
<div class="kpi"><div class="kpi__etiqueta">Creados</div><div class="kpi__valor">${fmtN(d.creados)}</div></div>
<div class="kpi"><div class="kpi__etiqueta">Aprobados</div><div class="kpi__valor">${fmtN(d.aprobados)}</div></div>
<div class="kpi"><div class="kpi__etiqueta">En curso hoy</div><div class="kpi__valor">${fmtN(d.enCurso)}</div></div>
</div>`;
    const estados = tabla([{ titulo: 'Estado actual' }, { titulo: 'Trámites creados', numerica: true }],
      d.porEstado.map((e) => [esc(e.etiqueta), fmtN(e.n)]));
    return seccion('por_ot', `${resumen}<h3>Creados en el periodo, por estado actual</h3>${estados}`, true);
  });
}
