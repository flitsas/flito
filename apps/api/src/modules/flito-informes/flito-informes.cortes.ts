// Épica #14911 (ADR-0061, PR c1) — regla del corte de una programación (diseño §4.4). Funciones PURAS, sin BD ni reloj.
//
// Bogotá es UTC−5 fijo (sin horario de verano), el mismo supuesto que `shared/utils/reloj-bogota.ts`: se trabaja con
// fecha civil + hora y se convierte con −05:00.
//
//   | Frecuencia | Disparo (Bogotá)                       | Rango del corte                  |
//   |------------|----------------------------------------|----------------------------------|
//   | diaria     | todos los días a la hora H             | el día anterior                  |
//   | mensual    | día D de cada mes, hora H              | el mes calendario anterior       |
//   | trimestral | día D de ene/abr/jul/oct, hora H       | el trimestre calendario anterior |
//   | semestral  | día D de ene/jul, hora H               | el semestre calendario anterior  |
//   | anual      | día D de enero, hora H                 | el año calendario anterior       |
//
// La clave de idempotencia `(programacion_id, desde, hasta)` sale solo del instante programado: dos latidos, dos pods o
// un reinicio dan la misma.
import type { FrecuenciaInforme } from '@operaciones/shared-types';

/** Desfase fijo de Bogotá respecto de UTC (horas). */
const DESFASE_BOGOTA_H = 5;
const HORA_MS = 3_600_000;

export interface ReglaCorte {
  frecuencia: FrecuenciaInforme;
  /** null ⇔ diaria; si no, 1..28. */
  diaDelMes: number | null;
  /** 0..23, hora de Bogotá. */
  hora: number;
}

export interface Corte {
  /** Instante del disparo (UTC). */
  disparo: Date;
  /** `YYYY-MM-DD`. */
  desde: string;
  hasta: string;
}

/** Meses del año (0 = enero) en que dispara cada frecuencia no diaria, y cuántos meses cubre el corte. */
const MESES: Record<Exclude<FrecuenciaInforme, 'diaria'>, { disparo: readonly number[]; cubre: number }> = {
  mensual: { disparo: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], cubre: 1 },
  trimestral: { disparo: [0, 3, 6, 9], cubre: 3 },
  semestral: { disparo: [0, 6], cubre: 6 },
  anual: { disparo: [0], cubre: 12 },
};

const dos = (n: number): string => String(n).padStart(2, '0');

/** Fecha civil (año, mes 0-based, día; admite desbordes, los normaliza `Date.UTC`) → `YYYY-MM-DD`. */
function iso(y: number, m: number, d: number): string {
  const f = new Date(Date.UTC(y, m, d));
  return `${f.getUTCFullYear()}-${dos(f.getUTCMonth() + 1)}-${dos(f.getUTCDate())}`;
}

/** Instante UTC de la fecha civil de Bogotá a la hora dada. */
function instanteBogota(y: number, m: number, d: number, hora: number): Date {
  return new Date(Date.UTC(y, m, d, hora + DESFASE_BOGOTA_H));
}

/** Fecha civil de Bogotá de un instante. */
function civilBogota(t: Date): { y: number; m: number; d: number } {
  const b = new Date(t.getTime() - DESFASE_BOGOTA_H * HORA_MS);
  return { y: b.getUTCFullYear(), m: b.getUTCMonth(), d: b.getUTCDate() };
}

/**
 * Rango del corte que dispara en la fecha civil `(y, m, d)` de Bogotá: el día anterior (diaria) o los `cubre` meses
 * calendario completos anteriores al mes del disparo.
 */
export function rangoDelCorte(frecuencia: FrecuenciaInforme, y: number, m: number, d: number): { desde: string; hasta: string } {
  if (frecuencia === 'diaria') {
    const ayer = iso(y, m, d - 1);
    return { desde: ayer, hasta: ayer };
  }
  const { cubre } = MESES[frecuencia];
  // Día 0 del mes del disparo = último día del mes anterior.
  return { desde: iso(y, m - cubre, 1), hasta: iso(y, m, 0) };
}

