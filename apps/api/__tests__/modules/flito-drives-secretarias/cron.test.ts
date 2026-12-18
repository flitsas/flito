// Épica #15149 (ADR-0067 D7/D9, bloque 2) — cron multi-conexión: «debida» por hora fija (Bogotá) o intervalo, primer encendido =
// marcar visto SIN OCR (y sin repetirlo), solo se procesa lo que no tiene fila, un archivo o una conexión que fallan no tumban al
// resto, fallo de acceso → `error_acceso` (o solo se anota si es del ambiente), `withLock` y puerta positiva `DRIVES_SECRETARIAS_CRON`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  colas: { select: [] as unknown[] },
  set: [] as Array<Record<string, unknown>>,
  db: { select: vi.fn(), update: vi.fn() },
  lock: vi.fn(), crear: vi.fn(), omitidos: vi.fn(), procesar: vi.fn(),
  estado: { lockOk: true },
}));

vi.mock('../../../src/db/client.js', () => ({ db: h.db }));
vi.mock('../../../src/shared/utils/lock.js', () => ({
  withLock: (nombre: string, ttl: number, fn: () => Promise<unknown>) => { h.lock(nombre, ttl); return h.estado.lockOk ? fn() : Promise.resolve(null); },
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.js', () => ({ crearAdaptador: h.crear }));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.procesar.js', () => ({
  contextoSistema: () => ({ derechos: { username: 'cron:drives-secretarias' }, impuestos: { username: 'cron:drives-secretarias' } }),
  marcarOmitidos: h.omitidos, procesarArchivoDeConexion: h.procesar,
}));

import { env } from '../../../src/config/env.js';
import { DrivesEncKeyError } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.cifrado.js';
import {
  barrerConexion, esDebida, ahoraEnBogota, startDrivesSecretariasCron, stopDrivesSecretariasCron, tickDrivesSecretarias,
  MAX_ARCHIVOS_POR_BARRIDO,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.cron.js';
import {
  DriveAccesoDenegadoError, DriveProcesandoError, DriveSecretariasNoConfiguradoError,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.errors.js';

// 14:00Z = 09:00 en Bogotá (UTC-5, sin horario de verano).
const NUEVE_BOGOTA = new Date('2035-03-01T14:00:00.000Z');
const meta = (id: string) => ({ fileId: id, nombre: `${id}.pdf`, tamanoBytes: 1, modificadoEn: null, modificadoPor: null });
const fila = (extra: Record<string, unknown> = {}) => ({
  id: 'C1', estado: 'activa', automatico: true, autoModo: 'hora_fija', autoHora: 9, autoIntervaloMinutos: null,
  autoArrancadoEn: new Date('2035-02-01T00:00:00Z'), lastPollAt: null, ...extra,
}) as never;
const adaptador = (pdfs: unknown[]) => ({ listarPdfs: vi.fn().mockResolvedValue(pdfs), descargar: vi.fn(), probar: vi.fn() });
const original = { cron: env.DRIVES_SECRETARIAS_CRON, tick: env.DRIVES_SECRETARIAS_TICK_MS };

beforeEach(() => {
  h.colas.select.length = 0; h.set.length = 0; h.estado.lockOk = true;
  for (const f of [h.lock, h.crear, h.omitidos, h.procesar]) f.mockReset();
  // `select().from().where()` se espera directo (ledger) o con `.limit()` (conexiones): ambos sacan de la misma cola.
  h.db.select.mockReset().mockImplementation(() => ({
    from: () => ({ where: () => {
      const r = h.colas.select.length ? h.colas.select.shift() : [];
      return Object.assign(Promise.resolve(r), { limit: () => Promise.resolve(r) });
    } }),
  }));
  h.db.update.mockReset().mockImplementation(() => ({ set: (v: Record<string, unknown>) => { h.set.push(v); return { where: async () => undefined }; } }));
});
afterEach(() => { env.DRIVES_SECRETARIAS_CRON = original.cron; env.DRIVES_SECRETARIAS_TICK_MS = original.tick; stopDrivesSecretariasCron(); vi.useRealTimers(); });

describe('esDebida', () => {
  it('ahoraEnBogota: hora y día de Bogotá, no de UTC (y medianoche es 0, no 24)', () => {
    expect(ahoraEnBogota(NUEVE_BOGOTA)).toEqual({ dia: '2035-03-01', hora: 9 });
    expect(ahoraEnBogota(new Date('2035-03-01T03:30:00Z'))).toEqual({ dia: '2035-02-28', hora: 22 });
    expect(ahoraEnBogota(new Date('2035-03-01T05:10:00Z'))).toEqual({ dia: '2035-03-01', hora: 0 });
  });
  it('hora_fija: toca solo a la hora de Bogotá y UNA vez al día', () => {
    expect(esDebida(fila(), NUEVE_BOGOTA)).toBe(true);
    expect(esDebida(fila(), new Date('2035-03-01T15:00:00Z'))).toBe(false); // 10:00 Bogotá
    expect(esDebida(fila(), new Date('2035-03-01T13:59:00Z'))).toBe(false); // 08:59 Bogotá
    // ya corrió hoy (a las 09:01 Bogotá) → no repite dentro de la misma hora
    expect(esDebida(fila({ lastPollAt: new Date('2035-03-01T14:01:00Z') }), new Date('2035-03-01T14:30:00Z'))).toBe(false);
    // corrió ayer → toca
    expect(esDebida(fila({ lastPollAt: new Date('2035-02-28T14:01:00Z') }), NUEVE_BOGOTA)).toBe(true);
    // cerca de medianoche UTC pero distinto día de Bogotá: el «hoy» es el de Bogotá
    expect(esDebida(fila({ autoHora: 22, lastPollAt: new Date('2035-03-01T02:30:00Z') }), new Date('2035-03-02T03:30:00Z'))).toBe(true);
  });
  it('intervalo: toca cuando pasaron los minutos desde last_poll_at (o nunca se sondeó)', () => {
    const f = (min: number | null, ultimo: Date | null) => fila({ autoModo: 'intervalo', autoHora: null, autoIntervaloMinutos: min, lastPollAt: ultimo });
    expect(esDebida(f(30, null), NUEVE_BOGOTA)).toBe(true);
    expect(esDebida(f(30, new Date(NUEVE_BOGOTA.getTime() - 29 * 60_000)), NUEVE_BOGOTA)).toBe(false);
    expect(esDebida(f(30, new Date(NUEVE_BOGOTA.getTime() - 30 * 60_000)), NUEVE_BOGOTA)).toBe(true);
    expect(esDebida(f(null, null), NUEVE_BOGOTA)).toBe(false);
  });
  it('sin `auto_arrancado_en` SIEMPRE toca (el primer encendido no espera a su hora)', () => {
    expect(esDebida(fila({ autoArrancadoEn: null }), new Date('2035-03-01T20:00:00Z'))).toBe(true);
    expect(esDebida(fila({ autoArrancadoEn: null, autoModo: 'intervalo', lastPollAt: new Date(), autoIntervaloMinutos: 1440 }), new Date())).toBe(true);
  });
  it('modo desconocido o hora nula → no toca', () => {
    expect(esDebida(fila({ autoModo: null }), NUEVE_BOGOTA)).toBe(false);
    expect(esDebida(fila({ autoHora: null }), NUEVE_BOGOTA)).toBe(false);
  });
});

describe('barrerConexion — primer encendido (D9)', () => {
  it('marca los PDF existentes como `omitido` SIN procesar, fija auto_arrancado_en y last_poll_at', async () => {
    h.crear.mockResolvedValue(adaptador([meta('a'), meta('b')]));
    h.omitidos.mockResolvedValue(2);
    const r = await barrerConexion(fila({ autoArrancadoEn: null }), undefined, NUEVE_BOGOTA);
    expect(r).toEqual({ omitidos: 2, procesados: 0, fallidos: 0, falloAcceso: null });
    expect(h.omitidos).toHaveBeenCalledWith('C1', [meta('a'), meta('b')]);
    expect(h.procesar).not.toHaveBeenCalled();
    expect(h.set[0]).toEqual({ autoArrancadoEn: NUEVE_BOGOTA, lastPollAt: NUEVE_BOGOTA, lastErrorCode: null });
  });
  it('ya arrancada (apagar y volver a encender) NO re-omite: procesa solo lo nuevo', async () => {
    h.crear.mockResolvedValue(adaptador([meta('a')]));
    h.colas.select.push([]);
    h.procesar.mockResolvedValue({});
    await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.omitidos).not.toHaveBeenCalled();
    expect(h.procesar).toHaveBeenCalledTimes(1);
  });
});

describe('barrerConexion — procesamiento', () => {
  it('procesa SOLO los PDF sin fila (los `error` y `omitido` cuentan como vistos), del más viejo al más nuevo, y actualiza last_poll_at', async () => {
    h.crear.mockResolvedValue(adaptador([meta('nuevo2'), meta('hecho'), meta('conError'), meta('nuevo1')]));
    h.colas.select.push([{ f: 'hecho' }, { f: 'conError' }]);
    h.procesar.mockResolvedValue({});
    const r = await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.procesar.mock.calls.map((c) => c[2])).toEqual(['nuevo1', 'nuevo2']);
    expect(h.procesar.mock.calls[0]![3]).toMatchObject({ meta: meta('nuevo1') });
    expect(r).toMatchObject({ procesados: 2, fallidos: 0 });
    expect(h.set.at(-1)).toEqual({ lastPollAt: NUEVE_BOGOTA, lastErrorCode: null });
  });
  it('un archivo que falla no detiene a los demás; el que otro proceso tiene en curso no cuenta como fallo', async () => {
    h.crear.mockResolvedValue(adaptador([meta('c'), meta('b'), meta('a')]));
    h.procesar
      .mockRejectedValueOnce(new Error('OCR caído'))         // a
      .mockRejectedValueOnce(new DriveProcesandoError())     // b
      .mockResolvedValueOnce({});                            // c
    const r = await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.procesar).toHaveBeenCalledTimes(3);
    expect(r).toMatchObject({ procesados: 1, fallidos: 1 });
  });
  it('tope de archivos por barrido', async () => {
    h.crear.mockResolvedValue(adaptador(Array.from({ length: MAX_ARCHIVOS_POR_BARRIDO + 30 }, (_, i) => meta(`f${i}`))));
    h.procesar.mockResolvedValue({});
    await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.procesar).toHaveBeenCalledTimes(MAX_ARCHIVOS_POR_BARRIDO);
  });
  it('usa el usuario sistema del cron como contexto', async () => {
    h.crear.mockResolvedValue(adaptador([meta('a')]));
    h.procesar.mockResolvedValue({});
    await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.procesar.mock.calls[0]![3].ctx.derechos.username).toBe('cron:drives-secretarias');
  });
});

