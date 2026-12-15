// Épica #15021 (ADR-0062; diseño §3.6 «Devolver a pendientes y "Liberar OT"», D2 y [OT-ABIERTA]) — contra PostgreSQL de
// verdad, dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL): devolución parcial y total, cascada
// OT → `liberada` y recogida → `anulada`, todo o nada con una OT ya empezada o cerrada, «Liberar OT» y la traza.
//
// Los estados `iniciada` y `cerrada` los pone el mensajero en el bloque 2: aquí son un fixture (UPDATE de la OT).
import { describe, it, expect, vi } from 'vitest';
import type { AsignacionOtCuerpo, LlaveDocumento } from '@operaciones/shared-types';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, conMundo, conteos, ctxDe, lt, organismo, parametros, rechazo, tramite } = await import('../helpers/recogida-mundo.js');
const { db } = await import('../../src/db/client.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { devolverDocumentos, liberarOt, motivoNoDevolvible } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.devolucion.js');
const { clasificarLlaves } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');

const asig = (organismoCodigo: string, proveedorLogisticaId: string, mensajeroId: number): AsignacionOtCuerpo =>
  ({ organismoCodigo, proveedorLogisticaId, mensajeroId });
const enviar = (m: MundoRecogida, documentos: LlaveDocumento[], asignaciones = [asig(m.orgRuta, m.A, m.mensajeroA)]) =>
  enviarRecogida({ documentos, asignaciones }, ctxDe(m));
const detalle = (e: { extra?: unknown }) => (e.extra as { documentos: Array<Record<string, unknown>> }).documentos;

async function situacion(l: LlaveDocumento) {
  return (await clasificarLlaves(db, [l])).get(`${l.tramiteId}|${l.tipoDocumento}`)?.situacion ?? null;
}

async function ot(m: MundoRecogida, id: string) {
  const [f] = await m.tx`SELECT estado, version, liberada_en, liberada_por_id FROM flito_logistica_recogida_ots WHERE id = ${id}`;
  return { ...f };
}

async function recogida(m: MundoRecogida, id: string) {
  const [f] = await m.tx`SELECT estado, anulada_en, anulada_por_id FROM flito_logistica_recogidas WHERE id = ${id}`;
  return { ...f };
}

async function itemDe(m: MundoRecogida, tramiteId: string) {
  const filas = await m.tx`SELECT i.estado, i.devuelto_en, i.devuelto_por_id, i.motivo_devolucion, i.recogida_ot_id FROM flito_logistica_recogida_items i
    JOIN flito_logistica_documentos d ON d.id = i.documento_id WHERE d.tramite_id = ${tramiteId} AND d.tipo = 'licencia_transito'
    ORDER BY (i.estado = 'esperado'), i.id`;
  return filas.map((f) => ({ ...f }));
}

/** Fixture del bloque 2: el mensajero empezó (o cerró) la OT. */
async function marcarOt(m: MundoRecogida, id: string, estado: 'iniciada' | 'cerrada') {
  if (estado === 'iniciada') await m.tx`UPDATE flito_logistica_recogida_ots SET estado = 'iniciada', iniciada_en = now() WHERE id = ${id}`;
  else await m.tx`UPDATE flito_logistica_recogida_ots SET estado = 'cerrada', iniciada_en = now(), cerrada_en = now() WHERE id = ${id}`;
}

