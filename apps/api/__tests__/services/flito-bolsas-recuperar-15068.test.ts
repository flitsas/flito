// Bug #15068 — (1) un organismo AUTOGESTIONADO (sin fila de flit_impuestos) igual descuenta de tránsito y de
// compañía, con la secretaría del trámite en AMBOS movimientos («Sin organismo» en el consumo); (2) «Recuperar
// movimientos»: vista previa y aplicación idempotentes, acotadas al mes en curso y al lado de la bolsa pedida;
// (3) los listados de movimientos traen placa, comprobante y soportes.
// Residual: (4) apply de impuesto sin fila (alta en dueño) → pagado + movimientos; (5) recuperar incluye todos
// los conceptos de la cobertura (no solo derecho); (6) sin fila sigue sin solicitud (FLITO no gestiona).
//
// Contra PostgreSQL real: se activa con `TEST_DATABASE_URL`; sin ella se SALTA. Todo se borra en `afterAll`.

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

const URL = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const NADA = '00000000-0000-0000-0000-000000000000';

describe.skipIf(!URL)('Bug #15068 — organismo autogestionado y recuperar movimientos (PostgreSQL real)', () => {
  let sql: import('postgres').Sql;
  let db: typeof import('../../src/db/client.js').db;
  let corte: import('../helpers/corte-bolsas.js').CorteDePrueba;
  let d: typeof import('../../src/modules/flito-bolsas/flito-bolsas.descuento.js');
  let rec: typeof import('../../src/modules/flito-bolsas/flito-bolsas.recuperar-movimientos.js');
  let transito: typeof import('../../src/modules/flito-bolsas/flito-bolsas-transito.service.js');
  let duenos: typeof import('../../src/modules/flito-comprobantes/flito-comprobantes.duenos.js');
  let modalidadVigente: typeof import('../../src/modules/flito-parametrizacion/flito-parametrizacion.service.js').modalidadVigente;
  let USER: number;
  let ctx: { userId: number; nombre: string };
  let n = 0;
  let libres: string[] = [];
  const creados = { clients: [] as number[], vehicles: [] as number[], tramites: [] as string[], soportes: [] as string[], transito: [] as string[] };

  beforeAll(async () => {
    const { default: postgres } = await import('postgres');
    sql = postgres(URL!, { max: 2 });
    ({ db } = await import('../../src/db/client.js'));
    corte = (await import('../helpers/corte-bolsas.js')).corteDePrueba(sql);
    d = await import('../../src/modules/flito-bolsas/flito-bolsas.descuento.js');
    rec = await import('../../src/modules/flito-bolsas/flito-bolsas.recuperar-movimientos.js');
    transito = await import('../../src/modules/flito-bolsas/flito-bolsas-transito.service.js');
    duenos = await import('../../src/modules/flito-comprobantes/flito-comprobantes.duenos.js');
    ({ modalidadVigente } = await import('../../src/modules/flito-parametrizacion/flito-parametrizacion.service.js'));
    const [u] = await sql`SELECT id FROM users ORDER BY id LIMIT 1`;
    USER = u!.id as number;
    ctx = { userId: USER, nombre: 'bug15068@flit.io' };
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
    const bolsas = sql`SELECT id FROM flito_bolsas_unicas WHERE (alcance = 'compania' AND compania_id IN ${sql(ids)}) OR id IN ${sql(tb)}`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE revierte_movimiento_id IS NOT NULL AND bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_conceptos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_cobertura WHERE bolsa_id IN ${sql(tb)}`;
    await sql`DELETE FROM flito_bolsas_unicas WHERE (alcance = 'compania' AND compania_id IN ${sql(ids)}) OR id IN ${sql(tb)}`;
    const tr = creados.tramites.length ? creados.tramites : [NADA];
    await sql`DELETE FROM flito_comprobantes WHERE tramite_id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_impuesto_envios_flit2 WHERE impuesto_id IN (SELECT id FROM flito_impuestos WHERE tramite_id IN ${sql(tr)})`;
    await sql`DELETE FROM flito_estado_historial WHERE registro_id::text IN (SELECT id::text FROM flito_impuestos WHERE tramite_id IN ${sql(tr)})`;
    await sql`UPDATE flito_soportes SET impuesto_id = NULL WHERE impuesto_id IN (SELECT id FROM flito_impuestos WHERE tramite_id IN ${sql(tr)})`;
    await sql`DELETE FROM flito_impuestos WHERE tramite_id IN ${sql(tr)}`;
    await sql`DELETE FROM flito_soportes WHERE id IN ${sql(creados.soportes.length ? creados.soportes : [NADA])}`;
    await sql`DELETE FROM flito_tramites WHERE id IN ${sql(tr)}`;
    if (creados.vehicles.length) await sql`DELETE FROM vehicles WHERE id IN ${sql(creados.vehicles)}`;
    await sql`DELETE FROM clients WHERE id IN ${sql(ids)}`;
    await sql.end();
  });

  const secretaria = (): string => { const s = libres.shift(); if (!s) throw new Error('Sin secretarías libres'); return s; };

  async function compania(conBolsa = true): Promise<{ companiaId: number; bolsaId: string | null }> {
    n += 1;
    const sello = `${Math.floor(Math.random() * 1e9)}${n}`;
    const [c] = await sql`INSERT INTO clients (name, document, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
      VALUES (${`B15068 ${sello}`}, ${`7${sello}`.slice(0, 20)}, false, false, false) RETURNING id`;
    const companiaId = c!.id as number;
    creados.clients.push(companiaId);
    if (!conBolsa) return { companiaId, bolsaId: null };
    const [b] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, compania_id, saldo, activa)
      VALUES ('compania', 'Bolsa B15068', ${companiaId}, '1000000', true) RETURNING id`;
    await sql`INSERT INTO flito_bolsas_unicas_conceptos (bolsa_id, concepto, compania_id, activa)
      SELECT id, 'impuesto', compania_id, activa FROM flito_bolsas_unicas WHERE id = ${b!.id}`;
    return { companiaId, bolsaId: b!.id as string };
  }

  async function bolsaTransito(organismo: string): Promise<string> {
    n += 1;
    const [b] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, saldo, activa) VALUES ('transito', ${`Tránsito B15068 ${n}`}, '5000000', true) RETURNING id`;
    const id = b!.id as string;
    creados.transito.push(id);
    await sql`INSERT INTO flito_bolsas_unicas_cobertura (bolsa_id, organismo_codigo, concepto, activa) VALUES (${id}, ${organismo}, 'impuesto', true)`;
    return id;
  }

  /** Trámite con la secretaría en el trámite y SIN fila de flit_impuestos: lo que queda en un organismo autogestionado. */
  async function tramite(companiaId: number, organismo: string, placa: string): Promise<string> {
    n += 1;
    const [v] = await sql`INSERT INTO vehicles (plate) VALUES (${placa}) RETURNING id`;
    creados.vehicles.push(v!.id as number);
    const [t] = await sql`INSERT INTO flito_tramites (id_flit, vehiculo_id, sincronizado_en, compania_id, organismo_codigo)
      VALUES (${`B15068-${Math.floor(Math.random() * 1e9)}${n}`}, ${v!.id}, now(), ${companiaId}, ${organismo}) RETURNING id`;
    creados.tramites.push(t!.id as string);
    return t!.id as string;
  }

  async function comprobante(
    tramiteId: string, valor: number, hace = '0 days', concepto: 'impuesto' | 'derecho' | 'soat' = 'impuesto',
  ): Promise<string> {
    n += 1;
    const [s] = await sql`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre)
      VALUES ('comprobante_pago', 'pago.pdf', 'application/pdf', ${`b15068/${n}.pdf`}, ${`h15068${Math.random()}${n}`.slice(0, 64)}, 10, 'test') RETURNING id`;
    creados.soportes.push(s!.id as string);
    const [c] = await sql`INSERT INTO flito_comprobantes (lote_id, soporte_id, extraccion, subido_por_id, subido_por_nombre,
        estado, tramite_id, concepto, es_pago, valor, soporte_aplicado_id, aplicado_en, aplicado_por_id, aplicado_motivo)
      VALUES (gen_random_uuid(), ${s!.id}, '{}'::jsonb, ${USER}, 'test', 'aplicado', ${tramiteId}, ${concepto}, true,
        ${String(valor)}, ${s!.id}, now() - ${hace}::interval, ${USER}, 'prueba') RETURNING id`;
    return c!.id as string;
  }

  async function soporteSueltos(): Promise<string> {
    n += 1;
    const [s] = await sql`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre)
      VALUES ('recibo_impuesto', 'imp.pdf', 'application/pdf', ${`b15068/alta/${n}.pdf`}, ${`hAlta${Math.random()}${n}`.slice(0, 64)}, 10, 'test') RETURNING id`;
    creados.soportes.push(s!.id as string);
    return s!.id as string;
  }

  const movs = (bolsaId: string) => sql`SELECT * FROM flito_bolsas_unicas_movimientos WHERE bolsa_id = ${bolsaId} AND tipo = 'salida'`;
  const guarda = (id: string, alcance: 'compania' | 'transito', companiaId: number | null) => ({ id, alcance, companiaId, activa: true }) as never;

  it('B · organismo autogestionado (sin fila de impuesto): el pago descuenta de tránsito y de compañía, ambos con la secretaría', async () => {
    const org = secretaria();
    const c = await compania();
    const bt = await bolsaTransito(org);
    const t = await tramite(c.companiaId, org, 'AUT001');
    const k = await comprobante(t, 120_000);
    const r = await db.transaction((tx) => d.descontarComprobante(tx, {
      comprobanteId: k, tramiteId: t, concepto: 'impuesto' as never, esPago: true, valor: '120000', aplicadoEn: new Date(),
    }, ctx));
    expect(r!.omitidos.filter((o) => o.motivo === 'sin_organismo')).toEqual([]);
    const mt = await movs(bt);
    const mc = await movs(c.bolsaId!);
    expect(mt).toHaveLength(1);
    expect(mc).toHaveLength(1);
    expect(mt[0]).toMatchObject({ organismo_codigo: org, comprobante_id: k });
    expect(mc[0]).toMatchObject({ organismo_codigo: org, comprobante_id: k }); // antes quedaba NULL → «Sin organismo»
  });

  it('C · recuperar (tránsito): preview y aplicar solo el mes en curso, idempotente, y no toca la bolsa de compañía', async () => {
    const org = secretaria();
    const c = await compania();
    const t1 = await tramite(c.companiaId, org, 'REC001');
    const t2 = await tramite(c.companiaId, org, 'REC002');
    const k1 = await comprobante(t1, 100_000);
    await comprobante(t2, 50_000, '70 days'); // fuera del mes en curso
    const bt = await bolsaTransito(org); // la bolsa se activa DESPUÉS de aplicar los comprobantes

    const prev = await rec.previewRecuperacion(guarda(bt, 'transito', null), ctx);
    expect(prev).toMatchObject({ alcance: 'transito', bolsaActiva: true, aplicables: 1, valorAplicable: 100_000, omitidos: 0 });
    expect(prev.filas[0]).toMatchObject({ comprobanteId: k1, placa: 'REC001', resultado: 'aplicable' });
    expect(await movs(bt)).toHaveLength(0); // la vista previa no escribe

    const ap = await rec.aplicarRecuperacion(guarda(bt, 'transito', null), ctx);
    expect(ap).toMatchObject({ aplicados: 1, errores: 0, pendientes: 0, valorAplicado: 100_000 });
    const mt = await movs(bt);
    expect(mt).toHaveLength(1);
    expect(mt[0]).toMatchObject({ comprobante_id: k1, organismo_codigo: org, observacion: rec.NOTA_RECUPERACION });
    expect(await movs(c.bolsaId!)).toHaveLength(0); // solo el lado pedido

    const otra = await rec.aplicarRecuperacion(guarda(bt, 'transito', null), ctx);
    expect(otra).toMatchObject({ procesados: 0, aplicados: 0 });
    expect(await movs(bt)).toHaveLength(1); // reintento: sin duplicar
  });

  it('C · recuperar (compañía): descuenta de la bolsa de la compañía y no de la de tránsito', async () => {
    const org = secretaria();
    const c = await compania(false);
    const t = await tramite(c.companiaId, org, 'REC003');
    const k = await comprobante(t, 80_000);
    const [b] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, compania_id, saldo, activa) VALUES ('compania', 'Tardía', ${c.companiaId}, '1000000', true) RETURNING id`;
    await sql`INSERT INTO flito_bolsas_unicas_conceptos (bolsa_id, concepto, compania_id, activa) VALUES (${b!.id}, 'impuesto', ${c.companiaId}, true)`;
    const bt = await bolsaTransito(org);
    const g = guarda(b!.id as string, 'compania', c.companiaId);
    expect((await rec.previewRecuperacion(g, ctx)).aplicables).toBe(1);
    expect(await rec.aplicarRecuperacion(g, ctx)).toMatchObject({ aplicados: 1, valorAplicado: 80_000 });
    const mc = await movs(b!.id as string);
    expect(mc[0]).toMatchObject({ comprobante_id: k, organismo_codigo: org });
    expect(await movs(bt)).toHaveLength(0);
  });

  it('D · los movimientos de tránsito traen comprobante, placa y soportes', async () => {
    const org = secretaria();
    const c = await compania(false);
    const bt = await bolsaTransito(org);
    const t = await tramite(c.companiaId, org, 'SOP001');
    const k = await comprobante(t, 10_000);
    await rec.aplicarRecuperacion(guarda(bt, 'transito', null), ctx);
    const lista = await transito.movimientosTransitoDe(bt);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ comprobanteId: k, tramiteId: t, placa: 'SOP001' });
    expect(lista[0]!.soportesComprobante).toHaveLength(1);
    expect(lista[0]!.soportesComprobante![0]).toMatchObject({ tipo: 'original', nombreArchivo: 'pago.pdf', contentType: 'application/pdf' });
  });

  it('E · apply impuesto sin fila (organismo autogestionado): alta + pagado + movimientos tránsito/compañía', async () => {
    const { flitoGestionaImpuesto } = await import('@operaciones/shared-types');
    const org = secretaria();
    // Sin vigencia abierta → autogestionado (default); FLITO no gestiona y no hay fila.
    expect(flitoGestionaImpuesto(false, await modalidadVigente(org))).toBe(false);
    const c = await compania();
    const bt = await bolsaTransito(org);
    const t = await tramite(c.companiaId, org, 'ALT001');
    expect(await sql`SELECT id FROM flito_impuestos WHERE tramite_id = ${t}`).toHaveLength(0);

    const destino = await duenos.comprobarDestinoPago(db, t, 'impuesto' as never, null);
    expect(destino.altaImpuesto).toBeDefined();
    expect(destino.fk.impuestoId).toBeTruthy();

    const sop = await soporteSueltos();
    const k = await comprobante(t, 95_000);
    await db.transaction(async (tx) => {
      // Re-guarda bajo tx (mismo contrato que aplicar): la alta ocurre en pagarEnTx.
      const enTx = await duenos.comprobarDestinoPago(tx, t, 'impuesto' as never, null);
      const pago = await duenos.pagarEnTx(tx, enTx, {
        tramiteId: t,
        soporteAplicadoId: sop,
        extraccionDestino: { valorTotal: { valor: '95000', confianza: 1, confiable: true } },
        motivo: null,
        fechaPago: new Date(),
        ctx: { userId: USER, username: 'bug15068@flit.io', role: 'admin' },
      });
      expect(pago?.valorPagado).toBe('95000');
      await d.descontarComprobante(tx, {
        comprobanteId: k, tramiteId: t, concepto: 'impuesto' as never, esPago: true, valor: '95000', aplicadoEn: new Date(),
      }, ctx);
    });

    const [imp] = await sql`SELECT estado, valor_pagado FROM flito_impuestos WHERE tramite_id = ${t}`;
    expect(imp).toMatchObject({ estado: 'pagado', valor_pagado: '95000.00' });
    expect(await movs(bt)).toHaveLength(1);
    expect(await movs(c.bolsaId!)).toHaveLength(1);
  });

  it('E2 · alta ANTES de atar soporte (FK flito_soportes.impuesto_id; evita 500 en aplicar)', async () => {
    const { eq } = await import('drizzle-orm');
    const { flitoSoportes } = await import('../../src/db/schema.js');
    const org = secretaria();
    const c = await compania();
    const t = await tramite(c.companiaId, org, 'FK001');
    const sop = await soporteSueltos();
    const ctxPago = { userId: USER, username: 'bug15068@flit.io', role: 'admin' };

    // Sin fila: atar el soporte al UUID nuevo revienta la FK (el 500 que vimos en DEV).
    const destinoPre = await duenos.comprobarDestinoPago(db, t, 'impuesto' as never, null);
    await expect(sql`
      UPDATE flito_soportes SET impuesto_id = ${destinoPre.fk.impuestoId!} WHERE id = ${sop}
    `).rejects.toMatchObject({ code: '23503' });

    await db.transaction(async (tx) => {
      const enTx = await duenos.comprobarDestinoPago(tx, t, 'impuesto' as never, null);
      expect(enTx.altaImpuesto).toBeDefined();
      const impuestoId = enTx.fk.impuestoId!;

      await duenos.asegurarAltaImpuesto(tx, enTx, ctxPago);
      expect(enTx.altaImpuesto).toBeUndefined();
      // Misma tx que la alta: el UPDATE del soporte ya ve la fila (contrato de aplicarEnTx).
      await tx.update(flitoSoportes).set({ impuestoId }).where(eq(flitoSoportes.id, sop));

      const pago = await duenos.pagarEnTx(tx, enTx, {
        tramiteId: t,
        soporteAplicadoId: sop,
        extraccionDestino: { valorTotal: { valor: '41000', confianza: 1, confiable: true } },
        motivo: null,
        fechaPago: new Date(),
        ctx: ctxPago,
      });
      expect(pago?.valorPagado).toBe('41000');
    });

    const [imp] = await sql`SELECT estado, valor_pagado FROM flito_impuestos WHERE tramite_id = ${t}`;
    expect(imp).toMatchObject({ estado: 'pagado', valor_pagado: '41000.00' });
    const [s] = await sql`SELECT impuesto_id FROM flito_soportes WHERE id = ${sop}`;
    expect(s?.impuesto_id).toBeTruthy();
  });

  it('F · recuperar incluye impuesto y derecho cuando la bolsa cubre ambos (no solo derecho)', async () => {
    const org = secretaria();
    const c = await compania(false);
    const t = await tramite(c.companiaId, org, 'MIX001');
    const kImp = await comprobante(t, 40_000, '0 days', 'impuesto');
    const kDer = await comprobante(t, 25_000, '0 days', 'derecho');
    const [b] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, saldo, activa) VALUES ('transito', ${`Mix ${n}`}, '5000000', true) RETURNING id`;
    const bt = b!.id as string;
    creados.transito.push(bt);
    await sql`INSERT INTO flito_bolsas_unicas_cobertura (bolsa_id, organismo_codigo, concepto, activa) VALUES
      (${bt}, ${org}, 'impuesto', true), (${bt}, ${org}, 'derecho', true)`;

    const prev = await rec.previewRecuperacion(guarda(bt, 'transito', null), ctx);
    expect(prev.aplicables).toBe(2);
    const conceptos = prev.filas.filter((f) => f.resultado === 'aplicable').map((f) => f.concepto).sort();
    expect(conceptos).toEqual(['derecho', 'impuesto']);
    expect(prev.filas.map((f) => f.comprobanteId).sort()).toEqual([kDer, kImp].sort());

    const ap = await rec.aplicarRecuperacion(guarda(bt, 'transito', null), ctx);
    expect(ap).toMatchObject({ aplicados: 2, errores: 0 });
    expect(await movs(bt)).toHaveLength(2);
  });

  it('G · sin fila + organismo autogestionado: FLITO no gestiona (solicitud/manual siguen bloqueados por esa regla)', async () => {
    const { flitoGestionaImpuesto, ModalidadOrganismo } = await import('@operaciones/shared-types');
    const org = secretaria();
    const modalidad = await modalidadVigente(org);
    expect(modalidad).toBe(ModalidadOrganismo.AUTOGESTIONADO);
    expect(flitoGestionaImpuesto(false, modalidad)).toBe(false);
    const c = await compania(false);
    const t = await tramite(c.companiaId, org, 'SOL001');
    // Sin fila no hay nada que «solicitar»; el registro manual unitario ya cubre 409 autogestionado.
    expect(await sql`SELECT id FROM flito_impuestos WHERE tramite_id = ${t}`).toHaveLength(0);
    // La guarda de apply SÍ admite (alta); eso no habilita solicitud.
    const destino = await duenos.comprobarDestinoPago(db, t, 'impuesto' as never, null);
    expect(destino.altaImpuesto?.modalidad).toBe(ModalidadOrganismo.AUTOGESTIONADO);
  });
});
