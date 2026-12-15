// Épica #15021 (ADR-0062 a.5; diseño §3.6.1, D1 y D2) — Los mensajeros de un proveedor (modal del envío) y el cambio de
// mensajero de una OT `enviada`, contra PostgreSQL de verdad dentro de una transacción con ROLLBACK (se SALTA sin
// TEST_DATABASE_URL). R14 (`flito-logistica.mensajeros.ts`) sigue siendo la única regla de «quién es mensajero».
import { describe, it, expect, vi } from 'vitest';
import type { AlcanceResuelto } from '../../src/shared/middleware/frontera-enlace.js';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, OPERACIONES, conMundo, ctxDe, lt, parametros, rechazo, tramite } = await import('../helpers/recogida-mundo.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { cambiarMensajero, mensajerosDeProveedor } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.asignacion.js');
const { AlcanceAjenoError } = await import('../../src/shared/alcance-filas.js');

const NO_EXISTE = '00000000-0000-4000-8000-000000000000';
const deProveedor = (proveedorId: string): AlcanceResuelto => ({ enlace: 'proveedor', proveedorId });

async function otEnviada(m: MundoRecogida, mensajeroId = m.mensajeroA) {
  await parametros(m);
  const t = await tramite(m);
  const r = await enviarRecogida({ documentos: [lt(t)], asignaciones: [{ organismoCodigo: m.orgRuta, proveedorLogisticaId: m.A, mensajeroId }] }, ctxDe(m));
  return r.ots[0]!;
}

async function estadoOt(m: MundoRecogida, id: string) {
  const [f] = await m.tx`SELECT mensajero_id, asignado_por_id, version FROM flito_logistica_recogida_ots WHERE id = ${id}`;
  return { ...f };
}

