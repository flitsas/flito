// Épica #15021 (ADR-0062 a.2; diseño §3.4, D4) — Contador de días hábiles de la recogida.
//
// Módulo PURO: sin BD ni reloj propio. Los festivos llegan como `Set<string>` de fechas `AAAA-MM-DD` (los lee
// `poolHoy` una vez por petición) y «hoy» lo pone quien llama, en hora de Bogotá. Nada se guarda: marcar o borrar un
// festivo corrige todos los contadores en la siguiente lectura.
//
// Reglas (D4):
//   · Día hábil = de lunes a viernes y que no sea festivo.
//   · Día efectivo = el primer día hábil igual o posterior al día (Bogotá) de la entrada a la logística.
//   · Días = cuántos días hábiles `d` cumplen `efectivo < d ≤ hoy`. El día de la entrada vale 0.
//   · «No estaba» y la devolución a pendientes NO reinician el contador: siempre sale de la entrada.
import type { SituacionHoy } from '@operaciones/shared-types';

export type Festivos = ReadonlySet<string>;

const MS_DIA = 86_400_000;
/** Colombia no tiene horario de verano: Bogotá es UTC−5 todo el año. */
const DESFASE_BOGOTA_MS = 5 * 3_600_000;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Días desde 1970-01-01 (UTC) de una fecha `AAAA-MM-DD`; `NaN` si no es una fecha. */
function numeroDia(fecha: string): number {
  if (!RE_FECHA.test(fecha)) return Number.NaN;
  const ms = Date.parse(`${fecha}T00:00:00Z`);
  return Number.isNaN(ms) ? Number.NaN : Math.round(ms / MS_DIA);
}

function fechaDeNumero(n: number): string {
  return new Date(n * MS_DIA).toISOString().slice(0, 10);
}

/** 1970-01-01 fue jueves: lunes a viernes son los días con `(n + 4) % 7` entre 1 y 5. */
function esLaborable(n: number): boolean {
  const dow = (((n + 4) % 7) + 7) % 7;
  return dow >= 1 && dow <= 5;
}

/** `AAAA-MM-DD` de un instante en hora de Bogotá. */
export function fechaBogota(instante: Date): string {
  return new Date(instante.getTime() - DESFASE_BOGOTA_MS).toISOString().slice(0, 10);
}

/** De lunes a viernes, y que no sea festivo. */
export function esDiaHabil(fecha: string, festivos: Festivos): boolean {
  const n = numeroDia(fecha);
  if (Number.isNaN(n)) return false;
  return esLaborable(n) && !festivos.has(fecha);
}

/** El primer día hábil igual o posterior a `fecha` (un sábado entra el lunes; un lunes festivo, el martes). */
export function diaEfectivo(fecha: string, festivos: Festivos): string {
  let n = numeroDia(fecha);
  if (Number.isNaN(n)) return fecha;
  // Acotado: como mucho un fin de semana más los festivos seguidos que haya.
  for (let i = 0; i <= festivos.size + 7; i++) {
    const f = fechaDeNumero(n);
    if (esLaborable(n) && !festivos.has(f)) return f;
    n += 1;
  }
  return fechaDeNumero(n);
}

/** Cuántos días hábiles `d` cumplen `desde < d ≤ hasta`. 0 si `hasta ≤ desde`. */
export function diasHabiles(desde: string, hasta: string, festivos: Festivos): number {
  const a = numeroDia(desde);
  const b = numeroDia(hasta);
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return 0;
  const semanas = Math.floor((b - a) / 7);
  let dias = semanas * 5;
  for (let n = a + semanas * 7 + 1; n <= b; n++) if (esLaborable(n)) dias += 1;
  for (const f of festivos) {
    const n = numeroDia(f);
    if (n > a && n <= b && esLaborable(n)) dias -= 1;
  }
  return dias;
}

/** Días hábiles desde la entrada a la logística hasta `hoy` (Bogotá): `diasHabiles(diaEfectivo(entrada), hoy)`. */
export function diasDesdeEntrada(entroEn: Date, hoy: string, festivos: Festivos): number {
  return diasHabiles(diaEfectivo(fechaBogota(entroEn), festivos), hoy, festivos);
}

/**
 * [D6] Qué situaciones de «Hoy» cuentan para «Con alerta». Decidido por David (cuarta tanda): lo que llega por correo
 * no cuenta, y lo que gestiona el cliente tampoco. Los bloqueados SÍ alertan: es trabajo pendiente que nadie mueve.
 */
export function cuentaParaAlerta(situacion: SituacionHoy): boolean {
  return situacion !== 'in_house' && situacion !== 'por_correo';
}

/** Fecha `AAAA-MM-DD` válida del calendario (rechaza 2026-02-30). */
export function esFechaCalendario(fecha: string): boolean {
  const n = numeroDia(fecha);
  return !Number.isNaN(n) && fechaDeNumero(n) === fecha;
}
