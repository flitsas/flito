// Épica #14712 — con el motor apagado, un envío manual/reenvío sobre un trámite con una pendiente `automatico` la
// promueve (no queda absorbida); con el motor encendido, o con una pendiente manual previa, sigue siendo `ya_en_cola`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

const executeMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({ db: { execute: (...a: unknown[]) => executeMock(...a) } }));
const habilitadoMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.ajustes.js', () => ({
  motorEnvioHabilitado: () => habilitadoMock(),
}));
const { encolarEnvioSoportes } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.cola.js');
const dialecto = new PgDialect();
const sqlDe = (n: number) => dialecto.sqlToQuery(executeMock.mock.calls[n][0]).sql.replace(/\s+/g, ' ');
const E = { tramiteId: '11111111-1111-4111-8111-111111111111', companiaId: 7, firmaSoportes: 'f'.repeat(64) };

beforeEach(() => { vi.clearAllMocks(); executeMock.mockResolvedValue([{ id: 'x' }]); });

describe('encolarEnvioSoportes con el interruptor', () => {
  it('apagado + manual: promueve la automática pendiente', async () => {
    habilitadoMock.mockResolvedValue(false);
    expect((await encolarEnvioSoportes({ ...E, origenCola: 'manual', solicitadoPorId: 3 })).insertado).toBe(true);
    expect(sqlDe(0)).toContain("DO UPDATE SET origen_cola = EXCLUDED.origen_cola");
  });
  it('apagado + automática esperando un reintento: queda vencida ya, aunque apagado el latido solo drene lo no automático', async () => {
    habilitadoMock.mockResolvedValue(false);
    await encolarEnvioSoportes({ ...E, origenCola: 'manual', solicitadoPorId: 3 });
    expect(sqlDe(0)).toContain('proximo_intento_en = EXCLUDED.proximo_intento_en');
  });
  it('apagado + reenvío: también promueve', async () => {
    habilitadoMock.mockResolvedValue(false);
    await encolarEnvioSoportes({ ...E, origenCola: 'reenvio', solicitadoPorId: 3 });
    expect(sqlDe(0)).toContain('DO UPDATE');
  });
  it('apagado + pendiente manual previa (sin fila devuelta): sigue siendo no insertado → ya_en_cola', async () => {
    habilitadoMock.mockResolvedValue(false);
    executeMock.mockResolvedValue([]);
    expect(await encolarEnvioSoportes({ ...E, origenCola: 'manual' })).toEqual({ insertado: false, id: null });
  });
  it('encendido: DO NOTHING como siempre', async () => {
    habilitadoMock.mockResolvedValue(true);
    await encolarEnvioSoportes({ ...E, origenCola: 'manual' });
    expect(sqlDe(0)).toContain('DO NOTHING');
  });
  it('el encolado automático nunca promueve ni consulta el interruptor', async () => {
    await encolarEnvioSoportes({ ...E, origenCola: 'automatico' });
    expect(habilitadoMock).not.toHaveBeenCalled();
    expect(sqlDe(0)).toContain('DO NOTHING');
  });
});
