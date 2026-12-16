// Stub de `apps/web/src/lib/auth.tsx` para la maqueta (Épica #15055, B3). Lo inyecta `vite.config.mts`. Dos usuarios
// ficticios, según `&rol=`: Operaciones (por defecto) y `financiera` (solo ve el mes dentro de «Cuenta», P11).
// Sin funciones de la campana de avisos: esa pieza pide datos al API y aquí no hay.
import type { ReactNode } from 'react';
import { PAGES } from '@operaciones/shared-types';
import { FINANCIERA } from './mocks';

export type PasoDesafio = 'verificar' | 'vincular' | 'vincular/confirmar' | 'correo';
export interface User {
  id: number; username: string; name: string; role: string; allowedPages: string[];
  funciones?: string[]; rolNombre?: string | null; transitoCodigo?: string | null;
  puedeSolicitarSoat?: boolean; tipoEnlace?: string | null;
}

const paginas = Object.keys(PAGES);
const user: User = FINANCIERA
  ? {
    id: 2, username: 'ana.demo', name: 'ANA DEMO PRUEBA', role: 'financiera', rolNombre: 'Financiera', tipoEnlace: null,
    allowedPages: paginas.filter((p) => ['dashboard', 'flito_logistica', 'finanzas_reporte_costos'].includes(p)),
  }
  : {
    id: 1, username: 'laura.demo', name: 'Laura Demo', role: 'admin', rolNombre: 'Administrador', tipoEnlace: null,
    allowedPages: paginas.filter((p) => !p.includes('dr_flit')),
  };
const funciones = ['menu.operaciones', 'menu.financiera', 'finanzas.reporte_costos.ver'];
user.funciones = funciones;

const valor = {
  user, loading: false, funciones, tipoEnlace: null, permisosError: false,
  hasFuncion: (c: string) => funciones.includes(c),
  refrescarSesion: async () => undefined,
  refrescarFunciones: async () => undefined,
  login: async () => { throw new Error('maqueta'); },
  completarDesafio: async () => { throw new Error('maqueta'); },
  aplicarSesion: async () => undefined,
  logout: () => undefined,
};
export function useAuth() { return valor; }
export function AuthProvider({ children }: { children: ReactNode }) { return <>{children}</>; }
export function puedeSolicitarSoat(u: { puedeSolicitarSoat?: boolean } | null | undefined): boolean {
  return u?.puedeSolicitarSoat === true;
}