describe('barrerConexion — fallos de acceso', () => {
  it('el proveedor rechaza → `error_acceso` + código corto + last_poll_at; no procesa ni marca nada', async () => {
    h.crear.mockResolvedValue({ listarPdfs: vi.fn().mockRejectedValue(new DriveAccesoDenegadoError('acceso_denegado')) });
    const r = await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(r.falloAcceso).toBe('acceso_denegado');
    expect(h.set[0]).toEqual({ estado: 'error_acceso', lastErrorCode: 'acceso_denegado', lastPollAt: NUEVE_BOGOTA });
    expect(h.procesar).not.toHaveBeenCalled();
    expect(h.omitidos).not.toHaveBeenCalled();
  });
  it('credenciales propias ilegibles al crear el adaptador → también `error_acceso`', async () => {
    h.crear.mockRejectedValue(new DriveAccesoDenegadoError('credenciales_invalidas'));
    await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.set[0]).toMatchObject({ estado: 'error_acceso', lastErrorCode: 'credenciales_invalidas' });
  });
  it('identidad global o llave sin configurar (del ambiente) → NO cambia el estado: solo anota `no_configurado`', async () => {
    for (const e of [new DriveSecretariasNoConfiguradoError(), new DrivesEncKeyError()]) {
      h.set.length = 0;
      h.crear.mockRejectedValue(e);
      const r = await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
      expect(r.falloAcceso).toBe('no_configurado');
      expect(h.set[0]).toEqual({ lastErrorCode: 'no_configurado', lastPollAt: NUEVE_BOGOTA });
    }
  });
});

