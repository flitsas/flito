// Épica #14821, RN-JER-15 — `resolverVinculoTrasCambioDeCliente`: resuelve el vínculo sin esperar la lectura y FALLA ABIERTA
// (RN-JER-9): nunca lanza y el log lleva solo el nombre del error (nada de NIT, nombre ni documento).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const transactionMock = vi.fn();
const warnMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({ db: { transaction: transactionMock }, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({
  logger: { info: vi.fn(), warn: warnMock, error: vi.fn(), debug: vi.fn() },
  loggerFor: () => ({ info: vi.fn(), warn: warnMock, error: vi.fn(), debug: vi.fn() }),
}));

const { resolverVinculoTrasCambioDeCliente } = await import('../../src/modules/flito-sync/flit2-jerarquia.js');

beforeEach(() => { transactionMock.mockReset(); warnMock.mockReset(); });

describe('resolverVinculoTrasCambioDeCliente (RN-JER-15)', () => {
  it('resuelve los vínculos: abre la transacción de resolverVinculos', async () => {
    transactionMock.mockResolvedValue({ filas: 0, cambiadas: 0 });
    await expect(resolverVinculoTrasCambioDeCliente()).resolves.toBeUndefined();
    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(warnMock).not.toHaveBeenCalled();
  });

  it('falla abierta: si la BD lanza, no lanza y loguea solo el nombre del error, sin PII', async () => {
    const e = new Error('connection terminated NIT 900123456 Acme SAS');
    e.name = 'ConnectionError';
    transactionMock.mockRejectedValue(e);
    await expect(resolverVinculoTrasCambioDeCliente()).resolves.toBeUndefined();
    expect(warnMock).toHaveBeenCalledTimes(1);
    const [datos, mensaje] = warnMock.mock.calls[0]!;
    expect(datos).toEqual({ error: 'ConnectionError' });
    expect(JSON.stringify([datos, mensaje])).not.toMatch(/900123456|Acme/);
  });

  it('un valor lanzado que no es Error tampoco se propaga ni se vuelca al log', async () => {
    transactionMock.mockRejectedValue('texto con 900123456');
    await expect(resolverVinculoTrasCambioDeCliente()).resolves.toBeUndefined();
    expect(warnMock.mock.calls[0]![0]).toEqual({ error: 'desconocido' });
  });
});
