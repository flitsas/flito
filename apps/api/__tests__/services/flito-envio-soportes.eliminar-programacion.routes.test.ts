// Bug #15200 — ruta «Eliminar programación»: 401 sin token, 403 sin `envio_soportes.config.editar`, 400 de Zod
// (body estricto, uuid), 200 con la config + `correosCancelados` (sin filtrar `lineaId`/`cerradaId` internos), audit
// `delete` y lectura PII registrada, y 404/409 del servicio traducidos con su `code`. Servicio mockeado.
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
const m = vi.hoisted(() => ({ eliminar: vi.fn(), audit: vi.fn(), pii: vi.fn() }));
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.service.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.service.js')>()),
  eliminarProgramacionCompania: m.eliminar,
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: m.audit }));
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: m.pii }));

const { default: rutas } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.routes.js');
const { FlitoEnvioSoportesError } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.errors.js');
const app = express();
app.use(express.json());
app.use('/api/flito/envio-soportes', rutas);

const BASE = '/api/flito/envio-soportes';
const CFG = '11111111-1111-4111-8111-111111111111';
const LINEA = '33333333-3333-4333-8333-333333333333';
const URL = `${BASE}/config/7/programaciones/${CFG}/eliminar`;
const permisos = (userId: number, funciones: string[]): PermisosResueltos => ({
  ok: true, userId, rol: 'admin', tipoEnlace: 'ninguno', proveedor: null, funciones: new Set(funciones), version: `v${userId}`, resueltoEn: new Date(),
});
const auth = async () => `Bearer ${await testToken({ sub: 9, role: 'admin' })}`;
const respuesta = {
  compania: { id: 7, nombre: 'Demo' }, correosCompania: [], vigente: null, programaciones: [], proximoEnvio: null,
  correosCancelados: 3,
};

beforeEach(() => {
  vi.clearAllMocks();
  resolverMock.mockImplementation(async (id) => permisos(id, ['envio_soportes.config.editar']));
});

describe('POST /config/:companiaId/programaciones/:configId/eliminar', () => {
  it('401 sin token', async () => {
    const res = await request(app).post(URL).send({ versionBaseId: CFG });
    expect(res.status).toBe(401);
    expect(m.eliminar).not.toHaveBeenCalled();
  });

  it('403 sin envio_soportes.config.editar (con solo ver)', async () => {
    resolverMock.mockImplementation(async (id) => permisos(id, ['envio_soportes.config.ver']));
    const res = await request(app).post(URL).set('Authorization', await auth()).send({ versionBaseId: CFG });
    expect(res.status).toBe(403);
    expect(m.eliminar).not.toHaveBeenCalled();
  });

  it('400 DATOS_INVALIDOS sin versionBaseId, con campos de más, versión no uuid o configId no uuid', async () => {
    const casos: Array<[string, unknown]> = [
      [URL, {}],
      [URL, { versionBaseId: CFG, estado: 'pausada' }],
      [URL, { versionBaseId: 'abc' }],
      [`${BASE}/config/7/programaciones/no-uuid/eliminar`, { versionBaseId: CFG }],
      [`${BASE}/config/0/programaciones/${CFG}/eliminar`, { versionBaseId: CFG }],
    ];
    for (const [url, body] of casos) {
      const res = await request(app).post(url).set('Authorization', await auth()).send(body as object);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.code).toBe('DATOS_INVALIDOS');
    }
    expect(m.eliminar).not.toHaveBeenCalled();
  });

  it('200: llama al servicio, responde la config + correosCancelados (sin ids internos), audita delete y registra PII', async () => {
    m.eliminar.mockResolvedValue({ ...respuesta, lineaId: LINEA, cerradaId: CFG });
    const res = await request(app).post(URL).set('Authorization', await auth()).send({ versionBaseId: CFG });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual(respuesta);
    expect(m.eliminar).toHaveBeenCalledWith({ companiaId: 7, configId: CFG, versionBaseId: CFG, userId: 9 });
    expect(m.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'delete', resource: 'flito_envio_soportes_config', resourceId: '7',
      detail: `programacion=${CFG} linea=${LINEA} motivo=eliminada correos_cancelados=3`,
    }));
    expect(m.pii).toHaveBeenCalledTimes(1);
  });

  it('409 conflicto y 404 no_encontrado del servicio se traducen con su code y sin audit', async () => {
    m.eliminar.mockRejectedValueOnce(new FlitoEnvioSoportesError('Alguien cambió esta programación mientras tanto', 'conflicto', 409));
    const r409 = await request(app).post(URL).set('Authorization', await auth()).send({ versionBaseId: CFG });
    expect(r409.status).toBe(409);
    expect(r409.body).toEqual({ error: 'Alguien cambió esta programación mientras tanto', code: 'conflicto' });

    m.eliminar.mockRejectedValueOnce(new FlitoEnvioSoportesError('Esa programación ya no estaba abierta', 'no_encontrado', 404));
    const r404 = await request(app).post(URL).set('Authorization', await auth()).send({ versionBaseId: CFG });
    expect(r404.status).toBe(404);
    expect(r404.body.code).toBe('no_encontrado');
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('500 ERROR_INTERNO sin filtrar el error crudo', async () => {
    m.eliminar.mockRejectedValueOnce(new Error('connection terminated: secreto interno'));
    const res = await request(app).post(URL).set('Authorization', await auth()).send({ versionBaseId: CFG });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'No se pudo completar la operación de envío de soportes', code: 'ERROR_INTERNO' });
  });
});
