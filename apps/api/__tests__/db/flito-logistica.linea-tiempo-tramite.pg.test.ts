// Épica #15021, bloque 5 (delta §6) — la línea de tiempo del TRÁMITE contra PostgreSQL de verdad, dentro de una
// transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · fusión: eventos de la licencia y de la placa en la misma transacción (mismo `now()`) → UN hito «Licencia y placa»
//     con el `id` del evento de la licencia; en instantes distintos → dos hitos;
//   · `entrada` con placa y sin ella;
//   · `envio_ot` con recogida, mensajero, proveedor y organismo (del envío real, `payload.otId`);
//   · `lote` de un tramo `cierre_ot`;
//   · `no_llego`: la marca «No llegó» de la línea del tramo (N2) es un hito, fusionado como los eventos;
//   · el cierre histórico y su reapertura se conservan (nota N6 de `max`: se ejecutan aquí);
//   · `agregado_a_cuenta` y `quitado_de_cuenta` (Épica #15055, ADR-0064), de la excepción de logística viva o revocada;
//   · alcance: nombres en null fuera del proveedor, `proveedorNombre` en null para el proveedor;
//   · el orden, del más reciente al más antiguo.
// Todo el test corre en UNA transacción, así que `now()` es el mismo para todo lo que se inserta sin fecha: los «instantes
// distintos» se fijan con `created_at` explícito (en producción los da cada transacción). Datos sintéticos.
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, OPERACIONES, conMundo, ctxDe, documento, lt, parametros, placaPorDefecto, tramite } = await import('../helpers/recogida-mundo.js');
const { enviarRecogida } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js');
const { lineaTiempoDocumento, lineaTiempoTramite } = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');

const deProveedor = (proveedorId: string) => ({ enlace: 'proveedor' as const, proveedorId });
type Hito = Awaited<ReturnType<typeof lineaTiempoTramite>>['hitos'][number];
const sinEntrada = (hs: Hito[]) => hs.filter((h) => h.clase !== 'entrada');
// Épica #15055 (ADR-0063): el chip del hito es la clave con su nombre del catálogo (semillas de la 0370).
const LT_REF = { clave: 'licencia_transito', nombre: 'Licencia de tránsito' };
const PL_REF = { clave: 'placa', nombre: 'Placa' };

async function evento(
  m: MundoRecogida, documentoId: string, o: { tipo: string; estadoNuevo?: string; en?: Date; trasladoId?: string; destino?: string; motivo?: string },
): Promise<string> {
  const [e] = o.en
    ? await m.tx`INSERT INTO flito_logistica_documento_eventos (documento_id, estado_nuevo, actor_id, origen, tipo, traslado_id, destino, motivo, created_at)
        VALUES (${documentoId}, ${o.estadoNuevo ?? 'generado'}, ${m.operador}, 'usuario', ${o.tipo}, ${o.trasladoId ?? null}, ${o.destino ?? null}, ${o.motivo ?? null}, ${o.en.toISOString()})
        RETURNING id`
    : await m.tx`INSERT INTO flito_logistica_documento_eventos (documento_id, estado_nuevo, actor_id, origen, tipo, traslado_id, destino, motivo)
        VALUES (${documentoId}, ${o.estadoNuevo ?? 'generado'}, ${m.operador}, 'usuario', ${o.tipo}, ${o.trasladoId ?? null}, ${o.destino ?? null}, ${o.motivo ?? null})
        RETURNING id`;
  return e!.id as string;
}

