// Épica #15055, B3 (ADR-0065) — Viajes adicionales con causal y gestor contra PostgreSQL de verdad: lo que se guarda, la clave
// de idempotencia (R11, R20) y la carrera entre registrar un viaje y quitar el trámite de la cuenta (R22): nunca queda un
// trámite fuera de la cuenta con un viaje que nadie cobra.
//
// Cómo se fuerza el orden sin hooks. Registrar y quitar se cruzan en la fila de la compañía: la primera la toma `FOR SHARE` y
// la segunda `FOR NO KEY UPDATE`. Una tercera sesión la bloquea antes; cuando se ve esperando a la primera se lanza la
// segunda, y al ver las dos se suelta: PostgreSQL las atiende en orden de llegada.
//
// Dos sesiones solo se ven con datos confirmados: lo que se crea se borra en `afterAll`, y se comprueba. Se SALTA sin
// `TEST_DATABASE_URL`. Sin personas reales.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type postgres from 'postgres';
import type { LogisticaCtx } from '../../src/modules/flito-logistica/flito-logistica.base.js';
import type { EntradaViaje } from '../../src/modules/flito-logistica/flito-logistica-viajes.service.js';

const URL = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const TOPE_MS = 8_000;
const SELLO = `${Date.now()}`.slice(-8);
const MARCA = `e15055v-${SELLO}`;
const ORG = `V${SELLO.slice(-4)}`;

