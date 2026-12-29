// Épica #15147 (ADR-0066) — `GET`/`PUT /api/flito/outlook/config` de punta a punta sobre el router REAL con la sesión, la función y el
// servicio simulados: la guarda `outlook_ingesta.config.configurar`, el `.strict()` que rechaza los secretos del ambiente, la validación
// del id de aplicación y del tenant, y que `GET /conexion` solo lleve booleanos.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const h = vi.hoisted(() => ({
  funciones: new Set<string>(),
  obtenerConfig: vi.fn(), guardarConfig: vi.fn(), estadoEntorno: vi.fn(), obtenerConexion: vi.fn(),
}));

vi.mock('../../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../../src/shared/middleware/auth.js', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { sub: '7', username: 'admin@flit.test', role: 'admin' };
    next();
  },
}));
vi.mock('../../../src/shared/middleware/exigir-funcion.js', () => ({
  exigirFuncion: (codigo: string) => (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (h.funciones.has(codigo)) next(); else res.status(403).json({ error: 'sin función', motivo: 'sin_funcion' });
  },
}));
vi.mock('../../../src/shared/middleware/rateLimiter.js', () => ({
  outlookCallbackLimiter: (_q: unknown, _s: unknown, next: () => void) => next(),
  outlookIniciarLimiter: (_q: unknown, _s: unknown, next: () => void) => next(),
}));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.config.js', () => ({
  obtenerConfigGlobal: h.obtenerConfig, guardarConfigGlobal: h.guardarConfig, estadoEntorno: h.estadoEntorno,
}));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.service.js', () => ({
  obtenerConexionPropia: h.obtenerConexion,
  desconectarPropia: vi.fn(), editarConexionPropia: vi.fn(), guardarRemitentesAjenos: vi.fn(), guardarRemitentesPropios: vi.fn(),
  iniciarConexion: vi.fn(), listarConexionesAdmin: vi.fn(), listarRemitentesPropios: vi.fn(), procesarCallback: vi.fn(),
}));

const { default: router } = await import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.routes.js');
const app = express();
app.use(express.json());
app.use('/api/flito/outlook', router);

const GUID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const GUID_2 = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const CONFIG_DTO = {
  clientId: GUID, tenantId: GUID_2, ingestaActiva: false, entornoCompleto: true, conexionesConAutorizacion: 2,
  actualizadoEn: '2035-03-01T10:00:00.000Z', actualizadoPorId: 7,
};
const valido = { clientId: GUID, tenantId: GUID_2, ingestaActiva: true };

beforeEach(() => {
  h.funciones.clear();
  for (const f of [h.obtenerConfig, h.guardarConfig, h.estadoEntorno, h.obtenerConexion]) f.mockReset();
  h.obtenerConfig.mockResolvedValue(CONFIG_DTO);
  h.guardarConfig.mockResolvedValue(CONFIG_DTO);
});

describe('GET /config', () => {
  it('sin la función `configurar` → 403 y no toca el servicio (ni con `ver`)', async () => {
    h.funciones.add('outlook_ingesta.conexion.ver');
    const r = await request(app).get('/api/flito/outlook/config');
    expect(r.status).toBe(403);
    expect(h.obtenerConfig).not.toHaveBeenCalled();
  });

  it('con `configurar` → 200 con el DTO, sin secreto, redirect ni llave, y `no-store`', async () => {
    h.funciones.add('outlook_ingesta.config.configurar');
    const r = await request(app).get('/api/flito/outlook/config');
    expect(r.status).toBe(200);
    expect(r.body).toEqual(CONFIG_DTO);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(Object.keys(r.body).join(' ')).not.toMatch(/secret|redirect|enc|key/i);
  });
});

