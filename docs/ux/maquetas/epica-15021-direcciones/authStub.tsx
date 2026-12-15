// Stub de `apps/web/src/lib/auth.tsx` para la maqueta «Direcciones de entrega» (Épica #15021, B4). Lo inyecta
// `vite.config.mts`. Calco del de B3U con personas de `NOMBRES_DEMO` (apps/web/e2e/helpers/datos-demo.ts):
//   · por defecto, un administrador de Operaciones (todas las funciones, sin enlace): Andrés Demo;
//   · `&rol=proveedor`, la coordinadora de un proveedor de logística (enlace proveedor): Ana Demo Prueba;
//   · vistas `ruta-*`, el mensajero de ese proveedor (solo «Mi ruta»): Mensajero Demo.
import type { ReactNode } from 'react';
import { ARBOL_PERMISOS, PAGES } from '@operaciones/shared-types';

export interface User {
  id: number; username: string; name: string; role: string; allowedPages: string[];
  funciones?: string[]; rolNombre?: string | null; transitoCodigo?: string | null;
  puedeSolicitarSoat?: boolean; tipoEnlace?: string | null;
}
export type PasoDesafio = 'verificar' | 'vincular' | 'vincular/confirmar' | 'correo';

const q = new URLSearchParams(location.search);
const vista = q.get('vista') ?? 'direcciones';
const deMensajero = vista.startsWith('ruta');
const deProveedor = !deMensajero && q.get('rol') === 'proveedor';
const funciones = ARBOL_PERMISOS.map((n) => n.codigo);

const user: User = deMensajero
  ? {
    id: 7, username: 'mensajero.demo', name: 'Mensajero Demo', role: 'mensajero', rolNombre: 'Mensajero · Logística Andina',
    allowedPages: Object.keys(PAGES).filter((p) => ['dashboard', 'flito_logistica_ruta'].includes(p)),
    funciones, tipoEnlace: 'proveedor',
  }
  : deProveedor
    ? {
      id: 9, username: 'ana.demo', name: 'Ana Demo Prueba', role: 'proveedor', rolNombre: 'Coordinadora · Logística Andina',
      allowedPages: Object.keys(PAGES).filter((p) => ['dashboard', 'flito_logistica', 'flito_logistica_ruta'].includes(p)),
      funciones, tipoEnlace: 'proveedor',
    }
    : {
      id: 1, username: 'andres.demo', name: 'Andrés Demo', role: 'admin', rolNombre: 'Administrador',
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
