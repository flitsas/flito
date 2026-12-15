// Épica #15055, B2 (ADR-0064) — la cuenta de logística POR TRÁMITE, contra PostgreSQL de verdad dentro de una transacción
// con ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · la entrada a «Hoy»: Entregado, la excepción, [P-C], la depuración que NO se salta, el proveedor y la fecha de entrada;
//   · los sitios aguas abajo: lo agregado de una compañía con la logística APAGADA se escanea, se traslada y lo ve su
//     proveedor, y lo no agregado de la MISMA compañía sigue fuera. Un caso por sitio;
//   · el alcance por COMPAÑÍA (`companiaConLogisticaSql`): solo mientras a lo agregado le quede logística pendiente.
// Sin personas reales.
import 'express-async-errors';
import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({
  uploadEntityDocument: vi.fn().mockResolvedValue('storage/x'), removeEntityDocument: vi.fn(), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica.acta-pdf.js', () => ({ generarActaPdf: vi.fn().mockResolvedValue('pdf') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, compania, conMundo, ctxDe, documento, lt, OPERACIONES, parametros, rechazo, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { FIRMA_PNG, mandarARecoger, placaDe } = await import('../helpers/ruta-mundo.js');
const { testToken } = await import('../helpers/auth.js');
const { conAlcance } = await import('../helpers/frontera.js');
const { db } = await import('../../src/db/client.js');
const { clasificarLlaves, poolHoy } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { asegurarDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica.elegibilidad.js');
const { pasarAlProveedorVigente } = await import('../../src/modules/flito-logistica/flito-logistica.base.js');
const { enAlcanceLogistica } = await import('../../src/modules/flito-logistica/flito-logistica.alcance.js');
const { consultarVehiculo, escanearLt, validarLt } = await import('../../src/modules/flito-logistica/flito-logistica.escaneo.js');
const { candidatosDe, resolverTramite } = await import('../../src/modules/flito-logistica/flito-logistica.pendientes.js');
const { facetas, listar } = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');
const { buscarHistorialPlaca } = await import('../../src/modules/flito-logistica/flito-logistica-historial.service.js');
const { companiasDeLaLibreta } = await import('../../src/modules/flito-logistica/flito-logistica-direcciones.service.js');
const { enFlit, mensajerosParaProgramar } = await import('../../src/modules/flito-logistica/flito-logistica-flit.service.js');
const { programarEntrega, recibirPorCorreo } = await import('../../src/modules/flito-logistica/flito-logistica-tramos-auto.service.js');
const { exigirCompaniaRegistrable, idsClasificadosDe, registrarTraslado } = await import('../../src/modules/flito-logistica/flito-logistica-traslados.service.js');
const { despacharTraslado, entregarTraslado } = await import('../../src/modules/flito-logistica/flito-logistica-traslados-ciclo.service.js');
const { registrarNovedad } = await import('../../src/modules/flito-logistica/flito-logistica.service.js');
const { default: rutasDirecciones } = await import('../../src/modules/flito-logistica/flito-logistica-direcciones.routes.js');
const { insertarExcepcionLogistica } = await import('../../src/modules/flito-excepciones/flito-excepciones.service.js');
const { calcular } = await import('../../src/modules/flito-liquidacion/flito-liquidacion.service.js');

const HORA = 3_600_000;
const enPool = async (t: string) => (await clasificarLlaves(db, [lt(t)])).get(`${t}|licencia_transito`) ?? null;
/** Agrega el trámite a la cuenta, como el muro o el desbloqueo de Trámites. */
async function agregar(m: MundoRecogida, t: string, cuando?: Date): Promise<void> {
  await db.transaction((tx) => insertarExcepcionLogistica(tx, { tramiteId: t, idFlit: 'F-1', motivo: 'Motivo de prueba' }, ctxDe(m)));
  if (cuando) await m.tx`UPDATE flito_excepciones_autogestion SET created_at = ${cuando.toISOString()} WHERE tramite_id = ${t}`;
}
/** Una compañía apagada (que conserva el proveedor A) con dos trámites: uno agregado a la cuenta y otro no. */
async function apagadaConDos(m: MundoRecogida): Promise<{ cia: number; si: string; no: string }> {
  await parametros(m);
  const cia = await compania(m.tx, m.A, { autogestionable: true });
  const [si, no] = [await tramite(m, { cia }), await tramite(m, { cia })];
  await agregar(m, si);
  return { cia, si, no };
}
const proveedorA = (m: MundoRecogida) => ({ enlace: 'proveedor', proveedorId: m.A }) as const;
const duenoDe = async (m: MundoRecogida, doc: string) => (await m.tx`SELECT proveedor_logistica_id AS p FROM flito_logistica_documentos WHERE id = ${doc}`)[0]!.p as string | null;
const tarifa = async (m: MundoRecogida, cia: number, concepto: string, valor: number) => {
  await m.tx`INSERT INTO flito_tarifas_vigencias (compania_id, concepto, valor, vigente_desde) VALUES (${cia}, ${concepto}, ${valor}, now() - interval '30 days')`;
};

describe.skipIf(!HAY_BASE)('Épica #15055 B2 — la entrada a «Hoy», por trámite', () => {
  it('Entregado entra como Aprobado, con `estadoFlit`; lo que entra por la regla no lleva `agregadaACuenta`, aunque tenga la excepción', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [entregado, aprobado] = [await tramite(m, { flitEstado: 'Entregado' }), await tramite(m)];
      await agregar(m, aprobado); // redundante: la regla ya lo hace entrar
      expect(await enPool(entregado)).toMatchObject({ situacion: 'por_enviar', estadoFlit: 'entregado', agregadaACuenta: false });
      const { documentos } = await poolHoy({ companiaIds: [m.ciaA] });
      expect(new Map(documentos.map((d) => [d.tramiteId, d.estadoFlit]))).toEqual(new Map([[entregado, 'entregado'], [aprobado, 'aprobado']]));
      for (const d of documentos) expect(d).not.toHaveProperty('agregadaACuenta');
    });
  });

  it('la excepción salta la compañía apagada y [P-C], y lleva el proveedor que la compañía conserva', async () => {
    await conMundo(async (m) => {
      const { cia, si, no } = await apagadaConDos(m);
      const nueva = await compania(m.tx, m.B, { habilitadaEn: new Date('2026-12-01T00:00:00Z') });
      const [antes, antesAgregado] = [await tramite(m, { cia: nueva, aprobado: new Date('2026-11-20T15:00:00Z') }), await tramite(m, { cia: nueva, aprobado: new Date('2026-11-20T15:00:00Z') })];
      await agregar(m, antesAgregado);
      expect([await enPool(no), await enPool(antes)]).toEqual([null, null]);
      expect(await enPool(si)).toMatchObject({ situacion: 'por_enviar', proveedorLogisticaId: m.A, agregadaACuenta: true });
      expect(await enPool(antesAgregado)).toMatchObject({ situacion: 'por_enviar', proveedorLogisticaId: m.B, agregadaACuenta: true });
      const hoy = await poolHoy({ companiaIds: [cia] });
      expect(hoy.documentos.map((d) => [d.tramiteId, d.agregadaACuenta])).toEqual([[si, true]]);
    });
  });

  it('la excepción NO salta la depuración, el trámite anulado, otro estado ni la falta de compañía; revocada, no cuenta', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const cia = await compania(m.tx, m.A, { autogestionable: true });
      const depurado = await tramite(m, { cia });
      await m.tx`INSERT INTO flito_logistica_cierres_historicos (tramite_id, lote, motivo, criterio) VALUES (${depurado}, 'test-epica-15055', 'Depuración', 'Antes del corte')`;
      const revocado = await tramite(m, { cia });
      const otros = [await tramite(m, { cia, estado: 'anulado' }), await tramite(m, { cia, flitEstado: 'En proceso' }), await tramite(m, { cia: null })];
      for (const t of [depurado, revocado, ...otros]) await agregar(m, t);
      await m.tx`UPDATE flito_excepciones_autogestion SET revocado_en = now(), revocado_motivo = 'Prueba' WHERE tramite_id = ${revocado}`;
      for (const t of [depurado, revocado, ...otros]) expect(await enPool(t)).toBeNull();
      await m.tx`UPDATE flito_logistica_cierres_historicos SET revertido_en = now(), revertido_por_id = ${m.operador}, motivo_reversion = 'Prueba' WHERE tramite_id = ${depurado}`;
      expect(await enPool(depurado)).not.toBeNull();
    });
  });

  it('la fecha de entrada es la del agregado solo si entra por él; por la regla, la del estado', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const viejo = new Date(Date.now() - 60 * 24 * HORA);
      const ayer = new Date(Date.now() - 24 * HORA);
      const agregado = await tramite(m, { cia: await compania(m.tx, m.A, { autogestionable: true }), aprobado: viejo });
      const porRegla = await tramite(m, { aprobado: viejo });
      for (const t of [agregado, porRegla]) await agregar(m, t, ayer);
      expect((await enPool(agregado))!.entroEn.getTime()).toBe(ayer.getTime());
      expect((await enPool(porRegla))!.entroEn.getTime()).toBe(viejo.getTime());
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 B2 — aguas abajo: lo agregado de una compañía apagada se opera; lo demás, no', () => {
  it('materializar y «Mandar a recoger»: estampan el proveedor solo en lo agregado', async () => {
    await conMundo(async (m) => {
      const { si, no } = await apagadaConDos(m);
      const ot = await mandarARecoger(m, [si]);
      expect(await duenoDe(m, ot.documento(si))).toBe(m.A);
      const { ids } = await db.transaction((tx) => asegurarDocumentos(tx, [lt(no)]));
      expect(await duenoDe(m, ids.get(`${no}|licencia_transito`)!)).toBeNull();
    });
  });

  it('alcance (`condicionTramitesLogistica`): su proveedor alcanza lo agregado, también Entregado; otro proveedor, no', async () => {
    await conMundo(async (m) => {
      const { cia, si, no } = await apagadaConDos(m);
      const entregado = await tramite(m, { cia, flitEstado: 'Entregado' });
      await agregar(m, entregado);
      const ve = (t: string, p: string) => enAlcanceLogistica('tramite', t, { enlace: 'proveedor', proveedorId: p });
      expect([await ve(si, m.A), await ve(entregado, m.A), await ve(no, m.A), await ve(si, m.B)]).toEqual([true, true, false, false]);
    });
  });

  it('escaneo: valida, consulta y registra lo agregado con su proveedor; lo no agregado no se encuentra', async () => {
    await conMundo(async (m) => {
      const { si, no } = await apagadaConDos(m);
      const entrada = async (t: string) => ({ placa: await placaDe(m, t), numeroLicencia: `LIC${sello()}`, numeroLt: `LT${sello()}` });
      const [eSi, eNo] = [await entrada(si), await entrada(no)];
      for (const alcance of [OPERACIONES, proveedorA(m)]) {
        expect((await validarLt(eSi, alcance)).resultado).toBe('relacionada');
        expect((await validarLt(eNo, alcance)).resultado).not.toBe('relacionada');
        expect([(await consultarVehiculo(eSi.placa, alcance)).encontrado, (await consultarVehiculo(eNo.placa, alcance)).encontrado]).toEqual([true, false]);
      }
      const r = await escanearLt(eSi, null, {}, ctxDe(m, m.mensajeroA, proveedorA(m)));
      expect(r.resultado).toBe('recogido');
      expect(await duenoDe(m, r.documentoId!)).toBe(m.A);
      expect((await escanearLt(eNo, null, {}, ctxDe(m))).resultado).not.toBe('recogido');
      expect((await m.tx`SELECT 1 FROM flito_logistica_documentos WHERE tramite_id = ${no}`).length).toBe(0);
    });
  });

  it('un ENTREGADO agregado está en «Hoy», pero no se valida, consulta ni escanea: eso sigue solo con Aprobado', async () => {
    await conMundo(async (m) => {
      const { cia } = await apagadaConDos(m);
      const t = await tramite(m, { cia, flitEstado: 'Entregado' });
      await agregar(m, t);
      expect(await enPool(t)).toMatchObject({ situacion: 'por_enviar', estadoFlit: 'entregado', agregadaACuenta: true });
      const entrada = { placa: await placaDe(m, t), numeroLicencia: `LIC${sello()}`, numeroLt: `LT${sello()}` };
      for (const alcance of [OPERACIONES, proveedorA(m)]) {
        expect((await validarLt(entrada, alcance)).resultado).not.toBe('relacionada');
        expect((await consultarVehiculo(entrada.placa, alcance)).encontrado).toBe(false);
      }
      expect((await escanearLt(entrada, null, {}, ctxDe(m))).resultado).not.toBe('recogido');
      expect((await m.tx`SELECT 1 FROM flito_logistica_documentos WHERE tramite_id = ${t}`).length).toBe(0);
    });
  });

  it('pendientes de trámite: candidato y resuelto si está agregado; si no, TRAMITE_NO_CANDIDATO', async () => {
    await conMundo(async (m) => {
      const { si, no } = await apagadaConDos(m);
      const suelta = async (t: string) => (await m.tx`INSERT INTO flito_logistica_documentos (tipo, estado, organismo_codigo, vehiculo_id)
        SELECT 'licencia_transito', 'recogido', organismo_codigo, vehiculo_id FROM flito_tramites WHERE id = ${t} RETURNING id`)[0]!.id as string;
      const [dSi, dNo] = [await suelta(si), await suelta(no)];
      expect([(await candidatosDe(dSi)).map((c) => c.tramiteId), await candidatosDe(dNo)]).toEqual([[si], []]);
      expect(await resolverTramite(dSi, si, ctxDe(m))).toMatchObject({ tramiteId: si });
      expect(await duenoDe(m, dSi)).toBe(m.A);
      expect(await rechazo(resolverTramite(dNo, no, ctxDe(m)))).toMatchObject({ codigo: 'TRAMITE_NO_CANDIDATO' });
    });
  });

  it('traslados y cerrar-lote: viaja lo agregado; un lote con algo no agregado, 409 sin crear nada', async () => {
    await conMundo(async (m) => {
      const { cia, si, no } = await apagadaConDos(m);
      await tarifa(m, cia, 'logistica_cliente', 10000);
      const [dSi, dNo] = [await documento(m, si, { estado: 'clasificado', proveedor: m.A }), await documento(m, no, { estado: 'clasificado' })];
      const registrar = (ds: string[]) => registrarTraslado({ companiaId: cia, destino: 'cliente', lts: ds.map((documentoId) => ({ documentoId })) }, { ...ctxDe(m), operaAjenas: true });
      expect(await idsClasificadosDe(cia)).toEqual([dSi]);
      await exigirCompaniaRegistrable(cia);
      const sinAgregados = await compania(m.tx, m.A, { autogestionable: true });
      expect(await rechazo(exigirCompaniaRegistrable(sinAgregados))).toMatchObject({ status: 409, codigo: 'LOGISTICA_AUTOGESTIONADA' });

      expect(await rechazo(registrar([dSi, dNo]))).toMatchObject({ status: 409, codigo: 'LOGISTICA_AUTOGESTIONADA' });
      expect((await m.tx`SELECT 1 FROM flito_logistica_traslados WHERE compania_id = ${cia}`).length).toBe(0);
      const t = await registrar([dSi]);
      const [acta] = await m.tx`SELECT proveedor_logistica_id AS p FROM flito_logistica_actas WHERE traslado_id = ${t.id}`;
      expect(acta!.p).toBe(m.A);
    });
  });

  it('tramos automáticos: recepción por correo con su proveedor, y programar entrega solo de lo agregado', async () => {
    await conMundo(async (m) => {
      const { cia, si, no } = await apagadaConDos(m);
      await recibirPorCorreo({ transportadora: 'Transportadora de prueba', porCompania: [{ companiaId: cia, costo: 9000, documentos: [lt(si)] }] }, ctxDe(m));
      const [d] = await m.tx`SELECT id, estado, proveedor_logistica_id AS p FROM flito_logistica_documentos WHERE tramite_id = ${si} AND tipo = 'licencia_transito'`;
      expect([d!.estado, d!.p]).toEqual(['en_flit', m.A]);
      expect(await rechazo(recibirPorCorreo({ transportadora: 'Transportadora de prueba', porCompania: [{ companiaId: cia, costo: 9000, documentos: [lt(no)] }] }, ctxDe(m))))
        .toMatchObject({ codigo: 'DOCUMENTO_NO_PENDIENTE' });

      const dNo = await documento(m, no, { estado: 'en_flit' });
      const programar = (ds: string[]) => programarEntrega({ companiaId: cia, documentoIds: ds, mensajeroId: m.mensajeroA, direccion: null }, ctxDe(m));
      expect(await rechazo(programar([d!.id as string, dNo]))).toMatchObject({ status: 409, codigo: 'LOGISTICA_AUTOGESTIONADA' });
      expect(await programar([d!.id as string])).toMatchObject({ documentos: 1 });
    });
  });

  it('«En FLIT» y sus mensajeros: el grupo de la compañía apagada lleva proveedor solo con algo agregado', async () => {
    await conMundo(async (m) => {
      const { cia, si } = await apagadaConDos(m);
      const otra = await compania(m.tx, m.A, { autogestionable: true });
      await documento(m, si, { estado: 'en_flit', proveedor: m.A });
      await documento(m, await tramite(m, { cia: otra }), { estado: 'en_flit' });
      const grupos = new Map((await enFlit(OPERACIONES)).grupos.map((g) => [g.compania.id, g.proveedor?.id ?? null]));
      expect([grupos.get(cia), grupos.get(otra)]).toEqual([m.A, null]);
      const p = await mensajerosParaProgramar(cia, proveedorA(m));
      expect([p.proveedor?.id, p.mensajeros.map((x) => x.id).includes(m.mensajeroA)]).toEqual([m.A, true]);
      expect((await mensajerosParaProgramar(otra, OPERACIONES)).proveedor).toBeNull();
      expect(await rechazo(mensajerosParaProgramar(otra, proveedorA(m)))).toMatchObject({ status: 404 });
    });
  });

  it('consola, facetas e historial por placa: solo lo agregado, para Operaciones y para su proveedor', async () => {
    await conMundo(async (m) => {
      const { cia, si, no } = await apagadaConDos(m);
      const [nit] = await m.tx`UPDATE flito_tramites SET compania_nit = ${`N${sello()}`} WHERE compania_id = ${cia} AND id = ${si} RETURNING compania_nit AS n`;
      await m.tx`UPDATE flito_tramites SET compania_nit = ${nit!.n} WHERE id = ${no}`;
      for (const alcance of [OPERACIONES, proveedorA(m)]) {
        const r = await listar({ empresas: [nit!.n as string] }, alcance);
        expect([r.total, r.items.map((i) => [i.tramiteId, i.estadoSimple])]).toEqual([1, [[si, 'pendiente']]]);
        expect((await facetas(alcance)).empresas.map((e) => e.nit)).toContain(nit!.n);
        const historial = async (t: string) => (await buscarHistorialPlaca(await placaDe(m, t), alcance, { actas: false, viajes: false })).tramites.length;
        expect([await historial(si), await historial(no)]).toEqual([1, 0]);
      }
    });
  });

  it('libreta de direcciones: la compañía apagada aparece solo si tiene algo agregado, y solo a su proveedor', async () => {
    await conMundo(async (m) => {
      const { cia } = await apagadaConDos(m);
      const otra = await compania(m.tx, m.A, { autogestionable: true });
      const suyas = (await companiasDeLaLibreta(proveedorA(m))).map((c) => c.id);
      expect([suyas.includes(cia), suyas.includes(otra)]).toEqual([true, false]);
      expect((await companiasDeLaLibreta({ enlace: 'proveedor', proveedorId: m.B })).map((c) => c.id)).not.toContain(cia);
    });
  });

  it('al cerrar un acta, solo los documentos de lo agregado pasan al proveedor vigente', async () => {
    await conMundo(async (m) => {
      const { si, no } = await apagadaConDos(m);
      const [dSi, dNo] = [await documento(m, si, { estado: 'devuelto', proveedor: m.B }), await documento(m, no, { estado: 'devuelto', proveedor: m.B })];
      await db.transaction((tx) => pasarAlProveedorVigente(tx, [dSi, dNo]));
      expect([await duenoDe(m, dSi), await duenoDe(m, dNo)]).toEqual([m.A, m.B]);
    });
  });

  it('cobro (Q1): la liquidación cobra la logística de lo agregado y no la de lo demás; revocada, deja de cobrarla', async () => {
    await conMundo(async (m) => {
      const { cia, si, no } = await apagadaConDos(m);
      await tarifa(m, cia, 'logistica', 25000);
      const cobro = async (t: string) => (await calcular(t)).logistica.valor;
      expect([await cobro(si), await cobro(no)]).toEqual([25000, null]);
      await m.tx`UPDATE flito_excepciones_autogestion SET revocado_en = now(), revocado_motivo = 'Prueba' WHERE tramite_id = ${si}`;
      expect(await cobro(si)).toBeNull();
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 B2 — el alcance por compañía dura lo que la logística pendiente de lo agregado', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/flito/logistica/direcciones', conAlcance('logistica', rutasDirecciones));
  const CUERPO = { alias: 'Sede nueva', direccion: 'Calle de prueba 1', municipio: 'Municipio de prueba' };

  /**
   * La libreta de `cia` por HTTP, con un usuario del proveedor A: si sale en el selector, la lectura y cada escritura (el
   * `codigo` si la respuesta lo trae, o el estado).
   */
  async function libreta(m: MundoRecogida, cia: number) {
    const dir = async (alias: string) => (await m.tx`INSERT INTO flito_cliente_direcciones (compania_id, alias, direccion, municipio, contacto_nombre, contacto_telefono, predeterminada, creado_por_id)
      VALUES (${cia}, ${`${alias} ${sello()}`}, 'Calle de prueba 2', 'Municipio de prueba', 'Contacto de prueba', '0000000000', false, ${m.operador}) RETURNING id`)[0]!.id as string;
    const [a, b, c] = [await dir('Editar'), await dir('Marcar'), await dir('Desactivar')];
    const auth = `Bearer ${await testToken({ sub: m.mensajeroA, role: 'mensajero', tipoEnlace: 'proveedor', funciones: ['logistica.direcciones.ver', 'logistica.direcciones.gestionar'] })}`;
    const r = (metodo: 'get' | 'post' | 'patch', ruta: string) => request(app)[metodo](`/api/flito/logistica/direcciones${ruta}`).set('Authorization', auth);
    const selector = await r('get', '/companias');
    expect(selector.status).toBe(200);
    const lectura = await r('get', `/companias/${cia}`);
    const que = (x: { status: number; body: { codigo?: string } }) => x.body.codigo ?? x.status;
    const salida = {
      enSelector: (selector.body as Array<{ id: number }>).some((x) => x.id === cia),
      leer: lectura.status, soloLectura: lectura.body.soloLectura as boolean | undefined,
      crear: que(await r('post', `/companias/${cia}`).send({ ...CUERPO, alias: `Sede ${sello()}` })),
      editar: que(await r('patch', `/${a}`).send({ direccion: 'Calle cambiada 9' })),
      predeterminada: que(await r('post', `/${b}/predeterminada`)),
      desactivar: que(await r('post', `/${c}/desactivar`)),
    };
    const filas = await m.tx`SELECT id, direccion, predeterminada, activa FROM flito_cliente_direcciones WHERE id IN (${a}, ${b}, ${c})`;
    const intactas = filas.every((f) => f.direccion === 'Calle de prueba 2' && !f.predeterminada && f.activa);
    return { ...salida, intactas };
  }
  /** Con logística pendiente: la ve, pero no la cambia (ADR-0065, R41). */
  const SOLO = 'LIBRETA_SOLO_LECTURA';
  const LA_VE = { enSelector: true, leer: 200, soloLectura: true, crear: SOLO, editar: SOLO, predeterminada: SOLO, desactivar: SOLO, intactas: true };
  const SIN_ACCESO = { enSelector: false, leer: 404, soloLectura: undefined, crear: 403, editar: 403, predeterminada: 403, desactivar: 403, intactas: true };
  const excepcionViva = async (m: MundoRecogida, t: string) => (await m.tx`SELECT 1 FROM flito_excepciones_autogestion
    WHERE tramite_id = ${t} AND concepto = 'logistica' AND revocado_en IS NULL`).length === 1;
  /** ¿Cuenta la compañía para su proveedor? Es la misma condición en el selector, los mensajeros y el registro de viajes. */
  async function cuenta(m: MundoRecogida, cia: number) {
    const si = async (p: Promise<unknown>) => p.then(() => true, () => false);
    return [
      (await companiasDeLaLibreta(proveedorA(m))).some((c) => c.id === cia),
      (await companiasDeLaLibreta(OPERACIONES)).some((c) => c.id === cia),
      await si(mensajerosParaProgramar(cia, proveedorA(m))),
      (await mensajerosParaProgramar(cia, OPERACIONES)).proveedor?.id === m.A,
      await si(exigirCompaniaRegistrable(cia)),
    ];
  }
  const SI = [true, true, true, true, true];
  const NO = [false, false, false, false, false];

  it('entregado su único trámite, el proveedor deja de ver la libreta (404 al leer, 403 al escribir); la excepción y el cobro siguen', async () => {
    await conMundo(async (m) => {
      const { cia, si } = await apagadaConDos(m);
      await tarifa(m, cia, 'logistica', 25000);
      const doc = await documento(m, si, { estado: 'en_flit', proveedor: m.A });
      expect(await libreta(m, cia)).toEqual(LA_VE);

      // La entrega real: programar, despachar y entregar.
      const ctx = { ...ctxDe(m), operaAjenas: true };
      await programarEntrega({ companiaId: cia, documentoIds: [doc], mensajeroId: m.mensajeroA, direccion: null }, ctx);
      const [tr] = await m.tx`SELECT traslado_id AS id FROM flito_logistica_traslado_lts WHERE documento_id = ${doc}`;
      await despacharTraslado(tr!.id as string, { mensajeroId: m.mensajeroA }, ctx);
      expect(await cuenta(m, cia)).toEqual(SI); // en camino, aún pendiente
      await entregarTraslado(tr!.id as string, { receptorNombre: 'Receptor de prueba', receptorDocumento: '1000000001', firma: FIRMA_PNG }, ctx);
      expect((await m.tx`SELECT estado FROM flito_logistica_documentos WHERE id = ${doc}`)[0]!.estado).toBe('entregado');

      expect(await libreta(m, cia)).toEqual(SIN_ACCESO);
      expect(await cuenta(m, cia)).toEqual(NO);
      expect(await excepcionViva(m, si)).toBe(true);
      expect((await calcular(si)).logistica.valor).toBe(25000);

      // Su proveedor no la reabre reportando una novedad sobre lo entregado.
      const delProveedor = { ...ctxDe(m), userId: m.mensajeroA, role: 'mensajero', alcance: proveedorA(m) };
      await expect(registrarNovedad(doc, 'Dañada', delProveedor)).rejects.toMatchObject({ status: 409, codigo: 'NOVEDAD_NO_ADMITIDA' });
      expect((await m.tx`SELECT estado FROM flito_logistica_documentos WHERE id = ${doc}`)[0]!.estado).toBe('entregado');
      expect(await libreta(m, cia)).toEqual(SIN_ACCESO);
    });
  });

  it('novedad: solo sobre un documento recogido y sin terminar; en los demás, 409 sin cambiarlo ni dejar evento', async () => {
    await conMundo(async (m) => {
      const { si } = await apagadaConDos(m);
      const doc = await documento(m, si, { estado: 'recogido', proveedor: m.A });
      const poner = (estado: string) => m.tx`UPDATE flito_logistica_documentos SET estado = ${estado} WHERE id = ${doc}`;
      const leer = async () => [(await m.tx`SELECT estado FROM flito_logistica_documentos WHERE id = ${doc}`)[0]!.estado,
        (await m.tx`SELECT 1 FROM flito_logistica_documento_eventos WHERE documento_id = ${doc}`).length];
      for (const estado of ['generado', 'entregado', 'gestion_cliente']) {
        await poner(estado);
        const antes = await leer();
        await expect(registrarNovedad(doc, 'Dañada', ctxDe(m))).rejects.toMatchObject({ status: 409, codigo: 'NOVEDAD_NO_ADMITIDA' });
        expect(await leer()).toEqual(antes);
      }
      for (const estado of ['recogido', 'clasificado', 'en_acta', 'despachado', 'en_flit']) {
        await poner(estado);
        await registrarNovedad(doc, 'Dañada', ctxDe(m));
        expect((await leer())[0]).toBe('novedad');
      }
    });
  });

  it('con otro trámite agregado pendiente conserva el acceso, aunque el primero ya esté entregado', async () => {
    await conMundo(async (m) => {
      const { cia, si, no } = await apagadaConDos(m);
      await documento(m, si, { estado: 'entregado', proveedor: m.A });
      expect(await cuenta(m, cia)).toEqual(NO); // el no agregado no cuenta
      await agregar(m, no);
      expect(await libreta(m, cia)).toEqual(LA_VE);
    });
  });

  it('qué es pendiente: todo documento sin terminar; sin documentos, solo lo que aún puede entrar a «Hoy»', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const nueva = async (o: Parameters<typeof tramite>[1] = {}) => {
        const cia = await compania(m.tx, m.A, { autogestionable: true });
        const t = await tramite(m, { cia, ...o });
        await agregar(m, t);
        return { cia, t };
      };
      for (const estado of ['generado', 'recogido', 'clasificado', 'en_flit', 'en_acta', 'despachado', 'novedad', 'devuelto']) {
        const { cia, t } = await nueva();
        await documento(m, t, { estado, proveedor: m.A });
        expect([estado, await cuenta(m, cia)]).toEqual([estado, SI]);
      }
      for (const estado of ['entregado', 'gestion_cliente']) {
        const { cia, t } = await nueva();
        await documento(m, t, { estado, proveedor: m.A });
        expect([estado, await cuenta(m, cia)]).toEqual([estado, NO]);
      }
      // Un documento entregado y otro no: pendiente.
      const mixto = await nueva();
      await documento(m, mixto.t, { estado: 'entregado', proveedor: m.A });
      await documento(m, mixto.t, { tipo: 'placa', estado: 'en_flit', proveedor: m.A });
      expect(await cuenta(m, mixto.cia)).toEqual(SI);

      // Sin documentos.
      expect(await cuenta(m, (await nueva({ flitEstado: 'Entregado' })).cia)).toEqual(SI);
      expect(await cuenta(m, (await nueva({ flitEstado: 'En proceso' })).cia)).toEqual(NO);
      const depurar = (t: string) => m.tx`INSERT INTO flito_logistica_cierres_historicos (tramite_id, lote, motivo, criterio) VALUES (${t}, 'test-epica-15055', 'Depuración', 'Antes del corte')`;
      const depurado = await nueva();
      await depurar(depurado.t);
      expect(await cuenta(m, depurado.cia)).toEqual(NO);
      // Fuera de «Hoy», un documento sin recoger no es pendiente; uno ya recogido, sí.
      for (const [estado, esperado] of [['generado', NO], ['en_flit', SI]] as const) {
        const cerrado = await nueva();
        await documento(m, cerrado.t, { estado, proveedor: m.A });
        await depurar(cerrado.t);
        expect(['depurado', estado, await cuenta(m, cerrado.cia)]).toEqual(['depurado', estado, esperado]);
        const retenido = await nueva();
        await documento(m, retenido.t, { estado, proveedor: m.A });
        await m.tx`UPDATE flito_tramites SET retenido = true WHERE id = ${retenido.t}`;
        expect(['retenido', estado, await cuenta(m, retenido.cia)]).toEqual(['retenido', estado, esperado]);
      }
      // Anulado, aunque tenga un documento a medias.
      const anulado = await nueva();
      await documento(m, anulado.t, { estado: 'en_flit', proveedor: m.A });
      await m.tx`UPDATE flito_tramites SET estado = 'anulado' WHERE id = ${anulado.t}`;
      expect(await cuenta(m, anulado.cia)).toEqual(NO);
    });
  });
});
