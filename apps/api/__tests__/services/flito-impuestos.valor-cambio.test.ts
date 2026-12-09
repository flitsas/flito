process.env.TZ = 'UTC';
// Épica #14783 (decisión 2-dic-2026): al reemplazar liquidación / pago / recibo de caja el valor del documento nuevo
// actualiza `valor_liquidado` / `valor_pagado` y se re-evalúa la diferencia liquidación↔pago. Nunca bloquea; no toca la bolsa.
// Bug #14908: para liquidación y pago la diferencia ya no depende del flag del organismo (casos «(e)»).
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
const { difiereMasQueTolerancia, formatoPesos, rechazoPorValorDelPago } = await import('../../src/modules/flito-impuestos/flito-impuestos.valor-comparacion.js');
const { evaluarDiferencia } = await import('../../src/modules/flito-impuestos/flito-recibos.service.js');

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
  // Bug #14908: liquidación y pago comparan SIEMPRE con la tolerancia de la compañía; el flag del organismo ya no
  // apaga la marca para ellos. El recibo de caja (fuera del alcance) conserva el gate del flag.
  it('(e) Bug #14908: liquidación distinta con el flag APAGADO igual marca y avisa diferencia', async () => {
    const { t, sets } = tx(fila({ diferenciaActiva: false }));
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, ID, ext('130000'), CTX);
    expect(sets[0]).toMatchObject({ valorLiquidado: '130000', marcadoPorDiferencia: true });
    expect(r).toEqual({ tipo: 'diferencia', documento: 'liquidacion', valorNuevo: 130000, valorContraparte: 100000, contraparte: 'pago' });
  });

  it('(e) Bug #14908: liquidación igual (dentro de la tolerancia) con el flag apagado limpia la marca', async () => {
    const { t, sets } = tx(fila({ diferenciaActiva: false, marcado: true }));
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, ID, ext('101000'), CTX);
    expect(sets[0]).toMatchObject({ valorLiquidado: '101000', marcadoPorDiferencia: false });
    expect(r?.tipo).toBe('actualizado');
  });

  it('(e) Bug #14908: tolerancia 0 = exacto; un peso de diferencia en la liquidación ya marca', async () => {
    const { t, sets } = tx(fila({ diferenciaActiva: false, tolerancia: '0' }));
    await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, ID, ext('100001'), CTX);
    expect(sets[0]).toMatchObject({ marcadoPorDiferencia: true });
  });

  it('(e) Bug #14908: pago con el flag apagado también compara (si llegara distinto, marca)', async () => {
    const { t, sets } = tx(fila({ diferenciaActiva: false }));
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_IMPUESTO, ID, ext('1'), CTX);
    expect(sets[0]).toMatchObject({ valorPagado: '1', marcadoPorDiferencia: true });
    expect(r?.tipo).toBe('diferencia');
  });

  it('(e) recibo de caja con el flag apagado: el valor se actualiza pero no se marca (fuera del Bug #14908)', async () => {
    const { t, sets } = tx(fila({ diferenciaActiva: false }));
    const r = await aplicarValorAlReemplazar(t, TipoSoporte.RECIBO_CAJA_IMPUESTO, ID, ext('1'), CTX);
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

describe('Bug #14908 — comparación pura liquidación ↔ pago', () => {
  it('difiereMasQueTolerancia: estrictamente mayor que la tolerancia; tolerancia vacía = exacto; no numérico = false', () => {
    expect(difiereMasQueTolerancia('101000', '100000', '1000')).toBe(false);
    expect(difiereMasQueTolerancia('101001', '100000', '1000')).toBe(true);
    expect(difiereMasQueTolerancia('99000', '100000', '1000')).toBe(false);
    expect(difiereMasQueTolerancia('100001', '100000', null)).toBe(true);
    expect(difiereMasQueTolerancia(null, '100000', '0')).toBe(false);
    expect(difiereMasQueTolerancia('abc', '100000', '0')).toBe(false);
  });

  it('evaluarDiferencia (masiva / caja) conserva el gate del flag y usa la misma aritmética', () => {
    expect(evaluarDiferencia({ diferenciaActiva: false, valorLiquidado: '100000', tolerancia: '0' }, '1')).toBe(false);
    expect(evaluarDiferencia({ diferenciaActiva: true, valorLiquidado: '100000', tolerancia: '0' }, '1')).toBe(true);
    expect(evaluarDiferencia({ diferenciaActiva: true, valorLiquidado: null, tolerancia: '0' }, '1')).toBe(false);
  });

  it('formatoPesos: miles con punto, sin decimales', () => {
    expect(formatoPesos('1250000.00')).toBe('$1.250.000');
    expect(formatoPesos(350000)).toBe('$350.000');
    expect(formatoPesos('999')).toBe('$999');
  });

  it('rechazoPorValorDelPago: sin liquidado acepta; ilegible rechaza; distinto rechaza; igual acepta', () => {
    expect(rechazoPorValorDelPago(ext('1'), null, '0')).toBeNull();
    expect(rechazoPorValorDelPago(ext('100000', false), '100000', '0')).toMatchObject({ resultado: 'valor_no_legible', valorPago: null });
    expect(rechazoPorValorDelPago(ext(null), '100000', '0')).toMatchObject({ resultado: 'valor_no_legible' });
    expect(rechazoPorValorDelPago(ext('90000'), '100000', '0')).toMatchObject({ resultado: 'valor_no_coincide', valorPago: '90000' });
    expect(rechazoPorValorDelPago(ext('100000'), '100000', '0')).toBeNull();
  });

  it('secuencia del bug (FLIT-0136): liquidación B se permite con aviso; pago A se rechaza; pago B se acepta y limpia la marca', async () => {
    const A = '1250000';
    const B = '1300000';
    // 1) Reemplazar la liquidación por B con el pago en A (flag del organismo APAGADO): se permite, marca y avisa.
    const paso1 = tx(fila({ valorLiquidado: A, valorPagado: A, diferenciaActiva: false, tolerancia: '0' }));
    const aviso = await aplicarValorAlReemplazar(paso1.t, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, ID, ext(B), CTX);
    expect(paso1.sets[0]).toMatchObject({ valorLiquidado: B, marcadoPorDiferencia: true });
    expect(aviso).toMatchObject({ tipo: 'diferencia', documento: 'liquidacion', contraparte: 'pago' });
    // 2) Un pago por A frente a la liquidación B: rechazo (el que hace `validarComprobantePorId` antes de escribir).
    expect(rechazoPorValorDelPago(ext(A), B, '0')).toEqual({
      resultado: 'valor_no_coincide', valorPago: A,
      detalle: 'El valor del pago ($1.250.000) no coincide con el de la liquidación ($1.300.000). Carga un pago por el valor liquidado o reemplaza primero la liquidación.',
    });
    // 3) Un pago por B: pasa la validación y al aplicarse limpia la marca.
    expect(rechazoPorValorDelPago(ext(B), B, '0')).toBeNull();
    const paso3 = tx(fila({ valorLiquidado: B, valorPagado: A, marcado: true, diferenciaActiva: false, tolerancia: '0' }));
    const r = await aplicarValorAlReemplazar(paso3.t, TipoSoporte.RECIBO_IMPUESTO, ID, ext(B), CTX);
    expect(paso3.sets[0]).toMatchObject({ valorPagado: B, marcadoPorDiferencia: false });
    expect(r?.tipo).toBe('actualizado');
  });
});
