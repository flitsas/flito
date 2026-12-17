// Épica #15147 (ADR-0066 D4, PR 2) — latido de la ingesta de comprobantes desde Outlook.
//
// Variables (config/env.ts):
//   OUTLOOK_INGESTA_CRON     `true`|`1` para encenderlo; APAGADO por defecto (como INFORMES_CRON). En DEV se enciende con
//                            OUTLOOK_INGESTA_CRON=true desde `flit-gitops` (`services/flito-dev/configmaps.yaml`); en QA/PDN, cuando se decida.
//   OUTLOOK_INGESTA_TICK_MS  período del latido (60 s por defecto; 10 s–1 h). NO es la frecuencia de lectura de cada buzón: esa es el
//                            `intervalo_minutos` de la conexión (≥ 5 min) y el latido solo mira cuáles ya tocan.
//   OUTLOOK_CLIENT_ID / _CLIENT_SECRET / _TENANT_ID / _REDIRECT_URI / OUTLOOK_ENC_KEY: sin la configuración completa (llave incluida)
//                            el latido no toca ninguna conexión ni toma el candado.
//
// Cada latido (sin solapes dentro del proceso) toma `withLock('flito-outlook-ingesta', 15 min)`: entre réplicas lee una sola; si otra
// tiene el candado, este latido es un no-op. La lógica vive en `flito-outlook-ingesta.ingesta.ts`.
// Logs: conteos y códigos; nunca remitentes, asuntos ni tokens.
import os from 'os';
import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';
import { withLock } from '../../shared/utils/lock.js';
import { ingerirConexionesDue, ingestaConfigurada, type ResumenIngesta } from './flito-outlook-ingesta.ingesta.js';

const log = loggerFor('flito-outlook-ingesta.cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;

/** Cabe en `system_locks.lock_name` (50). */
export const LOCK_OUTLOOK_INGESTA = 'flito-outlook-ingesta';
/** Mayor que el presupuesto del latido (10 min): si el dueño cae sin liberar, otra réplica lo toma al vencer. */
export const LOCK_TTL_OUTLOOK_INGESTA_MS = 15 * 60_000;

let timer: NodeJS.Timeout | null = null;
let enVuelo = false;

const nombreDeError = (e: unknown): string => (e instanceof Error && e.name ? e.name : 'error');

/** Solo tests. */
export function reiniciarEstadoCronOutlookIngesta(): void {
  enVuelo = false;
}

export type ResultadoLatidoOutlook =
  | { resultado: 'apagado' | 'en_vuelo' | 'sin_config' | 'lock_perdido' | 'fallo' }
  | { resultado: 'corrida'; resumen: ResumenIngesta };

export async function latidoOutlookIngesta(inicio: Date = new Date()): Promise<ResultadoLatidoOutlook> {
  if (!env.OUTLOOK_INGESTA_CRON) return { resultado: 'apagado' };
  if (enVuelo) return { resultado: 'en_vuelo' };
  enVuelo = true;
  try {
    if (!ingestaConfigurada()) return { resultado: 'sin_config' };
    const resumen = await withLock(LOCK_OUTLOOK_INGESTA, LOCK_TTL_OUTLOOK_INGESTA_MS, () => ingerirConexionesDue(inicio));
    if (resumen === null) return { resultado: 'lock_perdido' };
    if (resumen.conexiones > 0) log.info({ host: HOST_ID, ...resumen }, 'cron de ingesta de Outlook');
    return { resultado: 'corrida', resumen };
  } catch (e) {
    log.error({ host: HOST_ID, err: nombreDeError(e) }, 'cron de ingesta de Outlook falló');
    return { resultado: 'fallo' };
  } finally {
    enVuelo = false;
  }
}

export function startOutlookIngestaCron(): void {
  if (timer) return;
  if (!env.OUTLOOK_INGESTA_CRON) {
    log.info({ host: HOST_ID }, 'cron de ingesta de Outlook APAGADO (OUTLOOK_INGESTA_CRON)');
    return;
  }
  log.info({ host: HOST_ID, intervalS: env.OUTLOOK_INGESTA_TICK_MS / 1000 }, 'cron de ingesta de Outlook ACTIVO');
  timer = setInterval(() => {
    void latidoOutlookIngesta().catch((e) => log.error({ host: HOST_ID, err: nombreDeError(e) }, 'latido de ingesta de Outlook'));
  }, env.OUTLOOK_INGESTA_TICK_MS);
  timer.unref();
}

export function stopOutlookIngestaCron(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    log.info('cron de ingesta de Outlook detenido');
  }
}
