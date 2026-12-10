// Épica #14682 — enlace de la torre de control por cliente (lado admin). Diseño técnico §5.1 y §8.
//
// Solo `api.ts`: el token de sesión, el timeout y el manejo de 401 son los de siempre. La URL que
// devuelve el API contiene el token secreto del enlace: nunca se imprime en consola ni va a una URL
// del SPA.

import type { EnlaceTorreClienteDto } from '@operaciones/shared-types';
import { api } from './api';

const ruta = (clienteId: number) => `/flito/torre-cliente/companias/${clienteId}/enlace`;

/** Estado del enlace del cliente. `existe=false` = la torre nunca se activó. */
export function obtenerEnlaceTorre(clienteId: number): Promise<EnlaceTorreClienteDto> {
  return api.get<EnlaceTorreClienteDto>(ruta(clienteId));
}

/** Activa o inactiva la torre. El primer `activa: true` crea el enlace. */
export function cambiarEstadoTorre(clienteId: number, activa: boolean): Promise<EnlaceTorreClienteDto> {
  return api.put<EnlaceTorreClienteDto>(ruta(clienteId), { activa });
}

/** Emite un token nuevo: el enlace anterior deja de funcionar. 409 `ENLACE_INEXISTENTE` sin enlace. */
export function regenerarEnlaceTorre(clienteId: number): Promise<EnlaceTorreClienteDto> {
  return api.post<EnlaceTorreClienteDto>(`${ruta(clienteId)}/regenerar`, {});
}
