// Épica #15021, bloque 5 (delta §3.1 y §3.2) — El aviso `ot_asignada` del envío y del cambio de mensajero, contra
// PostgreSQL de verdad dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · envío: un aviso por OT, para su mensajero, con `cantidad` = sus documentos, el organismo de la OT, sin compañía,
//     `ref` = la OT y la clave `ot_asignada:<otId>:<mensajeroId>`; push `pendiente` solo con el push encendido, y la
//     patada al despacho después del commit (nunca si la transacción no se confirmó);
//   · cambio de mensajero: el aviso es para el NUEVO (clave con la `version` que deja el cambio), no para el anterior;
//     A → B → A crea un aviso nuevo para A; sin cambio de mensajero no hay aviso; `cantidad` = los ítems `esperado`;
//   · devolución y «Liberar OT» no avisan; la réplica idempotente del envío (`Idempotency-Key`) no duplica.
// El despacho del push va simulado: aquí se mide la patada, no el envío del push. Datos sintéticos.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { AsignacionOtCuerpo, LlaveDocumento } from '@operaciones/shared-types';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.hoisted(() => {
  process.env.WEB_PUSH_VAPID_PUBLIC_KEY = 'clave-publica-de-prueba';
  process.env.WEB_PUSH_VAPID_PRIVATE_KEY = 'clave-privada-de-prueba';
  process.env.WEB_PUSH_SUBJECT = 'mailto:pruebas@example.com';
});
vi.mock('web-push', () => ({ sendNotification: vi.fn(), setVapidDetails: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
const patearMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: patearMock }));

