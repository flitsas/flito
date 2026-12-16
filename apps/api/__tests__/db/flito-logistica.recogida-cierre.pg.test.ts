// Épica #15021, bloque 2 (B2a; delta §2 G4, §5, G10 y PT3) — El cierre de la parada contra PostgreSQL de verdad, dentro
// de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · Las cuatro filas de G4 (defecto × cambio a FLIT), con el motivo del sistema `ruta_por_flit` en el FLIT por defecto.
//   · El tramo de cada lote (N1, `crearTramo`): origen `organismo`, destino del lote, medio `mensajero`, evento
//     `cierre_ot`, acta `despachada` del mensajero; el lote aparece en «Entregas» de «Mi ruta» (G10).
//   · Los eventos `recogida` y `no_estaba_en_ot` con `payload.otId` y la hora del servidor; el aviso `ot_cerrada`.
//   · B4 (UX §13): el lote «directo al cliente» lleva la predeterminada de la libreta, si no la ficha, y si no nada (N1).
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

const { HAY_BASE, compania, conMundo, ctxDe, documento, parametros, rechazo, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { FIRMANTE, ctxMensajero, eventosDe, mandarARecoger } = await import('../helpers/ruta-mundo.js');
const { marcarItem } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { cerrarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.cierre.js');
const { miRuta } = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');
const { agregarExtra } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.extras.js');
const { registrarFirmanteYActasOrganismo } = await import('../../src/modules/flito-logistica/flito-logistica.recogida.js');
const { reversar } = await import('../../src/modules/flito-logistica/flito-logistica.service.js');
const { imagenDesdeDataUrl } = await import('../../src/modules/flito-logistica/flito-logistica.imagen.js');
const { db } = await import('../../src/db/client.js');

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

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — cierre: la dirección del lote «directo al cliente» (B4, UX §13)', () => {
  it('predeterminada de la libreta → el acta la copia; sin ella, el lote va sin dirección, aunque la compañía tenga la ficha o la libreta otra dirección', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [conLibreta, conFicha, sinNada] = [await ciaCon(m, 'cliente'), await ciaCon(m, 'cliente'), await ciaCon(m, 'cliente')];
      // Datos de relleno, sin personas reales.
      await m.tx`UPDATE clients SET address = 'Calle de la ficha 1', city = 'Ciudad de la ficha' WHERE id IN (${conLibreta}, ${conFicha})`;
      await m.tx`UPDATE clients SET address = NULL, city = NULL WHERE id = ${sinNada}`;
      const [dir] = await m.tx`INSERT INTO flito_cliente_direcciones
          (compania_id, alias, direccion, municipio, indicaciones, contacto_nombre, contacto_telefono, predeterminada, creado_por_id)
        VALUES (${conLibreta}, 'Bodega B2a', 'Carrera de la libreta 2', 'Municipio de la libreta', 'Portería 3', 'Contacto de prueba', '0000000000', true, ${m.mensajeroA})
        RETURNING id`;
      // Una dirección de la libreta que no es la predeterminada no cuenta, y la ficha no la suple (Épica #15055, B4).
      await m.tx`INSERT INTO flito_cliente_direcciones (compania_id, alias, direccion, municipio, predeterminada, creado_por_id)
        VALUES (${conFicha}, 'Otra sede', 'Avenida no predeterminada 4', 'Otro municipio', false, ${m.mensajeroA})`;
      const ts = [await tramite(m, { cia: conLibreta }), await tramite(m, { cia: conFicha }), await tramite(m, { cia: sinNada })];
      const ot = await mandarARecoger(m, ts);
      for (const t of ts) await recoger(m, ot.item(t));

      const r = await cerrarOt(ot.otId, { firmante: FIRMANTE, cambiosAFlit: [], pendientesComoNoEstaba: false }, ctxA(m), null);
      expect(r.body.lotes.map((l) => l.destino)).toEqual(['cliente', 'cliente', 'cliente']);
      const tramoDe = new Map(r.body.lotes.map((l) => [l.companiaId, l.trasladoId]));
      const acta = async (cia: number) => {
        const [a] = await m.tx`SELECT direccion_entrega, direccion_id, direccion_municipio, direccion_indicaciones, contacto_nombre, contacto_telefono
          FROM flito_logistica_actas WHERE traslado_id = ${tramoDe.get(cia)!}`;
        return { ...a! };
      };
      const nombre = async (cia: number) => (await m.tx`SELECT name FROM clients WHERE id = ${cia}`)[0]!.name as string;

      expect(await acta(conLibreta)).toEqual({
        direccion_entrega: 'Carrera de la libreta 2', direccion_id: dir!.id, direccion_municipio: 'Municipio de la libreta',
        direccion_indicaciones: 'Portería 3', contacto_nombre: 'Contacto de prueba', contacto_telefono: '0000000000',
      });
      expect(await acta(conFicha)).toEqual({
        direccion_entrega: null, direccion_id: null, direccion_municipio: null,
        direccion_indicaciones: null, contacto_nombre: await nombre(conFicha), contacto_telefono: null,
      });
      expect(await acta(sinNada)).toEqual({
        direccion_entrega: null, direccion_id: null, direccion_municipio: null,
        direccion_indicaciones: null, contacto_nombre: await nombre(sinNada), contacto_telefono: null,
      });
    });
  });

  it('el lote hacia FLIT sigue copiando la dirección de la ficha: por defecto o por cambio, aunque la libreta tenga predeterminada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [porDefecto, porCambio] = [await ciaCon(m, 'flit'), await ciaCon(m, 'cliente')];
      await m.tx`UPDATE clients SET address = 'Calle de la ficha 1', city = 'Ciudad de la ficha' WHERE id IN (${porDefecto}, ${porCambio})`;
      await m.tx`INSERT INTO flito_cliente_direcciones (compania_id, alias, direccion, municipio, predeterminada, creado_por_id)
        VALUES (${porCambio}, 'Bodega', 'Carrera de la libreta 2', 'Municipio de la libreta', true, ${m.mensajeroA})`;
      const ts = [await tramite(m, { cia: porDefecto }), await tramite(m, { cia: porCambio })];
      const ot = await mandarARecoger(m, ts);
      for (const t of ts) await recoger(m, ot.item(t));
      const r = await cerrarOt(ot.otId, {
        firmante: FIRMANTE, pendientesComoNoEstaba: false,
        cambiosAFlit: [{ companiaId: porCambio, motivoLlegadaId: await motivo(m) }],
      }, ctxA(m), null);
      expect(r.body.lotes.map((l) => l.destino)).toEqual(['flit', 'flit']);
      for (const l of r.body.lotes) {
        const [a] = await m.tx`SELECT direccion_entrega, direccion_id, direccion_municipio FROM flito_logistica_actas WHERE traslado_id = ${l.trasladoId}`;
        expect({ ...a! }).toEqual({ direccion_entrega: 'Calle de la ficha 1', direccion_id: null, direccion_municipio: null });
      }
    });
  });
});

