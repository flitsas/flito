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

/**
 * Excel de la torre del cliente desde el admin (B3, UX §7.7.6): el mismo libro que el del cliente, con el periodo
 * en el BODY (nunca en la URL). Funciona con la torre activa, inactiva o nunca activada. El nombre del archivo lo
 * pone el servidor (`Content-Disposition`, con la razón social): aquí no se fabrica. Devuelve ese nombre.
 */
export function exportarExcelTorre(clienteId: number, rango: { desde: string; hasta: string }): Promise<string> {
  return api.downloadPostNamed(`/flito/torre-cliente/companias/${clienteId}/exportar`, 'torre-cliente.xlsx', rango,
    (nombre) => /\.xlsx$/i.test(nombre), undefined, TOPE_EXCEL_MS);
}

/**
 * Tope explícito de la descarga. `api.ts` da el mismo `ApiError(0)` al cortar por tiempo y al quedarse sin red; con
 * el tope conocido, la pantalla distingue los dos casos por el tiempo transcurrido (§7.7.4: copy distinto y sin
 * «Reintentar» en el tiempo agotado), sin añadir exportaciones al chunk de entrada.
 */
export const TOPE_EXCEL_MS = 90_000;
