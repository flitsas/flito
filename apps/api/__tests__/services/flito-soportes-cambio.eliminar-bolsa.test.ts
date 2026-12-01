/**
 * Épica #14783 (R5, Bug #14815) — la devolución a la bolsa al Eliminar / Reemplazar / Reversar un comprobante del
 * IMPUESTO, con los adaptadores reales y el libro de bolsas de 14815, contra PostgreSQL de verdad (datos confirmados y
 * borrados al final: el reemplazo lee con el `db` global). Parte del SOAT: B3.
 *
 *   (1) eliminar el pago único de un `pagado` con descuento → `solicitado`, entrada `contra:` y saldo restituido; el GET
 *       previo dice el mismo `devolucionBolsa.valor`;
 *   (3) periodo cerrado → `PeriodoCerradoError` (409 `periodo_cerrado` en la ruta) y NADA cambia;
 *   (4) `queda_otro_vigente` con descuento y periodo cerrado → 200 sin movimientos, `devolucionBolsa = null`;
 *   (5) `pagado` sin descuento → `devolucionBolsa = null` y eliminar sin movimientos;
 *   (6) `ya_enviado_a_flit` + `confirmarIrreversible` → también devuelve;
 *   (7) reemplazar el pago de un `pagado` → RN-R5 neto cero por la ruta nueva y por la vieja; periodo cerrado → error;
 *   (8) carrera Eliminar del pago ∥ `cobrarPagoImpuesto` del mismo trámite, sin deadlock;
 *   (R) la reversa desde `pagado` con descuento retira Y devuelve (las llamadas de 14815 sobreviven al envoltorio).
 * Se salta sin `TEST_DATABASE_URL`. Datos sintéticos.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { CampoImpuesto } from '@operaciones/shared-types';

const URL = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const extraerReciboMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/flito-ocr/flito-ocr.service.js', async (orig) => ({ ...(await orig() as object), extraerReciboImpuesto: extraerReciboMock }));
vi.mock('../../src/services/storage.js', async (orig) => ({
  ...(await orig() as object), uploadEntityDocument: vi.fn().mockResolvedValue('t14783/nuevo.pdf'), firmarDescargaEntidad: (k: string) => `/f?k=${k}`,
}));
vi.mock('../../src/modules/flito-impuestos/flito-recibos.compresion.js', async (orig) => ({
  ...(await orig() as object), comprimirComprobante: vi.fn(async (a: { buffer: Buffer }) => ({ buffer: a.buffer })),
}));

const CORTE = '2026-12-01';
const DIC_3 = new Date('2026-12-03T15:00:00Z');
const ENE_5 = new Date('2027-01-05T15:00:00Z');
const NADA = '00000000-0000-0000-0000-000000000000';
const campo = (valor: string | null) => ({ valor, confianza: 0.99, confiable: true });

describe.skipIf(!URL)('Épica #14783 (R5) — Eliminar / Reemplazar / Reversar el comprobante del impuesto y la bolsa (PostgreSQL real)', () => {
  let sql: import('postgres').Sql;
  let db: typeof import('../../src/db/client.js').db;
  let corte: import('../helpers/corte-bolsas.js').CorteDePrueba;
  let p: typeof import('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js');
  let nucleo: typeof import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.service.js');
  let reemplazo: typeof import('../../src/modules/flito-impuestos/flito-recibos.reemplazo.js');
  let imp: typeof import('../../src/modules/flito-impuestos/flito-impuestos.service.js');
  let USER: number;
  let quien: { userId: number; username: string; role: string; organismos: string[]; alcance: { enlace: 'ninguno' } };
  let n = 0;
  let conceptosConCompania = false;
  const creados = { clients: [] as number[], vehicles: [] as number[], tramites: [] as string[] };

  beforeAll(async () => {
    const { default: postgres } = await import('postgres');
    sql = postgres(URL!, { max: 2 });
    ({ db } = await import('../../src/db/client.js'));
    corte = (await import('../helpers/corte-bolsas.js')).corteDePrueba(sql);
    p = await import('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js');
    await import('../../src/modules/flito-impuestos/flito-recibos.cambio.js');
    nucleo = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.service.js');
    reemplazo = await import('../../src/modules/flito-impuestos/flito-recibos.reemplazo.js');
    imp = await import('../../src/modules/flito-impuestos/flito-impuestos.service.js');
    const [u] = await sql`SELECT id FROM users ORDER BY id LIMIT 1`;
    USER = u!.id as number;
    conceptosConCompania = (await sql`SELECT 1 FROM information_schema.columns
      WHERE table_name = 'flito_bolsas_unicas_conceptos' AND column_name = 'compania_id'`).length > 0;
    quien = { userId: USER, username: 'epica14783@flit.io', role: 'admin', organismos: [], alcance: { enlace: 'ninguno' } };
  });

  afterAll(async () => {
    if (!sql) return;
    await corte.restaurar();
    const ids = creados.clients.length ? creados.clients : [-1];
    const bolsas = sql`SELECT id FROM flito_bolsas_unicas WHERE alcance = 'compania' AND compania_id IN ${sql(ids)}`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE revierte_movimiento_id IS NOT NULL AND bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_cierres WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_conceptos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas WHERE alcance = 'compania' AND compania_id IN ${sql(ids)}`;
    const tr = creados.tramites.length ? creados.tramites : [NADA];
    const imps = sql`SELECT id FROM flito_impuestos WHERE tramite_id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_impuesto_envios_flit2 WHERE impuesto_id IN (${imps})`;
    await sql`DELETE FROM flito_estado_historial WHERE registro_id::text IN (SELECT id::text FROM flito_impuestos WHERE tramite_id IN ${sql(tr)})`;
    await sql`DELETE FROM audit_logs WHERE resource = 'flito_impuesto' AND resource_id::text IN (SELECT id::text FROM flito_impuestos WHERE tramite_id IN ${sql(tr)})`;
    await sql`DELETE FROM flito_tramite_historial WHERE tramite_id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_soporte_evidencias WHERE impuesto_id IN (${imps})`;
    await sql`DELETE FROM flito_soportes WHERE impuesto_id IN (${imps})`;
    await sql`DELETE FROM flito_impuestos WHERE tramite_id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_tramites WHERE id IN ${sql(tr)}`;
    if (creados.vehicles.length) await sql`DELETE FROM vehicles WHERE id IN ${sql(creados.vehicles)}`;
    await sql`DELETE FROM clients WHERE id IN ${sql(ids)}`;
    await sql.end();
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: DIC_3 });
    await corte.fijar(CORTE);
    extraerReciboMock.mockReset();
    extraerReciboMock.mockResolvedValue({ [CampoImpuesto.VALOR_TOTAL]: campo('250000'), [CampoImpuesto.SELLO_PAGADO]: campo('true') });
  });
  afterEach(() => { vi.useRealTimers(); });

  // ─────────────────────────── Fixtures ───────────────────────────

  interface Escenario { bolsaId: string; tramiteId: string; impuestoId: string }

  /** Compañía con bolsa (1.000.000), trámite en curso e impuesto `pagado` por 250.000, sin cobro aún. */
  async function escenario(): Promise<Escenario> {
    n += 1;
    const sello = `${Math.floor(Math.random() * 1e8)}${n}`;
    const [c] = await sql`INSERT INTO clients (name, document, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
      VALUES (${`EPICA14783 ${sello}`}, ${`8${sello}`.slice(0, 20)}, false, false, false) RETURNING id`;
    const companiaId = c!.id as number;
    creados.clients.push(companiaId);
    // `nombre` también en la de compañía: la BD local puede tener la 0322 de multibolsa (nombre obligatorio); en develop es opcional.
    const [b] = await sql`INSERT INTO flito_bolsas_unicas (alcance, compania_id, nombre, saldo, activa)
      VALUES ('compania', ${companiaId}, ${`Bolsa E14783 ${sello}`}, '1000000', true) RETURNING id`;
    const bolsaId = b!.id as string;
    for (const concepto of ['soat', 'impuesto', 'derecho']) {
      // Idem: con la 0322 de multibolsa, `conceptos` lleva `compania_id` y `activa`; sin ella, la columna no existe.
      if (conceptosConCompania) await sql`INSERT INTO flito_bolsas_unicas_conceptos (bolsa_id, concepto, compania_id, activa) VALUES (${bolsaId}, ${concepto}, ${companiaId}, true)`;
      else await sql`INSERT INTO flito_bolsas_unicas_conceptos (bolsa_id, concepto) VALUES (${bolsaId}, ${concepto})`;
    }
    const [org] = await sql`SELECT codigo FROM organismos_transito_config o
      WHERE NOT EXISTS (SELECT 1 FROM flito_bolsas_unicas_cobertura c WHERE c.organismo_codigo = o.codigo) ORDER BY codigo LIMIT 1`;
    const [v] = await sql`INSERT INTO vehicles DEFAULT VALUES RETURNING id`;
    creados.vehicles.push(v!.id as number);
    const [t] = await sql`INSERT INTO flito_tramites (id_flit, vehiculo_id, sincronizado_en, compania_id, organismo_codigo, flit_estado)
      VALUES (${`E14783-${sello}`}, ${v!.id as number}, now(), ${companiaId}, ${org!.codigo as string}, 'Asignado') RETURNING id`;
    const tramiteId = t!.id as string;
    creados.tramites.push(tramiteId);
    const [i] = await sql`INSERT INTO flito_impuestos (tramite_id, organismo_codigo, compania_id, modalidad_aplicada, estado, valor_pagado, pagado_en)
      VALUES (${tramiteId}, ${org!.codigo as string}, ${companiaId}, 'requiere_gestion', 'pagado', '250000', ${DIC_3}) RETURNING id`;
    return { bolsaId, tramiteId, impuestoId: i!.id as string };
  }

  async function soporte(tipo: string, impuestoId: string, subido = DIC_3): Promise<string> {
    n += 1;
    const [s] = await sql`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre, impuesto_id, subido_en)
      VALUES (${tipo}, 'c.pdf', 'application/pdf', ${`e14783/${n}.pdf`}, ${`e14783${Math.random()}${n}`.slice(0, 64)}, 10, 'test', ${impuestoId}, ${subido})
      RETURNING id`;
    return s!.id as string;
  }

  const outbox = (impuestoId: string, soporteId: string, estado: string) => sql`INSERT INTO flito_impuesto_envios_flit2
      (impuesto_id, estado, destino, soporte_id, soporte_enviado_id) VALUES (${impuestoId}, ${estado}, 'flit2', ${soporteId}, ${estado === 'enviado' ? soporteId : null})`;
  const movimientos = (bolsaId: string) => sql`SELECT * FROM flito_bolsas_unicas_movimientos WHERE bolsa_id = ${bolsaId} ORDER BY created_at, tipo DESC, id`;
  const saldo = async (bolsaId: string) => Number((await sql`SELECT saldo FROM flito_bolsas_unicas WHERE id = ${bolsaId}`)[0]!.saldo);
  const estado = async (impuestoId: string) => (await sql`SELECT estado FROM flito_impuestos WHERE id = ${impuestoId}`)[0]!.estado as string;
  const retirado = async (id: string) => (await sql`SELECT retirado_en IS NOT NULL AS r FROM flito_soportes WHERE id = ${id}`)[0]!.r as boolean;
  const cerrar = async (bolsaId: string) => {
    vi.setSystemTime(ENE_5);
    await sql`INSERT INTO flito_bolsas_unicas_cierres (bolsa_id, periodo, saldo_inicial, total_entradas, total_salidas, saldo_final, movimientos, cerrado_por_nombre)
      VALUES (${bolsaId}, '2026-12', 0, 0, 0, 0, 0, 'epica14783')`;
  };
  const cobrar = (e: Escenario) => db.transaction((tx) => p.cobrarPagoImpuesto(tx, e.impuestoId, '250000', quien));
  const actor = () => ({ userId: USER, username: 'epica14783@flit.io', role: 'admin' });
  const eliminar = (e: Escenario, soporteId: string, confirmarIrreversible?: boolean) =>
    nucleo.cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'impuesto', id: e.impuestoId }, soporteId, actor: actor(), confirmarIrreversible });
  const devolucion = async (soporteId: string, tipo = 'recibo_impuesto') =>
    (await nucleo.conCambioSoportes([{ id: soporteId, origen: 'impuesto', tipo }]))[0]!.cambio.devolucionBolsa;
  const archivo = () => {
    n += 1;
    return { originalname: 'nuevo.pdf', mimetype: 'application/pdf', buffer: Buffer.from(`%PDF-1.4 e14783 ${n} ${Math.random()}`), size: 40 };
  };

  // ─────────────────────────── Eliminar ───────────────────────────

  it('(1) pago único de un pagado con descuento → solicitado, entrada contra: y saldo restituido; el GET previo daba el mismo valor', async () => {
    const e = await escenario();
    const pago = await soporte('recibo_impuesto', e.impuestoId);
    await cobrar(e);
    expect(await saldo(e.bolsaId)).toBe(750_000);
    expect(await devolucion(pago)).toEqual({ valor: 250_000 });

    const r = await eliminar(e, pago);
    expect(r.efectoAplicado).toBe('vuelve_a_solicitado');
    expect(await estado(e.impuestoId)).toBe('solicitado');
    const m = await movimientos(e.bolsaId);
    expect(m).toHaveLength(2);
    const salida = m.find((x) => x.tipo === 'salida')!;
    expect(m.find((x) => x.tipo === 'entrada')).toMatchObject({ revierte_movimiento_id: salida.id, llave_idempotencia: `contra:${salida.id}` });
    expect(String(m.find((x) => x.tipo === 'entrada')!.observacion)).toContain('Reversa del impuesto: Comprobante eliminado (sin motivo)');
    expect(await saldo(e.bolsaId)).toBe(1_000_000);
  });

  it('(3) periodo cerrado → PeriodoCerradoError con bolsa y periodo; nada cambia (soporte vigente, sin evidencia, pagado, sin movimientos, outbox intacto)', async () => {
    const e = await escenario();
    const pago = await soporte('recibo_impuesto', e.impuestoId);
    await outbox(e.impuestoId, pago, 'pendiente');
    await cobrar(e);
    await cerrar(e.bolsaId);
    await expect(eliminar(e, pago)).rejects.toMatchObject({ bolsaId: e.bolsaId, periodo: '2026-12' });
    await expect(eliminar(e, pago)).rejects.toBeInstanceOf(p.PeriodoCerradoError);
    expect(await retirado(pago)).toBe(false);
    expect(await sql`SELECT 1 FROM flito_soporte_evidencias WHERE soporte_anterior_id = ${pago}`).toHaveLength(0);
    expect(await estado(e.impuestoId)).toBe('pagado');
    expect(await movimientos(e.bolsaId)).toHaveLength(1);
    expect((await sql`SELECT estado, soporte_id, version FROM flito_impuesto_envios_flit2 WHERE impuesto_id = ${e.impuestoId}`)[0])
      .toMatchObject({ estado: 'pendiente', soporte_id: pago, version: 1 });
  });

  it('(4) queda_otro_vigente con descuento y periodo cerrado → elimina sin movimientos; devolucionBolsa = null', async () => {
    const e = await escenario();
    await soporte('recibo_caja_impuesto', e.impuestoId, new Date('2026-12-02T15:00:00Z'));
    const pago = await soporte('recibo_impuesto', e.impuestoId);
    await cobrar(e);
    await cerrar(e.bolsaId);
    expect(await devolucion(pago)).toBeNull();
    const r = await eliminar(e, pago);
    expect(r.efectoAplicado).toBeNull();
    expect(await estado(e.impuestoId)).toBe('pagado');
    expect(await movimientos(e.bolsaId)).toHaveLength(1);
  });

  it('(5) pagado sin descuento → devolucionBolsa = null y eliminar sin movimientos', async () => {
    const e = await escenario();
    const pago = await soporte('recibo_impuesto', e.impuestoId);
    expect(await devolucion(pago)).toBeNull();
    await eliminar(e, pago);
    expect(await estado(e.impuestoId)).toBe('solicitado');
    expect(await movimientos(e.bolsaId)).toHaveLength(0);
  });

  it('(6) ya_enviado_a_flit + confirmarIrreversible → también devuelve (outbox intacto)', async () => {
    const e = await escenario();
    const pago = await soporte('recibo_impuesto', e.impuestoId);
    await outbox(e.impuestoId, pago, 'enviado');
    await cobrar(e);
    await eliminar(e, pago, true);
    expect(await estado(e.impuestoId)).toBe('solicitado');
    expect(await saldo(e.bolsaId)).toBe(1_000_000);
    expect((await sql`SELECT estado FROM flito_impuesto_envios_flit2 WHERE impuesto_id = ${e.impuestoId}`)[0]!.estado).toBe('enviado');
  });

  // ─────────────────────────── Reemplazar (RN-R5) ───────────────────────────

  it('(7) reemplazar el pago de un pagado → RN-R5 neto cero por la ruta nueva y por la vieja; el anterior queda como evidencia', async () => {
    const nueva = await escenario();
    const pagoN = await soporte('recibo_impuesto', nueva.impuestoId);
    await cobrar(nueva);
    const r = await nucleo.cambiarSoporte({
      accion: 'reemplazar', entrada: { contexto: 'impuesto', id: nueva.impuestoId }, soporteId: pagoN, actor: actor(), archivo: archivo(),
    });
    expect(r.accion).toBe('reemplazado');
    expect(await retirado(pagoN)).toBe(true);
    expect(await estado(nueva.impuestoId)).toBe('pagado');
    expect((await movimientos(nueva.bolsaId)).map((x) => x.tipo).sort()).toEqual(['entrada', 'salida', 'salida']);
    expect(await saldo(nueva.bolsaId)).toBe(750_000);

    const vieja = await escenario();
    const pagoV = await soporte('recibo_impuesto', vieja.impuestoId);
    await cobrar(vieja);
    const rv = await reemplazo.reemplazarComprobantePago(vieja.impuestoId, archivo(), quien as never);
    expect(rv).toMatchObject({ resultado: 'reemplazado', soportesDescartados: [pagoV] });
    expect(await retirado(pagoV)).toBe(true);
    expect((await movimientos(vieja.bolsaId)).map((x) => x.tipo).sort()).toEqual(['entrada', 'salida', 'salida']);
    expect(await saldo(vieja.bolsaId)).toBe(750_000);
  });

  it('(7) reemplazar con el periodo cerrado → PeriodoCerradoError; el anterior sigue vigente y no hay soporte nuevo ni movimientos', async () => {
    const e = await escenario();
    const pago = await soporte('recibo_impuesto', e.impuestoId);
    await cobrar(e);
    await cerrar(e.bolsaId);
    await expect(reemplazo.reemplazarComprobantePago(e.impuestoId, archivo(), quien as never)).rejects.toBeInstanceOf(p.PeriodoCerradoError);
    expect(await retirado(pago)).toBe(false);
    expect(await sql`SELECT id FROM flito_soportes WHERE impuesto_id = ${e.impuestoId}`).toHaveLength(1);
    expect(await movimientos(e.bolsaId)).toHaveLength(1);
  });

  // ─────────────────────────── Carrera y reversa ───────────────────────────

  it('(8) carrera: Eliminar el pago ∥ cobrarPagoImpuesto del mismo trámite → ambos terminan, sin deadlock', async () => {
    const e = await escenario();
    const pago = await soporte('recibo_impuesto', e.impuestoId);
    await cobrar(e);
    const r = await Promise.allSettled([eliminar(e, pago), cobrar(e)]);
    expect(r.map((x) => x.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await estado(e.impuestoId)).toBe('solicitado');
  });

  it('(R) la reversa desde pagado con descuento retira el pago Y devuelve lo cobrado', async () => {
    const e = await escenario();
    const pago = await soporte('recibo_impuesto', e.impuestoId);
    await cobrar(e);
    await imp.reversar(e.impuestoId, 'solicitado' as never, undefined, quien as never);
    expect(await retirado(pago)).toBe(true);
    expect(await estado(e.impuestoId)).toBe('solicitado');
    expect(await saldo(e.bolsaId)).toBe(1_000_000);
  });
});
