// Épica #14712 (Q2) — latido: barrido completo en el slot, incremental el resto de latidos; la marca de la pasada solo
// avanza si nada falló ni se llenó un lote; sin candado no se mueve.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const withLockMock = vi.fn();
vi.mock('../../src/shared/utils/lock.js', () => ({ withLock: (...a: unknown[]) => withLockMock(...a) }));
const configsMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js')>()),
  configsAbiertasEnMarcha: () => configsMock(),
}));
const slotMock = vi.fn();
const drenarMock = vi.fn();
const incMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.motor.js', () => ({
  encolarSlot: (...a: unknown[]) => slotMock(...a),
  encolarIncremental: (...a: unknown[]) => incMock(...a),
  drenarColaEnvioSoportes: (...a: unknown[]) => drenarMock(...a),
}));

const logInfo = vi.fn();
vi.mock('../../src/shared/logger.js', () => ({
  loggerFor: () => ({ info: (...a: unknown[]) => logInfo(...a), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }),
}));
const habilitadoMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.ajustes.js', () => ({
  motorEnvioHabilitado: () => habilitadoMock(),
}));

const cron = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.cron.js');

const cfg = (horas: number[]) => ({ id: 'cfg-1', companiaId: 7, estado: 'activa', tiposSoporte: ['soat'], horas });
const T0 = new Date('2026-12-10T13:30:00Z'); // 08:30 Bogotá
const T1 = new Date(T0.getTime() + 60_000);
const min = (n: number) => n * 60_000;

beforeEach(() => {
  vi.clearAllMocks();
  cron.reiniciarEstadoCronEnvioSoportes();
  withLockMock.mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
  incMock.mockResolvedValue({ encolados: 1, completo: true });
  slotMock.mockResolvedValue(3);
});

describe('desdeIncremental', () => {
  it('la pasada anterior menos el margen', () => {
    expect(cron.desdeIncremental(T1, T0).getTime()).toBe(T0.getTime() - cron.MARGEN_INCREMENTAL_MS);
  });
  it('al arrancar (sin marca) y con marca muy vieja: nunca más atrás que la ventana máxima', () => {
    expect(cron.desdeIncremental(T1, null).getTime()).toBe(T1.getTime() - cron.VENTANA_MAX_INCREMENTAL_MS);
    expect(cron.desdeIncremental(T1, new Date(T1.getTime() - min(600))).getTime())
      .toBe(T1.getTime() - cron.VENTANA_MAX_INCREMENTAL_MS);
  });
});

describe('encolarSlotsEnCurso', () => {
  it('fuera de la hora del slot: pasada incremental (latencia ≤ 1 latido), sin barrido', async () => {
    configsMock.mockResolvedValue([cfg([14])]);
    expect(await cron.encolarSlotsEnCurso(T0)).toBe(1);
    expect(slotMock).not.toHaveBeenCalled();
    expect(incMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'cfg-1' }),
      new Date(T0.getTime() - cron.VENTANA_MAX_INCREMENTAL_MS), T0);
    // El siguiente latido mira desde la pasada anterior (menos el margen).
    await cron.encolarSlotsEnCurso(T1);
    expect(incMock.mock.calls[1][1]).toEqual(new Date(T0.getTime() - cron.MARGEN_INCREMENTAL_MS));
  });
  it('en la hora del slot con la corrida libre: barrido completo de recuperación, sin incremental', async () => {
    configsMock.mockResolvedValue([cfg([8])]);
    expect(await cron.encolarSlotsEnCurso(T0)).toBe(3);
    expect(slotMock).toHaveBeenCalledTimes(1);
    expect(incMock).not.toHaveBeenCalled();
  });
  it('en la hora del slot con la corrida ya reclamada: sigue el incremental', async () => {
    configsMock.mockResolvedValue([cfg([8])]);
    slotMock.mockResolvedValue(null);
    expect(await cron.encolarSlotsEnCurso(T0)).toBe(1);
    expect(incMock).toHaveBeenCalledTimes(1);
  });
  it('una compañía que falla no frena a las demás, y la marca no avanza', async () => {
    configsMock.mockResolvedValue([cfg([14]), { ...cfg([14]), id: 'cfg-2', companiaId: 8 }]);
    incMock.mockRejectedValueOnce(new Error('x')).mockResolvedValue({ encolados: 2, completo: true });
    expect(await cron.encolarSlotsEnCurso(T0)).toBe(2);
    await cron.encolarSlotsEnCurso(T1);
    expect(incMock.mock.calls[2][1]).toEqual(new Date(T1.getTime() - cron.VENTANA_MAX_INCREMENTAL_MS));
  });
  it('lote lleno: la marca no avanza (la siguiente pasada vuelve a mirar)', async () => {
    configsMock.mockResolvedValue([cfg([14])]);
    incMock.mockResolvedValueOnce({ encolados: 500, completo: false });
    await cron.encolarSlotsEnCurso(T0);
    await cron.encolarSlotsEnCurso(T1);
    expect(incMock.mock.calls[1][1]).toEqual(new Date(T1.getTime() - cron.VENTANA_MAX_INCREMENTAL_MS));
  });
  it('sin candado (otra instancia): null y la marca no se mueve', async () => {
    configsMock.mockResolvedValue([cfg([14])]);
    withLockMock.mockResolvedValueOnce(null);
    expect(await cron.encolarSlotsEnCurso(T0)).toBeNull();
    await cron.encolarSlotsEnCurso(T1);
    expect(incMock.mock.calls[0][1]).toEqual(new Date(T1.getTime() - cron.VENTANA_MAX_INCREMENTAL_MS));
  });
});

