// Épica #14911 (ADR-0061, PR c1) — cron de Informes (§4.4): tabla de `ultimo_resultado` (avanza / no avanza), el
// programado nace por revisar y no se envía solo (D-c1: el cron no encola nada), 2 generaciones por latido (S-c3),
// espera de 5 min tras un transitorio (S-c4), cortes omitidos fuera de 72 h, puerta apagada, retención en el latido.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  generar: vi.fn(), drenar: vi.fn(), retener: vi.fn(), lock: vi.fn(), env: { INFORMES_CRON: false, INFORMES_CRON_TICK_MS: 60_000 },
}));
vi.mock('../../src/db/client.js', () => ({ db: { select: vi.fn(), update: vi.fn(), insert: vi.fn() }, getPoolStats: vi.fn() }));
vi.mock('../../src/config/env.js', () => ({ env: m.env }));
vi.mock('../../src/shared/utils/lock.js', () => ({ withLock: m.lock }));
// `flito-informes.errors.js` re-exporta errores de Torre/Jerarquía, cuyo grafo llega a `shared/redis.js`: sin este mock el
// cliente ioredis real intenta conectar al cargar y, sin Redis (CI), deja «Unhandled Rejection MaxRetriesPerRequestError».
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/modules/flito-informes/flito-informes.generar.service.js', () => ({ generarInforme: m.generar }));
vi.mock('../../src/modules/flito-informes/flito-informes.outbox.js', () => ({
  drenarColaInformes: m.drenar, repoOutbox: { retener: m.retener },
}));

const cron = await import('../../src/modules/flito-informes/flito-informes.cron.js');
const E = await import('../../src/modules/flito-informes/flito-informes.errors.js');

const bog = (s: string) => new Date(`${s}-05:00`);
const AHORA = bog('2026-12-11T09:00:00');
const prog = (c: Partial<import('../../src/modules/flito-informes/flito-informes.cron.js').ProgramacionActiva> = {}) => ({
  id: 'p1', companiaId: 42, modeloId: 'm1', modeloValido: true, frecuencia: 'diaria' as const, diaDelMes: null, hora: 7,
  vigenteDesde: bog('2026-12-01T00:00:00'), ultimoCorteEn: bog('2026-12-10T07:00:00'), ...c,
});

let avanzar: ReturnType<typeof vi.fn>;
let transitorio: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.restoreAllMocks();
  for (const f of [m.generar, m.drenar, m.retener, m.lock]) f.mockReset();
  cron.reiniciarEstadoCronInformes();
  m.lock.mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
  m.generar.mockResolvedValue({ id: 'i1' });
  m.drenar.mockResolvedValue({ bloqueado: null, agotadas: 0, tomadas: 0, enviadas: 0, reintentos: 0, errores: 0 });
  m.retener.mockResolvedValue(0);
  vi.spyOn(cron.repoCron, 'existeCorte').mockResolvedValue(false);
  avanzar = vi.spyOn(cron.repoCron, 'avanzar').mockResolvedValue() as never;
  transitorio = vi.spyOn(cron.repoCron, 'marcarTransitorio').mockResolvedValue() as never;
});

const activas = (...ps: ReturnType<typeof prog>[]) => vi.spyOn(cron.repoCron, 'programacionesActivas').mockResolvedValue(ps);

describe('resultadoDeCorte (tabla §4.4)', () => {
  const unico = Object.assign(new Error('dup'), { code: '23505', constraint: 'uq_flito_informes_corte_programado' });
  it.each([
    ['generado', null, 'generado', true],
    ['23505 del corte (otro pod)', unico, 'ya_generado', true],
    ['sin operación', new E.InformeSinDatosError(), 'sin_datos', true],
    ['cliente sin datos fiscales', new E.ClienteSinDatosFiscalesError(), 'cliente_sin_datos_fiscales', true],
    ['cliente borrado', new E.ClienteNoEncontradoError(), 'cliente_no_disponible', true],
    ['modelo eliminado', new E.ModeloNoEncontradoError(), 'sin_modelo', true],
    ['render ocupado', new E.RenderOcupadoError(), 'error_transitorio', false],
    ['render fallido', new E.RenderFallidoError(), 'error_transitorio', false],
    ['motor no disponible', new E.TorreClienteNoDisponibleError(), 'error_transitorio', false],
    ['S3/BD', new Error('ECONNRESET'), 'error_transitorio', false],
  ])('%s → %s (avanza: %s)', (_t, err, resultado, avanza) => {
    expect(cron.resultadoDeCorte(err)).toEqual({ resultado, avanza });
  });
});