describe.skipIf(!HAY_BASE)('Épica #15021 — D1: los mensajeros de un proveedor', () => {
  it('trae solo los mensajeros activos de ese proveedor, sin los de FLITO ni los de otro proveedor', async () => {
    await conMundo(async (m) => {
      const a = await mensajerosDeProveedor(m.A, OPERACIONES);
      expect(a.proveedor.id).toBe(m.A);
      expect(a.proveedor.nombre).toMatch(/^Recogida A /);
      expect(a.mensajeros.map((x) => x.id).sort()).toEqual([m.mensajeroA, m.mensajeroA2].sort());
      expect(a.mensajeros.every((x) => Object.keys(x).sort().join() === 'id,nombre')).toBe(true);
      expect(a.ultimo).toBeNull();
      expect((await mensajerosDeProveedor(m.B, OPERACIONES)).mensajeros.map((x) => x.id)).toEqual([m.mensajeroB]);
      // El usuario del proveedor ve su lista; la de otro proveedor (o una inexistente) es 404, como lo que no existe.
      expect((await mensajerosDeProveedor(m.A, deProveedor(m.A))).mensajeros.map((x) => x.id).sort()).toEqual([m.mensajeroA, m.mensajeroA2].sort());
      const errores = [await rechazo(mensajerosDeProveedor(m.A, deProveedor(m.B))), await rechazo(mensajerosDeProveedor(NO_EXISTE, OPERACIONES))];
      expect(errores.map((e) => [e.status, e.codigo])).toEqual([[404, 'PROVEEDOR_NO_ENCONTRADO'], [404, 'PROVEEDOR_NO_ENCONTRADO']]);
    });
  });

  it('`ultimo` es el mensajero de la OT más reciente del proveedor, con `usadoEn`; cuenta un cambio D2 y desaparece si ya no es asignable', async () => {
    await conMundo(async (m) => {
      const ot = await otEnviada(m, m.mensajeroA2);
      const tras = await mensajerosDeProveedor(m.A, OPERACIONES);
      expect(tras.ultimo).toEqual({ id: m.mensajeroA2, usadoEn: ot.asignadoEn });

      const cambiada = await cambiarMensajero(ot.id, { mensajeroId: m.mensajeroA, version: ot.version }, ctxDe(m));
      expect((await mensajerosDeProveedor(m.A, OPERACIONES)).ultimo).toEqual({ id: m.mensajeroA, usadoEn: cambiada.asignadoEn });

      await m.tx`UPDATE users SET active = false WHERE id = ${m.mensajeroA}`;
      expect((await mensajerosDeProveedor(m.A, OPERACIONES)).ultimo).toBeNull();
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021 — D2: cambiar el mensajero de una OT `enviada`', () => {
  it('cambia el mensajero, registra quién y cuándo y sube la versión; con la versión vieja → 409 `VERSION_OT`', async () => {
    await conMundo(async (m) => {
      const ot = await otEnviada(m);
      const dto = await cambiarMensajero(ot.id, { mensajeroId: m.mensajeroA2, version: ot.version }, ctxDe(m));
      expect(dto).toMatchObject({ id: ot.id, estado: 'enviada', version: ot.version + 1, mensajero: { id: m.mensajeroA2, nombre: 'Mensajero A2' }, asignadoPorNombre: 'Operadora' });
      expect(await estadoOt(m, ot.id)).toEqual({ mensajero_id: m.mensajeroA2, asignado_por_id: m.operador, version: ot.version + 1 });

      const e = await rechazo(cambiarMensajero(ot.id, { mensajeroId: m.mensajeroA, version: ot.version }, ctxDe(m)));
      expect([e.status, e.codigo]).toEqual([409, 'VERSION_OT']);
      expect((await estadoOt(m, ot.id)).mensajero_id).toBe(m.mensajeroA2);
    });
  });

  it('mensajero de otro proveedor o de FLITO → 422 `MENSAJERO_DE_OTRO_PROVEEDOR` sin lista; inactivo o inexistente (R14) → 422 `MENSAJERO_NO_ASIGNABLE`', async () => {
    await conMundo(async (m) => {
      const ot = await otEnviada(m);
      const intentar = (mensajeroId: number) => rechazo(cambiarMensajero(ot.id, { mensajeroId, version: ot.version }, ctxDe(m)));
      const errores = [await intentar(m.mensajeroB), await intentar(m.mensajeroFlito), await intentar(m.inactivoA), await intentar(2_000_000_000)];
      expect(errores.map((e) => [e.status, e.codigo, e.extra])).toEqual([
        [422, 'MENSAJERO_DE_OTRO_PROVEEDOR', undefined], [422, 'MENSAJERO_DE_OTRO_PROVEEDOR', undefined],
        [422, 'MENSAJERO_NO_ASIGNABLE', undefined], [422, 'MENSAJERO_NO_ASIGNABLE', undefined],
      ]);
      expect(await estadoOt(m, ot.id)).toEqual({ mensajero_id: m.mensajeroA, asignado_por_id: m.operador, version: ot.version });
    });
  });

  it('hasta que el mensajero empieza: con la OT `iniciada`, `cerrada` o `liberada` → 409 (antes que la versión); una OT inexistente → 404', async () => {
    await conMundo(async (m) => {
      const ot = await otEnviada(m);
      const intentar = (otId: string) => rechazo(cambiarMensajero(otId, { mensajeroId: m.mensajeroA2, version: 99 }, ctxDe(m)));
      await m.tx`UPDATE flito_logistica_recogida_ots SET estado = 'iniciada', iniciada_en = now() WHERE id = ${ot.id}`;
      const iniciada = await intentar(ot.id);
      await m.tx`UPDATE flito_logistica_recogida_ots SET estado = 'cerrada', cerrada_en = now() WHERE id = ${ot.id}`;
      const cerrada = await intentar(ot.id);
      await m.tx`UPDATE flito_logistica_recogida_ots SET estado = 'liberada', cerrada_en = NULL, liberada_en = now() WHERE id = ${ot.id}`;
      const liberada = await intentar(ot.id);
      const inexistente = await intentar(NO_EXISTE);
      expect([iniciada, cerrada, liberada, inexistente].map((e) => [e.status, e.codigo])).toEqual([
        [409, 'OT_INICIADA'], [409, 'OT_CERRADA'], [409, 'OT_LIBERADA'], [404, 'OT_NO_ENCONTRADA'],
      ]);
    });
  });

  it('el usuario del proveedor cambia el de sus OT con sus mensajeros; sobre la OT de otro proveedor, o una inexistente, 403 sin revelar cuál', async () => {
    await conMundo(async (m) => {
      const ot = await otEnviada(m);
      const dto = await cambiarMensajero(ot.id, { mensajeroId: m.mensajeroA2, version: ot.version }, ctxDe(m, m.mensajeroA, deProveedor(m.A)));
      expect(dto).toMatchObject({ mensajero: { id: m.mensajeroA2, nombre: 'Mensajero A2' }, asignadoPorNombre: 'Mensajero A' });

      for (const otId of [ot.id, NO_EXISTE]) {
        const e = await rechazo(cambiarMensajero(otId, { mensajeroId: m.mensajeroB, version: dto.version }, ctxDe(m, m.mensajeroB, deProveedor(m.B))));
        expect(e).toBeInstanceOf(AlcanceAjenoError);
      }
      expect((await estadoOt(m, ot.id)).mensajero_id).toBe(m.mensajeroA2);
    });
  });
});
