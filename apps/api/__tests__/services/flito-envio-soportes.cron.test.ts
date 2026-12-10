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
const incMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.motor.js', () => ({
  encolarSlot: (...a: unknown[]) => slotMock(...a),
  encolarIncremental: (...a: unknown[]) => incMock(...a),
  drenarColaEnvioSoportes: vi.fn(),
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

// B2-11 — puerta `ENVIO_SOPORTES_CRON` (patrón de env.ops08 / privacy.cron): `env` se evalúa al importar, así que cada
// caso muta process.env y re-importa con vi.resetModules(). Por defecto APAGADO: solo 'true' o '1' lo encienden.
describe('ENVIO_SOPORTES_CRON — puerta del latido', () => {
  const ORIGINAL = process.env.ENVIO_SOPORTES_CRON;
  const fijar = (v: string | undefined) => {
    if (v === undefined) delete process.env.ENVIO_SOPORTES_CRON;
    else process.env.ENVIO_SOPORTES_CRON = v;
  };
  const cargar = async (v: string | undefined) => {
    fijar(v);
    vi.resetModules();
    const { env } = await import('../../src/config/env.js');
    const mod = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.cron.js');
    return { env, mod };
  };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    fijar(ORIGINAL);
    vi.resetModules();
  });

  it.each([undefined, '', 'false', '0', 'TRUE', 'yes', 'si'])('valor %j → false y no programa el latido', async (v) => {
    vi.useFakeTimers();
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const { env, mod } = await cargar(v);
    expect(env.ENVIO_SOPORTES_CRON).toBe(false);
    mod.startEnvioSoportesCron();
    expect(setIntervalSpy).not.toHaveBeenCalled();
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    mod.stopEnvioSoportesCron();
    expect(clearIntervalSpy).not.toHaveBeenCalled(); // no había latido que detener
  });

  it.each(['true', '1'])('valor %j → true y programa el latido cada ENVIO_SOPORTES_TICK_MS', async (v) => {
    vi.useFakeTimers();
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const { env, mod } = await cargar(v);
    expect(env.ENVIO_SOPORTES_CRON).toBe(true);
    mod.startEnvioSoportesCron();
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(setIntervalSpy.mock.calls[0][1]).toBe(env.ENVIO_SOPORTES_TICK_MS);
    // Idempotente: un segundo arranque no programa otro latido.
    mod.startEnvioSoportesCron();
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    mod.stopEnvioSoportesCron();
    expect(clearIntervalSpy).toHaveBeenCalledWith(setIntervalSpy.mock.results[0].value);
  });
});
