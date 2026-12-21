import type {
  ConexionOutlookDto, ConfigGlobalOutlookDto, GuardarConfigOutlookBody, EditarConexionOutlookBody, GuardarRemitentesOutlookBody,
  RespuestaAdminConexionesOutlook, RespuestaConexionOutlook, RespuestaHistorialOutlook, RespuestaIniciarOauthOutlook,
  RespuestaRemitentesOutlook,
} from '@operaciones/shared-types';
import { api } from './api';

// Épica #15147 (ADR-0066) — Comprobantes desde Outlook. Módulo aparte (no en `api.ts`): solo lo carga la página lazy
// de Outlook y la cola de Comprobantes, así no engorda el chunk de entrada. Ningún token viaja a la SPA; el buzón y
// los remitentes son cuasi-PII y solo se pintan en pantalla (nunca en la URL ni en consola).
const BASE = '/flito/outlook';

export const outlookApi = {
  conexion: () => api.get<RespuestaConexionOutlook>(`${BASE}/conexion`),
  /** Devuelve la URL de Entra: la página navega a ella con una redirección completa (no popup). */
  iniciarOauth: () => api.post<RespuestaIniciarOauthOutlook>(`${BASE}/oauth/iniciar`, {}),
  desconectar: () => api.post<void>(`${BASE}/desconectar`, {}),
  editarConexion: (body: EditarConexionOutlookBody) => api.patch<ConexionOutlookDto>(`${BASE}/conexion`, body),
  remitentes: () => api.get<RespuestaRemitentesOutlook>(`${BASE}/remitentes`),
  guardarRemitentes: (patrones: string[]) =>
    api.put<RespuestaRemitentesOutlook>(`${BASE}/remitentes`, { patrones } satisfies GuardarRemitentesOutlookBody),
  /** Historial propio de correos procesados (paginado; PII solo en pantalla). */
  historial: (limite: number, desde: number) =>
    api.get<RespuestaHistorialOutlook>(`${BASE}/historial?limite=${limite}&desde=${desde}`),
  // Solo con `configurar`: configuración global de la ingesta (nunca lleva secreto, llave ni redirect).
  config: () => api.get<ConfigGlobalOutlookDto>(`${BASE}/config`),
  guardarConfig: (body: GuardarConfigOutlookBody) => api.put<ConfigGlobalOutlookDto>(`${BASE}/config`, body),
  // Solo con `editar_ajena`.
  conexionesAdmin: (limite: number, desde: number) =>
    api.get<RespuestaAdminConexionesOutlook>(`${BASE}/admin/conexiones?limite=${limite}&desde=${desde}`),
  guardarRemitentesAjenos: (conexionId: string, patrones: string[]) =>
    api.put<RespuestaRemitentesOutlook>(`${BASE}/admin/conexiones/${encodeURIComponent(conexionId)}/remitentes`,
      { patrones } satisfies GuardarRemitentesOutlookBody),
};
