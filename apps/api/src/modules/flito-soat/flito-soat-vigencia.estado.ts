// FLITO SOAT — estado de la verificación diaria de vigencia para la tarjeta Sincronización (Épica #14596,
// bloque 6, D6 y D4-bis). Compone el interruptor (`flito-soat-vigencia.interruptor.service.ts`) con la
// corrida más reciente de `flito_soat_vigencia_corridas` (0334).
//
// Archivo aparte para no cerrar un ciclo de imports (calco de `flito-adquirido-detector.estado.ts`): la
// última corrida reutiliza `leerEstadoDelDia` del cron, así que la UI y el cron no pueden dar cifras
// distintas. Solo conteos: la tabla no guarda ningún identificador de vehículo.
//
// D4-bis: `proximoIntentoEn` es `null` con la vigencia apagada y si la corrida no es de HOY en Bogotá (el
// cron nunca lanza el reintento de un día anterior). Si es de hoy puede estar en el pasado: «vencido, lo
// lanza el próximo latido».

import { sql } from 'drizzle-orm';
import type { EstadoVigenciaSoatSync, UltimaCorridaVigenciaSoat } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoSoatVigenciaCorridas } from '../../db/schema.js';
import { ahoraEnBogota } from '../flito-adquirido-detector/flito-adquirido-detector.cron.js';
import { leerEstadoDelDia } from './flito-soat-vigencia.cron.js';
import { leerInterruptorVigencia } from './flito-soat-vigencia.interruptor.service.js';

/**
 * La corrida del día más reciente con corridas; `null` si la vigencia nunca corrió en este ambiente.
 * `encendido` es el interruptor: apagada, no hay próximo intento que anunciar.
 */
export async function leerUltimaCorridaVigencia(
  encendido: boolean, ahora: Date = new Date(),
): Promise<UltimaCorridaVigenciaSoat | null> {
  // `::text` para no depender de cómo el driver devuelva un `date` crudo en una agregación.
  const [fila] = await db
    .select({ dia: sql<string | null>`max(${flitoSoatVigenciaCorridas.dia})::text` })
    .from(flitoSoatVigenciaCorridas);
  const dia = fila?.dia ?? null;
  if (!dia) return null;
  const estado = await leerEstadoDelDia(dia);
  if (!estado) return null;
  return {
    dia: estado.dia,
    estado: estado.estado,
    verificados: estado.verificados,
    sinRespuesta: estado.pendientes,
    proximoIntentoEn: encendido && estado.dia === ahoraEnBogota(ahora).dia ? estado.proximoIntentoEn : null,
  };
}

/** `GET /vigencia-soat` y respuesta de los dos PUT: el interruptor más la última corrida. */
export async function leerEstadoVigenciaSoat(ahora: Date = new Date()): Promise<EstadoVigenciaSoatSync> {
  const interruptor = await leerInterruptorVigencia();
  const ultimaCorrida = await leerUltimaCorridaVigencia(interruptor.encendido, ahora);
  return { ...interruptor, ultimaCorrida };
}