describe.skipIf(!HAY_BASE)('Épica #15021, bloque 5 — línea de tiempo del trámite [§6.3]', () => {
  it('fusión: licencia y placa en la misma transacción → un hito con los dos documentos y el id de la licencia; en instantes distintos → dos', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m, { tipoTramite: 'Traspaso' });
      const dLt = await documento(m, t, { tipo: 'licencia_transito', proveedor: m.A });
      const dPl = await documento(m, t, { tipo: 'placa', proveedor: m.A });
      // Misma transacción: `now()` compartido (el `defaultNow()` de la tabla). Primero la placa: el id sigue siendo el de la licencia.
      const ePl = await evento(m, dPl, { tipo: 'exclusion_creada', motivo: 'Lo pidió el cliente' });
      const eLt = await evento(m, dLt, { tipo: 'exclusion_creada', motivo: 'Lo pidió el cliente' });
      // Instantes distintos (dos transacciones): el mismo tipo y motivo, pero no se fusionan.
      const en1 = new Date(Date.now() - 60_000);
      const en2 = new Date(en1.getTime() + 1); // un milisegundo después
      const eLt2 = await evento(m, dLt, { tipo: 'exclusion_revertida', motivo: 'Volvió', en: en1 });
      const ePl2 = await evento(m, dPl, { tipo: 'exclusion_revertida', motivo: 'Volvió', en: en2 });

      const r = await lineaTiempoTramite(t, OPERACIONES);
      expect(r.documentoId).toBe(dLt);
      const hs = sinEntrada(r.hitos);
      expect(hs.map((h) => [h.id, h.clase, h.documentos])).toEqual([
        [eLt, 'exclusion', [LT_REF, PL_REF]],
        [ePl2, 'exclusion_revertida', [PL_REF]],
        [eLt2, 'exclusion_revertida', [LT_REF]],
      ]);
      expect(hs.map((h) => h.id)).not.toContain(ePl);
      expect(hs[0]!.motivo).toBe('Lo pidió el cliente');
    });
  });

  it('`entrada`: lleva lo que se recoge por defecto (`D`); la lista obsoleta de tipos con placa ya no cuenta (ADR-0063 B1b)', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      await m.tx`UPDATE flito_logistica_recogida_parametros SET tipos_tramite_con_placa = ARRAY['Traspaso']::text[]`;
      const aprobado = new Date(Date.now() - 3 * 86_400_000);
      const traspaso = await tramite(m, { tipoTramite: 'Traspaso', aprobado });
      const entrada = async (t: string) => (await lineaTiempoTramite(t, OPERACIONES)).hitos.find((h) => h.clase === 'entrada')!;
      expect((await entrada(traspaso)).documentos).toEqual([LT_REF]);
      await placaPorDefecto(m);
      expect(await entrada(traspaso)).toEqual({
        id: `${traspaso}:entrada`, tipo: null, fecha: aprobado.toISOString(), actorNombre: null, destino: null, motivo: null,
        estadoNuevo: 'entrada', clase: 'entrada', documentos: [LT_REF, PL_REF], contexto: {},
      });
    });
  });

  it('`envio_ot` con recogida, mensajero, proveedor y organismo; alcance del proveedor y del ajeno', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const envio = await enviarRecogida({
        documentos: [lt(t)], asignaciones: [{ organismoCodigo: m.orgRuta, proveedorLogisticaId: m.A, mensajeroId: m.mensajeroA }],
      }, ctxDe(m));
      const [rec] = await m.tx`SELECT r.numero, r.enviada_en FROM flito_logistica_recogidas r
        JOIN flito_logistica_recogida_ots o ON o.recogida_id = r.id JOIN flito_logistica_recogida_items i ON i.recogida_ot_id = o.id
        WHERE i.tramite_id = ${t}`;
      const envioDe = async (alcance: Parameters<typeof lineaTiempoTramite>[1]) =>
        (await lineaTiempoTramite(t, alcance)).hitos.find((h) => h.clase === 'envio_ot')!;

      const op = await envioDe(OPERACIONES);
      expect(envio).toBeTruthy();
      expect(op).toMatchObject({ tipo: 'enviado_a_ot', actorNombre: 'Operadora', documentos: [LT_REF] });
      expect(op.contexto).toEqual({
        recogidaNumero: rec!.numero, recogidaEnviadaEn: new Date(rec!.enviada_en as string).toISOString(), mensajeroNombre: 'Mensajero A',
        organismoNombre: `Organismo ${m.orgRuta}`, proveedorNombre: expect.stringMatching(/^Recogida A /),
      });
      // El proveedor A: su mensajero sí; el actor (Operaciones) no; su propio proveedor, en null.
      const deA = await envioDe(deProveedor(m.A));
      expect([deA.actorNombre, deA.contexto.mensajeroNombre, deA.contexto.proveedorNombre]).toEqual([null, 'Mensajero A', null]);
      // Un proveedor ajeno (B): tampoco el mensajero de A.
      const deB = await envioDe(deProveedor(m.B));
      expect([deB.actorNombre, deB.contexto.mensajeroNombre, deB.contexto.proveedorNombre]).toEqual([null, null, null]);
      expect(JSON.stringify(op)).not.toMatch(/costo|precio|payload/);
    });
  });

  it('`lote` de un tramo `cierre_ot`: mensajero y compañía; el mismo evento en un tramo manual es `otro`', async () => {
    await conMundo(async (m) => {
      const t = await tramite(m);
      const d = await documento(m, t, { estado: 'en_acta', proveedor: m.A });
      const tramoDe = async (eventoOrigen: string) => (await m.tx`INSERT INTO flito_logistica_traslados
        (compania_id, destino, origen, estado, medio, mensajero_id, evento_origen)
        VALUES (${m.ciaA}, 'flit', 'organismo', 'registrado', 'mensajero', ${m.mensajeroA}, ${eventoOrigen}) RETURNING id`)[0]!.id as string;
      const cierre = await tramoDe('cierre_ot');
      const manual = await tramoDe('manual');
      const ahora = Date.now();
      const eLote = await evento(m, d, { tipo: 'destino_registrado', estadoNuevo: 'en_acta', trasladoId: cierre, destino: 'flit', motivo: 'Ruta por FLIT', en: new Date(ahora - 2000) });
      const eManual = await evento(m, d, { tipo: 'destino_registrado', estadoNuevo: 'en_acta', trasladoId: manual, destino: 'flit', en: new Date(ahora - 1000) });

      const hs = sinEntrada((await lineaTiempoTramite(t, OPERACIONES)).hitos);
      // Orden: del más reciente al más antiguo.
      expect(hs.map((h) => [h.id, h.clase])).toEqual([[eManual, 'otro'], [eLote, 'lote']]);
      expect(hs[1]).toMatchObject({ destino: 'flit', motivo: 'Ruta por FLIT' });
      expect(hs[1]!.contexto).toEqual({ mensajeroNombre: 'Mensajero A', companiaNombre: expect.stringMatching(/^Cia recogida /) });
      expect(hs[0]!.contexto).toEqual({});
      // Al proveedor B, el mensajero de A no.
      const deB = sinEntrada((await lineaTiempoTramite(t, deProveedor(m.B))).hitos);
      expect(deB.find((h) => h.id === eLote)!.contexto.mensajeroNombre).toBeNull();
    });
  });

  it('`no_llego`: la marca de la línea del tramo es un hito (actor, mensajero, motivo), fusionado; ajeno → nombres null; sin marca → nada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m, { tipoTramite: 'Traspaso' });
      const dLt = await documento(m, t, { tipo: 'licencia_transito', estado: 'en_acta', proveedor: m.A });
      const dPl = await documento(m, t, { tipo: 'placa', estado: 'en_acta', proveedor: m.A });
      const [tramo] = await m.tx`INSERT INTO flito_logistica_traslados (compania_id, destino, origen, estado, medio, mensajero_id)
        VALUES (${m.ciaA}, 'flit', 'organismo', 'en_ruta', 'mensajero', ${m.mensajeroA}) RETURNING id`;
      const [motivo] = await m.tx`SELECT id FROM flito_logistica_motivos_llegada LIMIT 1`;
      const linea = async (documentoId: string, marca: Date | null) => (await m.tx`INSERT INTO flito_logistica_traslado_lts
        (traslado_id, destino, documento_id, estado, concepto_precio, motivo_llegada_id, no_llego_motivo, no_llego_por_id, no_llego_en)
        VALUES (${tramo!.id}, 'flit', ${documentoId}, 'en_ruta', 'legado', ${motivo!.id},
          ${marca ? 'No venía en el sobre' : null}, ${marca ? m.operador : null}, ${marca ? marca.toISOString() : null})
        RETURNING id`)[0]!.id as string;
      // La placa primero: el id del hito fusionado sigue siendo el de la línea de la licencia.
      const marca = new Date(Date.now() - 60_000);
      const lPl = await linea(dPl, marca);
      const lLt = await linea(dLt, marca);

      const noLlego = async (alcance: Parameters<typeof lineaTiempoTramite>[1]) =>
        (await lineaTiempoTramite(t, alcance)).hitos.filter((h) => h.clase === 'no_llego');
      const op = await noLlego(OPERACIONES);
      expect(op).toEqual([{
        id: `${lLt}:no_llego`, tipo: null, fecha: marca.toISOString(), actorNombre: 'Operadora', destino: null,
        motivo: 'No venía en el sobre', estadoNuevo: 'no_llego', clase: 'no_llego', documentos: [LT_REF, PL_REF],
        contexto: { mensajeroNombre: 'Mensajero A' },
      }]);
      expect(JSON.stringify(op)).not.toContain(lPl);
      expect(JSON.stringify(op)).not.toMatch(/costo|precio/);
      // El proveedor A: su mensajero sí; el actor (Operaciones) no. Un proveedor ajeno (B): ninguno de los dos.
      const [deA] = await noLlego(deProveedor(m.A));
      expect([deA!.actorNombre, deA!.contexto.mensajeroNombre]).toEqual([null, 'Mensajero A']);
      const [deB] = await noLlego(deProveedor(m.B));
      expect([deB!.actorNombre, deB!.contexto.mensajeroNombre, deB!.motivo]).toEqual([null, null, 'No venía en el sobre']);

      // Sin marca (otra recepción la limpió, o nunca la hubo) → sin hito.
      const t2 = await tramite(m);
      const d2 = await documento(m, t2, { estado: 'en_acta', proveedor: m.A });
      await linea(d2, null);
      expect((await lineaTiempoTramite(t2, OPERACIONES)).hitos.filter((h) => h.clase === 'no_llego')).toEqual([]);
      await m.tx`UPDATE flito_logistica_traslado_lts SET no_llego_motivo = NULL, no_llego_por_id = NULL, no_llego_en = NULL
        WHERE id IN (${lLt}, ${lPl})`;
      expect(await noLlego(OPERACIONES)).toEqual([]);
    });
  });

  it('N6: el cierre histórico y su reapertura se conservan como hitos del trámite, en orden, sin documento', async () => {
    await conMundo(async (m) => {
      await parametros(m); // sin tipos con placa: la entrada es solo de la licencia
      const t = await tramite(m, { aprobado: new Date(Date.now() - 10 * 86_400_000) });
      const cerrado = new Date(Date.now() - 5 * 86_400_000);
      const reabierto = new Date(Date.now() - 86_400_000);
      const [c] = await m.tx`INSERT INTO flito_logistica_cierres_historicos
        (tramite_id, lote, motivo, criterio, cerrado_en, revertido_en, revertido_por_id, motivo_reversion)
        VALUES (${t}, 'lote-prueba', 'Depuración', 'criterio de prueba', ${cerrado.toISOString()}, ${reabierto.toISOString()}, ${m.operador}, 'Volvió a moverse')
        RETURNING id`;
      const r = await lineaTiempoTramite(t, OPERACIONES);
      expect(r.documentoId).toBeNull();
      expect(r.hitos.map((h) => [h.id, h.clase, h.tipo, h.documentos])).toEqual([
        [`${c!.id}:reabierto`, 'cierre_historico_revertido', 'cierre_historico_revertido', []],
        [c!.id, 'cierre_historico', 'cierre_historico', []],
        [`${t}:entrada`, 'entrada', null, [LT_REF]],
      ]);
      expect(r.hitos[0]).toMatchObject({ actorNombre: 'Operadora', motivo: 'Volvió a moverse' });
      expect(r.hitos[1]).toMatchObject({ actorNombre: null, motivo: 'Depuración' });
      // Al proveedor, quien reabrió (Operaciones) sale sin nombre.
      const deA = await lineaTiempoTramite(t, deProveedor(m.A));
      expect(deA.hitos[0]!.actorNombre).toBeNull();
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 B2 — hitos de la cuenta en la línea del trámite (ADR-0064, Q7)', () => {
  const hace = (min: number): Date => new Date(Date.now() - min * 60_000);
  async function excepcion(m: MundoRecogida, t: string, o: { creada: Date; por?: number; revocada?: Date; revocadaPor?: number; concepto?: string }): Promise<string> {
    const [x] = await m.tx`INSERT INTO flito_excepciones_autogestion (tramite_id, concepto, motivo, creado_por_id, created_at, revocado_en, revocado_por_id, revocado_motivo)
      VALUES (${t}, ${o.concepto ?? 'logistica'}, 'Texto libre de Trámites', ${o.por ?? m.operador}, ${o.creada.toISOString()},
        ${o.revocada?.toISOString() ?? null}, ${o.revocada ? o.revocadaPor ?? m.operador : null}, ${o.revocada ? 'Otro texto libre' : null}) RETURNING id`;
    return x!.id as string;
  }
  const deCuenta = (hs: Hito[]) => hs.filter((h) => h.clase === 'agregado_a_cuenta' || h.clase === 'quitado_de_cuenta');
  const hitos = async (t: string, alcance: Parameters<typeof lineaTiempoTramite>[1] = OPERACIONES) => (await lineaTiempoTramite(t, alcance)).hitos;

  it('viva: un hito, sin documento ni motivo y sin el texto escrito en Trámites; otro concepto no da hitos', async () => {
    await conMundo(async (m) => {
      const [t, soat] = [await tramite(m), await tramite(m)];
      const creada = hace(30);
      const x = await excepcion(m, t, { creada });
      await excepcion(m, soat, { creada, concepto: 'soat' });
      const hs = await hitos(t);
      expect(deCuenta(hs)).toEqual([{
        id: `${x}:agregado`, tipo: null, fecha: creada.toISOString(), actorNombre: 'Operadora', destino: null, motivo: null,
        estadoNuevo: 'agregado_a_cuenta', clase: 'agregado_a_cuenta', documentos: [], contexto: {},
      }]);
      expect(JSON.stringify(hs)).not.toContain('exto libre');
      expect(deCuenta(await hitos(soat))).toEqual([]);
    });
  });

  it('agregado, quitado y vuelto a agregar: todos sus hitos, del más reciente al más antiguo, con quien hizo cada uno', async () => {
    await conMundo(async (m) => {
      const t = await tramite(m);
      const x1 = await excepcion(m, t, { creada: hace(50), revocada: hace(40), revocadaPor: m.mensajeroFlito });
      const x2 = await excepcion(m, t, { creada: hace(30) });
      const hs = deCuenta(await hitos(t));
      expect(hs.map((h) => [h.id, h.clase, h.actorNombre, h.motivo, h.estadoNuevo])).toEqual([
        [`${x2}:agregado`, 'agregado_a_cuenta', 'Operadora', null, 'agregado_a_cuenta'],
        [`${x1}:quitado`, 'quitado_de_cuenta', 'Mensajero FLITO', null, 'quitado_de_cuenta'],
        [`${x1}:agregado`, 'agregado_a_cuenta', 'Operadora', null, 'agregado_a_cuenta'],
      ]);
    });
  });

  it('el proveedor ve los hitos sin el nombre de Operaciones (con el de los suyos); una compañía, con él, como en los vecinos', async () => {
    await conMundo(async (m) => {
      const t = await tramite(m);
      await excepcion(m, t, { creada: hace(50), revocada: hace(40), revocadaPor: m.mensajeroA });
      const nombres = async (alcance: Parameters<typeof lineaTiempoTramite>[1]) => deCuenta(await hitos(t, alcance)).map((h) => h.actorNombre);
      expect(await nombres(deProveedor(m.A))).toEqual(['Mensajero A', null]);
      expect(await nombres(deProveedor(m.B))).toEqual([null, null]);
      expect(await nombres({ enlace: 'compania', companiaId: m.ciaA })).toEqual(['Mensajero A', 'Operadora']);
    });
  });

  it('la línea abierta por documento sigue sin hitos del trámite, como la entrada y el cierre', async () => {
    await conMundo(async (m) => {
      const t = await tramite(m);
      const d = await documento(m, t, { proveedor: m.A });
      await excepcion(m, t, { creada: hace(30) });
      expect((await lineaTiempoDocumento(d, OPERACIONES)).hitos).toEqual([]);
    });
  });
});