describe.skipIf(!URL)('Épica #15055 B3 — viajes adicionales con causal y gestor (PostgreSQL real)', () => {
  let sql: postgres.Sql;
  let viajes: typeof import('../../src/modules/flito-logistica/flito-logistica-viajes.service.js');
  let muro: typeof import('../../src/modules/flito-logistica/flito-logistica-recogida.muro.js');
  let revocar: typeof import('../../src/modules/flito-excepciones/flito-excepciones.service.js')['revocar'];
  let cerrarCliente: () => Promise<void>;
  let usuario: number;
  let activo: string;
  let inactivo: string;
  /** Compañías: con la logística apagada, encendida, y encendida sin proveedor. */
  const cias = { apagada: 0, encendida: 0, sinProveedor: 0 };
  const causales = { normal: '', conTexto: '', soloLlegada: '', inactiva: '' };
  const tramites: string[] = [];
  const vehiculos: number[] = [];
  const documentos: string[] = [];

  const ctx = (): LogisticaCtx => ({ userId: usuario, username: 'op', role: 'admin', operaAjenas: false, alcance: { enlace: 'ninguno' } });
  const manual = (o: Partial<EntradaViaje> = {}): EntradaViaje =>
    ({ modo: 'manual', valor: 30000, motivoId: causales.normal, gestor: 'proveedor', proveedorId: activo, ...o }) as EntradaViaje;

  async function tramite(cia: number, flitEstado = 'Aprobado'): Promise<{ id: string; placa: string }> {
    const n = tramites.length;
    const placa = `V${SELLO.slice(-5)}${n}`;
    const [v] = await sql`INSERT INTO vehicles (plate) VALUES (${placa}) RETURNING id`;
    vehiculos.push(v!.id as number);
    const [t] = await sql`INSERT INTO flito_tramites
        (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit, organismo_codigo, flit_estado, tipo_tramite, fecha_aprobacion)
      VALUES (${`${MARCA}-${n}`}, now(), ${v!.id}, ${cia}, '900', ${ORG}, ${flitEstado}, 'Traspaso', now()) RETURNING id`;
    tramites.push(t!.id as string);
    return { id: t!.id as string, placa };
  }
  /** Un trámite de la compañía apagada, ya agregado a la cuenta. */
  async function agregado(): Promise<string> {
    const { id, placa } = await tramite(cias.apagada);
    expect((await muro.agregarACuenta(placa, id, ctx())).resultado).toBe('agregada');
    return id;
  }
  const filas = async (t: string) => (await sql`SELECT numero, valor, motivo, motivo_id, motivo_detalle, gestor, proveedor_logistica_id, transportadora, registrado_por_id
    FROM flito_tramite_viajes_logistica WHERE tramite_id = ${t} ORDER BY numero`).map((f) => ({ ...f }));
  const codigo = async (p: Promise<unknown>): Promise<unknown> => p.then(() => 'sin error', (e: { codigo?: string }) => e.codigo ?? e);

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
  /** Las dos operaciones, en cola en ese orden tras un bloqueo ajeno de la compañía apagada, y después sueltas. */
  async function enCola(primera: () => Promise<unknown>, segunda: () => Promise<unknown>) {
    const barrera = await sql.reserve();
    const enVuelo: Array<Promise<unknown>> = [];
    try {
      const [{ pid }] = await barrera`SELECT pg_backend_pid() AS pid` as unknown as [{ pid: number }];
      await barrera`BEGIN`;
      await barrera`SELECT id FROM clients WHERE id = ${cias.apagada} FOR UPDATE`;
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
  /** Si el trámite sigue en la cuenta y cuántos viajes tiene. */
  async function estado(t: string) {
    const [f] = await sql`SELECT
      (SELECT count(*)::int FROM flito_excepciones_autogestion WHERE tramite_id = ${t} AND concepto = 'logistica' AND revocado_en IS NULL) AS vivas,
      (SELECT count(*)::int FROM flito_tramite_viajes_logistica WHERE tramite_id = ${t}) AS viajes`;
    return { ...f } as { vivas: number; viajes: number };
  }

  beforeAll(async () => {
    const { default: abrir } = await import('postgres');
    sql = abrir(URL!, { max: 4, onnotice: () => {} });
    const { proveedorLogistica } = await import('../helpers/proveedor-padre.js');
    activo = await proveedorLogistica(sql, { nombre: `${MARCA} activo`, nit: `8${SELLO}` });
    inactivo = await proveedorLogistica(sql, { nombre: `${MARCA} inactivo`, nit: `9${SELLO}` });
    await sql`UPDATE flito_proveedores SET activo = false WHERE id = ${inactivo}`;
    const [u] = await sql`INSERT INTO users (username, name, password_hash, role, active)
      VALUES (${MARCA}, 'Operadora de prueba', 'x', 'admin', true) RETURNING id`;
    usuario = u!.id as number;
    await sql`INSERT INTO organismos_transito_config (codigo, alias, activo, logistica_en_ruta) VALUES (${ORG}, ${MARCA}, true, true)`;
    for (const [clave, prov, auto] of [['apagada', activo, true], ['encendida', activo, false], ['sinProveedor', null, false]] as const) {
      const [c] = await sql`INSERT INTO clients (name, document, flito_proveedor_logistica_id, logistica_autogestionable)
        VALUES (${MARCA}, ${`${clave.slice(0, 1)}${SELLO}`}, ${prov}, ${auto}) RETURNING id`;
      cias[clave] = c!.id as number;
    }
    for (const [clave, llegada, adicional, detalle, vivo] of [
      ['normal', false, true, false, true], ['conTexto', false, true, true, true], ['soloLlegada', true, false, false, true], ['inactiva', false, true, false, false],
    ] as const) {
      const [m] = await sql`INSERT INTO flito_logistica_motivos_llegada (nombre, activo, orden, usa_en_llegada, usa_en_viaje_adicional, exige_detalle, creado_por_id)
        VALUES (${`${MARCA} ${clave}`}, ${vivo}, 900, ${llegada}, ${adicional}, ${detalle}, ${usuario}) RETURNING id`;
      causales[clave] = m!.id as string;
    }
    viajes = await import('../../src/modules/flito-logistica/flito-logistica-viajes.service.js');
    muro = await import('../../src/modules/flito-logistica/flito-logistica-recogida.muro.js');
    ({ revocar } = await import('../../src/modules/flito-excepciones/flito-excepciones.service.js'));
    const cliente = await import('../../src/db/client.js');
    cerrarCliente = () => (cliente.db as unknown as { $client: postgres.Sql }).$client.end();
  });

  afterAll(async () => {
    if (!sql) return;
    try {
      await sql.begin(async (tx) => {
        if (tramites.length) {
          await tx`DELETE FROM flito_tramite_viajes_logistica WHERE tramite_id IN ${tx(tramites)}`;
          await tx`DELETE FROM flito_excepciones_autogestion WHERE tramite_id IN ${tx(tramites)}`;
          await tx`DELETE FROM audit_logs WHERE resource_id IN ${tx(tramites)}`;
        }
        if (documentos.length) {
          const viejos = (await tx`SELECT DISTINCT traslado_id AS id FROM flito_logistica_traslado_lts WHERE documento_id IN ${tx(documentos)}`).map((f) => f.id as string);
          await tx`DELETE FROM flito_logistica_traslado_lts WHERE documento_id IN ${tx(documentos)}`;
          if (viejos.length) await tx`DELETE FROM flito_logistica_traslados WHERE id IN ${tx(viejos)}`;
          await tx`DELETE FROM flito_logistica_documentos WHERE id IN ${tx(documentos)}`;
        }
        if (tramites.length) await tx`DELETE FROM flito_tramites WHERE id IN ${tx(tramites)}`;
        if (vehiculos.length) await tx`DELETE FROM vehicles WHERE id IN ${tx(vehiculos)}`;
        await tx`DELETE FROM organismos_transito_config WHERE codigo = ${ORG} AND alias = ${MARCA}`;
        await tx`DELETE FROM flito_logistica_idempotencia WHERE idempotency_key LIKE ${`%${MARCA}%`}`;
        await tx`DELETE FROM flito_logistica_motivos_llegada WHERE nombre LIKE ${`${MARCA}%`}`;
        await tx`DELETE FROM clients WHERE name = ${MARCA}`;
        await tx`DELETE FROM users WHERE username = ${MARCA}`;
        for (const p of [activo, inactivo].filter(Boolean)) {
          await tx`DELETE FROM flito_proveedores_logistica WHERE id = ${p}`;
          await tx`DELETE FROM flito_proveedores WHERE id = ${p}`;
        }
      });
      const [resto] = await sql`SELECT
        (SELECT count(*)::int FROM flito_tramites WHERE id_flit LIKE ${`${MARCA}%`}) AS tramites,
        (SELECT count(*)::int FROM clients WHERE name = ${MARCA}) AS companias,
        (SELECT count(*)::int FROM users WHERE username = ${MARCA}) AS usuarios,
        (SELECT count(*)::int FROM organismos_transito_config WHERE codigo = ${ORG}) AS organismos,
        (SELECT count(*)::int FROM flito_proveedores WHERE nombre LIKE ${`${MARCA}%`}) AS proveedores,
        (SELECT count(*)::int FROM flito_logistica_motivos_llegada WHERE nombre LIKE ${`${MARCA}%`}) AS causales,
        (SELECT count(*)::int FROM flito_logistica_idempotencia WHERE idempotency_key LIKE ${`%${MARCA}%`}) AS claves`;
      expect({ ...resto }).toEqual({ tramites: 0, companias: 0, usuarios: 0, organismos: 0, proveedores: 0, causales: 0, claves: 0 });
    } finally {
      await cerrarCliente?.();
      await sql.end();
    }
  });

  describe('registrar y leer', () => {
    it('del proveedor y de un tercero: lo guardado y lo leído, con los nombres; `motivo` queda en NULL', async () => {
      const { id } = await tramite(cias.encendida);
      const uno = await viajes.registrar(id, manual(), usuario);
      const dos = await viajes.registrar(id, manual({ gestor: 'tercero', transportadora: 'Envíos de prueba', proveedorId: undefined, motivoId: causales.conTexto, motivoDetalle: 'Sello nuevo' } as never), usuario);
      const comun = { motivo: null, registrado_por_id: usuario, valor: '30000.00' };
      expect(await filas(id)).toEqual([
        { ...comun, numero: 2, motivo_id: causales.normal, motivo_detalle: null, gestor: 'proveedor', proveedor_logistica_id: activo, transportadora: null },
        { ...comun, numero: 3, motivo_id: causales.conTexto, motivo_detalle: 'Sello nuevo', gestor: 'tercero', proveedor_logistica_id: null, transportadora: 'Envíos de prueba' },
      ]);
      const lista = await viajes.listar(id);
      expect(lista.items).toEqual([uno.viaje, dos.viaje]);
      expect(lista.items.map((v) => [v.motivoNombre, v.proveedorNombre, v.registradoPorNombre])).toEqual([
        [`${MARCA} normal`, `${MARCA} activo`, 'Operadora de prueba'], [`${MARCA} conTexto`, null, 'Operadora de prueba'],
      ]);
      expect(lista).toMatchObject({ totalViajes: 3, totalAdicionales: 60000, proveedorSugerido: { id: activo, nombre: `${MARCA} activo` }, envioExterno: null });
    });

    it('R28: un viaje de antes de B3 conserva su causal y queda sin gestor, al lado de uno nuevo', async () => {
      const { id } = await tramite(cias.encendida);
      await sql`INSERT INTO flito_tramite_viajes_logistica (tramite_id, numero, modo, valor, motivo, registrado_por_id)
        VALUES (${id}, 2, 'manual', 12000, 'segunda_entrega', ${usuario})`;
      await viajes.registrar(id, manual(), usuario);
      expect((await viajes.listar(id)).items.map((v) => [v.numero, v.motivoId, v.motivoNombre, v.gestor])).toEqual([
        [2, null, 'Segunda entrega', null], [3, causales.normal, `${MARCA} normal`, 'proveedor'],
      ]);
    });

    it('R5–R7: la causal y el proveedor se comprueban en la base; nada de eso deja fila', async () => {
      const { id } = await tramite(cias.encendida);
      for (const motivoId of [causales.inactiva, causales.soloLlegada, '15055000-0000-4000-8000-000000000000']) {
        expect(await codigo(viajes.registrar(id, manual({ motivoId }), usuario))).toBe('CAUSAL_NO_DISPONIBLE');
      }
      const [sistema] = await sql`SELECT id FROM flito_logistica_motivos_llegada WHERE clave IS NOT NULL LIMIT 1`;
      expect(await codigo(viajes.registrar(id, manual({ motivoId: sistema!.id }), usuario))).toBe('CAUSAL_NO_DISPONIBLE');
      expect(await codigo(viajes.registrar(id, manual({ motivoId: causales.conTexto }), usuario))).toBe('CAUSAL_REQUERIDA');
      expect(await codigo(viajes.registrar(id, manual({ proveedorId: inactivo } as never), usuario))).toBe('PROVEEDOR_NO_DISPONIBLE');
      expect(await filas(id)).toEqual([]);
    });

    it('R12: avisa del envío por paquetería ya cobrado, el más reciente; uno anulado o que no cobra no cuenta', async () => {
      const { id } = await tramite(cias.encendida);
      const [d] = await sql`INSERT INTO flito_logistica_documentos (tramite_id, vehiculo_id, tipo, estado, organismo_codigo, compania_id, proveedor_logistica_id)
        VALUES (${id}, ${vehiculos.at(-1)!}, 'licencia_transito', 'entregado', ${ORG}, ${cias.encendida}, ${activo}) RETURNING id`;
      documentos.push(d!.id as string);
      const envio = async (estadoLinea: string, precio: number) => {
        const [t] = await sql`INSERT INTO flito_logistica_traslados (compania_id, destino, origen, estado, medio, transportadora, guia, costo)
          VALUES (${cias.encendida}, 'cliente', 'flit', ${estadoLinea}, 'paqueteria', 'Envíos de prueba', 'G-1', ${precio}) RETURNING id`;
        await sql`INSERT INTO flito_logistica_traslado_lts (traslado_id, destino, documento_id, estado, concepto_precio, precio)
          VALUES (${t!.id}, 'cliente', ${d!.id}, ${estadoLinea}, 'costo_externo', ${precio})`;
      };
      await envio('anulado', 9000);
      expect((await viajes.listar(id)).envioExterno).toBeNull();
      await envio('entregado', 0);
      expect((await viajes.listar(id)).envioExterno).toBeNull();
      await sql`UPDATE flito_logistica_traslado_lts SET precio = 18500.5 WHERE documento_id = ${d!.id} AND estado = 'entregado'`;
      expect((await viajes.listar(id)).envioExterno).toEqual({ medio: 'paqueteria', transportadora: 'Envíos de prueba', valor: 18500.5 });
    });
  });

  describe('masivo', () => {
    const COMUN = () => ({ motivoId: causales.normal, gestor: 'proveedor_de_la_compania' }) as const;

    it('R15, R17 y R21: Entregado entra con el proveedor de su compañía; anulado, en proceso y retenido no; sin proveedor se rechaza', async () => {
      const entregado = await tramite(cias.encendida, 'Entregado');
      const [anulado, enProceso, retenido] = [await tramite(cias.encendida), await tramite(cias.encendida, 'En proceso'), await tramite(cias.encendida)];
      await sql`UPDATE flito_tramites SET estado = 'anulado' WHERE id = ${anulado.id}`;
      await sql`UPDATE flito_tramites SET retenido = true WHERE id = ${retenido.id}`;
      const sinProveedor = await tramite(cias.sinProveedor);
      const r = await viajes.registrarMasivo([entregado, anulado, enProceso, retenido, sinProveedor].map(({ placa }) => ({ placa, valor: 100 })), COMUN(), usuario);
      expect(r.creados).toMatchObject([{ placa: entregado.placa, tramiteId: entregado.id, envioExterno: false, viaje: { valor: 100, proveedorId: activo } }]);
      expect(r.rechazados.map((x) => [x.placa, x.codigo])).toEqual([
        [anulado.placa, 'NO_ENCONTRADO'], [enProceso.placa, 'NO_ENCONTRADO'], [retenido.placa, 'NO_ENCONTRADO'], [sinProveedor.placa, 'SIN_PROVEEDOR'],
      ]);
      expect(await filas(sinProveedor.id)).toEqual([]);
    });

    it('R20: un reintento con la misma clave no repite lo creado, ni aunque ese trámite ya no sea elegible; otra clave sí crea', async () => {
      const [a, b] = [await tramite(cias.encendida), await tramite(cias.encendida)];
      const clave = `viajes-masivo:${usuario}:${MARCA}`;
      const items = (...ts: { placa: string }[]) => ts.map(({ placa }) => ({ placa, valor: 100 }));
      const auditados: string[] = [];
      const alCrear = async (c: { idFlit: string }) => { auditados.push(c.idFlit); };
      // El primer intento solo alcanzó la primera placa.
      const primero = await viajes.registrarMasivo(items(a), COMUN(), usuario, { clave, alCrear });
      await sql`UPDATE clients SET logistica_autogestionable = true WHERE id = ${cias.encendida}`;
      const reintento = await viajes.registrarMasivo(items(a), COMUN(), usuario, { clave, alCrear });
      await sql`UPDATE clients SET logistica_autogestionable = false WHERE id = ${cias.encendida}`;
      expect(reintento).toEqual(primero);
      const completo = await viajes.registrarMasivo(items(a, b), COMUN(), usuario, { clave, alCrear });
      expect(completo.creados.map((c) => c.tramiteId)).toEqual([a.id, b.id]);
      expect([(await filas(a.id)).length, (await filas(b.id)).length]).toEqual([1, 1]);
      expect(auditados).toHaveLength(2);
      await viajes.registrarMasivo(items(a), COMUN(), usuario, { clave: `${clave}-2`, alCrear });
      expect(await filas(a.id)).toHaveLength(2);
    });
  });

  describe('R11 — dos envíos a la vez con la misma clave', () => {
    it('crean un solo viaje y los dos reciben el mismo; otra clave crea otro', async () => {
      for (let i = 0; i < 5; i += 1) {
        const { id } = await tramite(cias.encendida);
        const clave = `viaje:${usuario}:${id}:${MARCA}`;
        const r = await Promise.all([1, 2, 3].map(() => viajes.registrar(id, manual(), usuario, clave)));
        expect(await filas(id)).toHaveLength(1);
        expect(r.filter((x) => !x.replica)).toHaveLength(1);
        expect(r[1]!.viaje).toEqual(r[0]!.viaje);
        expect(r[2]!.viaje).toEqual(r[0]!.viaje);
        await viajes.registrar(id, manual(), usuario, `${clave}-2`);
        expect((await filas(id)).map((f) => f.numero)).toEqual([2, 3]);
      }
    });
  });

  describe('R22 — con viajes adicionales no se quita de la cuenta', () => {
    it('ni desde el muro ni desde Trámites, con el mismo mensaje; sin el viaje, sí', async () => {
      const t = await agregado();
      const { viaje } = await viajes.registrar(t, manual(), usuario);
      const error = 'No se puede quitar: el trámite tiene viajes adicionales. Quítelos primero en el detalle del trámite';
      await expect(muro.quitarDeCuenta(t, ctx())).rejects.toMatchObject({ status: 409, codigo: 'CON_VIAJES_ADICIONALES', message: error });
      await expect(revocar(t, 'logistica', 'Ya no hace falta', ctx())).rejects.toMatchObject({ status: 409, codigo: 'CON_VIAJES_ADICIONALES', message: error });
      expect(await estado(t)).toEqual({ vivas: 1, viajes: 1 });
      await viajes.quitar(t, viaje.id);
      await muro.quitarDeCuenta(t, ctx());
      expect(await estado(t)).toEqual({ vivas: 0, viajes: 0 });
    });

    it('registrar llega primero → quitar responde 409 y el viaje queda en la cuenta', async () => {
      const t = await agregado();
      const [registro, quita] = await enCola(() => viajes.registrar(t, manual(), usuario), () => muro.quitarDeCuenta(t, ctx()));
      expect(registro).toMatchObject({ status: 'fulfilled', value: { viaje: { numero: 2 } } });
      expect(quita).toMatchObject({ status: 'rejected', reason: { codigo: 'CON_VIAJES_ADICIONALES' } });
      expect(await estado(t)).toEqual({ vivas: 1, viajes: 1 });
    });

    it('quitar llega primero → registrar responde 409 LOGISTICA_AUTOGESTIONADA y no crea el viaje', async () => {
      const t = await agregado();
      const [quita, registro] = await enCola(() => muro.quitarDeCuenta(t, ctx()), () => viajes.registrar(t, manual(), usuario));
      expect(quita).toMatchObject({ status: 'fulfilled' });
      expect(registro).toMatchObject({ status: 'rejected', reason: { codigo: 'LOGISTICA_AUTOGESTIONADA' } });
      expect(await estado(t)).toEqual({ vivas: 0, viajes: 0 });
    });

    it('sin forzar el orden, gana una de las dos: nunca un viaje en un trámite fuera de la cuenta', async () => {
      for (let i = 0; i < 8; i += 1) {
        const t = await agregado();
        const ops = [() => viajes.registrar(t, manual(), usuario), () => muro.quitarDeCuenta(t, ctx())];
        const r = await Promise.allSettled((i % 2 ? ops.reverse() : ops).map((f) => f() as Promise<unknown>));
        expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
        const { vivas, viajes: n } = await estado(t);
        expect([[1, 1], [0, 0]]).toContainEqual([vivas, n]);
      }
    });
  });
});
