// FLITO «adquirido» — la corrida diaria del detector (Épica #14596, ADR-0055, Bloque 2).
//
// Una sola corrida por día (la del cron, con su candado, sus reintentos y su registro de corridas)
// hace dos recorridos y suma sus conteos:
//   · SOAT: `recorrerVigenciaSoat` con el censo del DETECTOR (bloque 6, D1: solo `solicitado` sin marca y
//     SIN comprobante; escribe `estado_vigencia` y, con la regla de los 30 días, `adquirido_*`). Los SOAT
//     con comprobante son de la verificación de vigencia, que corre aparte (`flito-soat-vigencia.cron.ts`).
//   · Derechos: `recorrerDerechosPorVerificar` (cola de trámites aprobados; `adquirido_*` por RUNT).
//
// El presupuesto es TOTAL: el recorrido de derechos recibe el instante en que se acaba el de la corrida
// entera, no su propio tope. Si no, la corrida podría durar más que el TTL del candado.

// Bloque 5 (Épica #14596, D2/D3): la corrida lee los DOS censos antes de consultar nada, fija el universo
// en el avance (no salta a mitad, cuando entran los derechos) y pasa a los dos recorridos el avance y el
// `debeSeguir` del interruptor. Sin opciones, se comporta como antes.

import type { ResumenMotivosCorrida } from '@operaciones/shared-types';
import {
  leerCensoVigencia, PRESUPUESTO_CORRIDA_MS, recorrerVigenciaSoat, type RecorridoVigenciaParams,
  type ResultadoRecorridoVigencia,
} from '../flito-soat/flito-soat-vigencia.service.js';
import { derechosPorVerificar, recorrerDerechosPorVerificar } from './flito-adquirido-derechos.recorrido.js';
import type { AvanceIntento } from './flito-adquirido-detector.avance.js';

export interface OpcionesCorridaDetector {
  avance?: AvanceIntento;
  debeSeguir?: () => Promise<boolean>;
}

export async function recorrerDetectorAdquirido(
  params: RecorridoVigenciaParams, opciones: OpcionesCorridaDetector = {},
): Promise<ResultadoRecorridoVigencia> {
  const finMs = Date.now() + PRESUPUESTO_CORRIDA_MS;
  const { avance, debeSeguir } = opciones;

  // Los dos censos primero: el universo se conoce desde el primer lote.
  const vehiculos = await leerCensoVigencia(params.dia, 'detector');
  const filas = await derechosPorVerificar(params.dia);
  if (avance) {
    // Bloque 6b: el mismo volcado inicial deja el desglose (SOAT solicitados / derechos aprobados).
    avance.fijarTotal(vehiculos.length + filas.length, { soat: vehiculos.length, derechos: filas.length });
    await avance.volcar();
  }

  const soat = await recorrerVigenciaSoat(params, { vehiculos, avance, debeSeguir });
  const derechos = await recorrerDerechosPorVerificar({ ...params, finMs, opciones: { filas, avance, debeSeguir } });

  const motivos: Record<string, number> = { ...soat.motivos };
  for (const [clave, n] of Object.entries(derechos.motivos)) {
    motivos[clave] = (motivos[clave] ?? 0) + n;
  }

  return {
    considerados: soat.considerados + derechos.considerados,
    verificados: soat.verificados + derechos.verificados,
    pendientes: soat.pendientes + derechos.pendientes,
    cambiaron: soat.cambiaron + derechos.cambiaron,
    adquiridos: soat.adquiridos + derechos.adquiridos,
    motivos: motivos as ResumenMotivosCorrida,
  };
}
