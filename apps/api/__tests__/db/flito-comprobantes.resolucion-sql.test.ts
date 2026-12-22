process.env.TZ = 'UTC';
// Bug #15217 — las consultas de la resolución de pendientes contra PostgreSQL, en una transacción que termina en ROLLBACK.
// Se activa con TEST_DATABASE_URL.

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import type postgres from 'postgres';
import { leerMigracion, sembrarAdminActivo, URL_BASE } from '../helpers/base-en-tx.js';

const conexion = vi.hoisted(() => ({ sql: null as unknown as postgres.Sql, consultas: 0 }));
vi.mock('../../src/db/client.js', async () => {
  if (!process.env.TEST_DATABASE_URL) return { db: {}, getPoolStats: vi.fn() };
  const { default: pg } = await import('postgres');
  const { drizzle } = await import('drizzle-orm/postgres-js');
  conexion.sql = pg(process.env.TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
  const db = drizzle(conexion.sql, { logger: { logQuery: () => { conexion.consultas += 1; } } });
  db.transaction = () => { throw new Error('una transacción propia confirmaría la del test'); };
  return { db, getPoolStats: vi.fn() };
});
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

describe.skipIf(!URL_BASE)('Bug #15217 — resolución de pendientes contra PostgreSQL', () => {
  let servicio: typeof import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');
  let resolucion: typeof import('../../src/modules/flito-comprobantes/flito-comprobantes.resolucion.js');
  let env: typeof import('../../src/config/env.js')['env'];
  let usuario: number;
  let n = 0;

  beforeAll(async () => {
    servicio = await import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');
    resolucion = await import('../../src/modules/flito-comprobantes/flito-comprobantes.resolucion.js');
    ({ env } = await import('../../src/config/env.js'));
  });
  afterAll(async () => { await conexion.sql?.end(); });
  beforeEach(async () => {
    const { sql } = conexion;
    env.COMPROBANTES_AUTO_APLICAR = '1';
    env.COMPROBANTES_REINTENTO_CRON_ENABLED = true;
    await sql.unsafe('BEGIN');
    await sql.unsafe(`ALTER TABLE flito_comprobantes DROP COLUMN IF EXISTS evidencia, DROP COLUMN IF EXISTS auto_estado,
      DROP COLUMN IF EXISTS auto_evaluado_en, DROP COLUMN IF EXISTS auto_fallos, DROP COLUMN IF EXISTS auto_fallos_internos`);
    await sql.unsafe(leerMigracion('0393_flito_comprobantes_evidencia_reintento.sql'));
    await sql`DELETE FROM flito_comprobantes`;
    usuario = await sembrarAdminActivo(sql);
  });
  afterEach(async () => { await conexion.sql.unsafe('ROLLBACK'); });

  const tramite = async (placa: string | null, o: { flitEstado?: string; idFlit?: string; dias?: number; estado?: string } = {}): Promise<string> => {
    const { sql } = conexion;
    n += 1;
    const [v] = await sql`INSERT INTO vehicles (plate, vin) VALUES (${placa}, ${`VINPRUEBA${n}`}) RETURNING id`;
    const [t] = await sql`INSERT INTO flito_tramites (id_flit, vehiculo_id, flit_estado, estado, sincronizado_en, created_at)
      VALUES (${o.idFlit ?? `PRUEBA-15217-${n}`}, ${v!.id as number}, ${o.flitEstado ?? 'Aprobado'}, ${o.estado ?? null}, now(), now() - ${`${o.dias ?? 0} days`}::interval) RETURNING id`;
    return t!.id as string;
  };
  const campo = (valor: string | null) => ({ valor, confianza: valor === null ? 0 : 0.95, confiable: valor !== null });
  type Siembra = { placa?: string | null; idFlit?: string | null; local?: string | null; tramiteId?: string | null; motivo?: string; concepto?: string; dias?: number; auto?: string | null };
  const comprobante = async (o: Siembra = {}): Promise<string> => {
    const { sql } = conexion;
    const { placa = 'XQX461', idFlit = null, local = placa, tramiteId = null, motivo = 'llave_no_cruza', concepto = 'derecho', dias = 1, auto = 'habilitado' } = o;
    n += 1;
    const [s] = await sql`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre)
      VALUES ('comprobante_pago', 'a.pdf', 'application/pdf', 'k', ${`hash-res-${n}`}, 1, 'prueba') RETURNING id`;
    const extraccion = { tipoDocumento: campo('recibo_derecho'), esComprobantePago: campo('true'), concepto: campo(concepto), placa: campo(placa), idFlit: campo(idFlit), valorTotal: campo('90000') };
    const evidencia = { v: 1, placas: { claude: placa, local, nombre: null }, claudeInconsistente: false, local: { estado: 'corrida', formato: null, valor: null, valorVerificado: false, esPago: null } };
    const [c] = await sql`INSERT INTO flito_comprobantes (lote_id, soporte_id, estado, motivo_pendiente, tipo_documento, es_pago, concepto, placa_leida, id_flit_leido, tramite_id, cruce,
        valor, extraccion, evidencia, auto_estado, subido_por_id, subido_por_nombre, created_at)
      VALUES (gen_random_uuid(), ${s!.id as string}, 'pendiente', ${motivo}, 'recibo_derecho', true, ${concepto}, ${placa}, ${idFlit}, ${tramiteId}, ${tramiteId ? 'placa' : null},
        90000, ${JSON.stringify(extraccion)}::jsonb, ${JSON.stringify(evidencia)}::jsonb, ${auto}, ${usuario}, 'prueba', now() - ${`${dias} days`}::interval) RETURNING id`;
    return c!.id as string;
  };
  const listar = (over: Record<string, unknown> = {}) => servicio.listar({ estado: 'pendiente', page: 1, pageSize: 200, ...over }, { enlace: 'ninguno' }, true);
  const resolver = async (id: string) => (await listar()).items.find((i) => i.id === id)!.resolucion!;

  it('200 filas cuestan las mismas siete consultas que una', async () => {
    await comprobante();
    conexion.consultas = 0;
    await listar();
    expect(conexion.consultas).toBe(7);
    for (let i = 0; i < 199; i += 1) await comprobante({ placa: `XQ${'ABCDEFGHJK'[i % 10]}${String(100 + i)}` });
    conexion.consultas = 0;
    const r = await listar();
    expect(r.items).toHaveLength(200);
    expect(conexion.consultas).toBe(7);
  });

  it('candidatos por ID FLIT antes que por placa; nunca un trámite anulado', async () => {
    const [porId, porPlaca] = [await tramite('XQW111', { idFlit: 'PRUEBA-15217-ID' }), await tramite('XQX-461')];
    await tramite('XQX461', { estado: 'anulado' });
    const [a, b] = [await comprobante({ idFlit: 'prueba-15217-id' }), await comprobante({ idFlit: 'PRUEBA-NO-EXISTE' })];
    expect((await resolver(a)).candidatos.map((c) => c.tramiteId)).toEqual([porId]);
    expect((await resolver(b)).candidatos.map((c) => c.tramiteId)).toEqual([porPlaca]);
  });

  it('sin candidatos sugiere la placa parecida, y no escribe el trámite', async () => {
    const t = await tramite('XQX481');
    const id = await comprobante();
    const r = await resolver(id);
    expect(r).toMatchObject({ falta: 'placa_no_existe', espera: false, candidatos: [] });
    expect(r.sugeridos.map((s) => s.tramiteId)).toContain(t);
    expect((await conexion.sql`SELECT tramite_id FROM flito_comprobantes WHERE id = ${id}`)[0]!.tramite_id).toBeNull();
  });

  it('espera solo si falta que el trámite avance, y el resumen cuadra con las filas', async () => {
    const [sinAprobar, aprobado, conPlacas, anulado] = [
      await tramite('XQA111', { flitEstado: 'En trámite' }), await tramite('XQB222'), await tramite('XQC333', { flitEstado: 'En trámite' }), await tramite('XQD444', { flitEstado: 'En trámite', estado: 'anulado' }),
    ];
    const no = { motivo: 'destino_no_admite' };
    const casos: [string, string, boolean][] = [
      ['trámite sin aprobar', await comprobante({ ...no, placa: 'XQA111', tramiteId: sinAprobar }), true],
      ['ya se aprobó', await comprobante({ ...no, placa: 'XQB222', tramiteId: aprobado }), false],
      ['las lecturas se contradicen', await comprobante({ ...no, placa: 'XQC333', local: 'XQC338', tramiteId: conPlacas }), false],
      ['trámite anulado', await comprobante({ ...no, placa: 'XQD444', tramiteId: anulado }), false],
      ['placa que no existe', await comprobante({ placa: 'XQE555' }), false],
      ['cruce ambiguo', await comprobante({ placa: 'XQF666', motivo: 'cruce_ambiguo' }), false],
      ['SOAT sin SOAT registrado', await comprobante({ ...no, concepto: 'soat', placa: 'XQA111', tramiteId: sinAprobar }), false],
    ];
    const r = await listar();
    for (const [caso, id, espera] of casos) expect(r.items.find((i) => i.id === id)!.resolucion!.espera, caso).toBe(espera);
    expect(r.resumen).toEqual({ ayuda: 6, esperan: 1 });
    expect((await resolver(casos[0]![1])).falta).toBe('tramite_sin_aprobar');
    expect((await listar({ pageSize: 1, page: 7 })).resumen).toEqual({ ayuda: 6, esperan: 1 });

    // Otro recibo igual: ninguno espera.
    await comprobante({ ...no, placa: 'XQA111', tramiteId: sinAprobar });
    expect((await listar()).resumen).toEqual({ ayuda: 8, esperan: 0 });
  });

  it('SOAT e impuesto: espera en un estado que aún no admite el pago; no si ya está pagado', async () => {
    const [t, v] = [await tramite('XQG777'), await tramite('XQH888')];
    for (const [id, estado] of [[t, 'pendiente'], [v, 'pagado']] as const) {
      await conexion.sql`INSERT INTO flito_impuestos (tramite_id, estado, organismo_codigo, compania_id, modalidad_aplicada)
        SELECT ${id}, ${estado}::flito_impuesto_estado, (SELECT codigo FROM organismos_transito_config LIMIT 1), (SELECT id FROM clients LIMIT 1), 'requiere_gestion'`;
    }
    const no = { motivo: 'destino_no_admite', concepto: 'impuesto' };
    const [a, b] = [await comprobante({ ...no, placa: 'XQG777', tramiteId: t }), await comprobante({ ...no, placa: 'XQH888', tramiteId: v })];
    expect(await resolver(a)).toMatchObject({ falta: 'no_admite', espera: true });
    expect(await resolver(b)).toMatchObject({ falta: 'ya_pagado', espera: false });
  });

  it('impuesto sin registro: la admisión coincide con la guarda de aplicar, y ninguno espera', async () => {
    const { sql } = conexion;
    const { comprobarDestinoPago } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.duenos.js');
    const { db } = await import('../../src/db/client.js');
    const [gestionado, autogestionado] = (await sql`SELECT codigo FROM organismos_transito_config ORDER BY codigo LIMIT 2`).map((o) => o.codigo as string);
    await sql`DELETE FROM flito_organismo_vigencias WHERE organismo_codigo IN (${gestionado!}, ${autogestionado!})`;
    await sql`INSERT INTO flito_organismo_vigencias (organismo_codigo, modalidad, desde, motivo, actor_nombre) VALUES (${gestionado!}, 'requiere_gestion', now(), 'prueba', 'prueba')`;
    const compania = async (autogestiona: boolean): Promise<number> => (await sql`INSERT INTO clients (name, document, impuestos_autogestionable)
      VALUES ('Compañía de prueba', ${`PRUEBA-${n += 1}`}, ${autogestiona}) RETURNING id`)[0]!.id as number;
    const [conGestion, sinGestion] = [await compania(false), await compania(true)];

    const casos: [string, string, number | null, string | null, 'no_gestionado' | 'sin_registro'][] = [
      ['compañía autogestionada', 'XQM111', sinGestion, gestionado!, 'no_gestionado'],
      ['organismo sin vigencia abierta', 'XQM222', conGestion, autogestionado!, 'no_gestionado'],
      ['FLITO lo gestiona', 'XQM333', conGestion, gestionado!, 'sin_registro'],
      ['sin organismo', 'XQM444', sinGestion, null, 'sin_registro'],
      ['sin compañía', 'XQM555', null, autogestionado!, 'sin_registro'],
    ];
    for (const [caso, placa, companiaId, organismo, esperada] of casos) {
      const t = await tramite(placa);
      await sql`UPDATE flito_tramites SET compania_id = ${companiaId}, organismo_codigo = ${organismo} WHERE id = ${t}`;
      const r = await resolver(await comprobante({ motivo: 'destino_no_admite', concepto: 'impuesto', placa, tramiteId: t }));
      expect(r.candidatos[0]!.admite.impuesto, caso).toBe(esperada);
      expect(r, caso).toMatchObject({ falta: 'no_admite', espera: false });
      const guarda = comprobarDestinoPago(db, t, 'impuesto', 'recibo_impuesto');
      if (esperada === 'no_gestionado') await expect(guarda, caso).resolves.toMatchObject({ altaImpuesto: expect.any(Object) });
      else await expect(guarda, caso).rejects.toMatchObject({ codigo: 'destino_no_admite', extra: { puedeAdjuntar: true } });
    }
  });

  it('el filtro por ID FLIT o placa también cuenta y resume', async () => {
    const t = await tramite('XQK999', { flitEstado: 'En trámite', idFlit: 'PRUEBA-15217-F' });
    await comprobante({ motivo: 'destino_no_admite', placa: 'XQK999', tramiteId: t });
    await comprobante();
    for (const f of [{ placa: 'XQK' }, { idFlit: 'PRUEBA-15217-F' }]) expect(await listar(f)).toMatchObject({ total: 1, resumen: { ayuda: 0, esperan: 1 } });
  });

  it('buscar trámites: la coincidencia exacta no queda tapada por 20 más recientes; sin coincidencias, parecidas', async () => {
    const exacto = await tramite('XQL100', { idFlit: 'PRUEBAX-20', dias: 400 });
    for (let i = 0; i < 21; i += 1) await tramite(null, { idFlit: `PRUEBAX-20${i}` });
    const r = await resolucion.buscarTramites('pruebax-20', null);
    expect(r.candidatos).toHaveLength(20);
    expect(r.candidatos[0]!.tramiteId).toBe(exacto);
    expect(r.sugeridos).toEqual([]);
    const s = await resolucion.buscarTramites('XQLI00', 'derecho' as never);
    expect(s.candidatos).toEqual([]);
    expect(s.sugeridos.map((c) => c.tramiteId)).toEqual([exacto]);
  });
});
