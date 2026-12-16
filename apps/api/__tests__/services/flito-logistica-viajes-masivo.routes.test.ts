// HU #14127 — registro masivo de viajes adicionales sobre varias LT (AC1–AC6), identificadas por la PLACA
// del vehículo (ADR-0030 §17.2): 1 trámite elegible → se usa; 0 → NO_ENCONTRADO; varios → VARIOS_TRAMITES_APROBADOS.
// Épica #15055, B3 (ADR-0065, R15–R21): Entregado también entra, causal y gestor comunes, clave por trámite y envío externo.
// Calco de flito-logistica-viajes.routes.test.ts: db/audit/redis/tarifaDe mockeados, permisos por el
// motor real. Cada LT corre por `registrar` (una transacción por LT), no todo-o-nada.
process.env.TZ = 'UTC';

import { describe, it, expect, vi, beforeEach } from 'vitest';
import 'express-async-errors';
import request from 'supertest';
import express from 'express';
import type { SQL } from 'drizzle-orm';
import { chain, chainReject } from '../helpers/db.js';
import { renderizar } from '../helpers/sql-ligado.js';
import { testToken, type TestRole } from '../helpers/auth.js';

const selectMock = vi.fn();
const transactionMock = vi.fn();
const txSelect = vi.fn();
const txInsert = vi.fn();
const tx = { select: txSelect, insert: txInsert, delete: vi.fn() };

vi.mock('../../src/db/client.js', () => ({
  db: {
    select: selectMock, insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: transactionMock,
    execute: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
const auditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../src/shared/historial/permisos-intentos-denegados.js', () => ({
  registrarIntentoDenegado: vi.fn().mockResolvedValue(undefined), ventanaActual: () => new Date(), VENTANA_DEDUP_MS: 3_600_000,
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/modules/flito-parametrizacion/flito-tarifas.service.js', () => ({
  tarifaDe: vi.fn().mockResolvedValue({ valor: 45000, origen: 'generica' }),
}));
// El freno real (10/10 min) se ejercita en su propio test; aquí pasa de largo para no mezclar 429.
vi.mock('../../src/shared/middleware/rateLimiter.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  viajesMasivoLimiter: (_q: unknown, _s: unknown, next: () => void) => next(),
}));
// Alcance por compañía: por defecto pasa de largo (admin); cada test restringe con `ajenos`.
const ajenos = new Set<string>();
vi.mock('../../src/modules/flito-logistica/flito-logistica.alcance.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  enAlcanceLogistica: async (_t: string, id: string) => !ajenos.has(id),
}));
const buscarIdem = vi.fn();
const guardarIdem = vi.fn();
vi.mock('../../src/modules/flito-logistica/flito-logistica.idempotencia.js', () => ({
  buscarIdempotencia: buscarIdem, guardarIdempotencia: guardarIdem,
}));

const LT1 = '7d2f4a10-0b1c-4d2e-9f30-a1b2c3d4e5f1';
const LT2 = '7d2f4a10-0b1c-4d2e-9f30-a1b2c3d4e5f2';
const LT3 = '7d2f4a10-0b1c-4d2e-9f30-a1b2c3d4e5f3';
const P1 = 'ABC123'; const P2 = 'DEF456'; const P3 = 'GHI789';
const URL = '/api/flito/logistica/viajes/masivo';
const T0 = new Date('2026-09-16T15:00:00.000Z');
const CTX = (id: string) => ({ id, idFlit: `FLIT-${id.slice(-1)}`, companiaId: 12, logisticaAutogestionable: false, excepcionViva: false });
const CTX_AUTOGESTION = (id: string) => ({ ...CTX(id), logisticaAutogestionable: true });
const CAUSAL = 'ca05a100-1111-4222-8333-444455556666';
const PROVEEDOR = 'b0b0b0b0-1111-4222-8333-444455556666';
const VIAJE = 'c0ffee00-1111-4222-8333-444455556666';
const fila = (valor: string, over: Record<string, unknown> = {}) => ({
  id: VIAJE, numero: 2, modo: 'manual', valor, tarifaVigente: '45000.00', motivo: null, motivoId: CAUSAL, motivoNombreCatalogo: 'Devolución',
  motivoDetalle: null, gestor: 'proveedor', proveedorId: PROVEEDOR, proveedorNombre: 'Mensajería Demo', transportadora: null,
  registradoPorId: 7, registradoPorNombre: 'Ana', registradoEn: T0, ...over,
});
/** Lo común de la tanda: la causal, y cada placa con el proveedor de su compañía (R17). */
const BASE = { motivoId: CAUSAL, gestor: 'proveedor_de_la_compania' };
const PROVEEDOR_ACTIVO = [[{ nombre: 'Mensajería Demo', activo: true }], [{ id: PROVEEDOR }]];

