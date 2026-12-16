// Bug #15068 — núcleo de `reclasificar` contra PostgreSQL real (los tests con mocks no prueban la tx ni el descuento).
// Un comprobante aplicado como `logistica` (el CHECK no admite «otro») en un trámite cuyo organismo tiene bolsa de tránsito (concepto `derecho`):
// reclasificar a `derecho` crea el movimiento de bolsa; repetir → «Ya tiene ese concepto»; un fallo no tumba al resto.
//
// Contra PostgreSQL real: se activa con `TEST_DATABASE_URL`; sin ella se SALTA. Todo se borra en `afterAll`.

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

const URL = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const NADA = '00000000-0000-0000-0000-000000000000';

describe.skipIf(!URL)('Bug #15068 — reclasificar comprobantes aplicados (PostgreSQL real)', () => {
  let sql: import('postgres').Sql;
  let corte: import('../helpers/corte-bolsas.js').CorteDePrueba;
  let rec: typeof import('../../src/modules/flito-comprobantes/flito-comprobantes.reclasificar.js');
  let USER: number;
  let ctx: { userId: number; username: string; role: string };
  let n = 0;
  let libres: string[] = [];
  const creados = { clients: [] as number[], vehicles: [] as number[], tramites: [] as string[], soportes: [] as string[], transito: [] as string[], comprobantes: [] as string[] };

  beforeAll(async () => {
    const { default: postgres } = await import('postgres');
    sql = postgres(URL!, { max: 2 });
    corte = (await import('../helpers/corte-bolsas.js')).corteDePrueba(sql);
    rec = await import('../../src/modules/flito-comprobantes/flito-comprobantes.reclasificar.js');
    const [u] = await sql`SELECT id FROM users ORDER BY id LIMIT 1`;
    USER = u!.id as number;
    ctx = { userId: USER, username: 'bug15068@flit.io', role: 'admin' };
    libres = (await sql`SELECT codigo FROM organismos_transito_config o
      WHERE NOT EXISTS (SELECT 1 FROM flito_bolsas_unicas_cobertura c WHERE c.organismo_codigo = o.codigo)
      ORDER BY codigo DESC LIMIT 20`).map((f) => f.codigo as string);
    await corte.fijar('2020-01-01');
  });

  afterAll(async () => {
    if (!sql) return;
    await corte.restaurar();
    const ids = creados.clients.length ? creados.clients : [-1];
    const tb = creados.transito.length ? creados.transito : [NADA];
    const tr = creados.tramites.length ? creados.tramites : [NADA];
    const bolsas = sql`SELECT id FROM flito_bolsas_unicas WHERE (alcance = 'compania' AND compania_id IN ${sql(ids)}) OR id IN ${sql(tb)}`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE revierte_movimiento_id IS NOT NULL AND bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_conceptos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_cobertura WHERE bolsa_id IN ${sql(tb)}`;
    await sql`DELETE FROM flito_bolsas_unicas WHERE (alcance = 'compania' AND compania_id IN ${sql(ids)}) OR id IN ${sql(tb)}`;
    await sql`DELETE FROM flito_derechos WHERE tramite_id IN ${sql(tr)}`.catch(() => undefined);
    await sql`DELETE FROM flito_comprobantes WHERE tramite_id IN ${sql(tr)} OR id IN ${sql(creados.comprobantes.length ? creados.comprobantes : [NADA])}`;
    await sql`DELETE FROM flito_soportes WHERE id IN ${sql(creados.soportes.length ? creados.soportes : [NADA])}`;
    await sql`DELETE FROM flito_tramites WHERE id IN ${sql(tr)}`;
    if (creados.vehicles.length) await sql`DELETE FROM vehicles WHERE id IN ${sql(creados.vehicles)}`;
    await sql`DELETE FROM clients WHERE id IN ${sql(ids)}`;
    await sql.end();
  });

  async function escenario(): Promise<{ org: string; bolsa: string; tramite: string; comp: string }> {
    n += 1;
    const org = libres.shift();
    if (!org) throw new Error('Sin secretarías libres');
    const sello = `${Math.floor(Math.random() * 1e9)}${n}`;
    const [c] = await sql`INSERT INTO clients (name, document, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
      VALUES (${`R15068 ${sello}`}, ${`8${sello}`.slice(0, 20)}, false, false, false) RETURNING id`;
    creados.clients.push(c!.id as number);
    const [b] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, saldo, activa) VALUES ('transito', ${`Tránsito R15068 ${n}`}, '5000000', true) RETURNING id`;
    creados.transito.push(b!.id as string);
    await sql`INSERT INTO flito_bolsas_unicas_cobertura (bolsa_id, organismo_codigo, concepto, activa) VALUES (${b!.id}, ${org}, 'derecho', true)`;
    const placa = `R${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`.slice(0, 6);
    const [v] = await sql`INSERT INTO vehicles (plate) VALUES (${placa}) RETURNING id`;
    creados.vehicles.push(v!.id as number);
    const [t] = await sql`INSERT INTO flito_tramites (id_flit, vehiculo_id, sincronizado_en, compania_id, organismo_codigo, flit_estado)
      VALUES (${`R15068-${Math.floor(Math.random() * 1e9)}${n}`}, ${v!.id}, now(), ${c!.id}, ${org}, 'aprobado') RETURNING id`;
    creados.tramites.push(t!.id as string);
    const [s] = await sql`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre)
      VALUES ('comprobante_pago', 'pago.pdf', 'application/pdf', ${`r15068/${n}.pdf`}, ${`r15068${Math.random()}${n}`.slice(0, 64)}, 10, 'test') RETURNING id`;
    creados.soportes.push(s!.id as string);
    const [k] = await sql`INSERT INTO flito_comprobantes (lote_id, soporte_id, extraccion, subido_por_id, subido_por_nombre,
        estado, tramite_id, concepto, es_pago, valor, soporte_aplicado_id, aplicado_en, aplicado_por_id, aplicado_motivo)
      VALUES (gen_random_uuid(), ${s!.id}, ${sql.json({ valorTotal: { valor: '80000', confianza: 0.99 } })}, ${USER}, 'test', 'aplicado', ${t!.id}, 'logistica', true,
        '80000', ${s!.id}, now(), ${USER}, 'prueba') RETURNING id`;
    creados.comprobantes.push(k!.id as string);
    return { org, bolsa: b!.id as string, tramite: t!.id as string, comp: k!.id as string };
  }

  const salidas = (bolsaId: string) => sql`SELECT * FROM flito_bolsas_unicas_movimientos WHERE bolsa_id = ${bolsaId} AND tipo = 'salida'`;

  it('logistica → derecho: reclasifica, descuenta de la bolsa de tránsito; repetir dice «Ya tiene ese concepto» y no duplica', async () => {
    const e = await escenario();
    expect(await salidas(e.bolsa)).toHaveLength(0);

    const prev = await rec.previewReclasificar([e.comp], 'derecho' as never, ctx);
    expect(prev.filas[0], JSON.stringify(prev.filas[0])).toMatchObject({ resultado: 'reclasificable' });
    expect(prev.resumen.valorADescontar).toBe(80000);
    expect(await salidas(e.bolsa)).toHaveLength(0); // la vista previa NO escribe
    const [antes] = await sql`SELECT concepto FROM flito_comprobantes WHERE id = ${e.comp}`;
    expect(antes!.concepto).toBe('logistica');

    const r1 = await rec.reclasificar([e.comp], 'derecho' as never, ctx);
    expect(r1.filas[0]).toMatchObject({ resultado: 'reclasificado', conceptoAnterior: 'logistica' });
    const [c1] = await sql`SELECT concepto, estado FROM flito_comprobantes WHERE id = ${e.comp}`;
    expect(c1).toMatchObject({ concepto: 'derecho', estado: 'aplicado' });
    const m = await salidas(e.bolsa);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ comprobante_id: e.comp, organismo_codigo: e.org });
    expect(Number(m[0]!.valor)).toBe(80000);

    const r2 = await rec.reclasificar([e.comp], 'derecho' as never, ctx);
    expect(r2.filas[0]).toMatchObject({ resultado: 'omitido', motivo: 'Ya tiene ese concepto.' });
    expect(await salidas(e.bolsa)).toHaveLength(1);
  });

  it('un fallo/omisión por fila no tumba al resto: inexistente y documentación (no pago) quedan aparte, el bueno se reclasifica', async () => {
    const e = await escenario();
    const pendiente = await escenario();
    await sql`UPDATE flito_comprobantes SET es_pago = false WHERE id = ${pendiente.comp}`; // documentación: no descuenta de ninguna bolsa
    const r = await rec.reclasificar([NADA, pendiente.comp, e.comp], 'derecho' as never, ctx);
    expect(r.resumen).toMatchObject({ solicitados: 3, reclasificados: 1, omitidos: 2, fallidos: 0 });
    expect(r.filas.find((f) => f.id === NADA)).toMatchObject({ resultado: 'omitido' });
    expect(r.filas.find((f) => f.id === pendiente.comp)!.motivo).toMatch(/Solo se reclasifican pagos/);
    expect(r.filas.find((f) => f.id === e.comp)).toMatchObject({ resultado: 'reclasificado' });
    expect(await salidas(pendiente.bolsa)).toHaveLength(0);
    expect(await salidas(e.bolsa)).toHaveLength(1);
  });

  it('mes anterior: no se reclasifica ni se escribe nada (tope de mes calendario)', async () => {
    const e = await escenario();
    await sql`UPDATE flito_comprobantes SET aplicado_en = date_trunc('month', now() AT TIME ZONE 'America/Bogota') - interval '3 days' WHERE id = ${e.comp}`;
    const r = await rec.reclasificar([e.comp], 'derecho' as never, ctx);
    expect(r.filas[0]).toMatchObject({ resultado: 'omitido', motivo: 'Periodo anterior: no se reclasifica.' });
    const [c] = await sql`SELECT concepto FROM flito_comprobantes WHERE id = ${e.comp}`;
    expect(c!.concepto).toBe('logistica');
    expect(await salidas(e.bolsa)).toHaveLength(0);
  });

  it('valor tipeado a mano (extracción vacía, valor=80000): reclasifica y crea el movimiento por 80000', async () => {
    const e = await escenario();
    await sql`UPDATE flito_comprobantes SET extraccion = '{}'::jsonb WHERE id = ${e.comp}`;
    const r = await rec.reclasificar([e.comp], 'derecho' as never, ctx);
    expect(r.filas[0], JSON.stringify(r.filas[0])).toMatchObject({ resultado: 'reclasificado', conceptoAnterior: 'logistica' });
    const m = await salidas(e.bolsa);
    expect(m).toHaveLength(1);
    expect(Number(m[0]!.valor)).toBe(80000);
    const [c] = await sql`SELECT concepto, estado, valor FROM flito_comprobantes WHERE id = ${e.comp}`;
    expect(c).toMatchObject({ concepto: 'derecho', estado: 'aplicado' });
    expect(Number(c!.valor)).toBe(80000);
  });

  // «Sin valor en columna ni extracción» no es alcanzable aquí: `flito_comprobantes_valor_pago_chk` impide un aplicado-pago con valor NULL (cubierto con mocks).
});
