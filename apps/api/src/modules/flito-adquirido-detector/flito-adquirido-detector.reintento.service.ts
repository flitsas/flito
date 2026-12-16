// FLITO adquirido — REINTENTO MANUAL de los pendientes del día (Épica #14596, bloque 5, diseño slim D5/D7;
// adenda del bloque 5 de ADR-0055).
//
// Lo pide un admin desde el panel (`POST /api/flito/sync/detector-adquirido/reintento`, función
// `tramites.sincronizacion.configurar`). Es un intento más del día con su fila y `manual = true` (RN-D8 del
// cron): no consume los tres reintentos automáticos ni mueve su hora.
//
// RN-R1  La disponibilidad es UNA regla (`motivoReintentoNoDisponible`), la misma del DTO. Se evalúa antes
//        del candado y OTRA VEZ dentro, por si hubo una carrera. No disponible → `ReintentoDetectorNoDisponibleError`
//        (la ruta lo traduce a 409 con el código y el estado vigente).
// RN-R2  Mismo candado que el cron (`NOMBRE_LOCK`), que es también el de la verificación de vigencia SOAT
//        (bloque 6, D3). Sin candado: `ya_en_ejecucion` si el detector tiene un intento en ejecución hoy;
//        si no, lo tiene la vigencia → `runt_ocupado`.
// RN-R3  Con el candado: escritura de ENTRADA (fila `manual`, latido), respuesta con el estado ya en
//        `ejecutando`, y el recorrido en SEGUNDO PLANO. Ese recorrido nunca deja escapar una promesa
//        rechazada: `catch` con el nombre del error (AC7) y `finally` que libera el candado. Si algo falla
//        ANTES de lanzar el recorrido, el candado se libera antes de propagar.
// RN-R4  Sin PII: ni respuesta, ni log, ni auditoría llevan un identificador de vehículo. Solo conteos.

import os from 'os';
import type { CodigoReintentoDetectorNoDisponible, EstadoDetectorAdquirido } from '@operaciones/shared-types';
import { loggerFor } from '../../shared/logger.js';
import { acquireLock, releaseLock } from '../../shared/utils/lock.js';
import {
  abrirIntento, ahoraEnBogota, correrIntento, leerEstadoDelDia, LOCK_TTL_MS, NOMBRE_LOCK, nombreDeError,
} from './flito-adquirido-detector.cron.js';
import { leerEstadoDetector, motivoReintentoNoDisponible } from './flito-adquirido-detector.estado.js';

const log = loggerFor('flito-adquirido-detector-reintento');
const HOST_ID = `${os.hostname()}-${process.pid}`;

/** El reintento no está disponible ahora. Lleva el estado vigente para que la UI lo aplique sin otro GET. */
export class ReintentoDetectorNoDisponibleError extends Error {
  override name = 'ReintentoDetectorNoDisponibleError';
  constructor(readonly codigo: CodigoReintentoDetectorNoDisponible, readonly estado: EstadoDetectorAdquirido) {
    super(`Reintento no disponible: ${codigo}`);
  }
}

export interface ResultadoReintentoDetector {
  /** Estado completo, ya con `ultimaCorrida.ejecutando = true` y tipo `reintento_manual`. */
  estado: EstadoDetectorAdquirido;
  dia: string;
  intento: number;
  /** Vehículos sin respuesta del RUNT que este intento va a reintentar. */
  pendientes: number;
}

function exigirDisponible(estado: EstadoDetectorAdquirido, hoy: string): void {
  const motivo = motivoReintentoNoDisponible(estado.encendido, estado.ultimaCorrida, hoy);
  if (motivo) throw new ReintentoDetectorNoDisponibleError(motivo, estado);
}

/**
 * Lanza el reintento manual de los pendientes del día. Devuelve en cuanto la fila del intento está
 * abierta; el recorrido sigue en segundo plano dentro de este proceso (RN-R3).
 *
 * @param userId Id interno (opaco) de quien lo pidió, para el log de operación; la auditoría la escribe la ruta.
 */
export async function reintentarPendientesDetector(userId: number | string | null): Promise<ResultadoReintentoDetector> {
  const reloj = ahoraEnBogota(new Date());
  exigirDisponible(await leerEstadoDetector(), reloj.dia);

  if (!(await acquireLock(NOMBRE_LOCK, LOCK_TTL_MS))) {
    const vigente = await leerEstadoDetector();
    // D3: el candado es compartido. Si el detector no tiene un intento de hoy corriendo, lo tiene la vigencia.
    const delDetector = vigente.ultimaCorrida?.ejecutando === true && vigente.ultimaCorrida.dia === reloj.dia;
    throw new ReintentoDetectorNoDisponibleError(delDetector ? 'ya_en_ejecucion' : 'runt_ocupado', vigente);
  }

  let candadoEnSegundoPlano = false;
  try {
    // RN-R1: re-lectura dentro del candado (una corrida pudo cerrar o abrir el día mientras tanto).
    exigirDisponible(await leerEstadoDetector(), reloj.dia);
    const previo = await leerEstadoDelDia(reloj.dia);
    if (!previo) throw new ReintentoDetectorNoDisponibleError('sin_corrida_hoy', await leerEstadoDetector());

    const abierto = await abrirIntento(reloj, previo.intentos + 1, previo, { manual: true });
    const estado = await leerEstadoDetector();
    const pendientes = estado.ultimaCorrida?.conteos?.sinRespuesta ?? previo.pendientes;

    log.info(
      { host: HOST_ID, dia: reloj.dia, intento: abierto.intento, pendientes, usuarioId: userId },
      'detector de adquirido: reintento manual de los pendientes del día',
    );

    candadoEnSegundoPlano = true;
    void correrIntento(abierto)
      .catch((e: unknown) => log.error(
        { host: HOST_ID, dia: reloj.dia, intento: abierto.intento, err: nombreDeError(e) },
        'detector de adquirido: el reintento manual no pudo cerrar su intento',
      ))
      .finally(() => releaseLock(NOMBRE_LOCK).catch((e: unknown) => log.warn(
        { host: HOST_ID, err: nombreDeError(e) },
        'detector de adquirido: no se pudo liberar el candado tras el reintento manual (caduca solo)',
      )));

    return { estado, dia: reloj.dia, intento: abierto.intento, pendientes };
  } finally {
    if (!candadoEnSegundoPlano) await releaseLock(NOMBRE_LOCK);
  }
}
