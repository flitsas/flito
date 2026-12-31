// Latido de los tickets de soporte (Épica #15202): el aviso agrupado de tickets nuevos y la cola de correos. Se enciende con `TICKETS_CRON`.
// Puede correr en varios procesos a la vez: la cola se toma con candado en la base y el aviso agrupado lleva la ventana en su clave.
// Logs: conteos, host y clase del error; ningún dato de personas.
import os from 'node:os';
import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';
import { avisarTicketsNuevos } from './flito-tickets.avisos.js';
import { drenarCorreos } from './flito-tickets.correos.js';
import { errorSinDatos } from './flito-tickets.http.js';

const log = loggerFor('flito-tickets-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`.slice(-120);
export const LATIDO_TICKETS_MS = 30_000;

let timer: NodeJS.Timeout | null = null;
let enVuelo = false;
/** Se dice una vez al cambiar, no en cada latido. */
let sinConfigurar: boolean | null = null;

async function intentar(parte: string, hacer: () => Promise<void>): Promise<void> {
  try {
    await hacer();
  } catch (e) {
    log.error({ host: HOST_ID, parte, err: errorSinDatos(e).message }, 'falló una parte del latido de tickets');
  }
}

/** Un latido. Que falle una parte no frena la otra. */
export async function latidoTickets(ahora: Date = new Date()): Promise<void> {
  if (enVuelo) return;
  enVuelo = true;
  try {
    await intentar('avisos', async () => { await avisarTicketsNuevos(ahora); });
    await intentar('correos', async () => {
      const r = await drenarCorreos(HOST_ID);
      if ((r === null) !== sinConfigurar) {
        sinConfigurar = r === null;
        log.info({ host: HOST_ID, sinConfigurar }, 'correos de tickets: sin servidor, remitente o dominios, esperan en la cola');
      }
      if (r && r.enviado + r.omitido + r.fallido > 0) log.info({ host: HOST_ID, ...r }, 'correos de tickets');
    });
  } finally {
    enVuelo = false;
  }
}

export function startTicketsCron(): void {
  if (timer) return;
  if (!env.TICKETS_CRON) { log.info({ host: HOST_ID }, 'cron de tickets apagado'); return; }
  log.info({ host: HOST_ID, cadaMs: LATIDO_TICKETS_MS }, 'cron de tickets activo');
  timer = setInterval(() => { void latidoTickets(); }, LATIDO_TICKETS_MS);
  timer.unref();
}

export function stopTicketsCron(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  log.info({ host: HOST_ID }, 'cron de tickets detenido');
}
