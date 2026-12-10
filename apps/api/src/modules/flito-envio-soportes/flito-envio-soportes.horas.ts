// Épica #14712 (delta D7) — slots del cron: horas Bogotá de la config. El reloj es el compartido de los crons.
import { relojBogota } from '../../shared/utils/reloj-bogota.js';

const HORA_MS = 60 * 60_000;

/** Horas válidas, únicas y ordenadas. */
function normalizarHoras(horas: readonly number[]): number[] {
  return [...new Set(horas.filter((h) => Number.isInteger(h) && h >= 0 && h <= 23))].sort((a, b) => a - b);
}

/** ¿La hora Bogotá de `ahora` es un slot de la config? */
export function esHoraDeSlot(horas: readonly number[], ahora: Date): boolean {
  return normalizarHoras(horas).includes(relojBogota(ahora).hora);
}

/**
 * Inicio (minuto 0, hora Bogotá) del próximo slot estrictamente posterior a la hora en curso de `desde`. Colombia no
 * tiene horario de verano (UTC−5 fijo), así que avanzar de hora en hora en UTC recorre las horas Bogotá sin saltos.
 * Sin horas válidas: una hora después (defensa; el CHECK de la config lo impide).
 */
export function proximoSlotBogota(horas: readonly number[], desde: Date): Date {
  const set = normalizarHoras(horas);
  const inicioHora = new Date(Math.floor(desde.getTime() / HORA_MS) * HORA_MS);
  if (set.length === 0) return new Date(inicioHora.getTime() + HORA_MS);
  for (let i = 1; i <= 24; i += 1) {
    const candidato = new Date(inicioHora.getTime() + i * HORA_MS);
    if (set.includes(relojBogota(candidato).hora)) return candidato;
  }
  return new Date(inicioHora.getTime() + 24 * HORA_MS);
}
