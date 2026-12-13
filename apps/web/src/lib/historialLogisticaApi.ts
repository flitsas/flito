// Historial por placa de Logística (Épica #15021, bloque 5; delta §5.2, spec §7.5). Fuera de `api.ts`: viaja en el
// chunk de la consola, no en el de /login.
//
// Regla 14 (Habeas Data): la placa va en el BODY del POST, nunca en la URL; el resultado vive en memoria (estado de
// la consola), nunca en `localStorage`, `sessionStorage` ni en la URL de la página.
import type { BuscarHistorialPlacaCuerpo, HistorialPlacaRespuesta, LineaTiempoLogistica } from '@operaciones/shared-types';
import { api } from './api';

export const historialLogisticaApi = {
  /** 400 `PLACA_INVALIDA`, 403 (compañía, mensajero o sin `logistica.consola.ver`), 429 (10 por minuto). */
  buscar: (placa: string) =>
    api.post<HistorialPlacaRespuesta>('/flito/logistica/historial/buscar', { placa } satisfies BuscarHistorialPlacaCuerpo),
  /** La línea de tiempo del trámite (licencia y placa fusionadas), al abrir su acordeón. Id opaco en la ruta. */
  lineaTiempo: (tramiteId: string) =>
    api.get<LineaTiempoLogistica>(`/flito/logistica/tramites/${encodeURIComponent(tramiteId)}/linea-tiempo`),
};
