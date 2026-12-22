process.env.TZ = 'UTC';
// Bug #15217 — reintento de los pendientes que esperaban a su trámite: `flito-comprobantes.reintento.ts` y su cron. Cruce y
// decisión corren reales; `aplicar` se mockea (certificado en aplicar.test.ts). La condición, evaluada por PostgreSQL, está
// en migracion-0393.test.ts.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { crearEspia } from '../helpers/espia-drizzle.js';
import { renderizar, ligadoA } from '../helpers/sql-ligado.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const m = vi.hoisted(() => ({ lineas: [] as unknown[][], lockLibre: true }));
vi.mock('../../src/shared/logger.js', () => {
  const anotar = (...a: unknown[]) => { m.lineas.push(a); };
  const l = { info: anotar, warn: anotar, error: anotar, debug: () => {}, fatal: anotar, child: () => l };
  return { loggerFor: () => l, logger: l };
});
const withLockMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/shared/utils/lock.js', async (orig) => ({ ...await orig() as Record<string, unknown>, withLock: withLockMock }));
const streamMock = vi.fn();
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn(), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: streamMock }));
const leerMock = vi.fn();
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.ocr.js', () => ({ particionar: vi.fn(), leerSubDocumento: leerMock }));
const aplicarMock = vi.fn();
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.aplicar.js', async (orig) => ({ ...await orig() as Record<string, unknown>, aplicar: aplicarMock }));

const { env } = await import('../../src/config/env.js');
const { ComprobanteError } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');
const { CONDICION_REINTENTO } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.expr.js');
const { esRechazoDeNegocio, reintentarPendientes, LOTE_REINTENTO, PRESUPUESTO_REINTENTO_MS } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.reintento.js');
const { SoatError } = await import('../../src/modules/flito-soat/flito-soat-vigente.js');
const { DerechoError } = await import('../../src/modules/flito-derechos/flito-derechos.service.js');
const { BolsaError } = await import('../../src/modules/flito-bolsas/flito-bolsas.libro.js');
const { TramiteNoVigenteError } = await import('../../src/shared/tramite-vigente.js');
const cron = await import('../../src/modules/flito-comprobantes/flito-comprobantes-reintento.cron.js');
const { auditLogs, flitoComprobantes, flitoTramites } = await import('../../src/db/schema.js');

const [T_COMP, T_TRAM, T_AUD] = [flitoComprobantes, flitoTramites, auditLogs].map((t) => getTableName(t)) as [string, string, string];
const ID = '71030cce-1a4c-4fb6-855d-fcc80aadc4e9';
const ID2 = '81030cce-1a4c-4fb6-855d-fcc80aadc4e0';
const T1 = '5a3c4c2e-0f9b-4e6e-9a1d-2c3b4a5d6e7f';
const T2 = '6a3c4c2e-0f9b-4e6e-9a1d-2c3b4a5d6e70';
const PLACA = 'XYZ987';

const campo = (valor: string | null, confianza = 0.95) => ({ valor, confianza: valor === null ? 0 : confianza, confiable: valor !== null });
const fila = (over: Record<string, unknown> = {}) => ({
  extraccion: {
    tipoDocumento: campo('recibo_derecho'), esComprobantePago: campo('true'), concepto: campo('derecho'), placa: campo(PLACA), vin: campo(null),
    idFlit: campo(null), valorTotal: campo('90000'), fechaPago: campo('2026-12-01'), numeroDocumento: campo('R-1'), emisor: campo('Transito'),
  },
  extraccionDestino: { placa: campo(PLACA), valorTotal: campo('90000') },
  evidencia: { v: 1, placas: { claude: PLACA, local: PLACA, nombre: null }, claudeInconsistente: false, local: { estado: 'corrida', formato: 'derecho', valor: '90000', valorVerificado: true, esPago: true } },
  tramiteId: null, cruce: null, motivoPendiente: 'llave_no_cruza', subidoPorId: 7, subidoPorNombre: 'fin@flitsas.io', rol: 'financiera', ...over,
});
const tramite = (over: Record<string, unknown> = {}) => ({
  tramiteId: T1, idFlit: 'FLIT-1', placa: PLACA, vin: null, tipoTramite: 'TRASPASO', empresa: 'Acme', flitEstado: 'Aprobado', soatId: null, soatEstado: null,
  impuestosAutogestionable: false, organismoCodigo: '11001', organismoAutogestiona: false,
  impuestoEstado: null, derechoId: null, liquidacionId: null, docTramiteDigital: false, docLogistica: false, createdAt: new Date('2026-12-01T00:00:00Z'), ...over,
});
const espia = crearEspia(kdb);
const armar = (f: Record<string, unknown>, tramites: Record<string, unknown>[]) => kdb.when
  .selectOnce(T_COMP, [{ id: ID }]).selectOnce(T_COMP, [f]).select(T_TRAM, tramites).update(T_COMP, [{ id: ID }]);
