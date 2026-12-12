// Épica #14911 (ADR-0061, PR b) — rutas de `/api/flito/informes` sobre `createApp()` con los servicios sustituidos:
// 401 sin sesión · 403 por operación · 400 por params y `.strict()` · 409 versión (cuerpo N5) y modelo con
// programaciones (D-b13) · 422 · 429 del limitador de generar/editar · `Cache-Control: no-store` · cabeceras del PDF.
import { Readable } from 'node:stream';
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
  clientes: vi.fn(), modelos: vi.fn(), crear: vi.fn(), actualizar: vi.fn(), borrar: vi.fn(), buscar: vi.fn(), generar: vi.fn(),
  obtener: vi.fn(), pdf: vi.fn(), editar: vi.fn(), confirmar: vi.fn(),
}));
vi.mock('../../src/modules/flito-informes/flito-informes.modelos.service.js', async (orig) => ({
  ...(await orig<object>()), listarModelos: s.modelos, crearModelo: s.crear, actualizarModelo: s.actualizar, borrarModelo: s.borrar,
}));
vi.mock('../../src/modules/flito-informes/flito-informes.service.js', async (orig) => ({
  ...(await orig<object>()), listarClientesInforme: s.clientes, buscarInformes: s.buscar, obtenerInforme: s.obtener, streamPdf: s.pdf,
  editarHallazgos: s.editar, confirmarInforme: s.confirmar,
}));
vi.mock('../../src/modules/flito-informes/flito-informes.generar.service.js', async (orig) => ({ ...(await orig<object>()), generarInforme: s.generar }));

const E = await import('../../src/modules/flito-informes/flito-informes.errors.js');
const { RENDERS_POR_VENTANA } = await import('../../src/modules/flito-informes/flito-informes.limitador.js');
const { createApp } = await import('../../src/app.js');
const app = createApp();

const BASE = '/api/flito/informes';
const ID = '5b0e8f3c-1d2a-4f6b-8c9d-0e1f2a3b4c5d';
const VER = 'informes.informe.ver';
const GENERAR = 'informes.informe.generar';
const MOD_VER = 'informes.modelos.ver';
const MOD_GESTIONAR = 'informes.modelos.gestionar';
const MODELO = { nombre: 'Mensual', secciones: ['kpis'], indicadores: ['creados'], requiereRevision: true, permiteProgramacion: false };
const GENERAR_BODY = { companiaId: 42, modeloId: ID, desde: '2026-11-01', hasta: '2026-11-30' };
const BUSCAR = { pagina: 1, tamano: 25 };

let todo: string;
let soloVer: string;
let sinNada: string;
let sub = 9100;
const tokenTodo = () => testToken({ role: 'admin', sub: ++sub, funciones: [VER, GENERAR, MOD_VER, MOD_GESTIONAR] });

beforeEach(async () => {
  for (const f of Object.values(s)) f.mockReset();
  s.clientes.mockResolvedValue({ clientes: [] });
  s.modelos.mockResolvedValue({ modelos: [] });
  s.crear.mockResolvedValue({ id: ID });
  s.buscar.mockResolvedValue({ items: [], total: 0, pagina: 1, tamano: 25, porRevisar: 0 });
  s.generar.mockResolvedValue({ id: ID });
  s.obtener.mockResolvedValue({ id: ID });
  s.editar.mockResolvedValue({ id: ID });
  s.confirmar.mockResolvedValue({ id: ID });
  todo = await tokenTodo();
  soloVer = await testToken({ role: 'compliance', sub: 9001, funciones: [VER, MOD_VER] });
  sinNada = await testToken({ role: 'transito', sub: 9002 });
});

const con = (t: string) => ({
  get: (r: string) => request(app).get(`${BASE}${r}`).set('Authorization', `Bearer ${t}`),
  post: (r: string, b: object = {}) => request(app).post(`${BASE}${r}`).set('Authorization', `Bearer ${t}`).send(b),
  put: (r: string, b: object) => request(app).put(`${BASE}${r}`).set('Authorization', `Bearer ${t}`).send(b),
  del: (r: string) => request(app).delete(`${BASE}${r}`).set('Authorization', `Bearer ${t}`),
});

