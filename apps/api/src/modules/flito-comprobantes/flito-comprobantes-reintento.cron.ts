// Bug #15217 — programación del reintento de comprobantes (`flito-comprobantes.reintento.ts`): cada 10 min, con candado
// para que una sola réplica lo corra. Puerta POSITIVA: sin `COMPROBANTES_REINTENTO_CRON_ENABLED=1` no arranca, porque mueve
// dinero sin nadie delante. `COMPROBANTES_AUTO_APLICAR=0` también lo detiene.
import os from 'os';
import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';
import { withLock } from '../../shared/utils/lock.js';
import { autoAplicarEncendida } from './flito-comprobantes.auto.js';
import { reintentarPendientes, type ResumenReintento } from './flito-comprobantes.reintento.js';

const log = loggerFor('flito-comprobantes-reintento-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;
export const INTERVALO_REINTENTO_MS = 10 * 60_000;
const LOCK = 'flito-comprobantes-reintento';
const LOCK_TTL_MS = 9 * 60_000;

let timer: NodeJS.Timeout | null = null;

/** Un latido; `null` = apagado, otra réplica tiene el candado o la corrida falló. */
export async function latidoReintento(): Promise<ResumenReintento | null> {
  if (!autoAplicarEncendida()) return null;
  try {
    const r = await withLock(LOCK, LOCK_TTL_MS, reintentarPendientes);
    if (r && Object.values(r).some((n) => n > 0)) log.info({ host: HOST_ID, ...r }, 'reintento de comprobantes');
    return r;
  } catch (e) {
    log.error({ host: HOST_ID, err: (e as Error)?.name }, 'reintento de comprobantes falló');
    return null;
  }
}

export function startComprobantesReintentoCron(): void {
  if (timer) return;
  if (!env.COMPROBANTES_REINTENTO_CRON_ENABLED) {
    log.info({ host: HOST_ID }, 'reintento de comprobantes DESHABILITADO (COMPROBANTES_REINTENTO_CRON_ENABLED!=1)');
    return;
  }
  log.info({ host: HOST_ID, intervalMin: INTERVALO_REINTENTO_MS / 60_000 }, 'reintento de comprobantes activo');
  timer = setInterval(() => { void latidoReintento(); }, INTERVALO_REINTENTO_MS);
}

export function stopComprobantesReintentoCron(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  log.info({ host: HOST_ID }, 'reintento de comprobantes detenido');
}
