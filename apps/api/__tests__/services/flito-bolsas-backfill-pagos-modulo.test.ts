// Bug #14815 (Parte C) — backfill de los pagos cargados por los módulos dueños que no descontaron la bolsa
// (`src/scripts/flito-bolsas-backfill-pagos-modulo.ts`): simulación por defecto, `--apply` escribe, fecha = día
// REAL del pago (decisión humana), periodo cerrado corrido por `periodoImputable`, idempotente y reanudable.
//
// Se activa con `TEST_DATABASE_URL`; sin ella se SALTA. Cada caso acota el recorrido a SUS ítems (`registroIds`):
// la BD de pruebas suele ser la demo local y tiene datos propios.

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';

const URL = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const CORTE = '2026-12-01';
/** Pagado el 02-dic-2026 10:00 COT. */
const DIC_2 = new Date('2026-12-02T15:00:00Z');
const DIC_3 = new Date('2026-12-03T15:00:00Z');
const ENE_5 = new Date('2027-01-05T15:00:00Z');
const NADA = '00000000-0000-0000-0000-000000000000';

describe.skipIf(!URL)('Bug #14815 — backfill de pagos por módulo (PostgreSQL real)', () => {
  let sql: import('postgres').Sql;
  let corte: import('../helpers/corte-bolsas.js').CorteDePrueba;
  let b: typeof import('../../src/scripts/flito-bolsas-backfill-pagos-modulo.js');
  let USER: number;
  let n = 0;
  let libres: string[] = [];
  const creados = { clients: [] as number[], vehicles: [] as number[], tramites: [] as string[], soats: [] as string[], transito: [] as string[] };

  beforeAll(async () => {
    const { default: postgres } = await import('postgres');
    sql = postgres(URL!, { max: 2 });
    corte = (await import('../helpers/corte-bolsas.js')).corteDePrueba(sql);
    b = await import('../../src/scripts/flito-bolsas-backfill-pagos-modulo.js');
    const [u] = await sql`SELECT id FROM users ORDER BY id LIMIT 1`;
    USER = u!.id as number;
    libres = (await sql`SELECT codigo FROM organismos_transito_config o
      WHERE NOT EXISTS (SELECT 1 FROM flito_bolsas_unicas_cobertura c WHERE c.organismo_codigo = o.codigo)
      ORDER BY codigo DESC LIMIT 20 OFFSET 20`).map((f) => f.codigo as string);
  });

  afterAll(async () => {
    if (!sql) return;
    await corte.restaurar();
    const ids = creados.clients.length ? creados.clients : [-1];
    const tb = creados.transito.length ? creados.transito : [NADA];
    const bolsas = sql`SELECT id FROM flito_bolsas_unicas WHERE (alcance = 'compania' AND compania_id IN ${sql(ids)}) OR id IN ${sql(tb)}`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_cierres WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_conceptos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_cobertura WHERE bolsa_id IN ${sql(tb)}`;
    await sql`DELETE FROM flito_bolsas_unicas WHERE (alcance = 'compania' AND compania_id IN ${sql(ids)}) OR id IN ${sql(tb)}`;
    const tr = creados.tramites.length ? creados.tramites : [NADA];
    await sql`DELETE FROM flito_comprobantes WHERE tramite_id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_derechos_tramite WHERE tramite_id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_impuestos WHERE tramite_id IN ${sql(tr)}`;
    await sql`UPDATE flito_tramites SET soat_id = NULL WHERE id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_tramites WHERE id IN ${sql(tr)}`;
    if (creados.soats.length) await sql`DELETE FROM flito_soat WHERE id IN ${sql(creados.soats)}`;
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

  interface Escenario { bolsaId: string; transitoId: string; tramiteId: string; org: string; companiaId: number; vehiculoId: number }

  async function escenario(): Promise<Escenario> {
    n += 1;
    const sello = `${Math.floor(Math.random() * 1e8)}${n}`;
    const [c] = await sql`INSERT INTO clients (name, document, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
      VALUES (${`BUG14815B ${sello}`}, ${`5${sello}`.slice(0, 20)}, false, false, false) RETURNING id`;
    const companiaId = c!.id as number;
    creados.clients.push(companiaId);
    const [bo] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, compania_id, saldo, activa) VALUES ('compania', 'Bolsa principal', ${companiaId}, '1000000', true) RETURNING id`;
    const bolsaId = bo!.id as string;
    for (const concepto of ['soat', 'impuesto', 'derecho']) await sql`INSERT INTO flito_bolsas_unicas_conceptos (bolsa_id, concepto, compania_id, activa) SELECT id, ${concepto}, compania_id, activa FROM flito_bolsas_unicas WHERE id = ${bolsaId}`;
    const org = libres.shift()!;
    const [t] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, saldo, activa) VALUES ('transito', ${`Tránsito BUG14815B ${sello}`}, '5000000', true) RETURNING id`;
    const transitoId = t!.id as string;
    creados.transito.push(transitoId);
    for (const concepto of ['soat', 'impuesto', 'derecho']) {
      await sql`INSERT INTO flito_bolsas_unicas_cobertura (bolsa_id, organismo_codigo, concepto, activa) VALUES (${transitoId}, ${org}, ${concepto}, true)`;
    }
    const [v] = await sql`INSERT INTO vehicles DEFAULT VALUES RETURNING id`;
    const vehiculoId = v!.id as number;
    creados.vehicles.push(vehiculoId);
    const [tr] = await sql`INSERT INTO flito_tramites (id_flit, vehiculo_id, sincronizado_en, compania_id, organismo_codigo)
      VALUES (${`BUG14815B-${sello}`}, ${vehiculoId}, now(), ${companiaId}, ${org}) RETURNING id`;
    creados.tramites.push(tr!.id as string);
    return { bolsaId, transitoId, tramiteId: tr!.id as string, org, companiaId, vehiculoId };
  }

  async function impuestoPagado(e: Escenario, pagadoEn: Date, valor = 250_000): Promise<string> {
    const [i] = await sql`INSERT INTO flito_impuestos (tramite_id, organismo_codigo, compania_id, modalidad_aplicada, estado, valor_pagado, pagado_en)
      VALUES (${e.tramiteId}, ${e.org}, ${e.companiaId}, 'requiere_gestion', 'pagado', ${String(valor)}, ${pagadoEn}) RETURNING id`;
    return i!.id as string;
  }

  const movimientos = (bolsaId: string) => sql`SELECT *, fecha::text AS fecha FROM flito_bolsas_unicas_movimientos WHERE bolsa_id = ${bolsaId} ORDER BY id`;
  const correr = (apply: boolean, registroIds: string[]) => b.ejecutarBackfillPagosModulo({ apply, usuarioId: USER, registroIds });

  it('RN-B1 · sin corte registrado → SinCorteError antes de leer nada', async () => {
    await corte.quitar();
    await expect(correr(false, [NADA])).rejects.toBeInstanceOf(b.SinCorteError);
  });

  it('RN-B5 · simulación: reporta lo que descontaría (compañía y tránsito) y no escribe nada', async () => {
    const e = await escenario();
    const id = await impuestoPagado(e, DIC_2);
    const r = await correr(false, [id]);
    expect(r.apply).toBe(false);
    expect(r.items).toBe(1);
    expect(r.lineas.map((l) => [l.alcance, l.resultado])).toEqual([['compania', 'descontado'], ['transito', 'descontado']]);
    expect(await movimientos(e.bolsaId)).toHaveLength(0);
    expect(await movimientos(e.transitoId)).toHaveLength(0);
    // RN-B6: el texto lleva ids, concepto, valor y motivo; nunca el nombre del cliente.
    expect(b.formatearReportePagos(r).join('\n')).not.toContain('BUG14815B');
  });

  it('RN-B4 · --apply fecha el movimiento el DÍA DEL PAGO; re-ejecutar no duplica (ya no es candidato)', async () => {
    const e = await escenario();
    const id = await impuestoPagado(e, DIC_2);
    const r = await correr(true, [id]);
    expect(r.lineas.filter((l) => l.resultado === 'descontado')).toHaveLength(2);
    const [m] = await movimientos(e.bolsaId);
    expect(m).toMatchObject({ fecha: '2026-12-02', periodo: '2026-12', llave_idempotencia: `salida:impuesto:${e.tramiteId}`,
      observacion: b.NOTA_BACKFILL_PAGOS, comprobante_id: null, registrado_por_id: USER });
    const r2 = await correr(true, [id]);
    expect(r2.items).toBe(0);
    expect(await movimientos(e.bolsaId)).toHaveLength(1);
    expect(await movimientos(e.transitoId)).toHaveLength(1);
  });

  it('RN-B4 · pagado en un mes ya CERRADO → fecha real del pago, periodo corrido al primero abierto', async () => {
    const e = await escenario();
    const id = await impuestoPagado(e, DIC_2);
    vi.setSystemTime(ENE_5);
    await sql`INSERT INTO flito_bolsas_unicas_cierres (bolsa_id, periodo, saldo_inicial, total_entradas, total_salidas, saldo_final, movimientos, cerrado_por_nombre)
      VALUES (${e.bolsaId}, '2026-12', 0, 0, 0, 0, 0, 'bug14815')`;
    await correr(true, [id]);
    expect((await movimientos(e.bolsaId))[0]).toMatchObject({ fecha: '2026-12-02', periodo: '2027-01' });
    expect((await movimientos(e.transitoId))[0]).toMatchObject({ fecha: '2026-12-02', periodo: '2026-12' });
  });

  it('RN-B2 · candidatos: SOAT pagado y derecho registrado desde el corte entran; lo anterior al corte y lo ya cobrado por el universal, no', async () => {
    const e = await escenario();
    const [s] = await sql`INSERT INTO flito_soat (vin, vehiculo_id, compania_id, origen, organismo_codigo, estado, valor_pagado, pagado_en)
      VALUES (${`K${Date.now()}`.slice(0, 17)}, ${e.vehiculoId}, ${e.companiaId}, 'tramite', ${e.org}, 'pagado', '480000', ${DIC_2}) RETURNING id`;
    creados.soats.push(s!.id as string);
    const [dr] = await sql`INSERT INTO flito_derechos_tramite (tramite_id, organismo_codigo, compania_id, valor, origen, created_at)
      VALUES (${e.tramiteId}, ${e.org}, ${e.companiaId}, '90000', 'manual', ${DIC_2}) RETURNING id`;
    // Anterior al corte: no es candidato.
    const viejo = await escenario();
    const idViejo = await impuestoPagado(viejo, new Date('2026-11-30T15:00:00Z'));
    // Ya cobrado (salida viva del trámite × concepto, con la llave previa del universal): no es candidato.
    const cobrado = await escenario();
    const idCobrado = await impuestoPagado(cobrado, DIC_2);
    await sql`INSERT INTO flito_bolsas_unicas_movimientos (bolsa_id, tipo, origen, valor, saldo_resultante, periodo, fecha,
        registrado_por_nombre, tramite_id, concepto, llave_idempotencia)
      VALUES (${cobrado.bolsaId}, 'salida', 'comprobante', 250000, 750000, '2026-12', '2026-12-02', 'legado', ${cobrado.tramiteId}, 'impuesto',
        ${`salida:comprobante:${cobrado.tramiteId}`})`;

    const r = await correr(true, [s!.id as string, dr!.id as string, idViejo, idCobrado]);
    expect(r.items).toBe(2);
    const compania = await movimientos(e.bolsaId);
    expect(compania.map((m) => m.llave_idempotencia).sort()).toEqual([`salida:derecho:${e.tramiteId}`, `salida:soat:${s!.id}`].sort());
    expect(compania.every((m) => m.fecha === '2026-12-02')).toBe(true);
    expect(await movimientos(viejo.bolsaId)).toHaveLength(0);
    expect(await movimientos(cobrado.bolsaId)).toHaveLength(1);
  });
});
