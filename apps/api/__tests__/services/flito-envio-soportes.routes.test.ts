// Épica #14712 — rutas del envío de soportes: guarda `envio_soportes.*` por ruta, validación Zod (sin correos en el
// body: el destino de «Probar» sale de la config), códigos HTTP. Servicio mockeado; `exigirFuncion` real.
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
const probarMock = vi.fn();
const encolarMock = vi.fn();
const drenarMock = vi.fn();
const avisosMock = vi.fn();
const reconocerMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.service.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.service.js')>()),
  probarEnvioSoportes: probarMock, encolarManual: encolarMock, drenarColaEnvioSoportes: drenarMock,
  listarAvisosEnvioSoportes: avisosMock, reconocerAvisoEnvioSoportes: reconocerMock,
}));
const auditMock = vi.fn();
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
// Espía del freno (pasa de largo por defecto para no mezclar 429 con el resto); el freno real se ejercita abajo.
const { limiterSpy } = vi.hoisted(() => ({
  limiterSpy: vi.fn((_q: unknown, _s: unknown, next: () => void) => next()),
}));
vi.mock('../../src/shared/middleware/rateLimiter.js', async (orig) => ({
  ...(await orig<typeof import('../../src/shared/middleware/rateLimiter.js')>()),
  envioSoportesLimiter: limiterSpy,
}));

const { default: rutas } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.routes.js');
const { FlitoEnvioSoportesError } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.errors.js');
const app = express();
app.use(express.json());
app.use('/api/flito/envio-soportes', rutas);

const UUID = '11111111-1111-4111-8111-111111111111';
const TODAS = ['envio_soportes.config.probar', 'envio_soportes.envios.enviar', 'envio_soportes.avisos.ver', 'envio_soportes.avisos.reconocer'];
const permisos = (userId: number, funciones: string[]): PermisosResueltos => ({
  ok: true, userId, rol: 'admin', tipoEnlace: 'ninguno', proveedor: null, funciones: new Set(funciones), version: `v${userId}`, resueltoEn: new Date(),
});
const auth = async () => `Bearer ${await testToken({ role: 'admin' })}`;
beforeEach(() => {
  vi.clearAllMocks();
  resolverMock.mockImplementation(async (id) => permisos(id, TODAS));
  drenarMock.mockResolvedValue({ tomadas: 0 });
});

const casos: Array<[string, 'post' | 'get', string]> = [
  ['/probar', 'post', 'envio_soportes.config.probar'],
  ['/enviar', 'post', 'envio_soportes.envios.enviar'],
  ['/avisos', 'get', 'envio_soportes.avisos.ver'],
  [`/avisos/${UUID}/reconocer`, 'post', 'envio_soportes.avisos.reconocer'],
];

describe('autorización explícita por ruta', () => {
  it.each(casos)('sin token %s responde 401', async (ruta, metodo) => {
    expect((await request(app)[metodo](`/api/flito/envio-soportes${ruta}`)).status).toBe(401);
  });
  it.each(casos)('%s sin su función (%s → %s) responde 403', async (ruta, metodo, funcion) => {
    resolverMock.mockImplementation(async (id) => permisos(id, TODAS.filter((f) => f !== funcion)));
    const res = await request(app)[metodo](`/api/flito/envio-soportes${ruta}`).set('Authorization', await auth()).send({});
    expect(res.status).toBe(403);
  });
});

describe('POST /probar', () => {
  const post = async (body: object) => request(app).post('/api/flito/envio-soportes/probar').set('Authorization', await auth()).send(body);
  it('rechaza un correo en el body (anti-relé: el destino sale de la config) — 400', async () => {
    const res = await post({ companiaId: 7, tramiteId: UUID, correo: 'atacante@x.co' });
    expect(res.status).toBe(400);
    expect(probarMock).not.toHaveBeenCalled();
  });
  it('tramiteId no uuid → 400', async () => {
    expect((await post({ companiaId: 7, tramiteId: 'x' })).status).toBe(400);
  });
  it('camino feliz: 200 y auditoría sin correos', async () => {
    probarMock.mockResolvedValue({ ok: true, codigo: 'enviado', messageId: 'm' });
    const res = await post({ companiaId: 7, tramiteId: UUID });
    expect(res.status).toBe(200);
    expect(probarMock).toHaveBeenCalledWith({ companiaId: 7, tramiteId: UUID, userId: expect.any(Number) });
    expect(JSON.stringify(auditMock.mock.calls.map((c) => c[1]))).not.toContain('@');
  });
  it('error de dominio → su status y code', async () => {
    probarMock.mockRejectedValue(new FlitoEnvioSoportesError('x', 'sin_usuario_prueba', 422));
    const res = await post({ companiaId: 7, tramiteId: UUID });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('sin_usuario_prueba');
  });
  it('error inesperado → 500 sin traza', async () => {
    probarMock.mockRejectedValue(new Error('detalle interno con secreto'));
    const res = await post({ companiaId: 7, tramiteId: UUID });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secreto');
  });
});

