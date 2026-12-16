// Épica #14911 (ADR-0061) — rutas de `/api/flito/clientes-360` sobre `createApp()` (montaje, guardas y traducción a HTTP).
// Se sustituyen los servicios (`listarClientes360`, `consultarFicha360`, `detalleFicha360`) y `logPiiAccessOrThrow`; la
// lógica la prueban `flito-clientes-360.resumen.test.ts` y `flito-clientes-360.ficha.test.ts`.
// Cubre: 401 sin sesión · 403 por operación (`ver` no abre `detalle`) · 400 por params y `.strict()` · 400
// `RANGO_EXCEDIDO` · 404 `CLIENTE_NO_ENCONTRADO` · 200 con `Cache-Control: no-store` · `detalle`: registro PII con el
// usuario real ANTES de responder y 503 SIN filas si el registro falla · 503 si fallan todos los bloques.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { testToken } from '../helpers/auth.js';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const svc = vi.hoisted(() => ({ listar: vi.fn(), ficha: vi.fn(), detalle: vi.fn(), pii: vi.fn(), orden: [] as string[] }));
vi.mock('../../src/modules/flito-clientes-360/flito-clientes-360.resumen.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-clientes-360/flito-clientes-360.resumen.service.js')>();
  return { ...real, listarClientes360: svc.listar };
});
vi.mock('../../src/modules/flito-clientes-360/flito-clientes-360.ficha.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-clientes-360/flito-clientes-360.ficha.service.js')>();
  return { ...real, consultarFicha360: svc.ficha, detalleFicha360: svc.detalle };
});
vi.mock('../../src/shared/pii-audit.js', async (orig) => {
  const real = await orig<typeof import('../../src/shared/pii-audit.js')>();
  return { ...real, logPiiAccessOrThrow: svc.pii };
});

const {
  ClienteNoEncontradoError, PiiAccessLogError, RangoTorreExcedidoError, TorreClienteNoDisponibleError,
} = await import('../../src/modules/flito-clientes-360/flito-clientes-360.errors.js');
const { createApp } = await import('../../src/app.js');
const app = createApp();

const BASE = '/api/flito/clientes-360';
const VER = 'clients.clientes_360.ver';
const DETALLE = 'clients.clientes_360.detalle';
const BODY_DETALLE = { origen: 'alerta_retenido', pagina: 1, tamano: 25 };
const REGISTRO = { resourceTipo: 'flito_tramites', accion: 'read', camposAccedidos: ['placa'], motivo: 'Operaciones · Cliente 360 · alerta_retenido' };

let todo: string;
let soloVer: string;
let sinNada: string;

beforeEach(async () => {
  svc.orden = [];
  svc.listar.mockReset().mockResolvedValue({ hoy: '2035-03-31', clientes: [], resumen: { estado: 'ok', datos: {} } });
  svc.ficha.mockReset().mockResolvedValue({ estado: 'sin_datos', cliente: { id: 42 } });
  svc.detalle.mockReset().mockImplementation(async () => {
    svc.orden.push('detalle');
    return { resultado: { total: 1, filas: [{ placa: 'ABC123' }] }, registroPii: REGISTRO };
  });
  svc.pii.mockReset().mockImplementation(async () => { svc.orden.push('pii'); });
  todo = await testToken({ role: 'admin', sub: 8101, funciones: [VER, DETALLE] });
  soloVer = await testToken({ role: 'compliance', sub: 8102, funciones: [VER] });
  sinNada = await testToken({ role: 'transito', sub: 8103 });
});

const conToken = (t: string) => ({
  get: (ruta: string) => request(app).get(`${BASE}${ruta}`).set('Authorization', `Bearer ${t}`),
  post: (ruta: string, body: object) => request(app).post(`${BASE}${ruta}`).set('Authorization', `Bearer ${t}`).send(body),
});

describe('guardas: sesión y operación', () => {
  it('sin sesión → 401 en las tres rutas, sin llamar al servicio', async () => {
    expect((await request(app).get(`${BASE}/clientes`)).status).toBe(401);
    expect((await request(app).post(`${BASE}/clientes/42/ficha`).send({})).status).toBe(401);
    expect((await request(app).post(`${BASE}/clientes/42/detalle`).send(BODY_DETALLE)).status).toBe(401);
    expect(svc.listar).not.toHaveBeenCalled();
  });

  it('sin `clients.clientes_360.ver` → 403 en la lista, la ficha y el detalle', async () => {
    const c = conToken(sinNada);
    expect((await c.get('/clientes')).status).toBe(403);
    expect((await c.post('/clientes/42/ficha', {})).status).toBe(403);
    expect((await c.post('/clientes/42/detalle', BODY_DETALLE)).status).toBe(403);
    expect(svc.listar).not.toHaveBeenCalled();
    expect(svc.ficha).not.toHaveBeenCalled();
  });

  it('con solo `ver`: lista y ficha 200, detalle 403 (exige `clients.clientes_360.detalle`)', async () => {
    const c = conToken(soloVer);
    expect((await c.get('/clientes')).status).toBe(200);
    expect((await c.post('/clientes/42/ficha', {})).status).toBe(200);
    expect((await c.post('/clientes/42/detalle', BODY_DETALLE)).status).toBe(403);
    expect(svc.detalle).not.toHaveBeenCalled();
    expect(svc.pii).not.toHaveBeenCalled();
  });
});

