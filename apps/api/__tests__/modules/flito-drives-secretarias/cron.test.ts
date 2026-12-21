// Épica #15149 (ADR-0067 D7/D9, bloque 2) — cron multi-conexión: «debida» por hora fija (Bogotá) o intervalo, primer encendido =
// marcar visto SIN OCR (y sin repetirlo), solo se procesa lo que no tiene fila, un archivo o una conexión que fallan no tumban al
// resto, fallo de acceso → `error_acceso` (o solo se anota si es del ambiente), `withLock` y puerta positiva `DRIVES_SECRETARIAS_CRON`.
// D14 (RN-DRVC-8): línea base por carpeta, transición de conexiones ya arrancadas, sello de subcarpetas y candidatos en todo el árbol.
// El recorrido (`recorrido.ts`) y el registro (`carpetas.ts`) se sustituyen: aquí se prueba la regla de la línea base del cron.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  colas: { select: [] as unknown[] },
  set: [] as Array<Record<string, unknown>>,
  db: { select: vi.fn(), update: vi.fn() },
  lock: vi.fn(), crear: vi.fn(), omitidos: vi.fn(), procesar: vi.fn(), recorrer: vi.fn(), estados: vi.fn(), raiz: vi.fn(),
  estado: { lockOk: true },
}));