/** Disparos de la regla en `(desdeExcl, hastaIncl]`, del más viejo al más nuevo, como mucho `limite`. */
export function disparosEntre(regla: ReglaCorte, desdeExcl: Date, hastaIncl: Date, limite = Number.POSITIVE_INFINITY): Corte[] {
  const out: Corte[] = [];
  if (hastaIncl.getTime() <= desdeExcl.getTime()) return out;
  const ini = civilBogota(desdeExcl);
  const fin = civilBogota(hastaIncl);
  const entra = (t: Date) => t.getTime() > desdeExcl.getTime() && t.getTime() <= hastaIncl.getTime();

  if (regla.frecuencia === 'diaria') {
    for (let k = 0; out.length < limite; k++) {
      const f = new Date(Date.UTC(ini.y, ini.m, ini.d + k));
      const y = f.getUTCFullYear(); const m = f.getUTCMonth(); const d = f.getUTCDate();
      if (y > fin.y || (y === fin.y && (m > fin.m || (m === fin.m && d > fin.d)))) break;
      const disparo = instanteBogota(y, m, d, regla.hora);
      if (entra(disparo)) out.push({ disparo, ...rangoDelCorte('diaria', y, m, d) });
    }
    return out;
  }

  const dia = regla.diaDelMes ?? 1;
  const meses = MESES[regla.frecuencia].disparo;
  for (let k = 0; out.length < limite; k++) {
    const y = ini.y + Math.floor((ini.m + k) / 12);
    const m = (ini.m + k) % 12;
    if (y > fin.y || (y === fin.y && m > fin.m)) break;
    if (!meses.includes(m)) continue;
    const disparo = instanteBogota(y, m, dia, regla.hora);
    if (entra(disparo)) out.push({ disparo, ...rangoDelCorte(regla.frecuencia, y, m, dia) });
  }
  return out;
}

/** Ventana de recuperación de cortes perdidos (§4.4). */
export const VENTANA_RECUPERACION_MS = 72 * HORA_MS;

/**
 * Cortes vencidos de una programación: los disparos en `(base, ahora]` con `base = max(vigenteDesde, ultimoCorteEn,
 * ahora − 72 h)`, del más viejo al más nuevo. `omitidos` = los disparos en `(max(vigenteDesde, ultimoCorteEn),
 * ahora − 72 h]` que ya no se generan (cron apagado o caído): el cron solo avanza el corte hasta el último.
 */
export function cortesVencidos(
  regla: ReglaCorte,
  marcas: { vigenteDesde: Date; ultimoCorteEn: Date | null },
  ahora: Date,
): { vencidos: Corte[]; ultimoOmitido: Corte | null } {
  const piso = Math.max(marcas.vigenteDesde.getTime(), marcas.ultimoCorteEn?.getTime() ?? 0);
  const ventana = ahora.getTime() - VENTANA_RECUPERACION_MS;
  const base = new Date(Math.max(piso, ventana));
  const vencidos = disparosEntre(regla, base, ahora);
  let ultimoOmitido: Corte | null = null;
  if (piso < ventana) {
    const omitidos = disparosEntre(regla, new Date(piso), new Date(ventana));
    ultimoOmitido = omitidos.length ? omitidos[omitidos.length - 1] : null;
  }
  return { vencidos, ultimoOmitido };
}

/** Siguiente disparo estrictamente posterior a `despuesDe` (horizonte: 400 días, sobra para la anual). */
export function proximoCorte(regla: ReglaCorte, despuesDe: Date): Corte | null {
  const [c] = disparosEntre(regla, despuesDe, new Date(despuesDe.getTime() + 400 * 24 * HORA_MS), 1);
  return c ?? null;
}

/** ISO con el desfase de Bogotá (`2026-12-05T07:00:00-05:00`), para `ProximoCorteInforme.disparo`. */
export function isoBogota(t: Date): string {
  const b = new Date(t.getTime() - DESFASE_BOGOTA_H * HORA_MS);
  return `${b.getUTCFullYear()}-${dos(b.getUTCMonth() + 1)}-${dos(b.getUTCDate())}T${dos(b.getUTCHours())}:${dos(b.getUTCMinutes())}:00-05:00`;
}
