// Épica #14911 (ADR-0061, PR c1) — rutas de (c) sobre `createApp()` con los servicios sustituidos: 401/403 por
// operación, 400 `.strict()` (correos solo en el body), 202/201/204, 404/409/422/503 con su código, 429 del limitador de
// enviar, `Cache-Control: no-store`, `logPiiAccess` en las dos lecturas con direcciones y ninguna dirección en el log.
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
const s = vi.hoisted(() => ({
  leer: vi.fn(), enviar: vi.fn(), buscar: vi.fn(), obtener: vi.fn(), crear: vi.fn(), actualizar: vi.fn(), borrar: vi.fn(),
  pii: vi.fn(), logs: [] as unknown[],
}));
vi.mock('../../src/shared/logger.js', async (orig) => {
  const real = await orig<typeof import('../../src/shared/logger.js')>();
  const anotar = (...a: unknown[]) => { s.logs.push(a); };
  const cap: Record<string, unknown> = { info: anotar, warn: anotar, error: anotar, debug: anotar, trace: anotar, fatal: anotar };
  cap.child = () => cap;
  return { ...real, loggerFor: () => cap };
});
vi.mock('../../src/shared/pii-audit.js', async (orig) => ({ ...(await orig<object>()), logPiiAccess: s.pii }));
vi.mock('../../src/modules/flito-informes/flito-informes.envio.service.js', async (orig) => ({
  ...(await orig<object>()), leerEnvio: s.leer, enviarInforme: s.enviar,
}));
vi.mock('../../src/modules/flito-informes/flito-informes.programaciones.service.js', async (orig) => ({
  ...(await orig<object>()), buscarProgramaciones: s.buscar, obtenerProgramacion: s.obtener, crearProgramacion: s.crear,
  actualizarProgramacion: s.actualizar, borrarProgramacion: s.borrar,
}));

const E = await import('../../src/modules/flito-informes/flito-informes.errors.js');
const { ENVIOS_POR_VENTANA } = await import('../../src/modules/flito-informes/flito-informes.limitador.js');
const { createApp } = await import('../../src/app.js');
const app = createApp();

const BASE = '/api/flito/informes';
const ID = '5b0e8f3c-1d2a-4f6b-8c9d-0e1f2a3b4c5d';
const MOD = '0d6f5d8e-4c39-4a1b-9a63-3c2bb7b0d001';
const ENVIAR = 'informes.informe.enviar';
const PROGRAMAR = 'informes.programaciones.gestionar';
const ENVIO_BODY = { version: 2, para: ['A@Cliente.co '], cc: ['b@cliente.co'], asunto: 'Informe', cuerpo: 'Hola' };
const PROG_BODY = {
  companiaId: 42, modeloId: MOD, frecuencia: 'mensual', diaDelMes: 5, hora: 7, activa: true, para: ['a@cliente.co'], cc: [],
  asunto: 'Informe {cliente}', cuerpo: 'Hola',
};
const RESUMEN = { estado: 'pendiente', destinatarios: 2, version: 2, intentos: 0, proximoIntentoEn: null, errorCodigo: null, actualizadoEn: 'x' };

let sub = 9300;
let todo: string;
let soloVer: string;
const tokenCon = (funciones: string[]) => testToken({ role: 'compliance', sub: ++sub, funciones });

beforeEach(async () => {
  for (const f of [s.leer, s.enviar, s.buscar, s.obtener, s.crear, s.actualizar, s.borrar, s.pii]) f.mockReset();
  s.leer.mockResolvedValue({ detalle: { enCurso: false, ultimo: null, propuesta: { para: ['a@cliente.co'], cc: [], asunto: 'A', cuerpo: 'C', fuente: 'plantilla' } }, companiaId: 42 });
  s.enviar.mockResolvedValue(RESUMEN);
  s.buscar.mockResolvedValue({ items: [], total: 0, pagina: 1, tamano: 25, requierenAtencion: 0 });
  s.obtener.mockResolvedValue({ programacion: { id: ID, para: ['a@cliente.co'] }, companiaId: 42 });
  s.crear.mockResolvedValue({ id: ID });
  s.actualizar.mockResolvedValue({ id: ID });
  s.borrar.mockResolvedValue(undefined);
  s.pii.mockResolvedValue(undefined);
  todo = await tokenCon([ENVIAR, PROGRAMAR, 'informes.informe.ver']);
  soloVer = await testToken({ role: 'compliance', sub: 9001, funciones: ['informes.informe.ver', 'informes.modelos.ver'] });
});

