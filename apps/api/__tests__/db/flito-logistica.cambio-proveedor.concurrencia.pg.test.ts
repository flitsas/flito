// Épica #15055 (David, 2026-12-15) — Cambiar el proveedor de una compañía y «Mandar a recoger» a la vez, con dos sesiones de
// PostgreSQL de verdad: nunca queda un documento en la OT del proveedor anterior con el proveedor nuevo como dueño.
//
// Las dos operaciones se cruzan en la fila de la compañía: el cambio la actualiza y el envío la toma `FOR SHARE` antes que
// los documentos. Una tercera sesión la bloquea antes, así que la primera operación queda esperando; cuando se ve su espera
// se lanza la segunda, y al ver las dos se suelta: PostgreSQL las atiende en orden de llegada.
//
// Dos sesiones solo se ven con datos confirmados: lo que se crea se borra en `afterAll`, y se comprueba. Se SALTA sin
// `TEST_DATABASE_URL`. Sin personas reales.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type postgres from 'postgres';
import type { LogisticaCtx } from '../../src/modules/flito-logistica/flito-logistica.base.js';

const URL = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const TOPE_MS = 8_000;
const SELLO = `${Date.now()}`.slice(-8);
const MARCA = `e15055p-${SELLO}`;
const ORG = `W${SELLO.slice(-4)}`;

