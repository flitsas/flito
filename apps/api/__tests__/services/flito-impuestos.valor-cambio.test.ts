process.env.TZ = 'UTC';
// Épica #14783 (decisión 2-dic-2026): al reemplazar liquidación / pago / recibo de caja el valor del documento nuevo
// actualiza `valor_liquidado` / `valor_pagado` y se re-evalúa la diferencia liquidación↔pago. Nunca bloquea; no toca la bolsa.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CampoImpuesto, TipoSoporte } from '@operaciones/shared-types';

vi.mock('../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
const hist = vi.hoisted(() => ({ registrarCambio: vi.fn() }));
vi.mock('../../src/shared/historial/estado-historial.js', () => hist);
const bolsas = vi.hoisted(() => ({ cobrarPagoImpuesto: vi.fn(), recobrarAlReemplazarImpuesto: vi.fn() }));
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js', () => bolsas);
// Sin Redis real: en CI no hay Redis en localhost y el cliente ioredis abierto deja rechazos sin capturar.
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const { aplicarValorAlReemplazar } = await import('../../src/modules/flito-impuestos/flito-impuestos.valor-cambio.js');

const ID = '71030cce-1a4c-4fb6-855d-fcc80aadc4e9';
const CTX = { userId: 7, username: 'op@flitsas.io', role: 'admin', organismos: [] as string[], alcance: { enlace: null } } as never;
const ext = (valor: string | null, confiable = true) =>
  ({ [CampoImpuesto.VALOR_TOTAL]: { valor, confiable, confianza: confiable ? 0.99 : 0.2 } }) as never;

/** Un tx falso: `select` devuelve la fila; `update().set()` y `insert().values()` quedan registrados. */
function tx(fila: Record<string, unknown>) {
  const sets: Record<string, unknown>[] = [];
  const audits: unknown[] = [];
  const sel = { from: () => sel, innerJoin: () => sel, where: () => sel, limit: async () => [fila] };
  const t = {
    select: () => sel,
    update: () => ({ set: (v: Record<string, unknown>) => { sets.push(v); return { where: async () => undefined }; } }),
    insert: () => ({ values: async (v: unknown) => { audits.push(v); } }),
  };
  return { t: t as never, sets, audits };
}
const fila = (o: Record<string, unknown> = {}) => ({
  estado: 'pagado', valorLiquidado: '100000', valorPagado: '100000', marcado: false, diferenciaActiva: true, tolerancia: '1000', ...o,
});

beforeEach(() => vi.clearAllMocks());

describe('reemplazar liquidación', () => {
  it('(a) valor distinto > tolerancia con flag activo: actualiza valor_liquidado, marca y avisa diferencia', async () => {
    const { t, sets } = tx(fila());
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, ID, ext('150000'), CTX);
    expect(sets[0]).toMatchObject({ valorLiquidado: '150000', marcadoPorDiferencia: true });
    expect(sets[0]).not.toHaveProperty('valorPagado');
    expect(r).toEqual({ tipo: 'diferencia', documento: 'liquidacion', valorNuevo: 150000, valorContraparte: 100000, contraparte: 'pago' });
    expect(hist.registrarCambio).toHaveBeenCalledTimes(1);
  });

  it('(b) el nuevo coincide: limpia la marca previa y avisa actualizado', async () => {
    const { t, sets } = tx(fila({ marcado: true, valorLiquidado: '150000' }));
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, ID, ext('100500'), CTX);
    expect(sets[0]).toMatchObject({ valorLiquidado: '100500', marcadoPorDiferencia: false });
    expect(r?.tipo).toBe('actualizado');
  });

  it('(c) OCR no confiable: no escribe nada, no audita y avisa valor_no_leido', async () => {
    const { t, sets, audits } = tx(fila({ marcado: true }));
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, ID, ext('150000', false), CTX);
    expect(sets).toEqual([]);
    expect(audits).toEqual([]);
    expect(hist.registrarCambio).not.toHaveBeenCalled();
    expect(r).toEqual({ tipo: 'valor_no_leido', documento: 'liquidacion', valorNuevo: null, valorContraparte: 100000, contraparte: 'pago' });
  });

  it('(c) sin valor en la lectura: también valor_no_leido', async () => {
    const { t, sets } = tx(fila());
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, ID, ext(null), CTX);
    expect(sets).toEqual([]);
    expect(r?.tipo).toBe('valor_no_leido');
  });
});

describe('reemplazar pago / recibo de caja', () => {
  it.each([
    [TipoSoporte.RECIBO_IMPUESTO, 'pago'],
    [TipoSoporte.RECIBO_CAJA_IMPUESTO, 'recibo_caja'],
  ])('(d) %s: actualiza valor_pagado y re-evalúa contra la liquidación', async (tipo, documento) => {
    const { t, sets } = tx(fila());
    const r = await aplicarValorAlReemplazar(t, tipo, ID, ext('90000'), CTX);
    expect(sets[0]).toMatchObject({ valorPagado: '90000', marcadoPorDiferencia: true });
    expect(sets[0]).not.toHaveProperty('valorLiquidado');
    expect(r).toEqual({ tipo: 'diferencia', documento, valorNuevo: 90000, valorContraparte: 100000, contraparte: 'liquidacion' });
  });

  it('(d) el pago nuevo coincide: la marca vuelve a false', async () => {
    const { t, sets } = tx(fila({ marcado: true, valorPagado: '90000' }));
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO, ID, ext('100000'), CTX);
    expect(sets[0]).toMatchObject({ valorPagado: '100000', marcadoPorDiferencia: false });
    expect(r?.tipo).toBe('actualizado');
  });

  it('sin liquidación: no hay diferencia posible', async () => {
    const { t, sets } = tx(fila({ valorLiquidado: null }));
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO, ID, ext('90000'), CTX);
    expect(sets[0]).toMatchObject({ valorPagado: '90000', marcadoPorDiferencia: false });
    expect(r).toMatchObject({ tipo: 'actualizado', valorContraparte: null });
  });
});

describe('flag y bolsa', () => {
  it('(e) flag apagado: el valor se actualiza pero no se marca ni se avisa diferencia', async () => {
    const { t, sets } = tx(fila({ diferenciaActiva: false }));
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO, ID, ext('1'), CTX);
    expect(sets[0]).toMatchObject({ valorPagado: '1', marcadoPorDiferencia: false });
    expect(r?.tipo).toBe('actualizado');
  });

  it('(f) no toca la bolsa en ningún caso', async () => {
    for (const tipo of [TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, TipoSoporte.RECIBO_IMPUESTO, TipoSoporte.RECIBO_CAJA_IMPUESTO]) {
      await aplicarValorAlReemplazar(tx(fila()).t, tipo, ID, ext('5'), CTX);
    }
    expect(bolsas.cobrarPagoImpuesto).not.toHaveBeenCalled();
    expect(bolsas.recobrarAlReemplazarImpuesto).not.toHaveBeenCalled();
  });

  it('un tipo que no es de impuesto no hace nada', async () => {
    const { t, sets } = tx(fila());
    expect(await aplicarValorAlReemplazar(t, 'soat', ID, ext('5'), CTX)).toBeNull();
    expect(sets).toEqual([]);
  });
});
