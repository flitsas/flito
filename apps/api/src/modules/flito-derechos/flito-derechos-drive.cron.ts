// Corrida diaria del Drive de la secretaría.
//
// Se enciende, se apaga y se le pone hora desde la aplicación (`flito_derechos_drive_automatico`,
// nace apagada: esto gasta OCR de pago). El proceso siempre arranca si SITTI está configurado y lee
// la base en cada latido, así que los cambios surten efecto sin reiniciar. Corre una vez al día.

import os from 'os';
import { sittiDriveConfigured } from '../../services/sittiDrive.js';
import { loggerFor } from '../../shared/logger.js';
import { barrerDrive, reclamarCorrida } from './flito-derechos-drive.automatico.service.js';
import { errorSinPii } from './flito-derechos-drive.log.js';

const log = loggerFor('flito-derechos-drive-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;

/** Cada cuánto se mira el interruptor. La corrida es UNA vez al día; esto solo decide cuándo. */
const LATIDO_MS = 60_000;

/** Zona del negocio. Se resuelve con Intl y no con la del contenedor, que en Docker es UTC. */
const ZONA = 'America/Bogota';

/**
 * Quién ejecuta el barrido. No hay usuario humano detrás, así que se firma como el sistema: los
 * derechos que registre quedarán con este `usuarioId` en la auditoría, y `origen: 'drive'` ya
 * distingue la vía.
 */
const CTX_CRON = { userId: null as unknown as number, username: 'cron:drive-derechos', role: 'admin' };

let timer: NodeJS.Timeout | null = null;

/** Fecha y hora en Bogotá, sin depender de la zona del proceso. */
function ahoraEnBogota(): { dia: string; hora: number } {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? '';
  return { dia: `${v('year')}-${v('month')}-${v('day')}`, hora: Number(v('hour')) };
}

export async function latido(): Promise<void> {
  const { dia, hora } = ahoraEnBogota();
  try {
    // El día se reclama ANTES de barrer: ni el latido siguiente ni un reinicio lo repiten.
    const desde = await reclamarCorrida(dia, hora);
    if (!desde) return;
    const r = await barrerDrive(CTX_CRON as never, desde);
    log.info({ host: HOST_ID, dia, candidatos: r.candidatos, procesados: r.procesados.length, fallidos: r.fallidos.length }, 'barrido diario del Drive');
  } catch (e) {
    log.error({ host: HOST_ID, dia, ...errorSinPii(e) }, 'barrido diario del Drive falló');
  }
}

export function startDerechosDriveCron(): void {
  if (timer) return;
  if (!sittiDriveConfigured()) {
    log.warn({ host: HOST_ID }, 'sin config SITTI (BASE_SITE/DRIVE_ID/FOLDER/STATE): la corrida del Drive no arranca');
    return;
  }
  // El día se reclama en la base, pero el candado por archivo es en memoria: asume una réplica de API.
  timer = setInterval(() => { void latido(); }, LATIDO_MS);
}

export function stopDerechosDriveCron(): void {
  if (timer) { clearInterval(timer); timer = null; }
}
