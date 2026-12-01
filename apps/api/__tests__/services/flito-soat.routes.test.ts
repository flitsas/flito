import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';
import { conAlcance } from '../helpers/frontera.js';

const selectMock = vi.fn();
const updateMock = vi.fn();
const transactionMock = vi.fn();

vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, update: updateMock, insert: vi.fn(), delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
// Bug #14815: la bolsa del módulo dueño se sustituye; `PeriodoCerradoError` y `cuerpoPeriodoCerrado` son los REALES.
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js', async (orig) => ({
  ...(await orig() as object),
  cobrarPagoImpuesto: vi.fn(), cobrarPagoSoat: vi.fn(), cobrarPagoDerecho: vi.fn(),
  bolsaAlReversarImpuesto: vi.fn(), bolsaAlReversarSoat: vi.fn(), recobrarAlReemplazarImpuesto: vi.fn(),
  exigirDescuentoDeItemReversible: vi.fn(),
}));
const auditSoatMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditSoatMock }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

beforeEach(() => { selectMock.mockReset(); updateMock.mockReset(); transactionMock.mockReset(); });

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-soat/flito-soat.routes.js');
  app.use('/api/flito/soat', conAlcance('soat', router));
  return app;
}
const auth = async (role: string) => `Bearer ${await testToken({ sub: 1, username: 'u', role: role as never })}`;

describe('flito-soat — RBAC', () => {
  it('sin token → 401', async () => {
    expect((await request(await buildApp()).get('/api/flito/soat')).status).toBe(401);
  });
  it('gestor_impuestos → 403 (no participa en SOAT)', async () => {
    const r = await request(await buildApp()).get('/api/flito/soat').set('Authorization', await auth('gestor_impuestos'));
    expect(r.status).toBe(403);
  });
  it('auditor → lectura 200 (solo lectura)', async () => {
    // La cola pagina desde la HU #10984: son dos consultas, el conteo y la página.
    selectMock.mockReturnValueOnce(chain([{ total: 0 }])); // conteo
    selectMock.mockReturnValueOnce(chain([]));             // página vacía
    const r = await request(await buildApp()).get('/api/flito/soat').set('Authorization', await auth('auditor'));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [], total: 0, page: 1, pageSize: 50 });
  });
  it('auditor → POST /enviar 403 (escritura)', async () => {
    const r = await request(await buildApp()).post('/api/flito/soat/enviar').set('Authorization', await auth('auditor')).send({ ids: ['00000000-0000-0000-0000-000000000001'] });
    expect(r.status).toBe(403);
  });
  it('proveedor (gestor) → POST /:id/reactivar 403 (solo operaciones)', async () => {
    const r = await request(await buildApp()).post('/api/flito/soat/00000000-0000-0000-0000-000000000001/reactivar')
      .set('Authorization', await auth('proveedor')).send({ motivo: 'x' });
    expect(r.status).toBe(403);
  });
});

// ───────────── AC2: la API DEVUELVE los tres datos técnicos del vehículo (HU #11906) ─────────
//
// El E2E de la pantalla no acredita esto: mockea la respuesta HTTP, así que pasaría igual con una
// API que no los devolviera. Aquí se comprueba contra el servicio real.

/**
 * Chain que RESPETA la proyección: de cada fila devuelve solo las claves que el `select({...})`
 * pidió, igual que PostgreSQL. Con el chain normal el mock inventa columnas que la consulta nunca
 * trajo, y el test seguiría verde aunque `cola()` dejara de pedirlas.
 */
function chainProyectado(proyeccion: Record<string, unknown>, filas: Record<string, unknown>[]) {
  const claves = Object.keys(proyeccion);
  return chain(filas.map((f) => Object.fromEntries(claves.map((k) => [k, k in f ? f[k] : null]))));
}

/** Fila de la cola tal como sale del join `flito_soat` × `vehicles` × … */
const filaCola = (over: Record<string, unknown> = {}) => ({
  id: '00000000-0000-0000-0000-0000000000aa', vin: '9FKRG2222T2042405', estado: 'pendiente',
  proveedorSoatId: null, gestionOperaciones: false, enviadoEn: null, pagadoEn: null,
  valorPagado: null, motivoRechazo: null, createdAt: new Date('2026-08-01T12:00:00.000Z'),
  placa: 'JNH38H', marca: 'MAZDA', linea: 'CX-30',
  cilindraje: '1598', carroceria: 'DOBLE CABINA CON PLATON', tipoServicio: 'Particular',
  companiaNombre: 'FLIT SAS', organismoNombre: 'FUNZA', proveedorSoatNombre: null,
  proveedorSlaHoras: null, enviadoPorNombre: null,
  ...over,
});

/** Encola conteo + página (proyectada) + los trámites del SOAT que consulta `ensamblarCola`. */
function colaCon(fila: Record<string, unknown>) {
  selectMock.mockImplementationOnce(() => chain([{ total: 1 }]));
  selectMock.mockImplementationOnce((p: Record<string, unknown>) => chainProyectado(p, [fila]));
  selectMock.mockImplementationOnce(() => chain([])); // trámites del SOAT: ninguno
}

