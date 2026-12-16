// Reloj de Colombia para los crons (Épica #14712, delta D7): día y hora en America/Bogota sin depender de la zona
// del proceso. Antes vivía copiado en tres crons (`flito-soat-retencion`, `flito-logistica-retencion`,
// `flito-avisos`); estos lo re-exportan desde aquí para no romper a quien ya lo importaba de ellos.
export const ZONA_BOGOTA = 'America/Bogota';

/** Día (`YYYY-MM-DD`) y hora (0–23) en Bogotá. */
export function relojBogota(ahora: Date): { dia: string; hora: number } {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_BOGOTA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
  }).formatToParts(ahora);
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? '';
  return { dia: `${v('year')}-${v('month')}-${v('day')}`, hora: Number(v('hour')) % 24 };
}
