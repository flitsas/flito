// FLITO Revisiones — cola de resolución del OCR (Fase 5 P1). Verifica confirmar() (puro: firma de
// campos, RN-04/RN-05), las guardas de resolver()/descartar(), y el enrutamiento por módulo con las
// transiciones de estado. drizzle + storage + SOAT mockeados.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';
import { CampoImpuesto, EstadoImpuesto, EstadoSoat, FlujoRevision } from '@operaciones/shared-types';

const selectMock = vi.fn();
const updateMock = vi.fn();
const insertMock = vi.fn();
const transactionMock = vi.fn();

// HU #13268: el enganche al outbox de FLIT 2 se prueba en flito-impuestos.envio-flit2.test.ts; el stub
// de `tx` de este spec no trae `select`, así que el módulo se sustituye.
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.envio-flit2.service.js', () => ({
  programarEnvioComprobante: vi.fn(async () => 'sin_destino'), completarComprobanteFlit2: vi.fn(async () => {}), envioDeImpuesto: vi.fn(async () => ({ envioComprobante: null, envioFlit2: null })),
}));
// Bug #14815: el gancho de bolsa del módulo dueño se prueba contra PostgreSQL en flito-bolsas-descuento-pago.test.ts;
// aquí (BD simulada) se sustituye por funciones vacías para no exigirle al stub de la tx las lecturas del libro.
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js', () => ({
  cobrarPagoImpuesto: vi.fn(), cobrarPagoSoat: vi.fn(), cobrarPagoDerecho: vi.fn(),
  bolsaAlReversarImpuesto: vi.fn(), bolsaAlReversarSoat: vi.fn(), recobrarAlReemplazarImpuesto: vi.fn(),
  PeriodoCerradoError: class PeriodoCerradoError extends Error {}, cuerpoPeriodoCerrado: vi.fn(),
}));
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/services/storage.js', () => ({ presignedGetEntityDocument: vi.fn().mockResolvedValue('https://s3.example/signed') }));

const marcarPagadoMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/modules/flito-soat/flito-soat.service.js', () => ({ marcarPagado: marcarPagadoMock }));

const {
  confirmar, camposEsperados, listar, resolver, descartar, storageKeySoporte,
} = await import('../../src/modules/flito-revisiones/flito-revisiones.service.js');
const { default: revisionesRoutes } = await import('../../src/modules/flito-revisiones/flito-revisiones.routes.js');
// HU #13268: el módulo del outbox está sustituido arriba; aquí se comprueba la LLAMADA.
const envio = await import('../../src/modules/flito-impuestos/flito-impuestos.envio-flit2.service.js');

// Ejecuta el callback de tx con un stub que registra las llamadas update/insert.
function txStub() {
  const calls: { table: string; set?: unknown }[] = [];
  const tx = {
    update: (_t: unknown) => ({ set: (v: unknown) => ({ where: () => { calls.push({ table: 'update', set: v }); return Promise.resolve([]); } }) }),
    insert: (_t: unknown) => ({ values: (v: unknown) => { calls.push({ table: 'insert', set: v }); return Promise.resolve([]); } }),
  };
  return { tx, calls };
}

beforeEach(() => {
  selectMock.mockReset(); updateMock.mockReset(); insertMock.mockReset(); transactionMock.mockReset();
  marcarPagadoMock.mockClear();
  vi.mocked(envio.programarEnvioComprobante).mockClear();
  updateMock.mockReturnValue(chain([]));
  transactionMock.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(txStub().tx));
});

const campo = (valor: string | null, confianza: number) => ({ valor, confianza, confiable: confianza >= 0.85 });

// ───────────────────────────── confirmar (puro, RN-04/RN-05) ─────────────────

