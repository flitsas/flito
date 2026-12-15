// Épica #15021, N2 — la API de FLIT contra PostgreSQL de verdad, dentro de una transacción con ROLLBACK (se SALTA sin
// TEST_DATABASE_URL): las lecturas con SQL propio («En camino», «En FLIT», `leerDocumentosEnFlit`, el tramo de cada
// acta), la recepción con «No llegó» y su cierre, R2 + D2 (tras una recepción parcial, el cierre del acta por devolución
// o por otra recepción: todo pasa al proveedor vigente), G14 (la tarjeta «Recoger en FLIT» del mensajero programado y el
// `origen` de la entrega despachada), programar → anular
// (G13: vuelve a «En FLIT», aviso `entrega_anulada` con su push y la patada tras el commit; el push de la programación
// en cola se cierra), el 409 de hoy tras el despacho, P14, la paquetería con «La transportadora entregó», aplicar tarifa
// y el CHECK todo o nada de la 0368. R14 tiene su propio pg test (`flito-logistica.mensajero-asignable.pg.test.ts`):
// aquí es un doble.
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import * as schema from '../../src/db/schema.js';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';
import { proveedorLogistica } from '../helpers/proveedor-padre.js';

// `db.transaction` corre en la tx del test: `commit` marca el cierre (G13: la patada al despacho va DESPUÉS) y
// `fallarCommit` hace que la siguiente transacción falle al cerrar, con lo de dentro ya escrito.
const actual: { db: ReturnType<typeof drizzle<typeof schema>> | null; commit: ReturnType<typeof vi.fn>; fallarCommit: boolean } = {
  db: null, commit: vi.fn(), fallarCommit: false,
};
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/services/storage.js', () => ({
  uploadEntityDocument: vi.fn().mockResolvedValue('k'), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica.acta-pdf.js', () => ({ generarActaPdf: vi.fn().mockResolvedValue('pdf') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));
// Push encendido: el aviso al mensajero nace `pendiente` (RN-AL3) y hay patada que comprobar.
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.service.js', async (orig) => ({
  ...await orig<typeof import('../../src/modules/flito-avisos/flito-avisos-push.service.js')>(), pushEncendido: () => true,
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica.mensajeros.js', async (orig) => ({
  ...await orig<typeof import('../../src/modules/flito-logistica/flito-logistica.mensajeros.js')>(),
  exigirMensajeroAsignable: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/db/client.js', () => ({
  db: new Proxy({}, {
    get(_t, prop) {
      if (prop === 'transaction') {
        return async (fn: (tx: unknown) => unknown) => {
          const r = await fn(actual.db);
          if (actual.fallarCommit) { actual.fallarCommit = false; throw new Error('commit simulado: la transacción falló'); }
          actual.commit();
          return r;
        };
      }
      const d = actual.db as unknown as Record<string | symbol, unknown>;
      const v = d[prop];
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v;
    },
  }),
  getPoolStats: vi.fn(),
}));

const flit = await import('../../src/modules/flito-logistica/flito-logistica-flit.service.js');
const auto = await import('../../src/modules/flito-logistica/flito-logistica-tramos-auto.service.js');
const ciclo = await import('../../src/modules/flito-logistica/flito-logistica-traslados-ciclo.service.js');
const consulta = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');
const { crearTramo } = await import('../../src/modules/flito-logistica/flito-logistica-traslados.nucleo.js');
const { patearDespachoPush } = await import('../../src/modules/flito-avisos/flito-avisos-push.despacho.js');
const patada = vi.mocked(patearDespachoPush);

type Tx = postgres.TransactionSql;
let n = 0;
const sello = () => `${String(Date.now()).slice(-6)}${n++}`;
const SIN_ENLACE = { enlace: 'ninguno' } as const;

interface Mundo {
  tx: Tx; A: string; op: number; mensajero: number; cia: number; org: string; motivo: string;
  ctx: { userId: number; username: string; role: string; operaAjenas: boolean; alcance: typeof SIN_ENLACE };
}