async function firmantes(m: MundoRecogida): Promise<number> {
  const [c] = await m.tx`SELECT count(*)::int AS n FROM flito_logistica_recogida_firmantes`;
  return c!.n as number;
}
async function lineasDeOrganismo(m: MundoRecogida, documentoIds: readonly string[]) {
  const filas = await m.tx`SELECT l.documento_id, a.firmante_id FROM flito_logistica_acta_lineas l JOIN flito_logistica_actas a ON a.id = l.acta_id
    WHERE l.punto = 'organismo' AND l.documento_id = ANY(${m.tx.array([...documentoIds])}::uuid[]) ORDER BY l.documento_id`;
  return filas.map((f) => [f.documento_id as string, f.firmante_id as string]);
}

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — cierre: lo que firma el organismo (B3, N1, N10)', () => {
  it('[B3] una LT ya firmada en el organismo, reversada a `generado` y vuelta a recoger: va en su lote y su tramo con su evento, sin otra línea de organismo ni otro firmante', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t, fresco] = [await tramite(m), await tramite(m)];
      // «Recoger licencias» la firmó en el organismo; Operaciones la reversó a `generado` (la reversa solo limpia `acta_id`).
      const doc = await documento(m, t, { estado: 'recogido', proveedor: m.A });
      const anterior = await db.transaction((tx) => registrarFirmanteYActasOrganismo(tx, {
        organismoCodigo: m.orgRuta, documentos: [{ id: doc, estado: 'recogido', companiaId: m.ciaA, tramiteId: t, proveedorId: m.A }],
        nombre: 'Firmante anterior', documento: null, imagen: imagenDesdeDataUrl(FIRMANTE.firma), lat: null, lng: null,
        mensajeroId: m.mensajeroA, proveedorLogisticaId: m.A, ahora: new Date(),
      }, ctxDe(m)));
      await reversar(doc, 'generado', 'Prueba: vuelve al pool', ctxDe(m));
      expect(await lineasDeOrganismo(m, [doc])).toEqual([[doc, anterior.firmanteId]]);

      const ot = await mandarARecoger(m, [t, fresco]);
      expect(ot.documento(t)).toBe(doc);
      await recoger(m, ot.item(t));
      await recoger(m, ot.item(fresco));
      const r = await cerrarOt(ot.otId, { firmante: FIRMANTE, cambiosAFlit: [], pendientesComoNoEstaba: false }, ctxA(m), null);
      expect([r.status, r.body.recogidos, r.body.lotes.map((l) => l.documentos)]).toEqual([200, 2, [2]]);

      // La firma nueva cubre solo la fresca; la reversada conserva su línea y su firmante.
      const [o] = await m.tx`SELECT firmante_id FROM flito_logistica_recogida_ots WHERE id = ${ot.otId}`;
      const nuevo = o!.firmante_id as string;
      expect(nuevo).not.toBe(anterior.firmanteId);
      expect(await lineasDeOrganismo(m, [doc, ot.documento(fresco)])).toEqual(
        [[doc, anterior.firmanteId], [ot.documento(fresco), nuevo]].sort((x, y) => (x[0]! < y[0]! ? -1 : 1)),
      );
      const docs = await m.tx`SELECT id, estado, recogida_firmante_id FROM flito_logistica_documentos WHERE id IN (${doc}, ${ot.documento(fresco)})`;
      // Las dos salen en el tramo `en_ruta` del lote (`despachado`), cada una con su firmante.
      expect(Object.fromEntries(docs.map((d) => [d.id, [d.estado, d.recogida_firmante_id]]))).toEqual({
        [doc]: ['despachado', anterior.firmanteId], [ot.documento(fresco)]: ['despachado', nuevo],
      });
      // Su evento de recogida y su tramo, como la fresca.
      for (const d of [doc, ot.documento(fresco)]) {
        expect((await eventosDe(m, d)).filter((e) => e.tipo === 'recogida' && e.payload?.otId === ot.otId)).toHaveLength(1);
      }
      const enTramo = await m.tx`SELECT tl.documento_id FROM flito_logistica_traslado_lts tl JOIN flito_logistica_traslados tr ON tr.id = tl.traslado_id
        WHERE tr.evento_origen = 'cierre_ot' AND tr.evento_ref = ${ot.otId}`;
      expect(enTramo.map((x) => x.documento_id).sort()).toEqual([doc, ot.documento(fresco)].sort());
    });
  });

  it('[N1] el recogido que salió del pool no se firma: sin nada más que firmar, cierra sin firma y la que llega no se guarda', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      for (const conFirma of [false, true]) {
        const t = await tramite(m);
        const ot = await mandarARecoger(m, [t]);
        await recoger(m, ot.item(t));
        // Otro flujo lo sacó del pool mientras estaba en la parada.
        await reversar(ot.documento(t), 'recogido', 'Prueba: lo movió otro flujo', ctxDe(m));
        const antes = await firmantes(m);

        const r = await cerrarOt(ot.otId, { ...(conFirma ? { firmante: FIRMANTE } : {}), cambiosAFlit: [], pendientesComoNoEstaba: false }, ctxA(m), null);
        expect([r.status, r.body.recogidos, r.body.lotes]).toEqual([200, 1, []]);
        const [o] = await m.tx`SELECT estado, firmante_id FROM flito_logistica_recogida_ots WHERE id = ${ot.otId}`;
        expect({ ...o }).toEqual({ estado: 'cerrada', firmante_id: null });
        expect(await firmantes(m)).toBe(antes);
        expect(await lineasDeOrganismo(m, [ot.documento(t)])).toEqual([]);
      }
    });
  });

  it('[N10] la LT pendiente de un extra exige la firma aunque no haya recogidos; la firma queda en la LT, sin acta', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      await marcarItem(ot.item(t), { resultado: 'no_estaba' }, ctxA(m), null);
      const placa = `Q${sello().slice(-6)}`;
      const [v] = await m.tx`INSERT INTO vehicles (plate) VALUES (${placa}) RETURNING id`;
      expect((await agregarExtra(ot.otId, { placa }, ctxA(m), null)).body.resultado).toBe('pendiente_tramite');
      const [pendiente] = await m.tx`SELECT id FROM flito_logistica_documentos WHERE vehiculo_id = ${v!.id} AND tipo = 'licencia_transito'`;
      const lt = pendiente!.id as string;

      const e = await rechazo(cerrarOt(ot.otId, { cambiosAFlit: [], pendientesComoNoEstaba: false }, ctxA(m), null));
      expect([e.status, e.codigo]).toEqual([400, 'FIRMA_REQUERIDA']);

      const r = await cerrarOt(ot.otId, { firmante: FIRMANTE, cambiosAFlit: [], pendientesComoNoEstaba: false }, ctxA(m), null);
      expect([r.status, r.body.recogidos, r.body.noEstaba, r.body.lotes]).toEqual([200, 0, 1, []]);
      const [o] = await m.tx`SELECT firmante_id FROM flito_logistica_recogida_ots WHERE id = ${ot.otId}`;
      expect(o!.firmante_id).not.toBeNull();
      const [d] = await m.tx`SELECT recogida_firmante_id, acta_organismo_pendiente FROM flito_logistica_documentos WHERE id = ${lt}`;
      expect({ ...d }).toEqual({ recogida_firmante_id: o!.firmante_id, acta_organismo_pendiente: true });
      expect(await lineasDeOrganismo(m, [lt])).toEqual([]);
      expect((await eventosDe(m, lt)).filter((x) => x.tipo === 'acta_organismo')).toEqual([expect.objectContaining({
        payload: expect.objectContaining({ firmanteId: o!.firmante_id, pendienteTramite: true }),
      })]);
    });
  });
});