describe('PUT /config', () => {
  beforeEach(() => { h.funciones.add('outlook_ingesta.config.configurar'); });

  it('sin la función → 403 y no guarda nada', async () => {
    h.funciones.clear();
    const r = await request(app).put('/api/flito/outlook/config').send(valido);
    expect(r.status).toBe(403);
    expect(h.guardarConfig).not.toHaveBeenCalled();
  });

  it('camino feliz → 200 con el DTO; el servicio recibe el cuerpo, el usuario de la sesión y la petición', async () => {
    const r = await request(app).put('/api/flito/outlook/config').send(valido);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(CONFIG_DTO);
    expect(h.guardarConfig).toHaveBeenCalledTimes(1);
    expect(h.guardarConfig.mock.calls[0][0]).toEqual(valido);
    expect(h.guardarConfig.mock.calls[0][1]).toBe(7);
  });

  it.each([
    ['clientSecret', { clientSecret: 'x' }], ['client_secret', { client_secret: 'x' }], ['encKey', { encKey: 'ab'.repeat(32) }],
    ['redirectUri', { redirectUri: 'https://api.ejemplo.test/cb' }], ['OUTLOOK_CLIENT_SECRET', { OUTLOOK_CLIENT_SECRET: 'x' }],
    ['una clave cualquiera', { otra: 1 }],
  ])('`.strict()`: rechaza %s con 400 y no guarda', async (_n, extra) => {
    const r = await request(app).put('/api/flito/outlook/config').send({ ...valido, ...extra });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toContain('"x"');
    expect(h.guardarConfig).not.toHaveBeenCalled();
  });

  it.each([
    ['sin clientId', { tenantId: GUID_2, ingestaActiva: false }],
    ['sin tenantId', { clientId: GUID, ingestaActiva: false }],
    ['sin ingestaActiva', { clientId: GUID, tenantId: GUID_2 }],
    ['ingestaActiva no booleano', { ...valido, ingestaActiva: 'true' }],
    ['clientId que no es GUID', { ...valido, clientId: 'cliente-prueba' }],
    ['clientId vacío', { ...valido, clientId: '   ' }],
    ['clientId con sufijo', { ...valido, clientId: `${GUID}-x` }],
    ['tenant con espacios', { ...valido, tenantId: 'mi tenant' }],
    ['tenant con ruta', { ...valido, tenantId: 'contoso.com/../x' }],
    ['tenant sin TLD', { ...valido, tenantId: 'contoso' }],
    ['tenant demasiado largo', { ...valido, tenantId: `${'a'.repeat(250)}.com` }],
    ['clientId numérico', { ...valido, clientId: 123 }],
  ])('validación: %s → 400', async (_n, cuerpo) => {
    const r = await request(app).put('/api/flito/outlook/config').send(cuerpo);
    expect(r.status).toBe(400);
    expect(h.guardarConfig).not.toHaveBeenCalled();
  });

  it.each([
    [GUID_2], ['contoso.onmicrosoft.com'], ['common'], ['organizations'], ['consumers'],
  ])('tenant válido %s se acepta', async (tenantId) => {
    const r = await request(app).put('/api/flito/outlook/config').send({ ...valido, tenantId });
    expect(r.status).toBe(200);
    expect(h.guardarConfig.mock.calls[0][0].tenantId).toBe(tenantId);
  });

  it('recorta y pasa a minúsculas el id y el tenant antes de guardar', async () => {
    const r = await request(app).put('/api/flito/outlook/config')
      .send({ clientId: `  ${GUID.toUpperCase()}  `, tenantId: ' Contoso.OnMicrosoft.com ', ingestaActiva: false });
    expect(r.status).toBe(200);
    expect(h.guardarConfig.mock.calls[0][0]).toEqual({ clientId: GUID, tenantId: 'contoso.onmicrosoft.com', ingestaActiva: false });
  });
});

describe('GET /conexion trae el estado global como booleanos', () => {
  it('con `ver`: `entorno` sin valores (ni id ni tenant) junto a la conexión', async () => {
    h.funciones.add('outlook_ingesta.conexion.ver');
    h.obtenerConexion.mockResolvedValue(null);
    h.estadoEntorno.mockResolvedValue({ configurado: true, entornoCompleto: false, ingestaActiva: true, conectable: false });
    const r = await request(app).get('/api/flito/outlook/conexion');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ conexion: null, entorno: { configurado: true, entornoCompleto: false, ingestaActiva: true, conectable: false } });
    expect(JSON.stringify(r.body)).not.toContain(GUID);
  });
});