/** Un `chain` que graba `where` y `values`. */
function grabando(rows: unknown[], sobre: { where?: SQL; values?: unknown }) {
  const c = chain(rows) as unknown as Record<string, (a: unknown) => unknown>;
  c.where = (a: unknown) => { sobre.where = a as SQL; return c; };
  c.values = (a: unknown) => { sobre.values = a; return c; };
  return c;
}
const enTx = (...filas: unknown[][]) => { for (const f of filas) txSelect.mockReturnValueOnce(chain(f)); };

/** Antes de la primera placa: la causal y, si se eligió uno para toda la tanda, el proveedor (en su propia transacción). */
function comun(o: { causal?: unknown[]; proveedor?: unknown[][] } = {}) { enTx(o.causal ?? [{ exigeDetalle: false }], ...(o.proveedor ?? [])); }

/** Los trámites que devuelve la búsqueda por placa (un `db.select` por ítem). */
const candidatos = (...ids: string[]) => selectMock.mockReturnValueOnce(chain(ids.map((id) => ({ tramiteId: id, idFlit: CTX(id).idFlit }))));

/** Elegibilidad previa (con `db`): liquidación y contexto del trámite; luego, si es elegible, `registrar` (tx). */
function elegibilidad(id: string, o: { liquidada?: boolean; autogestion?: boolean } = {}) {
  selectMock.mockReturnValueOnce(chain(o.liquidada ? [{ id: 'liq' }] : []));
  if (o.liquidada) return;
  selectMock.mockReturnValueOnce(chain([o.autogestion ? CTX_AUTOGESTION(id) : CTX(id)]));
}

/**
 * La transacción de `registrar`: compañía, trámite, liquidación, contexto, causal, [proveedor y perfil], MAX y la relectura,
 * más el INSERT; y, fuera, el envío externo del trámite. (La clave va por el mock de la idempotencia.)
 */
function registro(id: string, o: { valor?: string; tercero?: boolean; compania?: unknown; envio?: unknown[] } = {}): { values?: unknown } {
  enTx(
    [o.compania ?? { id: 12, proveedorId: PROVEEDOR }], [{ id, idFlit: CTX(id).idFlit }], [], [CTX(id)], [{ exigeDetalle: false }],
    ...(o.tercero ? [] : PROVEEDOR_ACTIVO), [{ siguiente: 2 }], [fila(o.valor ?? '1000.00')],
  );
  const grabado: { values?: unknown } = {};
  txInsert.mockReturnValueOnce(grabando([{ id: VIAJE }], grabado));
  selectMock.mockReturnValueOnce(chain(o.envio ?? []));
  return grabado;
}

/** Una LT completa: su trámite, la elegibilidad previa y, si es elegible, el registro. */
function armarLt(id: string, o: { liquidada?: boolean; autogestion?: boolean; valor?: string; tercero?: boolean; envio?: unknown[] } = {}) {
  candidatos(id);
  elegibilidad(id, o);
  return o.liquidada || o.autogestion ? {} : registro(id, o);
}

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-logistica/flito-logistica-viajes.routes.js');
  const { conAlcance } = await import('../../src/shared/middleware/frontera-enlace.js');
  app.use('/api/flito/logistica', conAlcance('logistica', router)); // como en app.ts: sin él, un usuario con enlace no llega a la ruta
  return app;
}
const auth = async (role: TestRole) => `Bearer ${await testToken({ sub: 7, username: 'u', role })}`;
const post = async (body: unknown, extra: Record<string, string> = {}) =>
  request(await buildApp()).post(URL).set('Authorization', await auth('admin')).set(extra).send(body as object);

