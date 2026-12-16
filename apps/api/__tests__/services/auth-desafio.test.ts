/**
 * Épica #14706 (ADR-0059 D3; decisión humana 9) — el desafío de login: JWT con llave HKDF(JWT_SECRET,
 * 'flito:auth:desafio:v1'), `typ`/`aud` propios, TTL 5 min (10 con `mfa_vincular`) y uso único por la blacklist.
 * NO es una sesión: `authMiddleware` (sin cambios) lo rechaza, y un JWT de sesión no sirve como desafío.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import { SignJWT, decodeProtectedHeader, decodeJwt } from 'jose';
import { testToken } from '../helpers/auth.js';
import { consumirDesafio, firmarDesafio, verificarDesafio, DesafioInvalidoError } from '../../src/modules/auth/mfa/desafio.js';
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

const llaveDesafio = new Uint8Array(crypto.hkdfSync('sha256', process.env.JWT_SECRET!, Buffer.alloc(0), 'flito:auth:desafio:v1', 32));

async function firmarCon(opts: { llave?: Uint8Array; typ?: string; aud?: string; exp?: number; pen?: unknown }) {
  const ahora = Math.floor(Date.now() / 1000);
  return new SignJWT({ pen: opts.pen ?? ['mfa'] })
    .setProtectedHeader({ alg: 'HS256', typ: opts.typ ?? 'flito-desafio' })
    .setSubject('301').setAudience(opts.aud ?? 'flito:desafio-login').setJti(crypto.randomUUID())
    .setIssuedAt(ahora).setExpirationTime(opts.exp ?? ahora + 300)
    .sign(opts.llave ?? llaveDesafio);
}

describe('firmarDesafio / verificarDesafio', () => {
  it('cabecera `typ: flito-desafio`, `aud` propio, `jti`, `sub` y los pendientes; TTL 5 min o 10 con mfa_vincular', async () => {
    const { desafio, expiraEn, pendiente } = await firmarDesafio(301, ['mfa', 'correo']);
    expect(decodeProtectedHeader(desafio)).toMatchObject({ alg: 'HS256', typ: 'flito-desafio' });
    const claims = decodeJwt(desafio);
    expect(claims).toMatchObject({ sub: '301', aud: 'flito:desafio-login', pen: ['mfa', 'correo'] });
    expect(typeof claims.jti).toBe('string');
    expect(claims.exp! - claims.iat!).toBe(300);
    expect(pendiente).toEqual(['mfa', 'correo']);
    expect(Date.parse(expiraEn)).toBe(claims.exp! * 1000);
    const v = decodeJwt((await firmarDesafio(301, ['mfa_vincular'])).desafio);
    expect(v.exp! - v.iat!).toBe(600);
    expect(await verificarDesafio(desafio)).toMatchObject({ userId: 301, pendiente: ['mfa', 'correo'] });
  });

  it('decisión humana 9: la llave es la derivada por HKDF, no JWT_SECRET (un token firmado con JWT_SECRET no es desafío)', async () => {
    await expect(verificarDesafio(await firmarCon({}))).resolves.toMatchObject({ userId: 301 });
    const conSecretoDeSesion = await firmarCon({ llave: new TextEncoder().encode(process.env.JWT_SECRET) });
    await expect(verificarDesafio(conSecretoDeSesion)).rejects.toBeInstanceOf(DesafioInvalidoError);
  });

  it('`aud` ajeno, `typ` ajeno, vencido o con pendientes desconocidos → DesafioInvalidoError', async () => {
    const ahora = Math.floor(Date.now() / 1000);
    for (const t of [
      await firmarCon({ aud: 'otra-audiencia' }),
      await firmarCon({ typ: 'JWT' }),
      await firmarCon({ exp: ahora - 5 }),
      await firmarCon({ pen: ['sesion'] }),
      await firmarCon({ pen: [] }),
    ]) await expect(verificarDesafio(t)).rejects.toBeInstanceOf(DesafioInvalidoError);
  });

  it('uso único: tras consumirlo (blacklist) ya no verifica', async () => {
    const { desafio } = await firmarDesafio(302, ['mfa']);
    await consumirDesafio(desafio);
    await expect(verificarDesafio(desafio)).rejects.toBeInstanceOf(DesafioInvalidoError);
  });
});

describe('El desafío no es una sesión (rutas)', () => {
  it('el desafío NO pasa `authMiddleware`: GET /api/auth/me con el desafío → 401', async () => {
    await sembrarUsuario(310);
    mfaFake.activar(310);
    const { body } = await login('mfa310');
    expect(body.estado).toBe('desafio');
    const r = await request(await construirApp()).get('/api/auth/me').set('Authorization', `Bearer ${body.desafio}`);
    expect(r.status).toBe(401);
  });

  it('un JWT de SESIÓN no sirve como desafío → 401', async () => {
    await sembrarUsuario(311);
    mfaFake.activar(311);
    const sesion = await testToken({ sub: 311, role: 'admin' });
    const r = await paso('verificar', { desafio: sesion, codigo: '123456' });
    expect(r.status).toBe(401);
    expect(r.body).not.toHaveProperty('token');
  });

  it('desafío vencido → 401 con mensaje de volver a ingresar', async () => {
    await sembrarUsuario(312);
    mfaFake.activar(312);
    const vencido = await firmarCon({ exp: Math.floor(Date.now() / 1000) - 1 });
    const r = await paso('verificar', { desafio: vencido, codigo: '123456' });
    expect(r.status).toBe(401);
    expect(r.body.error).toMatch(/venció/);
  });

  it('reutilizado tras un paso exitoso → 401 (uso único)', async () => {
    await sembrarUsuario(313);
    const { secreto } = mfaFake.activar(313);
    const { body: d } = await login('mfa313');
    expect((await paso('verificar', { desafio: d.desafio, codigo: mfaFake.codigo(secreto) })).body.estado).toBe('sesion');
    const r = await paso('verificar', { desafio: d.desafio, codigo: mfaFake.codigo(secreto, 1) });
    expect(r.status).toBe(401);
  });

  it('un código inválido NO consume el desafío (se puede reintentar hasta el lockout)', async () => {
    await sembrarUsuario(314);
    const { secreto } = mfaFake.activar(314);
    const { body: d } = await login('mfa314');
    expect((await paso('verificar', { desafio: d.desafio, codigo: '000000' })).status).toBe(401);
    expect((await paso('verificar', { desafio: d.desafio, codigo: mfaFake.codigo(secreto) })).body.estado).toBe('sesion');
  });
});
