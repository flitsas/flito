// Épica #15021, N2 — la API de FLIT contra PostgreSQL de verdad, dentro de una transacción con ROLLBACK (se SALTA sin
// TEST_DATABASE_URL): las lecturas con SQL propio («En camino», «En FLIT», `leerDocumentosEnFlit`, el tramo de cada
// acta), la recepción con «No llegó» y su cierre, programar → anular (G13: vuelve a «En FLIT», aviso
// `entrega_anulada`), el 409 de hoy tras el despacho, P14, la paquetería con «La transportadora entregó» y aplicar
// tarifa. R14 tiene su propio pg test (`flito-logistica.mensajero-asignable.pg.test.ts`): aquí es un doble.
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import * as schema from '../../src/db/schema.js';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';
import { proveedorLogistica } from '../helpers/proveedor-padre.js';

const actual: { db: ReturnType<typeof drizzle<typeof schema>> | null } = { db: null };
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/services/storage.js', () => ({
  uploadEntityDocument: vi.fn().mockResolvedValue('k'), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica.acta-pdf.js', () => ({ generarActaPdf: vi.fn().mockResolvedValue('pdf') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));
vi.mock('../../src/modules/flito-logistica/flito-logistica.mensajeros.js', async (orig) => ({
  ...await orig<typeof import('../../src/modules/flito-logistica/flito-logistica.mensajeros.js')>(),
  exigirMensajeroAsignable: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/db/client.js', () => ({
  db: new Proxy({}, {
    get(_t, prop) {
      if (prop === 'transaction') return (fn: (tx: unknown) => unknown) => fn(actual.db);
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
const { crearTramo } = await import('../../src/modules/flito-logistica/flito-logistica-traslados.nucleo.js');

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
        direccionEntrega: null, transportadora: null, guia: null,
      });
      const aviso = await m.tx`SELECT usuario_id, ref_id FROM flito_avisos_usuario WHERE clave = ${`entrega_programada:${prog.trasladoId}`}`;
      expect(aviso).toEqual([{ usuario_id: m.mensajero, ref_id: prog.trasladoId }]);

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

      // G13: anular antes del despacho → `en_flit`, aviso `entrega_anulada` al mensajero del acta.
      await ciclo.anularTraslado(prog.trasladoId, 'Cambio de plan', m.ctx as never);
      expect(await estadoDe(m, lt)).toBe('en_flit');
      expect(await m.tx`SELECT usuario_id, ref_id FROM flito_avisos_usuario WHERE clave = ${`entrega_anulada:${prog.trasladoId}`}`)
        .toEqual([{ usuario_id: m.mensajero, ref_id: prog.trasladoId }]);
      expect(await enFlitDe()).toEqual([lt, placa].sort());

      // Tras el despacho, el 409 de hoy.
      const otraVez = await auto.programarEntrega({ companiaId: m.cia, documentoIds: [lt], mensajeroId: m.mensajero, direccion: null }, m.ctx as never);
      await ciclo.despacharTraslado(otraVez.trasladoId, { mensajeroId: m.mensajero }, m.ctx as never);
      expect(await rechazo(ciclo.anularTraslado(otraVez.trasladoId, 'Tarde', m.ctx as never))).toMatchObject({ status: 409 });
    });
  });

  it('G7 + G8: paquetería en tránsito y «La transportadora entregó» con la sesión; un viaje con mensajero responde 409', async () => {
    await conMundo(async (m) => {
      const { lt, placa } = await tramite(m, 'en_flit');
      const s = await auto.registrarSalidaExterna({
        medio: 'paqueteria', companiaId: m.cia, documentoIds: [lt, placa], transportadora: 'Interrapidísimo', guia: 'ABC123', costo: 15001, direccion: null,
      }, m.ctx as never);
      expect([await estadoDe(m, lt), await estadoDe(m, placa)]).toEqual(['despachado', 'despachado']);
      const [fila] = await flit.conTramoDeActa([{ id: s.actaId, trasladoId: s.trasladoId }]);
      expect(fila!.tramo).toMatchObject({ medio: 'paqueteria', estado: 'en_ruta', transportadora: 'Interrapidísimo', guia: 'ABC123', programadaEn: null });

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
