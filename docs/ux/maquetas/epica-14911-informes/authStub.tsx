// Stub de `apps/web/src/lib/auth.tsx` para la maqueta de Informes (Épica #14911, PR b). Lo inyecta `vite.config.mts`.
// Un administrador ficticio con todas las páginas y funciones del catálogo, salvo Dr. Flit (no se monta).
import type { ReactNode } from 'react';
import { ARBOL_PERMISOS, PAGES } from '@operaciones/shared-types';

export interface User {
  id: number; username: string; name: string; role: string; allowedPages: string[];
  funciones?: string[]; rolNombre?: string | null; transitoCodigo?: string | null;
  puedeSolicitarSoat?: boolean; tipoEnlace?: null;
}
export type PasoDesafio = 'verificar' | 'vincular' | 'vincular/confirmar' | 'correo';

const funciones = ARBOL_PERMISOS.map((n) => n.codigo);
const user: User = {
  id: 1,
  username: 'operador.demo',
  name: 'Operador Demo',
  role: 'admin',
  rolNombre: 'Administrador',
  allowedPages: Object.keys(PAGES).filter((p) => !p.includes('dr_flit')),
  funciones,
  tipoEnlace: null,
};

const valor = {
  user,
  loading: false,
  funciones,
  hasFuncion: (c: string) => funciones.includes(c),
  tipoEnlace: null,
  permisosError: false,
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
