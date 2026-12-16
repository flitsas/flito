// Stub de `apps/web/src/lib/auth.tsx` para la maqueta de «Recogida del día» (Épica #15021, bloque 1). Lo inyecta
// `vite.config.mts`. `?rol=operaciones` (por defecto): un administrador ficticio con todo el catálogo salvo Dr. Flit.
// `?rol=lider`: el líder de logística de FLIT (solo Logística y Mi ruta). Por decisión de David del 2026-12-12
// (Operaciones elige el mensajero al mandar cada recogida) no tiene vista propia en «Hoy»: la maqueta le muestra un aviso.
// `?rol=lider&enlace=proveedor`: un usuario ficticio de un proveedor de logística (enlace proveedor).
import type { ReactNode } from 'react';
import { ARBOL_PERMISOS, PAGES } from '@operaciones/shared-types';

export interface User {
  id: number; username: string; name: string; role: string; allowedPages: string[];
  funciones?: string[]; rolNombre?: string | null; transitoCodigo?: string | null;
  puedeSolicitarSoat?: boolean; tipoEnlace?: string | null;
}
export type PasoDesafio = 'verificar' | 'vincular' | 'vincular/confirmar' | 'correo';

const q = new URLSearchParams(location.search);
const esLider = q.get('rol') === 'lider';
const deProveedor = esLider && q.get('enlace') === 'proveedor';
const funciones = ARBOL_PERMISOS.map((n) => n.codigo);
const PAGINAS_LIDER = ['flito_logistica', 'flito_logistica_ruta'];

const user: User = deProveedor
  ? {
    id: 3,
    username: 'lider.proveedor.demo',
    name: 'Líder Demo',
    role: 'proveedor',
    rolNombre: 'Proveedor de logística',
    allowedPages: Object.keys(PAGES).filter((p) => PAGINAS_LIDER.includes(p)),
    funciones,
    tipoEnlace: 'proveedor',
  }
  : esLider ? {
    id: 2,
    username: 'lider.demo',
    name: 'Líder Demo',
    role: 'admin',
    rolNombre: 'Líder de logística',
    allowedPages: Object.keys(PAGES).filter((p) => PAGINAS_LIDER.includes(p)),
    funciones,
    tipoEnlace: null,
  }
  : {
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