/** Un usuario de compañía: otro id (la sesión se memoriza por usuario) y su compañía como primera lectura. */
const authCompania = async () => {
  selectMock.mockReturnValueOnce(chain([{ c: 12, p: null }]));
  return `Bearer ${await testToken({ sub: 8801, username: 'u', role: 'rol_compania' as never, tipoEnlace: 'compania', funciones: ['logistica.viajes.registrar'] })}`;
};
const placas = (...ps: string[]) => ps.map((placa) => ({ placa, valor: 10 }));

beforeEach(() => {
  for (const m of [selectMock, transactionMock, txSelect, txInsert, buscarIdem, guardarIdem]) m.mockReset();
  auditMock.mockClear(); ajenos.clear();
  transactionMock.mockImplementation(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
  buscarIdem.mockResolvedValue(null);
});

describe('HU #14127 — registro masivo de viajes adicionales', () => {
  it('AC1 — N LT válidas con su valor → N viajes (uno por LT, con su valor), con la causal y el proveedor de su compañía (R17)', async () => {
    comun();
    const uno = armarLt(LT1, { valor: '1000.00' }); const dos = armarLt(LT2, { valor: '2500.50' });
    const r = await post({ ...BASE, items: [{ placa: P1, valor: 1000 }, { placa: P2, valor: 2500.5 }] });
    expect(r.status).toBe(201);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.creados).toHaveLength(2);
    expect(r.body.rechazados).toEqual([]);
    expect(uno.values).toMatchObject({ valor: '1000.00', motivoId: CAUSAL, gestor: 'proveedor', proveedorLogisticaId: PROVEEDOR, transportadora: null });
    expect(dos.values).toMatchObject({ valor: '2500.50' });
    expect(auditMock).toHaveBeenCalledTimes(2);
  });

  it('AC2 — liquidada y autogestionable se rechazan solas con motivo; las demás se registran', async () => {
    comun();
    armarLt(LT1, { liquidada: true }); armarLt(LT2, { autogestion: true }); armarLt(LT3);
    const r = await post({ ...BASE, items: placas(P1, P2, P3) });
    expect(r.status).toBe(201);
    expect(r.body.creados).toHaveLength(1);
    expect(r.body.creados[0]).toMatchObject({ placa: P3, tramiteId: LT3 });
    expect(r.body.rechazados.map((x: { placa: string; codigo: string }) => [x.placa, x.codigo])).toEqual([
      [P1, 'TRAMITE_LIQUIDADO'], [P2, 'LOGISTICA_AUTOGESTIONADA'],
    ]);
    expect(r.body.rechazados[0].motivo).toMatch(/liquidación/);
  });

  it('AC3 y R19 — en cero, negativo, vacío, no numérico o con 3 decimales → VALOR_INVALIDO solo en esa placa', async () => {
    comun(); armarLt(LT1);
    const r = await post({ ...BASE, items: [
      { placa: P1, valor: 1000 }, { placa: 'AAA000', valor: 0 }, { placa: P2, valor: -5 }, { placa: P3 }, { placa: 'AAA111', valor: 'x' }, { placa: 'AAA222', valor: 1.005 },
    ] });
    expect(r.status).toBe(201);
    expect(r.body.creados).toHaveLength(1);
    expect(r.body.rechazados.map((x: { placa: string; codigo: string }) => [x.placa, x.codigo]))
      .toEqual(['AAA000', P2, P3, 'AAA111', 'AAA222'].map((p) => [p, 'VALOR_INVALIDO']));
    expect(txInsert).toHaveBeenCalledTimes(1);
  });

  it('AC3 — sin ninguna creada responde 200 con todo rechazado', async () => {
    comun();
    const r = await post({ ...BASE, items: [{ placa: P1, valor: 'x' }] });
    expect(r.status).toBe(200);
    expect(r.body.creados).toEqual([]);
    expect(r.body.rechazados).toHaveLength(1);
  });

  it('AC4 — 200 LT pasan; 201 → 400 con mensaje claro y sin tocar la base; vacío → 400', async () => {
    // valor 'x' → rechazo de entrada: no se busca ninguna placa
    const items = (n: number) => Array.from({ length: n }, (_, i) => ({ placa: `P${i}`, valor: 'x' }));
    comun();
    expect((await post({ ...BASE, items: items(200) })).status).toBe(200);
    transactionMock.mockClear();
    const r = await post({ ...BASE, items: items(201) });
    expect([r.status, r.body.codigo]).toEqual([400, 'DATOS_INVALIDOS']);
    expect(r.body.error).toMatch(/no puede superar 200 LT por operación/);
    expect((await post({ ...BASE, items: [] })).status).toBe(400);
    expect(transactionMock).not.toHaveBeenCalled();
    expect(selectMock).not.toHaveBeenCalled();
  });

  it('AC5 — misma Idempotency-Key: devuelve lo guardado y no registra de nuevo', async () => {
    comun(); armarLt(LT1);
    const r1 = await post({ ...BASE, items: placas(P1) }, { 'Idempotency-Key': 'k1' });
    expect(r1.status).toBe(201);
    // Una por viaje, en su transacción y con el trámite (nunca la placa), y al final la de la tanda.
    expect(guardarIdem.mock.calls.map((c) => [c[0], c[1], c[3] === tx])).toEqual([[`viajes-masivo:7:k1:${LT1}`, 201, true], ['viajes-masivo:7:k1', 201, false]]);
    expect(guardarIdem.mock.calls[1]![2]).toEqual(r1.body);
    buscarIdem.mockReset();
    buscarIdem.mockResolvedValueOnce({ status: 201, body: r1.body });
    const r2 = await post({ ...BASE, items: placas(P1) }, { 'Idempotency-Key': 'k1' });
    expect(r2.status).toBe(201);
    expect(r2.body).toEqual(r1.body);
    expect(buscarIdem.mock.calls).toEqual([['viajes-masivo:7:k1']]);
    expect(txInsert).toHaveBeenCalledTimes(1);
    expect(auditMock).toHaveBeenCalledTimes(1);
  });

  it('R20 — la tanda se corta en la segunda placa: la primera queda auditada, y el reintento con la misma clave solo registra la que faltaba', async () => {
    const enviar = () => post({ ...BASE, items: placas(P1, P2) }, { 'Idempotency-Key': 'k2' });
    comun(); armarLt(LT1); candidatos(LT2);
    selectMock.mockReturnValueOnce(chainReject(new Error('se cayó la base')));
    expect((await enviar()).status).toBe(500);
    expect(auditMock).toHaveBeenCalledTimes(1);
    const [clave, , viaje] = guardarIdem.mock.calls[0]! as [string, number, { id: string }];
    expect(guardarIdem).toHaveBeenCalledTimes(1);
    expect(clave).toBe(`viajes-masivo:7:k2:${LT1}`);

    for (const m of [selectMock, txSelect, txInsert, guardarIdem]) m.mockReset();
    auditMock.mockClear();
    buscarIdem.mockImplementation(async (k: string) => (k === clave ? { status: 201, body: viaje } : null));
    // De la primera ni se mira si sigue siendo elegible (pudo liquidarse entre los dos intentos): se devuelve la que hay.
    comun(); candidatos(LT1); selectMock.mockReturnValueOnce(chain([])); armarLt(LT2);
    const r = await enviar();
    expect(r.status).toBe(201);
    expect(r.body.creados.map((c: { tramiteId: string }) => c.tramiteId)).toEqual([LT1, LT2]);
    expect(r.body.creados[0].viaje).toEqual(viaje);
    expect(r.body.rechazados).toEqual([]);
    expect(txInsert).toHaveBeenCalledTimes(1);
    expect(auditMock).toHaveBeenCalledTimes(1);
  });

  it('Placa repetida en la misma operación (también con otro formato): la segunda se rechaza', async () => {
    comun(); armarLt(LT1);
    const r = await post({ ...BASE, items: [{ placa: P1, valor: 1 }, { placa: 'abc-123', valor: 2 }] });
    expect(r.body.creados).toHaveLength(1);
    expect(r.body.rechazados[0].codigo).toBe('PLACA_REPETIDA');
  });

  it('R15 — busca trámites Entregados o Aprobados, vivos y no retenidos; sin ninguno → NO_ENCONTRADO', async () => {
    comun();
    const espia: { where?: SQL } = {};
    selectMock.mockReturnValueOnce(grabando([], espia));
    const r = await post({ ...BASE, items: placas(P1) });
    expect(r.status).toBe(200);
    expect(r.body.rechazados).toEqual([{ placa: P1, codigo: 'NO_ENCONTRADO', motivo: 'No encontramos un trámite entregado o aprobado con esta placa' }]);
    expect(txInsert).not.toHaveBeenCalled();
    const { sql, params } = renderizar(espia.where!);
    expect(sql).toContain(`lower("flito_tramites"."flit_estado") IN ('entregado', 'aprobado') AND NOT "flito_tramites"."retenido"`);
    expect(sql).toContain(`"flito_tramites"."estado" IS DISTINCT FROM 'anulado'`);
    expect(params).toEqual([P1]);
  });

  it('el trámite se anula en FLIT entre buscarlo y bloquearlo → TRAMITE_NO_VIGENTE en esa placa; la tanda sigue', async () => {
    comun();
    candidatos(LT1); elegibilidad(LT1);
    enTx([{ id: 12, proveedorId: PROVEEDOR }], [{ id: LT1, idFlit: 'FLIT-1', estado: 'anulado', flitEstado: 'anulado' }]);
    armarLt(LT2);
    const r = await post({ ...BASE, items: placas(P1, P2) });
    expect(r.status).toBe(201);
    expect(r.body.rechazados).toEqual([{ placa: P1, codigo: 'TRAMITE_NO_VIGENTE', motivo: expect.stringMatching(/FLIT-1/) }]);
    expect(r.body.creados.map((c: { placa: string }) => c.placa)).toEqual([P2]);
  });

  it('R16 — Varios trámites → VARIOS_TRAMITES_APROBADOS con candidatos (id + idFlit); las demás pasan; nunca crea pendientes', async () => {
    comun();
    candidatos(LT1, LT2); elegibilidad(LT1); elegibilidad(LT2);
    armarLt(LT3);
    const r = await post({ ...BASE, items: placas(P1, P3) });
    expect(r.status).toBe(201);
    expect(r.body.creados).toHaveLength(1);
    expect(r.body.rechazados).toEqual([{
      placa: P1, codigo: 'VARIOS_TRAMITES_APROBADOS', motivo: expect.stringMatching(/varios trámites/),
      candidatos: [{ tramiteId: LT1, idFlit: 'FLIT-1' }, { tramiteId: LT2, idFlit: 'FLIT-2' }],
    }]);
    expect(txInsert).toHaveBeenCalledTimes(1);
  });

  it('Varios con uno liquidado → el elegible pasa (no es VARIOS)', async () => {
    comun();
    candidatos(LT1, LT2); elegibilidad(LT1, { liquidada: true }); elegibilidad(LT2); registro(LT2);
    const r = await post({ ...BASE, items: placas(P1) });
    expect(r.body.rechazados).toEqual([]);
    expect(r.body.creados).toEqual([expect.objectContaining({ placa: P1, tramiteId: LT2 })]);
  });

  it('Varios, solo los elegibles son candidatos (el autogestionado no aparece)', async () => {
    comun();
    candidatos(LT1, LT2, LT3); elegibilidad(LT1); elegibilidad(LT2, { autogestion: true }); elegibilidad(LT3);
    const r = await post({ ...BASE, items: placas(P1) });
    expect(r.body.rechazados[0]).toMatchObject({ codigo: 'VARIOS_TRAMITES_APROBADOS' });
    expect(r.body.rechazados[0].candidatos.map((c: { tramiteId: string }) => c.tramiteId)).toEqual([LT1, LT3]);
  });

  it('Varios y ninguno elegible → NO_ENCONTRADO', async () => {
    comun();
    candidatos(LT1, LT2); elegibilidad(LT1, { liquidada: true }); elegibilidad(LT2, { autogestion: true });
    const r = await post({ ...BASE, items: placas(P1) });
    expect(r.body.rechazados).toEqual([expect.objectContaining({ codigo: 'NO_ENCONTRADO' })]);
    expect(txInsert).not.toHaveBeenCalled();
  });

  it('Alcance: uno ajeno + uno propio → se registra el propio, no VARIOS', async () => {
    ajenos.add(LT1);
    comun();
    candidatos(LT1, LT2); elegibilidad(LT2); registro(LT2);
    const r = await post({ ...BASE, items: placas(P1) });
    expect(r.body.rechazados).toEqual([]);
    expect(r.body.creados).toEqual([expect.objectContaining({ tramiteId: LT2 })]);
  });

  it('Alcance: único trámite ajeno y liquidado → NO_ENCONTRADO (sin oráculo de TRAMITE_LIQUIDADO)', async () => {
    ajenos.add(LT1);
    comun(); candidatos(LT1); // sin elegibilidad(): un ajeno ni se evalúa
    const r = await post({ ...BASE, items: placas(P1) });
    expect(r.body.rechazados).toEqual([expect.objectContaining({ placa: P1, codigo: 'NO_ENCONTRADO' })]);
    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(txInsert).not.toHaveBeenCalled();
  });

  it('Alcance: un propio inelegible + un ajeno → motivo de la RN del propio, no NO_ENCONTRADO; sin viaje', async () => {
    ajenos.add(LT2);
    comun(); candidatos(LT1, LT2); elegibilidad(LT1, { liquidada: true });
    const r = await post({ ...BASE, items: placas(P1) });
    expect(r.body.rechazados).toEqual([expect.objectContaining({ placa: P1, codigo: 'TRAMITE_LIQUIDADO' })]);
    expect(r.body.creados).toEqual([]);
    expect(txInsert).not.toHaveBeenCalled();
  });

  it('Alcance: 2 propios + 1 ajeno → VARIOS con solo los 2 propios como candidatos', async () => {
    ajenos.add(LT2);
    comun(); candidatos(LT1, LT2, LT3); elegibilidad(LT1); elegibilidad(LT3);
    const r = await post({ ...BASE, items: placas(P1) });
    expect(r.body.rechazados[0].codigo).toBe('VARIOS_TRAMITES_APROBADOS');
    expect(r.body.rechazados[0].candidatos.map((c: { tramiteId: string }) => c.tramiteId)).toEqual([LT1, LT3]);
  });

  it('La placa (PII) no viaja al rastro de auditoría ni a la clave', async () => {
    comun(); armarLt(LT1);
    await post({ ...BASE, items: placas(P1) }, { 'Idempotency-Key': 'k3' });
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(auditMock.mock.calls.map((c) => c[1]))).not.toContain(P1);
    expect(JSON.stringify(guardarIdem.mock.calls.map((c) => c[0]))).not.toContain(P1);
  });

  it('El item con tramiteId (contrato viejo) es 400', async () => {
    expect((await post({ ...BASE, items: [{ tramiteId: LT1, valor: 1 }] })).status).toBe(400);
  });

  it('sin token 401; rol sin la función 403 (misma función que el individual)', async () => {
    const app = await buildApp();
    expect((await request(app).post(URL).send({})).status).toBe(401);
    const r = await request(app).post(URL).set('Authorization', await auth('financiera')).send({ ...BASE, items: placas(P1) });
    expect(r.status).toBe(403);
    expect(transactionMock).not.toHaveBeenCalled();
  });
});

