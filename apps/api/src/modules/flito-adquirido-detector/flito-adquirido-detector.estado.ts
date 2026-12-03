// FLITO adquirido — estado del detector nocturno para el panel de Sincronización (Épica #14596, bloques 3 y 5).
// Compone el interruptor (`flito-adquirido-detector.interruptor.service.ts`) con la corrida más reciente.
//
// Archivo aparte para no cerrar un ciclo de imports: el cron lee el interruptor del servicio, y la última
// corrida reutiliza `leerEstadoDelDia` del cron. Así la UI y el cron no pueden dar cifras distintas: es la
// MISMA lectura del día (verificados sumados sobre el día; estado, sin verificar y próximo reintento del
// último intento). Solo conteos: la tabla de corridas no guarda ningún identificador de vehículo.
//
// Bloque 5 (diseño slim D6):
//   · `consolidarCorrida` (pura) deriva de las filas del día si hay un intento en ejecución, si el último
//     cerró por falla interna (o murió sin latido: RN-AV3) y los cuatro conteos consolidados.
//   · `motivoReintentoNoDisponible` es la ÚNICA regla de disponibilidad del reintento manual: la usan el
//     DTO y el POST, así que la UI no la replica.
//   · `proximoIntentoEn` es `null` con el detector apagado (H5): no se anuncia un intento que no ocurrirá.
//
// Bloque 6 (D4): también es `null` si la última corrida no es de HOY en Bogotá (el cron nunca lanza el
// reintento de un día anterior). Si es de hoy puede estar en el pasado: «vencido, lo lanza el próximo latido».
//
// Bloque 6b: `desglose` (SOAT solicitados / derechos aprobados) es el del ÚLTIMO intento del día; `null` si
// sus dos columnas son NULL (fila anterior a la 0337).

import { sql } from 'drizzle-orm';
import type {
  CodigoReintentoDetectorNoDisponible, ConteosCorridaDetector, DesgloseCorridaDetector, EstadoDetectorAdquirido,
  IntentoEnEjecucionDetector, TipoIntentoDetector, UltimaCorridaDetectorAdquirido,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoSoatVerificacionCorridas } from '../../db/schema.js';
import { ahoraEnBogota, leerEstadoDelDia, leerFilasDelDia, type FilaCorridaDelDia } from './flito-adquirido-detector.cron.js';
import { leerInterruptorDetector } from './flito-adquirido-detector.interruptor.service.js';
import { LATIDO_CADUCO_MS } from './flito-adquirido-detector.avance.js';

/** Lo que `consolidarCorrida` deriva de las filas del día. */
export interface CorridaConsolidada {
  ejecutando: boolean;
  intentoEnEjecucion: IntentoEnEjecucionDetector | null;
  conteos: ConteosCorridaDetector | null;
  universo: number | null;
  falloInterno: boolean;
  desglose: DesgloseCorridaDetector | null;
}

const NEUTRA: CorridaConsolidada = {
  ejecutando: false, intentoEnEjecucion: null, conteos: null, universo: null, falloInterno: false, desglose: null,
};

function aMs(v: Date | string | null | undefined): number | null {
  if (v == null) return null;
  const ms = v instanceof Date ? v.getTime() : Date.parse(v);
  return Number.isNaN(ms) ? null : ms;
}

const n = (v: number | null | undefined): number => Number(v ?? 0);

/**
 * Derivación pura del día (D6). Ordena por `intento` en JS (el mock de la suite ignora `orderBy`).
 * `L` es la fila de mayor `intento`.
 */