const escritos = () => espia.updatesEn(T_COMP).map((u) => u.datos);
const nada = { aplicado: 0, en_espera: 0, fallido: 0, fallo_interno: 0, omitido: 0 };

beforeEach(() => {
  kdb.reset(); espia.reiniciar(); m.lineas = []; m.lockLibre = true;
  aplicarMock.mockReset().mockResolvedValue({}); leerMock.mockReset(); streamMock.mockReset();
  withLockMock.mockReset().mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => (m.lockLibre ? fn() : null));
  env.COMPROBANTES_AUTO_APLICAR = '1';
  env.COMPROBANTES_REINTENTO_CRON_ENABLED = false;
});
afterEach(() => {
  cron.stopComprobantesReintentoCron(); vi.useRealTimers(); vi.restoreAllMocks();
  // Nunca vuelve a leer el documento.
  expect(leerMock).not.toHaveBeenCalled();
  expect(streamMock).not.toHaveBeenCalled();
});

describe('quién entra', () => {
  it('la condición excluye el acumulado (NULL), lo bloqueado, lo decidido a mano, tres fallos y más de 60 días', () => {
    const { sql } = renderizar(CONDICION_REINTENTO as never);
    expect(sql).toContain(`"auto_estado" = 'habilitado'`);
    expect(sql).toContain(`in ('llave_no_cruza', 'destino_no_admite', 'cruce_ambiguo')`);
    expect(sql).toContain(`"created_at" >= now() - interval '60 days'`);
    expect(sql).toContain('"auto_fallos" < 3');
    expect(sql).toContain(`"cruce" is distinct from 'manual'`);
    expect(sql).toContain('confirmadoPor');
  });

  it('la lista y la relectura de cada fila usan esa misma condición', async () => {
    armar(fila(), []);
    await reintentarPendientes();
    const comunes = renderizar(CONDICION_REINTENTO as never).sql;
    const leidas = espia.condicionesLeidas().map((c) => renderizar(c as never).sql).filter((s) => s.includes('auto_estado'));
    expect(leidas).toHaveLength(2);
    for (const s of leidas) expect(s).toContain(comunes);
    // El espaciado solo decide la lista: la pantalla comparte la condición común y no debe cambiar por él.
    expect(leidas[0]).toContain('"auto_fallos_internos" < 3');
    expect(comunes).not.toContain('auto_fallos_internos');
  });

  it('dejó de ser elegible entre la lista y su turno → se omite sin escribir', async () => {
    kdb.when.selectOnce(T_COMP, [{ id: ID }]);
    expect(await reintentarPendientes()).toEqual({ ...nada, omitido: 1 });
    expect(espia.updates).toEqual([]);
    expect(aplicarMock).not.toHaveBeenCalled();
  });
});

