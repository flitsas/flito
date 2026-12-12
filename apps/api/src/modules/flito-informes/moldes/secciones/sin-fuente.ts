// Épica #14911 (ADR-0061, PR b) — «Causales de rechazo» e «Identidad FLIT 2.0»: sin fuente en FLITO hoy (Q-2). Salen
// siempre con «Sin dato en FLITO» y el motivo; nunca con una cifra inventada.
import type { SeccionSinDatoInforme } from '@operaciones/shared-types';
import { seccionSinDato } from './comun.js';

const AUSENTE = 'No se calculó al generar el informe.';

export const pintarCausalesRechazo = (s: SeccionSinDatoInforme | undefined): string => seccionSinDato('causales_rechazo', s?.motivo ?? AUSENTE);
export const pintarIdentidadFlit = (s: SeccionSinDatoInforme | undefined): string => seccionSinDato('identidad_flit', s?.motivo ?? AUSENTE);
