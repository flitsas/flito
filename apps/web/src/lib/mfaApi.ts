// Épica #14706 (ADR-0059) — cliente de la verificación en dos pasos (autogestión y administración).
// Vive aparte de `api.ts` por tamaño (regla 19), pero todo pasa por su `api` (regla 8): sin `fetch`.
// Los pasos del desafío del login van por `useAuth().completarDesafio` (`lib/auth.tsx`).
//
// Nada de lo que devuelven estas llamadas (clave, QR, códigos de respaldo) se guarda en
// almacenamiento, URL ni consola: vive en el estado del componente que lo pinta y se descarta al
// cerrar el paso.

import type {
  CodigosRespaldoMfa, EstadoMfa, EstadoMfaPropio, ExigenciaMfaRespuesta, VinculacionMfa,
} from '@operaciones/shared-types';
import type { ChipTone } from '../components/flit/StatusChip';
import { api } from './api';

export const mfaApi = {
  estado: () => api.get<EstadoMfaPropio>('/auth/mfa'),
  vincular: (password: string) => api.post<VinculacionMfa>('/auth/mfa/vincular', { password }),
  confirmar: (codigo: string) => api.post<CodigosRespaldoMfa>('/auth/mfa/vincular/confirmar', { codigo }),
  rotar: (password: string, codigo: string) => api.post<VinculacionMfa>('/auth/mfa/rotar', { password, codigo }),
  desactivar: (password: string, codigo: string) => api.post<void>('/auth/mfa/desactivar', { password, codigo }),
  restablecer: (userId: number) => api.post<{ ok: true }>(`/users/${userId}/mfa/restablecer`),
  /** Admin: borra el factor y la exigencia; NO cierra sesiones (decisión de David). */
  desactivarDe: (userId: number) => api.post<unknown>(`/users/${userId}/mfa/desactivar`),
  exigencia: (userId: number, exigido: boolean) =>
    api.put<ExigenciaMfaRespuesta>(`/users/${userId}/mfa/exigencia`, { exigido }),
};

/**
 * Estado que ve la persona (spec UX §1). El servidor deriva `activo` / `pendiente` / `inactivo` del
 * secreto; «Por vincular» es la exigencia del administrador sin vinculación confirmada. Una
 * vinculación propia a medio hacer (`pendiente` sin exigencia) no protege nada: se ve «Inactiva».
 */
export type VistaMfa = 'activa' | 'por_vincular' | 'inactiva';

export function vistaMfa(m: { estado: EstadoMfa; exigido: boolean } | null | undefined): VistaMfa {
  if (!m) return 'inactiva';
  if (m.estado === 'activo') return 'activa';
  return m.exigido ? 'por_vincular' : 'inactiva';
}

export const CHIP_MFA: Record<VistaMfa, { tone: ChipTone; texto: string }> = {
  activa: { tone: 'success', texto: 'Activa' },
  por_vincular: { tone: 'warning', texto: 'Por vincular' },
  inactiva: { tone: 'neutral', texto: 'Inactiva' },
};

/** «3 dic 2026», la fecha corta del kit. `null` si no hay fecha o no se puede leer. */
export function fechaCortaMfa(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // `toLocaleDateString` da «3 de dic de 2026»: se arma con las partes para quedar en «3 dic 2026».
  const partes = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }).formatToParts(d);
  const de = (t: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === t)?.value ?? '';
  return `${de('day')} ${de('month').replace(/\./g, '')} ${de('year')}`;
}
