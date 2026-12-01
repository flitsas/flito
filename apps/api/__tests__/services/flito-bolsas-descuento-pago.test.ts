// Bug #14815 (Épica #13412, ADR-0053) — la bolsa descuenta cuando el ítem queda PAGADO por su MÓDULO dueño
// (impuesto por `conciliar`/revisión/reversa, SOAT por `pagarEnTx`/reversa, derecho por `registrar`), sin doble
// cobro con el comprobante universal en ningún orden, y devuelve lo cobrado al reversar/reemplazar (409 si el
// periodo está cerrado). Contra PostgreSQL de verdad.
//
// Se activa con `TEST_DATABASE_URL`; sin ella se SALTA (el CI no levanta Postgres). Un `skipped` NO es verde.
// Cada caso crea su compañía, sus bolsas y su trámite; todo se borra en `afterAll`. Reloj fijo con
// `vi.useFakeTimers({ toFake: ['Date'] })` (el libro rechaza fechas futuras).

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';

const URL = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
// R2 (carga por fase de la LIQUIDACIÓN por el camino real): sin OCR, sin almacenamiento y sin compresión de verdad.
const extraerReciboMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/flito-ocr/flito-ocr.service.js', async (orig) => ({ ...(await orig() as object), extraerReciboImpuesto: extraerReciboMock }));
vi.mock('../../src/services/storage.js', async (orig) => ({ ...(await orig() as object), uploadEntityDocument: vi.fn().mockResolvedValue('bug14815/liquidacion.pdf') }));
vi.mock('../../src/modules/flito-impuestos/flito-recibos.compresion.js', async (orig) => ({
  ...(await orig() as object), comprimirComprobante: vi.fn(async (a: { buffer: Buffer }) => ({ buffer: a.buffer })),
}));

const CORTE = '2026-12-01';
/** 03-dic-2026 10:00 COT. */
const DIC_3 = new Date('2026-12-03T15:00:00Z');
/** 05-ene-2027 10:00 COT: diciembre ya se puede cerrar. */
const ENE_5 = new Date('2027-01-05T15:00:00Z');
const NADA = '00000000-0000-0000-0000-000000000000';