describe('ADR-0065 — la causal y quién hace los viajes, comunes a la tanda (R5–R8, R17, R18, R21)', () => {
  const FIJO = { motivoId: CAUSAL, gestor: 'proveedor', proveedorId: PROVEEDOR };
  const TERCERO = { motivoId: CAUSAL, gestor: 'tercero', transportadora: ' Envíos del Sur ' };

  it('R18: un proveedor para toda la tanda: se comprueba antes de la primera placa y va en cada viaje, sea cual sea el de la compañía', async () => {
    comun({ proveedor: PROVEEDOR_ACTIVO });
    candidatos(LT1); elegibilidad(LT1);
    const grabado = registro(LT1, { compania: { id: 12, proveedorId: null } });
    expect((await post({ ...FIJO, items: placas(P1) })).status).toBe(201);
    expect(grabado.values).toMatchObject({ gestor: 'proveedor', proveedorLogisticaId: PROVEEDOR, transportadora: null });
  });

  it('R18: un tercero para toda la tanda', async () => {
    comun(); const grabado = armarLt(LT1, { tercero: true });
    expect((await post({ ...TERCERO, items: placas(P1) })).status).toBe(201);
    expect(grabado.values).toMatchObject({ gestor: 'tercero', proveedorLogisticaId: null, transportadora: 'Envíos del Sur' });
  });

  it('R17: la compañía no tiene proveedor → SIN_PROVEEDOR en esa placa; las demás pasan', async () => {
    comun();
    candidatos(LT1); elegibilidad(LT1);
    enTx([{ id: 12, proveedorId: null }], [{ id: LT1, idFlit: 'FLIT-1' }], [], [CTX(LT1)], [{ exigeDetalle: false }]);
    armarLt(LT2);
    const r = await post({ ...BASE, items: placas(P1, P2) });
    expect(r.body.rechazados).toEqual([{ placa: P1, codigo: 'SIN_PROVEEDOR', motivo: 'La compañía no tiene un proveedor de logística activo' }]);
    expect(r.body.creados).toHaveLength(1);
  });

  it.each([
    ['R5: la causal no se puede usar', FIJO, { causal: [] }, 422, 'CAUSAL_NO_DISPONIBLE'],
    ['R6: la causal pide texto y no vino', FIJO, { causal: [{ exigeDetalle: true }] }, 400, 'CAUSAL_REQUERIDA'],
    ['R7: el proveedor elegido está inactivo', FIJO, { proveedor: [[{ nombre: 'X', activo: false }], [{ id: PROVEEDOR }]] }, 422, 'PROVEEDOR_NO_DISPONIBLE'],
  ])('%s → falla toda la petición, sin buscar ninguna placa ni guardar la clave', async (_n, cuerpo, o, status, codigo) => {
    comun(o);
    const r = await post({ ...cuerpo, items: placas(P1, P2) }, { 'Idempotency-Key': 'k4' });
    expect([r.status, r.body.codigo]).toEqual([status, codigo]);
    expect(selectMock).not.toHaveBeenCalled();
    expect(guardarIdem).not.toHaveBeenCalled();
  });

  it.each([
    ['sin causal', { gestor: 'proveedor_de_la_compania' }, 'DATOS_INVALIDOS'],
    ['sin gestor', { motivoId: CAUSAL }, 'DATOS_INVALIDOS'],
    ['el cuerpo de antes, con `motivo` por clave', { motivo: 'devolucion' }, 'DATOS_INVALIDOS'],
    ['el de la compañía y, además, un proveedor (R8)', { ...BASE, proveedorId: PROVEEDOR }, 'DATOS_INVALIDOS'],
    ['tercero sin nombre (R8)', { motivoId: CAUSAL, gestor: 'tercero' }, 'TRANSPORTADORA_REQUERIDA'],
  ])('%s → 400 sin tocar la base', async (_n, cuerpo, codigo) => {
    const r = await post({ ...cuerpo, items: placas(P1) });
    expect([r.status, r.body.codigo]).toEqual([400, codigo]);
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it('R21: cada creado dice si el trámite ya tenía un envío externo cobrado', async () => {
    comun(); armarLt(LT1, { envio: [{ medio: 'paqueteria', transportadora: 'X', valor: '18500.00' }] }); armarLt(LT2);
    const r = await post({ ...BASE, items: placas(P1, P2) });
    expect(r.body.creados.map((c: { envioExterno: boolean }) => c.envioExterno)).toEqual([true, false]);
  });

  it('un usuario de compañía no recibe quién hizo los viajes ni el aviso del envío externo, tampoco en la respuesta guardada', async () => {
    const sesion = await authCompania();
    comun(); armarLt(LT1, { envio: [{ medio: 'paqueteria', transportadora: 'X', valor: '18500.00' }] });
    const r = await request(await buildApp()).post(URL).set('Authorization', sesion).set('Idempotency-Key', 'k5').send({ ...BASE, items: placas(P1) });
    expect(r.status).toBe(201);
    expect(r.body.creados[0]).toMatchObject({
      envioExterno: null, viaje: { valor: 1000, gestor: null, proveedorId: null, proveedorNombre: null, transportadora: null, registradoPorNombre: null },
    });
    expect(guardarIdem.mock.calls.at(-1)!.slice(0, 3)).toEqual(['viajes-masivo:8801:k5', 201, r.body]);
  });
});
