/**
 * Épica #14706 — arnés de las pruebas de RUTAS del doble factor y del correo pendiente: usuarios en memoria (lo que
 * leen `usuarioPorUsername`/`usuarioPorId`), un `db` simulado que aplica los `UPDATE … SET` al último usuario cargado
 * (el correo completado en el desafío) y la app con `/api/auth` montado. Registra cada escritura (`escrituras`: tabla +
 * valores) y entrega lo que devuelva un `UPDATE … RETURNING` desde `retornos`.
 *
 * Los `vi.mock` viven en cada archivo (se izan); sus fábricas importan este módulo con `await import(...)`. Este módulo
 * no importa nada que cargue `db/client.js` de forma estática (por eso `helpers/auth.js` va dinámico).
 */
import { vi } from 'vitest';
import express from 'express';
import { getTableName, type Table } from 'drizzle-orm';
import { chain } from './db.js';
import { env } from '../../src/config/env.js';
import type * as Sesion from '../../src/modules/auth/auth-sesion.service.js';

export const LLAVE_MFA_PRUEBA = '7d1f3a9c0b2e4f6a8c1d3e5f7a9b0c2d4e6f8a1b3c5d7e9f0a2b4c6d8e0f1a3b';

export interface UsuarioFake {
  id: number; username: string; passwordHash: string; active: boolean; deletedAt: Date | null; role: string;
  name: string; email: string | null; companiaId: number | null; flitoProveedorId: string | null; rolNombre: string | null;
  [k: string]: unknown;
}

export const rutas = {
  usuarios: new Map<number, UsuarioFake>(),
  ultimoId: 0,
  sets: [] as Record<string, unknown>[],
  selects: [] as unknown[][],
  retornos: [] as unknown[][],
  escrituras: [] as { op: 'update' | 'insert' | 'delete'; tabla: string; valores?: Record<string, unknown> }[],
  /** `INSERT … ON CONFLICT DO UPDATE SET`: el SET que aplica cuando la fila ya existe (tabla + valores). */
  conflictos: [] as { tabla: string; set: Record<string, unknown> }[],
  reset(): void {
    this.usuarios.clear();
    this.ultimoId = 0;
    this.sets.length = 0;
    this.selects.length = 0;
    this.retornos.length = 0;
    this.escrituras.length = 0;
    this.conflictos.length = 0;
    env.MFA_ENC_KEY = LLAVE_MFA_PRUEBA;
  },
};

/**
 * Funciones de partida del usuario sembrado: ver Perfil y gestionar su MFA (addendum 2026-12-11 de ADR-0059: la
 * autogestión pide `perfil.mfa.gestionar`, ya no `perfil.contrasena.cambiar`).
 */
export const FUNCIONES_MFA_DE_PARTIDA: readonly string[] = ['perfil.datos.ver', 'perfil.contrasena.cambiar', 'perfil.mfa.gestionar'];

/** Siembra un usuario habilitado (con correo, sin compañía ni proveedor) y su conjunto de permisos. */
export async function sembrarUsuario(
  id: number, extra: Partial<UsuarioFake> = {}, funcionesDelRol: readonly string[] = FUNCIONES_MFA_DE_PARTIDA,
): Promise<UsuarioFake> {
  const u: UsuarioFake = {
    id, username: `mfa${id}`, passwordHash: 'h', active: true, deletedAt: null, role: 'admin', name: `Usuario ${id}`,
    email: `u${id}@flit.test`, companiaId: null, flitoProveedorId: null, rolNombre: 'Administrador', ...extra,
  };
  rutas.usuarios.set(id, u);
  // Import dinámico: `helpers/auth.js` carga el resolutor (y con él `db/client.js`, mockeado con `dbFake` de aquí).
  const { registrarUsuarioDePrueba } = await import('./auth.js');
  await registrarUsuarioDePrueba(id, {
    rol: 'admin', tipoEnlace: 'ninguno', funcionesDelRol: [...funcionesDelRol], excepciones: [],
  });
  return u;
}

function cadenaUpdate(tabla: Table) {
  const t: Record<string, unknown> = {};
  Object.assign(t, {
    set: (v: Record<string, unknown>) => {
      rutas.sets.push(v);
      rutas.escrituras.push({ op: 'update', tabla: getTableName(tabla), valores: v });
      const u = rutas.usuarios.get(rutas.ultimoId);
      if (u && 'email' in v) u.email = v.email as string;
      return t;
    },
    where: () => t,
    returning: () => t,
    then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(rutas.retornos.shift() ?? []).then(ok, ko),
  });
  return t;
}

/** `db` simulado: cada `select` toma la siguiente fila encolada en `rutas.selects` (o `[]`). */
export function dbFake() {
  const db = {
    select: vi.fn(() => chain(rutas.selects.shift() ?? [])),
    update: vi.fn((tabla: Table) => cadenaUpdate(tabla)),
    insert: vi.fn((tabla: Table) => ({
      values: (v: Record<string, unknown>) => {
        rutas.escrituras.push({ op: 'insert', tabla: getTableName(tabla), valores: v });
        const c = chain([]);
        return new Proxy(c, {
          get(t, k, r) {
            if (k !== 'onConflictDoUpdate') return Reflect.get(t, k, r);
            return (cfg: { set: Record<string, unknown> }) => {
              rutas.conflictos.push({ tabla: getTableName(tabla), set: cfg.set });
              return c;
            };
          },
        });
      },
    })),
    delete: vi.fn((tabla: Table) => {
      rutas.escrituras.push({ op: 'delete', tabla: getTableName(tabla) });
      return chain([]);
    }),
    execute: vi.fn().mockResolvedValue([]),
    transaction: vi.fn(async <T>(fn: (tx: unknown) => Promise<T>) => fn(db)),
  };
  return db;
}

/** `auth-sesion.service` real salvo la carga del usuario, que sale de `rutas.usuarios`. */
export function sesionFake(actual: typeof Sesion): typeof Sesion {
  const porUsername = (async (username: string) => {
    const u = [...rutas.usuarios.values()].find((x) => x.username.toLowerCase() === username.toLowerCase());
    if (u) rutas.ultimoId = u.id;
    return u ? { ...u } : undefined;
  }) as unknown as typeof actual.usuarioPorUsername;
  return {
    ...actual,
    usuarioPorUsername: porUsername,
    // Bug #15273: el login resuelve usuario o correo; este arnés solo entra por usuario.
    usuarioPorIdentificador: async (identificador: string) => {
      const user = await porUsername(identificador);
      return { user, claveLockout: user?.username ?? identificador };
    },
    usuarioPorId: (async (id: number) => {
      rutas.ultimoId = id;
      const u = rutas.usuarios.get(id);
      return u ? { ...u } : undefined;
    }) as unknown as typeof actual.usuarioPorId,
  };
}

export async function construirApp(): Promise<express.Express> {
  const app = express();
  app.use(express.json());
  const { default: auth } = await import('../../src/modules/auth/auth.routes.js');
  app.use('/api/auth', auth);
  return app;
}
