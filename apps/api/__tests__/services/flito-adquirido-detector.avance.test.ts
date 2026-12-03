// Épica #14596, bloque 6b — desglose del universo del intento del detector (migración 0337).
//
// `recorrerDetectorAdquirido` fija en el avance, en el MISMO volcado inicial, el total y su desglose:
// `total_soat` = largo del censo de SOAT solicitados y `total_derechos` = largo de la cola de derechos.
// Corrida, reintentos automáticos y reintento manual pasan todos por ahí. Datos SINTÉTICOS: solo conteos.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { setMock, whereMock, updateMock } = vi.hoisted(() => {
  const whereMock = vi.fn().mockResolvedValue(undefined);
  const setMock = vi.fn(() => ({ where: whereMock }));
  const updateMock = vi.fn(() => ({ set: setMock }));
  return { setMock, whereMock, updateMock };
});

vi.mock('../../src/db/client.js', () => ({
  db: { update: updateMock },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));

const CERO = { considerados: 0, verificados: 0, pendientes: 0, cambiaron: 0, adquiridos: 0, motivos: {} };
const { censoMock, derechosMock } = vi.hoisted(() => ({ censoMock: vi.fn(), derechosMock: vi.fn() }));

vi.mock('../../src/modules/flito-soat/flito-soat-vigencia.service.js', () => ({
  PRESUPUESTO_CORRIDA_MS: 60_000,
  leerCensoVigencia: censoMock,
  recorrerVigenciaSoat: vi.fn(async () => ({ ...CERO })),
}));
vi.mock('../../src/modules/flito-adquirido-detector/flito-adquirido-derechos.recorrido.js', () => ({
  derechosPorVerificar: derechosMock,
  recorrerDerechosPorVerificar: vi.fn(async () => ({ ...CERO })),
}));

const { AvanceIntento } = await import('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.avance.js');
const { recorrerDetectorAdquirido } = await import('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.service.js');

const DIA = '2026-12-03';

beforeEach(() => {
  setMock.mockClear();
  whereMock.mockClear();
  updateMock.mockClear();
});

describe('AvanceIntento — desglose del universo (bloque 6b)', () => {
  it('con desglose, el volcado escribe `totalSoat` y `totalDerechos` junto al total', async () => {
    const avance = new AvanceIntento(DIA, 1);
    avance.fijarTotal(7, { soat: 3, derechos: 4 });
    await avance.volcar();
    expect(setMock).toHaveBeenCalledTimes(1);
    expect(setMock.mock.calls[0]![0]).toMatchObject({ total: 7, totalSoat: 3, totalDerechos: 4 });
  });

  it('sin desglose (otros llamadores), el volcado no toca las columnas del desglose', async () => {
    const avance = new AvanceIntento(DIA, 2);
    avance.fijarTotal(5);
    await avance.volcar();
    const valores = setMock.mock.calls[0]![0] as Record<string, unknown>;
    expect(valores).toMatchObject({ total: 5 });
    expect(valores).not.toHaveProperty('totalSoat');
    expect(valores).not.toHaveProperty('totalDerechos');
  });
});

describe('recorrerDetectorAdquirido — persiste el desglose en el volcado inicial', () => {
  it.each([
    ['la corrida', 1],
    ['un reintento automático', 3],
    ['el reintento manual', 5],
  ])('%s (intento %i): total_soat = censo SOAT, total_derechos = cola de derechos', async (_t, intento) => {
    censoMock.mockResolvedValueOnce([{ id: 'v1' }, { id: 'v2' }]);
    derechosMock.mockResolvedValueOnce([{ id: 'd1' }, { id: 'd2' }, { id: 'd3' }, { id: 'd4' }, { id: 'd5' }]);
    const avance = new AvanceIntento(DIA, intento);
    await recorrerDetectorAdquirido({ dia: DIA, intento } as never, { avance });
    // MUTANTE — invertir o sumar los dos censos en una sola columna: la bandeja no cuadraría con el desglose.
    expect(setMock.mock.calls[0]![0]).toMatchObject({ total: 7, totalSoat: 2, totalDerechos: 5 });
  });

  it('censos vacíos → desglose en cero (conocido), no NULL', async () => {
    censoMock.mockResolvedValueOnce([]);
    derechosMock.mockResolvedValueOnce([]);
    await recorrerDetectorAdquirido({ dia: DIA, intento: 1 } as never, { avance: new AvanceIntento(DIA, 1) });
    expect(setMock.mock.calls[0]![0]).toMatchObject({ total: 0, totalSoat: 0, totalDerechos: 0 });
  });
});