export function consolidarCorrida(filas: FilaCorridaDelDia[], ahora: Date): CorridaConsolidada {
  if (filas.length === 0) return NEUTRA;
  const orden = [...filas].sort((a, b) => n(a.intento) - n(b.intento));
  const L = orden[orden.length - 1]!;
  const previa = orden.length > 1 ? orden[orden.length - 2]! : null;

  const abierta = aMs(L.cerradaEn) === null;
  const vida = aMs(L.latidoEn) ?? aMs(L.iniciadaEn);
  // RN-AV3: abierta y con signo de vida reciente = en ejecución; abierta y sin él = el proceso murió.
  const ejecutando = abierta && vida !== null && vida >= ahora.getTime() - LATIDO_CADUCO_MS;
  const falloInterno = L.falloInterno === true || (abierta && !ejecutando);

  const tipo: TipoIntentoDetector = L.manual ? 'reintento_manual' : (n(L.intento) === 1 ? 'corrida' : 'reintento_automatico');
  const iniciada = aMs(L.iniciadaEn);
  const intentoEnEjecucion = ejecutando && iniciada !== null
    ? { tipo, inicio: new Date(iniciada).toISOString() }
    : null;

  let conteos: ConteosCorridaDetector | null = null;
  if (!orden.some((f) => f.adquiridos === null || f.adquiridos === undefined)) {
    const adquiridos = orden.reduce((s, f) => s + n(f.adquiridos), 0);
    const sinRegistro = orden.reduce((s, f) => s + Math.max(0, n(f.verificados) - n(f.adquiridos)), 0);
    let sinRespuesta: number;
    if (n(L.intento) === 1 || (!abierta && !L.falloInterno)) {
      sinRespuesta = n(L.fallidos);
    } else {
      // Reintento en vuelo, muerto o con falla: lo que el intento todavía no resolvió de su base.
      const base = n(L.total) > 0 ? n(L.total) : n(previa?.fallidos);
      sinRespuesta = Math.max(0, base - n(L.verificados));
    }
    conteos = { procesados: adquiridos + sinRegistro + sinRespuesta, adquiridos, sinRegistro, sinRespuesta };
  }

  const universo = ejecutando && tipo === 'corrida' && n(L.total) > 0 ? n(L.total) : null;
  // Bloque 6b: el desglose es el del último intento; NULL en las dos columnas = desconocido.
  const desglose = L.totalSoat == null && L.totalDerechos == null
    ? null
    : { soat: n(L.totalSoat), derechos: n(L.totalDerechos) };
  return { ejecutando, intentoEnEjecucion, conteos, universo, falloInterno, desglose };
}

/**
 * La regla ÚNICA de disponibilidad del reintento manual (D6), en este orden. `null` = disponible.
 * La usan el DTO (`reintentoManualDisponible`) y el POST (409 con el código).
 */
export function motivoReintentoNoDisponible(
  encendido: boolean, corrida: UltimaCorridaDetectorAdquirido | null, hoyBogota: string,
): CodigoReintentoDetectorNoDisponible | null {
  if (!encendido) return 'apagado';
  if (corrida?.ejecutando) return 'ya_en_ejecucion';
  if (!corrida || corrida.dia !== hoyBogota) return 'sin_corrida_hoy';
  if (corrida.falloInterno) return 'fallo_interno';
  const sinRespuesta = corrida.conteos ? corrida.conteos.sinRespuesta : corrida.sinVerificar;
  if (corrida.estado === 'completa' || sinRespuesta === 0) return 'sin_pendientes';
  return null;
}

/**
 * La corrida del día más reciente con corridas; `null` si el detector nunca corrió en este ambiente.
 * `encendido` es el interruptor: apagado, no hay próximo intento que anunciar (H5) ni reintento manual.
 */
export async function leerUltimaCorridaDetector(
  encendido: boolean, ahora: Date = new Date(),
): Promise<UltimaCorridaDetectorAdquirido | null> {
  // `::text` para no depender de cómo el driver devuelva un `date` crudo en una agregación.
  const [fila] = await db
    .select({ dia: sql<string | null>`max(${flitoSoatVerificacionCorridas.dia})::text` })
    .from(flitoSoatVerificacionCorridas);
  const dia = fila?.dia ?? null;
  if (!dia) return null;
  const estado = await leerEstadoDelDia(dia);
  if (!estado) return null;
  const consolidada = consolidarCorrida(await leerFilasDelDia(dia), ahora);
  const corrida: UltimaCorridaDetectorAdquirido = {
    dia: estado.dia,
    estado: estado.estado,
    verificados: estado.verificados,
    sinVerificar: estado.pendientes,
    // D4: solo se anuncia si el proceso está encendido y la corrida es de hoy en Bogotá.
    proximoIntentoEn: encendido && estado.dia === ahoraEnBogota(ahora).dia ? estado.proximoIntentoEn : null,
    ...consolidada,
    reintentoManualDisponible: false,
  };
  corrida.reintentoManualDisponible =
    motivoReintentoNoDisponible(encendido, corrida, ahoraEnBogota(ahora).dia) === null;
  return corrida;
}

/** `GET /detector-adquirido`, respuesta de los PUT y del POST de reintento: el interruptor más la última corrida. */
export async function leerEstadoDetector(ahora: Date = new Date()): Promise<EstadoDetectorAdquirido> {
  const interruptor = await leerInterruptorDetector();
  const ultimaCorrida = await leerUltimaCorridaDetector(interruptor.encendido, ahora);
  return { ...interruptor, ultimaCorrida };
}
