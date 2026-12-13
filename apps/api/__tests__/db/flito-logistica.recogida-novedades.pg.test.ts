// Épica #15021, bloque 2 (B2a; delta §2 G5, P4 y P10) — «Novedades de la ruta» contra PostgreSQL de verdad, dentro de una
// transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL): la forma con sus tres contextos (y el duplicado del flujo
// viejo, sin ítem), el orden (la más vieja primero) con las de días anteriores [P10], el alcance del proveedor, la matriz
// de resoluciones (422), el 409 de ya resuelta y el cierre automático de `extra_sin_tramite` al asignar trámite.
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/firma-ruta') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, OPERACIONES, conMundo, ctxDe, documento, lt, parametros, rechazo, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { FIRMANTE, ctxMensajero, mandarARecoger, placaDe } = await import('../helpers/ruta-mundo.js');
const { agregarExtra } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.extras.js');
const { marcarItem } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { cerrarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.cierre.js');
const { listarNovedades, resolverNovedad } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.novedades.js');
const { aplicarAccionDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.acciones.js');
const { resolverTramite } = await import('../../src/modules/flito-logistica/flito-logistica.pendientes.js');

const ctxA = (m: MundoRecogida) => ctxMensajero(m, m.mensajeroA, m.A);
const extra = (m: MundoRecogida, otId: string, placa: string) => agregarExtra(otId, { placa }, ctxA(m), null);
const delMundo = async (m: MundoRecogida, ids: readonly (string | null)[], alcance = OPERACIONES) =>
  (await listarNovedades(alcance)).filter((n) => ids.includes(n.id));

/** Las tres novedades «con contexto» en la OT de A: duplicado (con ítem), recogido_excluido y extra_reubicado. */
async function escenario(m: MundoRecogida) {
  await parametros(m);
  const [salida, excluida, ajena, mia] = [await tramite(m), await tramite(m), await tramite(m), await tramite(m)];
  // `salida` ya salió con el mensajero A2 (recogida y cierre); `ajena` está esperada en otra OT de A2.
  const ctxA2 = ctxMensajero(m, m.mensajeroA2, m.A);
  const vieja = await mandarARecoger(m, [salida], { mensajero: m.mensajeroA2 });
  await marcarItem(vieja.item(salida), { resultado: 'recogido' }, ctxA2, null);
  await cerrarOt(vieja.otId, { firmante: FIRMANTE, cambiosAFlit: [], pendientesComoNoEstaba: true }, ctxA2, null);
  const otraOt = await mandarARecoger(m, [ajena], { mensajero: m.mensajeroA2 });
  await aplicarAccionDocumentos({ accion: 'por_correo', documentos: [lt(excluida)], motivo: 'Llega por correo' }, ctxDe(m));
  const ot = await mandarARecoger(m, [mia]);
  const dup = await extra(m, ot.otId, await placaDe(m, salida));
  const exc = await extra(m, ot.otId, await placaDe(m, excluida));
  const reu = await extra(m, ot.otId, await placaDe(m, ajena));
  const ids = [dup.body.novedadId, exc.body.novedadId, reu.body.novedadId] as string[];
  // En el test todo ocurre en UNA transacción (mismo `now()`): se separan las horas para que el orden sea el de creación.
  for (const [i, id] of ids.entries()) {
    await m.tx`UPDATE flito_logistica_recogida_novedades SET creado_en = now() - make_interval(mins => ${3 - i}::int) WHERE id = ${id}`;
  }
  return { salida, excluida, ajena, vieja, otraOt, ot, ids };
}

const porId = <X extends { id: string }>(xs: readonly X[]) => [...xs].map((x) => x.id).sort();

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — novedades: forma, contexto, orden y alcance (G5, P10)', () => {
  it('cada tipo con su contexto, su trámite, su compañía, su OT y quien la generó; la más vieja primero', async () => {
    await conMundo(async (m) => {
      const e = await escenario(m);
      const lista = await delMundo(m, e.ids);
      expect(lista.map((n) => n.tipo)).toEqual(['duplicado', 'recogido_excluido', 'extra_reubicado']);
      const [dup, exc, reu] = lista;
      const [marcado] = await m.tx`SELECT marcado_en FROM flito_logistica_recogida_items WHERE id = ${e.vieja.item(e.salida)}`;
      expect(dup).toMatchObject({
        tipoDocumento: 'licencia_transito', placa: await placaDe(m, e.salida),
        tramite: { id: e.salida, tipo: 'Traspaso' }, compania: { id: m.ciaA }, organismo: { codigo: m.orgRuta },
        recogida: { id: e.ot.recogidaId, numero: e.ot.numero }, mensajero: { id: m.mensajeroA, nombre: 'Mensajero A' },
        contexto: { tipo: 'recogida_anterior', fecha: new Date(marcado!.marcado_en as string).toISOString(), recogidaNumero: e.vieja.numero, mensajeroNombre: 'Mensajero A2' },
      });
      expect(exc!.contexto).toEqual(expect.objectContaining({ tipo: 'exclusion_revertida', exclusion: 'por_correo', creadaPorNombre: 'Operadora' }));
      expect(Date.parse((exc!.contexto as { creadaEn: string }).creadaEn)).not.toBeNaN();
      expect(reu!.contexto).toEqual({ tipo: 'ot_origen', recogidaNumero: e.otraOt.numero, mensajeroNombre: 'Mensajero A2' });

      // [P10] Sin filtro de fecha ni tope: una de hace tres días sale, y primero.
      await m.tx`UPDATE flito_logistica_recogida_novedades SET creado_en = now() - interval '3 days' WHERE id = ${e.ids[2]!}`;
      expect((await delMundo(m, e.ids)).map((n) => n.id)).toEqual([e.ids[2], e.ids[0], e.ids[1]]);
    });
  });

  it('duplicado del flujo viejo (sin ítem anterior): la fecha es el primer evento `recogido` del documento; sin número ni mensajero', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [viejo, mia] = [await tramite(m), await tramite(m)];
      const doc = await documento(m, viejo, { estado: 'despachado', proveedor: m.A });
      await m.tx`INSERT INTO flito_logistica_documento_eventos (documento_id, estado_anterior, estado_nuevo, origen, created_at)
        VALUES (${doc}, 'generado', 'recogido', 'usuario', now() - interval '10 days')`;
      const ot = await mandarARecoger(m, [mia]);
      const r = await extra(m, ot.otId, await placaDe(m, viejo));
      expect(r.body.resultado).toBe('duplicado');
      const [n] = await delMundo(m, [r.body.novedadId]);
      const [primero] = await m.tx`SELECT min(created_at) AS f FROM flito_logistica_documento_eventos WHERE documento_id = ${doc} AND estado_nuevo = 'recogido'`;
      expect(n!.contexto).toEqual({ tipo: 'recogida_anterior', fecha: new Date(primero!.f as string).toISOString(), recogidaNumero: null, mensajeroNombre: null });
    });
  });

  it('alcance: el proveedor solo ve las de OT de su proveedor', async () => {
    await conMundo(async (m) => {
      const e = await escenario(m);
      expect(await delMundo(m, e.ids, { enlace: 'proveedor', proveedorId: m.B })).toEqual([]);
      const deA = await delMundo(m, e.ids, { enlace: 'proveedor', proveedorId: m.A });
      expect(porId(deA)).toEqual([...e.ids].sort());
      expect(deA.map((n) => n.mensajero)).toEqual(Array(3).fill({ id: m.mensajeroA, nombre: 'Mensajero A' }));
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — resolver una novedad (P4)', () => {
  it('matriz por tipo (422), registro de quién y cómo, 409 si ya está resuelta, 404 si no existe; la resuelta sale de la lista', async () => {
    await conMundo(async (m) => {
      const e = await escenario(m);
      const [dup, exc, reu] = e.ids;
      const ctxOp = ctxDe(m);

      for (const [id, resolucion] of [[exc, 'devuelto'], [exc, 'descartado'], [reu, 'descartado']] as const) {
        const x = await rechazo(resolverNovedad(id!, { resolucion }, ctxOp));
        expect([x.status, x.codigo]).toEqual([422, 'RESOLUCION_NO_PERMITIDA']);
      }
      const r = await resolverNovedad(dup!, { resolucion: 'devuelto', nota: 'Se devolvió al organismo' }, ctxOp);
      expect(r).toMatchObject({ id: dup, tipo: 'duplicado' });
      const [fila] = await m.tx`SELECT resolucion, resuelta_por_id, nota_resolucion, resuelta_en FROM flito_logistica_recogida_novedades WHERE id = ${dup!}`;
      expect({ ...fila, resuelta_en: undefined }).toEqual({ resolucion: 'devuelto', resuelta_por_id: m.operador, nota_resolucion: 'Se devolvió al organismo', resuelta_en: undefined });
      expect(fila!.resuelta_en).not.toBeNull();
      expect(porId(await delMundo(m, e.ids))).toEqual([exc!, reu!].sort());

      const ya = await rechazo(resolverNovedad(dup!, { resolucion: 'sin_accion' }, ctxOp));
      expect([ya.status, ya.codigo]).toEqual([409, 'NOVEDAD_RESUELTA']);
      expect((await resolverNovedad(exc!, { resolucion: 'sin_accion' }, ctxOp)).id).toBe(exc);
      const noExiste = await rechazo(resolverNovedad('15021000-0000-4000-8000-00000000dead', { resolucion: 'sin_accion' }, ctxOp));
      expect([noExiste.status, noExiste.codigo]).toEqual([404, 'NOVEDAD_NO_ENCONTRADA']);
    });
  });

  it('`extra_sin_tramite` no admite resolución manual y se cierra sola al asignar el trámite a la LT pendiente', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      const placa = `Q${sello().slice(-6)}`;
      const [v] = await m.tx`INSERT INTO vehicles (plate) VALUES (${placa}) RETURNING id`;
      const r = await extra(m, ot.otId, placa);
      expect(r.body.resultado).toBe('pendiente_tramite');
      const manual = await rechazo(resolverNovedad(r.body.novedadId!, { resolucion: 'sin_accion' }, ctxDe(m)));
      expect(manual.status).toBe(422);

      const [doc] = await m.tx`SELECT id FROM flito_logistica_documentos WHERE vehiculo_id = ${v!.id} AND tramite_id IS NULL`;
      const [nuevo] = await m.tx`INSERT INTO flito_tramites ${m.tx({
        id_flit: `F${sello()}`, sincronizado_en: new Date().toISOString(), vehiculo_id: v!.id, compania_id: m.ciaA, compania_nit: '900',
        organismo_codigo: m.orgRuta, flit_estado: 'Aprobado', tipo_tramite: 'Traspaso', fecha_aprobacion: new Date().toISOString(),
      })} RETURNING id`;
      await resolverTramite(doc!.id as string, nuevo!.id as string, ctxDe(m));
      const [n] = await m.tx`SELECT resolucion, resuelta_por_id FROM flito_logistica_recogida_novedades WHERE id = ${r.body.novedadId!}`;
      expect({ ...n }).toEqual({ resolucion: 'asignado_tramite', resuelta_por_id: m.operador });
      expect(await delMundo(m, [r.body.novedadId])).toEqual([]);
    });
  });
});
