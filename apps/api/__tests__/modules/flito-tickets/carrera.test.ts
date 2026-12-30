// Épica #15202 — la carrera que una sola conexión no puede provocar (`flito-tickets.pg.test.ts` corre en una transacción): las dos
// personas leyeron la misma versión y la otra guardó entre la lectura y el UPDATE, que ya no encuentra la fila.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chain } from '../../helpers/db.js';

const tx = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn(), insert: vi.fn(), delete: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({
  db: { transaction: (cb: (t: typeof tx) => unknown) => cb(tx) }, getPoolStats: vi.fn(),
}));
const { resolverTicket } = await import('../../../src/modules/flito-tickets/flito-tickets.gestion.js');

describe('dos personas a la vez', () => {
  beforeEach(() => { for (const f of Object.values(tx)) f.mockReset(); });

  it('el UPDATE sin filas es 409 con lo que quedó guardado, y no escribe bitácora', async () => {
    const leido = { id: 't', numero: 100001, estado: 'en_gestion', motivoEspera: null, asignableId: null, version: 3, ciclo: 1 };
    tx.select.mockReturnValueOnce(chain([leido])).mockReturnValueOnce(chain([{ ...leido, estado: 'resuelto', version: 4 }]));
    tx.update.mockReturnValue(chain([]));
    await expect(resolverTicket('t', { version: 3, mensajePublico: 'Listo' }, 1))
      .rejects.toMatchObject({ codigo: 'ticket_cambio', estado: 'resuelto', version: 4 });
    expect(tx.update).toHaveBeenCalledTimes(1);
    expect(tx.insert).not.toHaveBeenCalled();
  });
});
