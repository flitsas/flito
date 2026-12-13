// Épica #15021 (B4-UI) — cliente HTTP de la libreta de direcciones de entrega por compañía, `/api/flito/logistica/direcciones`
// (rutas: `apps/api/src/modules/flito-logistica/flito-logistica-direcciones.routes.ts`; contrato:
// `packages/shared-types/src/flito-logistica-direcciones.ts`). Va sobre `api` de `lib/api.ts` (regla 8, sin `fetch`
// suelto) y en archivo propio para no tocar `lib/api.ts`.
//
// Regla 14: en el path solo viajan el `companiaId` (entero interno de `clients.id`, opaco) y el `id` de la dirección
// (uuid). La dirección, el contacto y el teléfono van SIEMPRE en el body. Errores del módulo: `{ error, codigo? }`.
import {
  CODIGO_ERROR_DIRECCIONES,
  type CompaniaDireccionesDto,
  type DireccionClienteCambios,
  type DireccionClienteCuerpo,
  type DireccionClienteDto,
  type DireccionesCompaniaDto,
} from '@operaciones/shared-types';
import { api, ApiError } from '../../../../lib/api';
import { codigoDe } from '../../../../lib/viajesCliente';

const BASE = '/flito/logistica/direcciones';

export const direccionesApi = {
  /** Compañías que el usuario alcanza (el proveedor, solo las suyas). Lo usa la consola (fase 2). */
  companias: () => api.get<CompaniaDireccionesDto[]>(`${BASE}/companias`),
  /** Las activas de la compañía (la predeterminada primero) y la dirección de su ficha. */
  deCompania: (companiaId: number) => api.get<DireccionesCompaniaDto>(`${BASE}/companias/${companiaId}`),
  crear: (companiaId: number, cuerpo: DireccionClienteCuerpo) =>
    api.post<DireccionClienteDto>(`${BASE}/companias/${companiaId}`, cuerpo),
  editar: (id: string, cambios: DireccionClienteCambios) =>
    api.patch<DireccionClienteDto>(`${BASE}/${encodeURIComponent(id)}`, cambios),
  marcarPredeterminada: (id: string) =>
    api.post<DireccionClienteDto>(`${BASE}/${encodeURIComponent(id)}/predeterminada`, {}),
  desactivar: (id: string) =>
    api.post<DireccionClienteDto>(`${BASE}/${encodeURIComponent(id)}/desactivar`, {}),
};

/** 409 `DIRECCION_ALIAS_REPETIDO`: el alias ya existe entre las activas de la compañía (sin distinguir mayúsculas). */
export const esAliasRepetido = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 409 && codigoDe(e) === CODIGO_ERROR_DIRECCIONES.ALIAS_REPETIDO;

/** 409 `DIRECCIONES_TOPE`: la compañía ya tiene el máximo de activas (carrera con otra persona). */
export const esTopeDirecciones = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 409 && codigoDe(e) === CODIGO_ERROR_DIRECCIONES.TOPE;

/** 404 al escribir sobre una dirección: ya no está activa (la desactivó otra persona). */
export const esDireccionNoEncontrada = (e: unknown): boolean => e instanceof ApiError && e.status === 404;