describe('guardas', () => {
  it('sin sesión → 401 en todas, sin llamar a los servicios', async () => {
    expect((await request(app).get(`${BASE}/clientes`)).status).toBe(401);
    expect((await request(app).get(`${BASE}/modelos`)).status).toBe(401);
    expect((await request(app).post(`${BASE}/informes`).send(GENERAR_BODY)).status).toBe(401);
    expect((await request(app).get(`${BASE}/informes/${ID}/pdf`)).status).toBe(401);
    expect(s.generar).not.toHaveBeenCalled();
  });
  it('sin operaciones → 403 en lecturas y escrituras', async () => {
    const c = con(sinNada);
    expect((await c.get('/clientes')).status).toBe(403);
    expect((await c.get('/modelos')).status).toBe(403);
    expect((await c.post('/informes/buscar', BUSCAR)).status).toBe(403);
    expect((await c.get(`/informes/${ID}`)).status).toBe(403);
    expect((await c.get(`/informes/${ID}/pdf`)).status).toBe(403);
  });
  it('con solo `ver` (+ `modelos.ver` de apoyo): lee, pero no genera, edita, confirma ni gestiona modelos', async () => {
    const c = con(soloVer);
    expect((await c.get('/clientes')).status).toBe(200);
    expect((await c.get('/modelos')).status).toBe(200);
    expect((await c.post('/informes/buscar', BUSCAR)).status).toBe(200);
    expect((await c.post('/informes', GENERAR_BODY)).status).toBe(403);
    expect((await c.put(`/informes/${ID}/hallazgos`, { version: 1, hallazgos: '' })).status).toBe(403);
    expect((await c.post(`/informes/${ID}/confirmar`)).status).toBe(403);
    expect((await c.post('/modelos', MODELO)).status).toBe(403);
    expect((await c.del(`/modelos/${ID}`)).status).toBe(403);
    expect(s.generar).not.toHaveBeenCalled();
  });
  it('todas las respuestas llevan `Cache-Control: no-store`', async () => {
    expect((await con(todo).get('/modelos')).headers['cache-control']).toBe('no-store');
  });
});

describe('400', () => {
  it('id que no es uuid', async () => {
    expect((await con(todo).get('/informes/123')).status).toBe(400);
    expect(s.obtener).not.toHaveBeenCalled();
  });
  it('`.strict()`: un campo de más en generar o buscar', async () => {
    expect((await con(todo).post('/informes', { ...GENERAR_BODY, cedula: '1' })).status).toBe(400);
    expect((await con(todo).post('/informes/buscar', { ...BUSCAR, placa: 'ABC123' })).status).toBe(400);
  });
  it('modelo con KPIs sin indicadores → 400 con el campo', async () => {
    const r = await con(todo).post('/modelos', { ...MODELO, indicadores: [] });
    expect(r.status).toBe(400);
    expect(r.body.campos).toEqual(['indicadores']);
  });
  it('hallazgos de más de 4 000 caracteres', async () => {
    expect((await con(todo).put(`/informes/${ID}/hallazgos`, { version: 1, hallazgos: 'x'.repeat(4001) })).status).toBe(400);
  });
});

