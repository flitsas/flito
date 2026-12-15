// Épica #15055, B2 (ADR-0064) — Rutas del muro de la cuenta (`/api/flito/logistica/recogida/muro/*`): guardas por enlace y
// función, defectos y 400 de forma, `PLACA_REQUERIDA`, errores del servicio → HTTP con el cuerpo `ErrorMuroDto`,
// `no-store`, y un `audit()` por escritura sin placa ni nombres. El servicio va simulado.
import 'express-async-errors';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { CODIGOS_ERROR_MURO, type FilaMuroCuentaDto } from '@operaciones/shared-types';
import { chain } from '../helpers/db.js';
import { conAlcance } from '../helpers/frontera.js';
import { testToken } from '../helpers/auth.js';

const selectMock = vi.fn().mockImplementation(() => chain([]));
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, selectDistinct: selectMock, insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
const svc = vi.hoisted(() => ({ muroCuenta: vi.fn(), agregarACuenta: vi.fn(), quitarDeCuenta: vi.fn() }));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.muro.js', () => svc);

const { default: recogidaRoutes } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.routes.js');
const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');
const { audit } = await import('../../src/shared/middleware/audit.js');
const errores = await import('../../src/modules/flito-logistica/flito-logistica-recogida.errors.js');

const BASE = '/api/flito/logistica/recogida/muro';
const ID = '15055000-0000-4000-8000-0000000000aa';
const PROV = '15055000-0000-4000-8000-000000000001';
const VER = 'logistica.recogida.ver';
const OPERAR = 'logistica.recogida.operar';
const FILA: FilaMuroCuentaDto = {
  tramiteId: ID, idFlit: '900001', placa: 'ABC123', tipoTramite: 'Traspaso', estadoFlit: 'entregado', fechaEstado: '2026-12-01T15:00:00.000Z',
  companiaId: 5, companiaNombre: 'Compañía Demo', logistica: 'apagada',
  enCuenta: { entra: true, via: 'agregada', agregadaEn: '2026-12-15T15:00:00.000Z', agregadaPorNombre: 'Operador Demo' },
};
const MURO = {
  generadoEn: '2026-12-15T15:00:00.000Z', ventana: null, cifras: { todos: 1, entregados: 1, aprobados: 0, noEntran: 0, yaEntran: 1 },
  filas: [FILA], total: 1, pagina: 1, porPagina: 50,
};

const app = express();
app.use(express.json());
app.use('/api/flito/logistica/recogida', conAlcance('logistica', recogidaRoutes));
app.use(errorHandler);

type Opts = Record<string, unknown>;
const ADMIN: Opts = { role: 'admin', sub: 1, funciones: [VER, OPERAR] };
const PROVEEDOR: Opts = { role: 'proveedor_x', sub: 77, tipoEnlace: 'proveedor', flitoProveedorId: PROV, funciones: [VER, OPERAR] };
const COMPANIA: Opts = { role: 'cliente', sub: 88, tipoEnlace: 'compania', funciones: [VER, OPERAR] };
const SOLO_VER: Opts = { role: 'consulta_x', sub: 99, funciones: [VER] };

async function post(ruta: string, cuerpo: object, quien: Opts = ADMIN) {
  return request(app).post(`${BASE}${ruta}`).set('Authorization', `Bearer ${await testToken(quien as never)}`).send(cuerpo);
}

const RUTAS: Array<[string, object]> = [['/buscar', {}], ['/agregar', { placa: 'ABC123' }], ['/quitar', { tramiteId: ID }]];

beforeEach(() => {
  vi.clearAllMocks();
  svc.muroCuenta.mockResolvedValue(MURO);
  svc.agregarACuenta.mockResolvedValue({ resultado: 'agregada', fila: FILA });
  svc.quitarDeCuenta.mockResolvedValue({ fila: FILA });
});

