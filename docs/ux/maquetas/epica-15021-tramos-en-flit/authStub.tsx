// Stub de `apps/web/src/lib/auth.tsx` para la maqueta «En camino y En FLIT» (Épica #15021, B3U). Lo inyecta
// `vite.config.mts`. Tres usuarios ficticios, según la vista:
//   · por defecto, un administrador de Operaciones (todas las funciones, sin enlace);
//   · `&rol=proveedor`, el coordinador de un proveedor de logística (enlace proveedor: ve sin precios);
//   · vistas `ruta-*`, una mensajera de ese proveedor (solo «Mi ruta»).
import type { ReactNode } from 'react';
import { ARBOL_PERMISOS, PAGES } from '@operaciones/shared-types';

export interface User {
  id: number; username: string; name: string; role: string; allowedPages: string[];
  funciones?: string[]; rolNombre?: string | null; transitoCodigo?: string | null;
  puedeSolicitarSoat?: boolean; tipoEnlace?: string | null;
}
export type PasoDesafio = 'verificar' | 'vincular' | 'vincular/confirmar' | 'correo';

const q = new URLSearchParams(location.search);
const vista = q.get('vista') ?? 'en-camino';
const deMensajero = vista.startsWith('ruta');
const deProveedor = !deMensajero && q.get('rol') === 'proveedor';
const funciones = ARBOL_PERMISOS.map((n) => n.codigo);

const user: User = deMensajero
  ? {
    id: 7, username: 'mensajero.demo', name: 'Ana Prueba', role: 'mensajero', rolNombre: 'Mensajero · Logística Andina',
    allowedPages: Object.keys(PAGES).filter((p) => ['dashboard', 'flito_logistica_ruta'].includes(p)),
    funciones, tipoEnlace: 'proveedor',
  }
  : deProveedor
    ? {
      id: 9, username: 'coordinador.demo', name: 'Coordinador Demo', role: 'proveedor', rolNombre: 'Coordinador · Logística Andina',
      allowedPages: Object.keys(PAGES).filter((p) => ['dashboard', 'flito_logistica', 'flito_logistica_ruta'].includes(p)),
      funciones, tipoEnlace: 'proveedor',
    }
    : {
      id: 1, username: 'operador.demo', name: 'Operador Demo', role: 'admin', rolNombre: 'Administrador',
      allowedPages: Object.keys(PAGES).filter((p) => !p.includes('dr_flit')),
      funciones, tipoEnlace: null,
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
