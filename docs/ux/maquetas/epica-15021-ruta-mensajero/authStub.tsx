// Stub de `apps/web/src/lib/auth.tsx` para la maqueta de la ruta del mensajero (Épica #15021, bloque 2). Lo inyecta
// `vite.config.mts`. Las vistas del mensajero (por defecto) usan un mensajero ficticio de un proveedor de logística
// (enlace proveedor, solo «Mi ruta»). Las vistas `ops-*` usan un administrador ficticio de Operaciones.
import type { ReactNode } from 'react';
import { ARBOL_PERMISOS, PAGES } from '@operaciones/shared-types';

export interface User {
  id: number; username: string; name: string; role: string; allowedPages: string[];
  funciones?: string[]; rolNombre?: string | null; transitoCodigo?: string | null;
  puedeSolicitarSoat?: boolean; tipoEnlace?: string | null;
}
export type PasoDesafio = 'verificar' | 'vincular' | 'vincular/confirmar' | 'correo';

const vista = new URLSearchParams(location.search).get('vista') ?? 'ruta';
const deOperaciones = vista.startsWith('ops-');
const funciones = ARBOL_PERMISOS.map((n) => n.codigo);

const user: User = deOperaciones
  ? {
    id: 1,
    username: 'operador.demo',
    name: 'Operador Demo',
    role: 'admin',
    rolNombre: 'Administrador',
    allowedPages: Object.keys(PAGES).filter((p) => !p.includes('dr_flit')),
    funciones,
    tipoEnlace: null,
  }
  : {
    id: 7,
    username: 'mensajero.demo',
    name: 'Ana Prueba',
    role: 'mensajero',
    rolNombre: 'Mensajero · Logística Andina',
    allowedPages: Object.keys(PAGES).filter((p) => ['dashboard', 'flito_logistica_ruta'].includes(p)),
    funciones,
    tipoEnlace: 'proveedor',
  };

const valor = {
  user,
  loading: false,
  funciones,
  hasFuncion: (c: string) => funciones.includes(c),
  tipoEnlace: user.tipoEnlace ?? null,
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
