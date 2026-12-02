process.env.TZ = 'UTC';
// Épica #14783 (D8, 2-dic-2026) — al reemplazar el PAGO de un impuesto `pagado`, `recobrarAlReemplazarImpuesto` devuelve lo
// cobrado y vuelve a cobrar el valor NUEVO: el efecto neto en la bolsa es la diferencia (nuevo − anterior). Sin valor nuevo
// (OCR no confiable) cobra el vigente (neto cero). Periodo cerrado → lanza ANTES de devolver o cobrar nada.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
const d = vi.hoisted(() => ({
  corteVigente: vi.fn(), cobrarCompania: vi.fn(), contextoTramite: vi.fn(), exigirSalidasReversibles: vi.fn(),
  revertirSalidas: vi.fn(), salidasVivasDe: vi.fn(), gestionaConcepto: vi.fn(),
}));
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento.js', () => ({
  ...d, diaColombia: () => '2026-12-02', omitido: (m: string) => ({ movimientos: [], omitidos: [{ motivo: m }] }),
  omitidoAmbos: vi.fn(), vacio: () => ({ movimientos: [], omitidos: [] }), unir: (a: unknown) => a, REGLAS: {},
  PeriodoCerradoError: class PeriodoCerradoError extends Error {},
}));
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento-transito.js', () => ({ descontarTransito: vi.fn().mockResolvedValue({ movimientos: [], omitidos: [] }) }));
vi.mock('../../src/modules/flito-bolsas/flito-bolsas-transito.service.js', () => ({ PREFIJO_CONSUMO: 'consumo:' }));
const bloq = vi.hoisted(() => ({ bloquearTramite: vi.fn() }));
vi.mock('../../src/modules/finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js', () => bloq);

const { recobrarAlReemplazarImpuesto } = await import('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js');

const QUIEN = { userId: 7, username: 'op@flitsas.io' };
const sel = (fila: unknown) => { const c: Record<string, unknown> = {}; c.from = () => c; c.where = () => c; c.limit = async () => [fila]; return c; };
const tx = (valorPagado: string | null) => ({ select: () => sel({ tramiteId: 'tr-1', valorPagado }) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  d.corteVigente.mockResolvedValue(new Date('2020-01-01T00:00:00Z'));
  d.contextoTramite.mockResolvedValue({ companiaId: 5 });
  d.gestionaConcepto.mockReturnValue(true);
  d.cobrarCompania.mockResolvedValue({ movimientos: [], omitidos: [] });
  d.exigirSalidasReversibles.mockResolvedValue(undefined);
  d.revertirSalidas.mockResolvedValue([{ movimientoId: 'm1' }]);
});

const valorCobrado = (): number | undefined => d.cobrarCompania.mock.calls[0]?.[2];

describe('recobrarAlReemplazarImpuesto con el valor nuevo (D8)', () => {
  it('(A1) valor mayor: devuelve lo anterior y cobra el nuevo (neto = diferencia adicional)', async () => {
    await recobrarAlReemplazarImpuesto(tx('100000'), 'imp-1', QUIEN, '120000');
    expect(d.revertirSalidas).toHaveBeenCalledTimes(1);
    expect(valorCobrado()).toBe(120000);
  });

  it('(A2) valor menor: cobra el nuevo, así que el neto devuelve la diferencia', async () => {
    await recobrarAlReemplazarImpuesto(tx('100000'), 'imp-1', QUIEN, '80000');
    expect(valorCobrado()).toBe(80000);
  });

  it('(A3) mismo valor / (A4) sin valor nuevo: vuelve a cobrar el vigente (neto cero)', async () => {
    await recobrarAlReemplazarImpuesto(tx('100000'), 'imp-1', QUIEN, '100000');
    expect(valorCobrado()).toBe(100000);
    d.cobrarCompania.mockClear();
    await recobrarAlReemplazarImpuesto(tx('100000'), 'imp-1', QUIEN, null);
    expect(valorCobrado()).toBe(100000);
    d.cobrarCompania.mockClear();
    await recobrarAlReemplazarImpuesto(tx('100000'), 'imp-1', QUIEN);
    expect(valorCobrado()).toBe(100000);
  });

  it('sin salidas vivas (antes del corte, autogestionado): no cobra aunque el valor cambie', async () => {
    d.revertirSalidas.mockResolvedValue([]);
    await recobrarAlReemplazarImpuesto(tx('100000'), 'imp-1', QUIEN, '120000');
    expect(d.cobrarCompania).not.toHaveBeenCalled();
  });

  it('(A6) periodo cerrado: lanza antes de devolver o cobrar nada', async () => {
    d.exigirSalidasReversibles.mockRejectedValue(new Error('periodo_cerrado'));
    await expect(recobrarAlReemplazarImpuesto(tx('100000'), 'imp-1', QUIEN, '120000')).rejects.toThrow('periodo_cerrado');
    expect(d.revertirSalidas).not.toHaveBeenCalled();
    expect(d.cobrarCompania).not.toHaveBeenCalled();
  });

  it('bloquea el trámite antes de tocar la bolsa (orden de locks)', async () => {
    await recobrarAlReemplazarImpuesto(tx('100000'), 'imp-1', QUIEN, '120000');
    expect(bloq.bloquearTramite.mock.invocationCallOrder[0]).toBeLessThan(d.revertirSalidas.mock.invocationCallOrder[0]!);
  });
});
