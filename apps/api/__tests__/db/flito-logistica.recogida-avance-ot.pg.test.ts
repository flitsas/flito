// Épica #15021, bloque 2 (B2a; delta §2 G9 [P11]) — El avance de la OT en «Hoy» contra PostgreSQL de verdad, dentro de una
// transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL): `OtRecogidaDto.cerradaEn` en `GET /hoy` y «Ver documentos»
// (`itemsDeOt`) con el estado de cada documento vivo, con el alcance del proveedor (404 a una OT de otro).
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/firma-ruta') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, OPERACIONES, conMundo, ctxDe, lt, parametros, rechazo, tramite } = await import('../helpers/recogida-mundo.js');
const { FIRMANTE, ctxMensajero, mandarARecoger, placaDe } = await import('../helpers/ruta-mundo.js');
const { itemsDeOt, marcarItem } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { agregarExtra } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.extras.js');
const { cerrarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.cierre.js');
const { poolHoy } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { devolverDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.devolucion.js');

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — avance de la OT en «Hoy» (G9) [P11]', () => {
  it('«Ver documentos»: recogido, no estaba, por marcar y el agregado por el mensajero; sin devueltos; 404 a la OT de otro proveedor', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [rec, noEst, porMarcar, devuelto, libre] = [await tramite(m), await tramite(m), await tramite(m), await tramite(m), await tramite(m)];
      const ot = await mandarARecoger(m, [rec, noEst, porMarcar, devuelto]);
      const ctxA = ctxMensajero(m, m.mensajeroA, m.A);
      // Devolver solo se puede antes de que el mensajero empiece (bloque 1): primero la devolución, luego las marcas.
      await devolverDocumentos({ documentos: [lt(devuelto)], motivo: 'No alcanzó' }, ctxDe(m));
      await marcarItem(ot.item(rec), { resultado: 'recogido' }, ctxA, null);
      await marcarItem(ot.item(noEst), { resultado: 'no_estaba' }, ctxA, null);
      const ex = await agregarExtra(ot.otId, { placa: await placaDe(m, libre) }, ctxA, null);

      const items = await itemsDeOt(ot.otId, { enlace: 'proveedor', proveedorId: m.A });
      const estadoDe = new Map(items.map((x) => [x.tramiteId, [x.estado, x.origen]]));
      expect(Object.fromEntries(estadoDe)).toEqual({
        [rec]: ['recogido', 'envio'], [noEst]: ['no_estaba', 'envio'], [porMarcar]: ['esperado', 'envio'], [libre]: ['recogido', 'extra'],
      });
      expect(items.find((x) => x.tramiteId === libre)).toMatchObject({ itemId: ex.body.item!.itemId, placa: await placaDe(m, libre), tipoDocumento: 'licencia_transito' });
      expect(items.every((x) => x.companiaNombre.length > 0)).toBe(true);
      expect(await itemsDeOt(ot.otId, OPERACIONES)).toHaveLength(4);

      const ajena = await rechazo(itemsDeOt(ot.otId, { enlace: 'proveedor', proveedorId: m.B }));
      expect([ajena.status, ajena.codigo]).toEqual([404, 'OT_NO_ENCONTRADA']);
    });
  });

  it('`cerradaEn` en «Hoy»: null mientras está abierta; la hora del cierre cuando se cierra', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      const ctxA = ctxMensajero(m, m.mensajeroA, m.A);
      const otDe = async () => (await poolHoy({ companiaIds: [m.ciaA] })).ots.find((o) => o.id === ot.otId);
      expect(await otDe()).toMatchObject({ estado: 'enviada', cerradaEn: null });

      await marcarItem(ot.item(t), { resultado: 'recogido' }, ctxA, null);
      expect(await otDe()).toMatchObject({ estado: 'iniciada', cerradaEn: null, cifras: expect.objectContaining({ recogidos: 1 }) });
      const r = await cerrarOt(ot.otId, { firmante: FIRMANTE, cambiosAFlit: [], pendientesComoNoEstaba: true }, ctxA, null);
      expect(await otDe()).toMatchObject({ estado: 'cerrada', cerradaEn: r.body.cerradaEn });
    });
  });
});
