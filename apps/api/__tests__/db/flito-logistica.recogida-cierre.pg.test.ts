// Épica #15021, bloque 2 (B2a; delta §2 G4, §5, G10 y PT3) — El cierre de la parada contra PostgreSQL de verdad, dentro
// de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · Las cuatro filas de G4 (defecto × cambio a FLIT), con el motivo del sistema `ruta_por_flit` en el FLIT por defecto.
//   · El tramo de cada lote (N1, `crearTramo`): origen `organismo`, destino del lote, medio `mensajero`, evento
//     `cierre_ot`, acta `despachada` del mensajero; el lote aparece en «Entregas» de «Mi ruta» (G10).
//   · Los eventos `recogida` y `no_estaba_en_ot` con `payload.otId` y la hora del servidor; el aviso `ot_cerrada`.
//   · [P3] firma sin cédula, obligatoria si hay recogidos; S5 (sin recogidos, sin firma ni lotes); `ITEMS_SIN_MARCAR`;
//     motivo del sistema (422) frente a motivo desactivado (vale); cambio de una compañía sin recogidos (se ignora);
//     `OT_CERRADA` con otra clave y réplica con la misma.
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/firma-ruta') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, compania, conMundo, parametros, rechazo, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { FIRMANTE, ctxMensajero, eventosDe, mandarARecoger } = await import('../helpers/ruta-mundo.js');
const { marcarItem } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { cerrarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.cierre.js');
const { miRuta } = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');

const ctxA = (m: MundoRecogida) => ctxMensajero(m, m.mensajeroA, m.A);
const recoger = (m: MundoRecogida, itemId: string) => marcarItem(itemId, { resultado: 'recogido' }, ctxA(m), null);

/** Una compañía del proveedor A con su destino por defecto. */
async function ciaCon(m: MundoRecogida, destino: 'flit' | 'cliente'): Promise<number> {
  const id = await compania(m.tx, m.A);
  await m.tx`UPDATE clients SET logistica_destino = ${destino} WHERE id = ${id}`;
  return id;
}
async function motivo(m: MundoRecogida, o: { activo?: boolean } = {}): Promise<string> {
  const [x] = await m.tx`INSERT INTO flito_logistica_motivos_llegada (nombre, activo, orden) VALUES (${`Motivo ruta ${sello()}`}, ${o.activo ?? true}, 90) RETURNING id`;
  return x!.id as string;
}
async function motivoDelSistema(m: MundoRecogida, clave: string): Promise<string> {
  const [x] = await m.tx`SELECT id FROM flito_logistica_motivos_llegada WHERE clave = ${clave}`;
  return x!.id as string;
}
async function estadoDoc(m: MundoRecogida, id: string): Promise<string> {
  const [d] = await m.tx`SELECT estado FROM flito_logistica_documentos WHERE id = ${id}`;
  return d!.estado as string;
}

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — cierre: las cuatro filas de G4 y el tramo de cada lote (G10)', () => {
  it('defecto × cambio a FLIT → destino y motivo del lote; un tramo por lote en «Entregas»; eventos con `payload.otId`; aviso `ot_cerrada`', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [flitSin, flitCon, clienteSin, clienteCon] = [await ciaCon(m, 'flit'), await ciaCon(m, 'flit'), await ciaCon(m, 'cliente'), await ciaCon(m, 'cliente')];
      const ts = [await tramite(m, { cia: flitSin }), await tramite(m, { cia: flitCon }), await tramite(m, { cia: clienteSin }), await tramite(m, { cia: clienteCon })];
      const noEstaba = await tramite(m, { cia: flitSin });
      const ot = await mandarARecoger(m, [...ts, noEstaba]);
      for (const t of ts) await recoger(m, ot.item(t));
      await marcarItem(ot.item(noEstaba), { resultado: 'no_estaba' }, ctxA(m), null);
      const [elegido, otroElegido] = [await motivo(m), await motivo(m)];
      const sistema = await motivoDelSistema(m, 'ruta_por_flit');

      const r = await cerrarOt(ot.otId, {
        firmante: FIRMANTE, pendientesComoNoEstaba: false, lat: 6.25, lng: -75.56,
        cambiosAFlit: [{ companiaId: flitCon, motivoLlegadaId: elegido, motivoNota: 'Lo pidió el cliente' }, { companiaId: clienteCon, motivoLlegadaId: otroElegido }],
      }, ctxA(m), null);
      expect([r.status, r.replica, r.body.otId, r.body.recogidos, r.body.noEstaba]).toEqual([200, false, ot.otId, 4, 1]);
      expect(r.body.lotes.map((l) => [l.companiaId, l.destino, l.destinoDefecto, l.documentos])).toEqual([
        [flitSin, 'flit', 'flit', 1], [flitCon, 'flit', 'flit', 1], [clienteSin, 'cliente', 'cliente', 1], [clienteCon, 'flit', 'cliente', 1],
      ]);
      const lotes = await m.tx`SELECT compania_id, destino, motivo_llegada_id, motivo_nota, traslado_id FROM flito_logistica_recogida_lotes
        WHERE recogida_ot_id = ${ot.otId} ORDER BY compania_id`;
      expect(lotes.map((l) => [l.compania_id, l.motivo_llegada_id, l.motivo_nota])).toEqual([
        [flitSin, sistema, null], [flitCon, elegido, 'Lo pidió el cliente'], [clienteSin, null, null], [clienteCon, otroElegido, null],
      ]);
      expect(lotes.map((l) => l.traslado_id)).toEqual(r.body.lotes.map((l) => l.trasladoId));

      // (b) N1: origen `organismo`, destino del lote, medio `mensajero`, evento `cierre_ot` con la OT, en ruta con su mensajero.
      const tramos = await m.tx`SELECT t.id, t.compania_id, t.origen, t.destino, t.medio, t.estado, t.evento_origen, t.evento_ref, t.mensajero_id,
          a.estado AS acta_estado, a.mensajero_id AS acta_mensajero
        FROM flito_logistica_traslados t JOIN flito_logistica_actas a ON a.traslado_id = t.id
        WHERE t.evento_origen = 'cierre_ot' AND t.evento_ref = ${ot.otId} ORDER BY t.compania_id`;
      expect(tramos.map((t) => [t.compania_id, t.origen, t.destino, t.medio, t.estado, t.evento_origen, t.mensajero_id, t.acta_estado, t.acta_mensajero])).toEqual([
        [flitSin, 'organismo', 'flit', 'mensajero', 'en_ruta', 'cierre_ot', m.mensajeroA, 'despachada', m.mensajeroA],
        [flitCon, 'organismo', 'flit', 'mensajero', 'en_ruta', 'cierre_ot', m.mensajeroA, 'despachada', m.mensajeroA],
        [clienteSin, 'organismo', 'cliente', 'mensajero', 'en_ruta', 'cierre_ot', m.mensajeroA, 'despachada', m.mensajeroA],
        [clienteCon, 'organismo', 'flit', 'mensajero', 'en_ruta', 'cierre_ot', m.mensajeroA, 'despachada', m.mensajeroA],
      ]);
      // G10: tras el cierre, «Mi ruta» trae cada lote en `entregas`, con su tramo y su destino; la parada ya no está.
      const ruta = await miRuta(ctxA(m));
      expect(ruta.paradas.map((p) => p.otId)).not.toContain(ot.otId);
      const entregas = ruta.entregas.filter((e) => r.body.lotes.some((l) => l.trasladoId === e.trasladoId));
      expect(entregas.map((e) => [e.trasladoId, e.destino]).sort()).toEqual(r.body.lotes.map((l) => [l.trasladoId, l.destino]).sort());

      // Eventos: `recogida` por cada documento recogido y `no_estaba_en_ot` por el que no estaba, ambos con `payload.otId`.
      for (const t of ts) {
        const recogida = (await eventosDe(m, ot.documento(t))).filter((e) => e.tipo === 'recogida');
        expect(recogida).toEqual([expect.objectContaining({
          estadoAnterior: 'generado', estadoNuevo: 'recogido',
          payload: { otId: ot.otId, recogidaId: ot.recogidaId, origen: 'ruta', itemId: ot.item(t) },
        })]);
      }
      const ausente = await eventosDe(m, ot.documento(noEstaba));
      expect(ausente.filter((e) => e.tipo === 'no_estaba_en_ot')).toEqual([expect.objectContaining({
        estadoAnterior: 'generado', estadoNuevo: 'generado',
        payload: { otId: ot.otId, recogidaId: ot.recogidaId, origen: 'ruta', itemId: ot.item(noEstaba) },
      })]);
      expect(await estadoDoc(m, ot.documento(noEstaba))).toBe('generado');
      // (a) La hora del evento es la del servidor (`DEFAULT now()` = la de la transacción), no una del cliente.
      const [hora] = await m.tx`SELECT bool_and(e.created_at = now()) AS del_servidor FROM flito_logistica_documento_eventos e
        WHERE e.payload->>'otId' = ${ot.otId} AND e.tipo IN ('recogida', 'no_estaba_en_ot')`;
      expect(hora!.del_servidor).toBe(true);

      // [P3] Un firmante sin cédula, un acta de organismo por compañía; la OT cerrada con él.
      const [o] = await m.tx`SELECT o.estado, o.cerrada_por_id, o.firmante_id, f.nombre, f.documento_cifrado, f.documento_ultimos, f.registrado_por_id
        FROM flito_logistica_recogida_ots o JOIN flito_logistica_recogida_firmantes f ON f.id = o.firmante_id WHERE o.id = ${ot.otId}`;
      expect({ ...o, firmante_id: undefined }).toEqual({
        estado: 'cerrada', cerrada_por_id: m.mensajeroA, firmante_id: undefined, nombre: FIRMANTE.nombre,
        documento_cifrado: null, documento_ultimos: null, registrado_por_id: m.mensajeroA,
      });
      const actas = await m.tx`SELECT compania_id FROM flito_logistica_actas WHERE firmante_id = ${o!.firmante_id} AND punto = 'organismo' ORDER BY compania_id`;
      expect(actas.map((a) => a.compania_id)).toEqual([flitSin, flitCon, clienteSin, clienteCon]);

      // Aviso del bloque 5: uno por destinatario, con la OT y los recogidos.
      const aviso = await m.tx`SELECT DISTINCT tipo, ref_tipo, ref_id, organismo_codigo, cantidad FROM flito_avisos_usuario WHERE clave = ${`ot_cerrada:${ot.otId}`}`;
      expect(aviso.map((a) => ({ ...a }))).toEqual([{ tipo: 'ot_cerrada', ref_tipo: 'recogida_ot', ref_id: ot.otId, organismo_codigo: m.orgRuta, cantidad: 4 }]);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — cierre: validaciones', () => {
  it('motivo del sistema en un cambio → 422 MOTIVO_LLEGADA_INVALIDO y nada cambia; un motivo desactivado sí vale', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const cia = await ciaCon(m, 'cliente');
      const t = await tramite(m, { cia });
      const ot = await mandarARecoger(m, [t]);
      await recoger(m, ot.item(t));
      const cuerpo = (motivoLlegadaId: string) => ({ firmante: FIRMANTE, pendientesComoNoEstaba: false, cambiosAFlit: [{ companiaId: cia, motivoLlegadaId }] });

      const e = await rechazo(cerrarOt(ot.otId, cuerpo(await motivoDelSistema(m, 'correo_externo')), ctxA(m), null));
      expect([e.status, e.codigo]).toEqual([422, 'MOTIVO_LLEGADA_INVALIDO']);
      expect(e).toMatchObject({ otId: ot.otId });
      const [sigue] = await m.tx`SELECT estado FROM flito_logistica_recogida_ots WHERE id = ${ot.otId}`;
      expect(sigue!.estado).toBe('iniciada');
      expect(await estadoDoc(m, ot.documento(t))).toBe('generado');

      const desactivado = await motivo(m, { activo: false });
      const r = await cerrarOt(ot.otId, cuerpo(desactivado), ctxA(m), null);
      expect(r.body.lotes).toEqual([expect.objectContaining({ companiaId: cia, destino: 'flit', destinoDefecto: 'cliente' })]);
    });
  });

  it('un cambio a FLIT de una compañía sin recogidos se ignora (aunque su motivo no valga)', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [cia, sinRecogidos] = [await ciaCon(m, 'cliente'), await ciaCon(m, 'cliente')];
      const t = await tramite(m, { cia });
      const ot = await mandarARecoger(m, [t]);
      await recoger(m, ot.item(t));
      const r = await cerrarOt(ot.otId, {
        firmante: FIRMANTE, pendientesComoNoEstaba: false,
        cambiosAFlit: [{ companiaId: sinRecogidos, motivoLlegadaId: await motivoDelSistema(m, 'ruta_por_flit') }],
      }, ctxA(m), null);
      expect(r.body.lotes.map((l) => [l.companiaId, l.destino])).toEqual([[cia, 'cliente']]);
    });
  });

  it('[P3] con recogidos y sin firma → 400 FIRMA_REQUERIDA; S5: sin recogidos cierra sin firma, sin lotes y sin actas', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t1, t2] = [await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [t1]);
      await recoger(m, ot.item(t1));
      const e = await rechazo(cerrarOt(ot.otId, { cambiosAFlit: [], pendientesComoNoEstaba: false }, ctxA(m), null));
      expect([e.status, e.codigo]).toEqual([400, 'FIRMA_REQUERIDA']);

      const vacia = await mandarARecoger(m, [t2]);
      const r = await cerrarOt(vacia.otId, { cambiosAFlit: [], pendientesComoNoEstaba: true }, ctxA(m), null);
      expect([r.body.recogidos, r.body.noEstaba, r.body.lotes]).toEqual([0, 1, []]);
      const [o] = await m.tx`SELECT estado, firmante_id FROM flito_logistica_recogida_ots WHERE id = ${vacia.otId}`;
      expect({ ...o }).toEqual({ estado: 'cerrada', firmante_id: null });
      expect(await m.tx`SELECT id FROM flito_logistica_recogida_lotes WHERE recogida_ot_id = ${vacia.otId}`).toHaveLength(0);
      const [item] = await m.tx`SELECT estado FROM flito_logistica_recogida_items WHERE id = ${vacia.item(t2)}`;
      expect(item!.estado).toBe('no_estaba');
    });
  });

  it('ITEMS_SIN_MARCAR sin `pendientesComoNoEstaba`; la OT cerrada: otra clave → 409 OT_CERRADA y la misma → réplica', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t1, t2] = [await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [t1, t2]);
      await recoger(m, ot.item(t1));
      const sinMarcar = await rechazo(cerrarOt(ot.otId, { firmante: FIRMANTE, cambiosAFlit: [], pendientesComoNoEstaba: false }, ctxA(m), null));
      expect([sinMarcar.status, sinMarcar.codigo]).toEqual([409, 'ITEMS_SIN_MARCAR']);

      const clave = `${m.mensajeroA}:recogida-cerrar:${ot.otId}:k-${sello()}`;
      const cuerpo = { firmante: FIRMANTE, cambiosAFlit: [], pendientesComoNoEstaba: true };
      const r = await cerrarOt(ot.otId, cuerpo, ctxA(m), clave);
      expect([r.replica, r.body.recogidos, r.body.noEstaba]).toEqual([false, 1, 1]);
      const replica = await cerrarOt(ot.otId, cuerpo, ctxA(m), clave);
      expect([replica.replica, replica.status, replica.body]).toEqual([true, 200, JSON.parse(JSON.stringify(r.body))]);
      const otraClave = await rechazo(cerrarOt(ot.otId, cuerpo, ctxA(m), `${clave}-otra`));
      expect([otraClave.status, otraClave.codigo]).toEqual([409, 'OT_CERRADA']);
      // Un solo tramo por lote, aunque el cierre se reintente.
      expect(await m.tx`SELECT id FROM flito_logistica_traslados WHERE evento_origen = 'cierre_ot' AND evento_ref = ${ot.otId}`).toHaveLength(1);
    });
  });
});
