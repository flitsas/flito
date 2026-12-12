/**
 * Épica #14706 (ADR-0059 D6; decisiones humanas 2, 6 y 7) — autogestión del doble factor desde Perfil:
 * `GET /api/auth/mfa` y `POST /api/auth/mfa/{vincular,vincular/confirmar,rotar,desactivar}`.
 *
 * `authMiddleware`, `exigirFuncion`, rutas y lockout REALES; `db` y `mfa.service` simulados (ver `helpers/`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { env } from '../../src/config/env.js';
import { base32Decodificar, codigoEn, pasoDe } from '../../src/modules/auth/mfa/totp.js';
import { testToken, registrarUsuarioDePrueba } from '../helpers/auth.js';
import { esRutaTransversal } from '../../src/shared/middleware/frontera-enlace.js';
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

/** Usuario con sesión: token + fila que lee `reautenticar` (el `select` de `users`). */
async function conSesion(id: number) {
  const token = await testToken({ sub: id, role: 'admin', username: `mfa${id}` });
  const u = await sembrarUsuario(id);
  return { u, auth: `Bearer ${token}` };
}
async function llamar(auth: string, metodo: 'get' | 'post', ruta: string, cuerpo?: Record<string, unknown>, filaUsuario?: unknown) {
  if (filaUsuario) rutas.selects.push([filaUsuario]);
  const r = request(await construirApp())[metodo](`/api/auth/mfa${ruta}`).set('Authorization', auth);
  return cuerpo ? r.send(cuerpo) : r;
}
const entradasAudit = () => auditMock.mock.calls.map((c) => c[1]);
describe('GET /api/auth/mfa', () => {
  it('estado del propio usuario: inactivo → activo con 10 códigos restantes; sin secreto ni códigos en la respuesta', async () => {
    const { auth } = await conSesion(401);
    expect((await llamar(auth, 'get', '')).body).toEqual({ estado: 'inactivo', exigido: false, activadoEn: null, codigosRespaldoRestantes: 0 });
    mfaFake.activar(401);
    const r = await llamar(auth, 'get', '');
    expect(r.body).toMatchObject({ estado: 'activo', exigido: false, codigosRespaldoRestantes: 10 });
    expect(Object.keys(r.body).sort()).toEqual(['activadoEn', 'codigosRespaldoRestantes', 'estado', 'exigido']);
  });

  it('decisión humana 6: sin `perfil.datos.ver` → 403; sin `perfil.mfa.gestionar` las mutaciones → 403', async () => {
    const { auth } = await conSesion(402);
    await registrarUsuarioDePrueba(402, { rol: 'admin', tipoEnlace: 'ninguno', funcionesDelRol: [], excepciones: [] });
    expect((await llamar(auth, 'get', '')).status).toBe(403);
    expect((await llamar(auth, 'post', '/vincular', { password: 'buena' })).status).toBe(403);
  });

  it('decisión humana 6: las cinco rutas `/api/auth/mfa*` son transversales (las alcanza todo enlace: es la cuenta propia)', () => {
    for (const [m, r] of [['GET', '/api/auth/mfa'], ['POST', '/api/auth/mfa/vincular'], ['POST', '/api/auth/mfa/vincular/confirmar'],
      ['POST', '/api/auth/mfa/rotar'], ['POST', '/api/auth/mfa/desactivar']] as const) expect(esRutaTransversal(m, r)).toBe(true);
    expect(esRutaTransversal('POST', '/api/auth/desafio/verificar')).toBe(false);
  });

  it('sin sesión → 401', async () => {
    expect((await request(await construirApp()).get('/api/auth/mfa')).status).toBe(401);
  });
});

// Épica #14706 (addendum 2026-12-11 de ADR-0059, revoca D7): las mutaciones piden `perfil.mfa.gestionar`, revocable.
describe('Permiso propio de autogestión: `perfil.mfa.gestionar`', () => {
  const MUTACIONES = [
    ['/vincular', { password: 'buena' }],
    ['/vincular/confirmar', { codigo: '123456' }],
    ['/rotar', { password: 'buena', codigo: '123456' }],
    ['/desactivar', { password: 'buena', codigo: '123456' }],
  ] as const;

  it('con Perfil (ver datos y cambiar contraseña) pero SIN la acción: el estado 200, las cuatro mutaciones 403 sin tocar el MFA', async () => {
    const token = await testToken({ sub: 430, role: 'admin', username: 'mfa430' });
    await sembrarUsuario(430, {}, ['accion.perfil.ver_datos', 'accion.perfil.cambiar_contrasena']);
    mfaFake.activar(430);
    const auth = `Bearer ${token}`;
    const estado = await llamar(auth, 'get', '');
    expect(estado.status).toBe(200);
    expect(estado.body.estado).toBe('activo');
    for (const [ruta, cuerpo] of MUTACIONES) {
      const r = await llamar(auth, 'post', ruta, { ...cuerpo });
      expect(r.status, ruta).toBe(403);
      expect(JSON.stringify(r.body), ruta).not.toMatch(/no reconocida/);
    }
    expect(mfaFake.fila(430).activadoEn).not.toBeNull();
    expect(lockout.failed).not.toHaveBeenCalled();
  });

  it('con la acción «Gestionar mi MFA» (y sin «Cambiar mi contraseña»): vincular responde 200', async () => {
    const token = await testToken({ sub: 431, role: 'admin', username: 'mfa431' });
    const u = await sembrarUsuario(431, {}, ['accion.perfil.ver_datos', 'accion.perfil.gestionar_mfa']);
    const r = await llamar(`Bearer ${token}`, 'post', '/vincular', { password: 'buena' }, u);
    expect(r.status).toBe(200);
    expect(mfaFake.fila(431).pendiente).not.toBeNull();
  });
});

