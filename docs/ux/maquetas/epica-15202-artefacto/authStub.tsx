// Stub de `apps/web/src/lib/auth.tsx` para la maqueta (Épica #15202). Lo inyecta `vite.config.mts`. Usuaria ficticia.
import type { ReactNode } from 'react';
import { PAGES } from '@operaciones/shared-types';

export type PasoDesafio = 'verificar' | 'vincular' | 'vincular/confirmar' | 'correo';
export interface User {
  id: number; username: string; name: string; role: string; allowedPages: string[];
  funciones?: string[]; rolNombre?: string | null; transitoCodigo?: string | null;
  puedeSolicitarSoat?: boolean; tipoEnlace?: string | null;
}
const funciones = ['menu.operaciones', 'menu.financiera'];
const user: User = {
  id: 1, username: 'marta.demo', name: 'Marta Demo', role: 'admin', rolNombre: 'Soporte', tipoEnlace: null, funciones,
  allowedPages: Object.keys(PAGES).filter((p) => !p.includes('dr_flit')),
};
const no = async () => { throw new Error('maqueta'); };
const valor = {
  user, loading: false, funciones, tipoEnlace: null, permisosError: false,
  hasFuncion: (c: string) => funciones.includes(c),
  refrescarSesion: async () => undefined, refrescarFunciones: async () => undefined,
  login: no, completarDesafio: no, aplicarSesion: async () => undefined, logout: () => undefined,
};
export function useAuth() { return valor; }
export function AuthProvider({ children }: { children: ReactNode }) { return <>{children}</>; }
export function puedeSolicitarSoat() { return false; }
