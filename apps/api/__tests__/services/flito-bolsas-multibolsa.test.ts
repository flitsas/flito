// Bug #14815 (PR 2, ADR-0053, migración 0322) — VARIAS bolsas de compañía por compañía, por HTTP contra PostgreSQL de
// verdad: alta de varias con nombre propio, solapes de concepto al crear / editar / reactivar (409
// `concepto_en_otra_bolsa` con `datos.solapes`), renombrar y nombre repetido, `bolsa_ambigua` en las rutas heredadas
// `/:companiaId/*` sin `bolsaId`, lecturas y escrituras por `bolsaId`, y riesgo / alertas / consolidado por bolsa.
//
// Se activa con `TEST_DATABASE_URL`; sin ella se SALTA (un `skipped` NO es verde). Las filas que crea se borran en
// `afterAll`. Lo que no es de la base va mockeado: auditoría, redis, almacenamiento y la resolución del enlace.

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { testToken } from '../helpers/auth.js';

const URL = process.env.TEST_DATABASE_URL;
const h = vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  return {
    alcance: { enlace: 'ninguno' } as { enlace: 'ninguno' } | { enlace: 'compania'; companiaId: number | null },
    subir: vi.fn(async () => `bug14815/${Math.random()}.pdf`),
  };
});

vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/services/storage.js', () => ({
  uploadEntityDocument: h.subir, deleteEntityDocument: vi.fn().mockResolvedValue(undefined), firmarDescargaEntidad: vi.fn(() => 'https://firmada'),
  getEntityDocumentStream: vi.fn(), presignedGetEntityDocument: vi.fn(),
}));
vi.mock('../../src/shared/middleware/frontera-enlace.js', async (original) => ({
  ...(await original<typeof import('../../src/shared/middleware/frontera-enlace.js')>()),
  alcanceDe: vi.fn(async () => h.alcance),
}));

const FUNCIONES = [
  'bolsas.bolsa.listar', 'bolsas.bolsa.crear', 'bolsas.bolsa.ver', 'bolsas.bolsa.editar', 'bolsas.bolsa.inactivar',
  'bolsas.movimientos.ver', 'bolsas.recarga.registrar', 'bolsas.cierres.ver', 'bolsas.cierre.crear', 'bolsas.extracto.descargar',
  'bolsas.movimiento.registrar', 'bolsas.riesgo.ver', 'bolsas.alertas.ver', 'bolsas.consolidado.ver',
];
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