describe('POST /enviar', () => {
  const post = async (body: object) => request(app).post('/api/flito/envio-soportes/enviar').set('Authorization', await auth()).send(body);
  it('más de 100 trámites → 400', async () => {
    expect((await post({ companiaId: 7, tramiteIds: Array.from({ length: 101 }, () => UUID) })).status).toBe(400);
  });
  it('lista vacía → 400', async () => {
    expect((await post({ companiaId: 7, tramiteIds: [] })).status).toBe(400);
  });
  it('camino feliz: 202 y drena lo encolado sin bloquear', async () => {
    encolarMock.mockResolvedValue({ encolados: 1, omitidos: [] });
    const res = await post({ companiaId: 7, tramiteIds: [UUID], tiposSoporte: ['soat'] });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ encolados: 1, omitidos: [] });
    expect(drenarMock).toHaveBeenCalledWith(expect.objectContaining({ limite: 1 }));
  });
});

describe('avisos', () => {
  it('GET /avisos valida el límite (≤ 100)', async () => {
    expect((await request(app).get('/api/flito/envio-soportes/avisos?limite=500').set('Authorization', await auth())).status).toBe(400);
  });
  it('GET /avisos camino feliz', async () => {
    avisosMock.mockResolvedValue({ avisos: [], globales: [{ codigo: 'sin_remitente' }] });
    const res = await request(app).get('/api/flito/envio-soportes/avisos?companiaId=7').set('Authorization', await auth());
    expect(res.status).toBe(200);
    expect(avisosMock).toHaveBeenCalledWith({ companiaId: 7 });
  });
  it('POST /avisos/:id/reconocer con id inválido → 400; válido → 204', async () => {
    expect((await request(app).post('/api/flito/envio-soportes/avisos/x/reconocer').set('Authorization', await auth())).status).toBe(400);
    reconocerMock.mockResolvedValue(undefined);
    expect((await request(app).post(`/api/flito/envio-soportes/avisos/${UUID}/reconocer`).set('Authorization', await auth())).status).toBe(204);
  });
});

describe('freno envioSoportesLimiter (regla 18: correo saliente)', () => {
  it('va montado en /probar y /enviar, después de la guarda de función; /avisos no lo consume', async () => {
    probarMock.mockResolvedValue({ ok: true, codigo: 'enviado', messageId: 'm' });
    encolarMock.mockResolvedValue({ encolados: 0, omitidos: [] });
    await request(app).post('/api/flito/envio-soportes/probar').set('Authorization', await auth()).send({ companiaId: 7, tramiteId: UUID });
    await request(app).post('/api/flito/envio-soportes/enviar').set('Authorization', await auth()).send({ companiaId: 7, tramiteIds: [UUID] });
    expect(limiterSpy).toHaveBeenCalledTimes(2);
    limiterSpy.mockClear();
    avisosMock.mockResolvedValue({ avisos: [], globales: [] });
    await request(app).get('/api/flito/envio-soportes/avisos').set('Authorization', await auth());
    resolverMock.mockImplementation(async (id) => permisos(id, []));
    expect((await request(app).post('/api/flito/envio-soportes/enviar').set('Authorization', await auth()).send({})).status).toBe(403);
    expect(limiterSpy).not.toHaveBeenCalled();
  });
  it('si el freno responde 429, el servicio no se llama', async () => {
    limiterSpy.mockImplementationOnce((_q: unknown, s: unknown) => { (s as express.Response).status(429).json({ error: 'freno' }); });
    const res = await request(app).post('/api/flito/envio-soportes/enviar').set('Authorization', await auth()).send({ companiaId: 7, tramiteIds: [UUID] });
    expect(res.status).toBe(429);
    expect(encolarMock).not.toHaveBeenCalled();
  });
  it('el freno real deja 10 por minuto y usuario; la 11.ª es 429 y otro usuario sigue libre', async () => {
    const real = await vi.importActual<typeof import('../../src/shared/middleware/rateLimiter.js')>('../../src/shared/middleware/rateLimiter.js');
    const mini = express();
    mini.use((req, _res, next) => { (req as express.Request & { user?: { sub: string } }).user = { sub: String(req.headers['x-u']) }; next(); });
    mini.post('/x', real.envioSoportesLimiter, (_q, r) => { r.sendStatus(204); });
    for (let i = 0; i < 10; i++) expect((await request(mini).post('/x').set('x-u', 'limite-a')).status).toBe(204);
    const frenada = await request(mini).post('/x').set('x-u', 'limite-a');
    expect(frenada.status).toBe(429);
    expect(frenada.body.error).toMatch(/Demasiados envíos de soportes/);
    expect((await request(mini).post('/x').set('x-u', 'limite-b')).status).toBe(204);
  });
});
