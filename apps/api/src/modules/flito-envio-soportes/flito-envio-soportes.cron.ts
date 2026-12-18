// Épica #14712 (ADR-0060 + delta D7, Q2) — latido del envío de soportes (America/Bogota).
//
// Interruptor: ajuste del sistema (`flito_envio_soportes_ajustes`, ver `.ajustes.ts`) y, sin registro, `ENVIO_SOPORTES_CRON`
// como valor por defecto (apagado si falta). El timer arranca SIEMPRE; cada latido consulta el interruptor (caché ~15 s)
// y, apagado, NO encola (ni slot ni incremental, y la marca incremental no avanza) pero SÍ drena: la toma excluye las
// `automatico`, así que solo sale lo manual y los reenvíos que quedaron en cola (reintentos incluidos). Período `ENVIO_SOPORTES_TICK_MS` (60 s). Cada latido:
//   1. Encolado (bajo `withLock`), por cada config abierta activa|en_prueba:
//      · si la hora Bogotá en curso está en sus `horas` y la corrida (UNIQUE config_id+día+hora) no estaba reclamada:
//        barrido COMPLETO de esa programación (recuperación de lo que el incremental no vio);
//      · si no: INCREMENTAL (Q2, disparo al asociar) — solo los trámites con un soporte cuyo vínculo cambió desde la
//        pasada anterior (menos un margen). Latencia ≤ 1 latido. Misma idempotencia por firma que el slot.
//   2. Drenaje (sin candado: la toma es FOR UPDATE SKIP LOCKED): envía lo vencido, incluido lo recién encolado y los
//      reintentos que quedaron para este slot. Sin remitente guardado no toma nada.
// La marca de la pasada vive en el proceso: tras un reinicio se mira la ventana máxima; lo más viejo lo recoge el slot.
import os from 'os';
import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';
import { withLock } from '../../shared/utils/lock.js';
import { relojBogota } from '../../shared/utils/reloj-bogota.js';
import { configsAbiertasEnMarcha, horasDeConfig } from './flito-envio-soportes.config.js';
import { motorEnvioHabilitado } from './flito-envio-soportes.ajustes.js';
import { esHoraDeSlot } from './flito-envio-soportes.horas.js';
import {
  drenarColaEnvioSoportes, encolarIncremental, encolarSlot, type ResultadoDrenaje,
} from './flito-envio-soportes.motor.js';