describe('Vincular y confirmar (decisión humana 7: vincular pide contraseña)', () => {
  it('sin contraseña → 400; contraseña mala → 401 y suma al lockout; buena → QR, clave y URI (pendiente)', async () => {
    const { u, auth } = await conSesion(410);
    expect((await llamar(auth, 'post', '/vincular', {})).status).toBe(400);
    const mala = await llamar(auth, 'post', '/vincular', { password: 'mala' }, u);
    expect(mala.status).toBe(401);
    expect(mala.body.error).toBe('Contraseña incorrecta.');
    expect(lockout.failed).toHaveBeenCalledWith('mfa410');
    const r = await llamar(auth, 'post', '/vincular', { password: 'buena' }, u);
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['clave', 'otpauthUri', 'qrDataUrl']);
    expect(r.body.otpauthUri).toContain(`secret=${r.body.clave}`);
    expect(mfaFake.fila(410).pendiente).not.toBeNull();
    expect(mfaFake.fila(410).activadoEn).toBeNull();
  });

  it('confirmar con el primer código activa y devuelve 10 códigos de respaldo `XXXXX-XXXXX` sin 0/O/1/I', async () => {
    const { u, auth } = await conSesion(411);
    const v = await llamar(auth, 'post', '/vincular', { password: 'buena' }, u);
    const codigo = codigoEn(base32Decodificar(v.body.clave), pasoDe(Date.now()));
    const c = await llamar(auth, 'post', '/vincular/confirmar', { codigo });
    expect(c.status).toBe(200);
    expect(c.body.codigosRespaldo).toHaveLength(10);
    for (const x of c.body.codigosRespaldo) expect(x).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    expect(new Set(c.body.codigosRespaldo).size).toBe(10);
    expect((await llamar(auth, 'get', '')).body.estado).toBe('activo');
  });

  it('confirmar con código de formato inválido → 400; con código equivocado → 401 y suma al lockout', async () => {
    const { u, auth } = await conSesion(412);
    await llamar(auth, 'post', '/vincular', { password: 'buena' }, u);
    expect((await llamar(auth, 'post', '/vincular/confirmar', { codigo: 'abc' })).status).toBe(400);
    const r = await llamar(auth, 'post', '/vincular/confirmar', { codigo: '000000' });
    expect(r.status).toBe(401);
    expect(lockout.failed).toHaveBeenCalledWith('mfa412');
  });

  it('pendiente vencido (15 min) o inexistente → 409', async () => {
    const { u, auth } = await conSesion(413);
    expect((await llamar(auth, 'post', '/vincular/confirmar', { codigo: '123456' })).status).toBe(409);
    await llamar(auth, 'post', '/vincular', { password: 'buena' }, u);
    mfaFake.fila(413).pendiente!.creadoEn = Date.now() - 16 * 60 * 1000;
    expect((await llamar(auth, 'post', '/vincular/confirmar', { codigo: '123456' })).status).toBe(409);
  });

  it('vincular con el MFA ya activo → 409 (se usa rotar)', async () => {
    const { u, auth } = await conSesion(414);
    mfaFake.activar(414);
    expect((await llamar(auth, 'post', '/vincular', { password: 'buena' }, u)).status).toBe(409);
  });

  it('decisión humana 1: sin MFA_ENC_KEY vincular → 503 con mensaje de configuración', async () => {
    const { u, auth } = await conSesion(415);
    env.MFA_ENC_KEY = undefined;
    const r = await llamar(auth, 'post', '/vincular', { password: 'buena' }, u);
    expect(r.status).toBe(503);
    expect(r.body.error).toMatch(/no está configurado/);
  });
});

