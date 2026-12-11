// Épica #14782 (ADR-0057) — RUTAS de `/api/flito/lotes` con el servicio mockeado: 401/403 por función, 400 de Zod
// (strict, body vacío de anular), `/previsualizar` no escribe, traducción de errores (422 con la previsualización, 409,
// 404), `audit()` sin PII y `logPiiAccess` en `items/buscar` cuando proyecta la placa. El cierre a todo enlace (montaje
// sin `conAlcance`) lo cubre `frontera-enlace.centinela.test.ts` sobre la app real. La lógica, contra Postgres, en
// `flito-lotes.service.test.ts` y `flito-lotes.conciliacion.test.ts`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { testToken } from '../helpers/auth.js';
import { chain } from '../helpers/db.js';

const selectMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn().mockResolvedValue([]) },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
const auditMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
const piiMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: piiMock }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/shared/middleware/frontera-enlace.js', async (orig) => ({
  ...(await orig<typeof import('../../src/shared/middleware/frontera-enlace.js')>()),
  alcanceDe: vi.fn().mockResolvedValue({ enlace: 'ninguno' }),
}));

const servicio = vi.hoisted(() => ({
  previsualizarLote: vi.fn(), generarLote: vi.fn(), listarLotes: vi.fn(), detalleLote: vi.fn(), itemsLote: vi.fn(), anularLote: vi.fn(),
}));
vi.mock('../../src/modules/flito-lotes/flito-lotes.service.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-lotes/flito-lotes.service.js')>()),
  ...servicio,
}));

const { LoteVacioError, LoteCerradoError, LoteNoEncontradoError } = await import('../../src/modules/flito-lotes/flito-lotes.service.js');

const LOTE = '11111111-1111-4111-8111-111111111111';
const T1 = '22222222-2222-4222-8222-222222222222';
const DETALLE = {
  id: LOTE, numero: 7, codigo: 'LT-0007', estado: 'generado', abierto: true, destino: 'entregado', modoSeleccion: 'filtro',
  nSeleccionados: 50, nItems: 42, nAplicados: 0, nPendientes: 42, nCompanias: 3, creadoPor: 'Ana Operaciones',
  creadoEn: '2026-12-09T10:00:00.000Z', venceEn: '2026-12-16T10:00:00.000Z', cerradoEn: null, anuladoPor: null,
  texto: 'LOTE LT-0007 · destino=entregado · n=42',
};

async function app() {
  const a = express();
  a.use(express.json());
  const { default: router } = await import('../../src/modules/flito-lotes/flito-lotes.routes.js');
  a.use('/api/flito/lotes', router);
  return a;
}
const GENERAR = ['tramites.lotes.generar', 'tramites.lotes.ver'];
let cabecera: Record<string, string> = {};
const conFunciones = async (funciones: string[], role: 'admin' | 'auditor' | 'mensajero' = 'auditor') =>
  ({ Authorization: `Bearer ${await testToken({ sub: 7, role, funciones })}` });

beforeEach(async () => {
  vi.clearAllMocks();
  selectMock.mockImplementation(() => chain([{ active: true }]));
  cabecera = await conFunciones(GENERAR);
});

describe('Épica #14782 — rutas de lotes para FLIT 2: autenticación y función', () => {
  it('sin token → 401 y no toca el servicio', async () => {
    const r = await request(await app()).post('/api/flito/lotes/previsualizar').send({ seleccion: { tipo: 'ids', tramiteIds: [T1] } });
    expect(r.status).toBe(401);
    expect(servicio.previsualizarLote).not.toHaveBeenCalled();
  });

  it('quien solo VE lotes (auditor) no genera ni anula: 403', async () => {
    const h = await conFunciones(['tramites.lotes.ver']);
    const a = await app();
    expect((await request(a).post('/api/flito/lotes').set(h).send({ seleccion: { tipo: 'ids', tramiteIds: [T1] } })).status).toBe(403);
    expect((await request(a).post(`/api/flito/lotes/${LOTE}/anular`).set(h).send({})).status).toBe(403);
    expect(servicio.generarLote).not.toHaveBeenCalled();
    expect(servicio.anularLote).not.toHaveBeenCalled();
  });

  it('sin la función de ver → 403 en el listado (un rol sin «Ver lotes»; el auditor sí la trae de partida, R7)', async () => {
    const r = await request(await app()).get('/api/flito/lotes').set(await conFunciones([], 'mensajero'));
    expect(r.status).toBe(403);
    expect(servicio.listarLotes).not.toHaveBeenCalled();
  });
});

