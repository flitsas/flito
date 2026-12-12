// Épica #14911 (ADR-0061, PR b) — «Visión general»: avance de los creados, antigüedad de los en curso y tendencia.
import type { SeccionDatosInforme, VisionGeneralInforme } from '@operaciones/shared-types';
import { esc, fmtN, fmtPct } from '../escapar.js';
import { pintar, seccion, tabla } from './comun.js';

const PASOS: Readonly<Record<VisionGeneralInforme['avance'][number]['paso'], string>> = {
  creado: 'Creados', radicado: 'Radicados', aprobado: 'Aprobados',
};

export function pintarVisionGeneral(s: SeccionDatosInforme<VisionGeneralInforme> | undefined): string {
  return pintar('vision_general', s, (d) => {
    const avance = tabla([{ titulo: 'Paso' }, { titulo: 'Trámites', numerica: true }, { titulo: '% de los creados', numerica: true }],
      d.avance.map((a) => [esc(PASOS[a.paso]), fmtN(a.n), fmtPct(a.pct)]));
    const antiguedad = tabla([{ titulo: 'Tiempo en el estado actual' }, { titulo: 'Trámites', numerica: true }, { titulo: '%', numerica: true }],
      d.antiguedad.map((a) => [esc(a.etiqueta), fmtN(a.n), fmtPct(a.pct)]));
    const tendencia = tabla([{ titulo: 'Corte' }, { titulo: 'Creados', numerica: true }, { titulo: 'Aprobados', numerica: true }],
      d.tendencia.map((t) => [esc(t.etiqueta), fmtN(t.creados), fmtN(t.aprobados)]));
    return seccion('vision_general',
      `<h3>Avance de los trámites creados</h3>${avance}<h3>Antigüedad de los trámites en curso</h3>${antiguedad}<h3>Tendencia</h3>${tendencia}`, true);
  });
}
