// Stub de `apps/web/src/lib/auth.tsx` para la maqueta de la consola por etapas y avisos (Épica #15021, pieza B5U).
// Lo inyecta `vite.config.mts`. Cuatro usuarios ficticios (nombres de NOMBRES_DEMO), según `&rol=`:
//   · operaciones (por defecto): administrador sin enlace, con todas las funciones;
//   · coordinador: usuario del proveedor «Transportes Demo Norte» con `logistica.recogida.asignar` (el «líder»);
//   · mensajero (vistas `ruta-*`): mensajero de ese proveedor, solo «Mi ruta»;
//   · compania: usuario con enlace a «Concesionario Demo Norte» (sin «Hoy», «En camino» ni «En FLIT»).
import type { ReactNode } from 'react';
import { ARBOL_PERMISOS, PAGES } from '@operaciones/shared-types';
import { ROL } from './mocks';

export interface User {
  id: number; username: string; name: string; role: string; allowedPages: string[];
  funciones?: string[]; rolNombre?: string | null; transitoCodigo?: string | null;
  puedeSolicitarSoat?: boolean; tipoEnlace?: string | null;
}
export type PasoDesafio = 'verificar' | 'vincular' | 'vincular/confirmar' | 'correo';

const todas = ARBOL_PERMISOS.map((n) => n.codigo);
const paginas = (filtro: (p: string) => boolean) => Object.keys(PAGES).filter(filtro);

const USUARIOS: Record<typeof ROL, { user: User; funciones: string[] }> = {
  operaciones: {
    funciones: todas,
    user: {
      id: 1, username: 'laura.demo', name: 'Laura Demo', role: 'admin', rolNombre: 'Administrador',
      allowedPages: paginas((p) => !p.includes('dr_flit')), funciones: todas, tipoEnlace: null,
    },
  },
  coordinador: {
    funciones: todas.filter((c) => !c.startsWith('logistica.recogida.operar') && !c.startsWith('logistica.motivos')
      && !c.startsWith('logistica.viajes')),
    user: {
      id: 5, username: 'carlos.demo', name: 'CARLOS DEMO EJEMPLO', role: 'proveedor', rolNombre: 'Coordinador · Transportes Demo Norte',
      allowedPages: paginas((p) => ['dashboard', 'flito_logistica', 'flito_logistica_ruta'].includes(p)), tipoEnlace: 'proveedor',
    },
  },
  mensajero: {
    funciones: ['logistica.ruta.ver', 'logistica.recogida.confirmar', 'logistica.documento.escanear'],
    user: {
      id: 7, username: 'andres.demo', name: 'Andrés Demo', role: 'mensajero', rolNombre: 'Mensajero · Transportes Demo Norte',
      allowedPages: paginas((p) => ['dashboard', 'flito_logistica_ruta'].includes(p)), tipoEnlace: 'proveedor',
    },
  },
  compania: {
    funciones: ['logistica.consola.ver', 'logistica.actas.listar', 'logistica.actas.ver', 'logistica.actas.descargar'],
    user: {
      id: 9, username: 'ana.demo', name: 'ANA DEMO PRUEBA', role: 'cliente', rolNombre: 'Cliente · Concesionario Demo Norte',
      allowedPages: paginas((p) => ['dashboard', 'flito_logistica'].includes(p)), tipoEnlace: 'compania',
    },
  },
};

const { user, funciones } = USUARIOS[ROL];
user.funciones = funciones;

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
