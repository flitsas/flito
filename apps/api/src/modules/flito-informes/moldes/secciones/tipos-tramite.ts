// Épica #14911 (ADR-0061, PR b) — «Tipos de trámite»: creados, aprobados y en curso por tipo, con total.
import type { FilaAgregadaInforme, SeccionDatosInforme, TiposTramiteInforme } from '@operaciones/shared-types';
import { esc, fmtN } from '../escapar.js';
import { pintar, seccion, tabla } from './comun.js';

const celdas = (f: FilaAgregadaInforme): string[] => [esc(f.etiqueta), fmtN(f.creados), fmtN(f.aprobados), fmtN(f.enCursoHoy)];

export function pintarTiposTramite(s: SeccionDatosInforme<TiposTramiteInforme> | undefined): string {
  return pintar('tipos_tramite', s, (d) => seccion('tipos_tramite', tabla([
    { titulo: 'Tipo de trámite' }, { titulo: 'Creados', numerica: true }, { titulo: 'Aprobados', numerica: true },
    { titulo: 'En curso hoy', numerica: true },
  ], d.filas.map(celdas), d.filas.length ? celdas({ ...d.total, etiqueta: 'Total' }) : undefined), true));
}