const { HAY_BASE, conMundo, ctxDe, lt, parametros, placa, rechazo, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { env } = await import('../../src/config/env.js');
const { reiniciarConfigPush } = await import('../../src/modules/flito-avisos/flito-avisos-push.service.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { cambiarMensajero } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.asignacion.js');
const { devolverDocumentos, liberarOt } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.devolucion.js');
const { testToken } = await import('../helpers/auth.js');
const { conAlcance } = await import('../helpers/frontera.js');
const { default: recogidaRoutes } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.routes.js');

const asig = (organismoCodigo: string, proveedorLogisticaId: string, mensajeroId: number): AsignacionOtCuerpo =>
  ({ organismoCodigo, proveedorLogisticaId, mensajeroId });
const enviar = (m: MundoRecogida, documentos: LlaveDocumento[], asignaciones: AsignacionOtCuerpo[]) =>
  enviarRecogida({ documentos, asignaciones }, ctxDe(m));

interface FilaAviso {
  usuario_id: number; clave: string; ref_tipo: string | null; ref_id: string | null; organismo_codigo: string | null;
  compania_id: number | null; cantidad: number | null; push_estado: string; push_proximo_en: Date | null;
}

/** Los `ot_asignada` de esas OT, en orden fijo. */
async function avisosDeOts(m: MundoRecogida, otIds: string[]): Promise<FilaAviso[]> {
  const filas = await m.tx`SELECT usuario_id, clave, ref_tipo, ref_id::text AS ref_id, organismo_codigo, compania_id,
      cantidad, push_estado, push_proximo_en
    FROM flito_avisos_usuario WHERE tipo = 'ot_asignada' AND ref_id = ANY(${m.tx.array(otIds)}::uuid[])
    ORDER BY creado_en, usuario_id, clave`;
  return filas as unknown as FilaAviso[];
}

/** Con el push APAGADO (sin la clave pública), y de vuelta encendido al terminar. */
async function conPushApagado(fn: () => Promise<void>): Promise<void> {
  const previa = env.WEB_PUSH_VAPID_PUBLIC_KEY;
  env.WEB_PUSH_VAPID_PUBLIC_KEY = undefined;
  reiniciarConfigPush();
  try { await fn(); } finally {
    env.WEB_PUSH_VAPID_PUBLIC_KEY = previa;
    reiniciarConfigPush();
  }
}

beforeEach(() => {
  patearMock.mockClear();
  reiniciarConfigPush();
});

describe.skipIf(!HAY_BASE)('Épica #15021, bloque 5 — `ot_asignada` en el envío [§3.2]', () => {
  it('un aviso por OT, a su mensajero, con su cantidad, su organismo, sin compañía y la clave del envío; push `pendiente` y la patada después del commit', async () => {
    await conMundo(async (m) => {
      await parametros(m); // la placa de t1 viaja como «solicitada» (ADR-0063 §Reglas 2): t1 aporta dos documentos
      const [t1, t2, t3] = [await tramite(m), await tramite(m), await tramite(m, { cia: m.ciaB })];
      const r = await enviar(m, [lt(t1), placa(t1), lt(t2), lt(t3)], [asig(m.orgRuta, m.A, m.mensajeroA), asig(m.orgRuta, m.B, m.mensajeroB)]);
      const otA = r.ots.find((o) => o.proveedor.id === m.A)!;
      const otB = r.ots.find((o) => o.proveedor.id === m.B)!;

      const avisos = await avisosDeOts(m, [otA.id, otB.id]);
      const esperado = (ot: typeof otA, mensajeroId: number, cantidad: number) => ({
        usuario_id: mensajeroId, clave: `ot_asignada:${ot.id}:${mensajeroId}`, ref_tipo: 'recogida_ot', ref_id: ot.id,
        organismo_codigo: m.orgRuta, compania_id: null, cantidad, push_estado: 'pendiente',
      });
      const forma = (a: FilaAviso) => ({
        usuario_id: a.usuario_id, clave: a.clave, ref_tipo: a.ref_tipo, ref_id: a.ref_id, organismo_codigo: a.organismo_codigo,
        compania_id: a.compania_id, cantidad: a.cantidad, push_estado: a.push_estado,
      });
      const porUsuario = (x: { usuario_id: number }, y: { usuario_id: number }) => x.usuario_id - y.usuario_id;
      // La licencia y la placa de t1 más la licencia de t2: la cantidad cuenta DOCUMENTOS, no trámites.
      expect(avisos.map(forma).sort(porUsuario))
        .toEqual([esperado(otA, m.mensajeroA, 3), esperado(otB, m.mensajeroB, 1)].sort(porUsuario));
      expect(avisos.every((a) => a.push_proximo_en !== null)).toBe(true);
      // Solo el mensajero de cada OT: ni el operador que envía ni los otros mensajeros del proveedor.
      expect(avisos.map((a) => a.usuario_id)).not.toContain(m.operador);
      expect(avisos.map((a) => a.usuario_id)).not.toContain(m.mensajeroA2);
      // Una patada por envío, después del commit (aunque haya dos OT).
      expect(patearMock).toHaveBeenCalledTimes(1);
    });
  });

  it('con el push apagado: la campana igual, con `no_aplica` y sin patada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      await conPushApagado(async () => {
        const r = await enviar(m, [lt(t)], [asig(m.orgRuta, m.A, m.mensajeroA)]);
        const [aviso, ...resto] = await avisosDeOts(m, [r.ots[0]!.id]);
        expect(resto).toEqual([]);
        expect(aviso).toMatchObject({ usuario_id: m.mensajeroA, cantidad: 1, push_estado: 'no_aplica', push_proximo_en: null });
        expect(patearMock).not.toHaveBeenCalled();
      });
    });
  });

  it('un envío rechazado (todo o nada) no deja aviso ni patea el despacho', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      // El mensajero B no es del proveedor A: 422 dentro de la transacción, después de bloquear.
      const e = await rechazo(enviar(m, [lt(t)], [asig(m.orgRuta, m.A, m.mensajeroB)]));
      expect(e.status).toBe(422);
      const [c] = await m.tx`SELECT count(*)::int AS n FROM flito_avisos_usuario WHERE tipo = 'ot_asignada' AND usuario_id = ANY(${m.tx.array([m.mensajeroA, m.mensajeroB])}::int[])`;
      expect(c!.n).toBe(0);
      expect(patearMock).not.toHaveBeenCalled();
    });
  });

  it('la réplica idempotente (`Idempotency-Key` repetida) no vuelve a correr la transacción: un aviso y una patada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const app = express();
      app.use(express.json());
      app.use('/api/flito/logistica/recogida', conAlcance('logistica', recogidaRoutes));
      const auth = `Bearer ${await testToken({ sub: m.operador, role: 'admin', funciones: ['logistica.recogida.operar'] })}`;
      const cuerpo = { documentos: [lt(t)], asignaciones: [asig(m.orgRuta, m.A, m.mensajeroA)] };
      const llave = `e15021-${sello()}`;
      const post = () => request(app).post('/api/flito/logistica/recogida/envios').set('Authorization', auth)
        .set('Idempotency-Key', llave).send(cuerpo);

      const r1 = await post();
      const r2 = await post();
      expect([r1.status, r2.status]).toEqual([201, 201]);
      expect(r2.body).toEqual(r1.body);
      const avisos = await avisosDeOts(m, [r1.body.ots[0].id]);
      expect(avisos.map((a) => [a.usuario_id, a.clave])).toEqual([[m.mensajeroA, `ot_asignada:${r1.body.ots[0].id}:${m.mensajeroA}`]]);
      expect(patearMock).toHaveBeenCalledTimes(1);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15021, bloque 5 — `ot_asignada` en el cambio de mensajero [§3.1, §3.2]', () => {
  it('el aviso es para el nuevo, con la `version` que deja el cambio; el anterior no recibe; A → A2 → A avisa de nuevo a A; sin cambio, sin aviso', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t1, t2] = [await tramite(m), await tramite(m)];
      const r = await enviar(m, [lt(t1), lt(t2)], [asig(m.orgRuta, m.A, m.mensajeroA)]);
      const ot = r.ots[0]!;
      expect(ot.version).toBe(0);
      patearMock.mockClear();

      // A → A2: la OT queda en la versión 1 y el aviso es para A2, con los 2 documentos.
      const v1 = await cambiarMensajero(ot.id, { mensajeroId: m.mensajeroA2, version: 0 }, ctxDe(m));
      expect(v1.version).toBe(1);
      expect(patearMock).toHaveBeenCalledTimes(1);
      let avisos = await avisosDeOts(m, [ot.id]);
      expect(avisos.map((a) => [a.usuario_id, a.clave, a.cantidad, a.push_estado])).toEqual([
        [m.mensajeroA, `ot_asignada:${ot.id}:${m.mensajeroA}`, 2, 'pendiente'],
        [m.mensajeroA2, `ot_asignada:${ot.id}:${m.mensajeroA2}:1`, 2, 'pendiente'],
      ]);
      expect(avisos[1]).toMatchObject({ ref_tipo: 'recogida_ot', ref_id: ot.id, organismo_codigo: m.orgRuta, compania_id: null });

      // Lo devuelto a pendientes ya no viaja en la OT: `cantidad` = los ítems `esperado`. La devolución no avisa.
      await devolverDocumentos({ documentos: [lt(t2)], motivo: 'No estaba en la ventanilla' }, ctxDe(m));
      expect(await avisosDeOts(m, [ot.id])).toHaveLength(2);

      // A2 → A: un aviso NUEVO para A (clave con la versión 2), aunque ya tenía el del envío.
      const v2 = await cambiarMensajero(ot.id, { mensajeroId: m.mensajeroA, version: 1 }, ctxDe(m));
      expect(v2.version).toBe(2);
      avisos = await avisosDeOts(m, [ot.id]);
      expect(avisos.filter((a) => a.usuario_id === m.mensajeroA).map((a) => [a.clave, a.cantidad])).toEqual([
        [`ot_asignada:${ot.id}:${m.mensajeroA}`, 2],
        [`ot_asignada:${ot.id}:${m.mensajeroA}:2`, 1],
      ]);
      // A2 conserva solo el suyo: el anterior no recibe aviso por perder la OT.
      expect(avisos.filter((a) => a.usuario_id === m.mensajeroA2)).toHaveLength(1);

      // A → A: la versión sube igual (control optimista), pero sin cambio de mensajero no hay aviso ni patada.
      patearMock.mockClear();
      const v3 = await cambiarMensajero(ot.id, { mensajeroId: m.mensajeroA, version: 2 }, ctxDe(m));
      expect(v3.version).toBe(3);
      expect(await avisosDeOts(m, [ot.id])).toHaveLength(3);
      expect(patearMock).not.toHaveBeenCalled();

      // «Liberar OT» tampoco avisa.
      await liberarOt(ot.id, 'El mensajero no pudo salir', ctxDe(m));
      expect(await avisosDeOts(m, [ot.id])).toHaveLength(3);
      expect(patearMock).not.toHaveBeenCalled();
    });
  });

  it('un cambio rechazado (versión vieja) no deja aviso ni patea el despacho', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = (await enviar(m, [lt(t)], [asig(m.orgRuta, m.A, m.mensajeroA)])).ots[0]!;
      patearMock.mockClear();
      const e = await rechazo(cambiarMensajero(ot.id, { mensajeroId: m.mensajeroA2, version: 7 }, ctxDe(m)));
      expect([e.status, e.codigo]).toEqual([409, 'VERSION_OT']);
      expect((await avisosDeOts(m, [ot.id])).map((a) => a.usuario_id)).toEqual([m.mensajeroA]);
      expect(patearMock).not.toHaveBeenCalled();
    });
  });
});
