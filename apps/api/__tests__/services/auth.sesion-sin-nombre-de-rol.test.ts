// HU #13425 (Feature #13414, Épica #13411) — AC1 / AC7: la sesión (`GET /api/auth/me` y el sobre de
// `POST /api/auth/login`) lleva los permisos EFECTIVOS (`funciones`, `allowedPages`) y los indicadores
// calculados desde esos permisos (`puedeSolicitarSoat`), y sale IDÉNTICA si el rol se renombra o es
// otro código con las mismas funciones — salvo `role` / `rolNombre`, que son descripción.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken, registrarUsuarioDePrueba, conCadena } from '../helpers/auth.js';
import { expandir } from '../../src/modules/permisos/arbol/expansion.js';

const selectMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: vi.fn(), update: vi.fn(), execute: vi.fn().mockResolvedValue([]) },
  getPoolStats: vi.fn(),
}));
const argonVerifyMock = vi.fn();
vi.mock('argon2', () => ({ default: { verify: argonVerifyMock }, verify: argonVerifyMock }));
vi.mock('../../src/modules/auth/loginLockout.js', () => ({
  checkLockout: vi.fn().mockResolvedValue({ locked: false }),
  registerFailed: vi.fn().mockResolvedValue(undefined),
  clearLockout: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
// Épica #14706 (ADR-0059): el login lee el resumen MFA por una consulta propia; aquí sin MFA (no altera el orden de
// las consultas que este archivo cuenta). Los caminos con MFA/correo pendiente: `auth-mfa-login`, `auth-correo-pendiente`.
vi.mock('../../src/modules/auth/mfa/mfa.service.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/auth/mfa/mfa.service.js')>()),
  resumenMfa: async () => ({ estado: 'inactivo', exigido: false }),
}));

beforeEach(() => { selectMock.mockReset(); argonVerifyMock.mockReset(); });

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/auth/auth.routes.js');
  app.use('/api/auth', router);
  return app;
}

const FUNCIONES_CANAL = ['pagina.flito_soat', 'soat.solicitud.crear', 'soat.runt.preconsultar'];
const fila = (role: string, rolNombre: string) => ({
  id: 5, username: 'u@empresa.co', name: 'Cliente', email: null, role, rolNombre, allowedPages: null, companiaId: 7,
});

/** `/me` de un usuario con ese código de rol y esas funciones. Consultas: usuario → puente → clients. */
async function me(
  rol: string, rolNombre: string, funciones: string[], tipoEnlace = 'compania', sinTramite = true,
  filasClients: unknown[] = sinTramite ? [{ id: 7 }] : [],
) {
  const token = await testToken({ sub: 5, role: 'cliente' });
  await registrarUsuarioDePrueba(5, { rol, tipoEnlace, funcionesDelRol: funciones, excepciones: [] });
  selectMock
    .mockReturnValueOnce(chain([fila(rol, rolNombre)]))
    .mockReturnValueOnce(chain([]))
    .mockReturnValueOnce(chain(filasClients));
  return request(await buildApp()).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
}

const sinNombre = (b: Record<string, unknown>) => { const { role: _r, rolNombre: _n, ...resto } = b; return resto; };