describe('Épica #15055 B2 — muro: guardas', () => {
  it.each(RUTAS)('POST %s: sin token, 401; el proveedor y la compañía, 403 aunque tengan la función', async (ruta, cuerpo) => {
    expect((await request(app).post(`${BASE}${ruta}`).send(cuerpo)).status).toBe(401);
    expect((await post(ruta, cuerpo, PROVEEDOR)).status).toBe(403);
    expect((await post(ruta, cuerpo, COMPANIA)).status).toBe(403);
    for (const f of Object.values(svc)) expect(f).not.toHaveBeenCalled();
  });

  it('con solo `logistica.recogida.ver` se busca, pero no se agrega ni se quita', async () => {
    expect((await post('/buscar', {}, SOLO_VER)).status).toBe(200);
    expect((await post('/agregar', { placa: 'ABC123' }, SOLO_VER)).status).toBe(403);
    expect((await post('/quitar', { tramiteId: ID }, SOLO_VER)).status).toBe(403);
  });
});

describe('Épica #15055 B2 — `POST /muro/buscar`', () => {
  it('sin cuerpo útil usa los defectos, responde `no-store` y no audita', async () => {
    const r = await post('/buscar', {});
    expect([r.status, r.body, r.headers['cache-control']]).toEqual([200, MURO, 'no-store']);
    expect(svc.muroCuenta).toHaveBeenCalledWith(
      { filtro: 'todos', ventanaDias: 30, pagina: 1 },
      { puedeVerViajes: true },
    );
    expect(audit).not.toHaveBeenCalled();
  });

  it('normaliza la placa y pasa los filtros', async () => {
    await post('/buscar', { filtro: 'no_entran', ventanaDias: 90, placa: ' abc123 ', pagina: 2 });
    expect(svc.muroCuenta).toHaveBeenCalledWith(
      { filtro: 'no_entran', ventanaDias: 90, placa: 'ABC123', pagina: 2 },
      { puedeVerViajes: true },
    );
  });

  it.each([
    ['filtro desconocido', { filtro: 'otros' }, 'filtro'], ['ventana fuera de 30/60/90', { ventanaDias: 45 }, 'ventanaDias'],
    ['página 0', { pagina: 0 }, 'pagina'], ['placa vacía', { placa: '  ' }, 'placa'], ['placa con guion', { placa: 'ABC-123' }, 'placa'],
    ['clave de más', { companiaId: 5 }, ''],
  ])('400 `DATOS_INVALIDOS`: %s', async (_caso, cuerpo, campo) => {
    const r = await post('/buscar', cuerpo);
    expect([r.status, r.body.codigo, r.body.campo]).toEqual([400, 'DATOS_INVALIDOS', campo]);
    expect(svc.muroCuenta).not.toHaveBeenCalled();
  });
});