const con = (t: string) => ({
  get: (r: string) => request(app).get(`${BASE}${r}`).set('Authorization', `Bearer ${t}`),
  post: (r: string, b: object = {}) => request(app).post(`${BASE}${r}`).set('Authorization', `Bearer ${t}`).send(b),
  put: (r: string, b: object) => request(app).put(`${BASE}${r}`).set('Authorization', `Bearer ${t}`).send(b),
  del: (r: string) => request(app).delete(`${BASE}${r}`).set('Authorization', `Bearer ${t}`),
});

describe('guardas', () => {
  it('sin sesión → 401 en las siete', async () => {
    const r = [
      await request(app).get(`${BASE}/informes/${ID}/envio`), await request(app).post(`${BASE}/informes/${ID}/enviar`).send(ENVIO_BODY),
      await request(app).post(`${BASE}/programaciones/buscar`).send({ pagina: 1, tamano: 25 }), await request(app).get(`${BASE}/programaciones/${ID}`),
      await request(app).post(`${BASE}/programaciones`).send(PROG_BODY), await request(app).put(`${BASE}/programaciones/${ID}`).send(PROG_BODY),
      await request(app).delete(`${BASE}/programaciones/${ID}`),
    ];
    expect(r.map((x) => x.status)).toEqual([401, 401, 401, 401, 401, 401, 401]);
    expect(s.enviar).not.toHaveBeenCalled();
  });
  it('con solo `informe.ver` → 403 en enviar y en programaciones', async () => {
    const c = con(soloVer);
    expect((await c.get(`/informes/${ID}/envio`)).status).toBe(403);
    expect((await c.post(`/informes/${ID}/enviar`, ENVIO_BODY)).status).toBe(403);
    expect((await c.post('/programaciones/buscar', { pagina: 1, tamano: 25 })).status).toBe(403);
    expect((await c.del(`/programaciones/${ID}`)).status).toBe(403);
  });
  it('`enviar` no basta para programar y `programar` no basta para enviar', async () => {
    const soloEnviar = con(await tokenCon([ENVIAR]));
    expect((await soloEnviar.post('/programaciones', PROG_BODY)).status).toBe(403);
    const soloProgramar = con(await tokenCon([PROGRAMAR]));
    expect((await soloProgramar.post(`/informes/${ID}/enviar`, ENVIO_BODY)).status).toBe(403);
  });
});

describe('envío', () => {
  it('GET …/envio → 200 `no-store` y registra la lectura PII de `para`/`cc` con la compañía', async () => {
    const r = await con(todo).get(`/informes/${ID}/envio`);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(s.pii).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      resourceTipo: 'flito_informe_envio', resourceId: 42, accion: 'read', camposAccedidos: ['para', 'cc'],
    }));
  });
  it('GET …/envio de un informe inexistente → 404 sin registro PII', async () => {
    s.leer.mockRejectedValue(new E.InformeNoEncontradoError());
    const r = await con(todo).get(`/informes/${ID}/envio`);
    expect([r.status, r.body]).toEqual([404, { error: 'INFORME_NO_ENCONTRADO' }]);
    expect(s.pii).not.toHaveBeenCalled();
  });
  it('POST …/enviar → 202 `{ envio }` con los correos normalizados', async () => {
    const r = await con(todo).post(`/informes/${ID}/enviar`, ENVIO_BODY);
    expect([r.status, r.body]).toEqual([202, { envio: RESUMEN }]);
    expect(s.enviar.mock.calls[0]![1]).toMatchObject({ para: ['a@cliente.co'], cc: ['b@cliente.co'] });
  });
  it.each([
    ['campo extra', { ...ENVIO_BODY, bcc: ['x@y.co'] }],
    ['correo inválido', { ...ENVIO_BODY, para: ['no-es-correo'] }],
    ['asunto con salto de línea', { ...ENVIO_BODY, asunto: 'a\r\nBcc: x@y.co' }],
    ['sin destinatarios', { ...ENVIO_BODY, para: [] }],
  ])('400 por %s, solo con el nombre del campo (nunca el valor)', async (_t, body) => {
    const r = await con(todo).post(`/informes/${ID}/enviar`, body);
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/x@y\.co|no-es-correo/);
    expect(s.enviar).not.toHaveBeenCalled();
  });
  it('id inválido → 400', async () => {
    expect((await con(todo).post('/informes/no-uuid/enviar', ENVIO_BODY)).status).toBe(400);
  });
  it.each([
    [new E.EnvioEnCursoError(), 409, { error: 'ENVIO_EN_CURSO' }],
    [new E.CorreoNoDisponibleError(), 503, { error: 'CORREO_NO_DISPONIBLE' }],
    [new E.CorreoSinRemitenteError(), 503, { error: 'CORREO_SIN_REMITENTE' }],
    [new E.PdfNoDisponibleError(), 404, { error: 'PDF_NO_DISPONIBLE' }],
  ])('%s → %i', async (err, status, body) => {
    s.enviar.mockRejectedValue(err);
    const r = await con(todo).post(`/informes/${ID}/enviar`, ENVIO_BODY);
    expect([r.status, r.body]).toEqual([status, body]);
  });
  it('409 `ESTADO_INVALIDO` con el cuerpo N5', async () => {
    s.enviar.mockRejectedValue(new E.ConflictoInformeError({
      error: 'ESTADO_INVALIDO', version: 2, estado: 'por_revisar', actualizadoPor: null, actualizadoEn: '2026-12-11T00:00:00.000Z',
    }));
    const r = await con(todo).post(`/informes/${ID}/enviar`, ENVIO_BODY);
    expect([r.status, r.body.error, r.body.estado]).toEqual([409, 'ESTADO_INVALIDO', 'por_revisar']);
  });
  it('ningún correo, asunto ni cuerpo llega al log (body nunca se loguea)', async () => {
    s.logs.length = 0;
    s.enviar.mockRejectedValue(new Error('fallo interno'));
    const r = await con(todo).post(`/informes/${ID}/enviar`, { ...ENVIO_BODY, asunto: 'AsuntoSecreto', cuerpo: 'CuerpoSecreto' });
    expect(r.status).toBe(500);
    expect(s.logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(s.logs)).not.toMatch(/cliente\.co|AsuntoSecreto|CuerpoSecreto/i);
    expect(JSON.stringify(r.body)).not.toMatch(/fallo interno|AsuntoSecreto/);
  });
  it('429 tras agotar el limitador de enviar (por usuario)', async () => {
    const c = con(await tokenCon([ENVIAR]));
    for (let i = 0; i < ENVIOS_POR_VENTANA; i++) expect((await c.post(`/informes/${ID}/enviar`, ENVIO_BODY)).status).toBe(202);
    expect((await c.post(`/informes/${ID}/enviar`, ENVIO_BODY)).status).toBe(429);
  });
});

