// Épica #15021 (ADR-0062 a.5; diseño §3.6, §3.6.1 y §11) — «Mandar a recoger» contra PostgreSQL de verdad, dentro de una
// transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL).
//   · Control de proveedor (regla de las 17:40): ningún documento sale con un mensajero que no es del proveedor VIGENTE
//     de su compañía; el servidor revalida todo y alinea el proveedor estampado.
//   · Estado, atomicidad y P-A: todo o nada, orden de los errores del contrato, OT nuevas en cada envío, número del día
//     e `Idempotency-Key`.
import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { AsignacionOtCuerpo, LlaveDocumento } from '@operaciones/shared-types';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));

const {
  HAY_BASE, conMundo, conteos, ctxDe, documento, lt, organismo, parametros, placa, rechazo, sello, tramite,
} = await import('../helpers/recogida-mundo.js');
const { db } = await import('../../src/db/client.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { devolverDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.devolucion.js');
const { aplicarAccionDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.acciones.js');
const { clasificarLlaves, poolHoy } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { testToken } = await import('../helpers/auth.js');
const { conAlcance } = await import('../helpers/frontera.js');
const { default: recogidaRoutes } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.routes.js');

const asig = (organismoCodigo: string, proveedorLogisticaId: string, mensajeroId: number): AsignacionOtCuerpo =>
  ({ organismoCodigo, proveedorLogisticaId, mensajeroId });
const enviar = (m: MundoRecogida, documentos: LlaveDocumento[], asignaciones: AsignacionOtCuerpo[]) =>
  enviarRecogida({ documentos, asignaciones }, ctxDe(m));
const clave = (l: LlaveDocumento) => `${l.tramiteId}|${l.tipoDocumento}`;
const detalle = (e: { extra?: unknown }) => (e.extra as { documentos: Array<Record<string, unknown>> }).documentos;

async function situaciones(llaves: LlaveDocumento[]) {
  const pool = await clasificarLlaves(db, llaves);
  return llaves.map((l) => pool.get(clave(l))?.situacion ?? null);
}

/** Ítems de una recogida, con el estado y el proveedor de su documento. */
async function itemsDe(m: MundoRecogida, recogidaId: string) {
  const filas = await m.tx`SELECT i.tramite_id, i.tipo_documento, i.origen, i.estado, i.agregado_por_id, o.organismo_codigo,
      o.mensajero_id, d.estado AS doc_estado, d.proveedor_logistica_id AS doc_proveedor
    FROM flito_logistica_recogida_items i
    JOIN flito_logistica_recogida_ots o ON o.id = i.recogida_ot_id
    JOIN flito_logistica_documentos d ON d.id = i.documento_id
    WHERE o.recogida_id = ${recogidaId}`;
  return filas.map((f) => ({ ...f })).sort((a, b) => `${a.tramite_id}|${a.tipo_documento}`.localeCompare(`${b.tramite_id}|${b.tipo_documento}`));
}

describe.skipIf(!HAY_BASE)('Épica #15021 — envío: control de proveedor (regla de las 17:40)', () => {
  it('lote de un solo proveedor con el mensajero del lote → 201: una OT por organismo, un ítem y un evento por documento', async () => {
    await conMundo(async (m) => {
      await parametros(m); // la placa de t1 viaja como «solicitada» (ADR-0063 §Reglas 2): no es de `D`
      const org2 = await organismo(m.tx, true);
      const t1 = await tramite(m, { tipoTramite: 'Traspaso' });
      const t2 = await tramite(m, { org: org2, tipoTramite: 'Radicación de cuenta' });
      // Duplicados: se quitan en el servidor.
      const r = await enviar(m, [lt(t1), placa(t1), lt(t2), lt(t1)], [asig(m.orgRuta, m.A, m.mensajeroA), asig(org2, m.A, m.mensajeroA)]);

      expect(r.enviados).toBe(3);
      expect(r.ots.map((o) => [o.organismoCodigo, o.proveedor.id, o.mensajero.id, o.estado, o.cifras.esperados, o.version, o.recogidaNumero]).sort())
        .toEqual([[m.orgRuta, m.A, m.mensajeroA, 'enviada', 2, 0, r.numero], [org2, m.A, m.mensajeroA, 'enviada', 1, 0, r.numero]].sort());
      const esperados = [
        { tramite_id: t1, tipo_documento: 'licencia_transito', organismo_codigo: m.orgRuta },
        { tramite_id: t1, tipo_documento: 'placa', organismo_codigo: m.orgRuta },
        { tramite_id: t2, tipo_documento: 'licencia_transito', organismo_codigo: org2 },
      ].map((x) => ({ ...x, origen: 'envio', estado: 'esperado', agregado_por_id: m.operador, mensajero_id: m.mensajeroA, doc_estado: 'generado', doc_proveedor: m.A }))
        .sort((a, b) => `${a.tramite_id}|${a.tipo_documento}`.localeCompare(`${b.tramite_id}|${b.tipo_documento}`));
      expect(await itemsDe(m, r.recogidaId)).toEqual(esperados);
      const [rec] = await m.tx`SELECT estado, documentos, enviada_por_id, enviada_en FROM flito_logistica_recogidas WHERE id = ${r.recogidaId}`;
      expect({ ...rec, enviada_en: undefined }).toEqual({ estado: 'enviada', documentos: 3, enviada_por_id: m.operador, enviada_en: undefined });
      expect(new Date(rec!.enviada_en as string).toISOString()).toBe(r.enviadaEn);
      const eventos = await m.tx`SELECT e.tipo, e.estado_anterior, e.estado_nuevo, e.payload->>'recogidaId' AS recogida FROM flito_logistica_documento_eventos e
        JOIN flito_logistica_documentos d ON d.id = e.documento_id WHERE d.tramite_id IN (${t1}, ${t2})`;
      expect(eventos.map((e) => ({ ...e }))).toEqual(Array(3).fill({ tipo: 'enviado_a_ot', estado_anterior: 'generado', estado_nuevo: 'generado', recogida: r.recogidaId }));
    });
  });

  it('documento de una compañía de otro proveedor con el mensajero del lote → 422 con SOLO sus ids y sin crear nada; con un mensajero de su proveedor → 201 con dos OT', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const a1 = await tramite(m); const a2 = await tramite(m);
      const b1 = await tramite(m, { cia: m.ciaB }); const b2 = await tramite(m, { cia: m.ciaB });
      const docs = [lt(a1), lt(b1), lt(a2), lt(b2)];
      const antes = await conteos(m);

      const e = await rechazo(enviar(m, docs, [asig(m.orgRuta, m.A, m.mensajeroA), asig(m.orgRuta, m.B, m.mensajeroA)]));
      expect([e.status, e.codigo]).toEqual([422, 'MENSAJERO_DE_OTRO_PROVEEDOR']);
      expect(detalle(e)).toEqual([{ ...lt(b1), proveedorLogisticaId: m.B }, { ...lt(b2), proveedorLogisticaId: m.B }]);
      expect(detalle(e).every((d) => Object.keys(d).sort().join() === 'proveedorLogisticaId,tipoDocumento,tramiteId')).toBe(true);
      expect(await conteos(m)).toEqual(antes);
      expect(await situaciones(docs)).toEqual(Array(4).fill('por_enviar'));

      const r = await enviar(m, docs, [asig(m.orgRuta, m.A, m.mensajeroA), asig(m.orgRuta, m.B, m.mensajeroB)]);
      expect(r.ots.map((o) => [o.proveedor.id, o.mensajero.id, o.cifras.esperados]).sort())
        .toEqual([[m.A, m.mensajeroA, 2], [m.B, m.mensajeroB, 2]].sort());
    });
  });

  it('la misma petición sin los documentos en conflicto (deseleccionados) → 201: esos siguen por enviar, sin documento, exclusión ni bitácora', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const a1 = await tramite(m);
      const b1 = await tramite(m, { cia: m.ciaB });
      const r = await enviar(m, [lt(a1)], [asig(m.orgRuta, m.A, m.mensajeroA), asig(m.orgRuta, m.B, m.mensajeroA)]);
      // La asignación de un par sin documentos en el envío se ignora: una sola OT.
      expect([r.enviados, r.ots.length]).toEqual([1, 1]);
      expect(await situaciones([lt(a1), lt(b1)])).toEqual(['en_ot', 'por_enviar']);
      const [huella] = await m.tx`SELECT
          (SELECT count(*)::int FROM flito_logistica_documentos WHERE tramite_id = ${b1}) AS documentos,
          (SELECT count(*)::int FROM flito_logistica_recogida_exclusiones e JOIN flito_logistica_documentos d ON d.id = e.documento_id WHERE d.tramite_id = ${b1}) AS exclusiones`;
      expect({ ...huella }).toEqual({ documentos: 0, exclusiones: 0 });
    });
  });

  it('par con documentos y sin asignación (petición armada a mano) → 422; mensajero de FLITO, sin proveedor → 422', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const org2 = await organismo(m.tx, true);
      const t = await tramite(m);
      const antes = await conteos(m);
      const sinAsignacion = await rechazo(enviar(m, [lt(t)], [asig(org2, m.A, m.mensajeroA)]));
      const deFlito = await rechazo(enviar(m, [lt(t)], [asig(m.orgRuta, m.A, m.mensajeroFlito)]));
      for (const e of [sinAsignacion, deFlito]) {
        expect([e.status, e.codigo, detalle(e)]).toEqual([422, 'MENSAJERO_DE_OTRO_PROVEEDOR', [{ ...lt(t), proveedorLogisticaId: m.A }]]);
      }
      expect(await conteos(m)).toEqual(antes);
    });
  });

  it('la compañía cambia de proveedor entre la lectura y el envío → 422 con el proveedor nuevo; con su mensajero, el estampado viejo queda alineado', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const d = await documento(m, t, { proveedor: m.A });
      await m.tx`UPDATE clients SET flito_proveedor_logistica_id = ${m.B} WHERE id = ${m.ciaA}`;

      const e = await rechazo(enviar(m, [lt(t)], [asig(m.orgRuta, m.A, m.mensajeroA)]));
      expect([e.status, e.codigo, detalle(e)]).toEqual([422, 'MENSAJERO_DE_OTRO_PROVEEDOR', [{ ...lt(t), proveedorLogisticaId: m.B }]]);
      expect((await m.tx`SELECT proveedor_logistica_id AS p FROM flito_logistica_documentos WHERE id = ${d}`)[0]!.p).toBe(m.A);

      const r = await enviar(m, [lt(t)], [asig(m.orgRuta, m.B, m.mensajeroB)]);
      expect(r.ots.map((o) => o.proveedor.id)).toEqual([m.B]);
      expect((await m.tx`SELECT proveedor_logistica_id AS p FROM flito_logistica_documentos WHERE id = ${d}`)[0]!.p).toBe(m.B);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — envío: estado, atomicidad y P-A', () => {
  it('409 `DOCUMENTOS_NO_ENVIABLES` con el motivo de cada documento (en OT, excluido, fuera de ruta, bloqueado, sin datos, no pendiente) y no se crea nada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const ok = await tramite(m);
      const enOt = await tramite(m);
      const correo = await tramite(m);
      const fuera = await tramite(m, { org: m.orgFuera });
      const sinProv = await tramite(m, { cia: m.ciaSinProveedor });
      const sinOrg = await tramite(m, { org: null });
      const recogido = await tramite(m);
      await documento(m, recogido, { estado: 'recogido' });
      await enviar(m, [lt(enOt)], [asig(m.orgRuta, m.A, m.mensajeroA)]);
      await aplicarAccionDocumentos({ accion: 'por_correo', documentos: [lt(correo)], motivo: 'Llega por correo' }, ctxDe(m));
      const antes = await conteos(m);

      const e = await rechazo(enviar(m, [ok, enOt, correo, fuera, sinProv, sinOrg, recogido].map(lt), [asig(m.orgRuta, m.A, m.mensajeroA)]));
      expect([e.status, e.codigo]).toEqual([409, 'DOCUMENTOS_NO_ENVIABLES']);
      expect(detalle(e)).toEqual([
        { ...lt(enOt), motivo: 'en_ot' }, { ...lt(correo), motivo: 'ya_excluido' }, { ...lt(fuera), motivo: 'organismo_fuera_de_ruta' },
        { ...lt(sinProv), motivo: 'bloqueado' }, { ...lt(sinOrg), motivo: 'sin_datos' }, { ...lt(recogido), motivo: 'no_pendiente' },
      ]);
      expect(await conteos(m)).toEqual(antes);
      expect(await situaciones([lt(ok)])).toEqual(['por_enviar']);
    });
  });

  it('orden del contrato: R14 (422 `MENSAJERO_NO_ASIGNABLE`, inactivo o inexistente) antes que el 409, y el 409 antes que el 422 de proveedor', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const enOt = await tramite(m);
      await enviar(m, [lt(enOt)], [asig(m.orgRuta, m.A, m.mensajeroA)]);
      const otro = await tramite(m);
      const antes = await conteos(m);

      const inactivo = await rechazo(enviar(m, [lt(enOt), lt(otro)], [asig(m.orgRuta, m.A, m.inactivoA)]));
      const inexistente = await rechazo(enviar(m, [lt(otro)], [asig(m.orgRuta, m.A, 2_000_000_000)]));
      const ajenoYEnOt = await rechazo(enviar(m, [lt(enOt), lt(otro)], [asig(m.orgRuta, m.A, m.mensajeroB)]));
      expect([inactivo, inexistente, ajenoYEnOt].map((e) => [e.status, e.codigo])).toEqual([
        [422, 'MENSAJERO_NO_ASIGNABLE'], [422, 'MENSAJERO_NO_ASIGNABLE'], [409, 'DOCUMENTOS_NO_ENVIABLES'],
      ]);
      // El 422 de R14 es el genérico de siempre: sin lista.
      expect(inactivo.extra).toBeUndefined();
      expect(await conteos(m)).toEqual(antes);
    });
  });

  it('AC1: 24 trámites en 3 organismos aparecen solos; uno por correo; se envían los 23 con el mensajero del lote y otro de su proveedor → 3 OT', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [medellin, envigado, palmira] = [m.orgRuta, await organismo(m.tx, true), await organismo(m.tx, true)];
      const deA: string[] = [];
      const deB: string[] = [];
      for (let i = 0; i < 10; i++) deA.push(await tramite(m, { org: medellin }));
      for (let i = 0; i < 8; i++) deA.push(await tramite(m, { org: envigado }));
      for (let i = 0; i < 6; i++) deB.push(await tramite(m, { org: palmira, cia: m.ciaB }));
      const todos = [...deA, ...deB];

      const hoy = await poolHoy({ companiaIds: [m.ciaA, m.ciaB] });
      expect(hoy.documentos.filter((d) => todos.includes(d.tramiteId)).map((d) => d.situacion)).toEqual(Array(24).fill('por_enviar'));
      expect(await aplicarAccionDocumentos({ accion: 'por_correo', documentos: [lt(deA[0]!)], motivo: 'Llega por correo' }, ctxDe(m)))
        .toEqual({ aplicados: 1, omitidos: [] });

      const r = await enviar(m, todos.slice(1).map(lt), [
        asig(medellin, m.A, m.mensajeroA), asig(envigado, m.A, m.mensajeroA), asig(palmira, m.B, m.mensajeroB),
      ]);
      expect(r.enviados).toBe(23);
      expect(r.ots.map((o) => [o.organismoCodigo, o.mensajero.id, o.cifras.esperados]).sort())
        .toEqual([[medellin, m.mensajeroA, 9], [envigado, m.mensajeroA, 8], [palmira, m.mensajeroB, 6]].sort());
      expect(await situaciones([lt(deA[0]!)])).toEqual(['por_correo']);
    });
  });

  it('P-A: lo aprobado después del envío queda por enviar y no se suma a la OT enviada; otro envío el mismo día crea otra OT del mismo organismo', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t1 = await tramite(m);
      const primero = await enviar(m, [lt(t1)], [asig(m.orgRuta, m.A, m.mensajeroA)]);
      const despues = await tramite(m);
      expect(await situaciones([lt(despues)])).toEqual(['por_enviar']);

      const segundo = await enviar(m, [lt(despues)], [asig(m.orgRuta, m.A, m.mensajeroA2)]);
      expect(segundo.recogidaId).not.toBe(primero.recogidaId);
      expect(segundo.ots[0]!.id).not.toBe(primero.ots[0]!.id);
      expect([segundo.ots[0]!.organismoCodigo, primero.ots[0]!.organismoCodigo]).toEqual([m.orgRuta, m.orgRuta]);
      const porOt = await m.tx`SELECT recogida_ot_id AS ot, count(*)::int AS n FROM flito_logistica_recogida_items
        WHERE recogida_ot_id IN (${primero.ots[0]!.id}, ${segundo.ots[0]!.id}) GROUP BY recogida_ot_id`;
      expect(Object.fromEntries(porOt.map((f) => [f.ot, f.n]))).toEqual({ [primero.ots[0]!.id]: 1, [segundo.ots[0]!.id]: 1 });
    });
  });

  it('número del día: tres envíos son n, n+1 y n+2; anulada la del medio, el siguiente es n+3; al día siguiente vuelve a 1', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      // Una recogida de ayer con un número alto no cuenta para hoy.
      await m.tx`INSERT INTO flito_logistica_recogidas (enviada_en, enviada_por_id, numero, estado, documentos)
        VALUES (clock_timestamp() - interval '1 day', ${m.operador}, 900, 'enviada', 1)`;
      const n = (await m.tx`SELECT COALESCE(max(numero), 0)::int + 1 AS n FROM flito_logistica_recogidas
        WHERE (enviada_en AT TIME ZONE 'America/Bogota')::date = (clock_timestamp() AT TIME ZONE 'America/Bogota')::date`)[0]!.n as number;
      const ts = [await tramite(m), await tramite(m), await tramite(m), await tramite(m), await tramite(m)];
      const mandar = (t: string) => enviar(m, [lt(t)], [asig(m.orgRuta, m.A, m.mensajeroA)]);

      const numeros = [(await mandar(ts[0]!)).numero, (await mandar(ts[1]!)).numero, (await mandar(ts[2]!)).numero];
      expect(numeros).toEqual([n, n + 1, n + 2]);
      expect((await devolverDocumentos({ documentos: [lt(ts[1]!)] }, ctxDe(m))).recogidasAnuladas).toHaveLength(1);
      expect((await mandar(ts[3]!)).numero).toBe(n + 3);

      // «Al día siguiente»: las de hoy pasan a ayer y el contador vuelve a empezar.
      await m.tx`UPDATE flito_logistica_recogidas SET enviada_en = enviada_en - interval '2 days'
        WHERE (enviada_en AT TIME ZONE 'America/Bogota')::date = (clock_timestamp() AT TIME ZONE 'America/Bogota')::date`;
      expect((await mandar(ts[4]!)).numero).toBe(1);
    });
  });

  it('`Idempotency-Key` repetida → la misma respuesta 201 y una sola recogida; sin clave, el reintento vuelve a validar (409)', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const app = express();
      app.use(express.json());
      app.use('/api/flito/logistica/recogida', conAlcance('logistica', recogidaRoutes));
      const auth = `Bearer ${await testToken({ sub: m.operador, role: 'admin', funciones: ['logistica.recogida.operar'] })}`;
      const cuerpo = { documentos: [lt(t)], asignaciones: [asig(m.orgRuta, m.A, m.mensajeroA)] };
      const llave = `e15021-${sello()}`;
      const post = (k?: string) => {
        const r = request(app).post('/api/flito/logistica/recogida/envios').set('Authorization', auth);
        return (k ? r.set('Idempotency-Key', k) : r).send(cuerpo);
      };

      const r1 = await post(llave);
      const r2 = await post(llave);
      expect([r1.status, r2.status]).toEqual([201, 201]);
      expect(r2.body).toEqual(r1.body);
      const recogidas = await m.tx`SELECT DISTINCT o.recogida_id FROM flito_logistica_recogida_items i
        JOIN flito_logistica_recogida_ots o ON o.id = i.recogida_ot_id JOIN flito_logistica_documentos d ON d.id = i.documento_id
        WHERE d.tramite_id = ${t}`;
      expect(recogidas.map((f) => f.recogida_id)).toEqual([r1.body.recogidaId]);

      const r3 = await post();
      expect([r3.status, r3.body.codigo]).toEqual([409, 'DOCUMENTOS_NO_ENVIABLES']);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 B1b — envío con documentos sumados en el modal y parámetros sin la lista (ADR-0063 §Reglas 2 y 5)', () => {
  async function entrada(m: MundoRecogida, o: { activo?: boolean } = {}) {
    const c = `doc_${sello()}`;
    await m.tx`INSERT INTO flito_logistica_documentos_catalogo (clave, nombre, activo, por_defecto, orden)
      VALUES (${c}, ${`Documento ${c}`}, ${o.activo ?? true}, false, 15)`;
    return c;
  }
  const de = (tramiteId: string, tipoDocumento: string): LlaveDocumento => ({ tramiteId, tipoDocumento });
  function appRecogida() {
    const app = express();
    app.use(express.json());
    app.use('/api/flito/logistica/recogida', conAlcance('logistica', recogidaRoutes));
    return app;
  }

  it('clave activa sin fila sumada a la LT → 201: se materializa en `generado` y viaja en la misma OT', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const extra = await entrada(m);
      const t = await tramite(m);
      const auth = `Bearer ${await testToken({ sub: m.operador, role: 'admin', funciones: ['logistica.recogida.operar'] })}`;
      const r = await request(appRecogida()).post('/api/flito/logistica/recogida/envios').set('Authorization', auth)
        .send({ documentos: [lt(t), de(t, extra)], asignaciones: [asig(m.orgRuta, m.A, m.mensajeroA)] });
      expect(r.status).toBe(201);
      expect(r.body.enviados).toBe(2);
      const items = await itemsDe(m, r.body.recogidaId);
      expect(items.map((i) => [i.tipo_documento, i.doc_estado, i.doc_proveedor]).sort())
        .toEqual([['licencia_transito', 'generado', m.A], [extra, 'generado', m.A]].sort());
      // Ya materializado y en OT: en «Hoy» sale `en_ot` y la clave cuenta en `clavesTramite`.
      const hoy = await poolHoy({ companiaIds: [m.ciaA] });
      const fila = hoy.documentos.find((d) => d.tramiteId === t && d.tipoDocumento === extra);
      expect(fila?.situacion).toBe('en_ot');
      expect([...fila!.clavesTramite].sort()).toEqual(['licencia_transito', extra].sort());
    });
  });

  it('clave inactiva o desconocida sin fila → 409 `DOCUMENTOS_NO_ENVIABLES` motivo `no_pendiente` (paso 3, antes de materializar) y no se crea nada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const apagada = await entrada(m, { activo: false });
      const t = await tramite(m);
      const antes = await conteos(m);
      const e = await rechazo(enviar(m, [lt(t), de(t, apagada), de(t, 'no_existe_en_catalogo')], [asig(m.orgRuta, m.A, m.mensajeroA)]));
      expect([e.status, e.codigo]).toEqual([409, 'DOCUMENTOS_NO_ENVIABLES']);
      expect(detalle(e)).toEqual([{ ...de(t, apagada), motivo: 'no_pendiente' }, { ...de(t, 'no_existe_en_catalogo'), motivo: 'no_pendiente' }]);
      expect(await conteos(m)).toEqual(antes);
      expect((await m.tx`SELECT count(*)::int AS n FROM flito_logistica_documentos WHERE tramite_id = ${t}`)[0]!.n).toBe(0);
    });
  });

  it('clave con fila ya en otro estado (recogida) → 409 `no_pendiente`', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const extra = await entrada(m);
      const t = await tramite(m);
      await m.tx`INSERT INTO flito_logistica_documentos (tramite_id, tipo, estado, organismo_codigo, compania_id, vehiculo_id)
        SELECT t.id, ${extra}, 'recogido', t.organismo_codigo, t.compania_id, t.vehiculo_id FROM flito_tramites t WHERE t.id = ${t}`;
      await documento(m, t, { estado: 'generado' });
      const e = await rechazo(enviar(m, [lt(t), de(t, extra)], [asig(m.orgRuta, m.A, m.mensajeroA)]));
      expect([e.status, e.codigo, detalle(e)]).toEqual([409, 'DOCUMENTOS_NO_ENVIABLES', [{ ...de(t, extra), motivo: 'no_pendiente' }]]);
    });
  });

  it('PUT /parametros: con o sin `tiposTramiteConPlaca` → 200, no se escribe la lista y el DTO ya no la trae; GET tampoco', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      await m.tx`UPDATE flito_logistica_recogida_parametros SET tipos_tramite_con_placa = ARRAY['Previo']::text[]`;
      const app = appRecogida();
      const auth = `Bearer ${await testToken({ sub: m.operador, role: 'admin', funciones: ['logistica.recogida.operar', 'logistica.recogida.ver'] })}`;
      const put = (cuerpo: Record<string, unknown>) => request(app).put('/api/flito/logistica/recogida/parametros').set('Authorization', auth).send(cuerpo);
      const lista = async () => (await m.tx`SELECT tipos_tramite_con_placa AS t FROM flito_logistica_recogida_parametros`)[0]!.t;

      const viejo = await put({ diasAlertaSinRecoger: 4, diasAlertaEnFlit: 5, tiposTramiteConPlaca: ['Traspaso'] });
      expect(viejo.status).toBe(200);
      expect(viejo.body).toMatchObject({ diasAlertaSinRecoger: 4, diasAlertaEnFlit: 5 });
      expect(viejo.body).not.toHaveProperty('tiposTramiteConPlaca');
      expect(await lista()).toEqual(['Previo']);

      const nuevo = await put({ diasAlertaSinRecoger: 6, diasAlertaEnFlit: 7 });
      expect(nuevo.status).toBe(200);
      expect(nuevo.body).toMatchObject({ diasAlertaSinRecoger: 6, diasAlertaEnFlit: 7 });
      expect(await lista()).toEqual(['Previo']);

      const get = await request(app).get('/api/flito/logistica/recogida/parametros').set('Authorization', auth);
      expect(get.status).toBe(200);
      expect(get.body).not.toHaveProperty('tiposTramiteConPlaca');
      // Sigue `.strict()`: un campo desconocido es 400.
      expect((await put({ diasAlertaSinRecoger: 6, diasAlertaEnFlit: 7, otro: 1 })).status).toBe(400);
    });
  });
});
