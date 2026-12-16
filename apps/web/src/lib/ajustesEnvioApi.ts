// Épica #14712 — ajustes globales del motor de envío de soportes (`/api/flito/envio-soportes/ajustes`). Contrato en
// `packages/shared-types/src/flito-envio-soportes.ts`.
//
// Vive fuera de `api.ts` (como `recogidaApi.ts`) para viajar en el chunk lazy de la pantalla y no en el de entrada
// (`/login`), que está en el límite de `check:bundle`. Todo pasa por `api.ts` (Bearer, timeout, cierre de sesión).
import type { AjustesMotorEnvioSoportes, GuardarAjustesMotorEnvioSoportesBody } from '@operaciones/shared-types';
import { api } from './api';

const AJUSTES = '/flito/envio-soportes/ajustes';

export const ajustesEnvioApi = {
  obtener: () => api.get<AjustesMotorEnvioSoportes>(AJUSTES),
  guardar: (body: GuardarAjustesMotorEnvioSoportesBody) => api.put<AjustesMotorEnvioSoportes>(AJUSTES, body),
};