describe('generarCortesVencidos', () => {
  it('genera el corte vencido como `programado` sin usuario (nace por revisar) y avanza con `generado`', async () => {
    activas(prog());
    const r = await cron.generarCortesVencidos(AHORA);
    expect(m.generar).toHaveBeenCalledWith({
      companiaId: 42, modeloId: 'm1', desde: '2026-12-10', hasta: '2026-12-10', origen: 'programado', programacionId: 'p1',
      usuarioId: null, hoy: '2026-12-11',
    });
    expect(avanzar).toHaveBeenCalledWith('p1', bog('2026-12-11T07:00:00'), 'generado');
    expect(r).toMatchObject({ generados: 1, procesados: 1, transitorios: 0 });
  });
  it('D-c1: el cron no encola ningún envío (solo genera); el drenaje es aparte', async () => {
    activas(prog());
    await cron.generarCortesVencidos(AHORA);
    expect(m.drenar).not.toHaveBeenCalled();
  });
  it('fallo transitorio: NO avanza, marca `error_transitorio` y espera 5 min por programación', async () => {
    activas(prog());
    m.generar.mockRejectedValue(new E.RenderOcupadoError());
    await cron.generarCortesVencidos(AHORA);
    expect(avanzar).not.toHaveBeenCalled();
    expect(transitorio).toHaveBeenCalledWith('p1');
    m.generar.mockClear();
    await cron.generarCortesVencidos(new Date(AHORA.getTime() + 4 * 60_000));
    expect(m.generar).not.toHaveBeenCalled();
    m.generar.mockResolvedValue({ id: 'i1' });
    await cron.generarCortesVencidos(new Date(AHORA.getTime() + 5 * 60_000));
    expect(m.generar).toHaveBeenCalledOnce();
    expect(avanzar).toHaveBeenCalledWith('p1', bog('2026-12-11T07:00:00'), 'generado');
  });
  it.each([
    [new E.InformeSinDatosError(), 'sin_datos'],
    [new E.ClienteSinDatosFiscalesError(), 'cliente_sin_datos_fiscales'],
    [new E.ClienteNoEncontradoError(), 'cliente_no_disponible'],
  ])('%s avanza el corte con su resultado', async (err, resultado) => {
    activas(prog());
    m.generar.mockRejectedValue(err);
    await cron.generarCortesVencidos(AHORA);
    expect(avanzar).toHaveBeenCalledWith('p1', bog('2026-12-11T07:00:00'), resultado);
    expect(transitorio).not.toHaveBeenCalled();
  });
  it('sin modelo válido: `sin_modelo` y avanza, sin generar', async () => {
    activas(prog({ modeloValido: false }));
    await cron.generarCortesVencidos(AHORA);
    expect(m.generar).not.toHaveBeenCalled();
    expect(avanzar).toHaveBeenCalledWith('p1', bog('2026-12-11T07:00:00'), 'sin_modelo');
  });
  it('pre-chequeo: el corte ya existe → `ya_generado` sin renderizar', async () => {
    activas(prog());
    vi.spyOn(cron.repoCron, 'existeCorte').mockResolvedValue(true);
    await cron.generarCortesVencidos(AHORA);
    expect(m.generar).not.toHaveBeenCalled();
    expect(avanzar).toHaveBeenCalledWith('p1', bog('2026-12-11T07:00:00'), 'ya_generado');
  });
  it('S-c3: como mucho 2 generaciones por latido en todo el proceso; lo demás queda para el siguiente', async () => {
    activas(prog({ ultimoCorteEn: bog('2026-12-08T07:00:00') }), prog({ id: 'p2' }));
    const r = await cron.generarCortesVencidos(AHORA);
    expect(m.generar).toHaveBeenCalledTimes(2);
    expect(m.generar.mock.calls.map((c) => c[0].desde)).toEqual(['2026-12-08', '2026-12-09']);
    expect(r?.generados).toBe(2);
  });
  it('cortes anteriores a 72 h: `cortes_omitidos` hasta el último omitido, sin generarlos', async () => {
    activas(prog({ ultimoCorteEn: bog('2026-12-01T07:00:00') }));
    await cron.generarCortesVencidos(AHORA);
    expect(avanzar.mock.calls[0]).toEqual(['p1', bog('2026-12-08T07:00:00'), 'cortes_omitidos']);
    expect(m.generar.mock.calls.map((c) => c[0].desde)).toEqual(['2026-12-08', '2026-12-09']);
  });
  it('otra instancia tiene el candado → null', async () => {
    m.lock.mockResolvedValue(null);
    expect(await cron.generarCortesVencidos(AHORA)).toBeNull();
  });
});

describe('latido y puerta', () => {
  it('latido: cortes → drenaje → retención (D-c11)', async () => {
    activas();
    const r = await cron.latidoInformes(AHORA);
    expect(r.resultado).toBe('corrida');
    expect(m.drenar).toHaveBeenCalledOnce();
    expect(m.retener).toHaveBeenCalledWith(AHORA);
  });
  it('puerta apagada por defecto: no arranca ningún temporizador', () => {
    const si = vi.spyOn(globalThis, 'setInterval');
    m.env.INFORMES_CRON = false;
    cron.startInformesCron();
    expect(si).not.toHaveBeenCalled();
    m.env.INFORMES_CRON = true;
    cron.startInformesCron();
    expect(si).toHaveBeenCalledWith(expect.any(Function), 60_000);
    cron.stopInformesCron();
    m.env.INFORMES_CRON = false;
  });
});
