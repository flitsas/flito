/**
 * Épica #14706 (ADR-0059 D7; decisiones humanas 2 y 5) — administración del doble factor de otro usuario:
 * `POST /api/users/:id/mfa/restablecer`, `POST /api/users/:id/mfa/desactivar`, `PUT /api/users/:id/mfa/exigencia` y
 * el campo `mfa` del listado.
 *
 * Rutas, `authMiddleware`, `exigirFuncion` y `mfa.service` REALES; el `db` simulado registra cada escritura (tabla +
 * valores) para fijar QUÉ se borra, qué se conserva y si se cierran sesiones. Del listado se simula `users.service`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { testToken, registrarUsuarioDePrueba } from '../helpers/auth.js';
import { rutas } from '../helpers/mfa-rutas.js';

vi.mock('../../src/db/client.js', async () => {
  const { dbFake } = await import('../helpers/mfa-rutas.js');
  return { db: dbFake(), getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }) };
});
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const auditMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
const invalidarCache = vi.hoisted(() => vi.fn());
vi.mock('../../src/shared/middleware/auth.js', async (orig) => {
  const a = await orig<typeof import('../../src/shared/middleware/auth.js')>();
  return { ...a, invalidateSessionCacheFor: (id: number) => invalidarCache(id) };
});
vi.mock('../../src/modules/users/users.service.js', async (orig) => {
  const a = await orig<typeof import('../../src/modules/users/users.service.js')>();
  const fila = (id: number) => ({ id, username: `u${id}`, name: `U ${id}`, email: `u${id}@flit.test`, role: 'auditor', active: true, flitoProveedorId: null });
  return {
    ...a,
    listarUsuarios: async () => ({ filas: [fila(1), fila(2), fila(3)], total: 3 }),
    organismosDeVarios: async () => new Map(),
    funcionesDeVarios: async () => new Map(),
    nombresDeAmbito: async () => ({ proveedores: new Map() }),
  };
});

beforeEach(() => {
  rutas.reset();
  auditMock.mockClear();
  invalidarCache.mockClear();
});

async function app() {
  const a = express();
  a.use(express.json());
  const { default: users } = await import('../../src/modules/users/users.routes.js');
  a.use('/api/users', users);
  return a;
}
const admin = async () => `Bearer ${await testToken({ sub: 1, role: 'admin' })}`;
const escritas = (tabla: string) => rutas.escrituras.filter((e) => e.tabla === tabla);

describe('POST /api/users/:id/mfa/restablecer', () => {
  it('addendum 2026-12-11 (b): borra secreto vigente y pendiente, `ultimo_paso` y todos los códigos; deja `exigido=true` (upsert); cierra sesiones; audita', async () => {
    rutas.retornos.push([{ id: 7 }]); // UPDATE users SET session_invalidated_at … RETURNING id (usuario sin baja)
    const r = await request(await app()).post('/api/users/7/mfa/restablecer').set('Authorization', await admin());
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true });

    const [sesion] = escritas('users');
    expect(sesion.valores!.sessionInvalidatedAt).toBeInstanceOf(Date);
    const [mfa] = escritas('user_mfa');
    expect(mfa.op).toBe('insert'); // sin fila previa (nunca tuvo MFA) también queda exigido
    const [conflicto] = rutas.conflictos.filter((c) => c.tabla === 'user_mfa');
    // El SET del ON CONFLICT es el que aplica a un MFA existente (p. ej. autogestionado con exigido=false).
    for (const valores of [mfa.valores!, conflicto.set]) {
      for (const col of ['secretoCipher', 'secretoIv', 'secretoAuthTag', 'secretoAadNonce', 'secretoKeyVersion',
        'pendienteCipher', 'pendienteIv', 'pendienteAuthTag', 'pendienteAadNonce', 'pendienteKeyVersion', 'pendienteCreadoEn',
        'ultimoPaso', 'activadoEn']) expect(valores[col]).toBeNull();
      expect(valores.exigido).toBe(true);
    }
    expect(mfa.valores!.userId).toBe(7);
    expect(escritas('user_mfa_codigos_respaldo')).toEqual([{ op: 'delete', tabla: 'user_mfa_codigos_respaldo' }]);
    expect(invalidarCache).toHaveBeenCalledWith(7);
    expect(auditMock.mock.calls.map((c) => c[1])).toContainEqual(expect.objectContaining({
      action: 'update', resource: 'user_mfa', resourceId: '7', detail: 'Doble factor restablecido por el administrador [sesiones invalidadas]',
    }));
  });

  it('usuario inexistente o de baja → 404 sin tocar el doble factor', async () => {
    const r = await request(await app()).post('/api/users/8/mfa/restablecer').set('Authorization', await admin());
    expect(r.status).toBe(404);
    expect(escritas('user_mfa')).toHaveLength(0);
    expect(escritas('user_mfa_codigos_respaldo')).toHaveLength(0);
  });

  it('sin `usuarios.sesiones.invalidar` → 403', async () => {
    const auth = await admin();
    await registrarUsuarioDePrueba(1, { rol: 'admin', tipoEnlace: 'ninguno', funcionesDelRol: ['usuarios.usuario.editar'], excepciones: [] });
    const r = await request(await app()).post('/api/users/7/mfa/restablecer').set('Authorization', auth);
    expect(r.status).toBe(403);
    expect(rutas.escrituras).toHaveLength(0);
  });

  it('id inválido → 400', async () => {
    expect((await request(await app()).post('/api/users/abc/mfa/restablecer').set('Authorization', await admin())).status).toBe(400);
  });
});

describe('POST /api/users/:id/mfa/desactivar (Épica: «usuario o admin puede desactivar»)', () => {
  const FACTOR = ['secretoCipher', 'secretoIv', 'secretoAuthTag', 'secretoAadNonce', 'secretoKeyVersion',
    'pendienteCipher', 'pendienteIv', 'pendienteAuthTag', 'pendienteAadNonce', 'pendienteKeyVersion', 'pendienteCreadoEn',
    'ultimoPaso', 'activadoEn'];

  it('desactivar por admin borra secreto y códigos, pone exigido=false y NO cierra sesiones', async () => {
    rutas.selects.push([{ id: 7 }]); // el usuario existe y no está de baja
    const r = await request(await app()).post('/api/users/7/mfa/desactivar').set('Authorization', await admin());
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, estado: 'inactivo', exigido: false });

    const [mfa] = escritas('user_mfa');
    expect(mfa.op).toBe('update');
    for (const col of FACTOR) expect(mfa.valores![col]).toBeNull();
    expect(mfa.valores!.exigido).toBe(false);
    expect(escritas('user_mfa_codigos_respaldo')).toEqual([{ op: 'delete', tabla: 'user_mfa_codigos_respaldo' }]);
    expect(escritas('users')).toHaveLength(0); // sin `session_invalidated_at`
    expect(invalidarCache).not.toHaveBeenCalled();
    const llamadas = auditMock.mock.calls.map((c) => c[1]);
    expect(llamadas).toContainEqual(expect.objectContaining({
      action: 'update', resource: 'user_mfa', resourceId: '7', detail: 'Doble factor desactivado por el administrador',
    }));
    expect(JSON.stringify(llamadas)).not.toMatch(/secreto|codigo|otpauth/i);
  });

  it('sobre sí mismo → 400 sin escrituras (el propio factor se desactiva desde Perfil, con contraseña y código)', async () => {
    const r = await request(await app()).post('/api/users/1/mfa/desactivar').set('Authorization', await admin());
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Perfil/);
    expect(rutas.escrituras).toHaveLength(0);
  });

  it('usuario inexistente o de baja → 404 sin escrituras; id inválido → 400', async () => {
    const auth = await admin();
    expect((await request(await app()).post('/api/users/8/mfa/desactivar').set('Authorization', auth)).status).toBe(404);
    expect(rutas.escrituras).toHaveLength(0);
    expect((await request(await app()).post('/api/users/abc/mfa/desactivar').set('Authorization', auth)).status).toBe(400);
  });

  it('sin `usuarios.usuario.editar` → 403', async () => {
    const auth = await admin();
    await registrarUsuarioDePrueba(1, { rol: 'admin', tipoEnlace: 'ninguno', funcionesDelRol: ['usuarios.sesiones.invalidar'], excepciones: [] });
    expect((await request(await app()).post('/api/users/7/mfa/desactivar').set('Authorization', auth)).status).toBe(403);
    expect(rutas.escrituras).toHaveLength(0);
  });
});

describe('PUT /api/users/:id/mfa/exigencia (decisión humana 2: «activar» = exigir)', () => {
  it('exigido: true → upsert de `user_mfa.exigido`, `{ ok, exigido }` y audit; NO cierra sesiones', async () => {
    rutas.selects.push([{ id: 9 }]); // el usuario existe y no está de baja
    const r = await request(await app()).put('/api/users/9/mfa/exigencia').set('Authorization', await admin()).send({ exigido: true });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, exigido: true });
    expect(escritas('user_mfa')).toEqual([{ op: 'insert', tabla: 'user_mfa', valores: { userId: 9, exigido: true } }]);
    expect(escritas('users')).toHaveLength(0);
    expect(invalidarCache).not.toHaveBeenCalled();
    expect(auditMock.mock.calls.map((c) => c[1].detail)).toContain('Doble factor exigido por el administrador');
  });

  it('decisión humana 5: retirar la exigencia NO cierra sesiones ni borra el factor (quitar uno activo es …/desactivar)', async () => {
    rutas.selects.push([{ id: 9 }]);
    const r = await request(await app()).put('/api/users/9/mfa/exigencia').set('Authorization', await admin()).send({ exigido: false });
    expect(r.body).toEqual({ ok: true, exigido: false });
    expect(escritas('users')).toHaveLength(0);
    expect(escritas('user_mfa_codigos_respaldo')).toHaveLength(0);
    expect(invalidarCache).not.toHaveBeenCalled();
  });

  it('cuerpo inválido → 400; usuario inexistente → 404', async () => {
    const auth = await admin();
    expect((await request(await app()).put('/api/users/9/mfa/exigencia').set('Authorization', auth).send({ exigido: 'si' })).status).toBe(400);
    expect((await request(await app()).put('/api/users/9/mfa/exigencia').set('Authorization', auth).send({ exigido: true })).status).toBe(404);
  });

  it('sin `usuarios.usuario.editar` → 403', async () => {
    const auth = await admin();
    await registrarUsuarioDePrueba(1, { rol: 'admin', tipoEnlace: 'ninguno', funcionesDelRol: ['usuarios.sesiones.invalidar'], excepciones: [] });
    expect((await request(await app()).put('/api/users/9/mfa/exigencia').set('Authorization', auth).send({ exigido: true })).status).toBe(403);
  });
});

describe('GET /api/users — `mfa` por fila', () => {
  it('cada fila trae `mfa: { estado, exigido }` de UNA consulta; sin fila en user_mfa → inactivo y no exigido', async () => {
    rutas.selects.push([
      { userId: 1, exigido: false, activadoEn: new Date(), pendienteCreadoEn: null },
      { userId: 2, exigido: true, activadoEn: null, pendienteCreadoEn: null },
    ]);
    const r = await request(await app()).get('/api/users').set('Authorization', await admin());
    expect(r.status).toBe(200);
    expect(r.body.map((u: { id: number; mfa: unknown }) => [u.id, u.mfa])).toEqual([
      [1, { estado: 'activo', exigido: false }],
      [2, { estado: 'inactivo', exigido: true }],
      [3, { estado: 'inactivo', exigido: false }],
    ]);
    expect(JSON.stringify(r.body)).not.toMatch(/secreto|codigosRespaldo|codigoHash|ultimoPaso/i);
  });
});