describe('Épica #15021 — motivoNoDevolvible (pura)', () => {
  it('solo una OT `enviada` admite devoluciones', () => {
    expect(['enviada', 'iniciada', 'cerrada', 'liberada', undefined].map(motivoNoDevolvible))
      .toEqual([null, 'ot_iniciada', 'ot_cerrada', 'no_en_ot', 'no_en_ot']);
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — devolver a pendientes (D2)', () => {
  it('devolver uno de una OT `enviada`: el ítem queda `devuelto` con quién, cuándo y el motivo; el documento vuelve por enviar; la OT sigue con el resto', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t1 = await tramite(m);
      const t2 = await tramite(m);
      const envio = await enviar(m, [lt(t1), lt(t2)]);
      const otId = envio.ots[0]!.id;

      expect(await devolverDocumentos({ documentos: [lt(t1)], motivo: '  No alcanzó  ' }, ctxDe(m)))
        .toEqual({ devueltos: 1, otsLiberadas: [], recogidasAnuladas: [] });
      const [item] = await itemDe(m, t1);
      expect(item).toMatchObject({ estado: 'devuelto', devuelto_por_id: m.operador, motivo_devolucion: 'No alcanzó', recogida_ot_id: otId });
      expect(item!.devuelto_en).not.toBeNull();
      expect(await situacion(lt(t1))).toBe('por_enviar');
      expect(await situacion(lt(t2))).toBe('en_ot');
      // Devolución parcial: la OT sigue `enviada` y su versión no sube (supuesto 24).
      expect(await ot(m, otId)).toEqual({ estado: 'enviada', version: 0, liberada_en: null, liberada_por_id: null });
      expect((await recogida(m, envio.recogidaId)).estado).toBe('enviada');

      // Un evento `devuelto_de_ot` por documento, con ids y el motivo; el documento sigue `generado`.
      const eventos = await m.tx`SELECT e.tipo, e.estado_anterior, e.estado_nuevo, e.motivo, e.payload FROM flito_logistica_documento_eventos e
        JOIN flito_logistica_documentos d ON d.id = e.documento_id WHERE d.tramite_id = ${t1} AND e.tipo = 'devuelto_de_ot'`;
      expect(eventos.map((e) => ({ ...e }))).toEqual([{
        tipo: 'devuelto_de_ot', estado_anterior: 'generado', estado_nuevo: 'generado', motivo: 'No alcanzó',
        payload: { recogidaId: envio.recogidaId, otId },
      }]);
    });
  });

  it('el último documento de la OT la deja `liberada` (versión +1); si era la última OT viva, la recogida pasa a `anulada`, en el mismo instante', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t1 = await tramite(m);
      const t2 = await tramite(m);
      const envio = await enviar(m, [lt(t1), lt(t2)]);
      const otId = envio.ots[0]!.id;
      await devolverDocumentos({ documentos: [lt(t1)] }, ctxDe(m));

      expect(await devolverDocumentos({ documentos: [lt(t2)] }, ctxDe(m)))
        .toEqual({ devueltos: 1, otsLiberadas: [otId], recogidasAnuladas: [envio.recogidaId] });
      const o = await ot(m, otId);
      const r = await recogida(m, envio.recogidaId);
      const [item] = await itemDe(m, t2);
      expect([o.estado, o.version, o.liberada_por_id, r.estado, r.anulada_por_id, item!.motivo_devolucion])
        .toEqual(['liberada', 1, m.operador, 'anulada', m.operador, null]);
      expect(new Set([String(o.liberada_en), String(r.anulada_en), String(item!.devuelto_en)]).size).toBe(1);
    });
  });

  it('documentos de dos OT en una petición: libera la que queda vacía y la recogida sigue viva con la otra', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const org2 = await organismo(m.tx, true);
      const a = await tramite(m);
      const b1 = await tramite(m, { org: org2 });
      const b2 = await tramite(m, { org: org2 });
      const envio = await enviar(m, [lt(a), lt(b1), lt(b2)], [asig(m.orgRuta, m.A, m.mensajeroA), asig(org2, m.A, m.mensajeroA2)]);
      const otDe = (org: string) => envio.ots.find((o) => o.organismoCodigo === org)!.id;

      expect(await devolverDocumentos({ documentos: [lt(a), lt(b1)], motivo: 'Cambio de plan' }, ctxDe(m)))
        .toEqual({ devueltos: 2, otsLiberadas: [otDe(m.orgRuta)], recogidasAnuladas: [] });
      expect((await ot(m, otDe(org2))).estado).toBe('enviada');
      expect((await recogida(m, envio.recogidaId)).estado).toBe('enviada');
    });
  });

  it('todo o nada: con un documento de una OT `iniciada` o `cerrada` → 409 `DOCUMENTOS_NO_DEVOLVIBLES` (solo ids) y no se devuelve ninguno', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const org2 = await organismo(m.tx, true);
      const org3 = await organismo(m.tx, true);
      const libre = await tramite(m);
      const iniciado = await tramite(m, { org: org2 });
      const cerrado = await tramite(m, { org: org3 });
      const envio = await enviar(m, [lt(libre), lt(iniciado), lt(cerrado)],
        [asig(m.orgRuta, m.A, m.mensajeroA), asig(org2, m.A, m.mensajeroA), asig(org3, m.A, m.mensajeroA)]);
      await marcarOt(m, envio.ots.find((o) => o.organismoCodigo === org2)!.id, 'iniciada');
      await marcarOt(m, envio.ots.find((o) => o.organismoCodigo === org3)!.id, 'cerrada');
      const antes = await conteos(m);

      const e = await rechazo(devolverDocumentos({ documentos: [lt(libre), lt(iniciado), lt(cerrado)] }, ctxDe(m)));
      expect([e.status, e.codigo]).toEqual([409, 'DOCUMENTOS_NO_DEVOLVIBLES']);
      expect(detalle(e)).toEqual([{ ...lt(iniciado), motivo: 'ot_iniciada' }, { ...lt(cerrado), motivo: 'ot_cerrada' }]);
      expect(detalle(e).every((d) => Object.keys(d).sort().join() === 'motivo,tipoDocumento,tramiteId')).toBe(true);
      expect(await conteos(m)).toEqual(antes);
      expect((await itemDe(m, libre)).map((i) => i.estado)).toEqual(['esperado']);
    });
  });

  it('el segundo clic sobre un documento ya devuelto (o uno que nunca estuvo en una OT) → 409 `no_en_ot`', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const nunca = await tramite(m);
      await enviar(m, [lt(t)]);
      await devolverDocumentos({ documentos: [lt(t)] }, ctxDe(m));
      const e = await rechazo(devolverDocumentos({ documentos: [lt(t), lt(nunca)] }, ctxDe(m)));
      expect([e.status, e.codigo, detalle(e)]).toEqual([409, 'DOCUMENTOS_NO_DEVOLVIBLES', [{ ...lt(t), motivo: 'no_en_ot' }, { ...lt(nunca), motivo: 'no_en_ot' }]]);
    });
  });

  it('a una OT enviada no se le agrega nada: el documento devuelto sale en el siguiente envío, en una OT nueva', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t1 = await tramite(m);
      const t2 = await tramite(m);
      const primero = await enviar(m, [lt(t1), lt(t2)]);
      await devolverDocumentos({ documentos: [lt(t1)] }, ctxDe(m));
      const segundo = await enviar(m, [lt(t1)]);
      expect(segundo.ots[0]!.id).not.toBe(primero.ots[0]!.id);
      expect((await itemDe(m, t1)).map((i) => [i.estado, i.recogida_ot_id])).toEqual([['devuelto', primero.ots[0]!.id], ['esperado', segundo.ots[0]!.id]]);
      expect(await situacion(lt(t1))).toBe('en_ot');
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — «Liberar OT» [OT-ABIERTA]', () => {
  it('devuelve todos los documentos vigentes de la OT con el motivo, la libera y anula la recogida si era la última', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const org2 = await organismo(m.tx, true);
      const a1 = await tramite(m); const a2 = await tramite(m);
      const b = await tramite(m, { org: org2 });
      const envio = await enviar(m, [lt(a1), lt(a2), lt(b)], [asig(m.orgRuta, m.A, m.mensajeroA), asig(org2, m.A, m.mensajeroA)]);
      const otDe = (org: string) => envio.ots.find((o) => o.organismoCodigo === org)!.id;

      expect(await liberarOt(otDe(m.orgRuta), ' Sin mensajero hoy ', ctxDe(m)))
        .toEqual({ devueltos: 2, otsLiberadas: [otDe(m.orgRuta)], recogidasAnuladas: [] });
      expect((await itemDe(m, a1))[0]).toMatchObject({ estado: 'devuelto', motivo_devolucion: 'Sin mensajero hoy' });
      expect(await liberarOt(otDe(org2), 'Sin mensajero hoy', ctxDe(m)))
        .toEqual({ devueltos: 1, otsLiberadas: [otDe(org2)], recogidasAnuladas: [envio.recogidaId] });
      expect([await situacion(lt(a1)), await situacion(lt(a2)), await situacion(lt(b))]).toEqual(['por_enviar', 'por_enviar', 'por_enviar']);
    });
  });

  it('responde 409 con la OT `iniciada`, `cerrada` o `liberada`, y 404 si no existe', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const org2 = await organismo(m.tx, true);
      const org3 = await organismo(m.tx, true);
      const [t1, t2, t3] = [await tramite(m), await tramite(m, { org: org2 }), await tramite(m, { org: org3 })];
      const envio = await enviar(m, [lt(t1), lt(t2), lt(t3)],
        [asig(m.orgRuta, m.A, m.mensajeroA), asig(org2, m.A, m.mensajeroA), asig(org3, m.A, m.mensajeroA)]);
      const otDe = (org: string) => envio.ots.find((o) => o.organismoCodigo === org)!.id;
      await marcarOt(m, otDe(org2), 'iniciada');
      await marcarOt(m, otDe(org3), 'cerrada');
      await liberarOt(otDe(m.orgRuta), 'Primera', ctxDe(m));

      // En serie: cada llamada abre su SAVEPOINT en la misma conexión.
      const errores = [
        await rechazo(liberarOt(otDe(org2), 'Motivo', ctxDe(m))), await rechazo(liberarOt(otDe(org3), 'Motivo', ctxDe(m))),
        await rechazo(liberarOt(otDe(m.orgRuta), 'Otra vez', ctxDe(m))),
        await rechazo(liberarOt('00000000-0000-4000-8000-000000000000', 'Motivo', ctxDe(m))),
      ];
      expect(errores.map((e) => [e.status, e.codigo])).toEqual([[409, 'OT_INICIADA'], [409, 'OT_CERRADA'], [409, 'OT_LIBERADA'], [404, 'OT_NO_ENCONTRADA']]);
    });
  });
});