vi.mock('../../../src/db/client.js', () => ({ db: h.db }));
vi.mock('../../../src/shared/utils/lock.js', () => ({
  withLock: (nombre: string, ttl: number, fn: () => Promise<unknown>) => { h.lock(nombre, ttl); return h.estado.lockOk ? fn() : Promise.resolve(null); },
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.js', () => ({ crearAdaptador: h.crear }));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.carpetas.js', () => ({
  asegurarRaiz: h.raiz, estadosDelLedger: h.estados, guardarRutaRaiz: async () => undefined,
  conexionSellada: (f: { autoArrancadoEn: unknown; subcarpetasArrancadoEn: unknown }) => f.autoArrancadoEn != null && f.subcarpetasArrancadoEn != null,
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.recorrido.js', () => ({ recorrerArbol: h.recorrer, LIMITE_BARRIDO: 5000 }));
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
const meta = (id: string, modificadoEn: string | null = null) => ({ fileId: id, nombre: `${id}.pdf`, tamanoBytes: 1, modificadoEn, modificadoPor: null });
const ARRANCADA = new Date('2035-02-01T00:00:00Z');
const fila = (extra: Record<string, unknown> = {}) => ({
  id: 'C1', estado: 'activa', automatico: true, autoModo: 'hora_fija', autoHora: 9, autoIntervaloMinutos: null,
  autoArrancadoEn: ARRANCADA, subcarpetasArrancadoEn: ARRANCADA, lastPollAt: null, ...extra,
}) as never;
const RAIZ = { id: 'R0', proveedorCarpetaId: 'P-RAIZ', profundidad: 0, lineaBaseEn: null, rutaProveedor: null };
const carpeta = (id: string, lineaBaseEn: Date | null) => ({ id, proveedorCarpetaId: `P-${id}`, profundidad: 1, lineaBaseEn });
interface Sub { fila: ReturnType<typeof carpeta>; pdfs: unknown[]; truncado?: boolean; recortado?: boolean; ruta?: string }
const recorrido = (raizPdfs: unknown[], subs: Sub[] = [], extra: Record<string, unknown> = {}) => ({
  raiz: { fila: RAIZ, ruta: null, pdfs: raizPdfs, truncado: false, recortado: false },
  subcarpetas: subs.map((x) => ({ truncado: false, recortado: false, ruta: `Raíz › ${x.fila.id}`, ...x })),
  corte: null, completo: true, saltadas: 0, listados: 1 + subs.length, paginas: 1 + subs.length, ...extra,
});
/** Adaptador y recorrido de un barrido; `vistos` = fileIds que ya tienen fila en el ledger. */
function preparar(rec: ReturnType<typeof recorrido>, vistos: string[] = []): void {
  h.crear.mockResolvedValue({ listarHijos: vi.fn(), descargar: vi.fn(), probar: vi.fn(), rutaRaizConocida: () => null });
  h.recorrer.mockResolvedValue(rec);
  h.estados.mockResolvedValue(new Map(vistos.map((f) => [f, { id: `L-${f}`, estado: 'omitido' }])));
}
const adaptador = (pdfs: unknown[]) => { preparar(recorrido(pdfs)); return { listarHijos: vi.fn() }; };
/** El último `set` sobre la conexión (lleva `lastPollAt`). */
const setConexion = () => h.set.filter((v) => 'lastPollAt' in v).at(-1);
const original = { cron: env.DRIVES_SECRETARIAS_CRON, tick: env.DRIVES_SECRETARIAS_TICK_MS };

beforeEach(() => {
  h.colas.select.length = 0; h.set.length = 0; h.estado.lockOk = true;
  for (const f of [h.lock, h.crear, h.omitidos, h.procesar, h.recorrer, h.estados, h.raiz]) f.mockReset();
  h.raiz.mockResolvedValue(RAIZ);
  h.omitidos.mockImplementation(async (_c: string, pdfs: unknown[]) => pdfs.length);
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
    // D14: sin sello de subcarpetas (transición) tampoco espera a la agenda.
    expect(esDebida(fila({ subcarpetasArrancadoEn: null }), new Date('2035-03-01T20:00:00Z'))).toBe(true);
    expect(esDebida(fila({ autoArrancadoEn: null, autoModo: 'intervalo', lastPollAt: new Date(), autoIntervaloMinutos: 1440 }), new Date())).toBe(true);
  });
  it('modo desconocido o hora nula → no toca', () => {
    expect(esDebida(fila({ autoModo: null }), NUEVE_BOGOTA)).toBe(false);
    expect(esDebida(fila({ autoHora: null }), NUEVE_BOGOTA)).toBe(false);
  });
});

describe('barrerConexion — primer encendido y transición (RN-DRVC-8)', () => {
  it('primer encendido: raíz y subcarpetas pendientes se dan por vistas SIN OCR, reciben línea base y se sellan ambos sellos', async () => {
    const sub = carpeta('S1', null);
    preparar(recorrido([meta('a'), meta('b')], [{ fila: sub, pdfs: [meta('s')] }]));
    const r = await barrerConexion(fila({ autoArrancadoEn: null, subcarpetasArrancadoEn: null }), undefined, NUEVE_BOGOTA);
    expect(r).toMatchObject({ omitidos: 3, procesados: 0, sellado: true, corte: null });
    expect(h.omitidos).toHaveBeenCalledWith('C1', [meta('a'), meta('b')], { id: 'R0', ruta: null });
    expect(h.omitidos).toHaveBeenCalledWith('C1', [meta('s')], { id: 'S1', ruta: 'Raíz › S1' });
    expect(h.procesar).not.toHaveBeenCalled();
    expect(h.set).toContainEqual({ lineaBaseEn: NUEVE_BOGOTA });
    expect(setConexion()).toEqual({ lastPollAt: NUEVE_BOGOTA, lastErrorCode: null, subcarpetasArrancadoEn: NUEVE_BOGOTA, autoArrancadoEn: NUEVE_BOGOTA });
  });
  it('transición (raíz arrancada, sin sello de subcarpetas): subcarpetas → omitido, la raíz NO se re-omite ni se procesa lo nuevo, y sella', async () => {
    preparar(recorrido([meta('nuevoRaiz')], [{ fila: carpeta('S1', null), pdfs: [meta('viejo')] }]));
    const r = await barrerConexion(fila({ subcarpetasArrancadoEn: null }), undefined, NUEVE_BOGOTA);
    expect(h.omitidos).toHaveBeenCalledTimes(1);
    expect(h.omitidos).toHaveBeenCalledWith('C1', [meta('viejo')], { id: 'S1', ruta: 'Raíz › S1' });
    expect(h.procesar).not.toHaveBeenCalled();
    expect(r.sellado).toBe(true);
    expect(setConexion()).toEqual({ lastPollAt: NUEVE_BOGOTA, lastErrorCode: null, subcarpetasArrancadoEn: NUEVE_BOGOTA, autoArrancadoEn: ARRANCADA });
  });
  it('un barrido incompleto (corte o carpetas sin leer) NO sella: el siguiente tick continúa', async () => {
    preparar(recorrido([], [{ fila: carpeta('S1', null), pdfs: [] }], { completo: false, corte: 'proveedor_no_disponible' }));
    const r = await barrerConexion(fila({ subcarpetasArrancadoEn: null }), undefined, NUEVE_BOGOTA);
    expect(r).toMatchObject({ sellado: false, corte: 'proveedor_no_disponible' });
    expect(setConexion()).toEqual({ lastPollAt: NUEVE_BOGOTA, lastErrorCode: null });
  });
  it('carpeta pendiente que supera el tope: se marca lo visto pero NO recibe línea base (falla cerrada) y se anota', async () => {
    preparar(recorrido([], [{ fila: carpeta('S1', null), pdfs: [meta('x')], truncado: true }]));
    const r = await barrerConexion(fila({ subcarpetasArrancadoEn: null }), undefined, NUEVE_BOGOTA);
    expect(r.carpetasExcedenTope).toBe(1);
    expect(h.set).not.toContainEqual({ lineaBaseEn: NUEVE_BOGOTA });
  });
  it('ya sellada (apagar y volver a encender) NO re-omite la raíz: procesa solo lo nuevo', async () => {
    adaptador([meta('a')]);
    h.procesar.mockResolvedValue({});
    await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.omitidos).not.toHaveBeenCalled();
    expect(h.procesar).toHaveBeenCalledTimes(1);
  });
});

describe('barrerConexion — procesamiento (conexión sellada)', () => {
  it('procesa SOLO los PDF sin fila, en raíz y carpetas con línea base, del más viejo al más nuevo de TODO el árbol, con su carpeta', async () => {
    const nueva = carpeta('S1', new Date('2035-03-01T14:00:00Z'));
    preparar(recorrido(
      [meta('nuevo2', '2035-02-02'), meta('hecho', '2035-01-01')],
      [{ fila: nueva, pdfs: [meta('nuevo1', '2035-02-01'), meta('conError', '2035-01-02')] }],
    ), ['hecho', 'conError']);
    h.procesar.mockResolvedValue({});
    const r = await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.procesar.mock.calls.map((c) => c[2])).toEqual(['nuevo1', 'nuevo2']);
    expect(h.procesar.mock.calls[0]![3]).toMatchObject({ meta: meta('nuevo1', '2035-02-01'), carpeta: { proveedorId: 'P-S1', id: 'S1', ruta: 'Raíz › S1' } });
    expect(h.procesar.mock.calls[1]![3]).toMatchObject({ carpeta: { proveedorId: 'P-RAIZ', id: 'R0', ruta: null } });
    expect(r).toMatchObject({ procesados: 2, fallidos: 0, sellado: false });
    expect(setConexion()).toEqual({ lastPollAt: NUEVE_BOGOTA, lastErrorCode: null });
  });
  it('carpeta pendiente en una conexión sellada (reincluida): lo que tiene se da por visto, no se procesa, y recibe línea base', async () => {
    preparar(recorrido([], [{ fila: carpeta('S1', null), pdfs: [meta('viejo')] }]));
    await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.omitidos).toHaveBeenCalledWith('C1', [meta('viejo')], { id: 'S1', ruta: 'Raíz › S1' });
    expect(h.procesar).not.toHaveBeenCalled();
    expect(h.set).toContainEqual({ lineaBaseEn: NUEVE_BOGOTA });
  });
  it('corte del proveedor en una subcarpeta: se procesa lo reunido (conexión sellada) y el resumen lo dice', async () => {
    preparar(recorrido([meta('a')], [], { corte: 'proveedor_no_disponible', completo: false }));
    h.procesar.mockResolvedValue({});
    const r = await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(r).toMatchObject({ procesados: 1, corte: 'proveedor_no_disponible', falloAcceso: null });
    expect(setConexion()).not.toHaveProperty('estado');
  });
  it('un archivo que falla no detiene a los demás; el que otro proceso tiene en curso no cuenta como fallo', async () => {
    adaptador([meta('c', '3'), meta('b', '2'), meta('a', '1')]);
    h.procesar
      .mockRejectedValueOnce(new Error('OCR caído'))         // a
      .mockRejectedValueOnce(new DriveProcesandoError())     // b
      .mockResolvedValueOnce({});                            // c
    const r = await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.procesar).toHaveBeenCalledTimes(3);
    expect(r).toMatchObject({ procesados: 1, fallidos: 1 });
  });
  it('tope de archivos por barrido', async () => {
    adaptador(Array.from({ length: MAX_ARCHIVOS_POR_BARRIDO + 30 }, (_, i) => meta(`f${i}`)));
    h.procesar.mockResolvedValue({});
    await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.procesar).toHaveBeenCalledTimes(MAX_ARCHIVOS_POR_BARRIDO);
  });
  it('usa el usuario sistema del cron como contexto', async () => {
    adaptador([meta('a')]);
    h.procesar.mockResolvedValue({});
    await barrerConexion(fila(), undefined, NUEVE_BOGOTA);
    expect(h.procesar.mock.calls[0]![3].ctx.derechos.username).toBe('cron:drives-secretarias');
  });
});

