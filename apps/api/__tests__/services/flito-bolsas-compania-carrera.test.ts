// Bug #14815 (PR 2, migración 0322) — CARRERAS del catálogo de bolsas de COMPAÑÍA contra PostgreSQL de verdad.
//
// El servicio pre-chequea nombre y solapes con una lectura (para dar el mensaje), pero la garantía final son los
// índices únicos de la 0322: `uq_flito_bolsas_unicas_nombre_compania` y `uq_flito_bolsas_unicas_conceptos_activo`.
// Cuando otra transacción toma el nombre o el concepto ENTRE la lectura y el INSERT/UPDATE, el que llega segundo
// recibe un 23505, y lo que se afirma aquí es que ese 23505 se relee y se traduce al MISMO 409 de negocio
// (`nombre_bolsa_repetido` / `concepto_en_otra_bolsa` con `datos.solapes`): nunca un 500, nunca una petición colgada,
// y el estado final respeta la regla.
//
// **Cómo se fuerza la ventana sin hooks (determinista).** Una segunda conexión (`reserve`) abre una transacción y
// escribe la fila que choca SIN confirmarla. Bajo READ COMMITTED el pre-chequeo del servicio no la ve y pasa; el
// INSERT/UPDATE del servicio llega al índice único y QUEDA ESPERANDO a esa transacción. El test espera a ver esa
// espera en `pg_stat_activity` (`wait_event_type = 'Lock'`), confirma la otra transacción, y el servicio recibe el
// 23505: así el camino ejercido es siempre la relectura tras el choque, nunca el pre-chequeo.
//
// Se activa con `TEST_DATABASE_URL`; sin ella se SALTA (un `skipped` NO es verde). Lo que crea se borra en `afterAll`.

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { testToken } from '../helpers/auth.js';

const URL = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});

vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/services/storage.js', () => ({
  uploadEntityDocument: vi.fn(), deleteEntityDocument: vi.fn(), firmarDescargaEntidad: vi.fn(() => 'https://firmada'),
  getEntityDocumentStream: vi.fn(), presignedGetEntityDocument: vi.fn(),
}));
vi.mock('../../src/shared/middleware/frontera-enlace.js', async (original) => ({
  ...(await original<typeof import('../../src/shared/middleware/frontera-enlace.js')>()),
  alcanceDe: vi.fn(async () => ({ enlace: 'ninguno' })),
}));

const FUNCIONES = ['bolsas.bolsa.listar', 'bolsas.bolsa.crear', 'bolsas.bolsa.ver', 'bolsas.bolsa.editar', 'bolsas.bolsa.inactivar'];
/** Tope de cada petición: una relectura rota que deje la petición colgada falla aquí, no por el timeout global. */
const TOPE_MS = 8_000;

