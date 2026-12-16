// Épica #14713 — PROGRAMACIÓN del worker del arranque por lotes (`flito_reconciliaciones`): un `setInterval` de 5 s.
// La lógica vive en `reconciliar-por-modalidad.ts`. Sin `withLock`: el reclamo con SKIP LOCKED ya serializa entre
// réplicas, y un tick que sigue corriendo no se solapa con el siguiente (bandera `enCurso`).
// Logs: host y nombre del error; ningún dato de persona.
import os from 'os';
import { loggerFor } from '../../shared/logger.js';
import { correrTickReconciliacion } from './reconciliar-por-modalidad.js';

const log = loggerFor('flito-reconciliacion-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;
/** Sondeo de la cola (diseño: 5 s). */
export const LATIDO_RECONCILIACION_MS = 5_000;

let timer: NodeJS.Timeout | null = null;
let enCurso = false;

/** Un tick protegido: nunca dos a la vez en el mismo proceso. Exportado para los tests. */
export async function tickReconciliacion(): Promise<void> {
  if (enCurso) return;
  enCurso = true;
  try {
    await correrTickReconciliacion();
  } catch (e) {
    log.error({ host: HOST_ID, err: e instanceof Error ? e.name : 'error' }, 'tick de la reconciliación por modalidad');
  } finally {
    enCurso = false;
  }
}

export function startReconciliacionCron(): void {
  if (timer) return;
  log.info({ host: HOST_ID, latidoMs: LATIDO_RECONCILIACION_MS }, 'worker de la reconciliación por modalidad ACTIVO');
  timer = setInterval(() => { void tickReconciliacion(); }, LATIDO_RECONCILIACION_MS);
  timer.unref();
}

export function stopReconciliacionCron(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  log.info({ host: HOST_ID }, 'worker de la reconciliación por modalidad detenido');
}
