// Avisos del usuario (Épica #14707 y Épica #15021, bloque 5; módulo `flito-avisos`). Sale de `api.ts` (delta X4) para
// viajar en los chunks que lo usan (la campana, «Mi ruta» y las colas de SOAT e Impuestos) y no en el de /login.
//
// Sin PII en la URL: la lista solo admite el enum `tipo` ([R6]) y el historial, un cursor opaco (uuid). «Marcar visto»
// manda la lista EXACTA de ids mostrados, no «todos»: un aviso que llegó después de pintar la lista no se oculta sin
// haberse visto.
import type {
  AvisosUsuarioRespuesta, BajaPushRespuesta, ClavePublicaPushRespuesta, ConteoAvisosRespuesta, HistorialAvisosRespuesta,
  MarcarAvisosVistosRespuesta, SuscripcionPushCuerpo, SuscripcionPushRespuesta, TipoAvisoUsuario,
} from '@operaciones/shared-types';
import { api } from './api';

const BASE = '/flito/avisos';

export const avisosApi = {
  /** No vistos (máx. 50) y su total. Con `tipo`, solo los de ese tipo ([R6]). */
  listar: (tipo?: TipoAvisoUsuario) =>
    api.get<AvisosUsuarioRespuesta>(tipo ? `${BASE}?tipo=${encodeURIComponent(tipo)}` : BASE),
  /** Solo el número de no vistos: lo que sondea la campana (X1). */
  conteo: () => api.get<ConteoAvisosRespuesta>(`${BASE}/conteo`),
  marcarVisto: (ids: string[]) => api.post<MarcarAvisosVistosRespuesta>(`${BASE}/visto`, { ids }),
  /** Los últimos 90 días, vistos o no, de 50 en 50. `antes` es el cursor `siguiente` de la página anterior. */
  historial: (antes?: string | null) =>
    api.get<HistorialAvisosRespuesta>(antes ? `${BASE}/historial?antes=${encodeURIComponent(antes)}` : `${BASE}/historial`),
  clavePublica: () => api.get<ClavePublicaPushRespuesta>(`${BASE}/push/clave-publica`),
  suscribir: (cuerpo: SuscripcionPushCuerpo) => api.post<SuscripcionPushRespuesta>(`${BASE}/push/suscripciones`, cuerpo),
  /** `cabeceras`: al cerrar sesión el token ya se borró del almacenamiento; se manda el que se tomó antes (F8). */
  darDeBaja: (endpoint: string, cabeceras?: Record<string, string>) =>
    api.post<BajaPushRespuesta>(`${BASE}/push/suscripciones/baja`, { endpoint }, cabeceras),
};