describe('Épica #14782 — validación del cuerpo (Zod strict)', () => {
  it.each([
    [{ seleccion: { tipo: 'ids', tramiteIds: [] } }],
    [{ seleccion: { tipo: 'ids', tramiteIds: ['no-uuid'] } }],
    [{ seleccion: { tipo: 'ids', tramiteIds: [T1], extra: 1 } }],
    [{ seleccion: { tipo: 'filtro', filtros: { buscar: 'x'.repeat(201) } } }],
    [{ seleccion: { tipo: 'otro' } }],
    [{ seleccion: { tipo: 'ids', tramiteIds: [T1] }, extra: true }],
  ])('%j → 400', async (body) => {
    const r = await request(await app()).post('/api/flito/lotes').set(cabecera).send(body);
    expect(r.status).toBe(400);
    expect(servicio.generarLote).not.toHaveBeenCalled();
  });

  it('anular exige body vacío: una clave extra → 400', async () => {
    const r = await request(await app()).post(`/api/flito/lotes/${LOTE}/anular`).set(cabecera).send({ motivo: 'x' });
    expect(r.status).toBe(400);
    expect(servicio.anularLote).not.toHaveBeenCalled();
  });
});

describe('Épica #14782 — previsualizar y generar', () => {
  it('/previsualizar no escribe: solo llama a previsualizarLote y no deja audit', async () => {
    servicio.previsualizarLote.mockResolvedValue({ n: 3, k: 2, nCompanias: 1, descartes: { soat_pendiente: 1 } });
    const r = await request(await app()).post('/api/flito/lotes/previsualizar').set(cabecera)
      .send({ seleccion: { tipo: 'ids', tramiteIds: [T1] } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ n: 3, k: 2, nCompanias: 1, descartes: { soat_pendiente: 1 } });
    expect(servicio.generarLote).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('modo filtro: los filtros pasan por el mismo parseo de la bandeja (lote, listosLote, días)', async () => {
    servicio.previsualizarLote.mockResolvedValue({ n: 0, k: 0, nCompanias: 0, descartes: {} });
    await request(await app()).post('/api/flito/lotes/previsualizar').set(cabecera)
      .send({ seleccion: { tipo: 'filtro', filtros: { listosLote: '1', lote: 'sin', asignadoDiasMin: '3', page: '9' } } });
    expect(servicio.previsualizarLote).toHaveBeenCalledWith(
      { tipo: 'filtro', filtros: expect.objectContaining({ listosLote: true, lote: 'sin', asignadoDiasMin: 3 }) },
      expect.objectContaining({ userId: 7, alcance: { enlace: 'ninguno' } }),
    );
  });

  it('filtro de concesión fuera de forma → 400 antes del servicio', async () => {
    const r = await request(await app()).post('/api/flito/lotes').set(cabecera)
      .send({ seleccion: { tipo: 'filtro', filtros: { concesiones: 'abc' } } });
    expect(r.status).toBe(400);
    expect(servicio.generarLote).not.toHaveBeenCalled();
  });

  it('generar → 201 con el detalle y audit SIN PII (código, conteos, destino y modo)', async () => {
    servicio.generarLote.mockResolvedValue(DETALLE);
    const r = await request(await app()).post('/api/flito/lotes').set(cabecera)
      .send({ seleccion: { tipo: 'filtro', filtros: { buscar: 'ABC123' } } });
    expect(r.status).toBe(201);
    expect(r.body.codigo).toBe('LT-0007');
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), {
      action: 'create', resource: 'flito_lote_entrega', resourceId: LOTE,
      detail: 'LT-0007 generado: 42 de 50 trámites, 3 compañías, destino entregado, selección filtro',
    });
    expect(JSON.stringify(auditMock.mock.calls[0]![1])).not.toContain('ABC123');
  });

  it('k = 0 → 422 con la previsualización (desglose de descartes) y sin audit', async () => {
    servicio.generarLote.mockRejectedValue(new LoteVacioError({ n: 2, k: 0, nCompanias: 0, descartes: { no_flit2: 2 } }));
    const r = await request(await app()).post('/api/flito/lotes').set(cabecera).send({ seleccion: { tipo: 'ids', tramiteIds: [T1] } });
    expect(r.status).toBe(422);
    expect(r.body.previsualizacion).toEqual({ n: 2, k: 0, nCompanias: 0, descartes: { no_flit2: 2 } });
    expect(auditMock).not.toHaveBeenCalled();
  });
});