const log = loggerFor('flito-envio-soportes.cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;

/** Cabe en `system_locks.lock_name` (50). */
export const LOCK_ENVIO_SOPORTES = 'flito-envio-soportes-encolado';
export const LOCK_TTL_ENVIO_SOPORTES_MS = 10 * 60_000;
/** Solape hacia atrás de cada pasada incremental: transacciones largas y desfase de reloj app ↔ BD. */
export const MARGEN_INCREMENTAL_MS = 5 * 60_000;
/** Lo más atrás que mira una pasada incremental (arranque, o marca retenida por fallos): lo anterior es del slot. */
export const VENTANA_MAX_INCREMENTAL_MS = 60 * 60_000;

let timer: NodeJS.Timeout | null = null;
let enVuelo = false;
/** Inicio de la última pasada incremental completa (sin fallos ni lotes llenos) de este proceso. */
let ultimaPasadaIncremental: Date | null = null;
/** Último estado del interruptor visto por el latido: se loguea solo al cambiar (sin spam cada 60 s). */
let ultimoHabilitado: boolean | null = null;

const nombreDeError = (e: unknown): string => (e instanceof Error && e.name ? e.name : 'error');

/** Solo tests. */
export function reiniciarEstadoCronEnvioSoportes(): void {
  enVuelo = false;
  ultimaPasadaIncremental = null;
  ultimoHabilitado = null;
}

/** Desde cuándo mira la pasada incremental: la anterior menos el margen, nunca más atrás que la ventana máxima. */
export function desdeIncremental(ahora: Date, ultimaPasada: Date | null): Date {
  const tope = ahora.getTime() - VENTANA_MAX_INCREMENTAL_MS;
  const base = ultimaPasada ? ultimaPasada.getTime() - MARGEN_INCREMENTAL_MS : tope;
  return new Date(Math.max(base, tope));
}

/**
 * Fase 1: barrido de slot o incremental por config. `null` si otra instancia tiene el candado (la marca no se mueve).
 * La marca solo avanza si ninguna compañía falló ni llenó su lote: así la siguiente pasada vuelve a mirar lo suyo.
 */
export async function encolarSlotsEnCurso(ahora: Date): Promise<number | null> {
  const desde = desdeIncremental(ahora, ultimaPasadaIncremental);
  const r = await withLock(LOCK_ENVIO_SOPORTES, LOCK_TTL_ENVIO_SOPORTES_MS, async () => {
    const slot = relojBogota(ahora);
    let encolados = 0;
    let avanzar = true;
    for (const c of await configsAbiertasEnMarcha()) {
      try {
        const barrido = esHoraDeSlot(horasDeConfig(c), ahora) ? await encolarSlot(c, slot, ahora) : null;
        if (barrido !== null) {
          encolados += barrido;
          continue;
        }
        const inc = await encolarIncremental(c, desde, ahora);
        encolados += inc.encolados;
        if (!inc.completo) avanzar = false;
      } catch (e) {
        // Una compañía con un dato raro no frena a las demás; su corrida quedó reclamada y se reintenta al otro slot.
        avanzar = false;
        log.error({ host: HOST_ID, companiaId: c.companiaId, configId: c.id, err: nombreDeError(e) },
          'encolado de envío de soportes falló para una compañía');
      }
    }
    return { encolados, avanzar };
  });
  if (r === null) return null;
  if (r.avanzar) ultimaPasadaIncremental = ahora;
  return r.encolados;
}

export async function latidoEnvioSoportes(ahora: Date = new Date()): Promise<{
  resultado: 'en_vuelo' | 'apagado' | 'corrida' | 'fallo';
  encolados?: number | null;
  drenado?: ResultadoDrenaje;
}> {
  if (enVuelo) return { resultado: 'en_vuelo' };
  enVuelo = true;
  try {
    const habilitado = await motorEnvioHabilitado();
    if (habilitado !== ultimoHabilitado) {
      log.info({ host: HOST_ID, habilitado }, habilitado ? 'envío de soportes ENCENDIDO' : 'envío de soportes APAGADO');
      ultimoHabilitado = habilitado;
    }
    if (!habilitado) {
      // Apagado es el estado por defecto (sin remitente → `sin_from` en cada latido): solo se loguea si salió algo.
      const drenado = await drenarColaEnvioSoportes({ tomadoPor: HOST_ID, ahora });
      if (drenado.tomadas > 0) log.info({ host: HOST_ID, apagado: true, ...drenado }, 'cron envío de soportes');
      return { resultado: 'apagado', drenado };
    }
    const encolados = await encolarSlotsEnCurso(ahora);
    const drenado = await drenarColaEnvioSoportes({ tomadoPor: HOST_ID, ahora });
    if ((encolados ?? 0) > 0 || drenado.tomadas > 0 || drenado.bloqueado === 'sin_from') {
      log.info({ host: HOST_ID, encolados, ...drenado }, 'cron envío de soportes');
    }
    return { resultado: 'corrida', encolados, drenado };
  } catch (e) {
    log.error({ host: HOST_ID, err: nombreDeError(e) }, 'cron envío de soportes falló');
    return { resultado: 'fallo' };
  } finally {
    enVuelo = false;
  }
}

export function startEnvioSoportesCron(): void {
  if (timer) return;
  log.info({ host: HOST_ID, intervalS: env.ENVIO_SOPORTES_TICK_MS / 1000, zona: 'America/Bogota' },
    'latido de envío de soportes programado (el interruptor se consulta en cada latido)');
  timer = setInterval(() => {
    void latidoEnvioSoportes().catch((e) => {
      log.error({ host: HOST_ID, err: nombreDeError(e) }, 'latido envío de soportes');
    });
  }, env.ENVIO_SOPORTES_TICK_MS);
  timer.unref();
}

export function stopEnvioSoportesCron(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    log.info('cron de envío de soportes detenido');
  }
}