describe('confirmar — un dato solo se vuelve confiable si una persona lo escribió', () => {
  it('firma el campo escrito con confianza 1 y confirmadoPor', () => {
    const original = { [CampoImpuesto.VALOR_TOTAL]: campo('100', 0.3) };
    const r = confirmar(original, { [CampoImpuesto.VALOR_TOTAL]: '634900' }, 7) as Record<string, { valor: string | null; confianza: number; confiable: boolean; confirmadoPor?: string | null }>;
    expect(r[CampoImpuesto.VALOR_TOTAL]).toMatchObject({ valor: '634900', confianza: 1, confiable: true, confirmadoPor: '7' });
    expect(r[CampoImpuesto.VALOR_TOTAL].confirmadoEn).toBeTypeOf('string');
  });

  it('un campo NO tocado conserva su confianza original (no se da por válido en bloque)', () => {
    const original = { [CampoImpuesto.PLACA]: campo('QTQ100', 0.3), [CampoImpuesto.VALOR_TOTAL]: campo('100', 0.4) };
    const r = confirmar(original, { [CampoImpuesto.VALOR_TOTAL]: '634900' }, 7) as Record<string, { confianza: number; confiable: boolean }>;
    expect(r[CampoImpuesto.PLACA]).toMatchObject({ confianza: 0.3, confiable: false });
  });

  it('vaciar un campo lo deja null y NO confiable', () => {
    const r = confirmar({}, { [CampoImpuesto.NUMERO_RECIBO]: '' }, 1) as Record<string, { valor: string | null; confiable: boolean }>;
    expect(r[CampoImpuesto.NUMERO_RECIBO]).toMatchObject({ valor: null, confiable: false });
  });
});

describe('camposEsperados', () => {
  it('impuestos pide los campos de impuesto', () => {
    expect(camposEsperados(FlujoRevision.IMPUESTOS)).toContain(CampoImpuesto.VALOR_TOTAL);
  });
  it('soat pide placa/vin', () => {
    expect(camposEsperados(FlujoRevision.SOAT)).toContain('placa');
  });
});

// ───────────────────────────── resolver — enrutamiento y guardas ─────────────

describe('resolver — guardas', () => {
  const ctx = { userId: 1, username: 'op', role: 'admin' };

  it('404 si la revisión no existe', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    await expect(resolver('r1', 's1', {}, 'motivo', ctx)).rejects.toMatchObject({ status: 404 });
  });

  it('400 si ya está resuelta', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 'r1', resuelto: true, modulo: FlujoRevision.SOAT, extraccion: {}, soporteId: 's1', motivo: 'x' }]));
    await expect(resolver('r1', 'x', {}, 'm', ctx)).rejects.toMatchObject({ status: 400 });
  });

  it('400 si falta el motivo', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.SOAT, extraccion: {}, soporteId: 's1', motivo: 'x' }]));
    await expect(resolver('r1', 'x', {}, '   ', ctx)).rejects.toMatchObject({ status: 400 });
  });
});

describe('resolver — SOAT delega en marcarPagado tras atar el soporte', () => {
  const ctx = { userId: 1, username: 'op', role: 'admin' };
  it('con SOAT en adquisición: ata soporte y llama marcarPagado', async () => {
    selectMock
      .mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.SOAT, extraccion: {}, soporteId: 's1', motivo: 'sin_llave' }]))
      .mockReturnValueOnce(chain([{ id: 'soat1', estado: EstadoSoat.SOLICITADO }]));
    await resolver('r1', 'soat1', { placa: 'QTQ100' }, 'valida', ctx);
    expect(marcarPagadoMock).toHaveBeenCalledOnce();
    expect(marcarPagadoMock.mock.calls[0][0]).toBe('soat1');
  });

  it('400 si el SOAT no está en adquisición', async () => {
    selectMock
      .mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.SOAT, extraccion: {}, soporteId: 's1', motivo: 'x' }]))
      .mockReturnValueOnce(chain([{ id: 'soat1', estado: EstadoSoat.PAGADO }]));
    await expect(resolver('r1', 'soat1', {}, 'm', ctx)).rejects.toMatchObject({ status: 400 });
    expect(marcarPagadoMock).not.toHaveBeenCalled();
  });
});