describe('validación (Zod `.strict()`) y errores de dominio', () => {
  it.each([
    ['clienteId no numérico', '/clientes/abc/ficha', {}],
    ['clienteId 0', '/clientes/0/ficha', {}],
    ['campo extra en la ficha (`companiaIds`)', '/clientes/42/ficha', { companiaIds: [1] }],
    ['fecha imposible', '/clientes/42/ficha', { desde: '2035-02-30' }],
    ['detalle sin `pagina`', '/clientes/42/detalle', { origen: 'alerta_retenido', tamano: 25 }],
    ['detalle con `token` (es interno)', '/clientes/42/detalle', { ...BODY_DETALLE, token: 'x' }],
    ['detalle con origen desconocido', '/clientes/42/detalle', { ...BODY_DETALLE, origen: 'cedulas' }],
  ])('400: %s', async (_n, ruta, body) => {
    const r = await conToken(todo).post(ruta, body);
    expect(r.status).toBe(400);
    expect(svc.ficha).not.toHaveBeenCalled();
    expect(svc.detalle).not.toHaveBeenCalled();
  });

  it('rango de más de 24 meses → 400 RANGO_EXCEDIDO', async () => {
    svc.ficha.mockRejectedValue(new RangoTorreExcedidoError('El periodo no puede pasar de 24 meses.'));
    const r = await conToken(todo).post('/clientes/42/ficha', { desde: '2030-01-01' });
    expect(r.status).toBe(400);
    expect(r.body.motivo).toBe('RANGO_EXCEDIDO');
  });

  it('cliente inexistente o borrado → 404 CLIENTE_NO_ENCONTRADO', async () => {
    svc.ficha.mockRejectedValue(new ClienteNoEncontradoError());
    const r = await conToken(todo).post('/clientes/999/ficha', {});
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: 'CLIENTE_NO_ENCONTRADO' });
  });

  it('fallan todos los bloques → 503 no_disponible, sin el mensaje interno', async () => {
    svc.ficha.mockRejectedValue(new TorreClienteNoDisponibleError());
    const r = await conToken(todo).post('/clientes/42/ficha', {});
    expect(r.status).toBe(503);
    expect(r.body.motivo).toBe('no_disponible');
    expect(JSON.stringify(r.body)).not.toContain('torre del cliente no disponible');
  });
});

describe('200 y Cache-Control: no-store', () => {
  it('GET /clientes devuelve `ListaClientes360` con no-store', async () => {
    const r = await conToken(todo).get('/clientes');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.resumen).toEqual({ estado: 'ok', datos: {} });
    expect(svc.listar).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  });

  it('POST /ficha pasa el id del path y el body validado', async () => {
    const r = await conToken(todo).post('/clientes/42/ficha', { desde: '2035-03-01', hasta: '2035-03-10' });
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(svc.ficha).toHaveBeenCalledWith(42, { desde: '2035-03-01', hasta: '2035-03-10' }, expect.any(String));
  });
});

describe('detalle: registro PII antes de responder (falla cerrado)', () => {
  it('registra con el usuario real ANTES de responder las filas', async () => {
    const r = await conToken(todo).post('/clientes/42/detalle', { ...BODY_DETALLE, placa: 'abc' });
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.filas).toEqual([{ placa: 'ABC123' }]);
    expect(svc.orden).toEqual(['detalle', 'pii']);
    const [req, registro] = svc.pii.mock.calls[0]!;
    expect((req as { user: { sub: number } }).user.sub).toBe(8101);
    expect(registro).toEqual(REGISTRO);
    expect(svc.detalle).toHaveBeenCalledWith(42, expect.objectContaining({ placa: 'ABC', origen: 'alerta_retenido' }), expect.any(String));
  });

  it('si el registro PII falla → 503 SIN filas', async () => {
    svc.pii.mockRejectedValue(new PiiAccessLogError('no se pudo registrar'));
    const r = await conToken(todo).post('/clientes/42/detalle', BODY_DETALLE);
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ error: expect.any(String), motivo: 'no_disponible' });
    expect(JSON.stringify(r.body)).not.toContain('ABC123');
  });
});