describe('traducción de errores', () => {
  it('409 `VERSION_DESACTUALIZADA` con versión, quién y cuándo (N5)', async () => {
    const cuerpo = { error: 'VERSION_DESACTUALIZADA', version: 3, estado: 'generado', actualizadoPor: { id: 9, nombre: 'Beto' }, actualizadoEn: '2026-12-02T08:00:00.000Z' } as const;
    s.editar.mockRejectedValue(new E.ConflictoInformeError(cuerpo));
    const r = await con(todo).put(`/informes/${ID}/hallazgos`, { version: 2, hallazgos: 'x' });
    expect([r.status, r.body]).toEqual([409, cuerpo]);
  });
  it('409 `MODELO_CON_PROGRAMACIONES` con el conteo (D-b13)', async () => {
    s.actualizar.mockRejectedValue(new E.ModeloConProgramacionesError(2));
    const r = await con(todo).put(`/modelos/${ID}`, MODELO);
    expect([r.status, r.body]).toEqual([409, { error: 'MODELO_CON_PROGRAMACIONES', programaciones: 2 }]);
  });
  it('409 `MODELO_NOMBRE_DUPLICADO`', async () => {
    s.crear.mockRejectedValue(new E.NombreModeloDuplicadoError());
    expect((await con(todo).post('/modelos', MODELO)).body).toEqual({ error: 'MODELO_NOMBRE_DUPLICADO' });
  });
  it.each([
    [new E.ClienteSinDatosFiscalesError(), 422, 'CLIENTE_SIN_DATOS_FISCALES'],
    [new E.InformeSinDatosError(), 422, 'INFORME_SIN_DATOS'],
    [new E.ModeloNoEncontradoError(), 404, 'MODELO_NO_ENCONTRADO'],
    [new E.ClienteNoEncontradoError(), 404, 'CLIENTE_NO_ENCONTRADO'],
  ])('generar: %s → %s', async (err, status, codigo) => {
    s.generar.mockRejectedValue(err);
    const r = await con(await tokenTodo()).post('/informes', GENERAR_BODY);
    expect([r.status, r.body.error]).toEqual([status, codigo]);
  });
  it('render ocupado o fallido → 503 `no_disponible`, sin el mensaje interno', async () => {
    s.generar.mockRejectedValue(new E.RenderFallidoError({ cause: new Error('chromium crashed /tmp/x') }));
    const r = await con(await tokenTodo()).post('/informes', GENERAR_BODY);
    expect([r.status, r.body.motivo]).toEqual([503, 'no_disponible']);
    expect(JSON.stringify(r.body)).not.toContain('chromium');
  });
  it('generar pasa el usuario, origen manual y el día de Bogotá; responde 201', async () => {
    const r = await con(todo).post('/informes', GENERAR_BODY);
    expect(r.status).toBe(201);
    expect(s.generar).toHaveBeenCalledWith(expect.objectContaining({ ...GENERAR_BODY, origen: 'manual', usuarioId: sub, hoy: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }));
  });
});

describe('PDF', () => {
  it('`application/pdf`, `inline` y nombre opaco', async () => {
    s.pdf.mockResolvedValue({ stream: Readable.from([Buffer.from('%PDF-1.7')]), nombreArchivo: `informe-${ID}.pdf` });
    const r = await con(todo).get(`/informes/${ID}/pdf`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toBe(`inline; filename="informe-${ID}.pdf"`);
  });
  it('sin PDF → 404 `PDF_NO_DISPONIBLE`', async () => {
    s.pdf.mockRejectedValue(new E.PdfNoDisponibleError());
    expect((await con(todo).get(`/informes/${ID}/pdf`)).body).toEqual({ error: 'PDF_NO_DISPONIBLE' });
  });
});

describe('limitador (generar + editar)', () => {
  it(`tras ${RENDERS_POR_VENTANA} renders el mismo usuario recibe 429; otro usuario no`, async () => {
    const t = await tokenTodo();
    for (let i = 0; i < RENDERS_POR_VENTANA; i++) {
      const r = i % 2 ? await con(t).put(`/informes/${ID}/hallazgos`, { version: 1, hallazgos: 'x' }) : await con(t).post('/informes', GENERAR_BODY);
      expect(r.status).toBeLessThan(429);
    }
    expect((await con(t).post('/informes', GENERAR_BODY)).status).toBe(429);
    expect((await con(await tokenTodo()).post('/informes', GENERAR_BODY)).status).toBe(201);
  });
});

describe('(c1) hallazgos con envío en curso', () => {
  it('PUT …/hallazgos con un envío pendiente → 409 `ENVIO_EN_CURSO`', async () => {
    s.editar.mockRejectedValue(new E.EnvioEnCursoError());
    const r = await con(todo).put(`/informes/${ID}/hallazgos`, { version: 2, hallazgos: 'x' });
    expect([r.status, r.body]).toEqual([409, { error: 'ENVIO_EN_CURSO' }]);
  });
});
