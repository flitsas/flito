// Épica #15021, bloque 5 (delta §3.3; P-B5-4) — La PROGRAMACIÓN de las alertas diarias de logística: ventana de las
// 07:00 (hora de Bogotá), solo en día hábil (fin de semana y festivo de Operaciones, fuera), una vez al día por proceso
// (`ya_corrio_hoy`, `en_vuelo`) y dentro del candado (`otra_instancia` sin él). El cálculo va simulado: lo mide
// `__tests__/db/flito-logistica.alertas.pg.test.ts`. Sin BD ni Redis.
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const withLockMock = vi.fn();
vi.mock('../../../src/shared/utils/lock.js', () => ({ withLock: (...a: unknown[]) => withLockMock(...a) }));
const festivosMock = vi.fn();
vi.mock('../../../src/modules/flito-logistica/flito-logistica-recogida.ots.js', () => ({
  festivosEntre: (...a: unknown[]) => festivosMock(...a),
}));
const encolarMock = vi.fn();
vi.mock('../../../src/modules/flito-logistica/flito-logistica-alertas.service.js', () => ({
  encolarAlertasLogistica: (...a: unknown[]) => encolarMock(...a),
}));
const dbFalsa = vi.hoisted(() => ({ falsa: true }));
vi.mock('../../../src/db/client.js', () => ({ db: dbFalsa, getPoolStats: vi.fn() }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));

const cron = await import('../../../src/modules/flito-logistica/flito-logistica-alertas.cron.js');

// Bogotá = UTC−5 todo el año. El 16 de diciembre de 2026 es miércoles; el 19, sábado.
const MIERCOLES_0730 = new Date('2026-12-16T12:30:00Z');
const MIERCOLES_0755 = new Date('2026-12-16T12:55:00Z');
const MIERCOLES_0659 = new Date('2026-12-16T11:59:00Z');
const MIERCOLES_0800 = new Date('2026-12-16T13:00:00Z');
const JUEVES_0705 = new Date('2026-12-17T12:05:00Z');
const SABADO_0730 = new Date('2026-12-19T12:30:00Z');

const RESULTADO = {
  dia: '2026-12-16',
  porTipo: {
    alerta_sin_recoger: { grupos: 2, conCantidad: 2, creados: 5 }, alerta_ot_abierta: { grupos: 2, conCantidad: 1, creados: 3 },
    alerta_en_flit: { grupos: 1, conCantidad: 1, creados: 2 },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  cron.reiniciarEstadoAlertasLogistica();
  withLockMock.mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
  festivosMock.mockResolvedValue(new Set<string>());
  encolarMock.mockResolvedValue(RESULTADO);
});