describe('resolver — impuesto en gestión pasa a pagado; factura de venta reactiva a pendiente', () => {
  const ctx = { userId: 1, username: 'op', role: 'admin' };

  it('impuesto EN_GESTION → no lanza (transición a pagado en tx)', async () => {
    selectMock
      .mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.IMPUESTOS, extraccion: {}, soporteId: 's1', motivo: 'x' }]))
      .mockReturnValueOnce(chain([{ id: 'imp1', estado: EstadoImpuesto.SOLICITADO, valorLiquidado: '100' }]));
    await expect(resolver('r1', 'imp1', { [CampoImpuesto.VALOR_TOTAL]: '634900' }, 'valida', ctx)).resolves.toBeUndefined();
    expect(transactionMock).toHaveBeenCalled();
  });

  it('HU #13268 (AC1): resolver a pagado programa el envío a FLIT 2 con la tx de la revisión y el impuesto', async () => {
    const { tx } = txStub();
    transactionMock.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));
    selectMock
      .mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.IMPUESTOS, extraccion: {}, soporteId: 's1', motivo: 'x' }]))
      .mockReturnValueOnce(chain([{ id: 'imp1', estado: EstadoImpuesto.SOLICITADO, valorLiquidado: '100' }]));
    await resolver('r1', 'imp1', { [CampoImpuesto.VALOR_TOTAL]: '634900' }, 'valida', ctx);
    expect(vi.mocked(envio.programarEnvioComprobante).mock.calls).toEqual([[tx, 'imp1']]);
    expect(vi.mocked(envio.programarEnvioComprobante).mock.calls[0]![0]).toBe(tx);
  });

  it('Bug #14815 (I5): resolver a pagado descuenta la bolsa en la MISMA tx, con el impuesto y el valor confirmado', async () => {
    const { tx } = txStub();
    transactionMock.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));
    selectMock
      .mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.IMPUESTOS, extraccion: {}, soporteId: 's1', motivo: 'x' }]))
      .mockReturnValueOnce(chain([{ id: 'imp1', estado: EstadoImpuesto.SOLICITADO, valorLiquidado: '100' }]));
    const bolsa = await import('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js');
    vi.mocked(bolsa.cobrarPagoImpuesto).mockClear();
    await resolver('r1', 'imp1', { [CampoImpuesto.VALOR_TOTAL]: '634900' }, 'valida', ctx);
    expect(vi.mocked(bolsa.cobrarPagoImpuesto).mock.calls).toEqual([[tx, 'imp1', '634900', ctx]]);
  });

  it('HU #13268: la revisión contable de un impuesto YA pagado no es un camino a pagado → no programa', async () => {
    selectMock
      .mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.IMPUESTOS, extraccion: {}, soporteId: 's1', motivo: 'diferencia_valor' }]))
      .mockReturnValueOnce(chain([{ id: 'imp1', estado: EstadoImpuesto.PAGADO, valorLiquidado: '100' }]));
    await expect(resolver('r1', 'imp1', {}, 'cerrada', ctx)).resolves.toBeUndefined();
    expect(transactionMock).toHaveBeenCalled();
    expect(envio.programarEnvioComprobante).not.toHaveBeenCalled();
  });

  it('impuesto que no está en gestión ni pagado → 400', async () => {
    selectMock
      .mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.IMPUESTOS, extraccion: {}, soporteId: 's1', motivo: 'x' }]))
      .mockReturnValueOnce(chain([{ id: 'imp1', estado: EstadoImpuesto.PENDIENTE, valorLiquidado: null }]));
    await expect(resolver('r1', 'imp1', {}, 'm', ctx)).rejects.toMatchObject({ status: 400 });
    expect(envio.programarEnvioComprobante).not.toHaveBeenCalled();
  });

  it('factura de venta contra impuesto que ya no espera factura (ya solicitado) → 400', async () => {
    selectMock
      .mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.FACTURA_VENTA, extraccion: {}, soporteId: 's1', motivo: 'cruce_ambiguo' }]))
      .mockReturnValueOnce(chain([{ id: 'imp1', estado: EstadoImpuesto.SOLICITADO }]));
    await expect(resolver('r1', 'imp1', {}, 'm', ctx)).rejects.toMatchObject({ status: 400 });
  });
});