describe('qué decide', () => {
  it('el trámite se aprobó: guarda la sugerencia ANTES, aplica como automático con quien cargó y deja constancia', async () => {
    armar(fila({ tramiteId: T1, cruce: 'placa', motivoPendiente: 'destino_no_admite' }), [tramite()]);
    expect(await reintentarPendientes()).toEqual({ ...nada, aplicado: 1 });
    expect(aplicarMock).toHaveBeenCalledExactlyOnceWith(ID, { tramiteId: T1, concepto: 'derecho', esPago: true, campos: {} }, { userId: 7, username: 'fin@flitsas.io', role: 'financiera' }, { automatico: true });
    expect(espia.insertsEn(T_AUD)).toHaveLength(1);
    expect(espia.insertsEn(T_AUD)[0]!.datos).toMatchObject({ userId: null, userEmail: 'sistema', resource: 'flito_comprobante', resourceId: ID });
  });

  it('el trámite apareció después: escribe `tramite_id` y `cruce` antes de aplicar, sin tocar el motivo', async () => {
    armar(fila(), [tramite()]);
    await reintentarPendientes();
    expect(escritos()).toEqual([{ tramiteId: T1, cruce: 'placa', updatedAt: expect.any(Date), autoEvaluadoEn: expect.any(Date) }]);
    expect(kdb.update.mock.invocationCallOrder[0]!).toBeLessThan(aplicarMock.mock.invocationCallOrder[0]!);
  });

  it('sin aprobar no aplica; si nada cambió solo marca la evaluación, sin `updated_at`', async () => {
    armar(fila({ tramiteId: T1, cruce: 'placa', motivoPendiente: 'destino_no_admite' }), [tramite({ flitEstado: 'Radicado' })]);
    expect(await reintentarPendientes()).toEqual({ ...nada, en_espera: 1 });
    expect(aplicarMock).not.toHaveBeenCalled();
    expect(escritos()).toEqual([{ autoEvaluadoEn: expect.any(Date) }]);
  });

  it('pasó de no cruzar a un trámite sin aprobar: actualiza sugerencia y motivo', async () => {
    armar(fila(), [tramite({ flitEstado: 'Radicado' })]);
    await reintentarPendientes();
    expect(escritos()[0]).toMatchObject({ tramiteId: T1, cruce: 'placa', motivoPendiente: 'destino_no_admite', updatedAt: expect.any(Date) });
  });

  it('cruce ambiguo: aplica solo si exactamente uno admite', async () => {
    const ambigua = fila({ motivoPendiente: 'cruce_ambiguo' });
    armar(ambigua, [tramite(), tramite({ tramiteId: T2 })]);
    expect(await reintentarPendientes()).toEqual({ ...nada, en_espera: 1 });
    expect(aplicarMock).not.toHaveBeenCalled();

    kdb.reset(); espia.reiniciar();
    armar(ambigua, [tramite({ flitEstado: 'Radicado' }), tramite({ tramiteId: T2 })]);
    expect(await reintentarPendientes()).toEqual({ ...nada, aplicado: 1 });
    expect(aplicarMock.mock.calls[0]![1]).toMatchObject({ tramiteId: T2 });
  });

  it('una sola fuente de placa: el trámite admite, pero no aplica', async () => {
    armar(fila({ evidencia: { ...fila().evidencia, placas: { claude: PLACA, local: null, nombre: null } } }), [tramite()]);
    expect(await reintentarPendientes()).toEqual({ ...nada, en_espera: 1 });
    expect(aplicarMock).not.toHaveBeenCalled();
  });

  it('todo UPDATE exige que siga pendiente y habilitado; si no afecta filas, no aplica', async () => {
    armar(fila(), [tramite()]);
    kdb.when.update(T_COMP, []);
    expect(await reintentarPendientes()).toEqual({ ...nada, omitido: 1 });
    expect(aplicarMock).not.toHaveBeenCalled();
    const q = renderizar(espia.updatesEn(T_COMP)[0]!.condiciones[0] as never);
    expect(ligadoA(q, '"flito_comprobantes"."estado"')).toBe('pendiente');
    expect(ligadoA(q, '"flito_comprobantes"."auto_estado"')).toBe('habilitado');
  });
});

describe('otro recibo igual', () => {
  it('no aplica ninguno: deja la sugerencia, conserva el motivo elegible y no suma fallo', async () => {
    kdb.when.selectOnce(T_COMP, [{ id: ID }]).selectOnce(T_COMP, [fila()]).selectOnce(T_COMP, [{ id: ID2 }]).select(T_TRAM, [tramite()]).update(T_COMP, [{ id: ID }]);
    expect(await reintentarPendientes()).toEqual({ ...nada, en_espera: 1 });
    expect(aplicarMock).not.toHaveBeenCalled();
    expect(escritos()).toEqual([{ tramiteId: T1, cruce: 'placa', updatedAt: expect.any(Date), autoEvaluadoEn: expect.any(Date) }]);
    const q = renderizar(espia.condicionesLeidas().at(-1) as never);
    expect(q.sql).toContain(`"estado" = 'pendiente'`);
    // Lo leído y las llaves del trámite, normalizadas.
    expect(q.params).toEqual(expect.arrayContaining(['derecho', ID, T1, PLACA, 'FLIT1']));
  });
});