describe.skipIf(!URL)('Épica #15055 — cambiar el proveedor y «Mandar a recoger» a la vez (PostgreSQL real, dos sesiones)', () => {
  let sql: postgres.Sql;
  let enviarRecogida: typeof import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js')['enviarRecogida'];
  let cerrarCliente: () => Promise<void>;
  let auth: string;
  let A: string;
  let B: string;
  let cia: number;
  const app = express();
  const usuarios: number[] = [];
  const tramites: string[] = [];
  const vehiculos: number[] = [];

  const ctx = (): LogisticaCtx => ({ userId: usuarios[0]!, username: 'op', role: 'admin', operaAjenas: false, alcance: { enlace: 'ninguno' } });

  /** La compañía vuelve a ser de A y estrena un trámite aprobado con su licencia pendiente, de A. */
  async function pendienteDeA(): Promise<{ t: string; d: string }> {
    await sql`UPDATE clients SET flito_proveedor_logistica_id = ${A} WHERE id = ${cia}`;
    const n = tramites.length;
    const [v] = await sql`INSERT INTO vehicles (plate) VALUES (${`W${SELLO.slice(-5)}${n}`}) RETURNING id`;
    vehiculos.push(v!.id as number);
    const [t] = await sql`INSERT INTO flito_tramites
        (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit, organismo_codigo, flit_estado, tipo_tramite, fecha_aprobacion)
      VALUES (${`${MARCA}-${n}`}, now(), ${v!.id}, ${cia}, '900', ${ORG}, 'Aprobado', 'Traspaso', now()) RETURNING id`;
    tramites.push(t!.id as string);
    const [d] = await sql`INSERT INTO flito_logistica_documentos (tramite_id, tipo, estado, organismo_codigo, compania_id, vehiculo_id, proveedor_logistica_id)
      VALUES (${t!.id}, 'licencia_transito', 'generado', ${ORG}, ${cia}, ${v!.id}, ${A}) RETURNING id`;
    return { t: t!.id as string, d: d!.id as string };
  }

  const enviarConA = (t: string) => enviarRecogida({
    documentos: [{ tramiteId: t, tipoDocumento: 'licencia_transito' }],
    asignaciones: [{ organismoCodigo: ORG, proveedorLogisticaId: A, mensajeroId: usuarios[1]! }],
  }, ctx());
  const pasarAB = async () => {
    const r = await request(app).patch(`/companias/${cia}`).set('Authorization', auth).send({ proveedorLogisticaId: B });
    return r.status;
  };

  /** Cuántas sesiones esperan, directa o indirectamente, a la que tiene la compañía. */
  async function esperarEnCola(pid: number, cuantas: number): Promise<void> {
    const limite = Date.now() + TOPE_MS;
    while (Date.now() < limite) {
      const [f] = await sql`WITH RECURSIVE cola(pid) AS (
          SELECT ${pid}::int
          UNION
          SELECT a.pid FROM pg_stat_activity a JOIN cola c ON c.pid = ANY (pg_blocking_pids(a.pid))
        ) SELECT count(*)::int - 1 AS n FROM cola`;
      if (f!.n >= cuantas) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`No se vieron ${cuantas} sesiones esperando la compañía: la carrera no se forzó`);
  }

  /** Las dos operaciones, en cola en ese orden tras un bloqueo ajeno de la compañía, y después sueltas. */
  async function enCola(primera: () => Promise<unknown>, segunda: () => Promise<unknown>) {
    const barrera = await sql.reserve();
    const enVuelo: Array<Promise<unknown>> = [];
    try {
      const [{ pid }] = await barrera`SELECT pg_backend_pid() AS pid` as unknown as [{ pid: number }];
      await barrera`BEGIN`;
      await barrera`SELECT id FROM clients WHERE id = ${cia} FOR UPDATE`;
      enVuelo.push(primera());
      enVuelo[0]!.catch(() => undefined); // la recoge `allSettled`; sin esto, un rechazo temprano sería «unhandled»
      await esperarEnCola(pid, 1);
      enVuelo.push(segunda());
      enVuelo[1]!.catch(() => undefined);
      await esperarEnCola(pid, 2);
    } finally {
      await barrera`COMMIT`;
      barrera.release();
      await Promise.allSettled(enVuelo);
    }
    return Promise.allSettled(enVuelo);
  }

  /** Cómo quedó: el dueño del documento, el proveedor de su OT (si va en una) y el de la compañía. */
  async function estado(d: string) {
    const [f] = await sql`SELECT d.proveedor_logistica_id AS dueno, c.flito_proveedor_logistica_id AS compania,
        (SELECT o.proveedor_logistica_id FROM flito_logistica_recogida_items i JOIN flito_logistica_recogida_ots o ON o.id = i.recogida_ot_id
          WHERE i.documento_id = d.id) AS ot
      FROM flito_logistica_documentos d JOIN clients c ON c.id = d.compania_id WHERE d.id = ${d}`;
    return { ...f } as { dueno: string; compania: string; ot: string | null };
  }

  beforeAll(async () => {
    const { default: abrir } = await import('postgres');
    sql = abrir(URL!, { max: 4, onnotice: () => {} });
    const { proveedorLogistica } = await import('../helpers/proveedor-padre.js');
    A = await proveedorLogistica(sql, { nombre: `${MARCA} A`, nit: `8${SELLO}` });
    B = await proveedorLogistica(sql, { nombre: `${MARCA} B`, nit: `9${SELLO}` });
    await sql`INSERT INTO permisos_roles (codigo, nombre, tipo_enlace, tipo_principal, es_sistema, activo)
      VALUES (${MARCA}, ${MARCA}, 'proveedor', 'interno', false, true)`;
    await sql`INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
      SELECT ${MARCA}, funcion_codigo FROM permisos_rol_funcion WHERE rol_codigo = 'mensajero'`;
    for (const [i, u] of [{ role: 'admin', prov: null }, { role: MARCA, prov: A }].entries()) {
      const [f] = await sql`INSERT INTO users (username, name, password_hash, role, active, flito_proveedor_id)
        VALUES (${`${MARCA}-${i}`}, ${`Usuario de prueba ${i}`}, 'x', ${u.role}, true, ${u.prov}) RETURNING id`;
      usuarios.push(f!.id as number);
    }
    await sql`INSERT INTO organismos_transito_config (codigo, alias, activo, logistica_en_ruta) VALUES (${ORG}, ${MARCA}, true, true)`;
    const [c] = await sql`INSERT INTO clients (name, document, flito_proveedor_logistica_id, logistica_autogestionable)
      VALUES (${MARCA}, ${`R${SELLO}`}, ${A}, false) RETURNING id`;
    cia = c!.id as number;

    ({ enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js'));
    const { default: rutas } = await import('../../src/modules/flito-parametrizacion/flito-parametrizacion.routes.js');
    app.use(express.json());
    app.use(rutas);
    const { testToken } = await import('../helpers/auth.js');
    auth = `Bearer ${await testToken({ sub: usuarios[0]!, role: 'admin', funciones: ['parametrizacion.companias.autogestion', 'parametrizacion.companias.editar'] })}`;
    const cliente = await import('../../src/db/client.js');
    cerrarCliente = () => (cliente.db as unknown as { $client: postgres.Sql }).$client.end();
  });

  afterAll(async () => {
    if (!sql) return;
    try {
      await sql.begin(async (tx) => {
        if (tramites.length) {
          const recogidas = (await tx`SELECT DISTINCT o.recogida_id AS id FROM flito_logistica_recogida_ots o
            WHERE o.organismo_codigo = ${ORG}`).map((f) => f.id as string);
          await tx`DELETE FROM flito_logistica_recogida_items WHERE tramite_id IN ${tx(tramites)}`;
          await tx`DELETE FROM flito_logistica_recogida_ots WHERE organismo_codigo = ${ORG}`;
          if (recogidas.length) await tx`DELETE FROM flito_logistica_recogidas WHERE id IN ${tx(recogidas)}`;
          await tx`DELETE FROM flito_logistica_documento_eventos
            WHERE documento_id IN (SELECT id FROM flito_logistica_documentos WHERE tramite_id IN ${tx(tramites)})`;
          await tx`DELETE FROM flito_logistica_documentos WHERE tramite_id IN ${tx(tramites)}`;
          await tx`DELETE FROM flito_tramites WHERE id IN ${tx(tramites)}`;
        }
        if (vehiculos.length) await tx`DELETE FROM vehicles WHERE id IN ${tx(vehiculos)}`;
        if (usuarios.length) {
          await tx`DELETE FROM flito_avisos_usuario WHERE usuario_id IN ${tx(usuarios)}`;
          await tx`DELETE FROM users WHERE id IN ${tx(usuarios)}`;
        }
        await tx`DELETE FROM clients WHERE name = ${MARCA}`;
        await tx`DELETE FROM organismos_transito_config WHERE codigo = ${ORG} AND alias = ${MARCA}`;
        await tx`DELETE FROM permisos_rol_funcion WHERE rol_codigo = ${MARCA}`;
        await tx`DELETE FROM permisos_roles WHERE codigo = ${MARCA}`;
        for (const p of [A, B].filter(Boolean)) {
          await tx`DELETE FROM flito_proveedores_logistica WHERE id = ${p}`;
          await tx`DELETE FROM flito_proveedores WHERE id = ${p}`;
        }
      });
      const [resto] = await sql`SELECT
        (SELECT count(*)::int FROM flito_tramites WHERE id_flit LIKE ${`${MARCA}%`}) AS tramites,
        (SELECT count(*)::int FROM clients WHERE name = ${MARCA}) AS companias,
        (SELECT count(*)::int FROM users WHERE username LIKE ${`${MARCA}%`}) AS usuarios,
        (SELECT count(*)::int FROM flito_proveedores WHERE nombre LIKE ${`${MARCA}%`}) AS proveedores,
        (SELECT count(*)::int FROM flito_logistica_recogida_ots WHERE organismo_codigo = ${ORG}) AS ots`;
      expect({ ...resto }).toEqual({ tramites: 0, companias: 0, usuarios: 0, proveedores: 0, ots: 0 });
    } finally {
      await cerrarCliente?.();
      await sql.end();
    }
  });

  it('el envío llega primero → el cambio se guarda y el documento sigue con A, en la OT de A', async () => {
    const { t, d } = await pendienteDeA();
    const [envio, cambio] = await enCola(() => enviarConA(t), pasarAB);
    expect(envio).toMatchObject({ status: 'fulfilled', value: { enviados: 1 } });
    expect(cambio).toEqual({ status: 'fulfilled', value: 200 });
    expect(await estado(d)).toEqual({ dueno: A, compania: B, ot: A });
  });

  it('el cambio llega primero → el documento pasa a B y el envío con el mensajero de A se rechaza sin crear nada', async () => {
    const { t, d } = await pendienteDeA();
    const [cambio, envio] = await enCola(pasarAB, () => enviarConA(t));
    expect(cambio).toEqual({ status: 'fulfilled', value: 200 });
    expect(envio).toMatchObject({ status: 'rejected', reason: { codigo: 'MENSAJERO_DE_OTRO_PROVEEDOR' } });
    expect(await estado(d)).toEqual({ dueno: B, compania: B, ot: null });
  });

  it('sin forzar el orden: o va en la OT de A y es de A, o no salió y es de B', async () => {
    for (let i = 0; i < 8; i += 1) {
      const { t, d } = await pendienteDeA();
      const ops = i % 2 ? [pasarAB(), enviarConA(t)] : [enviarConA(t), pasarAB()];
      const r = await Promise.allSettled(ops);
      expect(r[i % 2 ? 0 : 1]).toEqual({ status: 'fulfilled', value: 200 });
      expect([{ dueno: A, compania: B, ot: A }, { dueno: B, compania: B, ot: null }]).toContainEqual(await estado(d));
    }
  });
});