describe.skipIf(!URL)('Bug #14815 — descuento de bolsa por pago en el módulo dueño (PostgreSQL real)', () => {
  let sql: import('postgres').Sql;
  let db: typeof import('../../src/db/client.js').db;
  let corte: import('../helpers/corte-bolsas.js').CorteDePrueba;
  let d: typeof import('../../src/modules/flito-bolsas/flito-bolsas.descuento.js');
  let p: typeof import('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js');
  let soat: typeof import('../../src/modules/flito-soat/flito-soat.service.js');
  let imp: typeof import('../../src/modules/flito-impuestos/flito-impuestos.service.js');
  let recibos: typeof import('../../src/modules/flito-impuestos/flito-recibos.service.js');
  let derechos: typeof import('../../src/modules/flito-derechos/flito-derechos.service.js');
  let USER: number;
  let ctx: { userId: number; nombre: string };
  let quien: { userId: number; username: string; role: string; organismos: string[]; alcance: { enlace: 'ninguno' } };
  let n = 0;
  let libres: string[] = [];
  const creados = {
    clients: [] as number[], vehicles: [] as number[], tramites: [] as string[], soats: [] as string[],
    soportes: [] as string[], transito: [] as string[],
  };

  beforeAll(async () => {
    const { default: postgres } = await import('postgres');
    sql = postgres(URL!, { max: 2 });
    ({ db } = await import('../../src/db/client.js'));
    corte = (await import('../helpers/corte-bolsas.js')).corteDePrueba(sql);
    d = await import('../../src/modules/flito-bolsas/flito-bolsas.descuento.js');
    p = await import('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js');
    soat = await import('../../src/modules/flito-soat/flito-soat.service.js');
    imp = await import('../../src/modules/flito-impuestos/flito-impuestos.service.js');
    recibos = await import('../../src/modules/flito-impuestos/flito-recibos.service.js');
    derechos = await import('../../src/modules/flito-derechos/flito-derechos.service.js');
    const [u] = await sql`SELECT id FROM users ORDER BY id LIMIT 1`;
    USER = u!.id as number;
    ctx = { userId: USER, nombre: 'bug14815@flit.io' };
    quien = { userId: USER, username: 'bug14815@flit.io', role: 'admin', organismos: [], alcance: { enlace: 'ninguno' } };
    libres = (await sql`SELECT codigo FROM organismos_transito_config o
      WHERE NOT EXISTS (SELECT 1 FROM flito_bolsas_unicas_cobertura c WHERE c.organismo_codigo = o.codigo)
      ORDER BY codigo LIMIT 40`).map((f) => f.codigo as string);
  });

  afterAll(async () => {
    if (!sql) return;
    await corte.restaurar();
    const ids = creados.clients.length ? creados.clients : [-1];
    const tb = creados.transito.length ? creados.transito : [NADA];
    const bolsas = sql`SELECT id FROM flito_bolsas_unicas WHERE (alcance = 'compania' AND compania_id IN ${sql(ids)}) OR id IN ${sql(tb)}`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE revierte_movimiento_id IS NOT NULL AND bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_cierres WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_conceptos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_cobertura WHERE bolsa_id IN ${sql(tb)}`;
    await sql`DELETE FROM flito_bolsas_unicas WHERE (alcance = 'compania' AND compania_id IN ${sql(ids)}) OR id IN ${sql(tb)}`;
    const tr = creados.tramites.length ? creados.tramites : [NADA];
    const imps = sql`SELECT id FROM flito_impuestos WHERE tramite_id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_impuesto_envios_flit2 WHERE impuesto_id IN (${imps})`;
    await sql`DELETE FROM flito_estado_historial WHERE registro_id::text IN (SELECT id::text FROM flito_impuestos WHERE tramite_id IN ${sql(tr)})`;
    await sql`DELETE FROM audit_logs WHERE resource = 'flito_impuesto' AND resource_id::text IN (SELECT id::text FROM flito_impuestos WHERE tramite_id IN ${sql(tr)})`;
    await sql`DELETE FROM flito_comprobantes WHERE tramite_id IN ${sql(tr)}`;
    const delDerecho = (await sql`SELECT id, soporte_id FROM flito_derechos_tramite WHERE tramite_id IN ${sql(tr)}`);
    const sop = [...creados.soportes, ...delDerecho.map((f) => f.soporte_id as string).filter(Boolean), NADA];
    await sql`UPDATE flito_soportes SET derecho_id = NULL, impuesto_id = NULL, soat_id = NULL WHERE id IN ${sql(sop)}`;
    if (delDerecho.length) await sql`DELETE FROM audit_logs WHERE resource_id::text IN ${sql(delDerecho.map((f) => String(f.id)))}`;
    await sql`DELETE FROM flito_derechos_tramite WHERE tramite_id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_soportes WHERE id IN ${sql(sop)}`;
    await sql`DELETE FROM flito_soportes WHERE impuesto_id IN (SELECT id FROM flito_impuestos WHERE tramite_id IN ${sql(tr)})`;
    await sql`DELETE FROM flito_impuestos WHERE tramite_id IN ${sql(tr)}`;
    await sql`UPDATE flito_tramites SET soat_id = NULL WHERE id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_tramites WHERE id IN ${sql(tr)}`;
    if (creados.soats.length) {
      await sql`DELETE FROM flito_estado_historial WHERE registro_id::text IN ${sql(creados.soats)}`;
      await sql`DELETE FROM audit_logs WHERE resource = 'flito_soat' AND resource_id::text IN ${sql(creados.soats)}`;
      await sql`DELETE FROM flito_soat WHERE id IN ${sql(creados.soats)}`;
    }
    if (creados.vehicles.length) await sql`DELETE FROM vehicles WHERE id IN ${sql(creados.vehicles)}`;
    await sql`DELETE FROM clients WHERE id IN ${sql(ids)}`;
    await sql.end();
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: DIC_3 });
    await corte.fijar(CORTE);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // ─────────────────────────── Fixtures ───────────────────────────

  interface Escenario {
    companiaId: number; bolsaId: string | null; tramiteId: string; vehiculoId: number; org: string;
    transitoId: string | null; impuestoId: string | null; soatId: string | null;
  }
  interface Opciones {
    sinBolsa?: boolean; saldo?: number; autogestionImpuestos?: boolean; sinTransito?: boolean;
    impuesto?: 'solicitado' | 'pagado' | 'pendiente'; valorPagado?: number;
    soat?: 'pendiente' | 'solicitado' | 'pagado'; soatSinTramite?: boolean;
  }

  async function escenario(o: Opciones = {}): Promise<Escenario> {
    n += 1;
    const sello = `${Math.floor(Math.random() * 1e8)}${n}`;
    const [c] = await sql`INSERT INTO clients (name, document, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
      VALUES (${`BUG14815 ${sello}`}, ${`7${sello}`.slice(0, 20)}, false, ${o.autogestionImpuestos ?? false}, false) RETURNING id`;
    const companiaId = c!.id as number;
    creados.clients.push(companiaId);
    let bolsaId: string | null = null;
    if (!o.sinBolsa) {
      const [b] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, compania_id, saldo, activa)
        VALUES ('compania', 'Bolsa principal', ${companiaId}, ${String(o.saldo ?? 1_000_000)}, true) RETURNING id`;
      bolsaId = b!.id as string;
      for (const concepto of ['soat', 'impuesto', 'derecho']) {
        await sql`INSERT INTO flito_bolsas_unicas_conceptos (bolsa_id, concepto, compania_id, activa) SELECT id, ${concepto}, compania_id, activa FROM flito_bolsas_unicas WHERE id = ${bolsaId}`;
      }
    }
    const org = libres.shift();
    if (!org) throw new Error('No quedan secretarías sin cobertura en la BD de pruebas');
    let transitoId: string | null = null;
    if (!o.sinTransito) {
      const [t] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, saldo, activa)
        VALUES ('transito', ${`Tránsito BUG14815 ${sello}`}, '5000000', true) RETURNING id`;
      transitoId = t!.id as string;
      creados.transito.push(transitoId);
      for (const concepto of ['soat', 'impuesto', 'derecho']) {
        await sql`INSERT INTO flito_bolsas_unicas_cobertura (bolsa_id, organismo_codigo, concepto, activa) VALUES (${transitoId}, ${org}, ${concepto}, true)`;
      }
    }
    const [v] = await sql`INSERT INTO vehicles DEFAULT VALUES RETURNING id`;
    const vehiculoId = v!.id as number;
    creados.vehicles.push(vehiculoId);
    const [t] = await sql`INSERT INTO flito_tramites (id_flit, vehiculo_id, sincronizado_en, compania_id, organismo_codigo)
      VALUES (${`BUG14815-${sello}`}, ${vehiculoId}, now(), ${companiaId}, ${org}) RETURNING id`;
    const tramiteId = t!.id as string;
    creados.tramites.push(tramiteId);
    let impuestoId: string | null = null;
    if (o.impuesto) {
      const [i] = await sql`INSERT INTO flito_impuestos (tramite_id, organismo_codigo, compania_id, modalidad_aplicada, estado, valor_pagado, pagado_en)
        VALUES (${tramiteId}, ${org}, ${companiaId}, 'requiere_gestion', ${o.impuesto}, ${o.valorPagado === undefined ? null : String(o.valorPagado)},
          ${o.impuesto === 'pagado' ? DIC_3 : null}) RETURNING id`;
      impuestoId = i!.id as string;
    }
    let soatId: string | null = null;
    if (o.soat) {
      const [s] = await sql`INSERT INTO flito_soat (vin, vehiculo_id, compania_id, origen, organismo_codigo, estado, valor_pagado)
        VALUES (${`B${sello}`.slice(0, 17)}, ${vehiculoId}, ${companiaId}, 'tramite', ${org}, ${o.soat},
          ${o.valorPagado === undefined ? null : String(o.valorPagado)}) RETURNING id`;
      soatId = s!.id as string;
      creados.soats.push(soatId);
      if (!o.soatSinTramite) await sql`UPDATE flito_tramites SET soat_id = ${soatId} WHERE id = ${tramiteId}`;
    }
    return { companiaId, bolsaId, tramiteId, vehiculoId, org, transitoId, impuestoId, soatId };
  }

  async function soporte(tipo: string, fk: { soatId?: string; impuestoId?: string } = {}): Promise<string> {
    n += 1;
    const [s] = await sql`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre, soat_id, impuesto_id)
      VALUES (${tipo}, 'c.pdf', 'application/pdf', ${`bug14815/${n}.pdf`}, ${`b14815${Math.random()}${n}`.slice(0, 64)}, 10, 'test',
        ${fk.soatId ?? null}, ${fk.impuestoId ?? null}) RETURNING id`;
    creados.soportes.push(s!.id as string);
    return s!.id as string;
  }

  async function comprobante(tramiteId: string, concepto: string, valor: number): Promise<string> {
    const soporteId = await soporte('comprobante_pago');
    const [c] = await sql`INSERT INTO flito_comprobantes (lote_id, soporte_id, extraccion, subido_por_id, subido_por_nombre,
        estado, tramite_id, concepto, es_pago, valor, soporte_aplicado_id, aplicado_en, aplicado_por_id, aplicado_motivo)
      VALUES (gen_random_uuid(), ${soporteId}, '{}'::jsonb, ${USER}, 'test', 'aplicado', ${tramiteId}, ${concepto}, true,
        ${String(valor)}, ${soporteId}, now(), ${USER}, 'cruce manual de prueba') RETURNING id`;
    return c!.id as string;
  }

  const movimientos = (bolsaId: string) => sql`SELECT *, fecha::text AS fecha FROM flito_bolsas_unicas_movimientos
    WHERE bolsa_id = ${bolsaId} ORDER BY created_at, tipo DESC, id`;
  const saldo = async (bolsaId: string) => Number((await sql`SELECT saldo FROM flito_bolsas_unicas WHERE id = ${bolsaId}`)[0]!.saldo);
  const cerrar = (bolsaId: string, periodo: string) => sql`INSERT INTO flito_bolsas_unicas_cierres
      (bolsa_id, periodo, saldo_inicial, total_entradas, total_salidas, saldo_final, movimientos, cerrado_por_nombre)
    VALUES (${bolsaId}, ${periodo}, 0, 0, 0, 0, 0, 'bug14815')`;
  const universal = (comprobanteId: string, tramiteId: string, concepto: string, valor: number) => db.transaction((tx) => d.descontarComprobante(tx, {
    comprobanteId, tramiteId, concepto: concepto as never, esPago: true, valor: String(valor), aplicadoEn: DIC_3,
  }, ctx));
  const cobrarImpuesto = (e: Escenario, valor: number) => db.transaction((tx) => p.cobrarPagoImpuesto(tx, e.impuestoId!, String(valor), quien));
  const cobrarDerecho = (e: Escenario, valor: number) => db.transaction((tx) => p.cobrarPagoDerecho(tx, e.tramiteId, String(valor), quien));
  const cobrarSoat = (e: Escenario, valor: number) => db.transaction((tx) => p.cobrarPagoSoat(tx, e.soatId!, String(valor), quien));

  // ───────────── D — varias bolsas por compañía (PR 2, 0322): la bolsa la elige el CONCEPTO ─────────────

  describe('D — varias bolsas por compañía: cada pago cae en la bolsa que cubre su concepto', () => {
    /** Repro central: TESLA con bolsa A «Impuestos» (impuesto + derecho) y bolsa B «SOAT» (soat). */
    async function dosBolsas(e: Escenario): Promise<{ a: string; b: string }> {
      const a = e.bolsaId!;
      await sql`UPDATE flito_bolsas_unicas SET nombre = 'Impuestos' WHERE id = ${a}`;
      await sql`DELETE FROM flito_bolsas_unicas_conceptos WHERE bolsa_id = ${a} AND concepto = 'soat'`;
      const [b] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, compania_id, saldo, activa)
        VALUES ('compania', 'SOAT', ${e.companiaId}, '2000000', true) RETURNING id`;
      await sql`INSERT INTO flito_bolsas_unicas_conceptos (bolsa_id, concepto, compania_id, activa) VALUES (${b!.id}, 'soat', ${e.companiaId}, true)`;
      return { a, b: b!.id as string };
    }

    it('D1 · impuesto pagado por su módulo descuenta la bolsa A (impuestos), NO la B (SOAT)', async () => {
      const e = await escenario({ impuesto: 'solicitado', sinTransito: true });
      const { a, b } = await dosBolsas(e);
      const r = await cobrarImpuesto(e, 250_000);
      expect(r!.movimientos.filter((m) => m.alcance === 'compania').map((m) => m.bolsaId)).toEqual([a]);
      expect(await movimientos(a)).toHaveLength(1);
      expect(await movimientos(b)).toHaveLength(0);
      expect([await saldo(a), await saldo(b)]).toEqual([750_000, 2_000_000]);
    });

    it('D2 · SOAT pagado por su módulo descuenta la bolsa B (SOAT), NO la A', async () => {
      const e = await escenario({ soat: 'solicitado', sinTransito: true });
      const { a, b } = await dosBolsas(e);
      const r = await cobrarSoat(e, 400_000);
      expect(r!.movimientos.filter((m) => m.alcance === 'compania').map((m) => m.bolsaId)).toEqual([b]);
      expect(await movimientos(a)).toHaveLength(0);
      expect([await saldo(a), await saldo(b)]).toEqual([1_000_000, 1_600_000]);
    });

    it('D3 · comprobante universal de derecho descuenta la bolsa A (que cubre derecho), no la B', async () => {
      const e = await escenario({ sinTransito: true });
      const { a, b } = await dosBolsas(e);
      const c = await comprobante(e.tramiteId, 'derecho', 90_000);
      const r = await universal(c, e.tramiteId, 'derecho', 90_000);
      expect(r!.movimientos.filter((m) => m.alcance === 'compania').map((m) => m.bolsaId)).toEqual([a]);
      expect(await movimientos(b)).toHaveLength(0);
    });

    it('D4 · concepto que ninguna bolsa activa cubre → `concepto_no_cubierto`; si solo lo cubre una INACTIVA → `inactiva`', async () => {
      const e = await escenario({ soat: 'solicitado', sinTransito: true });
      const { b } = await dosBolsas(e);
      await sql`UPDATE flito_bolsas_unicas SET activa = false, inactivada_en = now() WHERE id = ${b}`;
      const r = await cobrarSoat(e, 400_000);
      const deCompania = (x: typeof r) => x!.omitidos.filter((o) => o.alcance === 'compania').map((o) => o.motivo);
      expect(deCompania(r)).toEqual(['inactiva']);
      await sql`DELETE FROM flito_bolsas_unicas_conceptos WHERE bolsa_id = ${b}`;
      const r2 = await cobrarSoat(e, 400_000);
      expect(deCompania(r2)).toEqual(['concepto_no_cubierto']);
      expect(await movimientos(b)).toHaveLength(0);
    });

    it('D5 · la liquidación asienta cada concepto en SU bolsa (impuesto → A, soat → B) en una sola tx', async () => {
      const e = await escenario({ sinTransito: true });
      const { a, b } = await dosBolsas(e);
      const { registrarSalidasLiquidacion } = await import('../../src/modules/flito-bolsas/flito-bolsas.libro.js');
      const asentados = await db.transaction((tx) => registrarSalidasLiquidacion(tx, {
        companiaId: e.companiaId, tramiteId: e.tramiteId, fecha: '2026-12-03',
        conceptos: [
          { concepto: 'soat', valor: 300_000, organismoCodigo: null, llave: `soat:liq-${e.tramiteId}` },
          { concepto: 'impuesto', valor: 100_000, organismoCodigo: null, llave: `impuesto:liq-${e.tramiteId}` },
        ],
      }, ctx));
      expect(asentados.map((m) => [m.concepto, m.bolsaId])).toEqual([['soat', b], ['impuesto', a]]);
      expect([await saldo(a), await saldo(b)]).toEqual([900_000, 1_700_000]);
    });
  });

  // ─────────────────────────── Parte A — el gancho ───────────────────────────

  describe('A — el gancho de módulo descuenta compañía y tránsito', () => {
    it('A1 · impuesto pagado por su módulo 250.000 → salida salida:impuesto:<trámite> y consumo:impuesto:<trámite>, sin comprobante ni soporte', async () => {
      const e = await escenario({ impuesto: 'solicitado' });
      const r = await cobrarImpuesto(e, 250_000);
      expect(r!.omitidos).toEqual([]);
      const [mc, ...rc] = await movimientos(e.bolsaId!);
      expect(rc).toHaveLength(0);
      expect(mc).toMatchObject({
        tipo: 'salida', origen: 'comprobante', concepto: 'impuesto', tramite_id: e.tramiteId, comprobante_id: null, soporte_id: null,
        llave_idempotencia: `salida:impuesto:${e.tramiteId}`, fecha: '2026-12-03', periodo: '2026-12',
      });
      const [mt] = await movimientos(e.transitoId!);
      expect(mt).toMatchObject({ tipo: 'salida', comprobante_id: null, organismo_codigo: e.org, llave_idempotencia: `consumo:impuesto:${e.tramiteId}` });
      expect(await saldo(e.bolsaId!)).toBe(750_000);
      expect(await saldo(e.transitoId!)).toBe(4_750_000);
    });

    it('A2 · segunda llamada sobre el mismo ítem → idempotente: ningún movimiento nuevo', async () => {
      const e = await escenario({ impuesto: 'solicitado' });
      await cobrarImpuesto(e, 250_000);
      const r = await cobrarImpuesto(e, 250_000);
      expect(r!.movimientos).toHaveLength(2);
      expect(await movimientos(e.bolsaId!)).toHaveLength(1);
      expect(await movimientos(e.transitoId!)).toHaveLength(1);
      expect(await saldo(e.bolsaId!)).toBe(750_000);
    });

    it('A3 · pagado ANTES del corte → antes_del_corte en los dos alcances, nada escrito', async () => {
      const e = await escenario({ impuesto: 'solicitado' });
      const r = await db.transaction((tx) => p.descontarPagoDeItem(tx, {
        concepto: 'impuesto', registroId: e.impuestoId!, tramiteId: e.tramiteId, valor: '250000', aplicadoEn: new Date('2026-11-30T15:00:00Z'),
      }, ctx));
      expect(r!.omitidos.map((o) => o.motivo)).toEqual(['antes_del_corte', 'antes_del_corte']);
      expect(await movimientos(e.bolsaId!)).toHaveLength(0);
    });

    it('A4 · sin corte registrado → null y nada escrito', async () => {
      const e = await escenario({ impuesto: 'solicitado' });
      await corte.quitar();
      expect(await cobrarImpuesto(e, 250_000)).toBeNull();
      expect(await movimientos(e.bolsaId!)).toHaveLength(0);
    });

    it('A5 · compañía que autogestiona impuestos → compañía autogestionado; tránsito cobra igual (RN-T3)', async () => {
      const e = await escenario({ impuesto: 'solicitado', autogestionImpuestos: true });
      const r = await cobrarImpuesto(e, 250_000);
      expect(r!.omitidos).toEqual([{ alcance: 'compania', motivo: 'autogestionado' }]);
      expect(await movimientos(e.bolsaId!)).toHaveLength(0);
      expect(await movimientos(e.transitoId!)).toHaveLength(1);
    });

    it('A6 · sin bolsa de compañía → sin_bolsa; saldo insuficiente → negativo con alerta, no bloquea', async () => {
      const sinBolsa = await escenario({ impuesto: 'solicitado', sinBolsa: true, sinTransito: true });
      const r1 = await cobrarImpuesto(sinBolsa, 250_000);
      expect(r1!.omitidos).toContainEqual({ alcance: 'compania', motivo: 'sin_bolsa' });
      const corta = await escenario({ impuesto: 'solicitado', saldo: 100_000, sinTransito: true });
      const r2 = await cobrarImpuesto(corta, 250_000);
      expect(r2!.alertas).toEqual([expect.objectContaining({ alcance: 'compania', saldoResultante: -150_000 })]);
      expect(await saldo(corta.bolsaId!)).toBe(-150_000);
    });

    it('A7 · SOAT sin trámite → salida:soat:<id> con trámite NULL; tránsito con la secretaría de flito_soat', async () => {
      const e = await escenario({ soat: 'solicitado', soatSinTramite: true });
      const r = await cobrarSoat(e, 480_000);
      expect(r!.omitidos).toEqual([]);
      expect((await movimientos(e.bolsaId!))[0]).toMatchObject({ concepto: 'soat', tramite_id: null, llave_idempotencia: `salida:soat:${e.soatId}` });
      expect((await movimientos(e.transitoId!))[0]).toMatchObject({ organismo_codigo: e.org, llave_idempotencia: `consumo:soat:${e.soatId}` });
    });

    it('A8 · derecho por su módulo → salida:derecho:<trámite>; sin fila aún, la secretaría del trámite', async () => {
      const e = await escenario();
      await cobrarDerecho(e, 90_000);
      expect((await movimientos(e.bolsaId!))[0]).toMatchObject({ concepto: 'derecho', llave_idempotencia: `salida:derecho:${e.tramiteId}`, comprobante_id: null });
      expect((await movimientos(e.transitoId!))[0]).toMatchObject({ organismo_codigo: e.org, llave_idempotencia: `consumo:derecho:${e.tramiteId}` });
    });

    it('A9 · valor nulo o cero → sin asiento', async () => {
      const e = await escenario({ impuesto: 'solicitado' });
      const r = await db.transaction((tx) => p.cobrarPagoImpuesto(tx, e.impuestoId!, null, quien));
      expect(r).toEqual({ movimientos: [], omitidos: [], alertas: [] });
      expect(await movimientos(e.bolsaId!)).toHaveLength(0);
    });
  });

  // ─────────────────────────── Sin doble cobro (A.2) ───────────────────────────

  describe('A.2 — sin doble cobro entre el universal y el módulo, en cualquier orden', () => {
    for (const concepto of ['impuesto', 'derecho'] as const) {
      it(`${concepto} · universal → módulo: un solo movimiento por alcance`, async () => {
        const e = await escenario({ impuesto: concepto === 'impuesto' ? 'solicitado' : undefined });
        const k = await comprobante(e.tramiteId, concepto, 300_000);
        await universal(k, e.tramiteId, concepto, 300_000);
        const r = concepto === 'impuesto' ? await cobrarImpuesto(e, 300_000) : await cobrarDerecho(e, 300_000);
        expect(r!.alertas).toEqual([]);
        expect(await movimientos(e.bolsaId!)).toHaveLength(1);
        expect(await movimientos(e.transitoId!)).toHaveLength(1);
        expect((await movimientos(e.bolsaId!))[0]).toMatchObject({ comprobante_id: k });
        expect(await saldo(e.bolsaId!)).toBe(700_000);
      });

      it(`${concepto} · módulo → universal: un solo movimiento por alcance`, async () => {
        const e = await escenario({ impuesto: concepto === 'impuesto' ? 'solicitado' : undefined });
        if (concepto === 'impuesto') await cobrarImpuesto(e, 300_000); else await cobrarDerecho(e, 300_000);
        const k = await comprobante(e.tramiteId, concepto, 300_000);
        const r = await universal(k, e.tramiteId, concepto, 300_000);
        expect(r!.omitidos).toEqual([]);
        expect(r!.movimientos).toHaveLength(2);
        expect(await movimientos(e.bolsaId!)).toHaveLength(1);
        expect(await movimientos(e.transitoId!)).toHaveLength(1);
        expect(await saldo(e.transitoId!)).toBe(4_700_000);
      });
    }

    it('SOAT · universal → módulo y módulo → universal: un solo movimiento por alcance (llave salida:soat:<id>)', async () => {
      const a = await escenario({ soat: 'solicitado' });
      const ka = await comprobante(a.tramiteId, 'soat', 480_000);
      await universal(ka, a.tramiteId, 'soat', 480_000);
      await cobrarSoat(a, 480_000);
      const b = await escenario({ soat: 'solicitado' });
      await cobrarSoat(b, 480_000);
      const kb = await comprobante(b.tramiteId, 'soat', 480_000);
      await universal(kb, b.tramiteId, 'soat', 480_000);
      for (const e of [a, b]) {
        expect(await movimientos(e.bolsaId!)).toHaveLength(1);
        expect(await movimientos(e.transitoId!)).toHaveLength(1);
      }
    });

    it('llave PREVIA salida:comprobante:<id> viva del mismo trámite × concepto → el módulo no vuelve a cobrar (chequeo semántico)', async () => {
      const e = await escenario({ impuesto: 'solicitado' });
      const k = await comprobante(e.tramiteId, 'impuesto', 300_000);
      // Así quedaron los cobros del universal antes del Bug #14815 (llave por comprobante).
      await sql`INSERT INTO flito_bolsas_unicas_movimientos (bolsa_id, tipo, origen, valor, saldo_resultante, periodo, fecha,
          registrado_por_nombre, comprobante_id, tramite_id, concepto, llave_idempotencia)
        VALUES (${e.bolsaId}, 'salida', 'comprobante', 300000, 700000, '2026-12', '2026-12-02', 'legado', ${k}, ${e.tramiteId}, 'impuesto',
          ${`salida:comprobante:${k}`})`;
      await sql`INSERT INTO flito_bolsas_unicas_movimientos (bolsa_id, tipo, origen, valor, saldo_resultante, periodo, fecha, organismo_codigo,
          registrado_por_nombre, comprobante_id, tramite_id, concepto, llave_idempotencia)
        VALUES (${e.transitoId}, 'salida', 'comprobante', 300000, 4700000, '2026-12', '2026-12-02', ${e.org}, 'legado', ${k}, ${e.tramiteId}, 'impuesto',
          ${`consumo:comprobante:${k}`})`;
      const r = await cobrarImpuesto(e, 300_000);
      expect(r!.omitidos).toEqual([]);
      expect(r!.alertas).toEqual([]);
      expect(await movimientos(e.bolsaId!)).toHaveLength(1);
      expect(await movimientos(e.transitoId!)).toHaveLength(1);
      // Y el universal tampoco cobra dos veces (p. ej. el re-descuento tras reversar una liquidación).
      await universal(k, e.tramiteId, 'impuesto', 300_000);
      expect(await movimientos(e.bolsaId!)).toHaveLength(1);
    });
  });

  // ─────────────────────────── Embudos reales ───────────────────────────

  describe('Embudos reales: el pago escrito por el módulo descuenta en la misma tx', () => {
    const extraccionImpuesto = (valor: number) => ({ valorTotal: { valor: String(valor), confianza: 0.99, confiable: true } });

    it('I1-I3 · `conciliar` (masiva, caja, por fase) deja el impuesto pagado Y descuenta; el universal (`bolsa = universal`) no', async () => {
      const e = await escenario({ impuesto: 'solicitado' });
      const sop = await soporte('recibo_impuesto', { impuestoId: e.impuestoId! });
      const cand = await recibos.candidatoPorImpuestoId(e.impuestoId!);
      await db.transaction((tx) => recibos.conciliar(tx, cand!, extraccionImpuesto(260_000) as never, sop, quien as never));
      expect((await sql`SELECT estado FROM flito_impuestos WHERE id = ${e.impuestoId}`)[0]!.estado).toBe('pagado');
      expect((await movimientos(e.bolsaId!))[0]).toMatchObject({ llave_idempotencia: `salida:impuesto:${e.tramiteId}` });
      expect(await saldo(e.bolsaId!)).toBe(740_000);

      const u = await escenario({ impuesto: 'solicitado' });
      const sopU = await soporte('recibo_impuesto', { impuestoId: u.impuestoId! });
      const candU = await recibos.candidatoPorImpuestoId(u.impuestoId!);
      await db.transaction((tx) => recibos.conciliar(tx, candU!, extraccionImpuesto(260_000) as never, sopU, quien as never, new Date(), 'universal'));
      expect(await movimientos(u.bolsaId!)).toHaveLength(0);
    });

    it('R2 · la carga por fase de la LIQUIDACIÓN (camino real hasta `marcarLiquidado`) NO descuenta: cero movimientos en compañía y tránsito', async () => {
      const e = await escenario({ impuesto: 'solicitado' });
      extraerReciboMock.mockResolvedValueOnce({ valorTotal: { valor: '250000', confianza: 0.99, confiable: true } });
      const archivo = { originalname: 'liquidacion.pdf', mimetype: 'application/pdf', buffer: Buffer.from(`%PDF-1.4 liquidación ${e.tramiteId}`), size: 60 };
      const r = await recibos.cargarReciboPorFase(e.impuestoId!, 'liquidacion' as never, archivo as never, quien as never);
      expect(r).toMatchObject({ resultado: 'liquidado', valorLiquidado: '250000' });
      const [fila] = await sql`SELECT estado, valor_liquidado, liquidado_en FROM flito_impuestos WHERE id = ${e.impuestoId}`;
      expect(fila).toMatchObject({ estado: 'solicitado' });
      expect(Number(fila!.valor_liquidado)).toBe(250_000);
      expect(fila!.liquidado_en).not.toBeNull();
      expect(await movimientos(e.bolsaId!)).toHaveLength(0);
      expect(await movimientos(e.transitoId!)).toHaveLength(0);
      expect(await saldo(e.bolsaId!)).toBe(1_000_000);
      expect(await saldo(e.transitoId!)).toBe(5_000_000);
    });

    it('S1/S2 · `marcarPagado` → `pagarEnTx` deja el SOAT pagado Y descuenta', async () => {
      const e = await escenario({ soat: 'solicitado' });
      await soporte('factura_soat', { soatId: e.soatId! });
      await soat.marcarPagado(e.soatId!, { valorTotal: { valor: '480000', confianza: 0.99, confiable: true } } as never, quien as never);
      expect((await sql`SELECT estado FROM flito_soat WHERE id = ${e.soatId}`)[0]!.estado).toBe('pagado');
      expect((await movimientos(e.bolsaId!))[0]).toMatchObject({ concepto: 'soat', tramite_id: e.tramiteId, llave_idempotencia: `salida:soat:${e.soatId}` });
      expect(await saldo(e.bolsaId!)).toBe(520_000);
    });

    it('D1/D2 · `registrarDesdeRevision` → `registrar` registra el derecho Y descuenta; el universal previo no se duplica', async () => {
      const e = await escenario();
      const sop = await soporte('recibo_derecho');
      await derechos.registrarDesdeRevision(e.tramiteId, { valorTotal: { valor: '95000', confianza: 0.99, confiable: true } } as never, sop, quien as never);
      expect((await movimientos(e.bolsaId!))[0]).toMatchObject({ concepto: 'derecho', llave_idempotencia: `salida:derecho:${e.tramiteId}` });
      expect(await saldo(e.bolsaId!)).toBe(905_000);

      const u = await escenario();
      const k = await comprobante(u.tramiteId, 'derecho', 95_000);
      await universal(k, u.tramiteId, 'derecho', 95_000);
      await derechos.registrarDesdeRevision(u.tramiteId, { valorTotal: { valor: '95000', confianza: 0.99, confiable: true } } as never, await soporte('recibo_derecho'), quien as never);
      expect(await movimientos(u.bolsaId!)).toHaveLength(1);
      expect(await movimientos(u.transitoId!)).toHaveLength(1);
    });

    it('I6/S3 · reversa manual HACIA pagado cobra (valor del registro)', async () => {
      const i = await escenario({ impuesto: 'solicitado', valorPagado: 210_000 });
      await db.transaction((tx) => imp.reversarEnTx(tx, { id: i.impuestoId!, estado: 'solicitado' }, 'pagado' as never, 'Pago confirmado a mano', quien as never));
      expect((await movimientos(i.bolsaId!))[0]).toMatchObject({ llave_idempotencia: `salida:impuesto:${i.tramiteId}` });
      const s = await escenario({ soat: 'solicitado', valorPagado: 470_000 });
      await db.transaction((tx) => soat.reversarEnTx(tx, { id: s.soatId!, estado: 'solicitado' }, 'pagado' as never, 'Pago confirmado a mano', quien));
      expect(await saldo(s.bolsaId!)).toBe(530_000);
    });
  });

  // ─────────────────────────── Parte B — reversión ───────────────────────────

  describe('B — reversa y reemplazo devuelven lo cobrado; periodo cerrado = PeriodoCerradoError sin escribir', () => {
    it('B1 · impuesto: reversa desde pagado en mes abierto → entrada enlazada, llave liberada, saldos restituidos', async () => {
      const e = await escenario({ impuesto: 'pagado', valorPagado: 250_000 });
      await cobrarImpuesto(e, 250_000);
      const [salida] = await movimientos(e.bolsaId!);
      await db.transaction((tx) => imp.reversarEnTx(tx, { id: e.impuestoId!, estado: 'pagado' }, 'pendiente' as never, 'Recibo de otro trámite', quien as never));
      const filas = await movimientos(e.bolsaId!);
      expect(filas).toHaveLength(2);
      expect(filas.find((f) => f.tipo === 'entrada')).toMatchObject({ revierte_movimiento_id: salida!.id, comprobante_id: null, llave_idempotencia: `contra:${salida!.id}` });
      expect(filas.find((f) => f.id === salida!.id)!.llave_idempotencia).toBe(`rev:${salida!.id}:salida:impuesto:${e.tramiteId}`);
      expect(await saldo(e.bolsaId!)).toBe(1_000_000);
      expect(await saldo(e.transitoId!)).toBe(5_000_000);
      // Pagar otra vez vuelve a cobrar (la llave quedó libre).
      await cobrarImpuesto(e, 250_000);
      expect(await saldo(e.bolsaId!)).toBe(750_000);
    });

    it('B2 · impuesto: reversa con el periodo del cobro CERRADO → PeriodoCerradoError, el impuesto sigue pagado y nada se escribe', async () => {
      const e = await escenario({ impuesto: 'pagado', valorPagado: 250_000 });
      await cobrarImpuesto(e, 250_000);
      vi.setSystemTime(ENE_5);
      await cerrar(e.bolsaId!, '2026-12');
      const intento = db.transaction((tx) => imp.reversarEnTx(tx, { id: e.impuestoId!, estado: 'pagado' }, 'pendiente' as never, 'Recibo de otro trámite', quien as never));
      await expect(intento).rejects.toMatchObject({ name: 'Error', bolsaId: e.bolsaId, periodo: '2026-12' });
      await expect(intento).rejects.toBeInstanceOf(p.PeriodoCerradoError);
      expect((await sql`SELECT estado FROM flito_impuestos WHERE id = ${e.impuestoId}`)[0]!.estado).toBe('pagado');
      expect(await movimientos(e.bolsaId!)).toHaveLength(1);
      expect(await movimientos(e.transitoId!)).toHaveLength(1);
    });

    it('B3 · SOAT: reversa desde pagado revierte compañía y tránsito; con periodo cerrado en tránsito → error y nada escrito', async () => {
      const e = await escenario({ soat: 'pagado', valorPagado: 480_000 });
      await cobrarSoat(e, 480_000);
      await db.transaction((tx) => soat.reversarEnTx(tx, { id: e.soatId!, estado: 'pagado' }, 'pendiente' as never, 'Factura equivocada', quien));
      expect(await saldo(e.bolsaId!)).toBe(1_000_000);
      expect(await saldo(e.transitoId!)).toBe(5_000_000);

      const c = await escenario({ soat: 'pagado', valorPagado: 480_000 });
      await cobrarSoat(c, 480_000);
      vi.setSystemTime(ENE_5);
      await cerrar(c.transitoId!, '2026-12');
      await expect(db.transaction((tx) => soat.reversarEnTx(tx, { id: c.soatId!, estado: 'pagado' }, 'pendiente' as never, 'Factura equivocada', quien)))
        .rejects.toBeInstanceOf(p.PeriodoCerradoError);
      expect((await sql`SELECT estado FROM flito_soat WHERE id = ${c.soatId}`)[0]!.estado).toBe('pagado');
      expect(await saldo(c.bolsaId!)).toBe(520_000);
    });

    it('B4 · reversa también devuelve el cobro del UNIVERSAL del mismo ítem (cualquier vía); desaplicar después ya no ve nada vivo', async () => {
      const e = await escenario({ impuesto: 'pagado', valorPagado: 300_000 });
      const k = await comprobante(e.tramiteId, 'impuesto', 300_000);
      await universal(k, e.tramiteId, 'impuesto', 300_000);
      await db.transaction((tx) => imp.reversarEnTx(tx, { id: e.impuestoId!, estado: 'pagado' }, 'pendiente' as never, 'Reversa manual', quien as never));
      expect(await saldo(e.bolsaId!)).toBe(1_000_000);
      const segunda = await db.transaction((tx) => d.revertirDescuentoComprobante(tx, k, ctx, { motivo: 'desaplicar' }));
      expect(segunda).toHaveLength(0);
    });

    it('B5 · reemplazo del comprobante de pago: devuelve y vuelve a cobrar (neto cero); periodo cerrado → error, nada escrito', async () => {
      const e = await escenario({ impuesto: 'pagado', valorPagado: 250_000 });
      await cobrarImpuesto(e, 250_000);
      await db.transaction((tx) => p.recobrarAlReemplazarImpuesto(tx, e.impuestoId!, quien));
      const filas = await movimientos(e.bolsaId!);
      expect(filas.map((f) => f.tipo).sort()).toEqual(['entrada', 'salida', 'salida']); // misma tx: mismo created_at
      expect(await saldo(e.bolsaId!)).toBe(750_000);
      expect(filas.filter((f) => String(f.llave_idempotencia).startsWith('salida:'))).toHaveLength(1);

      const c = await escenario({ impuesto: 'pagado', valorPagado: 250_000 });
      await cobrarImpuesto(c, 250_000);
      vi.setSystemTime(ENE_5);
      await cerrar(c.bolsaId!, '2026-12');
      await expect(db.transaction((tx) => p.recobrarAlReemplazarImpuesto(tx, c.impuestoId!, quien))).rejects.toBeInstanceOf(p.PeriodoCerradoError);
      expect(await movimientos(c.bolsaId!)).toHaveLength(1);
    });

    it('B6 · reemplazo sin cobro previo (p. ej. antes del corte) → no cobra nada nuevo', async () => {
      const e = await escenario({ impuesto: 'pagado', valorPagado: 250_000 });
      await db.transaction((tx) => p.recobrarAlReemplazarImpuesto(tx, e.impuestoId!, quien));
      expect(await movimientos(e.bolsaId!)).toHaveLength(0);
    });

    it('B7 · el 409 de las rutas lleva el mismo cuerpo que el universal: codigo periodo_cerrado + bolsaId, bolsaNombre, periodo', () => {
      const e = new p.PeriodoCerradoError('b1', '2026-12', 'Cliente X');
      expect(p.cuerpoPeriodoCerrado(e)).toEqual({ error: e.message, codigo: 'periodo_cerrado', bolsaId: 'b1', bolsaNombre: 'Cliente X', periodo: '2026-12' });
    });
  });
});
