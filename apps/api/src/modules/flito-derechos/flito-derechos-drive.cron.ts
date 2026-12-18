// Barrido diario del Drive de la secretaría — RETIRADO (Épica #15149, ADR-0067).
//
// El barrido automático ahora es del catálogo de Drives (`flito-drives-secretarias.cron.ts`): multi-conexión, con candado
// (`withLock`), switch y frecuencia por conexión, y «marcar visto» al primer encendido. Dos crons sobre la misma carpeta pagarían
// el OCR dos veces, así que este arranque queda como NO-OP (con aviso si alguien aún tiene `DRIVE_DERECHOS_CRON_ENABLED=1`).
// Las variables `DRIVE_DERECHOS_CRON_ENABLED` / `DRIVE_DERECHOS_CRON_HORA` ya no hacen nada y pueden retirarse del gitops.

import os from 'os';
import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';

const log = loggerFor('flito-derechos-drive-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;

export function startDerechosDriveCron(): void {
  log.info(
    { host: HOST_ID, configuradoAntes: env.DRIVE_DERECHOS_CRON_ENABLED },
    'barrido del Drive de derechos delegado a flito-drives-secretarias (este cron no hace nada)',
  );
}

export function stopDerechosDriveCron(): void {
  // Sin temporizador propio: nada que detener.
}