describe.skipIf(!URL)('Bug #14815 — carreras del catálogo de bolsas de compañía (PostgreSQL real, dos sesiones)', () => {
  let app: express.Express;
  let sql: import('postgres').Sql;
  let auth: string;
  const companias: number[] = [];
  let n = 0;

  async function nuevaCompania(): Promise<number> {
    n += 1;
    const [c] = await sql`INSERT INTO clients (name, document, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
      VALUES (${`BUG14815 Carrera ${Date.now()} ${n}`}, ${`6${String(Date.now()).slice(-8)}${n}`}, false, false, false) RETURNING id`;
    companias.push(c!.id as number);
    return c!.id as number;
  }

  /** Bolsa de compañía insertada a mano (confirmada), con sus conceptos copiando compañía y estado (0322). */
  async function bolsa(companiaId: number, nombre: string, conceptos: string[], activa = true): Promise<string> {
    const [b] = await sql`INSERT INTO flito_bolsas_unicas (alcance, nombre, compania_id, activa, inactivada_en)
      VALUES ('compania', ${nombre}, ${companiaId}, ${activa}, ${activa ? null : sql`now()`}) RETURNING id`;
    for (const c of conceptos) {
      await sql`INSERT INTO flito_bolsas_unicas_conceptos (bolsa_id, concepto, compania_id, activa) VALUES (${b!.id}, ${c}, ${companiaId}, ${activa})`;
    }
    return b!.id as string;
  }

  /**
   * La OTRA transacción: escribe la fila que choca sin confirmarla y devuelve con qué confirmarla. Mientras siga
   * abierta, el pre-chequeo del servicio (READ COMMITTED) no ve la fila y su escritura queda esperando el índice.
   */
  async function rivalSinConfirmar(companiaId: number, nombre: string, conceptos: string[]): Promise<{ id: string; confirmar: () => Promise<void> }> {
    const c = await sql.reserve();
    await c`BEGIN`;
    const [b] = await c`INSERT INTO flito_bolsas_unicas (alcance, nombre, compania_id) VALUES ('compania', ${nombre}, ${companiaId}) RETURNING id`;
    for (const k of conceptos) {
      await c`INSERT INTO flito_bolsas_unicas_conceptos (bolsa_id, concepto, compania_id, activa) VALUES (${b!.id}, ${k}, ${companiaId}, true)`;
    }
    return { id: b!.id as string, confirmar: async () => { await c`COMMIT`; c.release(); } };
  }

  /** Espera a que ALGUNA sesión quede bloqueada por un lock sobre las tablas de bolsas (la del servicio). */
  async function esperarBloqueo(): Promise<void> {
    const limite = Date.now() + TOPE_MS;
    while (Date.now() < limite) {
      const [f] = await sql`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%flito_bolsas_unicas%'`;
      if (f!.n > 0) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('El servicio nunca llegó a esperar el índice único: la carrera no se forzó');
  }

  /** Lanza la petición, espera a verla bloqueada en el índice, confirma la rival y devuelve la respuesta. */
  async function enCarrera(peticion: () => request.Test, rival: { confirmar: () => Promise<void> }) {
    const enVuelo = peticion().timeout(TOPE_MS).then((r) => r, (e: unknown) => e as never);
    await esperarBloqueo();
    await rival.confirmar();
    return enVuelo;
  }

  const crear = (body: object) => () => request(app).post('/api/flito/bolsas').set('Authorization', auth).send(body);

  beforeAll(async () => {
    const { default: postgres } = await import('postgres');
    sql = postgres(URL!, { max: 4 });
    const [u] = await sql`SELECT id FROM users ORDER BY id LIMIT 1`;
    auth = `Bearer ${await testToken({ sub: u!.id as number, role: 'xyz_renombrado' as never, username: 'bug14815@flit.io', funciones: FUNCIONES })}`;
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
    if (companias.length) {
      const bolsas = sql`SELECT id FROM flito_bolsas_unicas WHERE alcance = 'compania' AND compania_id IN ${sql(companias)}`;
      await sql`DELETE FROM flito_bolsas_unicas_eventos WHERE bolsa_id IN (${bolsas})`;
      await sql`DELETE FROM flito_bolsas_unicas_conceptos WHERE bolsa_id IN (${bolsas})`;
      await sql`DELETE FROM flito_bolsas_unicas WHERE alcance = 'compania' AND compania_id IN ${sql(companias)}`;
      await sql`DELETE FROM clients WHERE id IN ${sql(companias)}`;
    }
    await sql.end();
  });

  beforeEach(() => { vi.clearAllMocks(); });

  const conceptosActivos = async (companiaId: number) => sql`SELECT b.nombre, c.concepto
    FROM flito_bolsas_unicas_conceptos c JOIN flito_bolsas_unicas b ON b.id = c.bolsa_id
    WHERE c.compania_id = ${companiaId} AND c.activa ORDER BY c.concepto`;

  it('alta vs alta que se pisan en un CONCEPTO → la rival gana; esta da 409 `concepto_en_otra_bolsa` con solapes, sin crear nada', async () => {
    const cia = await nuevaCompania();
    const rival = await rivalSinConfirmar(cia, 'Rival SOAT', ['soat']);
    const r = await enCarrera(crear({ alcance: 'compania', companiaId: cia, nombre: 'Mía', conceptos: ['soat', 'derecho'] }), rival);

    expect(r.status).toBe(409);
    expect(r.body).toEqual({
      error: 'El concepto SOAT ya lo cubre la bolsa "Rival SOAT". Quítalo de esta bolsa o inactiva la otra.',
      codigo: 'concepto_en_otra_bolsa',
      datos: { solapes: [{ concepto: 'soat', bolsaId: rival.id, bolsaNombre: 'Rival SOAT' }] },
    });
    // La tx del alta se deshizo entera: ni la bolsa «Mía» ni su «derecho».
    const nombres = await sql`SELECT nombre FROM flito_bolsas_unicas WHERE compania_id = ${cia} ORDER BY nombre`;
    expect(nombres.map((f) => f.nombre)).toEqual(['Rival SOAT']);
    expect((await conceptosActivos(cia)).map((f) => [f.nombre, f.concepto])).toEqual([['Rival SOAT', 'soat']]);
  });

  it('alta vs alta con el mismo NOMBRE normalizado (mayúsculas y espacios) → 409 `nombre_bolsa_repetido`, una sola bolsa', async () => {
    const cia = await nuevaCompania();
    const rival = await rivalSinConfirmar(cia, 'Operación Norte', ['impuesto']);
    const r = await enCarrera(crear({ alcance: 'compania', companiaId: cia, nombre: '  OPERACIÓN NORTE ', conceptos: ['soat'] }), rival);

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ codigo: 'nombre_bolsa_repetido', error: 'La compañía ya tiene una bolsa con ese nombre' });
    const [c] = await sql`SELECT count(*)::int AS n FROM flito_bolsas_unicas WHERE compania_id = ${cia}`;
    expect(c!.n).toBe(1);
  });

  it('editar vs alta que toma el concepto añadido → la edición da 409 con solapes y la bolsa conserva sus conceptos', async () => {
    const cia = await nuevaCompania();
    const mia = await bolsa(cia, 'Mía', ['soat']);
    const rival = await rivalSinConfirmar(cia, 'Rival Derechos', ['derecho']);
    const r = await enCarrera(() => request(app).patch(`/api/flito/bolsas/bolsa/${mia}`).set('Authorization', auth)
      .send({ nombre: 'Mía', conceptos: ['soat', 'derecho'] }), rival);

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({
      codigo: 'concepto_en_otra_bolsa', datos: { solapes: [{ concepto: 'derecho', bolsaId: rival.id, bolsaNombre: 'Rival Derechos' }] },
    });
    expect((await conceptosActivos(cia)).map((f) => [f.nombre, f.concepto])).toEqual([['Rival Derechos', 'derecho'], ['Mía', 'soat']]);
    const [ev] = await sql`SELECT count(*)::int AS n FROM flito_bolsas_unicas_eventos WHERE bolsa_id = ${mia} AND accion = 'editar'`;
    expect(ev!.n).toBe(0);
  });

  it('reactivar vs alta que toma un concepto de la bolsa inactiva → 409 con solapes y la bolsa SIGUE inactiva', async () => {
    const cia = await nuevaCompania();
    const dormida = await bolsa(cia, 'Impuestos viejos', ['impuesto', 'logistica'], false);
    const rival = await rivalSinConfirmar(cia, 'Impuestos nuevos', ['impuesto']);
    const r = await enCarrera(() => request(app).post(`/api/flito/bolsas/bolsa/${dormida}/reactivar`).set('Authorization', auth)
      .send({ motivo: 'Vuelve a operar' }), rival);

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({
      codigo: 'concepto_en_otra_bolsa', datos: { solapes: [{ concepto: 'impuesto', bolsaId: rival.id, bolsaNombre: 'Impuestos nuevos' }] },
    });
    const [b] = await sql`SELECT activa, inactivada_en FROM flito_bolsas_unicas WHERE id = ${dormida}`;
    expect(b!.activa).toBe(false);
    expect(b!.inactivada_en).not.toBeNull();
    // La regla se cumple al final: «impuesto» activo en UNA sola bolsa, la rival.
    expect((await conceptosActivos(cia)).map((f) => [f.nombre, f.concepto])).toEqual([['Impuestos nuevos', 'impuesto']]);
  });
});