describe('Épica #15021, bloque 5 — latido de las alertas de logística', () => {
  it('fuera de la ventana de 07:00 a 08:00 (hora de Bogotá) no lee festivos ni encola', async () => {
    for (const t of [MIERCOLES_0659, MIERCOLES_0800, new Date('2026-12-16T07:30:00Z') /* 02:30 Bogotá, 07:30 UTC */]) {
      expect([t.toISOString(), await cron.latidoAlertas(t)]).toEqual([t.toISOString(), 'fuera_de_ventana']);
    }
    expect(festivosMock).not.toHaveBeenCalled();
    expect(withLockMock).not.toHaveBeenCalled();
    expect(encolarMock).not.toHaveBeenCalled();
  });

  it('día hábil en la ventana: corre dentro del candado `flito-logistica-alertas` de 10 minutos, con el `ahora` del latido', async () => {
    expect(await cron.latidoAlertas(MIERCOLES_0730)).toBe('corrida');
    expect(festivosMock).toHaveBeenCalledWith(dbFalsa, '2026-12-16', '2026-12-16');
    expect(withLockMock).toHaveBeenCalledTimes(1);
    expect(withLockMock.mock.calls[0]!.slice(0, 2)).toEqual([cron.NOMBRE_LOCK_ALERTAS_LOGISTICA, cron.LOCK_TTL_ALERTAS_LOGISTICA_MS]);
    expect([cron.NOMBRE_LOCK_ALERTAS_LOGISTICA, cron.LOCK_TTL_ALERTAS_LOGISTICA_MS]).toEqual(['flito-logistica-alertas', 10 * 60_000]);
    expect(encolarMock).toHaveBeenCalledWith({ ahora: MIERCOLES_0730 });
    // El log: conteos por tipo, el día y el host. Nada más.
    const [campos] = logMock.info.mock.calls.at(-1)!;
    expect(campos).toMatchObject({ dia: '2026-12-16', 'alerta_sin_recoger.creados': 5, 'alerta_ot_abierta.conCantidad': 1, 'alerta_en_flit.creados': 2 });
    expect(Object.keys(campos as object).sort()).toEqual([
      'alerta_en_flit.conCantidad', 'alerta_en_flit.creados', 'alerta_en_flit.grupos',
      'alerta_ot_abierta.conCantidad', 'alerta_ot_abierta.creados', 'alerta_ot_abierta.grupos',
      'alerta_sin_recoger.conCantidad', 'alerta_sin_recoger.creados', 'alerta_sin_recoger.grupos', 'dia', 'host',
    ]);
  });

  it('`ya_corrio_hoy`: el latido siguiente del mismo día no vuelve a encolar; el día hábil siguiente, sí', async () => {
    expect(await cron.latidoAlertas(MIERCOLES_0730)).toBe('corrida');
    expect(await cron.latidoAlertas(MIERCOLES_0755)).toBe('ya_corrio_hoy');
    expect(encolarMock).toHaveBeenCalledTimes(1);
    expect(await cron.latidoAlertas(JUEVES_0705)).toBe('corrida');
    expect(encolarMock).toHaveBeenCalledTimes(2);
  });

  it('fin de semana: no avisa, no toma el candado y marca el día', async () => {
    expect(await cron.latidoAlertas(SABADO_0730)).toBe('no_habil');
    expect(withLockMock).not.toHaveBeenCalled();
    expect(encolarMock).not.toHaveBeenCalled();
    expect(await cron.latidoAlertas(new Date(SABADO_0730.getTime() + 5 * 60_000))).toBe('ya_corrio_hoy');
    expect(festivosMock).toHaveBeenCalledTimes(1);
  });

  it('festivo de Operaciones en día de semana: no avisa ni toma el candado', async () => {
    festivosMock.mockResolvedValue(new Set(['2026-12-16']));
    expect(await cron.latidoAlertas(MIERCOLES_0730)).toBe('no_habil');
    expect(withLockMock).not.toHaveBeenCalled();
    expect(encolarMock).not.toHaveBeenCalled();
    // El festivo es de ESE día: el jueves sin festivo corre.
    festivosMock.mockResolvedValue(new Set<string>());
    expect(await cron.latidoAlertas(JUEVES_0705)).toBe('corrida');
  });

  it('sin candado (otra instancia lo tiene): no encola y marca el día', async () => {
    withLockMock.mockResolvedValue(null);
    expect(await cron.latidoAlertas(MIERCOLES_0730)).toBe('otra_instancia');
    expect(encolarMock).not.toHaveBeenCalled();
    expect(await cron.latidoAlertas(MIERCOLES_0755)).toBe('ya_corrio_hoy');
  });

  it('`en_vuelo`: un segundo latido mientras corre el primero no encola otra vez', async () => {
    let soltar!: (v: unknown) => void;
    encolarMock.mockImplementation(() => new Promise((ok) => { soltar = ok; }));
    const primero = cron.latidoAlertas(MIERCOLES_0730);
    await vi.waitFor(() => expect(encolarMock).toHaveBeenCalledTimes(1));
    expect(await cron.latidoAlertas(MIERCOLES_0755)).toBe('en_vuelo');
    soltar(RESULTADO);
    expect(await primero).toBe('corrida');
    expect(encolarMock).toHaveBeenCalledTimes(1);
  });

  it('si la corrida falla, no marca el día: el latido siguiente de la ventana la reintenta; el log lleva solo el nombre del error', async () => {
    encolarMock.mockRejectedValueOnce(Object.assign(new Error('detalle que no debe salir'), { name: 'ErrorDePrueba' }));
    expect(await cron.latidoAlertas(MIERCOLES_0730)).toBe('fallo');
    expect(logMock.error).toHaveBeenCalledWith(expect.objectContaining({ dia: '2026-12-16', err: 'ErrorDePrueba' }), expect.any(String));
    expect(JSON.stringify(logMock.error.mock.calls)).not.toContain('detalle que no debe salir');
    expect(await cron.latidoAlertas(MIERCOLES_0755)).toBe('corrida');
    expect(encolarMock).toHaveBeenCalledTimes(2);
  });

  it('si leer los festivos falla, tampoco marca el día', async () => {
    festivosMock.mockRejectedValueOnce(new Error('sin base'));
    expect(await cron.latidoAlertas(MIERCOLES_0730)).toBe('fallo');
    expect(await cron.latidoAlertas(MIERCOLES_0755)).toBe('corrida');
  });
});

// Nota N2 de `max` (tanda 1): el latido de 5 minutos y su arranque y parada en `server.ts`, sin levantar el servidor.
describe('Épica #15021, bloque 5 — programación del cron de alertas (setInterval y server.ts)', () => {
  afterEach(() => {
    cron.stopLogisticaAlertasCron();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('`startLogisticaAlertasCron` programa UN latido cada 5 minutos (idempotente); `stop` lo limpia y el latido corre `latidoAlertas`', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T11:50:00Z') }); // 06:50 Bogotá: el primer latido (06:55) cae fuera de la ventana
    const programar = vi.spyOn(globalThis, 'setInterval');
    const limpiar = vi.spyOn(globalThis, 'clearInterval');
    cron.startLogisticaAlertasCron();
    cron.startLogisticaAlertasCron(); // segundo arranque: no programa otro
    expect(programar).toHaveBeenCalledTimes(1);
    expect(programar.mock.calls[0]![1]).toBe(5 * 60_000);
    expect(cron.LATIDO_ALERTAS_LOGISTICA_MS).toBe(5 * 60_000);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(festivosMock).not.toHaveBeenCalled(); // 06:55: fuera de la ventana, ni siquiera lee festivos
    vi.setSystemTime(MIERCOLES_0730);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(encolarMock).toHaveBeenCalledTimes(1);
    cron.stopLogisticaAlertasCron();
    expect(limpiar).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(encolarMock).toHaveBeenCalledTimes(1); // detenido: ningún latido más
  });

  it('`server.ts` lo arranca al escuchar y lo detiene en el apagado', () => {
    const fuente = readFileSync(new URL('../../../src/server.ts', import.meta.url), 'utf8');
    expect(fuente).toMatch(/import \{[^}]*startLogisticaAlertasCron, stopLogisticaAlertasCron,?[^}]*\} from '\.\/modules\/flito-logistica\/flito-logistica-alertas\.cron\.js'/);
    expect(fuente.match(/^\s*startLogisticaAlertasCron\(\);/gm)).toHaveLength(1);
    expect(fuente.match(/^\s*stopLogisticaAlertasCron\(\);/gm)).toHaveLength(1);
    expect(fuente.indexOf('startLogisticaAlertasCron();')).toBeLessThan(fuente.indexOf('stopLogisticaAlertasCron();'));
  });
});
