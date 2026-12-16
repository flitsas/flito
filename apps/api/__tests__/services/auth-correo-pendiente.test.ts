/**
 * Épica #14706 (ADR-0059 D8; decisiones humanas 3 y 4) — correo obligatorio en el login: sin correo válido el login
 * responde un desafío con `pendiente: ['correo']` (después del MFA si aplica) y `POST /api/auth/desafio/correo` lo
 * completa (único sin distinguir mayúsculas, sin contar al propio usuario) y emite la sesión.
 *
 * Mismo arnés que `auth-mfa-login.test.ts`: rutas, desafío y sesión reales; `db`, usuarios y `mfa.service` simulados.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mfaFake } from '../helpers/mfa-fake.js';
import { construirApp, rutas, sembrarUsuario } from '../helpers/mfa-rutas.js';

vi.mock('../../src/db/client.js', async () => {
  const { dbFake } = await import('../helpers/mfa-rutas.js');
  return { db: dbFake(), getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }) };
});
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const auditMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('argon2', () => {
  const verify = async (_h: string, p: string) => p === 'buena';
  return { default: { verify }, verify };
});
const lockout = vi.hoisted(() => ({ clear: vi.fn(), failed: vi.fn() }));
vi.mock('../../src/modules/auth/loginLockout.js', async (orig) => {
  const a = await orig<typeof import('../../src/modules/auth/loginLockout.js')>();
  return {
    ...a,
    clearLockout: async (u: string) => { lockout.clear(u); return a.clearLockout(u); },
    registerFailed: async (u: string) => { lockout.failed(u); return a.registerFailed(u); },
  };
});
vi.mock('../../src/modules/auth/auth-sesion.service.js', async (orig) => {
  const { sesionFake } = await import('../helpers/mfa-rutas.js');
  return sesionFake(await orig());
});
vi.mock('../../src/modules/auth/mfa/mfa.service.js', async (orig) => {
  const { crearMfaFake } = await import('../helpers/mfa-fake.js');
  return crearMfaFake(await orig());
});

beforeEach(() => {
  rutas.reset();
  mfaFake.reset();
  auditMock.mockClear();
  lockout.clear.mockClear();
  lockout.failed.mockClear();
});

async function login(username: string, password = 'buena') {
  return request(await construirApp()).post('/api/auth/login').send({ username, password });
}
async function paso(ruta: string, cuerpo: Record<string, unknown>) {
  return request(await construirApp()).post(`/api/auth/desafio/${ruta}`).send(cuerpo);
}

describe('Login sin correo válido → desafío de correo', () => {
  it('usuario SIN correo → `estado: desafio`, pendiente [correo], sin token', async () => {
    await sembrarUsuario(201, { email: null });
    const r = await login('mfa201');
    expect(r.body).toMatchObject({ estado: 'desafio', pendiente: ['correo'] });
    expect(r.body).not.toHaveProperty('token');
  });

  it('usuario con correo de formato inválido → pendiente [correo]', async () => {
    await sembrarUsuario(202, { email: 'sin-arroba' });
    expect((await login('mfa202')).body.pendiente).toEqual(['correo']);
  });

  it('con MFA y sin correo → pendiente [mfa, correo]; tras el código, un desafío NUEVO solo de correo (sin token)', async () => {
    await sembrarUsuario(203, { email: null });
    const { secreto } = mfaFake.activar(203);
    const { body: d } = await login('mfa203');
    expect(d.pendiente).toEqual(['mfa', 'correo']);
    const r = await paso('verificar', { desafio: d.desafio, codigo: mfaFake.codigo(secreto) });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ estado: 'desafio', pendiente: ['correo'] });
    expect(r.body).not.toHaveProperty('token');
    expect(r.body.desafio).not.toBe(d.desafio);
    // El desafío anterior quedó consumido (uso único).
    expect((await paso('correo', { desafio: d.desafio, email: 'x@flit.test' })).status).toBe(401);
    const s = await paso('correo', { desafio: r.body.desafio, email: 'nuevo203@flit.test' });
    expect(s.body.estado).toBe('sesion');
    expect(s.body.token).toBeTruthy();
  });
});

describe('POST /api/auth/desafio/correo', () => {
  it('formato inválido → 400 con mensaje útil', async () => {
    await sembrarUsuario(210, { email: null });
    const { body: d } = await login('mfa210');
    const r = await paso('correo', { desafio: d.desafio, email: 'no-es-correo' });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/correo válido/i);
  });

  it('decisión humana 3: correo de OTRO usuario (sin distinguir mayúsculas, incluidas bajas) → 409 y no se guarda', async () => {
    await sembrarUsuario(211, { email: null });
    const { body: d } = await login('mfa211');
    rutas.selects.push([{ id: 999 }]); // lower(email) = lower('OTRO@FLIT.TEST') AND id <> 211
    const r = await paso('correo', { desafio: d.desafio, email: 'OTRO@FLIT.TEST' });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/ya está registrado/);
    expect(rutas.sets).toHaveLength(0);
    expect(rutas.usuarios.get(211)!.email).toBeNull();
  });

  it('correo correcto y libre → se guarda, audit `update`/`user` SIN el correo y sesión', async () => {
    await sembrarUsuario(212, { email: null });
    const { body: d } = await login('mfa212');
    const r = await paso('correo', { desafio: d.desafio, email: 'Ana.212@Flit.Test' });
    expect(r.status).toBe(200);
    expect(r.body.estado).toBe('sesion');
    expect(rutas.sets).toContainEqual({ email: 'Ana.212@Flit.Test' });
    const entrada = auditMock.mock.calls.map((c) => c[1]).find((e) => e.resource === 'user');
    expect(entrada).toMatchObject({ action: 'update', resourceId: '212', detail: 'Correo completado en el inicio de sesión' });
    expect(JSON.stringify(auditMock.mock.calls.map((c) => c[1]))).not.toMatch(/ana\.212/i);
  });

  it('el paso de correo con un desafío que aún debe el MFA → 409 (no se salta el segundo factor)', async () => {
    await sembrarUsuario(213, { email: null });
    mfaFake.activar(213);
    const { body: d } = await login('mfa213');
    const r = await paso('correo', { desafio: d.desafio, email: 'x213@flit.test' });
    expect(r.status).toBe(409);
    expect(rutas.sets).toHaveLength(0);
  });

  it('desafío inválido → 401', async () => {
    const r = await paso('correo', { desafio: 'x'.repeat(40), email: 'a@b.co' });
    expect(r.status).toBe(401);
  });
});