describe('HU #13425 AC1 — /me con permisos efectivos e indicadores desde permisos', () => {
  it('lleva `funciones` (códigos efectivos, ordenados) y `puedeSolicitarSoat` calculado de ellas', async () => {
    const r = await me('cliente', 'Cliente', FUNCIONES_CANAL);
    expect(r.status).toBe(200);
    // HU #13429: registradas con su cadena (elemento, ítem y la acción que da cada operación): viaja su expansión.
    expect(r.body.funciones).toEqual([...expandir(conCadena(FUNCIONES_CANAL))].sort());
    for (const c of FUNCIONES_CANAL) expect(r.body.funciones).toContain(c);
    expect(r.body.allowedPages).toEqual(['flito_soat']);
    expect(r.body.puedeSolicitarSoat).toBe(true);
    expect(r.body.companiaId).toBeUndefined();
  });

  it('rol llamado `cliente` SIN `soat.solicitud.crear` → false, sin consultar la compañía', async () => {
    const r = await me('cliente', 'Cliente', ['pagina.flito_soat']);
    expect(r.body.puedeSolicitarSoat).toBe(false);
    expect(selectMock).toHaveBeenCalledTimes(2); // usuario + puente; `clients` no
  });

  // HU #12875 (decisión (c) del PO): una regla por ENLACE. Un rol de la operación con enlace compañía
  // recibe el canal Cliente; el mismo conjunto SIN enlace no radica por el canal (el control negativo).
  it('HU #12875: rol de cola SOAT con enlace compañía y `soat.solicitud.crear` → true (decide el enlace, no el tipo)', async () => {
    const r = await me('cola_soat', 'Cola SOAT', FUNCIONES_CANAL, 'compania');
    expect(r.body.puedeSolicitarSoat).toBe(true);
  });

  // INVERTIDO por la HU #12874: decía «enlace `ninguno` → false, y sin consultar la compañía». Sin
  // enlace ahora se radica a nombre de una compañía escogida, así que la capacidad depende de que
  // exista AL MENOS UNA con el canal (y sin ninguna se oculta, decisión del PO).
  it('HU #12874: las mismas funciones con enlace `ninguno` y ≥1 compañía con el canal → true', async () => {
    const r = await me('cola_soat', 'Cola SOAT', FUNCIONES_CANAL, 'ninguno', true, [{ id: 3 }]);
    expect(r.body.puedeSolicitarSoat).toBe(true);
    expect(selectMock).toHaveBeenCalledTimes(3); // usuario + puente + ∃ compañía con el canal
  });

  it('HU #12874: enlace `ninguno` y NINGUNA compañía con el canal → false', async () => {
    const r = await me('cola_soat', 'Cola SOAT', FUNCIONES_CANAL, 'ninguno', true, []);
    expect(r.body.puedeSolicitarSoat).toBe(false);
  });

  it('HU #12875: enlace `proveedor` con la función → false (el canal Cliente es del enlace compañía)', async () => {
    const r = await me('gestor_x', 'Gestor X', FUNCIONES_CANAL, 'proveedor');
    expect(r.body.puedeSolicitarSoat).toBe(false);
  });
});

describe('HU #13425 AC7 — rol renombrado u otro código con las mismas funciones → misma sesión', () => {
  it('`cliente` vs `cliente_corporativo` (mismas funciones): el sobre coincide campo a campo salvo role/rolNombre', async () => {
    const a = await me('cliente', 'Cliente', FUNCIONES_CANAL);
    const b = await me('cliente_corporativo', 'Cliente corporativo', FUNCIONES_CANAL);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(sinNombre(b.body)).toEqual(sinNombre(a.body));
    expect(b.body.puedeSolicitarSoat).toBe(true);
  });

  it('el mismo código de rol con otro `nombre` en el catálogo → idéntico salvo rolNombre', async () => {
    const a = await me('cliente', 'Cliente', FUNCIONES_CANAL);
    const b = await me('cliente', 'Empresas aliadas', FUNCIONES_CANAL);
    expect({ ...b.body, rolNombre: null }).toEqual({ ...a.body, rolNombre: null });
  });

  it('login y /me llevan las MISMAS `funciones` y el mismo indicador (Bug #11937: un sobre no diverge del otro)', async () => {
    await registrarUsuarioDePrueba(5, { rol: 'cliente_corporativo', tipoEnlace: 'compania', funcionesDelRol: FUNCIONES_CANAL, excepciones: [] });
    argonVerifyMock.mockResolvedValueOnce(true);
    selectMock
      // Épica #14706 (D8): con correo; sin él el login respondería el desafío de correo en vez de la sesión.
      .mockReturnValueOnce(chain([{ ...fila('cliente_corporativo', 'Cliente corporativo'), email: 'u@empresa.co', passwordHash: 'h', active: true, deletedAt: null }]))
      // HU #13945 (AC3): el login lee si la compañía del usuario (`companiaId: 7`) está activa.
      .mockReturnValueOnce(chain([{ active: true }]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ id: 7 }]));
    const login = await request(await buildApp()).post('/api/auth/login').send({ username: 'u@empresa.co', password: 'OK' });
    expect(login.status).toBe(200);
    const m = await me('cliente_corporativo', 'Cliente corporativo', FUNCIONES_CANAL);
    expect(login.body.user.funciones).toEqual(m.body.funciones);
    expect(login.body.user.allowedPages).toEqual(m.body.allowedPages);
    expect(login.body.user.puedeSolicitarSoat).toBe(true);
    expect(m.body.puedeSolicitarSoat).toBe(true);
  });
});
