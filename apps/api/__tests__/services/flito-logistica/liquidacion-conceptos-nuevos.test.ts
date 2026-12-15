// Épica #15021 (N1, diseño §3.9/§3.10) — BLOQUEANTE (subcobro silencioso): la liquidación (`trasladosDe`) y la Σ de
// Finanzas (`SUMA_TRASLADOS_QUE_COBRAN`) cobran la MISMA lista de conceptos: entran `logistica_flit_cliente` y
// `costo_externo`; `sin_cobro` entra con 0 (cuenta como línea, como el $0 de FLIT→cliente de HU #14122); `incluido`
// no (su trámite ya cobra en la línea a la que apunta) y `sin_tarifa` no (no hay precio) y se avisa en el log.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CONCEPTOS_LINEA_LIQUIDABLES, CONCEPTOS_LINEA_TRAMO, esConceptoLineaLiquidable } from '@operaciones/shared-types';

const { warnMock } = vi.hoisted(() => ({ warnMock: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../../src/shared/logger.js', async (orig) => {
  const real = await orig<typeof import('../../../src/shared/logger.js')>();
  return {
    ...real,
    loggerFor: (c: string) => (c === 'flito-logistica-liquidacion'
      ? { warn: warnMock, info: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() }
      : real.loggerFor(c)),
  };
});

const { trasladosDe } = await import('../../../src/modules/flito-logistica/flito-logistica-traslados-liquidacion.js');
const { EXPR_LOGISTICA_ESTIMADA } = await import('../../../src/modules/finanzas/finanzas.service.js');
const { renderizar } = await import('../../helpers/sql-ligado.js');

const TRAMITE = 't-1';
const fila = (id: string, conceptoPrecio: string | null, precio: string | null, over: Record<string, unknown> = {}) => ({
  id, documentoId: `d-${id}`, trasladoId: 'tr-1', destino: 'cliente', estado: 'entregado', conceptoPrecio, precio,
  tarifaVigenciaId: null, createdAt: new Date(`2026-12-0${id.length}T10:00:00Z`), tramiteId: TRAMITE, legado: false, ...over,
});
const ejecutor = (filas: unknown[]) => ({ select: () => ({ from: () => ({ innerJoin: () => ({ innerJoin: () => ({ where: () => ({ orderBy: async () => filas }) }) }) }) }) });

beforeEach(() => { warnMock.mockReset(); });

describe('liquidación: trasladosDe', () => {
  it('entran logistica_flit_cliente, costo_externo y sin_cobro (0); no entran incluido, sin_tarifa ni legado', async () => {
    const lineas = await trasladosDe(ejecutor([
      fila('a', 'logistica_cliente', '15000.00'), fila('b', 'logistica_flit', '9000.00', { destino: 'flit' }),
      fila('c', 'logistica_flit_cliente', '11000.00'), fila('d', 'costo_externo', '23000.00'),
      fila('e', 'sin_cobro', '0.00'), fila('f', 'incluido', '0.00'), fila('g', 'sin_tarifa', null), fila('h', 'legado', null),
    ]) as never, TRAMITE);
    expect(lineas.map((l) => [l.conceptoPrecio, l.precio])).toEqual([
      ['logistica_cliente', 15000], ['logistica_flit', 9000], ['logistica_flit_cliente', 11000], ['costo_externo', 23000], ['sin_cobro', 0],
    ]);
  });

  it('el trámite del ejemplo cobra lo que debe: tarifa FLIT→cliente + costo externo, no $0', async () => {
    const lineas = await trasladosDe(ejecutor([
      fila('a', 'logistica_flit_cliente', '11000.00'), fila('b', 'incluido', '0.00'), fila('c', 'costo_externo', '23000.00', { destino: 'flit' }),
    ]) as never, TRAMITE);
    expect(lineas.reduce((s, l) => s + l.precio, 0)).toBe(34000);
  });

  it('`sin_tarifa` entregada: no cobra y deja un aviso con ids (sin PII); sin ellas no avisa', async () => {
    await trasladosDe(ejecutor([fila('a', 'sin_tarifa', null), fila('b', 'sin_tarifa', null, { estado: 'devuelto' })]) as never, TRAMITE);
    expect(warnMock).toHaveBeenCalledOnce();
    expect(warnMock.mock.calls[0]![0]).toEqual({ tramiteId: TRAMITE, lineasSinTarifa: 1 });
    warnMock.mockReset();
    await trasladosDe(ejecutor([fila('a', 'logistica_cliente', '15000.00')]) as never, TRAMITE);
    expect(warnMock).not.toHaveBeenCalled();
  });

  it('las reglas de siempre siguen: solo entregadas, de este trámite, con precio y viaje no legado', async () => {
    const lineas = await trasladosDe(ejecutor([
      fila('a', 'logistica_flit_cliente', '1.00', { estado: 'en_ruta' }), fila('b', 'logistica_flit_cliente', '1.00', { tramiteId: 'otro' }),
      fila('c', 'costo_externo', null), fila('d', 'costo_externo', '5.00', { legado: true }),
    ]) as never, TRAMITE);
    expect(lineas).toEqual([]);
  });
});

describe('Finanzas: la Σ estimada usa la misma lista', () => {
  const estimada = () => renderizar(EXPR_LOGISTICA_ESTIMADA).sql;

  it('el IN del concepto es exactamente CONCEPTOS_LINEA_LIQUIDABLES, como literales (sin $n, Bug #12058)', () => {
    const lista = CONCEPTOS_LINEA_LIQUIDABLES.map((c) => `'${c}'`).join(', ');
    expect(estimada()).toContain(`"flito_logistica_traslado_lts"."concepto_precio" IN (${lista})`);
    expect(CONCEPTOS_LINEA_LIQUIDABLES).toEqual(['logistica_cliente', 'logistica_flit', 'logistica_flit_cliente', 'costo_externo', 'sin_cobro']);
  });

  it('decisión declarada: `incluido` y `sin_tarifa` no cobran, y ningún concepto de línea queda sin decidir', () => {
    const noCobran = CONCEPTOS_LINEA_TRAMO.filter((c) => !esConceptoLineaLiquidable(c));
    expect(noCobran.sort()).toEqual(['incluido', 'legado', 'sin_tarifa']);
    expect(estimada()).not.toMatch(/'incluido'|'sin_tarifa'/);
  });
});
