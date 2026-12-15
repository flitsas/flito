// Épica #15055, B2 (ADR-0064) — «Quitar de la cuenta» y «Mandar a recoger» a la vez sobre el MISMO trámite, con dos
// sesiones de PostgreSQL de verdad: nunca queda un documento en recogida con su excepción de logística revocada.
//
// Cómo se fuerza el orden sin hooks. Las dos operaciones toman el candado del pool. Una tercera sesión lo toma antes, así
// que la primera operación queda esperando; cuando se ve su espera en `pg_locks` se lanza la segunda, y al ver las dos se
// suelta el candado: PostgreSQL lo concede en orden de llegada. Las dos ya leyeron que el trámite estaba en la cuenta, así
// que lo que se prueba es la comprobación que cada una repite con el candado tomado, no su lectura previa.
//
// Aquí no sirve la transacción con ROLLBACK de los demás `.pg.test.ts`: dos sesiones solo se ven con datos confirmados.
// Lo que se crea se borra en `afterAll`, y se comprueba. Se SALTA sin `TEST_DATABASE_URL`. Sin personas reales.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import type { LogisticaCtx } from '../../src/modules/flito-logistica/flito-logistica.base.js';

const URL = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/x') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const TOPE_MS = 8_000;
const SELLO = `${Date.now()}`.slice(-8);
const MARCA = `e15055c-${SELLO}`;
const ORG = `Y${SELLO.slice(-4)}`;