async function conMundo(fn: (m: Mundo) => Promise<void>) {
  const sql = abrirBase();
  try {
    await enTx(sql, async (tx) => {
      actual.db = drizzle(Object.assign(tx, { options: sql.options }) as unknown as postgres.Sql, { schema });
      const A = await proveedorLogistica(tx, { nombre: `Prov N2 ${sello()}`, nit: `9${sello()}`, contacto: 'Ana', telefono: '3001112233' });
      const usuario = async (role: string) => (await tx`INSERT INTO users (username, name, password_hash, role, active)
        VALUES (${`n2-${sello()}`}, 'Usuario N2', 'x', ${role}, true) RETURNING id`)[0]!.id as number;
      const op = await usuario('admin');
      const org = (await tx`SELECT codigo FROM organismos_transito_config LIMIT 1`)[0]?.codigo as string
        ?? (await tx`INSERT INTO organismos_transito_config (codigo, activo) VALUES ('99999', true) RETURNING codigo`)[0]!.codigo as string;
      const motivo = (await tx`INSERT INTO flito_logistica_motivos_llegada (nombre, orden) VALUES (${`Motivo N2 ${sello()}`}, 99) RETURNING id`)[0]!.id as string;
      await fn({
        tx, A, op, org, motivo, mensajero: await usuario('mensajero'),
        cia: (await tx`INSERT INTO clients (name, document, address, city, flito_proveedor_logistica_id, logistica_autogestionable)
          VALUES (${`Cia N2 ${sello()}`}, ${`D${sello()}`}, 'Calle Demo 1', 'Loma Verde', ${A}, false) RETURNING id`)[0]!.id as number,
        ctx: { userId: op, username: 'op.n2', role: 'admin', operaAjenas: true, alcance: SIN_ENLACE },
      });
    });
  } finally { actual.db = null; await sql.end(); }
}

/** LT y placa de un trámite de la compañía, en `estado`. */
async function tramite(m: Mundo, estado = 'clasificado'): Promise<{ lt: string; placa: string }> {
  const [v] = await m.tx`INSERT INTO vehicles (plate) VALUES (${`N${sello().slice(-6)}`}) RETURNING id`;
  const [t] = await m.tx`INSERT INTO flito_tramites (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit, organismo_codigo, flit_estado)
    VALUES (${`F${sello()}`}, now(), ${v!.id}, ${m.cia}, '900', ${m.org}, 'Aprobado') RETURNING id`;
  const doc = async (tipo: string) => (await m.tx`INSERT INTO flito_logistica_documentos (tramite_id, tipo, estado, organismo_codigo, compania_id, vehiculo_id, proveedor_logistica_id)
    VALUES (${t!.id}, ${tipo}, ${estado}, ${m.org}, ${m.cia}, ${v!.id}, ${m.A}) RETURNING id`)[0]!.id as string;
  return { lt: await doc('licencia_transito'), placa: await doc('placa') };
}

const tarifa = async (m: Mundo, concepto: string, valor: number) => m.tx`INSERT INTO flito_tarifas_vigencias (compania_id, concepto, valor, vigente_desde)
  VALUES (${m.cia}, ${concepto}, ${valor}, now() - interval '1 day')`;
const estadoDe = async (m: Mundo, id: string) => (await m.tx`SELECT estado FROM flito_logistica_documentos WHERE id = ${id}`)[0]!.estado as string;

/** Un tramo organismo → FLIT `en_ruta` con el mensajero (lo que deja un despacho). */
async function tramoAFlit(m: Mundo, docs: string[]): Promise<{ trasladoId: string; actaId: string }> {
  await tarifa(m, 'logistica_flit', 9000);
  const filas = (await m.tx`SELECT id, estado, tipo, tramite_id AS "tramiteId", proveedor_logistica_id AS "proveedorId"
    FROM flito_logistica_documentos WHERE id IN ${m.tx(docs)} ORDER BY id`) as unknown as Array<{ id: string; estado: string; tipo: string; tramiteId: string; proveedorId: string }>;
  return crearTramo(actual.db as never, {
    companiaId: m.cia, compania: { nombre: 'Cia', documento: '900', proveedorId: m.A }, origen: 'organismo', destino: 'flit',
    medio: 'mensajero', documentos: filas, mensajeroId: m.mensajero, evento: { origen: 'manual', ref: null },
    motivos: new Map(filas.map((d) => [d.id, { id: m.motivo, nota: null }])), direccion: null, estadoInicial: 'en_ruta',
  }, m.ctx);
}