describe('Rotar y desactivar (decisión humana 7: contraseña + código)', () => {
  it('desactivar: sin código → 400; código malo → 401; contraseña + código → 204 e inactivo', async () => {
    const { u, auth } = await conSesion(420);
    const { secreto } = mfaFake.activar(420);
    expect((await llamar(auth, 'post', '/desactivar', { password: 'buena' })).status).toBe(400);
    expect((await llamar(auth, 'post', '/desactivar', { password: 'buena', codigo: '000000' }, u)).status).toBe(401);
    expect((await llamar(auth, 'post', '/desactivar', { password: 'mala', codigo: mfaFake.codigo(secreto) }, u)).status).toBe(401);
    const r = await llamar(auth, 'post', '/desactivar', { password: 'buena', codigo: mfaFake.codigo(secreto) }, u);
    expect(r.status).toBe(204);
    expect((await llamar(auth, 'get', '')).body.estado).toBe('inactivo');
    expect(entradasAudit()).toContainEqual(expect.objectContaining({ action: 'update', resource: 'user_mfa', detail: 'Doble factor desactivado desde Perfil' }));
  });

  it('desactivar con un código de RESPALDO también vale', async () => {
    const { u, auth } = await conSesion(421);
    const { codigos } = mfaFake.activar(421);
    expect((await llamar(auth, 'post', '/desactivar', { password: 'buena', codigo: codigos[3] }, u)).status).toBe(204);
  });

  it('addendum 2026-12-11 (b): con `exigido` y con `perfil.mfa.gestionar` el usuario SÍ desactiva (204): queda inactivo y sin exigencia…', async () => {
    const { u, auth } = await conSesion(422);
    const { secreto } = mfaFake.activar(422, { exigido: true });
    const r = await llamar(auth, 'post', '/desactivar', { password: 'buena', codigo: mfaFake.codigo(secreto) }, u);
    expect(r.status).toBe(204);
    expect(mfaFake.fila(422)).toMatchObject({ exigido: false, secreto: null, activadoEn: null });
    expect((await llamar(auth, 'get', '')).body).toMatchObject({ estado: 'inactivo', exigido: false });
  });

  it('…y SIN `perfil.mfa.gestionar` sigue 403 aunque esté exigido, sin tocar el factor', async () => {
    const auth = `Bearer ${await testToken({ sub: 424, role: 'admin', username: 'mfa424' })}`;
    await sembrarUsuario(424, {}, ['perfil.datos.ver', 'perfil.contrasena.cambiar']);
    const { secreto } = mfaFake.activar(424, { exigido: true });
    const r = await llamar(auth, 'post', '/desactivar', { password: 'buena', codigo: mfaFake.codigo(secreto) });
    expect(r.status).toBe(403);
    expect(mfaFake.fila(424)).toMatchObject({ exigido: true });
    expect(mfaFake.fila(424).activadoEn).not.toBeNull();
  });

  it('…pero SÍ puede rotar; el secreto vigente sigue hasta confirmar el nuevo (decisión humana 7)', async () => {
    const { u, auth } = await conSesion(423);
    const { secreto: viejo } = mfaFake.activar(423, { exigido: true });
    const v = await llamar(auth, 'post', '/rotar', { password: 'buena', codigo: mfaFake.codigo(viejo) }, u);
    expect(v.status).toBe(200);
    expect(Object.keys(v.body).sort()).toEqual(['clave', 'otpauthUri', 'qrDataUrl']);
    // Antes de confirmar: el vigente es el viejo y sigue activo.
    expect(mfaFake.fila(423).secreto).toEqual(viejo);
    expect(mfaFake.fila(423).activadoEn).not.toBeNull();
    const nuevo = base32Decodificar(v.body.clave);
    const c = await llamar(auth, 'post', '/vincular/confirmar', { codigo: codigoEn(nuevo, pasoDe(Date.now())) });
    expect(c.status).toBe(200);
    expect(c.body.codigosRespaldo).toHaveLength(10);
    expect(mfaFake.fila(423).secreto).toEqual(nuevo);
  });

  it('rotar con MFA inactivo → 409; con código malo → 401', async () => {
    const { u, auth } = await conSesion(424);
    expect((await llamar(auth, 'post', '/rotar', { password: 'buena', codigo: '123456' })).status).toBe(409);
    mfaFake.activar(424);
    expect((await llamar(auth, 'post', '/rotar', { password: 'buena', codigo: '000000' }, u)).status).toBe(401);
  });

  it('decisión humana 11: ninguna entrada de `audit` lleva secreto, clave, URI ni códigos', async () => {
    const { u, auth } = await conSesion(425);
    const v = await llamar(auth, 'post', '/vincular', { password: 'buena' }, u);
    const codigo = codigoEn(base32Decodificar(v.body.clave), pasoDe(Date.now()));
    const c = await llamar(auth, 'post', '/vincular/confirmar', { codigo });
    const texto = JSON.stringify(entradasAudit());
    for (const sensible of [v.body.clave, v.body.otpauthUri, codigo, ...c.body.codigosRespaldo]) expect(texto).not.toContain(sensible);
    expect(entradasAudit().filter((e) => e.resource === 'user_mfa').map((e) => e.action)).toEqual(['update', 'update']);
  });
});
