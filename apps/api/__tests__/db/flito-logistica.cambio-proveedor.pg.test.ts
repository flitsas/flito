// Épica #15055 (David, 2026-12-15) — Cambiar el proveedor de logística de una compañía con documentos en una OT, contra
// PostgreSQL de verdad y dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL). El cambio entra por el
// PATCH real de la compañía; la OT, por «Mandar a recoger» y por las marcas del mensajero.
//   · Una OT viva cuenta como un acta abierta: sus documentos, de cualquier tipo, siguen con el proveedor anterior. Los
//     pendientes y los que el mensajero marcó «No estaba» sí pasan. Igual con la logística encendida y apagada.
//   · Lo que esperó llega solo al proveedor nuevo: al devolver el documento, al liberar la OT, al cerrarla (lo que no
//     estaba) y al cerrarse el acta que dejó la OT (lo no entregado).
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LlaveDocumento } from '@operaciones/shared-types';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

const auditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/firma-ruta') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, compania, conMundo, ctxDe, documento, lt, parametros, placa, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { FIRMANTE, ctxMensajero } = await import('../helpers/ruta-mundo.js');
const { testToken } = await import('../helpers/auth.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { marcarItem } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { cerrarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.cierre.js');
const { devolverDocumentos, liberarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.devolucion.js');
const { devolverTraslado } = await import('../../src/modules/flito-logistica/flito-logistica.service.js');
const { default: parametrizacionRoutes } = await import('../../src/modules/flito-parametrizacion/flito-parametrizacion.routes.js');

const app = express();
app.use(express.json());
app.use('/api/flito/parametrizacion', parametrizacionRoutes);

beforeEach(() => { auditMock.mockClear(); });

async function cambiarProveedor(m: MundoRecogida, cia: number, proveedorLogisticaId: string): Promise<string> {
  const auth = `Bearer ${await testToken({ sub: m.operador, role: 'admin', funciones: ['parametrizacion.companias.autogestion', 'parametrizacion.companias.editar'] })}`;
  const r = await request(app).patch(`/api/flito/parametrizacion/companias/${cia}`).set('Authorization', auth).send({ proveedorLogisticaId });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return auditMock.mock.calls.at(-1)![1].detail as string;
}

/** Una compañía de A y cómo crear sus trámites; con la logística apagada, cada trámite va agregado a la cuenta. */
async function companiaDeA(m: MundoRecogida, apagada: boolean) {
  const cia = await compania(m.tx, m.A, { autogestionable: apagada });
  const nuevo = async () => {
    const t = await tramite(m, { cia });
    if (apagada) {
      await m.tx`INSERT INTO flito_excepciones_autogestion (tramite_id, concepto, motivo, creado_por_id)
        VALUES (${t}, 'logistica', 'Agregado a la cuenta', ${m.operador})`;
    }
    return t;
  };
  return { cia, nuevo };
}

/** Manda a recoger y devuelve la OT con el ítem y el documento de cada llave. */
async function mandar(m: MundoRecogida, llaves: LlaveDocumento[], o: { proveedor: string; mensajero: number }) {
  const r = await enviarRecogida({
    documentos: llaves, asignaciones: [{ organismoCodigo: m.orgRuta, proveedorLogisticaId: o.proveedor, mensajeroId: o.mensajero }],
  }, ctxDe(m));
  const otId = r.ots[0]!.id;
  const filas = await m.tx`SELECT id, tramite_id, tipo_documento, documento_id FROM flito_logistica_recogida_items WHERE recogida_ot_id = ${otId}`;
  const de = (l: LlaveDocumento) => filas.find((f) => f.tramite_id === l.tramiteId && f.tipo_documento === l.tipoDocumento)!;
  return { otId, item: (l: LlaveDocumento) => de(l).id as string, doc: (l: LlaveDocumento) => de(l).documento_id as string };
}
const conA = (m: MundoRecogida) => ({ proveedor: m.A, mensajero: m.mensajeroA });
const marcar = (m: MundoRecogida, itemId: string, resultado: 'recogido' | 'no_estaba') => marcarItem(itemId, { resultado }, ctxMensajero(m, m.mensajeroA, m.A), null);
const dueno = async (m: MundoRecogida, id: string) => (await m.tx`SELECT proveedor_logistica_id AS p FROM flito_logistica_documentos WHERE id = ${id}`)[0]!.p as string | null;
const otrasDelMismoTramite = async (m: MundoRecogida, t: string): Promise<LlaveDocumento> => {
  const clave = `doc_${sello()}`;
  await m.tx`INSERT INTO flito_logistica_documentos_catalogo (clave, nombre, activo, por_defecto, orden) VALUES (${clave}, ${`Documento ${clave}`}, true, false, 15)`;
  return { tramiteId: t, tipoDocumento: clave };
};

describe.skipIf(!HAY_BASE)('Épica #15055 — cambiar el proveedor con documentos en una OT', () => {
  for (const apagada of [false, true]) {
    it(`logística ${apagada ? 'apagada, trámites agregados a la cuenta' : 'encendida'}: lo que va en una OT viva sigue con A; lo pendiente y lo que no estaba pasa a B`, async () => {
      await conMundo(async (m) => {
        await parametros(m);
        const { cia, nuevo } = await companiaDeA(m, apagada);
        const [t1, t2, t3] = [await nuevo(), await nuevo(), await nuevo()];
        const otroDocumento = await otrasDelMismoTramite(m, t1);
        // OT ya empezada: uno recogido de cada tipo, uno que no estaba y uno por marcar. La otra OT sigue `enviada`.
        const enCurso = await mandar(m, [lt(t1), placa(t1), otroDocumento, lt(t2), placa(t2)], conA(m));
        for (const l of [lt(t1), placa(t1), otroDocumento]) await marcar(m, enCurso.item(l), 'recogido');
        await marcar(m, enCurso.item(placa(t2)), 'no_estaba');
        const enviada = await mandar(m, [lt(t3)], conA(m));
        const pendiente = await documento(m, await nuevo(), { proveedor: m.A });
        const pendientePlaca = await documento(m, await nuevo(), { tipo: 'placa', proveedor: m.A });

        const detalle = await cambiarProveedor(m, cia, m.B);

        for (const d of [enCurso.doc(lt(t1)), enCurso.doc(placa(t1)), enCurso.doc(otroDocumento), enCurso.doc(lt(t2)), enviada.doc(lt(t3))]) {
          expect(await dueno(m, d)).toBe(m.A);
        }
        for (const d of [enCurso.doc(placa(t2)), pendiente, pendientePlaca]) expect(await dueno(m, d)).toBe(m.B);
        expect(detalle).toContain('Documentos reasignados: 3');
      });
    });

    it(`logística ${apagada ? 'apagada' : 'encendida'}: devolver el documento o liberar la OT lo deja con B, y B puede recogerlo`, async () => {
      await conMundo(async (m) => {
        await parametros(m);
        const { cia, nuevo } = await companiaDeA(m, apagada);
        const [t1, t2] = [await nuevo(), await nuevo()];
        const ot = await mandar(m, [lt(t1), placa(t1), lt(t2)], conA(m));
        await cambiarProveedor(m, cia, m.B);

        await devolverDocumentos({ documentos: [placa(t1)] }, ctxDe(m));
        expect([await dueno(m, ot.doc(placa(t1))), await dueno(m, ot.doc(lt(t1))), await dueno(m, ot.doc(lt(t2)))]).toEqual([m.B, m.A, m.A]);
        await liberarOt(ot.otId, 'Cambió el proveedor', ctxDe(m));
        expect([await dueno(m, ot.doc(lt(t1))), await dueno(m, ot.doc(lt(t2)))]).toEqual([m.B, m.B]);

        const deB = await mandar(m, [lt(t1), placa(t1), lt(t2)], { proveedor: m.B, mensajero: m.mensajeroB });
        expect(deB.doc(lt(t1))).toBe(ot.doc(lt(t1)));
      });
    });
  }

  it('al cerrar la OT, lo que no estaba pasa a B; lo recogido sigue con A hasta cerrarse su acta, y lo no entregado pasa entonces a B', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const { cia, nuevo } = await companiaDeA(m, false);
      const [t1, t2] = [await nuevo(), await nuevo()];
      const ot = await mandar(m, [lt(t1), placa(t1), lt(t2)], conA(m));
      await marcar(m, ot.item(lt(t1)), 'recogido');
      await cambiarProveedor(m, cia, m.B);

      const r = await cerrarOt(ot.otId, { firmante: FIRMANTE, pendientesComoNoEstaba: true, cambiosAFlit: [] }, ctxMensajero(m, m.mensajeroA, m.A), null);
      expect([r.body.recogidos, r.body.noEstaba]).toEqual([1, 2]);
      expect([await dueno(m, ot.doc(placa(t1))), await dueno(m, ot.doc(lt(t2)))]).toEqual([m.B, m.B]);
      expect(await dueno(m, ot.doc(lt(t1)))).toBe(m.A);
      const [acta] = await m.tx`SELECT proveedor_logistica_id AS p FROM flito_logistica_actas WHERE traslado_id = ${r.body.lotes[0]!.trasladoId}`;
      expect(acta!.p).toBe(m.A);

      await devolverTraslado(r.body.lotes[0]!.trasladoId, 'Nadie recibió', ctxMensajero(m, m.mensajeroA, m.A));
      expect(await dueno(m, ot.doc(lt(t1)))).toBe(m.B);
    });
  });

  it('un documento que no estaba y ya salió en la OT de B no cambia al cerrarse la OT anterior', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const { cia, nuevo } = await companiaDeA(m, false);
      const [t1, t2] = [await nuevo(), await nuevo()];
      const primera = await mandar(m, [lt(t1), lt(t2)], conA(m));
      await marcar(m, primera.item(lt(t1)), 'no_estaba');
      await cambiarProveedor(m, cia, m.B);
      await mandar(m, [lt(t1)], { proveedor: m.B, mensajero: m.mensajeroB });
      await cambiarProveedor(m, cia, m.A);
      expect(await dueno(m, primera.doc(lt(t1)))).toBe(m.B);

      await cerrarOt(primera.otId, { pendientesComoNoEstaba: true, cambiosAFlit: [] }, ctxMensajero(m, m.mensajeroA, m.A), null);
      expect([await dueno(m, primera.doc(lt(t1))), await dueno(m, primera.doc(lt(t2)))]).toEqual([m.B, m.A]);
    });
  });
});
