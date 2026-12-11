/**
 * Épica #14706 (ADR-0059 D3/D4/D7) — login con doble factor: `POST /api/auth/login` ramificado y
 * `POST /api/auth/desafio/{verificar,vincular,vincular/confirmar}`.
 *
 * Rutas, desafío, sesión, compuertas y lockout REALES (Redis apagado: lockout y blacklist en memoria). Lo simulado:
 * el `db`, la carga del usuario (`helpers/mfa-rutas.ts`) y `mfa.service` (doble con estado, `helpers/mfa-fake.ts`,
 * con el TOTP real). Cada prueba usa su propio usuario: el lockout en memoria no se comparte entre ellas.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { decodeJwt } from 'jose';
import { env } from '../../src/config/env.js';
import { base32Decodificar, codigoEn, pasoDe } from '../../src/modules/auth/mfa/totp.js';
import { mfaFake } from '../helpers/mfa-fake.js';
import { testToken } from '../helpers/auth.js';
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
const accionesAudit = () => auditMock.mock.calls.map((c) => `${c[1].action}:${c[1].detail ?? ''}`);

describe('POST /api/auth/login — rama sin MFA (contrato de siempre + `estado`)', () => {
  it('sin MFA y con correo válido → `estado: sesion` con token y limpia el lockout', async () => {
    await sembrarUsuario(101);
    const r = await login('mfa101');
    expect(r.status).toBe(200);
    expect(r.body.estado).toBe('sesion');
    expect(r.body.token.split('.')).toHaveLength(3);
    expect(r.body.user).toMatchObject({ id: 101, username: 'mfa101' });
    expect(r.body).not.toHaveProperty('desafio');
    expect(lockout.clear).toHaveBeenCalledWith('mfa101');
  });
});

describe('POST /api/auth/login — MFA activo: desafío sin token', () => {
  it('con MFA → `estado: desafio`, pendiente [mfa], TTL 5 min y SIN token de sesión', async () => {
    await sembrarUsuario(102);
    mfaFake.activar(102);
    const r = await login('mfa102');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ estado: 'desafio', pendiente: ['mfa'] });
    expect(r.body).not.toHaveProperty('token');
    const ttl = (Date.parse(r.body.expiraEn) - Date.now()) / 1000;
    expect(ttl).toBeGreaterThan(280);
    expect(ttl).toBeLessThanOrEqual(300);
  });

  it('decisión humana 8: con MFA activo la contraseña correcta NO limpia el contador de lockout', async () => {
    await sembrarUsuario(103);
    mfaFake.activar(103);
    await login('mfa103');
    expect(lockout.clear).not.toHaveBeenCalled();
  });

  it('decisión humana 8: con MFA EXIGIDO (sin vincular) tampoco se limpia el contador', async () => {
    await sembrarUsuario(104);
    mfaFake.fila(104).exigido = true;
    const r = await login('mfa104');
    expect(r.body.pendiente).toEqual(['mfa_vincular']);
    expect(lockout.clear).not.toHaveBeenCalled();
  });
});

describe('POST /api/auth/desafio/verificar', () => {
  it('código TOTP válido → sesión; el lockout se limpia SOLO al emitir la sesión; audit `login` con doble factor', async () => {
    await sembrarUsuario(110);
    const { secreto } = mfaFake.activar(110);
    const { body: d } = await login('mfa110');
    expect(lockout.clear).not.toHaveBeenCalled();
    const r = await paso('verificar', { desafio: d.desafio, codigo: mfaFake.codigo(secreto) });
    expect(r.status).toBe(200);
    expect(r.body.estado).toBe('sesion');
    expect(decodeJwt(r.body.token).sub).toBe('110');
    expect(r.body).not.toHaveProperty('avisoMfa');
    expect(lockout.clear).toHaveBeenCalledWith('mfa110');
    expect(accionesAudit()).toContain('login:Login exitoso con doble factor: mfa110');
  });

  it('acepta el código con espacios o guion (se normaliza)', async () => {
    await sembrarUsuario(111);
    const { secreto } = mfaFake.activar(111);
    const { body: d } = await login('mfa111');
    const c = mfaFake.codigo(secreto);
    const r = await paso('verificar', { desafio: d.desafio, codigo: `${c.slice(0, 3)} ${c.slice(3)}` });
    expect(r.body.estado).toBe('sesion');
  });

  it('código inválido → 401 «Código incorrecto o vencido», registerFailed y audit `login_failed` sin el código', async () => {
    await sembrarUsuario(112);
    const { secreto } = mfaFake.activar(112);
    const { body: d } = await login('mfa112');
    const malo = String((Number(mfaFake.codigo(secreto)) + 1) % 1_000_000).padStart(6, '0');
    const r = await paso('verificar', { desafio: d.desafio, codigo: malo });
    expect(r.status).toBe(401);
    expect(r.body.error).toBe('Código incorrecto o vencido.');
    expect(r.body).not.toHaveProperty('token');
    expect(lockout.failed).toHaveBeenCalledWith('mfa112');
    expect(accionesAudit()).toContain('login_failed:mfa_codigo_invalido');
    expect(JSON.stringify(auditMock.mock.calls.map((c) => c[1]))).not.toContain(malo);
  });

  it('decisión humana 8: cada código malo suma; 5 inválidos → la cuenta queda bloqueada (429)', async () => {
    await sembrarUsuario(113);
    mfaFake.activar(113);
    const { body: d } = await login('mfa113');
    for (let i = 0; i < 5; i++) expect((await paso('verificar', { desafio: d.desafio, codigo: '000000' })).status).toBe(401);
    const r = await paso('verificar', { desafio: d.desafio, codigo: '000000' });
    expect(r.status).toBe(429);
    expect((await login('mfa113')).status).toBe(429);
  });

  it('decisión humana 8: 4 códigos malos + volver a entrar con la contraseña NO reinicia el contador (el 5.º bloquea)', async () => {
    await sembrarUsuario(114);
    mfaFake.activar(114);
    const { body: d1 } = await login('mfa114');
    for (let i = 0; i < 4; i++) await paso('verificar', { desafio: d1.desafio, codigo: '000000' });
    const { body: d2 } = await login('mfa114');
    expect(d2.estado).toBe('desafio');
    expect((await paso('verificar', { desafio: d2.desafio, codigo: '000000' })).status).toBe(401);
    expect((await paso('verificar', { desafio: d2.desafio, codigo: '000000' })).status).toBe(429);
  });

  it('decisión humana 10 (anti-replay): el mismo código TOTP dos veces → la segunda es 401', async () => {
    await sembrarUsuario(115);
    const { secreto } = mfaFake.activar(115);
    const codigo = mfaFake.codigo(secreto);
    const { body: d1 } = await login('mfa115');
    expect((await paso('verificar', { desafio: d1.desafio, codigo })).body.estado).toBe('sesion');
    const { body: d2 } = await login('mfa115');
    const r = await paso('verificar', { desafio: d2.desafio, codigo });
    expect(r.status).toBe(401);
  });

  it('decisión humana 10: código de respaldo de un solo uso; la sesión avisa cuántos quedan', async () => {
    await sembrarUsuario(116);
    const { codigos } = mfaFake.activar(116);
    const { body: d1 } = await login('mfa116');
    const r1 = await paso('verificar', { desafio: d1.desafio, codigo: codigos[0].toLowerCase() });
    expect(r1.body.estado).toBe('sesion');
    expect(r1.body.avisoMfa).toEqual({ codigosRespaldoRestantes: 9 });
    expect(accionesAudit()).toContain('update:Código de respaldo usado en el inicio de sesión');
    const { body: d2 } = await login('mfa116');
    expect((await paso('verificar', { desafio: d2.desafio, codigo: codigos[0] })).status).toBe(401);
  });

  it('usuario desactivado entre el login y la verificación → 401 sin sesión', async () => {
    const u = await sembrarUsuario(117);
    const { secreto } = mfaFake.activar(117);
    const { body: d } = await login('mfa117');
    u.active = false;
    const r = await paso('verificar', { desafio: d.desafio, codigo: mfaFake.codigo(secreto) });
    expect(r.status).toBe(401);
    expect(r.body).not.toHaveProperty('token');
  });

  it('un desafío sin `mfa` pendiente (solo correo) → 409 en verificar', async () => {
    await sembrarUsuario(118, { email: null });
    const { body: d } = await login('mfa118');
    expect(d.pendiente).toEqual(['correo']);
    const r = await paso('verificar', { desafio: d.desafio, codigo: '123456' });
    expect(r.status).toBe(409);
  });

  it('cuerpo inválido → 400', async () => {
    expect((await paso('verificar', { codigo: '123456' })).status).toBe(400);
  });
});

describe('Exigido por el admin (decisión humana 2): vincular en el login', () => {
  it('exigido sin vincular → mfa_vincular (TTL 10 min) → vincular → confirmar → sesión con 10 códigos de respaldo', async () => {
    await sembrarUsuario(120);
    mfaFake.fila(120).exigido = true;
    const { body: d } = await login('mfa120');
    expect(d.pendiente).toEqual(['mfa_vincular']);
    const ttl = (Date.parse(d.expiraEn) - Date.now()) / 1000;
    expect(ttl).toBeGreaterThan(580);
    expect(ttl).toBeLessThanOrEqual(600);

    const v = await paso('vincular', { desafio: d.desafio });
    expect(v.status).toBe(200);
    expect(v.body.otpauthUri).toMatch(/^otpauth:\/\/totp\/FLITO:mfa120\?/);
    expect(v.body.qrDataUrl).toMatch(/^data:image\//);
    const codigo = codigoEn(base32Decodificar(v.body.clave), pasoDe(Date.now()));

    const c = await paso('vincular/confirmar', { desafio: d.desafio, codigo });
    expect(c.status).toBe(200);
    expect(c.body.estado).toBe('sesion');
    expect(c.body.token).toBeTruthy();
    expect(c.body.codigosRespaldo).toHaveLength(10);
    expect(mfaFake.fila(120).activadoEn).not.toBeNull();
    expect(lockout.clear).toHaveBeenCalledWith('mfa120');
  });

  it('confirmar con un código que no es del secreto pendiente → 401 y suma al lockout', async () => {
    await sembrarUsuario(121);
    mfaFake.fila(121).exigido = true;
    const { body: d } = await login('mfa121');
    await paso('vincular', { desafio: d.desafio });
    const r = await paso('vincular/confirmar', { desafio: d.desafio, codigo: '000000' });
    expect(r.status).toBe(401);
    expect(lockout.failed).toHaveBeenCalledWith('mfa121');
  });

  it('confirmar sin haber pedido vincular → 409', async () => {
    await sembrarUsuario(122);
    mfaFake.fila(122).exigido = true;
    const { body: d } = await login('mfa122');
    expect((await paso('vincular/confirmar', { desafio: d.desafio, codigo: '123456' })).status).toBe(409);
  });

  // Épica #14706 (addendum 2026-12-11 de ADR-0059): el desafío de login NO depende de `perfil.mfa.gestionar`.
  it('sin ninguna función de Perfil (ni `perfil.mfa.gestionar`): exigido → vincular → confirmar → sesión; activo → verificar → sesión', async () => {
    await sembrarUsuario(124, {}, []);
    mfaFake.fila(124).exigido = true;
    const { body: d } = await login('mfa124');
    expect(d.pendiente).toEqual(['mfa_vincular']);
    const v = await paso('vincular', { desafio: d.desafio });
    expect(v.status).toBe(200);
    const c = await paso('vincular/confirmar', { desafio: d.desafio, codigo: codigoEn(base32Decodificar(v.body.clave), pasoDe(Date.now())) });
    expect(c.status).toBe(200);
    expect(c.body.estado).toBe('sesion');

    await sembrarUsuario(125, {}, []);
    const { secreto } = mfaFake.activar(125);
    const { body: d2 } = await login('mfa125');
    expect(d2.pendiente).toEqual(['mfa']);
    const r = await paso('verificar', { desafio: d2.desafio, codigo: mfaFake.codigo(secreto) });
    expect(r.status).toBe(200);
    expect(r.body.estado).toBe('sesion');
  });

  it('vincular con un desafío de `mfa` (ya activo) → 409', async () => {
    await sembrarUsuario(123);
    mfaFake.activar(123);
    const { body: d } = await login('mfa123');
    expect((await paso('vincular', { desafio: d.desafio })).status).toBe(409);
  });
});

describe('Decisión humana 1: sin MFA_ENC_KEY', () => {
  it('el login sin MFA sigue igual (sesión)', async () => {
    await sembrarUsuario(130);
    env.MFA_ENC_KEY = undefined;
    const r = await login('mfa130');
    expect(r.body.estado).toBe('sesion');
  });

  it('verificar y vincular responden 503 con mensaje de configuración', async () => {
    await sembrarUsuario(131);
    mfaFake.activar(131);
    await sembrarUsuario(132);
    mfaFake.fila(132).exigido = true;
    const { body: d1 } = await login('mfa131');
    const { body: d2 } = await login('mfa132');
    env.MFA_ENC_KEY = undefined;
    const r1 = await paso('verificar', { desafio: d1.desafio, codigo: '123456' });
    const r2 = await paso('vincular', { desafio: d2.desafio });
    for (const r of [r1, r2]) {
      expect(r.status).toBe(503);
      expect(r.body.error).toMatch(/no está configurado/);
    }
  });
});

describe('Desactivar por admin → el siguiente login vuelve a la rama sin MFA', () => {
  it('con MFA activo pide `mfa`; tras `POST /api/users/:id/mfa/desactivar` el login con contraseña da `estado: sesion`', async () => {
    await sembrarUsuario(140);
    mfaFake.activar(140, { exigido: true });
    const antes = await login('mfa140');
    expect(antes.body).toMatchObject({ estado: 'desafio', pendiente: ['mfa'] });

    const app = express();
    app.use(express.json());
    const { default: users } = await import('../../src/modules/users/users.routes.js');
    app.use('/api/users', users);
    const r = await request(app).post('/api/users/140/mfa/desactivar')
      .set('Authorization', `Bearer ${await testToken({ sub: 1, role: 'admin' })}`);
    expect(r.status).toBe(200);
    expect(mfaFake.fila(140)).toMatchObject({ exigido: false, secreto: null, activadoEn: null, sesionesInvalidadas: 0 });

    const despues = await login('mfa140');
    expect(despues.status).toBe(200);
    expect(despues.body.estado).toBe('sesion');
    expect(despues.body.token.split('.')).toHaveLength(3);
  });
});

describe('Restablecer por admin → el siguiente login exige revincular (addendum 2026-12-11 (b) de ADR-0059)', () => {
  it('MFA autogestionado (exigido=false) activo; tras `POST /api/users/:id/mfa/restablecer` queda exigido y el login pide `mfa_vincular`', async () => {
    await sembrarUsuario(150);
    mfaFake.activar(150, { exigido: false });
    expect((await login('mfa150')).body).toMatchObject({ estado: 'desafio', pendiente: ['mfa'] });

    const app = express();
    app.use(express.json());
    const { default: users } = await import('../../src/modules/users/users.routes.js');
    app.use('/api/users', users);
    const r = await request(app).post('/api/users/150/mfa/restablecer')
      .set('Authorization', `Bearer ${await testToken({ sub: 1, role: 'admin' })}`);
    expect(r.status).toBe(200);
    expect(mfaFake.fila(150)).toMatchObject({ exigido: true, secreto: null, activadoEn: null, sesionesInvalidadas: 1 });

    const despues = await login('mfa150');
    expect(despues.status).toBe(200);
    expect(despues.body).toMatchObject({ estado: 'desafio', pendiente: ['mfa_vincular'] });
    expect(despues.body.token).toBeUndefined();
  });
});
