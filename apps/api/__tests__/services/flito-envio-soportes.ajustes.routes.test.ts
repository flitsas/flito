// Épica #14712 — GET/PUT /ajustes: guarda `envio_soportes.ajustes.gestionar` (exclusiva de admin), 400 por campo, audit. Servicio mockeado.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { testToken } from '../helpers/auth.js';
import type { PermisosResueltos } from '../../src/shared/permisos-efectivos.js';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const resolverMock = vi.fn<(userId: number) => Promise<PermisosResueltos>>();
vi.mock('../../src/shared/permisos-efectivos.js', async (orig) => ({
  ...(await orig<typeof import('../../src/shared/permisos-efectivos.js')>()),
  resolverPermisos: (id: number) => resolverMock(id),
}));
const leerMock = vi.fn();
const guardarMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.ajustes.js', () => ({
  leerAjustesMotor: () => leerMock(), guardarAjustesMotor: (...a: unknown[]) => guardarMock(...a),
}));
const auditMock = vi.fn();
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));

const { default: rutas } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.routes.js');
const app = express();
app.use(express.json());
app.use('/api/flito/envio-soportes', rutas);

const AJUSTES = { habilitado: true, remitente: 'envios@flit.co', origen: 'sistema', actualizadoPor: 'Ana', actualizadoEn: '2026-12-15T10:00:00.000Z' };
const permisos = (userId: number, funciones: string[]): PermisosResueltos => ({
  ok: true, userId, rol: 'admin', tipoEnlace: 'ninguno', proveedor: null, funciones: new Set(funciones), version: `v${userId}`, resueltoEn: new Date(),
});
const bearer = async (role: string) => `Bearer ${await testToken({ role: role as never })}`;

beforeEach(() => {
  vi.clearAllMocks();
  resolverMock.mockImplementation(async (id) => permisos(id, ['envio_soportes.ajustes.gestionar']));
  leerMock.mockResolvedValue(AJUSTES);
  guardarMock.mockResolvedValue(AJUSTES);
});

describe('GET /ajustes', () => {
  it('200 para admin', async () => {
    const r = await request(app).get('/api/flito/envio-soportes/ajustes').set('Authorization', await bearer('admin'));
    expect(r.status).toBe(200);
    expect(r.body).toEqual(AJUSTES);
  });
  it('403 sin la función aunque tenga config.ver y config.editar', async () => {
    resolverMock.mockImplementation(async (id) => permisos(id, ['envio_soportes.config.ver', 'envio_soportes.config.editar']));
    const r = await request(app).get('/api/flito/envio-soportes/ajustes').set('Authorization', await bearer('admin'));
    expect(r.status).toBe(403);
    expect(leerMock).not.toHaveBeenCalled();
  });
  it('403 sin ninguna función', async () => {
    resolverMock.mockImplementation(async (id) => permisos(id, []));
    const r = await request(app).get('/api/flito/envio-soportes/ajustes').set('Authorization', await bearer('admin'));
    expect(r.status).toBe(403);
  });
  it('401 sin token', async () => {
    expect((await request(app).get('/api/flito/envio-soportes/ajustes')).status).toBe(401);
  });
});

describe('PUT /ajustes', () => {
  it('200, guarda con el id del usuario y audita sin el correo', async () => {
    const r = await request(app).put('/api/flito/envio-soportes/ajustes').set('Authorization', await bearer('admin'))
      .send({ habilitado: true, remitente: 'envios@flit.co' });
    expect(r.status).toBe(200);
    expect(guardarMock).toHaveBeenCalledWith({ habilitado: true, remitente: 'envios@flit.co' }, expect.any(Number));
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(auditMock.mock.calls[0][1])).not.toContain('envios@flit.co');
  });
  it('400 DATOS_INVALIDOS con el campo en el mensaje si el correo es inválido', async () => {
    const r = await request(app).put('/api/flito/envio-soportes/ajustes').set('Authorization', await bearer('admin'))
      .send({ habilitado: true, remitente: 'no-es-correo' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('DATOS_INVALIDOS');
    expect(r.body.error).toContain('remitente');
    expect(guardarMock).not.toHaveBeenCalled();
  });
  it('400 si falta habilitado', async () => {
    const r = await request(app).put('/api/flito/envio-soportes/ajustes').set('Authorization', await bearer('admin')).send({ remitente: null });
    expect(r.status).toBe(400);
    expect(r.body.error).toContain('habilitado');
  });
  it('403 sin la función aunque tenga config.ver y config.editar, y no guarda', async () => {
    resolverMock.mockImplementation(async (id) => permisos(id, ['envio_soportes.config.ver', 'envio_soportes.config.editar']));
    const r = await request(app).put('/api/flito/envio-soportes/ajustes').set('Authorization', await bearer('admin'))
      .send({ habilitado: true, remitente: null });
    expect(r.status).toBe(403);
    expect(guardarMock).not.toHaveBeenCalled();
  });
  it('401 sin token', async () => {
    expect((await request(app).put('/api/flito/envio-soportes/ajustes').send({ habilitado: true, remitente: null })).status).toBe(401);
  });
});
