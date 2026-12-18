// Épica #15147 (ADR-0066, PR 2) — el latido del cron: apagado = no-op, sin configuración = no-op, lock perdido = no-op, sin solapes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
const lineas: unknown[][] = [];
const logMock = {
  info: (...a: unknown[]) => { lineas.push(a); }, warn: (...a: unknown[]) => { lineas.push(a); },
  error: (...a: unknown[]) => { lineas.push(a); }, debug: (...a: unknown[]) => { lineas.push(a); },
};
vi.mock('../../../src/shared/logger.js', () => ({ loggerFor: () => logMock, logger: logMock }));

const h = vi.hoisted(() => ({
  withLock: vi.fn(), ingerir: vi.fn(), configurada: vi.fn(), activa: vi.fn(),
}));
// El interruptor vive en BD y se lee en CADA latido (0381).
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.config.js', () => ({ ingestaActivaEnBd: h.activa }));
vi.mock('../../../src/shared/utils/lock.js', () => ({ withLock: h.withLock }));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.ingesta.js', () => ({
  ingerirConexionesDue: h.ingerir, ingestaConfigurada: h.configurada,
}));

const { env } = await import('../../../src/config/env.js');
const C = await import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.cron.js');
const e = env as unknown as Record<string, unknown>;

const RESUMEN = { conexiones: 2, ok: 2, sinRemitentes: 0, pausadas: 0, transitorias: 0, mensajes: 3, adjuntos: 1 };

beforeEach(() => {
  vi.restoreAllMocks();
  lineas.length = 0;
  h.withLock.mockReset(); h.ingerir.mockReset(); h.configurada.mockReset(); h.activa.mockReset();
  h.activa.mockResolvedValue(true);
  h.configurada.mockResolvedValue(true);
  h.withLock.mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
  h.ingerir.mockResolvedValue(RESUMEN);
  e.OUTLOOK_INGESTA_TICK_MS = 60_000;
  C.reiniciarEstadoCronOutlookIngesta();
});
afterEach(() => { C.stopOutlookIngestaCron(); vi.useRealTimers(); });

describe('latidoOutlookIngesta', () => {
  it('apagado en BD: no-op, sin candado ni lectura', async () => {
    h.activa.mockResolvedValue(false);
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'apagado' });
    expect(h.withLock).not.toHaveBeenCalled();
    expect(h.ingerir).not.toHaveBeenCalled();
  });

  it('encendido: toma el candado `flito-outlook-ingesta` con TTL mayor que el presupuesto del latido y devuelve el resumen', async () => {
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'corrida', resumen: RESUMEN });
    expect(h.withLock).toHaveBeenCalledWith('flito-outlook-ingesta', C.LOCK_TTL_OUTLOOK_INGESTA_MS, expect.any(Function));
    expect(C.LOCK_OUTLOOK_INGESTA.length).toBeLessThanOrEqual(50);
    expect(C.LOCK_TTL_OUTLOOK_INGESTA_MS).toBeGreaterThan(10 * 60_000);
    expect(h.ingerir).toHaveBeenCalledTimes(1);
  });

  it('lock perdido (otra réplica lo tiene): no-op, no lee ningún buzón', async () => {
    h.withLock.mockResolvedValue(null);
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'lock_perdido' });
    expect(h.ingerir).not.toHaveBeenCalled();
  });

  it('sin configuración del ambiente: no-op SIN tomar el candado', async () => {
    h.configurada.mockResolvedValue(false);
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'sin_config' });
    expect(h.withLock).not.toHaveBeenCalled();
  });

  it('sin solapes: un latido en vuelo hace que el siguiente salga con en_vuelo', async () => {
    let liberar!: () => void;
    h.ingerir.mockReturnValue(new Promise((r) => { liberar = () => r(RESUMEN); }));
    const primero = C.latidoOutlookIngesta();
    await Promise.resolve();
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'en_vuelo' });
    liberar();
    expect((await primero).resultado).toBe('corrida');
    expect((await C.latidoOutlookIngesta()).resultado).toBe('corrida');
  });

  it('un fallo no sube: resultado fallo, el siguiente latido vuelve a correr y el log no lleva el mensaje del error', async () => {
    h.ingerir.mockRejectedValueOnce(new Error('detalle con ana@empresa.com'));
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'fallo' });
    expect(JSON.stringify(lineas)).not.toContain('ana@empresa.com');
    expect((await C.latidoOutlookIngesta()).resultado).toBe('corrida');
  });

  it('el interruptor se lee de BD en CADA latido: apagado → no corre; encendido → corre; cambia entre ticks sin reiniciar', async () => {
    h.activa.mockResolvedValueOnce(false).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'apagado' });
    expect(h.ingerir).not.toHaveBeenCalled();
    expect((await C.latidoOutlookIngesta()).resultado).toBe('corrida');
    expect(h.ingerir).toHaveBeenCalledTimes(1);
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'apagado' });
    expect(h.ingerir).toHaveBeenCalledTimes(1);
    expect(h.activa).toHaveBeenCalledTimes(3);
  });

  it('un fallo al leer el interruptor de BD no lanza: resultado fallo, sin candado, y el siguiente latido se recupera', async () => {
    h.activa.mockRejectedValueOnce(new Error('connection terminated: detalle con ana@empresa.com'));
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'fallo' });
    expect(h.withLock).not.toHaveBeenCalled();
    expect(JSON.stringify(lineas)).not.toContain('ana@empresa.com');
    expect((await C.latidoOutlookIngesta()).resultado).toBe('corrida');
  });

  it('el valor de OUTLOOK_INGESTA_CRON del ambiente NO cuenta: solo manda la BD', async () => {
    e.OUTLOOK_INGESTA_CRON = 'true';
    h.activa.mockResolvedValue(false);
    expect(await C.latidoOutlookIngesta()).toEqual({ resultado: 'apagado' });
    delete e.OUTLOOK_INGESTA_CRON;
  });
});

describe('start/stop', () => {
  it('apagado en BD: start programa igual el latido, pero cada tick es no-op y no toma el candado', async () => {
    vi.useFakeTimers();
    h.activa.mockResolvedValue(false);
    e.OUTLOOK_INGESTA_TICK_MS = 10_000;
    C.startOutlookIngestaCron();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.activa).toHaveBeenCalledTimes(6);
    expect(h.withLock).not.toHaveBeenCalled();
  });

  it('encendir desde la BD con el latido ya programado surte efecto en el siguiente tick (sin reiniciar)', async () => {
    vi.useFakeTimers();
    h.activa.mockResolvedValue(false);
    e.OUTLOOK_INGESTA_TICK_MS = 10_000;
    C.startOutlookIngestaCron();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(h.ingerir).not.toHaveBeenCalled();
    h.activa.mockResolvedValue(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.ingerir).toHaveBeenCalledTimes(1);
  });

  it('encendido: late cada OUTLOOK_INGESTA_TICK_MS, start es idempotente y stop lo detiene', async () => {
    vi.useFakeTimers();
    e.OUTLOOK_INGESTA_TICK_MS = 10_000;
    C.startOutlookIngestaCron();
    C.startOutlookIngestaCron();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.ingerir).toHaveBeenCalledTimes(3);
    C.stopOutlookIngestaCron();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.ingerir).toHaveBeenCalledTimes(3);
  });
});