describe('tickDrivesSecretarias', () => {
  it('corre bajo `withLock("flito-drives-secretarias")`; si otra réplica tiene el candado, no toca la base', async () => {
    h.estado.lockOk = false;
    expect(await tickDrivesSecretarias(NUEVE_BOGOTA)).toBeNull();
    expect(h.lock).toHaveBeenCalledWith('flito-drives-secretarias', expect.any(Number));
    expect(h.db.select).not.toHaveBeenCalled();
  });
  it('solo barre las DEBIDAS', async () => {
    h.colas.select.push([fila({ id: 'debida' }), fila({ id: 'otra-hora', autoHora: 3 }), fila({ id: 'ya-corrio', lastPollAt: new Date('2035-03-01T14:00:30Z') })], []);
    h.crear.mockResolvedValue(adaptador([]));
    const r = await tickDrivesSecretarias(NUEVE_BOGOTA);
    expect(r).toMatchObject({ conexiones: 3, debidas: 1 });
    expect(h.crear).toHaveBeenCalledTimes(1);
  });
  it('aislamiento: una conexión que revienta (BD) no impide barrer la siguiente; una sin acceso se cuenta aparte', async () => {
    h.colas.select.push([fila({ id: 'rota' }), fila({ id: 'sin-acceso' }), fila({ id: 'sana' })], []);
    h.crear
      .mockRejectedValueOnce(new DriveAccesoDenegadoError('x'))                      // `rota`: el UPDATE del error_acceso revienta (BD caída)
      .mockRejectedValueOnce(new DriveAccesoDenegadoError('carpeta_no_encontrada'))  // `sin-acceso`
      .mockResolvedValueOnce(adaptador([meta('a')]));                                // `sana`
    h.procesar.mockResolvedValue({});
    h.db.update.mockImplementationOnce(() => { throw new Error('BD caída'); });
    const r = await tickDrivesSecretarias(NUEVE_BOGOTA);
    expect(r).toMatchObject({ debidas: 3, procesados: 1, fallidos: 1, sinAcceso: 1 });
    expect(h.procesar).toHaveBeenCalledTimes(1);
  });
  it('sin conexiones → resumen sin trabajo', async () => {
    h.colas.select.push([]);
    expect(await tickDrivesSecretarias(NUEVE_BOGOTA)).toMatchObject({ conexiones: 0, debidas: 0, procesados: 0 });
  });
});

describe('startDrivesSecretariasCron — puerta positiva', () => {
  it('apagado salvo true/1: no programa nada', () => {
    vi.useFakeTimers();
    const espia = vi.spyOn(globalThis, 'setInterval');
    env.DRIVES_SECRETARIAS_CRON = false;
    startDrivesSecretariasCron();
    expect(espia).not.toHaveBeenCalled();
    espia.mockRestore();
  });
  it('encendido: un latido cada DRIVES_SECRETARIAS_TICK_MS que corre el tick bajo candado; stop lo detiene; no se duplica', async () => {
    vi.useFakeTimers();
    env.DRIVES_SECRETARIAS_CRON = true;
    env.DRIVES_SECRETARIAS_TICK_MS = 20_000;
    h.colas.select.push([]);
    startDrivesSecretariasCron();
    startDrivesSecretariasCron();
    await vi.advanceTimersByTimeAsync(19_999);
    expect(h.lock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(h.lock).toHaveBeenCalledTimes(1);
    stopDrivesSecretariasCron();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.lock).toHaveBeenCalledTimes(1);
  });
});
