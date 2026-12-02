// Épica #14821 (ADR-0054) — las dos rutas de lectura de `/api/flito/jerarquia` sobre `createApp()`:
// sesión obligatoria (401), función `clients.clientes.ver` (403 sin ella), validación del `:id`, mapeo del servicio
// (200 con el DTO, 404 si el cliente no existe) y que ningún NIT viaja en URL ni query. El servicio se prueba en
// `flito-jerarquia.service.test.ts`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { testToken } from '../helpers/auth.js';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const servicio = vi.hoisted(() => ({ obtenerFicha: vi.fn(), listarPendientes: vi.fn() }));
vi.mock('../../src/modules/flito-jerarquia/flito-jerarquia.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-jerarquia/flito-jerarquia.service.js')>();
  return { ...real, obtenerFicha: servicio.obtenerFicha, listarPendientes: servicio.listarPendientes };
});
const { ClienteNoEncontradoError } = await import('../../src/modules/flito-jerarquia/flito-jerarquia.service.js');
const { createApp } = await import('../../src/app.js');
const app = createApp();

const FICHA = '/api/flito/jerarquia/companias/42';
const PENDIENTES = '/api/flito/jerarquia/pendientes';

const FICHA_DTO = {
  rol: 'independiente',
  compania: { clienteId: 42, nombre: 'ACME SAS', nit: '900123456', tipoFlit2: null, etiqueta: 'ACME SAS' },
  etiqueta: 'ACME SAS', padre: null, padrePendiente: null, hijos: [], hijosPendientes: 0,
};

describe('flito-jerarquia (rutas de lectura)', () => {
  beforeEach(() => { servicio.obtenerFicha.mockReset(); servicio.listarPendientes.mockReset(); });

  it('sin token: 401 en las dos rutas', async () => {
    expect((await request(app).get(FICHA)).status).toBe(401);
    expect((await request(app).get(PENDIENTES)).status).toBe(401);
    expect(servicio.obtenerFicha).not.toHaveBeenCalled();
  });

  it('un rol sin `clients.clientes.ver` recibe 403 (se prueba con un rol de enlace, cerrado a este módulo)', async () => {
    const token = await testToken({ role: 'transito', sub: 7001 });
    expect((await request(app).get(FICHA).set('Authorization', `Bearer ${token}`)).status).toBe(403);
    expect((await request(app).get(PENDIENTES).set('Authorization', `Bearer ${token}`)).status).toBe(403);
    expect(servicio.obtenerFicha).not.toHaveBeenCalled();
    expect(servicio.listarPendientes).not.toHaveBeenCalled();
  });

  it('con la función: GET /companias/:id entrega el DTO del servicio, sin caché, con el id numérico del path', async () => {
    servicio.obtenerFicha.mockResolvedValue(FICHA_DTO);
    const token = await testToken({ role: 'admin', sub: 7002 });
    const r = await request(app).get(FICHA).set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(FICHA_DTO);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(servicio.obtenerFicha).toHaveBeenCalledWith(42);
  });

  it('404 si el cliente no existe o está eliminado', async () => {
    servicio.obtenerFicha.mockRejectedValue(new ClienteNoEncontradoError());
    const token = await testToken({ role: 'admin', sub: 7002 });
    const r = await request(app).get(FICHA).set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: 'Cliente no encontrado.' });
  });

  it('un error inesperado del servicio no se filtra: 500 sin el mensaje interno', async () => {
    servicio.obtenerFicha.mockRejectedValue(new Error('detalle interno con 900123456'));
    const token = await testToken({ role: 'admin', sub: 7002 });
    const r = await request(app).get(FICHA).set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain('900123456');
  });

  it('con la función: GET /pendientes entrega { items } del servicio', async () => {
    const cuerpo = { items: [{ tenantId: 't', nombre: 'X', nit: '900', tipo: 'RENTING', motivo: 'hijo_sin_cliente' }] };
    servicio.listarPendientes.mockResolvedValue(cuerpo);
    const token = await testToken({ role: 'admin', sub: 7002 });
    const r = await request(app).get(PENDIENTES).set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(cuerpo);
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('no hay ruta de escritura ni filtro por NIT: POST → 404 y una query con NIT no llega al servicio', async () => {
    const token = await testToken({ role: 'admin', sub: 7002 });
    expect((await request(app).post(PENDIENTES).set('Authorization', `Bearer ${token}`).send({})).status).toBe(404);
    servicio.listarPendientes.mockResolvedValue({ items: [] });
    await request(app).get(`${PENDIENTES}?nit=900123456`).set('Authorization', `Bearer ${token}`);
    expect(servicio.listarPendientes).toHaveBeenCalledWith();
  });

  it.each(['abc', '0', '-3', '1.5'])('el :id inválido «%s» responde 400', async (id) => {
    const token = await testToken({ role: 'admin', sub: 7002 });
    const r = await request(app).get(`/api/flito/jerarquia/companias/${id}`).set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(400);
  });
});