describe('Épica #15055 B2 — `POST /muro/agregar`', () => {
  it.each([['vacía', { placa: '' }], ['solo espacios', { placa: '   ' }], ['ausente', {}]])('placa %s: 400 `PLACA_REQUERIDA`', async (_caso, cuerpo) => {
    const r = await post('/agregar', cuerpo);
    expect([r.status, r.body]).toEqual([400, { error: 'Escriba la placa.', codigo: 'PLACA_REQUERIDA', campo: 'placa' }]);
    expect(svc.agregarACuenta).not.toHaveBeenCalled();
  });

  it.each([
    ['placa corta', { placa: 'AB1' }, 'placa'], ['tramiteId que no es uuid', { placa: 'ABC123', tramiteId: 'x' }, 'tramiteId'],
    ['clave de más', { placa: 'ABC123', motivo: 'x' }, ''],
  ])('400 `DATOS_INVALIDOS`: %s', async (_caso, cuerpo, campo) => {
    const r = await post('/agregar', cuerpo);
    expect([r.status, r.body.codigo, r.body.campo]).toEqual([400, 'DATOS_INVALIDOS', campo]);
  });

  it('`agregada`: 201 y un `audit()` con el trámite, sin placa ni nombres', async () => {
    const r = await post('/agregar', { placa: ' abc123 ', tramiteId: ID });
    expect([r.status, r.body]).toEqual([201, { resultado: 'agregada', fila: FILA }]);
    expect(svc.agregarACuenta).toHaveBeenCalledWith('ABC123', ID, expect.objectContaining({ userId: 1 }));
    expect(audit).toHaveBeenCalledTimes(1);
    const entrada = vi.mocked(audit).mock.calls[0][1];
    expect(entrada).toMatchObject({ action: 'create', resourceId: ID });
    expect(JSON.stringify(entrada)).not.toMatch(/ABC123|Demo/i);
  });

  it('`ya_entra`: 200 sin `audit()` (no escribió nada)', async () => {
    svc.agregarACuenta.mockResolvedValue({ resultado: 'ya_entra', fila: FILA });
    const r = await post('/agregar', { placa: 'ABC123' });
    expect([r.status, r.body.resultado]).toEqual([200, 'ya_entra']);
    expect(audit).not.toHaveBeenCalled();
  });

  it.each([
    [new errores.SinTramiteError(), 404, { error: 'No hay un trámite con esa placa.', codigo: 'SIN_TRAMITE' }],
    [new errores.VariosTramitesError([FILA]), 409, { error: 'Esa placa tiene varios trámites. Elija cuál agregar.', codigo: 'VARIOS_TRAMITES', detalle: { candidatos: [FILA] } }],
    [new errores.NoAgregableError('sin_compania'), 422, { error: 'No se puede agregar: el trámite no tiene compañía.', codigo: 'NO_AGREGABLE', detalle: { motivo: 'sin_compania' } }],
    [new errores.NoAgregableError('cerrado_por_depuracion'), 422, { error: 'No se puede agregar: el trámite se cerró en la depuración del histórico.', codigo: 'NO_AGREGABLE', detalle: { motivo: 'cerrado_por_depuracion' } }],
  ])('%s → %i con su cuerpo, sin `audit()`', async (e, status, cuerpo) => {
    svc.agregarACuenta.mockRejectedValue(e);
    const r = await post('/agregar', { placa: 'ABC123' });
    expect([r.status, r.body]).toEqual([status, cuerpo]);
    expect(CODIGOS_ERROR_MURO).toContain(r.body.codigo);
    expect(audit).not.toHaveBeenCalled();
  });
});

describe('Épica #15055 B2 — `POST /muro/quitar`', () => {
  it('200 con la fila y un `audit()` con el trámite, sin placa ni nombres', async () => {
    const r = await post('/quitar', { tramiteId: ID });
    expect([r.status, r.body]).toEqual([200, { fila: FILA }]);
    expect(svc.quitarDeCuenta).toHaveBeenCalledWith(ID, expect.objectContaining({ userId: 1 }));
    expect(audit).toHaveBeenCalledTimes(1);
    const entrada = vi.mocked(audit).mock.calls[0][1];
    expect(entrada).toMatchObject({ action: 'delete', resourceId: ID });
    expect(JSON.stringify(entrada)).not.toMatch(/ABC123|Demo/i);
  });

  it.each([['sin tramiteId', {}], ['tramiteId que no es uuid', { tramiteId: 'x' }]])('400 `DATOS_INVALIDOS`: %s', async (_caso, cuerpo) => {
    const r = await post('/quitar', cuerpo);
    expect([r.status, r.body.codigo, r.body.campo]).toEqual([400, 'DATOS_INVALIDOS', 'tramiteId']);
  });

  it.each([
    [new errores.NoAgregadaError(), 404, 'NO_AGREGADA', 'Este trámite no está agregado a la cuenta.'],
    [new errores.EnRecogidaError(), 409, 'EN_RECOGIDA', 'No se puede quitar: sus documentos ya salieron a recogida.'],
    [new errores.ConViajesAdicionalesError('El texto del dominio'), 409, 'CON_VIAJES_ADICIONALES', 'El texto del dominio'], // ADR-0065, R22
  ])('%s → %i', async (e, status, codigo, error) => {
    svc.quitarDeCuenta.mockRejectedValue(e);
    const r = await post('/quitar', { tramiteId: ID });
    expect([r.status, r.body]).toEqual([status, { error, codigo }]);
    expect(audit).not.toHaveBeenCalled();
  });
});
