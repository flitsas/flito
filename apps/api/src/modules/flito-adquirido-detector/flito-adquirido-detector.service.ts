// FLITO «adquirido» — la corrida diaria del detector (Épica #14596, ADR-0055, Bloque 2).
//
// Una sola corrida por día (la del cron, con su candado, sus reintentos y su registro de corridas)
// hace dos recorridos y suma sus conteos:
//   · SOAT: `recorrerVigenciaSoat` (censo con y sin comprobante; escribe `estado_vigencia` y, con la
//     regla de los 30 días, `adquirido_*`).
//   · Derechos: `recorrerDerechosPorVerificar` (cola de trámites aprobados; `adquirido_*` por RUNT).
//
// El presupuesto es TOTAL: el recorrido de derechos recibe el instante en que se acaba el de la corrida
// entera, no su propio tope. Si no, la corrida podría durar más que el TTL del candado.

import type { ResumenMotivosCorrida } from '@operaciones/shared-types';
import {
  PRESUPUESTO_CORRIDA_MS, recorrerVigenciaSoat, type RecorridoVigenciaParams,
  type ResultadoRecorridoVigencia,
} from '../flito-soat/flito-soat-vigencia.service.js';
import { recorrerDerechosPorVerificar } from './flito-adquirido-derechos.recorrido.js';

export async function recorrerDetectorAdquirido(
  params: RecorridoVigenciaParams,
): Promise<ResultadoRecorridoVigencia> {
  const finMs = Date.now() + PRESUPUESTO_CORRIDA_MS;
  const soat = await recorrerVigenciaSoat(params);
  const derechos = await recorrerDerechosPorVerificar({ ...params, finMs });

  const motivos: Record<string, number> = { ...soat.motivos };
  for (const [clave, n] of Object.entries(derechos.motivos)) {
    motivos[clave] = (motivos[clave] ?? 0) + n;
  }

  return {
    considerados: soat.considerados + derechos.considerados,
    verificados: soat.verificados + derechos.verificados,
    pendientes: soat.pendientes + derechos.pendientes,
    cambiaron: soat.cambiaron + derechos.cambiaron,
    motivos: motivos as ResumenMotivosCorrida,
  };
}