describe.skipIf(!URL)('Bug #14815 — varias bolsas por compañía (PostgreSQL real)', () => {
  let app: express.Express;
  let sql: import('postgres').Sql;
  let auth: string;
  const companias: number[] = [];
  let TESLA: number; let OTRA: number;
  let impuestos: string; let soat: string; let otraBolsa: string;

  async function nuevaCompania(nombre: string): Promise<number> {
    const [c] = await sql`INSERT INTO clients (name, document, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
      VALUES (${`BUG14815 ${nombre} ${Date.now()}`}, ${`8${String(Date.now()).slice(-8)}${companias.length}`}, false, false, false)
      RETURNING id`;
    companias.push(c!.id as number);
    return c!.id as number;
  }
  const crear = (body: object) => request(app).post('/api/flito/bolsas').set('Authorization', auth).send(body);
  const editar = (id: string, body: object) => request(app).patch(`/api/flito/bolsas/bolsa/${id}`).set('Authorization', auth).send(body);
  const reactivar = (id: string) => request(app).post(`/api/flito/bolsas/bolsa/${id}/reactivar`).set('Authorization', auth).send({ motivo: 'Vuelve a operar' });
  const inactivar = (id: string) => request(app).post(`/api/flito/bolsas/bolsa/${id}/inactivar`).set('Authorization', auth).send({ motivo: 'Pausa de prueba' });
  const get = (ruta: string) => request(app).get(`/api/flito/bolsas${ruta}`).set('Authorization', auth);

  beforeAll(async () => {
    const { default: postgres } = await import('postgres');
    sql = postgres(URL!, { max: 2 });
    const [u] = await sql`SELECT id FROM users ORDER BY id LIMIT 1`;
    auth = `Bearer ${await testToken({ sub: u!.id as number, role: 'xyz_renombrado' as never, username: 'bug14815@flit.io', funciones: FUNCIONES })}`;
    TESLA = await nuevaCompania('Tesla');
    OTRA = await nuevaCompania('Otra');
    const a = express();
    a.use(express.json());
    const { default: router } = await import('../../src/modules/flito-bolsas/flito-bolsas.routes.js');
    const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');
    a.use('/api/flito/bolsas', router);
    a.use(errorHandler);
    app = a;
  });

  afterAll(async () => {
    if (!sql) return;
    const bolsas = sql`SELECT id FROM flito_bolsas_unicas WHERE alcance = 'compania' AND compania_id IN ${sql(companias)}`;
    const soportes = sql`SELECT soporte_id FROM flito_bolsas_unicas_movimientos WHERE bolsa_id IN (${bolsas}) AND soporte_id IS NOT NULL`;
    const ids = (await soportes).map((f) => f.soporte_id as string);
    await sql`DELETE FROM flito_bolsas_unicas_eventos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_conceptos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_movimientos WHERE bolsa_id IN (${bolsas})`;
    await sql`DELETE FROM flito_bolsas_unicas_cierres WHERE bolsa_id IN (${bolsas})`;
    if (ids.length) await sql`DELETE FROM flito_soportes WHERE id IN ${sql(ids)}`;
    await sql`DELETE FROM flito_bolsas_unicas WHERE alcance = 'compania' AND compania_id IN ${sql(companias)}`;
    await sql`DELETE FROM clients WHERE id IN ${sql(companias)}`;
    await sql.end();
  });

  beforeEach(() => { h.alcance = { enlace: 'ninguno' }; });

  it('crear · una compañía tiene varias bolsas, cada una con su nombre y conceptos que no se pisan', async () => {
    const a = await crear({ alcance: 'compania', companiaId: TESLA, nombre: 'Impuestos', conceptos: ['impuesto', 'derecho'] });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ nombre: 'Impuestos', companiaId: TESLA, conceptos: ['derecho', 'impuesto'], activa: true });
    impuestos = a.body.id;
    const b = await crear({ alcance: 'compania', companiaId: TESLA, nombre: 'SOAT', conceptos: ['soat'] });
    expect(b.status).toBe(201);
    soat = b.body.id;
    const o = await crear({ alcance: 'compania', companiaId: OTRA, nombre: 'Impuestos', conceptos: ['soat', 'impuesto'] });
    expect(o.status).toBe(201); // el nombre es único POR compañía y el concepto también
    otraBolsa = o.body.id;

    const lista = await request(app).post('/api/flito/bolsas/buscar').set('Authorization', auth).send({ texto: 'Impuestos', alcance: 'compania' });
    expect(lista.body.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([impuestos, otraBolsa]));
    expect(lista.body.map((x: { id: string }) => x.id)).not.toContain(soat);
  });

  it('crear · conceptos ya cubiertos por otras bolsas activas → 409 con TODOS los solapes y su bolsa; nada creado', async () => {
    const r = await crear({ alcance: 'compania', companiaId: TESLA, nombre: 'Mixta', conceptos: ['soat', 'impuesto', 'logistica'] });
    expect(r.status).toBe(409);
    expect(r.body).toEqual({
      error: 'Los conceptos impuesto y SOAT ya los cubren otras bolsas de la compañía: impuesto en "Impuestos" y SOAT en "SOAT".',
      codigo: 'concepto_en_otra_bolsa',
      datos: { solapes: [
        { concepto: 'impuesto', bolsaId: impuestos, bolsaNombre: 'Impuestos' },
        { concepto: 'soat', bolsaId: soat, bolsaNombre: 'SOAT' },
      ] },
    });
    const [n] = await sql`SELECT count(*)::int AS n FROM flito_bolsas_unicas WHERE compania_id = ${TESLA}`;
    expect(n!.n).toBe(2);
  });

  it('editar · añadir un concepto de otra bolsa → 409 solapes; los propios no cuentan; renombrar sí; nombre ajeno → 409', async () => {
    const choque = await editar(soat, { nombre: 'SOAT', conceptos: ['soat', 'derecho'] });
    expect(choque.status).toBe(409);
    expect(choque.body).toMatchObject({ codigo: 'concepto_en_otra_bolsa', datos: { solapes: [{ concepto: 'derecho', bolsaId: impuestos }] } });
    const [c] = await sql`SELECT array_agg(concepto ORDER BY concepto) AS c FROM flito_bolsas_unicas_conceptos WHERE bolsa_id = ${soat}`;
    expect(c!.c).toEqual(['soat']);

    const renombrada = await editar(soat, { nombre: '  SOAT flota  ', conceptos: ['soat', 'logistica'] });
    expect(renombrada.status).toBe(200);
    expect(renombrada.body).toMatchObject({ nombre: 'SOAT flota', conceptos: ['logistica', 'soat'] });

    const repetido = await editar(soat, { nombre: 'impuestos ', conceptos: ['soat'] });
    expect([repetido.status, repetido.body.codigo]).toEqual([409, 'nombre_bolsa_repetido']);
    // Renombrar a su propio nombre con otra capitalización no choca consigo misma.
    expect((await editar(soat, { nombre: 'soat FLOTA', conceptos: ['soat', 'logistica'] })).status).toBe(200);
  });

  it('reactivar · con un concepto tomado mientras estuvo inactiva → 409 y la bolsa SIGUE inactiva; editarla inactiva → 409', async () => {
    expect((await inactivar(impuestos)).status).toBe(200);
    // Inactiva libera sus conceptos: otra bolsa puede tomar «impuesto».
    const nueva = await crear({ alcance: 'compania', companiaId: TESLA, nombre: 'Impuestos 2027', conceptos: ['impuesto'] });
    expect(nueva.status).toBe(201);

    const r = await reactivar(impuestos);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({
      codigo: 'concepto_en_otra_bolsa', datos: { solapes: [{ concepto: 'impuesto', bolsaId: nueva.body.id, bolsaNombre: 'Impuestos 2027' }] },
    });
    const [b] = await sql`SELECT activa FROM flito_bolsas_unicas WHERE id = ${impuestos}`;
    expect(b!.activa).toBe(false);
    const ed = await editar(impuestos, { nombre: 'Impuestos', conceptos: ['derecho'] });
    expect([ed.status, ed.body.codigo]).toEqual([409, 'bolsa_inactiva']);

    // La base lo garantiza aunque el servicio no mirara: reactivar a mano choca con el índice (23505).
    const err = await sql`UPDATE flito_bolsas_unicas SET activa = true, inactivada_en = NULL WHERE id = ${impuestos}`.catch((e: { code?: string; constraint_name?: string }) => e);
    expect(err).toMatchObject({ code: '23505', constraint_name: 'uq_flito_bolsas_unicas_conceptos_activo' });

    // Liberado el concepto, reactiva.
    expect((await inactivar(nueva.body.id)).status).toBe(200);
    expect((await reactivar(impuestos)).status).toBe(200);
  });

  it('estado · la compañía con varias bolsas existe y está activa si ALGUNA lo está', async () => {
    expect((await get(`/compania/${TESLA}/estado`)).body).toMatchObject({ existe: true, activa: true });
  });

  it('`bolsa_ambigua` · ruta heredada sin bolsaId con varias bolsas → 409 con las bolsas elegibles; con bolsaId → esa', async () => {
    const r = await get(`/${TESLA}`);
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('bolsa_ambigua');
    const bolsas = r.body.datos.bolsas as Array<{ bolsaId: string; bolsaNombre: string; activa: boolean; conceptos: string[] }>;
    expect(bolsas.map((b) => b.bolsaNombre)).toEqual(['Impuestos', 'Impuestos 2027', 'soat FLOTA']);
    expect(bolsas.find((b) => b.bolsaId === impuestos)).toEqual({ bolsaId: impuestos, bolsaNombre: 'Impuestos', activa: true, conceptos: ['derecho', 'impuesto'] });
    expect(bolsas.find((b) => b.bolsaNombre === 'Impuestos 2027')!.activa).toBe(false);

    for (const ruta of [`/${TESLA}/movimientos`, `/${TESLA}/cierres`, `/${TESLA}/extracto`]) {
      expect([ruta, (await get(ruta)).body.codigo]).toEqual([ruta, 'bolsa_ambigua']);
    }
    const cierre = await request(app).post(`/api/flito/bolsas/${TESLA}/cierres`).set('Authorization', auth).send({ periodo: '2026-01' });
    expect([cierre.status, cierre.body.codigo]).toEqual([409, 'bolsa_ambigua']);

    const una = await get(`/${TESLA}?bolsaId=${soat}`);
    expect(una.status).toBe(200);
    expect(una.body).toMatchObject({ id: soat, companiaId: TESLA, bolsaNombre: 'soat FLOTA' });
    // Una bolsa de OTRA compañía por la ruta de TESLA → 404 (no salta la frontera); uuid mal formado → 400.
    expect((await get(`/${TESLA}/movimientos?bolsaId=${otraBolsa}`)).status).toBe(404);
    expect((await get(`/${TESLA}/movimientos?bolsaId=no-es-uuid`)).status).toBe(400);
    // Compatibilidad 1:1: la compañía con UNA sola bolsa responde sin bolsaId, como siempre.
    expect((await get(`/${OTRA}`)).body).toMatchObject({ id: otraBolsa, bolsaNombre: 'Impuestos' });
  });

  it('escrituras por bolsaId · la recarga y el manual van a la bolsa pedida; sin bolsaId → 409 sin subir el soporte', async () => {
    h.subir.mockClear();
    const sin = await request(app).post(`/api/flito/bolsas/${TESLA}/recargas`).set('Authorization', auth)
      .set('Idempotency-Key', `b14815-sin-${Date.now()}`).field('valor', '100000')
      .attach('soporte', PDF, { filename: 'r.pdf', contentType: 'application/pdf' });
    expect([sin.status, sin.body.codigo]).toEqual([409, 'bolsa_ambigua']);
    expect(h.subir).not.toHaveBeenCalled();

    const rec = await request(app).post(`/api/flito/bolsas/${TESLA}/recargas`).set('Authorization', auth)
      .set('Idempotency-Key', `b14815-${Date.now()}`).field('valor', '100000').field('bolsaId', soat)
      .attach('soporte', PDF, { filename: 'r.pdf', contentType: 'application/pdf' });
    expect(rec.status).toBe(201);
    expect(rec.body.movimiento.bolsaId).toBe(soat);

    const man = await request(app).post(`/api/flito/bolsas/${TESLA}/movimientos-manuales`).set('Authorization', auth)
      .field('tipo', 'salida').field('valor', '30000').field('motivo', 'Ajuste de prueba').field('bolsaId', impuestos)
      .attach('soporte', PDF, { filename: 'm.pdf', contentType: 'application/pdf' });
    expect(man.status).toBe(201);
    expect(man.body.movimiento.bolsaId).toBe(impuestos);

    const [s] = await sql`SELECT (SELECT saldo FROM flito_bolsas_unicas WHERE id = ${soat}) AS soat, (SELECT saldo FROM flito_bolsas_unicas WHERE id = ${impuestos}) AS imp`;
    expect([Number(s!.soat), Number(s!.imp)]).toEqual([100_000, -30_000]);

    // Lecturas por bolsa: el libro de cada una solo trae lo suyo (también por la ruta del catálogo /bolsa/:bolsaId/*).
    const movSoat = await get(`/${TESLA}/movimientos?bolsaId=${soat}`);
    expect(movSoat.body.map((m: { bolsaId: string }) => m.bolsaId)).toEqual([soat]);
    const movImp = await get(`/bolsa/${impuestos}/movimientos`);
    expect(movImp.body.map((m: { bolsaId: string }) => m.bolsaId)).toEqual([impuestos]);
    const ext = await get(`/${TESLA}/extracto?bolsaId=${impuestos}`);
    expect(ext.body).toMatchObject({ saldoActual: -30_000, totalEntradas: 0, totalSalidas: 30_000 });
  });

  it('riesgo, alertas y consolidado · una fila / alerta por bolsa con su id y su nombre; `clientes` cuenta compañías', async () => {
    h.alcance = { enlace: 'compania', companiaId: TESLA };
    const riesgo = await get('/riesgo');
    expect(riesgo.status).toBe(200);
    const filas = riesgo.body as Array<{ id: string; bolsaNombre: string; companiaId: number }>;
    expect(filas.map((f) => f.id).sort()).toEqual([impuestos, soat, filas.find((f) => f.bolsaNombre === 'Impuestos 2027')!.id].sort());
    expect(filas.every((f) => f.companiaId === TESLA)).toBe(true);

    // «Impuestos» quedó en −30.000 con una recarga previa → agotada; «soat FLOTA» está al 100 % → sin alerta.
    await sql`UPDATE flito_bolsas_unicas SET ultima_entrada_valor = 100000, ultima_entrada_en = now() WHERE id = ${impuestos}`;
    const alertas = await get('/alertas');
    const saldo = alertas.body.saldo as Array<{ bolsaId: string; bolsaNombre: string; nivel: string; mensaje: string }>;
    expect(saldo.map((a) => [a.bolsaId, a.bolsaNombre, a.nivel])).toEqual([[impuestos, 'Impuestos', 'agotada']]);
    expect(saldo[0]!.mensaje).toMatch(/^La bolsa Impuestos de BUG14815 Tesla .* está agotada \(saldo -30000\)\.$/);

    const cons = await get('/consolidado');
    expect(cons.body).toEqual({ clientes: 1, saldoTotal: 70_000 });
  });
});