describe.skipIf(!URL)('Épica #15055 B2 — quitar y «Mandar a recoger» a la vez (PostgreSQL real, dos sesiones)', () => {
  let sql: postgres.Sql;
  let agregarACuenta: typeof import('../../src/modules/flito-logistica/flito-logistica-recogida.muro.js')['agregarACuenta'];
  let quitarDeCuenta: typeof import('../../src/modules/flito-logistica/flito-logistica-recogida.muro.js')['quitarDeCuenta'];
  let enviarRecogida: typeof import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js')['enviarRecogida'];
  let cerrarCliente: () => Promise<void>;
  let proveedor: string;
  let cia: number;
  const usuarios: number[] = [];
  const tramites: string[] = [];
  const vehiculos: number[] = [];

  const ctx = (): LogisticaCtx => ({ userId: usuarios[0]!, username: 'op', role: 'admin', operaAjenas: false, alcance: { enlace: 'ninguno' } });

  /** Un trámite aprobado de una compañía con la logística apagada, ya agregado a la cuenta. */
  async function agregado(): Promise<string> {
    const n = tramites.length;
    const placa = `C${SELLO.slice(-5)}${n}`;
    const [v] = await sql`INSERT INTO vehicles (plate) VALUES (${placa}) RETURNING id`;
    vehiculos.push(v!.id as number);
    const [t] = await sql`INSERT INTO flito_tramites
        (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit, organismo_codigo, flit_estado, tipo_tramite, fecha_aprobacion)
      VALUES (${`${MARCA}-${n}`}, now(), ${v!.id}, ${cia}, '900', ${ORG}, 'Aprobado', 'Traspaso', now()) RETURNING id`;
    const id = t!.id as string;
    tramites.push(id);
    expect((await agregarACuenta(placa, id, ctx())).resultado).toBe('agregada');
    return id;
  }

  const enviar = (t: string) => enviarRecogida({
    documentos: [{ tramiteId: t, tipoDocumento: 'licencia_transito' }],
    asignaciones: [{ organismoCodigo: ORG, proveedorLogisticaId: proveedor, mensajeroId: usuarios[1]! }],
  }, ctx());
  const quitar = (t: string) => quitarDeCuenta(t, ctx());

  /** Cuántas sesiones esperan el candado del pool (la clave de un argumento va partida en `classid` y `objid`). */
  async function esperarEnCola(cuantas: number): Promise<void> {
    const limite = Date.now() + TOPE_MS;
    while (Date.now() < limite) {
      const [f] = await sql`SELECT count(*)::int AS n FROM pg_locks
        WHERE locktype = 'advisory' AND NOT granted AND objsubid = 1
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND ((classid::bigint << 32) | objid::bigint) = hashtext('flito_logistica_recogida_pool')::bigint`;
      if (f!.n >= cuantas) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`No se vieron ${cuantas} sesiones esperando el candado del pool: la carrera no se forzó`);
  }

  /** Las dos operaciones, en cola en ese orden tras un candado ajeno, y después sueltas. */
  async function enCola(primera: () => Promise<unknown>, segunda: () => Promise<unknown>) {
    const barrera = await sql.reserve();
    const enVuelo: Array<Promise<unknown>> = [];
    try {
      await barrera`BEGIN`;
      await barrera`SELECT pg_advisory_xact_lock(hashtext('flito_logistica_recogida_pool'))`;
      enVuelo.push(primera());
      enVuelo[0]!.catch(() => undefined); // la recoge `allSettled`; sin esto, un rechazo temprano sería «unhandled»
      await esperarEnCola(1);
      enVuelo.push(segunda());
      enVuelo[1]!.catch(() => undefined);
      await esperarEnCola(2);
    } finally {
      await barrera`COMMIT`;
      barrera.release();
      await Promise.allSettled(enVuelo);
    }
    return Promise.allSettled(enVuelo);
  }

  /** Cómo quedó el trámite: si su excepción sigue viva y cuántos documentos suyos están en una OT. */
  async function estado(t: string) {
    const [f] = await sql`SELECT
      (SELECT count(*)::int FROM flito_excepciones_autogestion
        WHERE tramite_id = ${t} AND concepto = 'logistica' AND revocado_en IS NULL) AS vivas,
      (SELECT count(*)::int FROM flito_logistica_recogida_items WHERE tramite_id = ${t}) AS en_ot`;
    return { vivas: f!.vivas as number, enOt: f!.en_ot as number };
  }

  beforeAll(async () => {
    const { default: abrir } = await import('postgres');
    sql = abrir(URL!, { max: 4, onnotice: () => {} });
    const { proveedorLogistica } = await import('../helpers/proveedor-padre.js');
    proveedor = await proveedorLogistica(sql, { nombre: MARCA, nit: `9${SELLO}` });
    await sql`INSERT INTO permisos_roles (codigo, nombre, tipo_enlace, tipo_principal, es_sistema, activo)
      VALUES (${MARCA}, ${MARCA}, 'proveedor', 'interno', false, true)`;
    await sql`INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
      SELECT ${MARCA}, funcion_codigo FROM permisos_rol_funcion WHERE rol_codigo = 'mensajero'`;
    for (const [i, u] of [{ role: 'admin', prov: null }, { role: MARCA, prov: proveedor }].entries()) {
      const [f] = await sql`INSERT INTO users (username, name, password_hash, role, active, flito_proveedor_id)
        VALUES (${`${MARCA}-${i}`}, ${`Usuario de prueba ${i}`}, 'x', ${u.role}, true, ${u.prov}) RETURNING id`;
      usuarios.push(f!.id as number);
    }
    await sql`INSERT INTO organismos_transito_config (codigo, alias, activo, logistica_en_ruta) VALUES (${ORG}, ${MARCA}, true, true)`;
    const [c] = await sql`INSERT INTO clients (name, document, flito_proveedor_logistica_id, logistica_autogestionable)
      VALUES (${MARCA}, ${`R${SELLO}`}, ${proveedor}, true) RETURNING id`;
    cia = c!.id as number;

    ({ agregarACuenta, quitarDeCuenta } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.muro.js'));
    ({ enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js'));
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
          await tx`DELETE FROM flito_excepciones_autogestion WHERE tramite_id IN ${tx(tramites)}`;
          await tx`DELETE FROM audit_logs WHERE resource_id IN ${tx(tramites)}`;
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
        if (proveedor) {
          await tx`DELETE FROM flito_proveedores_logistica WHERE id = ${proveedor}`;
          await tx`DELETE FROM flito_proveedores WHERE id = ${proveedor}`;
        }
      });
      const [resto] = await sql`SELECT
        (SELECT count(*)::int FROM flito_tramites WHERE id_flit LIKE ${`${MARCA}%`}) AS tramites,
        (SELECT count(*)::int FROM clients WHERE name = ${MARCA}) AS companias,
        (SELECT count(*)::int FROM users WHERE username LIKE ${`${MARCA}%`}) AS usuarios,
        (SELECT count(*)::int FROM flito_proveedores WHERE nombre = ${MARCA}) AS proveedores,
        (SELECT count(*)::int FROM flito_logistica_recogida_ots WHERE organismo_codigo = ${ORG}) AS ots`;
      expect({ ...resto }).toEqual({ tramites: 0, companias: 0, usuarios: 0, proveedores: 0, ots: 0 });
    } finally {
      await cerrarCliente?.();
      await sql.end();
    }
  });

  it('el envío llega primero → quitar responde 409 EN_RECOGIDA y la excepción sigue viva', async () => {
    const t = await agregado();
    const [envio, quita] = await enCola(() => enviar(t), () => quitar(t));
    expect(envio).toMatchObject({ status: 'fulfilled', value: { enviados: 1 } });
    expect(quita).toMatchObject({ status: 'rejected', reason: { status: 409, codigo: 'EN_RECOGIDA' } });
    expect(await estado(t)).toEqual({ vivas: 1, enOt: 1 });
  });

  it('quitar llega primero → el envío responde 409 con `no_pendiente` y no crea nada', async () => {
    const t = await agregado();
    const [quita, envio] = await enCola(() => quitar(t), () => enviar(t));
    expect(quita).toMatchObject({ status: 'fulfilled', value: { fila: { tramiteId: t, enCuenta: { entra: false, motivo: 'logistica_apagada' } } } });
    expect(envio).toMatchObject({
      status: 'rejected',
      reason: { status: 409, codigo: 'DOCUMENTOS_NO_ENVIABLES', extra: { documentos: [{ tramiteId: t, tipoDocumento: 'licencia_transito', motivo: 'no_pendiente' }] } },
    });
    expect(await estado(t)).toEqual({ vivas: 0, enOt: 0 });
    const [d] = await sql`SELECT count(*)::int AS n FROM flito_logistica_documentos WHERE tramite_id = ${t}`;
    expect(d!.n).toBe(0);
  });

  it('sin forzar el orden, gana una de las dos y nunca las dos', async () => {
    for (let i = 0; i < 8; i += 1) {
      const t = await agregado();
      const ops = i % 2 ? [quitar(t), enviar(t)] : [enviar(t), quitar(t)];
      const r = await Promise.allSettled(ops);
      expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
      const { vivas, enOt } = await estado(t);
      expect([[1, 1], [0, 0]]).toContainEqual([vivas, enOt]);
    }
  });
});