describe('barrerConexion — fallos de acceso', () => {
  it('la RAÍZ rechaza → `error_acceso` + código corto + last_poll_at; no procesa ni marca nada', async () => {
    preparar(recorrido([]));
    h.recorrer.mockRejectedValue(new DriveAccesoDenegadoError('acceso_denegado'));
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
  it('un fallo que no es del acceso (BD) NO marca `error_acceso`: se propaga', async () => {
    h.raiz.mockRejectedValue(new Error('BD caída'));
    await expect(barrerConexion(fila(), undefined, NUEVE_BOGOTA)).rejects.toThrow('BD caída');
    expect(h.set).toHaveLength(0);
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
    adaptador([]);
    const r = await tickDrivesSecretarias(NUEVE_BOGOTA);
    expect(r).toMatchObject({ conexiones: 3, debidas: 1 });
    expect(h.crear).toHaveBeenCalledTimes(1);
  });
  it('aislamiento: una conexión que revienta (BD) no impide barrer la siguiente; una sin acceso se cuenta aparte', async () => {
    h.colas.select.push([fila({ id: 'rota' }), fila({ id: 'sin-acceso' }), fila({ id: 'sana' })], []);
    adaptador([meta('a')]); // `sana` (por defecto)
    h.crear
      .mockRejectedValueOnce(new DriveAccesoDenegadoError('x'))                      // `rota`: el UPDATE del error_acceso revienta (BD caída)
      .mockRejectedValueOnce(new DriveAccesoDenegadoError('carpeta_no_encontrada')); // `sin-acceso`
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
