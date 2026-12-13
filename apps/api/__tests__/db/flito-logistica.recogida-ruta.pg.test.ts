// Épica #15021, bloque 2 (B2a; delta §2 G1, G8, R2, R9 y PT7) — La ruta del mensajero contra PostgreSQL de verdad, dentro
// de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · `GET /mi-ruta` (`MiRutaDto`): paradas propias con sus documentos vivos, las ajenas solo con `operaAjenas`, sin
//     devueltos ni OT liberadas, y los motivos de llegada sin los del sistema.
//   · [P2] marcar: `esperado → recogido | no_estaba` y `recogido ↔ no_estaba`; lo mismo dos veces no cambia nada; la
//     primera escritura inicia la OT; el número de la LT completa el documento solo si estaba vacío. Marcar NO toca el
//     estado del documento ni deja evento (los eventos son del cierre).
//   · R2: un documento `recogido` en una OT abierta sigue «en OT» en «Hoy»: no se reenvía ni se excluye.
//   · R9/PT5: 409 `OT_REASIGNADA` al mensajero del proveedor que ya no la tiene; 403 a cualquier otro.
//   · G8: una réplica con la misma clave no vuelve a ejecutar; un 409 no queda bajo la clave.
//   · [PT7] «La recogí» corrige un «No estaba»: lo físico manda sobre la exclusión y sobre la otra OT; si ya salió, 409
//     `DOCUMENTO_YA_RECOGIDO` que deja confirmada la novedad `duplicado` con su aviso (copy de PT2: «Operaciones verá la
//     novedad»), sin repetirla al reintentar.
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/firma-ruta') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, conMundo, ctxDe, lt, parametros, rechazo, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { ctxMensajero, eventosDe, mandarARecoger, placaDe } = await import('../helpers/ruta-mundo.js');
const { marcarItem } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { cerrarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.cierre.js');
const { miRuta } = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');
const { poolHoy } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { devolverDocumentos, liberarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.devolucion.js');
const { aplicarAccionDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.acciones.js');
const { AlcanceAjenoError } = await import('../../src/shared/alcance-filas.js');

const ctxA = (m: MundoRecogida) => ctxMensajero(m, m.mensajeroA, m.A);
type EscaneoManual = { placa: string; numeroLicencia: string; numeroLt: string };
const marcar = (m: MundoRecogida, itemId: string, resultado: 'recogido' | 'no_estaba', o: { numeroLt?: string; escaneo?: EscaneoManual; clave?: string | null; ctx?: ReturnType<typeof ctxA> } = {}) =>
  marcarItem(itemId, { resultado, ...(o.numeroLt ? { numeroLt: o.numeroLt } : {}), ...(o.escaneo ? { escaneo: o.escaneo } : {}) }, o.ctx ?? ctxA(m), o.clave ?? null);

async function filaItem(m: MundoRecogida, itemId: string) {
  const [f] = await m.tx`SELECT estado, marcado_por_id, marcado_en FROM flito_logistica_recogida_items WHERE id = ${itemId}`;
  return f!;
}
async function filaOt(m: MundoRecogida, otId: string) {
  const [f] = await m.tx`SELECT estado, iniciada_por_id, version FROM flito_logistica_recogida_ots WHERE id = ${otId}`;
  return { ...f! };
}
async function filaDoc(m: MundoRecogida, documentoId: string) {
  const [f] = await m.tx`SELECT estado, numero_lt FROM flito_logistica_documentos WHERE id = ${documentoId}`;
  return { ...f! };
}

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — «Mi ruta» (G1)', () => {
  it('paradas propias con sus documentos vivos; sin devueltos; ajenas solo con operaAjenas y sin liberadas; motivos sin los del sistema', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t1, t2, t3] = [await tramite(m), await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [t1, t2]);
      const otA2 = await mandarARecoger(m, [t3], { mensajero: m.mensajeroA2 });
      await devolverDocumentos({ documentos: [lt(t2)], motivo: 'No alcanzó' }, ctxDe(m));

      const r = await miRuta(ctxA(m));
      expect(Date.parse(r.generadoEn)).not.toBeNaN();
      expect(r.paradas.map((p) => p.otId)).toEqual([ot.otId]);
      const [p] = r.paradas;
      expect(p).toMatchObject({
        estado: 'enviada', iniciadaEn: null, organismo: { codigo: m.orgRuta }, mensajero: { id: m.mensajeroA },
        recogida: { id: ot.recogidaId, numero: ot.numero }, extras: [],
      });
      expect(p!.documentos).toEqual([expect.objectContaining({
        itemId: ot.item(t1), tramiteId: t1, tipoDocumento: 'licencia_transito', estado: 'esperado', origen: 'envio', marcadoEn: null,
        compania: expect.objectContaining({ id: m.ciaA, logisticaDestino: 'flit' }),
      })]);

      // Con la función de operar ajenas, todas las del alcance (las del proveedor A); sin la liberada.
      const ajenas = await miRuta(ctxMensajero(m, m.mensajeroA, m.A, true));
      expect(ajenas.paradas.map((x) => x.otId).sort()).toEqual([ot.otId, otA2.otId].sort());
      await liberarOt(otA2.otId, 'Se reasigna mañana', ctxDe(m));
      expect((await miRuta(ctxMensajero(m, m.mensajeroA, m.A, true))).paradas.map((x) => x.otId)).toEqual([ot.otId]);
      // El mensajero de otro proveedor, aunque opere ajenas, no ve las del proveedor A.
      expect((await miRuta(ctxMensajero(m, m.mensajeroB, m.B, true))).paradas).toEqual([]);

      const sistema = await m.tx`SELECT id FROM flito_logistica_motivos_llegada WHERE clave IS NOT NULL`;
      expect(sistema.length).toBeGreaterThan(0);
      const ofrecidos = new Set(r.motivosLlegada.map((x) => x.id));
      expect(sistema.filter((s) => ofrecidos.has(s.id as string))).toEqual([]);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — marcar un documento [P2]', () => {
  it('las cuatro transiciones; lo mismo dos veces no cambia nada; la primera escritura inicia la OT; sin eventos ni cambio de estado del documento', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      const item = ot.item(t);
      const doc = ot.documento(t);
      const eventosAntes = await eventosDe(m, doc);
      const versionAntes = (await filaOt(m, ot.otId)).version as number;

      const r1 = await marcar(m, item, 'recogido');
      expect([r1.status, r1.replica, r1.body.estado, r1.body.itemId]).toEqual([200, false, 'recogido', item]);
      expect(await filaOt(m, ot.otId)).toEqual({ estado: 'iniciada', iniciada_por_id: m.mensajeroA, version: versionAntes + 1 });
      const marcado = (await filaItem(m, item)).marcado_en as Date;

      const r2 = await marcar(m, item, 'recogido');
      expect(r2.body.estado).toBe('recogido');
      expect((await filaItem(m, item)).marcado_en).toEqual(marcado);
      expect((await filaOt(m, ot.otId)).version).toBe(versionAntes + 1);

      // [N6] «No estaba» no escribe el número leído; «La recogí» lo escribe, solo donde estaba vacío. El estado del
      // documento no cambia hasta el cierre.
      expect((await marcar(m, item, 'no_estaba', { numeroLt: 'LT-B2A-1' })).body.estado).toBe('no_estaba');
      expect(await filaDoc(m, doc)).toEqual({ estado: 'generado', numero_lt: null });
      expect((await marcar(m, item, 'recogido', { numeroLt: 'LT-OTRO' })).body.estado).toBe('recogido');
      expect((await marcar(m, item, 'no_estaba')).body.estado).toBe('no_estaba');
      expect((await marcar(m, item, 'recogido', { numeroLt: 'LT-TERCERO' })).body.estado).toBe('recogido');
      expect(await filaDoc(m, doc)).toEqual({ estado: 'generado', numero_lt: 'LT-OTRO' });
      expect(await eventosDe(m, doc)).toEqual(eventosAntes);

      const otro = await tramite(m);
      const ot2 = await mandarARecoger(m, [otro]);
      expect((await marcar(m, ot2.item(otro), 'no_estaba')).body.estado).toBe('no_estaba');
    });
  });

  it('[N6] `escaneado` solo si el escaneo es de esa licencia (placa o n.º de licencia); otro escaneo marca igual, sin error', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t1, t2, t3, t4] = [await tramite(m), await tramite(m), await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [t1, t2, t3, t4]);
      const escaneado = async (itemId: string) =>
        (await m.tx`SELECT escaneado FROM flito_logistica_recogida_items WHERE id = ${itemId}`)[0]!.escaneado as boolean;
      const manual = (placa: string, numeroLicencia = `LIC${sello()}`): EscaneoManual => ({ placa, numeroLicencia, numeroLt: `LT${sello()}` });

      // La placa del vehículo de ese documento (con guion: se normaliza igual que en «Recoger licencias»).
      const p2 = await placaDe(m, t2);
      const r2 = await marcar(m, ot.item(t2), 'recogido', { escaneo: manual(`${p2.slice(0, 3)}-${p2.slice(3)}`) });
      expect([r2.status, r2.body.estado, await escaneado(ot.item(t2))]).toEqual([200, 'recogido', true]);

      // El n.º de licencia del documento, con una placa que no es la suya.
      const lic = `LIC${sello()}`;
      await m.tx`UPDATE flito_logistica_documentos SET numero_licencia = ${lic} WHERE id = ${ot.documento(t3)}`;
      const r3 = await marcar(m, ot.item(t3), 'recogido', { escaneo: manual(await placaDe(m, t1), lic) });
      expect([r3.status, await escaneado(ot.item(t3))]).toEqual([200, true]);

      // El escaneo de otra licencia (la placa de t1) marca el ítem igual, sin `escaneado` ni código nuevo.
      const r4 = await marcar(m, ot.item(t4), 'recogido', { escaneo: manual(await placaDe(m, t1)) });
      expect([r4.status, r4.body.estado, await escaneado(ot.item(t4))]).toEqual([200, 'recogido', false]);
      // Un escaneo ilegible tampoco es un error: cuenta como «no coincide».
      const r1 = await marcar(m, ot.item(t1), 'no_estaba', { escaneo: { placa: await placaDe(m, t1), numeroLicencia: lic, numeroLt: 'SIN-PREFIJO' } });
      expect([r1.status, r1.body.estado, await escaneado(ot.item(t1))]).toEqual([200, 'no_estaba', false]);
    });
  });

  it('AC3: «No estaba» vuelve a «Hoy» en el acto, por enviar y con su mismo contador; la OT lo cuenta; «La recogí» lo devuelve a «en OT»', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m, { aprobado: new Date(Date.now() - 6 * 86_400_000) });
      const filtro = { companiaIds: [m.ciaA] };
      const delPool = (h: Awaited<ReturnType<typeof poolHoy>>) =>
        h.documentos.find((d) => d.tramiteId === t && d.tipoDocumento === 'licencia_transito');
      const dias = delPool(await poolHoy(filtro))!.dias;

      const ot = await mandarARecoger(m, [t]);
      expect(delPool(await poolHoy(filtro))?.situacion).toBe('en_ot');
      await marcar(m, ot.item(t), 'no_estaba');
      const hoy = await poolHoy(filtro);
      expect(delPool(hoy)).toMatchObject({ situacion: 'por_enviar', dias });
      expect(hoy.ots.find((o) => o.id === ot.otId)?.cifras).toMatchObject({ noEstaba: 1 });

      await marcar(m, ot.item(t), 'recogido');
      expect(delPool(await poolHoy(filtro))?.situacion).toBe('en_ot');
    });
  });

  it('R2: un documento `recogido` en una OT abierta sigue «en OT» en «Hoy»: no se reenvía ni se excluye', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      await marcar(m, ot.item(t), 'recogido');
      const hoy = await poolHoy({ companiaIds: [m.ciaA] });
      expect(hoy.documentos.find((d) => d.tramiteId === t && d.tipoDocumento === 'licencia_transito')?.situacion).toBe('en_ot');
      const reenvio = await rechazo(enviarRecogida({
        documentos: [lt(t)], asignaciones: [{ organismoCodigo: m.orgRuta, proveedorLogisticaId: m.A, mensajeroId: m.mensajeroA2 }],
      }, ctxDe(m)));
      expect(reenvio.status).toBe(409);
      // «Lo gestiona el cliente» lo OMITE por estar en OT (bloque 1: la acción omite, no rechaza) y no crea la exclusión.
      const exclusion = await aplicarAccionDocumentos({ accion: 'in_house', documentos: [lt(t)], motivo: 'Lo trae el cliente' }, ctxDe(m));
      expect(exclusion).toEqual({ aplicados: 0, omitidos: [expect.objectContaining({ tramiteId: t, motivo: 'en_ot' })] });
      expect(await m.tx`SELECT id FROM flito_logistica_recogida_exclusiones WHERE documento_id = ${ot.documento(t)}`).toHaveLength(0);
    });
  });

  it('el ítem devuelto, la OT liberada y la cerrada responden su 409 con los ids; un ítem que no existe, 404', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t1, t2] = [await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [t1, t2]);
      await devolverDocumentos({ documentos: [lt(t1)], motivo: 'No alcanzó' }, ctxDe(m));
      const devuelto = await rechazo(marcar(m, ot.item(t1), 'recogido'));
      expect([devuelto.status, devuelto.codigo]).toEqual([409, 'ITEM_DEVUELTO']);
      expect(devuelto).toMatchObject({ otId: ot.otId, itemId: ot.item(t1) });

      await cerrarOt(ot.otId, { cambiosAFlit: [], pendientesComoNoEstaba: true }, ctxA(m), null);
      const cerrada = await rechazo(marcar(m, ot.item(t2), 'recogido'));
      expect([cerrada.status, cerrada.codigo]).toEqual([409, 'OT_CERRADA']);

      const t3 = await tramite(m);
      const ot3 = await mandarARecoger(m, [t3]);
      await liberarOt(ot3.otId, 'Se reasigna mañana', ctxDe(m));
      const liberada = await rechazo(marcar(m, ot3.item(t3), 'recogido'));
      expect([liberada.status, liberada.codigo]).toEqual([409, 'OT_LIBERADA']);

      const noExiste = await rechazo(marcar(m, '15021000-0000-4000-8000-00000000dead', 'recogido'));
      expect([noExiste.status, noExiste.codigo]).toEqual([404, 'ITEM_NO_ENCONTRADO']);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — R9/PT5: quién escribe en la OT', () => {
  it('409 OT_REASIGNADA al otro mensajero del proveedor; 403 al de otro proveedor, a Operaciones sin operar ajenas y al mensajero sin proveedor', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      const item = ot.item(t);

      const reasignada = await rechazo(marcar(m, item, 'recogido', { ctx: ctxMensajero(m, m.mensajeroA2, m.A) }));
      expect([reasignada.status, reasignada.codigo]).toEqual([409, 'OT_REASIGNADA']);
      expect(reasignada).toMatchObject({ otId: ot.otId });
      for (const ctx of [ctxMensajero(m, m.mensajeroB, m.B), ctxDe(m), ctxDe(m, m.mensajeroFlito)]) {
        expect(await rechazo(marcar(m, item, 'recogido', { ctx }))).toBeInstanceOf(AlcanceAjenoError);
      }
      // Nada de lo rechazado tocó el ítem ni la OT.
      expect((await filaItem(m, item)).estado).toBe('esperado');
      expect((await filaOt(m, ot.otId)).estado).toBe('enviada');

      // Con la función de operar ajenas, otro mensajero del proveedor sí escribe.
      expect((await marcar(m, item, 'recogido', { ctx: ctxMensajero(m, m.mensajeroA2, m.A, true) })).body.estado).toBe('recogido');
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — `Idempotency-Key` (G8, R3)', () => {
  it('la misma clave replica el 2xx sin volver a ejecutar; un 409 no queda bajo la clave y el reintento con ella ejecuta', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t1, t2] = [await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [t1, t2]);
      const clave = `${m.mensajeroA}:recogida-marcar:${ot.item(t1)}:k-${sello()}`;

      const primera = await marcar(m, ot.item(t1), 'recogido', { clave });
      const marcado = (await filaItem(m, ot.item(t1))).marcado_en;
      const replica = await marcar(m, ot.item(t1), 'recogido', { clave });
      expect([replica.replica, replica.status, replica.body]).toEqual([true, 200, JSON.parse(JSON.stringify(primera.body))]);
      expect((await filaItem(m, ot.item(t1))).marcado_en).toEqual(marcado);

      const claveA2 = `${m.mensajeroA2}:recogida-marcar:${ot.item(t2)}:k-${sello()}`;
      expect((await rechazo(marcar(m, ot.item(t2), 'recogido', { clave: claveA2, ctx: ctxMensajero(m, m.mensajeroA2, m.A) }))).codigo).toBe('OT_REASIGNADA');
      const guardadas = await m.tx`SELECT idempotency_key FROM flito_logistica_idempotencia WHERE idempotency_key IN (${clave}, ${claveA2})`;
      expect(guardadas.map((g) => g.idempotency_key)).toEqual([clave]);

      // El cierre con un ítem sin marcar responde 409; con la MISMA clave, el reintento corregido ejecuta.
      const claveCierre = `${m.mensajeroA}:recogida-cerrar:${ot.otId}:k-${sello()}`;
      const sinMarcar = await rechazo(cerrarOt(ot.otId, { cambiosAFlit: [], pendientesComoNoEstaba: false }, ctxA(m), claveCierre));
      expect(sinMarcar.codigo).toBe('ITEMS_SIN_MARCAR');
      await marcar(m, ot.item(t1), 'no_estaba');
      const cierre = await cerrarOt(ot.otId, { cambiosAFlit: [], pendientesComoNoEstaba: true }, ctxA(m), claveCierre);
      expect([cierre.status, cierre.replica, cierre.body.recogidos, cierre.body.noEstaba]).toEqual([200, false, 0, 2]);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — [PT7] «La recogí» corrige un «No estaba»: lo físico manda', () => {
  it('excluido mientras tanto: revierte la exclusión, deja la novedad `recogido_excluido` y el evento `exclusion_revertida` con `payload.otId`', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      await marcar(m, ot.item(t), 'no_estaba');
      await aplicarAccionDocumentos({ accion: 'in_house', documentos: [lt(t)], motivo: 'Lo trae el cliente' }, ctxDe(m));

      expect((await marcar(m, ot.item(t), 'recogido')).body.estado).toBe('recogido');
      const [excl] = await m.tx`SELECT id, revertida_en, revertida_por_id FROM flito_logistica_recogida_exclusiones WHERE documento_id = ${ot.documento(t)}`;
      expect(excl!.revertida_en).not.toBeNull();
      expect(excl!.revertida_por_id).toBe(m.mensajeroA);
      expect(await m.tx`SELECT tipo, exclusion_id, recogida_ot_id FROM flito_logistica_recogida_novedades WHERE documento_id = ${ot.documento(t)}`)
        .toEqual([{ tipo: 'recogido_excluido', exclusion_id: excl!.id, recogida_ot_id: ot.otId }]);
      const revertida = (await eventosDe(m, ot.documento(t))).filter((e) => e.tipo === 'exclusion_revertida');
      expect(revertida).toHaveLength(1);
      expect(revertida[0]!.payload).toMatchObject({ otId: ot.otId, recogidaId: ot.recogidaId, exclusionId: excl!.id, tipo: 'in_house' });
      expect((await filaDoc(m, ot.documento(t))).estado).toBe('generado');
    });
  });

  it('enviado mientras tanto a otra OT: ese ítem queda `reubicado` y la novedad `extra_reubicado` lo referencia', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      await marcar(m, ot.item(t), 'no_estaba');
      const ot2 = await mandarARecoger(m, [t], { mensajero: m.mensajeroA2 });

      expect((await marcar(m, ot.item(t), 'recogido')).body.estado).toBe('recogido');
      expect((await filaItem(m, ot2.item(t))).estado).toBe('reubicado');
      expect(await m.tx`SELECT tipo, item_relacionado_id, recogida_ot_id FROM flito_logistica_recogida_novedades WHERE documento_id = ${ot.documento(t)}`)
        .toEqual([{ tipo: 'extra_reubicado', item_relacionado_id: ot2.item(t), recogida_ot_id: ot.otId }]);
      // El otro mensajero ya no puede marcarlo: 409 con los ids.
      const reubicado = await rechazo(marcar(m, ot2.item(t), 'recogido', { ctx: ctxMensajero(m, m.mensajeroA2, m.A) }));
      expect([reubicado.status, reubicado.codigo]).toEqual([409, 'ITEM_REUBICADO']);
    });
  });

  it('ya recogido en otra OT: 409 DOCUMENTO_YA_RECOGIDO con los ids; el ítem no cambia y queda la novedad `duplicado` con su aviso; el reintento no la repite', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      await marcar(m, ot.item(t), 'no_estaba');
      const ot2 = await mandarARecoger(m, [t], { mensajero: m.mensajeroA2 });
      await marcar(m, ot2.item(t), 'recogido', { ctx: ctxMensajero(m, m.mensajeroA2, m.A) });
      const doc = ot.documento(t);
      const novedades = async () => (await m.tx`SELECT id, tipo, recogida_ot_id, documento_existente_id, item_relacionado_id
        FROM flito_logistica_recogida_novedades WHERE documento_id = ${doc}`).map((f) => ({ ...f }));

      const clave = `${m.mensajeroA}:recogida-marcar:${ot.item(t)}:k-${sello()}`;
      const e = await rechazo(marcar(m, ot.item(t), 'recogido', { clave }));
      expect([e.status, e.codigo]).toEqual([409, 'DOCUMENTO_YA_RECOGIDO']);
      expect(e).toMatchObject({ otId: ot.otId, itemId: ot.item(t) });
      const creada = (e as { novedadCreadaId?: string }).novedadCreadaId;
      expect((await filaItem(m, ot.item(t))).estado).toBe('no_estaba');
      expect((await filaDoc(m, doc)).estado).toBe('generado');
      expect(await novedades()).toEqual([{
        id: creada, tipo: 'duplicado', recogida_ot_id: ot.otId, documento_existente_id: doc, item_relacionado_id: ot2.item(t),
      }]);
      const [aviso] = await m.tx`SELECT count(*)::int AS n FROM flito_avisos_usuario WHERE clave = ${`novedad_recogida:${creada}`}`;
      expect(aviso!.n).toBeGreaterThan(0);

      // El 409 no quedó bajo la clave: el reintento con ella vuelve a ejecutar, responde igual y no repite la novedad
      // (ni la vuelve a dar por creada: la ruta no la audita dos veces).
      const otra = await rechazo(marcar(m, ot.item(t), 'recogido', { clave }));
      expect([otra.codigo, (otra as { novedadCreadaId?: string }).novedadCreadaId]).toEqual(['DOCUMENTO_YA_RECOGIDO', undefined]);
      expect(await novedades()).toHaveLength(1);
      expect(await m.tx`SELECT 1 FROM flito_logistica_idempotencia WHERE idempotency_key = ${clave}`).toHaveLength(0);
    });
  });
});
