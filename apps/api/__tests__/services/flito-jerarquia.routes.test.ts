// Épica #14821 (ADR-0054), bloque B0 contract-first — las dos rutas STUB de `/api/flito/jerarquia` sobre `createApp()`:
// sesión obligatoria (401), función `clients.clientes.ver` (403 sin ella), forma del DTO de `@operaciones/shared-types`
// y validación del `:id`. B1 reemplaza los stubs por el servicio real y ampliará estas pruebas.
import { describe, it, expect, vi } from 'vitest';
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

const { createApp } = await import('../../src/app.js');
const app = createApp();

const FICHA = '/api/flito/jerarquia/companias/42';
const PENDIENTES = '/api/flito/jerarquia/pendientes';

describe('flito-jerarquia (stubs B0)', () => {
  it('sin token: 401 en las dos rutas', async () => {
    expect((await request(app).get(FICHA)).status).toBe(401);
    expect((await request(app).get(PENDIENTES)).status).toBe(401);
  });

  it('un rol sin `clients.clientes.ver` recibe 403 (se prueba con un rol de enlace, cerrado a este módulo)', async () => {
    const token = await testToken({ role: 'transito', sub: 7001 });
    expect((await request(app).get(FICHA).set('Authorization', `Bearer ${token}`)).status).toBe(403);
    expect((await request(app).get(PENDIENTES).set('Authorization', `Bearer ${token}`)).status).toBe(403);
  });

  it('con la función: GET /companias/:id devuelve la ficha «independiente» con la forma del DTO', async () => {
    const token = await testToken({ role: 'admin', sub: 7002 });
    const r = await request(app).get(FICHA).set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      rol: 'independiente',
      compania: { clienteId: 42, nombre: '', nit: null, tipoFlit2: null, etiqueta: '' },
      etiqueta: '',
      padre: null,
      padrePendiente: null,
      hijos: [],
      hijosPendientes: 0,
    });
  });

  it('con la función: GET /pendientes devuelve { items: [] }', async () => {
    const token = await testToken({ role: 'admin', sub: 7002 });
    const r = await request(app).get(PENDIENTES).set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
  });

  it.each(['abc', '0', '-3', '1.5'])('el :id inválido «%s» responde 400', async (id) => {
    const token = await testToken({ role: 'admin', sub: 7002 });
    const r = await request(app).get(`/api/flito/jerarquia/companias/${id}`).set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(400);
  });
});