describe('qué gasta intento', () => {
  const negocio = (cause?: unknown) => Object.assign(new ComprobanteError(409, 'destino_no_admite' as never, 'x'), cause === undefined ? {} : { cause });
  it.each<[string, unknown, boolean]>([
    ['guarda del comprobante (4xx)', negocio(), true],
    ['SOAT', new SoatError(400, 'x'), true],
    ['derecho', new DerechoError(400, 'x'), true],
    ['bolsa', new BolsaError('x', 409), true],
    ['trámite no vigente', new TramiteNoVigenteError(null, 'x'), true],
    ['rechazo del dueño tras el commit', negocio(new DerechoError(400, 'x')), true],
    ['caída de la base tras el commit, envuelta en un 409', negocio(Object.assign(new Error('x'), { code: 'CONNECTION_CLOSED' })), false],
    ['ComprobanteError 5xx', new ComprobanteError(503, 'ocr_no_disponible' as never, 'x'), false],
    ['S3, aunque responda 403', Object.assign(new Error('x'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } }), false],
    ['un `status` ajeno', Object.assign(new Error('x'), { status: 404 }), false],
    ['sin clasificar', new TypeError('x'), false],
  ])('%s', (_q, e, esperado) => { expect(esRechazoDeNegocio(e)).toBe(esperado); });
});

describe('fallos', () => {
  it('un fallo nuestro no suma intento: solo queda evaluado, y el log no lleva la placa', async () => {
    armar(fila(), [tramite()]);
    aplicarMock.mockRejectedValue(new Error(`S3 ${PLACA}`));
    expect(await reintentarPendientes()).toEqual({ ...nada, fallo_interno: 1 });
    expect(escritos().map((d) => Object.keys(d))).toEqual([expect.arrayContaining(['autoEvaluadoEn']), ['autoFallosInternos']]);
    expect(renderizar(escritos()[1]!.autoFallosInternos as never).sql).toBe('"flito_comprobantes"."auto_fallos_internos" + 1');
    expect(JSON.stringify(m.lineas)).toContain('fallo interno');
    expect(JSON.stringify(m.lineas)).not.toContain(PLACA);
  });

  /** `null` = la fila queda en espera (su trámite no admite) y no llama a `aplicar`. */
  const corrida = (...resultados: (Error | 'ok' | null)[]) => {
    const ids = resultados.map((_r, i) => `00000000-0000-4000-8000-00000000000${i}`);
    kdb.when.selectOnce(T_COMP, ids.map((id) => ({ id }))).select(T_TRAM, [tramite()]).update(T_COMP, [{ id: ID }]);
    for (const x of resultados) {
      kdb.when.selectOnce(T_COMP, [x === null ? fila({ evidencia: null }) : fila()]);
      if (x === null) continue;
      kdb.when.selectOnce(T_COMP, []);
      if (x === 'ok') aplicarMock.mockResolvedValueOnce({}); else aplicarMock.mockRejectedValueOnce(x);
    }
  };
  const S3 = new Error('S3');

  it('tres fallos nuestros seguidos cortan la corrida, aunque haya filas en espera entre medias', async () => {
    corrida(S3, null, S3, S3, 'ok', 'ok');
    expect(await reintentarPendientes()).toEqual({ ...nada, fallo_interno: 3, en_espera: 1 });
    expect(aplicarMock).toHaveBeenCalledTimes(3);
    expect(m.lineas).toContainEqual([{ seguidos: 3, sinEvaluar: 2 }, expect.stringContaining('cortado')]);
    // El fallo era general: a esas filas no se les suma.
    expect(escritos().filter((d) => 'autoFallosInternos' in d)).toEqual([]);
  });

  it('un intento que llegó al dueño reinicia la cuenta', async () => {
    corrida(S3, S3, 'ok', S3, S3, new DerechoError(400, 'x'), S3, 'ok');
    expect(await reintentarPendientes()).toEqual({ ...nada, fallo_interno: 5, aplicado: 2, fallido: 1 });
  });

  it('`aplicar` falla: suma un fallo, no audita y ningún log lleva la placa', async () => {
    armar(fila(), [tramite()]);
    aplicarMock.mockRejectedValue(new ComprobanteError(409, 'destino_no_admite' as never, `La placa ${PLACA} no admite`));
    expect(await reintentarPendientes()).toEqual({ ...nada, fallido: 1 });
    expect(renderizar(escritos()[1]!.autoFallos as never).sql).toBe('"flito_comprobantes"."auto_fallos" + 1');
    expect(espia.insertsEn(T_AUD)).toEqual([]);
    expect(JSON.stringify(m.lineas)).toContain(ID);
    expect(JSON.stringify(m.lineas)).not.toContain(PLACA);
  });

  it('`ya_resuelto` no cuenta como fallo', async () => {
    armar(fila(), [tramite()]);
    aplicarMock.mockRejectedValue(new ComprobanteError(409, 'ya_resuelto' as never, 'otro se adelantó'));
    expect(await reintentarPendientes()).toEqual({ ...nada, omitido: 1 });
    expect(escritos()).toHaveLength(1);
  });

  it('una fila que no se puede evaluar no detiene a la siguiente', async () => {
    kdb.when.selectOnce(T_COMP, [{ id: ID }, { id: ID2 }]).selectOnce(T_COMP, () => { throw new Error('fila rota'); }).selectOnce(T_COMP, [fila()])
      .select(T_TRAM, [tramite()]).update(T_COMP, [{ id: ID }]);
    expect(await reintentarPendientes()).toEqual({ ...nada, fallo_interno: 1, aplicado: 1 });
    expect(escritos()[0]).toEqual({ autoEvaluadoEn: expect.any(Date) });
    expect(aplicarMock.mock.calls[0]![0]).toBe(ID2);
  });

  it('agotado el tiempo de la corrida, deja el resto para la siguiente', async () => {
    kdb.when.selectOnce(T_COMP, [{ id: ID }, { id: ID2 }]);
    const t0 = Date.now();
    vi.spyOn(Date, 'now').mockReturnValueOnce(t0).mockReturnValue(t0 + PRESUPUESTO_REINTENTO_MS);
    expect(await reintentarPendientes()).toEqual(nada);
    expect(LOTE_REINTENTO).toBe(100);
  });
});