// Interruptor del latido: ajuste del sistema (o variable por defecto), consultado en CADA latido; el timer arranca siempre.
describe('interruptor del latido', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    cron.stopEnvioSoportesCron();
  });

  it('el timer se programa siempre, sin depender de ENVIO_SOPORTES_CRON', () => {
    vi.useFakeTimers();
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    cron.startEnvioSoportesCron();
    cron.startEnvioSoportesCron(); // idempotente
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    cron.stopEnvioSoportesCron();
    expect(clearIntervalSpy).toHaveBeenCalledWith(setIntervalSpy.mock.results[0].value);
  });

  const DRENADO_VACIO = { tomadas: 0, enviados: 0, reintentos: 0, cerradas: 0, bloqueado: null };

  it('apagado: NO encola (ni slot ni incremental) pero SÍ drena (lo manual/reenvío que quedó en cola)', async () => {
    habilitadoMock.mockResolvedValue(false);
    drenarMock.mockResolvedValue({ ...DRENADO_VACIO, tomadas: 2, enviados: 2 });
    const r = await cron.latidoEnvioSoportes(T0);
    expect(r.resultado).toBe('apagado');
    expect(r.drenado).toMatchObject({ tomadas: 2, enviados: 2 });
    expect(withLockMock).not.toHaveBeenCalled();
    expect(slotMock).not.toHaveBeenCalled();
    expect(incMock).not.toHaveBeenCalled();
    expect(drenarMock).toHaveBeenCalledTimes(1);
  });

  it('apagado: dos latidos drenan dos manuales pendientes y no mueven la marca incremental', async () => {
    habilitadoMock.mockResolvedValue(false);
    drenarMock.mockResolvedValueOnce({ ...DRENADO_VACIO, tomadas: 1, enviados: 1 })
      .mockResolvedValueOnce({ ...DRENADO_VACIO, tomadas: 1, enviados: 1 });
    await cron.latidoEnvioSoportes(T0);
    await cron.latidoEnvioSoportes(T1);
    expect(drenarMock).toHaveBeenCalledTimes(2);
    // al encender, la ventana incremental sigue siendo la máxima (la marca no avanzó mientras estuvo apagado)
    habilitadoMock.mockResolvedValue(true);
    configsMock.mockResolvedValue([cfg([9])]);
    drenarMock.mockResolvedValue(DRENADO_VACIO);
    await cron.latidoEnvioSoportes(T1);
    expect(incMock.mock.calls[0][1]).toEqual(new Date(T1.getTime() - cron.VENTANA_MAX_INCREMENTAL_MS));
  });

  it('apagado y sin remitente (estado por defecto): no loguea en cada latido; con filas tomadas sí', async () => {
    habilitadoMock.mockResolvedValue(false);
    drenarMock.mockResolvedValue({ ...DRENADO_VACIO, bloqueado: 'sin_from' });
    await cron.latidoEnvioSoportes(T0);
    await cron.latidoEnvioSoportes(T1);
    expect(logInfo.mock.calls.filter((c) => c[1] === 'cron envío de soportes')).toHaveLength(0);
    drenarMock.mockResolvedValue({ ...DRENADO_VACIO, tomadas: 1, enviados: 1 });
    await cron.latidoEnvioSoportes(T1);
    expect(logInfo.mock.calls.filter((c) => c[1] === 'cron envío de soportes')).toHaveLength(1);
  });

  it('encendido por BD: encola y drena; apagarlo en caliente deja de encolar pero sigue drenando', async () => {
    habilitadoMock.mockResolvedValue(true);
    configsMock.mockResolvedValue([]);
    drenarMock.mockResolvedValue({ tomadas: 0, enviados: 0, reintentos: 0, cerradas: 0 });
    expect((await cron.latidoEnvioSoportes(T0)).resultado).toBe('corrida');
    expect(drenarMock).toHaveBeenCalledTimes(1);
    habilitadoMock.mockResolvedValue(false);
    drenarMock.mockResolvedValue({ ...DRENADO_VACIO });
    expect((await cron.latidoEnvioSoportes(T1)).resultado).toBe('apagado');
    expect(slotMock).not.toHaveBeenCalled();
    expect(drenarMock).toHaveBeenCalledTimes(2);
  });
});