describe('Épica #14782 — lectura', () => {
  it('GET / valida el estado de la query y pagina', async () => {
    servicio.listarLotes.mockResolvedValue({ items: [], total: 0, page: 2, pageSize: 10 });
    const a = await app();
    expect((await request(a).get('/api/flito/lotes?estado=generado,parcial&page=2&pageSize=10').set(cabecera)).status).toBe(200);
    expect(servicio.listarLotes).toHaveBeenCalledWith({ estados: ['generado', 'parcial'], page: 2, pageSize: 10 });
    expect((await request(a).get('/api/flito/lotes?estado=inventado').set(cabecera)).status).toBe(400);
  });

  it('GET /:loteId: uuid inválido → 404 sin consultar; inexistente → el mismo 404', async () => {
    const a = await app();
    expect((await request(a).get('/api/flito/lotes/no-es-uuid').set(cabecera)).status).toBe(404);
    expect(servicio.detalleLote).not.toHaveBeenCalled();
    servicio.detalleLote.mockResolvedValue(null);
    const r = await request(a).get(`/api/flito/lotes/${LOTE}`).set(cabecera);
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: 'El lote no existe' });
  });

  it('items/buscar con filas → rastro PII de la placa; sin filas → sin rastro; lote ajeno → 404', async () => {
    const a = await app();
    servicio.itemsLote.mockResolvedValue({ items: [{ tramiteId: T1, placa: 'ABC123' }], total: 1, page: 1, pageSize: 50 });
    const r = await request(a).post(`/api/flito/lotes/${LOTE}/items/buscar`).set(cabecera).send({});
    expect(r.status).toBe(200);
    expect(servicio.itemsLote).toHaveBeenCalledWith(LOTE, { resultado: ['pendiente'], page: 1, pageSize: 50 });
    expect(piiMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      resourceTipo: 'flito_lotes_items', accion: 'read', camposAccedidos: ['placa'],
    }));
    piiMock.mockClear();
    servicio.itemsLote.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
    await request(a).post(`/api/flito/lotes/${LOTE}/items/buscar`).set(cabecera).send({ resultado: ['aplicado', 'retirado'] });
    expect(piiMock).not.toHaveBeenCalled();
    servicio.itemsLote.mockResolvedValue(null);
    expect((await request(a).post(`/api/flito/lotes/${LOTE}/items/buscar`).set(cabecera).send({})).status).toBe(404);
    expect((await request(a).post(`/api/flito/lotes/${LOTE}/items/buscar`).set(cabecera).send({ resultado: ['otro'] })).status).toBe(400);
  });
});

describe('Épica #14782 (R2) — anular lote', () => {
  it('abierto → 200 con el lote anulado y audit sin PII', async () => {
    servicio.anularLote.mockResolvedValue({ lote: { ...DETALLE, estado: 'anulado', abierto: false }, liberados: 4 });
    const r = await request(await app()).post(`/api/flito/lotes/${LOTE}/anular`).set(cabecera).send({});
    expect(r.status).toBe(200);
    expect(r.body.estado).toBe('anulado');
    expect(servicio.anularLote).toHaveBeenCalledWith(LOTE, { userId: 7 });
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), {
      action: 'update', resource: 'flito_lote_entrega', resourceId: LOTE, detail: 'LT-0007 anulado: 4 pendientes liberados',
    });
  });

  it('cerrado → 409; inexistente → 404; uuid inválido → 404 sin llamar al servicio', async () => {
    const a = await app();
    servicio.anularLote.mockRejectedValueOnce(new LoteCerradoError());
    expect((await request(a).post(`/api/flito/lotes/${LOTE}/anular`).set(cabecera).send({})).status).toBe(409);
    servicio.anularLote.mockRejectedValueOnce(new LoteNoEncontradoError());
    expect((await request(a).post(`/api/flito/lotes/${LOTE}/anular`).set(cabecera).send({})).status).toBe(404);
    servicio.anularLote.mockClear();
    expect((await request(a).post('/api/flito/lotes/x/anular').set(cabecera).send({})).status).toBe(404);
    expect(servicio.anularLote).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });
});

// QA C7 (Épica #14782, ADR-0057): la compuerta se retiró entera con «Entregar». Sobre la app REAL (`createApp()`), con
// token de admin (que antes las tenía todas), sus tres rutas ya no existen: 404, no 403 ni 500.
describe('Épica #14782 — lo retirado de la compuerta responde 404 en la app real', () => {
  it.each([
    ['GET', '/api/flito/compuerta'],
    ['GET', `/api/flito/compuerta/${T1}`],
    ['POST', `/api/flito/compuerta/${T1}/entregar`],
  ])('%s %s → 404', async (metodo, ruta) => {
    const { createApp } = await import('../../src/app.js');
    const real = createApp();
    const token = { Authorization: `Bearer ${await testToken({ sub: 1, role: 'admin' })}` };
    const r = metodo === 'GET'
      ? await request(real).get(ruta).set(token)
      : await request(real).post(ruta).set(token).send({});
    expect(r.status).toBe(404);
  }, 30_000);

  it('control: con el mismo token, la ruta viva que la reemplaza (`GET /api/flito/lotes`) NO es 404', async () => {
    servicio.listarLotes.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
    const { createApp } = await import('../../src/app.js');
    const r = await request(createApp()).get('/api/flito/lotes').set({ Authorization: `Bearer ${await testToken({ sub: 1, role: 'admin' })}` });
    expect(r.status).toBe(200);
    expect(servicio.listarLotes).toHaveBeenCalled();
  }, 30_000);
});
