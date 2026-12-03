// FLITO adquirido — estado del detector nocturno para el panel de Sincronización (Épica #14596, bloque 3).
// Compone el interruptor (`flito-adquirido-detector.interruptor.service.ts`) con la corrida más reciente.
//
// Archivo aparte para no cerrar un ciclo de imports: el cron lee el interruptor del servicio, y la última
// corrida reutiliza `leerEstadoDelDia` del cron. Así la UI y el cron no pueden dar cifras distintas: es la
// MISMA lectura del día (verificados sumados sobre el día; estado, sin verificar y próximo reintento del
// último intento). Solo conteos: la tabla de corridas no guarda ningún identificador de vehículo.

import { sql } from 'drizzle-orm';
import type { EstadoDetectorAdquirido, UltimaCorridaDetectorAdquirido } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoSoatVerificacionCorridas } from '../../db/schema.js';
import { leerEstadoDelDia } from './flito-adquirido-detector.cron.js';
import { leerInterruptorDetector } from './flito-adquirido-detector.interruptor.service.js';

/** La corrida del día más reciente con corridas; `null` si el detector nunca corrió en este ambiente. */
export async function leerUltimaCorridaDetector(): Promise<UltimaCorridaDetectorAdquirido | null> {
  // `::text` para no depender de cómo el driver devuelva un `date` crudo en una agregación.
  const [fila] = await db
    .select({ dia: sql<string | null>`max(${flitoSoatVerificacionCorridas.dia})::text` })
    .from(flitoSoatVerificacionCorridas);
  const dia = fila?.dia ?? null;
  if (!dia) return null;
  const estado = await leerEstadoDelDia(dia);
  if (!estado) return null;
  return {
    dia: estado.dia,
    estado: estado.estado,
    verificados: estado.verificados,
    sinVerificar: estado.pendientes,
    proximoIntentoEn: estado.proximoIntentoEn,
    // Épica #14596, bloque 5 — STUB del contrato (bloque 0): valores neutros para que compile con el DTO
    // nuevo. El bloque 1 los reemplaza por `consolidarCorrida` y `motivoReintentoNoDisponible`.
    ejecutando: false,
    intentoEnEjecucion: null,
    conteos: null,
    universo: null,
    falloInterno: false,
    reintentoManualDisponible: false,
  };
}

/** `GET /detector-adquirido` y respuesta del PUT: el interruptor más la última corrida. */
export async function leerEstadoDetector(): Promise<EstadoDetectorAdquirido> {
  const [interruptor, ultimaCorrida] = await Promise.all([leerInterruptorDetector(), leerUltimaCorridaDetector()]);
  return { ...interruptor, ultimaCorrida };
}