describe('descartar — exige motivo ≥5 y marca el soporte descartado (libera el hash)', () => {
  const ctx = { userId: 1, username: 'op', role: 'admin' };
  it('400 si el motivo es corto', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.SOAT, soporteId: 's1', motivo: 'x' }]));
    await expect(descartar('r1', 'no', ctx)).rejects.toMatchObject({ status: 400 });
  });
  it('con motivo válido: marca la revisión resuelta y el soporte descartado', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 'r1', resuelto: false, modulo: FlujoRevision.SOAT, soporteId: 's1', motivo: 'x' }]));
    const stub = txStub();
    transactionMock.mockImplementationOnce(async (cb: (tx: unknown) => Promise<unknown>) => cb(stub.tx));
    await expect(descartar('r1', 'documento equivocado', ctx)).resolves.toBeUndefined();
    const sets = stub.calls.filter((c) => c.table === 'update').map((c) => c.set as Record<string, unknown>);
    expect(sets.some((s) => s.resuelto === true)).toBe(true);   // revisión resuelta
    expect(sets.some((s) => s.descartado === true)).toBe(true); // soporte liberado (recargable)
  });
});

// ───────────────────────────── HTTP: fronteras de rol ────────────────────────

describe('rutas — la cola es de Operaciones; los gestores no entran', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/flito/revisiones', revisionesRoutes);

  it('un gestor de impuestos no puede leer la cola (403)', async () => {
    selectMock.mockReturnValue(chain([]));
    const token = await testToken({ role: 'gestor_impuestos' });
    const res = await request(app).get('/api/flito/revisiones').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it('Operaciones lista la cola (200)', async () => {
    selectMock.mockReturnValue(chain([]));
    const token = await testToken({ role: 'admin' });
    const res = await request(app).get('/api/flito/revisiones').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('Auditoría puede leer pero no resolver (403 en resolver)', async () => {
    const token = await testToken({ role: 'auditor' });
    const res = await request(app).post('/api/flito/revisiones/r1/resolver')
      .set('Authorization', `Bearer ${token}`)
      .send({ registroId: '00000000-0000-0000-0000-000000000001', campos: {}, motivo: 'x' });
    expect(res.status).toBe(403);
  });
});

// ── HU #11678 — la puerta genérica de soportes (AC7 y su Low) ───────────────
//
// `storageKeySoporte` la sirven DOS rutas abiertas a `admin` y `auditor`
// (`GET /flito/revisiones/soporte/:id/archivo` y `GET /flito/derechos/soporte/:id`). Desde que un
// COMPROBANTE DE PAGO cuelga de `flito_soportes`, resolver «cualquier soporte por su id» dejó de ser
// aceptable: el AC5 le niega ese archivo a `auditor`.

describe('storageKeySoporte — pertenencia y forma del id', () => {
  beforeEach(() => { selectMock.mockReset(); });

  it('un id que no es uuid → null, y ni siquiera consulta: sería un 22P02 (500), no un 404', async () => {
    expect(await storageKeySoporte('no-soy-un-uuid')).toBeNull();
    expect(selectMock).not.toHaveBeenCalled();
  });

  it('el where excluye los soportes de una boleta: el comprobante PSE no sale por aquí', async () => {
    const { PgDialect } = await import('drizzle-orm/pg-core');
    let condicion: unknown = null;
    selectMock.mockImplementation(() => {
      const c = chain([]) as unknown as Record<string, unknown>;
      const original = c.where as (v: unknown) => unknown;
      c.where = (cond: unknown) => { condicion = cond; return original.call(c, cond); };
      return c;
    });

    await storageKeySoporte('11111111-1111-4111-8111-111111111111');

    const { sql: texto } = new PgDialect().sqlToQuery(condicion as never);
    expect(texto).toContain('"conciliacion_boleta_id" is null');
  });
});