describe('programaciones', () => {
  it('buscar → 200 sin registro PII (el resumen no lleva direcciones)', async () => {
    const r = await con(todo).post('/programaciones/buscar', { companiaId: 42, pagina: 1, tamano: 25 });
    expect([r.status, r.body.requierenAtencion]).toEqual([200, 0]);
    expect(s.pii).not.toHaveBeenCalled();
  });
  it('buscar con un correo como filtro → 400 (`.strict()`)', async () => {
    expect((await con(todo).post('/programaciones/buscar', { pagina: 1, tamano: 25, para: 'a@cliente.co' })).status).toBe(400);
  });
  it('GET /programaciones/:id → 200 con registro PII; 404 sin registro', async () => {
    expect((await con(todo).get(`/programaciones/${ID}`)).status).toBe(200);
    expect(s.pii).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      resourceTipo: 'flito_informe_programacion', resourceId: 42, camposAccedidos: ['para', 'cc'],
    }));
    s.pii.mockClear();
    s.obtener.mockRejectedValue(new E.ProgramacionNoEncontradaError());
    const r = await con(todo).get(`/programaciones/${ID}`);
    expect([r.status, r.body]).toEqual([404, { error: 'PROGRAMACION_NO_ENCONTRADA' }]);
    expect(s.pii).not.toHaveBeenCalled();
  });
  it('POST → 201; PUT → 200 (sin `companiaId`); DELETE → 204', async () => {
    expect((await con(todo).post('/programaciones', PROG_BODY)).status).toBe(201);
    const { companiaId: _c, ...sinCompania } = PROG_BODY;
    expect((await con(todo).put(`/programaciones/${ID}`, sinCompania)).status).toBe(200);
    expect((await con(todo).put(`/programaciones/${ID}`, PROG_BODY)).status).toBe(400);
    expect((await con(todo).del(`/programaciones/${ID}`)).status).toBe(204);
  });
  it('diaria con día del mes → 400', async () => {
    expect((await con(todo).post('/programaciones', { ...PROG_BODY, frecuencia: 'diaria', diaDelMes: 5 })).status).toBe(400);
  });
  it.each([
    [new E.ProgramacionDuplicadaError(), 409, 'PROGRAMACION_DUPLICADA'],
    [new E.ClienteSinDatosFiscalesError(), 422, 'CLIENTE_SIN_DATOS_FISCALES'],
    [new E.ModeloNoProgramableError(), 422, 'MODELO_NO_PROGRAMABLE'],
    [new E.ModeloNoEncontradoError(), 404, 'MODELO_NO_ENCONTRADO'],
    [new E.ClienteNoEncontradoError(), 404, 'CLIENTE_NO_ENCONTRADO'],
  ])('POST %s → %i', async (err, status, error) => {
    s.crear.mockRejectedValue(err);
    const r = await con(todo).post('/programaciones', PROG_BODY);
    expect([r.status, r.body]).toEqual([status, { error }]);
  });
});
