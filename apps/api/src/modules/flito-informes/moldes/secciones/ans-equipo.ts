// Épica #14911 (ADR-0061, PR b) — «ANS del equipo» (D-b9): solo tiempos (mediana y p90) y tasa, agregados y por
// organismo. NUNCA por funcionario: `AnsEquipoInforme` no tiene de dónde sacar un gestor.
import type { AnsEquipoInforme, SeccionDatosInforme } from '@operaciones/shared-types';
import { esc, fmtDias, fmtN, fmtPct } from '../escapar.js';
import { pintar, seccion, tabla } from './comun.js';

export function pintarAnsEquipo(s: SeccionDatosInforme<AnsEquipoInforme> | undefined): string {
  return pintar('ans_equipo', s, (d) => {
    const resumen = `<div class="kpis">
<div class="kpi"><div class="kpi__etiqueta">Tiempo de aprobación (mediana)</div><div class="kpi__valor">${fmtDias(d.tiempoAprobacionMedianaDias)}</div></div>
<div class="kpi"><div class="kpi__etiqueta">Tiempo de aprobación (p90)</div><div class="kpi__valor">${fmtDias(d.tiempoAprobacionP90Dias)}</div></div>
<div class="kpi"><div class="kpi__etiqueta">Tasa de aprobación</div><div class="kpi__valor">${fmtPct(d.tasaAprobacionPct)}</div></div>
</div>`;
    const org = tabla([
      { titulo: 'Organismo' }, { titulo: 'Creados', numerica: true }, { titulo: 'Aprobados', numerica: true },
      { titulo: 'Rechazo', numerica: true }, { titulo: 'Días de respuesta (mediana)', numerica: true },
    ], d.porOrganismo.map((o) => [esc(o.etiqueta), fmtN(o.creados), fmtN(o.aprobados), fmtPct(o.pctRechazo), fmtDias(o.medianaDiasRespuesta)]));
    return seccion('ans_equipo', `${resumen}<h3>Por organismo</h3>${org}`, true);
  });
}