describe('flito-soat — la cola devuelve los datos técnicos del vehículo (AC2)', () => {
  it('**GET /api/flito/soat → cilindraje, carrocería y tipo de servicio con el valor de la fila**', async () => {
    colaCon(filaCola());
    const r = await request(await buildApp()).get('/api/flito/soat').set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    expect(r.body.items).toHaveLength(1);
    // Con el VALOR, no solo la clave: un `null` en los tres pasaría una aserción de existencia.
    expect(r.body.items[0]).toMatchObject({
      cilindraje: '1598', carroceria: 'DOBLE CABINA CON PLATON', tipoServicio: 'Particular',
    });
  });

  it('lo que FLIT no trajo viaja como `null` (el «—» lo pinta la pantalla, no el backend)', async () => {
    colaCon(filaCola({ cilindraje: null, carroceria: null, tipoServicio: null }));
    const r = await request(await buildApp()).get('/api/flito/soat').set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    const item = r.body.items[0];
    for (const k of ['cilindraje', 'carroceria', 'tipoServicio']) {
      expect(Object.keys(item), `${k} tiene que venir en la respuesta`).toContain(k);
      expect(item[k]).toBeNull();
    }
  });
});

describe('flito-soat — validaciones y errores', () => {
  it('enviar con ids vacío → 400', async () => {
    const r = await request(await buildApp()).post('/api/flito/soat/enviar').set('Authorization', await auth('admin')).send({ ids: [] });
    expect(r.status).toBe(400);
  });
  // Épica #14783 (ADR-0052, decisión 2): el motivo pasa a opcional (antes: ≥ 5 → 400). Siguen siendo 400 el motivo de
  // más de 500 y `confirmarIrreversible`, que el SOAT no admite (no se envía a FLIT; schema `strict`).
  it('reversar con motivo > 500 o con confirmarIrreversible → 400 (schema strict)', async () => {
    const url = '/api/flito/soat/00000000-0000-0000-0000-000000000001/reversar';
    const largo = await request(await buildApp()).post(url)
      .set('Authorization', await auth('admin')).send({ estadoDestino: 'pendiente', motivo: 'x'.repeat(501) });
    expect(largo.status).toBe(400);
    const conConfirmacion = await request(await buildApp()).post(url)
      .set('Authorization', await auth('admin')).send({ estadoDestino: 'pendiente', confirmarIrreversible: true });
    expect(conConfirmacion.status).toBe(400);
  });
  it('reactivar un SOAT inexistente → 404 (SoatError)', async () => {
    selectMock.mockReturnValueOnce(chain([])); // no existe
    const r = await request(await buildApp()).post('/api/flito/soat/00000000-0000-0000-0000-000000000001/reactivar')
      .set('Authorization', await auth('admin')).send({ motivo: 'corregido' });
    expect(r.status).toBe(404);
  });
  it('reactivar un SOAT que no está Rechazado → 400', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 'x', estado: 'pagado' }]));
    const r = await request(await buildApp()).post('/api/flito/soat/00000000-0000-0000-0000-000000000001/reactivar')
      .set('Authorization', await auth('admin')).send({ motivo: 'corregido' });
    expect(r.status).toBe(400);
  });
});

// ─────────────── Bug #14815 (R6): el periodo cerrado de la bolsa es 409 en la reversa del SOAT ───────────────
describe('Bug #14815 — POST /:id/reversar con lo cobrado en un periodo cerrado → 409 periodo_cerrado, nada escrito', () => {
  it('desde pagado: 409 con { codigo, bolsaId, bolsaNombre, periodo }; ni UPDATE ni audit', async () => {
    const bolsa = await import('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js');
    const ID = '00000000-0000-0000-0000-000000000001';
    selectMock.mockReturnValueOnce(chain([{ id: ID, estado: 'pagado', companiaId: 1, proveedorSoatId: null, vehiculoId: 1 }]));
    const txUpdate = vi.fn();
    transactionMock.mockImplementation(async (cb: (t: unknown) => unknown) => cb({ select: () => chain([]), update: txUpdate, insert: vi.fn() }));
    // Épica #14783 (R5): la reversa pasa por `reversarConRetiroEnTx`, que exige el periodo abierto en su prefijo de locks
    // (antes de bloquear el SOAT); ahí salta ahora el periodo cerrado, antes de `bolsaAlReversarSoat`.
    vi.mocked(bolsa.exigirDescuentoDeItemReversible).mockRejectedValueOnce(new bolsa.PeriodoCerradoError('b-14815', '2026-12', 'Cliente de prueba'));
    auditSoatMock.mockClear();
    const r = await request(await buildApp()).post(`/api/flito/soat/${ID}/reversar`)
      .set('Authorization', await auth('admin')).send({ estadoDestino: 'pendiente', motivo: 'Factura equivocada' });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ codigo: 'periodo_cerrado', bolsaId: 'b-14815', bolsaNombre: 'Cliente de prueba', periodo: '2026-12' });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(auditSoatMock).not.toHaveBeenCalled();
  });
});