async function rechazo(p: Promise<unknown>): Promise<Error & { codigo?: string; status?: number }> {
  try { await p; } catch (e) { return e as Error & { codigo?: string; status?: number }; }
  throw new Error('se esperaba un rechazo');
}

describe.skipIf(!URL_BASE)('API de FLIT (PostgreSQL, tx con ROLLBACK)', () => {
  it('G1 + G2 + G4: «En camino» por mensajero, recepción con «No llegó», cierre con la sesión y «En FLIT» con días y alerta', async () => {
    await conMundo(async (m) => {
      const { lt, placa } = await tramite(m);
      const t = await tramoAFlit(m, [lt, placa]);

      const antes = await flit.enCamino(SIN_ENLACE, { exec: actual.db as never });
      const grupo = antes.grupos.find((g) => g.mensajero.id === m.mensajero)!;
      expect(grupo.documentos.map((d) => d.documentoId).sort()).toEqual([lt, placa].sort());
      expect(grupo).toMatchObject({ mensajero: { nombre: 'Usuario N2' }, proveedor: null, organismos: 1 });
      expect(grupo.documentos[0]).toMatchObject({ trasladoId: t.trasladoId, organismo: { codigo: m.org }, noLlego: null });

      const r1 = await flit.recibirDeMensajero({
        mensajeroId: m.mensajero, trasladoIds: [t.trasladoId], excepciones: [{ documentoId: placa, motivo: 'Se quedó en el organismo' }],
      }, m.ctx as never);
      expect(r1).toEqual({ recibidos: 1, excepciones: 1, trasladoIds: [t.trasladoId] });
      expect(await estadoDe(m, lt)).toBe('en_flit');
      expect(await estadoDe(m, placa)).toBe('despachado');
      expect((await m.tx`SELECT estado FROM flito_logistica_traslados WHERE id = ${t.trasladoId}`)[0]!.estado).toBe('en_ruta');

      const despues = await flit.enCamino(SIN_ENLACE, { exec: actual.db as never });
      const pendiente = despues.grupos.find((g) => g.mensajero.id === m.mensajero)!.documentos;
      expect(pendiente).toEqual([expect.objectContaining({
        documentoId: placa, noLlego: { motivo: 'Se quedó en el organismo', porNombre: 'Usuario N2', en: expect.any(String) },
      })]);

      // 409: el mensajero no es el del acta; 422: todo excepción.
      expect(await rechazo(flit.recibirDeMensajero({ mensajeroId: m.op, trasladoIds: [t.trasladoId], excepciones: [] }, m.ctx as never)))
        .toMatchObject({ status: 409, codigo: 'TRASLADO_NO_EN_RUTA' });
      expect(await rechazo(flit.recibirDeMensajero({ mensajeroId: m.mensajero, trasladoIds: [t.trasladoId], excepciones: [{ documentoId: placa, motivo: 'Otra vez no' }] }, m.ctx as never)))
        .toMatchObject({ status: 422, codigo: 'RECEPCION_VACIA' });

      const r2 = await flit.recibirDeMensajero({ mensajeroId: m.mensajero, trasladoIds: [t.trasladoId], excepciones: [] }, m.ctx as never);
      expect(r2.recibidos).toBe(1);
      expect((await m.tx`SELECT estado FROM flito_logistica_traslados WHERE id = ${t.trasladoId}`)[0]!.estado).toBe('entregado');
      expect((await m.tx`SELECT estado FROM flito_logistica_actas WHERE id = ${t.actaId}`)[0]!.estado).toBe('entregada');
      expect(await m.tx`SELECT rol, modo, usuario_id FROM flito_logistica_acta_firmas WHERE acta_id = ${t.actaId}`)
        .toEqual([{ rol: 'recibe', modo: 'sesion', usuario_id: m.op }]);
      // La marca de «No llegó» queda como historia.
      expect((await m.tx`SELECT no_llego_motivo FROM flito_logistica_traslado_lts WHERE documento_id = ${placa}`)[0]!.no_llego_motivo).toBe('Se quedó en el organismo');

      const leidos = await flit.leerDocumentosEnFlit(actual.db as never, { alcance: SIN_ENLACE, companiaIds: [m.cia] });
      expect(leidos.documentos.map((d) => d.documentoId).sort()).toEqual([lt, placa].sort());
      for (const d of leidos.documentos) {
        expect(d).toMatchObject({ companiaId: m.cia, proveedorLogisticaId: m.A, dias: 0, alerta: 0 >= leidos.umbralAlerta });
        expect(d.llegoEn).toBeInstanceOf(Date);
      }
      // `>=`: con `hoy` tres días hábiles después, la alerta depende solo del umbral.
      const enTres = await flit.leerDocumentosEnFlit(actual.db as never, { alcance: SIN_ENLACE, companiaIds: [m.cia], hoy: '2099-01-09' });
      expect(enTres.documentos.every((d) => d.alerta === d.dias >= enTres.umbralAlerta)).toBe(true);

      const vista = await flit.enFlit(SIN_ENLACE, { exec: actual.db as never });
      const suyo = vista.grupos.find((g) => g.compania.id === m.cia)!;
      expect(suyo).toMatchObject({
        proveedor: { id: m.A }, direccionFicha: { direccion: 'Calle Demo 1', municipio: 'Loma Verde' }, tarifaFlitCliente: null, diasMax: 0,
      });
      expect(suyo.documentos[0]!.llegada).toEqual({ medio: 'mensajero', mensajeroNombre: 'Usuario N2', organismo: { codigo: m.org, nombre: expect.any(String) } });
      const alProveedor = await flit.enFlit({ enlace: 'proveedor', proveedorId: m.A }, { exec: actual.db as never });
      expect(alProveedor.grupos.find((g) => g.compania.id === m.cia)).not.toHaveProperty('tarifaFlitCliente');
    });
  });

  it('R2 + D2: tras una recepción parcial, cerrar el acta (devolución u otra recepción) no toca lo recibido, y todo pasa al proveedor vigente', async () => {
    for (const cierre of ['devolucion', 'recepcion'] as const) {
      await conMundo(async (m) => {
        const { lt, placa } = await tramite(m);
        const t = await tramoAFlit(m, [lt, placa]);
        const linea = async (doc: string) => (await m.tx`SELECT estado, concepto_precio, precio, cobra_en_linea_id
          FROM flito_logistica_traslado_lts WHERE traslado_id = ${t.trasladoId} AND documento_id = ${doc}`)[0];
        const duenoDe = async (doc: string) => (await m.tx`SELECT proveedor_logistica_id FROM flito_logistica_documentos WHERE id = ${doc}`)[0]!.proveedor_logistica_id as string;
        const tramo = async () => (await m.tx`SELECT estado FROM flito_logistica_traslados WHERE id = ${t.trasladoId}`)[0]!.estado as string;
        // Cobra la LT; la placa del mismo trámite cuelga de ella (`incluido`).
        expect(await linea(lt)).toMatchObject({ estado: 'en_ruta', concepto_precio: 'logistica_flit', precio: '9000.00', cobra_en_linea_id: null });
        expect(await linea(placa)).toMatchObject({ estado: 'en_ruta', concepto_precio: 'incluido', precio: '0.00' });

        // Llega la placa; la LT (la que cobra) «No llegó». Después, la compañía cambia de proveedor y el acta se cierra.
        await flit.recibirDeMensajero({
          mensajeroId: m.mensajero, trasladoIds: [t.trasladoId], excepciones: [{ documentoId: lt, motivo: 'Se quedó en el organismo' }],
        }, m.ctx as never);
        expect(await duenoDe(placa)).toBe(m.A); // con el acta abierta, el dueño no cambia
        const B = await proveedorLogistica(m.tx, { nombre: `Prov N2 B ${sello()}`, nit: `8${sello()}`, contacto: 'Beto', telefono: '3002223344' });
        await m.tx`UPDATE clients SET flito_proveedor_logistica_id = ${B} WHERE id = ${m.cia}`;

        if (cierre === 'devolucion') {
          await ciclo.devolverTraslado(t.trasladoId, 'No apareció en el organismo', m.ctx as never);
          expect(await tramo()).toBe('devuelto');
          // La recibida no se mueve: `en_flit`, su línea `entregado`, y el cobro pasa a ella (§3.10).
          expect(await estadoDe(m, placa)).toBe('en_flit');
          expect(await linea(placa)).toMatchObject({ estado: 'entregado', concepto_precio: 'logistica_flit', precio: '9000.00', cobra_en_linea_id: null });
          // La pendiente vuelve al organismo, con su precio como historia.
          expect(await estadoDe(m, lt)).toBe('clasificado');
          expect(await linea(lt)).toMatchObject({ estado: 'devuelto', concepto_precio: 'logistica_flit', precio: '9000.00' });
        } else {
          await flit.recibirDeMensajero({ mensajeroId: m.mensajero, trasladoIds: [t.trasladoId], excepciones: [] }, m.ctx as never);
          expect(await tramo()).toBe('entregado');
          expect([await estadoDe(m, placa), await estadoDe(m, lt)]).toEqual(['en_flit', 'en_flit']);
          expect(await linea(placa)).toMatchObject({ estado: 'entregado', concepto_precio: 'incluido', precio: '0.00' });
          expect(await linea(lt)).toMatchObject({ estado: 'entregado', concepto_precio: 'logistica_flit', precio: '9000.00' });
        }
        // D2: al cerrarse el acta, por los dos caminos, todo pasa al proveedor vigente (ADR-0039 §6.3), también lo recibido antes.
        expect([await duenoDe(placa), await duenoDe(lt)]).toEqual([B, B]);
      });
    }
  });

  it('G14: programar una entrega deja la tarjeta «Recoger en FLIT» en la ruta del mensajero programado y en la de nadie más; despachada, es una entrega «Desde FLIT»', async () => {
    await conMundo(async (m) => {
      const { lt } = await tramite(m, 'en_flit');
      const prog = await auto.programarEntrega({ companiaId: m.cia, documentoIds: [lt], mensajeroId: m.mensajero, direccion: null }, m.ctx as never);
      const otro = (await m.tx`INSERT INTO users (username, name, password_hash, role, active)
        VALUES (${`n2-${sello()}`}, 'Otro mensajero', 'x', 'mensajero', true) RETURNING id`)[0]!.id as number;
      const ctxDe = (userId: number, operaAjenas: boolean) => ({ userId, username: 'u', role: 'mensajero', operaAjenas, alcance: SIN_ENLACE });
      const ruta = async (ctx: ReturnType<typeof ctxDe>) => flit.completarRutaFlit(await consulta.miRuta(ctx as never), ctx as never);
      const tarjetas = async (ctx: ReturnType<typeof ctxDe>) => ((await ruta(ctx)).recogerEnFlit ?? []).filter((x) => x.trasladoId === prog.trasladoId);

      expect(await tarjetas(ctxDe(m.mensajero, false))).toEqual([{
        trasladoId: prog.trasladoId, actaId: prog.actaId, companiaNombre: expect.stringMatching(/^Cia N2 /), direccionEntrega: null,
        direccionMunicipio: null, programadaEn: expect.any(String), documentos: [expect.objectContaining({ id: lt })],
      }]);
      expect(await tarjetas(ctxDe(otro, false))).toEqual([]);
      expect(await tarjetas(ctxDe(m.op, true))).toHaveLength(1); // `operaAjenas`: todas las de su alcance

      await ciclo.despacharTraslado(prog.trasladoId, { mensajeroId: m.mensajero }, m.ctx as never);
      const despachada = await ruta(ctxDe(m.mensajero, false));
      expect((despachada.recogerEnFlit ?? []).filter((x) => x.trasladoId === prog.trasladoId)).toEqual([]);
      expect(despachada.entregas.filter((e) => e.trasladoId === prog.trasladoId)).toEqual([
        expect.objectContaining({ actaId: prog.actaId, destino: 'cliente', origen: 'flit' }),
      ]);
    });
  });

  it('G6 + G11 + G12 + G13 + G9: programar (sin tarifa), el tramo en «Actas», P14, anular → «En FLIT» con aviso, y aplicar tarifa', async () => {
    await conMundo(async (m) => {
      const { lt, placa } = await tramite(m, 'en_flit');
      const enFlitDe = async () => (await flit.leerDocumentosEnFlit(actual.db as never, { alcance: SIN_ENLACE, companiaIds: [m.cia] }))
        .documentos.map((d) => d.documentoId).sort();
      const prog = await auto.programarEntrega({ companiaId: m.cia, documentoIds: [lt], mensajeroId: m.mensajero, direccion: null }, m.ctx as never);
      expect(prog).toMatchObject({ documentos: 1, sinTarifa: true });
      expect(await estadoDe(m, lt)).toBe('en_acta');
      expect(await enFlitDe()).toEqual([placa]); // lo programado sale de «En FLIT» (P8)

      const [fila] = await flit.conTramoDeActa([{ id: prog.actaId, trasladoId: prog.trasladoId }, { id: randomUUID(), trasladoId: null }]);
      expect(fila!.tramo).toMatchObject({
        origen: 'flit', medio: 'mensajero', estado: 'registrado', eventoOrigen: 'entrega_programada', programadaEn: expect.any(String),
        direccionEntrega: null, direccionMunicipio: null, transportadora: null, guia: null,
      });
      const aviso = await m.tx`SELECT usuario_id, ref_id FROM flito_avisos_usuario WHERE clave = ${`entrega_programada:${prog.trasladoId}`}`;
      expect(aviso).toEqual([{ usuario_id: m.mensajero, ref_id: prog.trasladoId }]);
      const pushProgramada = async () => (await m.tx`SELECT push_estado, push_proximo_en FROM flito_avisos_usuario
        WHERE clave = ${`entrega_programada:${prog.trasladoId}`}`)[0];
      expect(await pushProgramada()).toMatchObject({ push_estado: 'pendiente' }); // sin despachar (la patada es un doble)

      // P14: el proveedor no despacha lo que sale de FLIT; sin enlace sí.
      expect(await rechazo(flit.exigirDespachoDesdeFlitSinEnlace({ trasladoId: prog.trasladoId }, { enlace: 'proveedor', proveedorId: m.A })))
        .toMatchObject({ status: 403, codigo: 'DESPACHO_SOLO_FLIT' });
      expect(await rechazo(flit.exigirDespachoDesdeFlitSinEnlace({ actaId: prog.actaId }, { enlace: 'proveedor', proveedorId: m.A })))
        .toMatchObject({ status: 403, codigo: 'DESPACHO_SOLO_FLIT' });
      await expect(flit.exigirDespachoDesdeFlitSinEnlace({ trasladoId: prog.trasladoId }, SIN_ENLACE)).resolves.toBeUndefined();

      // G9: la tarifa vigente AL APLICAR; una línea que no es `sin_tarifa` (o no existe) se omite.
      await tarifa(m, 'logistica_flit_cliente', 15000);
      const [l] = await m.tx`SELECT id FROM flito_logistica_traslado_lts WHERE traslado_id = ${prog.trasladoId}`;
      const otra = randomUUID();
      expect(await flit.aplicarTarifa({ lineaIds: [l!.id as string, otra] }, m.ctx as never)).toEqual({ aplicadas: 1, sinVigencia: [], omitidas: [otra] });
      expect((await m.tx`SELECT concepto_precio, precio FROM flito_logistica_traslado_lts WHERE id = ${l!.id}`)[0]).toEqual({ concepto_precio: 'logistica_flit_cliente', precio: '15000.00' });
      expect(await flit.aplicarTarifa({ lineaIds: [l!.id as string] }, m.ctx as never)).toEqual({ aplicadas: 0, sinVigencia: [], omitidas: [l!.id] });

      // G13: anular antes del despacho → `en_flit`, aviso `entrega_anulada` al mensajero del acta con su push en cola
      // (`pendiente`, ref al tramo) y UNA patada al despacho, después del commit.
      patada.mockClear();
      actual.commit.mockClear();
      await ciclo.anularTraslado(prog.trasladoId, 'Cambio de plan', m.ctx as never);
      expect(await estadoDe(m, lt)).toBe('en_flit');
      expect(await m.tx`SELECT usuario_id, ref_tipo, ref_id, push_estado FROM flito_avisos_usuario WHERE clave = ${`entrega_anulada:${prog.trasladoId}`}`)
        .toEqual([{ usuario_id: m.mensajero, ref_tipo: 'traslado', ref_id: prog.trasladoId, push_estado: 'pendiente' }]);
      expect(actual.commit).toHaveBeenCalledOnce();
      expect(patada).toHaveBeenCalledOnce();
      expect(patada.mock.invocationCallOrder[0]).toBeGreaterThan(actual.commit.mock.invocationCallOrder[0]!);
      // El push de la programación que seguía en cola se cierra sin enviar: no tapa al de la anulación (mismo `tag`).
      expect(await pushProgramada()).toEqual({ push_estado: 'no_aplica', push_proximo_en: null });
      expect(await enFlitDe()).toEqual([lt, placa].sort());

      // Tras el despacho, el 409 de hoy.
      const otraVez = await auto.programarEntrega({ companiaId: m.cia, documentoIds: [lt], mensajeroId: m.mensajero, direccion: null }, m.ctx as never);
      await ciclo.despacharTraslado(otraVez.trasladoId, { mensajeroId: m.mensajero }, m.ctx as never);
      expect(await rechazo(ciclo.anularTraslado(otraVez.trasladoId, 'Tarde', m.ctx as never))).toMatchObject({ status: 409 });
    });
  });

  it('G13: si la transacción de la anulación falla con el aviso ya encolado, no hay patada al despacho', async () => {
    await conMundo(async (m) => {
      const { lt } = await tramite(m, 'en_flit');
      const prog = await auto.programarEntrega({ companiaId: m.cia, documentoIds: [lt], mensajeroId: m.mensajero, direccion: null }, m.ctx as never);
      patada.mockClear();
      actual.fallarCommit = true;
      expect((await rechazo(ciclo.anularTraslado(prog.trasladoId, 'Cambio de plan', m.ctx as never))).message).toMatch(/commit simulado/);
      // Dentro sí quedó el aviso con su push pendiente; sin commit, nadie patea el despacho.
      expect(await m.tx`SELECT push_estado FROM flito_avisos_usuario WHERE clave = ${`entrega_anulada:${prog.trasladoId}`}`)
        .toEqual([{ push_estado: 'pendiente' }]);
      expect(patada).not.toHaveBeenCalled();
    });
  });

  it('CHECK de la 0368: «No llegó» va todo o nada; una escritura parcial la rechaza la base (23514)', async () => {
    await conMundo(async (m) => {
      const { lt } = await tramite(m);
      const { trasladoId } = await tramoAFlit(m, [lt]);
      const [linea] = await m.tx`SELECT id FROM flito_logistica_traslado_lts WHERE traslado_id = ${trasladoId}`;
      const escribir = async (motivo: string | null, porId: number | null, en: string | null): Promise<string> => {
        await m.tx`SAVEPOINT no_llego`;
        try {
          await m.tx`UPDATE flito_logistica_traslado_lts SET no_llego_motivo = ${motivo}, no_llego_por_id = ${porId}, no_llego_en = ${en}
            WHERE id = ${linea!.id}`;
          return 'aceptada';
        } catch (e) {
          const x = e as { code?: string; constraint_name?: string };
          return `${x.code} ${x.constraint_name}`;
        } finally { await m.tx`ROLLBACK TO SAVEPOINT no_llego`; }
      };
      // Texto ISO y no `Date`: el cliente lo comparte Drizzle, que deja sin serializador los tipos de fecha.
      const AHORA = new Date().toISOString();
      const RECHAZO = '23514 ck_flito_log_traslado_lts_no_llego';
      expect(await escribir('Se quedó en el organismo', null, null)).toBe(RECHAZO); // motivo sin quién ni cuándo
      expect(await escribir('   ', m.op, AHORA)).toBe(RECHAZO); // motivo en blanco con quién y cuándo
      expect(await escribir(null, m.op, AHORA)).toBe(RECHAZO); // quién y cuándo sin motivo
      expect(await escribir('Se quedó en el organismo', m.op, null)).toBe(RECHAZO); // sin cuándo
      expect(await escribir('Se quedó en el organismo', m.op, AHORA)).toBe('aceptada'); // las tres juntas
    });
  });

  it('G7 + G8: paquetería en tránsito y «La transportadora entregó» con la sesión; un viaje con mensajero responde 409', async () => {
    await conMundo(async (m) => {
      const { lt, placa } = await tramite(m, 'en_flit');
      const s = await auto.registrarSalidaExterna({
        medio: 'paqueteria', companiaId: m.cia, documentoIds: [lt, placa], transportadora: 'Interrapidísimo', guia: 'ABC123', costo: 15001,
        direccion: { libre: { direccion: 'Carrera 7 # 1-2', municipio: 'Loma Verde', contactoNombre: 'Laura Demo', contactoTelefono: '3000000101' }, guardar: false },
      }, m.ctx as never);
      expect([await estadoDe(m, lt), await estadoDe(m, placa)]).toEqual(['despachado', 'despachado']);
      const [fila] = await flit.conTramoDeActa([{ id: s.actaId, trasladoId: s.trasladoId }]);
      expect(fila!.tramo).toMatchObject({
        medio: 'paqueteria', estado: 'en_ruta', transportadora: 'Interrapidísimo', guia: 'ABC123', programadaEn: null,
        direccionEntrega: 'Carrera 7 # 1-2', direccionMunicipio: 'Loma Verde', // Épica #15055: la calle y el municipio del acta
      });
      expect(fila!.tramo).not.toHaveProperty('contactoNombre'); // PII: el contacto y el teléfono no se proyectan
      expect(fila!.tramo).not.toHaveProperty('contactoTelefono');

      const r = await flit.entregadoPorTransportadora(s.trasladoId, m.ctx as never);
      expect(r).toMatchObject({ trasladoId: s.trasladoId, documentos: 2, entregadoEn: expect.any(String) });
      expect([await estadoDe(m, lt), await estadoDe(m, placa)]).toEqual(['entregado', 'entregado']);
      expect((await m.tx`SELECT estado FROM flito_logistica_actas WHERE id = ${s.actaId}`)[0]!.estado).toBe('entregada');
      expect(await m.tx`SELECT rol, modo FROM flito_logistica_acta_firmas WHERE acta_id = ${s.actaId}`).toEqual([{ rol: 'recibe', modo: 'sesion' }]);
      expect(await rechazo(flit.entregadoPorTransportadora(s.trasladoId, m.ctx as never))).toMatchObject({ status: 409, codigo: 'TRASLADO_NO_EN_TRANSITO' });
      expect(await rechazo(flit.entregadoPorTransportadora(randomUUID(), m.ctx as never))).toMatchObject({ status: 404 });
    });
  });
});
