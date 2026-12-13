// Épica #15021, bloque 2 (B2a; delta §2 G2, PT4 y PT7) — El extra del mensajero contra PostgreSQL de verdad, dentro de una
// transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL): los cuatro resultados (`enlazado`, `reubicado`,
// `pendiente_tramite`, `duplicado`), `previo` en sus tres valores (`in_house`, `por_correo`, `otra_parada`), «lo físico
// manda», el duplicado con `item_relacionado_id`, la deduplicación (sin segunda novedad ni segundo aviso) y el 422 de una
// placa que no existe. Los datos son ficticios (placas generadas, sin propietarios).
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/firma-ruta') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, conMundo, ctxDe, lt, parametros, rechazo, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { FIRMANTE, ctxMensajero, eventosDe, mandarARecoger, placaDe } = await import('../helpers/ruta-mundo.js');
const { agregarExtra } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.extras.js');
const { marcarItem } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { cerrarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.cierre.js');
const { miRuta } = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');
const { aplicarAccionDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.acciones.js');

const ctxA = (m: MundoRecogida) => ctxMensajero(m, m.mensajeroA, m.A);
const extra = (m: MundoRecogida, otId: string, cuerpo: Parameters<typeof agregarExtra>[1], ctx = ctxA(m)) => agregarExtra(otId, cuerpo, ctx, null);

async function novedades(m: MundoRecogida, documentoId: string) {
  const filas = await m.tx`SELECT id, tipo, recogida_ot_id, documento_existente_id, item_relacionado_id, exclusion_id, creado_por_id
    FROM flito_logistica_recogida_novedades WHERE documento_id = ${documentoId} ORDER BY creado_en, id`;
  return filas.map((f) => ({ ...f }));
}
async function avisos(m: MundoRecogida, clave: string): Promise<number> {
  const [c] = await m.tx`SELECT count(*)::int AS n FROM flito_avisos_usuario WHERE clave = ${clave}`;
  return c!.n as number;
}
async function itemsExtra(m: MundoRecogida, otId: string) {
  const filas = await m.tx`SELECT id, documento_id, origen, estado, escaneado, agregado_por_id FROM flito_logistica_recogida_items
    WHERE recogida_ot_id = ${otId} AND origen = 'extra'`;
  return filas.map((f) => ({ ...f }));
}
/** Un documento del pool que el mensajero no lleva en su OT: la LT del trámite, ya materializada. */
async function ltDelPool(m: MundoRecogida, tramiteId: string): Promise<string> {
  const [d] = await m.tx`SELECT id FROM flito_logistica_documentos WHERE tramite_id = ${tramiteId} AND tipo = 'licencia_transito'`;
  return d!.id as string;
}

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — el extra (G2): enlazado', () => {
  it('una LT del pool por placa: ítem `extra` recogido en la parada, sin novedad; la parada lo relee en `extras`', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [enOt, libre] = [await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [enOt]);
      const placa = await placaDe(m, libre);

      const r = await extra(m, ot.otId, { placa });
      expect([r.status, r.body.resultado, r.body.previo, r.body.novedadId]).toEqual([200, 'enlazado', null, null]);
      expect(r.body.item).toMatchObject({ tramiteId: libre, estado: 'recogido', origen: 'extra', placa });
      const items = await itemsExtra(m, ot.otId);
      expect(items).toEqual([{ id: r.body.item!.itemId, documento_id: await ltDelPool(m, libre), origen: 'extra', estado: 'recogido', escaneado: false, agregado_por_id: m.mensajeroA }]);
      const parada = (await miRuta(ctxA(m))).paradas.find((p) => p.otId === ot.otId)!;
      expect(parada.extras).toEqual([expect.objectContaining({ resultado: 'enlazado', previo: null, itemId: r.body.item!.itemId, novedadId: null, placa })]);
      expect(parada.documentos.map((d) => d.tramiteId).sort()).toEqual([enOt, libre].sort());
    });
  });

  it('PT4: la placa con la LT esperada en ESTA parada es su «La recogí» (sin ítem nuevo); el escaneo completa solo lo vacío', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      const placa = await placaDe(m, t);
      const numeroLicencia = `LIC${sello()}`;

      const r = await extra(m, ot.otId, { escaneo: { placa, numeroLicencia, numeroLt: 'LT900' } });
      expect([r.body.resultado, r.body.item?.itemId, r.body.item?.estado]).toEqual(['enlazado', ot.item(t), 'recogido']);
      expect(await itemsExtra(m, ot.otId)).toEqual([]);
      const [item] = await m.tx`SELECT escaneado FROM flito_logistica_recogida_items WHERE id = ${ot.item(t)}`;
      expect(item!.escaneado).toBe(true);
      const [doc] = await m.tx`SELECT estado, numero_licencia, numero_lt FROM flito_logistica_documentos WHERE id = ${ot.documento(t)}`;
      expect({ ...doc }).toEqual({ estado: 'generado', numero_licencia: numeroLicencia, numero_lt: 'LT900' });

      // Ya recogido en su parada: otro extra de la misma placa es un no-op enlazado.
      const otra = await extra(m, ot.otId, { placa });
      expect([otra.body.resultado, otra.body.item?.itemId]).toEqual(['enlazado', ot.item(t)]);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — el extra: `previo` y «lo físico manda» (PT7)', () => {
  it.each(['in_house', 'por_correo'] as const)('excluida %s: revierte la exclusión, `previo` = %s y novedad `recogido_excluido`', async (accion) => {
    await conMundo(async (m) => {
      await parametros(m);
      const [enOt, excluida] = [await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [enOt]);
      await aplicarAccionDocumentos({ accion, documentos: [lt(excluida)], motivo: accion === 'in_house' ? 'Lo trae el cliente' : 'Llega por correo' }, ctxDe(m));
      const doc = await ltDelPool(m, excluida);

      const r = await extra(m, ot.otId, { placa: await placaDe(m, excluida) });
      expect([r.body.resultado, r.body.previo]).toEqual(['enlazado', accion]);
      const [excl] = await m.tx`SELECT id, revertida_en FROM flito_logistica_recogida_exclusiones WHERE documento_id = ${doc}`;
      expect(excl!.revertida_en).not.toBeNull();
      const n = await novedades(m, doc);
      expect(n).toEqual([expect.objectContaining({ tipo: 'recogido_excluido', recogida_ot_id: ot.otId, exclusion_id: excl!.id, creado_por_id: m.mensajeroA })]);
      expect(r.body.novedadId).toBe(n[0]!.id);
      expect((await eventosDe(m, doc)).filter((e) => e.tipo === 'exclusion_revertida').map((e) => e.payload?.otId)).toEqual([ot.otId]);
      const parada = (await miRuta(ctxA(m))).paradas.find((p) => p.otId === ot.otId)!;
      expect(parada.extras).toEqual([expect.objectContaining({ resultado: 'enlazado', previo: accion, novedadId: n[0]!.id })]);
    });
  });

  it('esperada en OTRA parada: reubicado, `previo` = otra_parada, el ítem de la otra OT queda `reubicado` y la novedad lo referencia', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [mia, ajena] = [await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [mia]);
      const otra = await mandarARecoger(m, [ajena], { mensajero: m.mensajeroA2 });

      const r = await extra(m, ot.otId, { placa: await placaDe(m, ajena) });
      expect([r.body.resultado, r.body.previo]).toEqual(['reubicado', 'otra_parada']);
      const [antiguo] = await m.tx`SELECT estado FROM flito_logistica_recogida_items WHERE id = ${otra.item(ajena)}`;
      expect(antiguo!.estado).toBe('reubicado');
      expect(await novedades(m, otra.documento(ajena))).toEqual([expect.objectContaining({
        id: r.body.novedadId, tipo: 'extra_reubicado', recogida_ot_id: ot.otId, item_relacionado_id: otra.item(ajena),
      })]);
      // La otra OT se bloquea junto con esta (`ORDER BY id`) pero no cambia de estado: solo pierde ese documento.
      const [o2] = await m.tx`SELECT estado FROM flito_logistica_recogida_ots WHERE id = ${otra.otId}`;
      expect(o2!.estado).toBe('enviada');
      expect((await miRuta(ctxMensajero(m, m.mensajeroA2, m.A))).paradas.find((p) => p.otId === otra.otId)!.documentos).toEqual([]);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — el extra: pendiente de trámite, duplicado y 422', () => {
  it('placa sin trámite: LT pendiente (sin dueño, `recogido`) y novedad `extra_sin_tramite`; el segundo extra no duplica nada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      const placa = `Q${sello().slice(-6)}`;
      const [v] = await m.tx`INSERT INTO vehicles (plate) VALUES (${placa}) RETURNING id`;

      const r = await extra(m, ot.otId, { placa });
      expect([r.body.resultado, r.body.previo, r.body.item]).toEqual(['pendiente_tramite', null, null]);
      const [doc] = await m.tx`SELECT id, tramite_id, estado, compania_id, proveedor_logistica_id, organismo_codigo FROM flito_logistica_documentos
        WHERE vehiculo_id = ${v!.id} AND tipo = 'licencia_transito'`;
      expect({ ...doc, id: undefined }).toEqual({ id: undefined, tramite_id: null, estado: 'recogido', compania_id: null, proveedor_logistica_id: null, organismo_codigo: m.orgRuta });
      const n = await novedades(m, doc!.id as string);
      expect(n).toEqual([expect.objectContaining({ id: r.body.novedadId, tipo: 'extra_sin_tramite', recogida_ot_id: ot.otId })]);
      expect(await eventosDe(m, doc!.id as string)).toEqual([expect.objectContaining({
        tipo: 'recogida', estadoAnterior: null, estadoNuevo: 'recogido', payload: expect.objectContaining({ otId: ot.otId, pendienteTramite: true }),
      })]);
      const clave = `novedad_recogida:${r.body.novedadId}`;
      const avisosAntes = await avisos(m, clave);
      expect(avisosAntes).toBeGreaterThan(0);

      const otra = await extra(m, ot.otId, { placa });
      expect([otra.body.resultado, otra.body.novedadId]).toEqual(['pendiente_tramite', r.body.novedadId]);
      expect(await m.tx`SELECT id FROM flito_logistica_documentos WHERE vehiculo_id = ${v!.id}`).toHaveLength(1);
      expect(await novedades(m, doc!.id as string)).toHaveLength(1);
      expect(await avisos(m, clave)).toBe(avisosAntes);
      const parada = (await miRuta(ctxA(m))).paradas.find((p) => p.otId === ot.otId)!;
      expect(parada.extras).toEqual([expect.objectContaining({ resultado: 'pendiente_tramite', itemId: null, novedadId: r.body.novedadId, placa })]);
    });
  });

  it('ya salió en otra recogida: duplicado con `item_relacionado_id` y `documento_existente_id`; repetirlo no crea otra novedad', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t, mia] = [await tramite(m), await tramite(m)];
      const antes = await mandarARecoger(m, [t], { mensajero: m.mensajeroA2 });
      const ctxA2 = ctxMensajero(m, m.mensajeroA2, m.A);
      await marcarItem(antes.item(t), { resultado: 'recogido' }, ctxA2, null);
      await cerrarOt(antes.otId, { firmante: FIRMANTE, cambiosAFlit: [], pendientesComoNoEstaba: true }, ctxA2, null);
      const ot = await mandarARecoger(m, [mia]);

      const r = await extra(m, ot.otId, { placa: await placaDe(m, t) });
      expect([r.body.resultado, r.body.previo, r.body.item]).toEqual(['duplicado', null, null]);
      const doc = antes.documento(t);
      expect(await novedades(m, doc)).toEqual([expect.objectContaining({
        id: r.body.novedadId, tipo: 'duplicado', recogida_ot_id: ot.otId, documento_existente_id: doc, item_relacionado_id: antes.item(t),
      })]);
      expect(await itemsExtra(m, ot.otId)).toEqual([]);

      const otra = await extra(m, ot.otId, { placa: await placaDe(m, t) });
      expect([otra.body.resultado, otra.body.novedadId]).toEqual(['duplicado', r.body.novedadId]);
      expect(await novedades(m, doc)).toHaveLength(1);
    });
  });

  it('una placa que no existe → 422 LICENCIA_NO_ENCONTRADA con el id de la OT, sin escribir nada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      const e = await rechazo(extra(m, ot.otId, { placa: `W${sello().slice(-6)}` }));
      expect([e.status, e.codigo]).toEqual([422, 'LICENCIA_NO_ENCONTRADA']);
      expect(e).toMatchObject({ otId: ot.otId });
      const [o] = await m.tx`SELECT estado FROM flito_logistica_recogida_ots WHERE id = ${ot.otId}`;
      expect(o!.estado).toBe('enviada');
    });
  });

  it('a la OT de otro proveedor: 403 sin escribir', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t, libre] = [await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [t]);
      const e = await rechazo(extra(m, ot.otId, { placa: await placaDe(m, libre) }, ctxMensajero(m, m.mensajeroB, m.B)));
      expect(e.message).toBe('Sin permisos');
      expect(await itemsExtra(m, ot.otId)).toEqual([]);
    });
  });
});