describe('cron', () => {
  it('sin COMPROBANTES_REINTENTO_CRON_ENABLED no programa nada; con ella late cada 10 minutos hasta detenerlo', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    cron.startComprobantesReintentoCron();
    await vi.advanceTimersByTimeAsync(cron.INTERVALO_REINTENTO_MS * 2);
    expect(withLockMock).not.toHaveBeenCalled();

    env.COMPROBANTES_REINTENTO_CRON_ENABLED = true;
    cron.startComprobantesReintentoCron();
    cron.startComprobantesReintentoCron();
    await vi.advanceTimersByTimeAsync(cron.INTERVALO_REINTENTO_MS);
    expect(withLockMock).toHaveBeenCalledTimes(1);
    cron.stopComprobantesReintentoCron();
    await vi.advanceTimersByTimeAsync(cron.INTERVALO_REINTENTO_MS);
    expect(withLockMock).toHaveBeenCalledTimes(1);
  });

  it('COMPROBANTES_AUTO_APLICAR=0 también lo detiene', async () => {
    env.COMPROBANTES_AUTO_APLICAR = '0';
    expect(await cron.latidoReintento()).toBeNull();
    expect(withLockMock).not.toHaveBeenCalled();
  });

  it('con el candado tomado por otra réplica no consulta nada', async () => {
    m.lockLibre = false;
    expect(await cron.latidoReintento()).toBeNull();
    expect(kdb.select).not.toHaveBeenCalled();
  });

  it('el candado vence después del tope de la corrida, y un fallo no escapa del latido', async () => {
    await cron.latidoReintento();
    expect(withLockMock.mock.calls[0]![1]).toBeGreaterThan(PRESUPUESTO_REINTENTO_MS);
    withLockMock.mockRejectedValue(new Error('redis'));
    expect(await cron.latidoReintento()).toBeNull();
  });
});
