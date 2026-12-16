// Épica #15021 (N1) — el tramo contra PostgreSQL de verdad, dentro de una transacción con ROLLBACK (se SALTA sin
// TEST_DATABASE_URL): CHECK, FK `cobra_en_linea_id`, índice del evento (idempotencia del cierre de OT), firmas de la
// sesión, traslado del cobro por el ciclo real (incluido el EXISTS de la reversa) y motivos del sistema.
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

const svc = await import('../../src/modules/flito-logistica/flito-logistica.service.js');
const { crearTramo } = await import('../../src/modules/flito-logistica/flito-logistica-traslados.nucleo.js');
const { confirmarLlegadaFlitConSesion } = await import('../../src/modules/flito-logistica/flito-logistica-traslados-ciclo.service.js');
const motivosSvc = await import('../../src/modules/flito-logistica/flito-logistica-motivos.service.js');

type Tx = postgres.TransactionSql;
let n = 0;
const sello = () => `${String(Date.now()).slice(-6)}${n++}`;

interface Mundo {
  tx: Tx; A: string; B: string; op: number; mensajero: number; cia: number; org: string; motivo: string;
  ctx: { userId: number; username: string; role: string; operaAjenas: boolean; alcance: { enlace: 'ninguno' } };
}

async function conMundo(fn: (m: Mundo) => Promise<void>) {
  const sql = abrirBase();
  try {
    await enTx(sql, async (tx) => {
      actual.db = drizzle(Object.assign(tx, { options: sql.options }) as unknown as postgres.Sql, { schema });
      const prov = async (nombre: string) => proveedorLogistica(tx, { nombre: `${nombre} ${sello()}`, nit: `9${sello()}`, contacto: 'Ana', telefono: '3001112233' });
      const A = await prov('Vigente'); const B = await prov('De la OT');
      const usuario = async (role: string) => (await tx`INSERT INTO users (username, name, password_hash, role, active)
        VALUES (${`e15021-${sello()}`}, 'Usuario', 'x', ${role}, true) RETURNING id`)[0]!.id as number;
      const op = await usuario('admin');
      const org = (await tx`SELECT codigo FROM organismos_transito_config LIMIT 1`)[0]?.codigo as string
        ?? (await tx`INSERT INTO organismos_transito_config (codigo, activo) VALUES ('99999', true) RETURNING codigo`)[0]!.codigo as string;
      const motivo = (await tx`INSERT INTO flito_logistica_motivos_llegada (nombre, orden) VALUES (${`Motivo e15021 ${sello()}`}, 99) RETURNING id`)[0]!.id as string;
      await fn({
        tx, A, B, op, org, motivo, mensajero: await usuario('mensajero'),
        cia: (await tx`INSERT INTO clients (name, document, flito_proveedor_logistica_id, logistica_autogestionable) VALUES (${`Cia ${sello()}`}, ${`D${sello()}`}, ${A}, false) RETURNING id`)[0]!.id as number,
        ctx: { userId: op, username: 'op.e15021', role: 'admin', operaAjenas: true, alcance: { enlace: 'ninguno' } },
      });
    });
  } finally { actual.db = null; await sql.end(); }
}

/** LT y placa del mismo trámite (mismo vehículo), del proveedor dado. */
async function tramite(m: Mundo, dueno: string = m.A): Promise<{ lt: string; placa: string }> {
  const [v] = await m.tx`INSERT INTO vehicles (plate) VALUES (${`Z${sello().slice(-6)}`}) RETURNING id`;
  const [t] = await m.tx`INSERT INTO flito_tramites (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit, organismo_codigo, flit_estado) VALUES (${`F${sello()}`}, now(), ${v!.id}, ${m.cia}, '900', ${m.org}, 'Aprobado') RETURNING id`;
  const doc = async (tipo: string) => (await m.tx`INSERT INTO flito_logistica_documentos (tramite_id, tipo, estado, organismo_codigo, compania_id, vehiculo_id, proveedor_logistica_id)
    VALUES (${t!.id}, ${tipo}, 'clasificado', ${m.org}, ${m.cia}, ${v!.id}, ${dueno}) RETURNING id`)[0]!.id as string;
  return { lt: await doc('licencia_transito'), placa: await doc('placa') };
}

const lineas = async (m: Mundo, trasladoId: string) => m.tx`SELECT l.id, l.documento_id, l.estado, l.concepto_precio, l.precio, l.tarifa_vigencia_id, l.cobra_en_linea_id
  FROM flito_logistica_traslado_lts l WHERE l.traslado_id = ${trasladoId}`;
const linea = (filas: postgres.RowList<postgres.Row[]>, documentoId: string) => filas.find((f) => f.documento_id === documentoId)!;
const tarifa = async (m: Mundo, concepto: string, valor: number) => (await m.tx`INSERT INTO flito_tarifas_vigencias (compania_id, concepto, valor, vigente_desde)
  VALUES (${m.cia}, ${concepto}, ${valor}, now() - interval '1 day') RETURNING id`)[0]!.id as string;

async function rechazo(p: Promise<unknown>): Promise<Error & { codigo?: string; status?: number }> {
  try { await p; } catch (e) { return e as Error & { codigo?: string; status?: number }; }
  throw new Error('se esperaba un rechazo');
}

describe.skipIf(!URL_BASE)('tramos (PostgreSQL, tx con ROLLBACK)', () => {
  it('cierre de OT: sin tarifa no lanza (`sin_tarifa`), estampa el proveedor de la OT, acta despachada, e idempotente por evento', async () => {
    await conMundo(async (m) => {
      const { lt, placa } = await tramite(m, m.B); // el papel lo tiene el proveedor de la OT; la compañía ya es de A
      const ot = randomUUID();
      const docs = (await m.tx`SELECT id, estado, tipo, tramite_id AS "tramiteId", proveedor_logistica_id AS "proveedorId" FROM flito_logistica_documentos WHERE id IN (${lt}, ${placa}) ORDER BY id FOR UPDATE`) as unknown as Array<{ id: string; estado: string; tipo: string; tramiteId: string; proveedorId: string }>;
      const entrada = {
        companiaId: m.cia, compania: { nombre: 'Cia', documento: '900' }, proveedorLogisticaId: m.B,
        origen: 'organismo' as const, destino: 'flit' as const, medio: 'mensajero' as const, documentos: docs, mensajeroId: m.mensajero,
        evento: { origen: 'cierre_ot' as const, ref: ot }, motivos: new Map(docs.map((d) => [d.id, { id: m.motivo, nota: 'lote' }])),
        direccion: null, estadoInicial: 'en_ruta' as const,
      };
      const r = await crearTramo(actual.db as never, entrada, m.ctx);
      expect(r.creado).toBe(true);

      const ls = await lineas(m, r.trasladoId);
      expect(linea(ls, lt)).toMatchObject({ estado: 'en_ruta', concepto_precio: 'sin_tarifa', precio: null, cobra_en_linea_id: null });
      expect(linea(ls, placa)).toMatchObject({ concepto_precio: 'incluido', precio: '0.00', cobra_en_linea_id: linea(ls, lt).id });
      const [acta] = await m.tx`SELECT estado, punto, mensajero_id, proveedor_logistica_id FROM flito_logistica_actas WHERE traslado_id = ${r.trasladoId}`;
      expect(acta).toEqual({ estado: 'despachada', punto: 'flit', mensajero_id: m.mensajero, proveedor_logistica_id: m.B });
      const estados = await m.tx`SELECT estado FROM flito_logistica_documentos WHERE id IN (${lt}, ${placa})`;
      expect(estados.map((e) => e.estado)).toEqual(['despachado', 'despachado']);

      const otra = await crearTramo(actual.db as never, entrada, m.ctx);
      expect(otra).toMatchObject({ trasladoId: r.trasladoId, actaId: r.actaId, creado: false });
      const [{ cuantos }] = await m.tx`SELECT count(*)::int AS cuantos FROM flito_logistica_traslados WHERE evento_origen = 'cierre_ot' AND evento_ref = ${ot}`;
      expect(cuantos).toBe(1);
    });
  });

  it('manual a FLIT (LT + placa): cobra la LT; despacho sin trazo = firma de sesión; llegada parcial con sesión traslada el cobro a la placa', async () => {
    await conMundo(async (m) => {
      const vig = await tarifa(m, 'logistica_flit', 9000);
      const { lt, placa } = await tramite(m);
      const reg = await svc.registrarTraslado({ companiaId: m.cia, destino: 'flit', lts: [{ documentoId: lt }, { documentoId: placa }], motivoLlegadaId: m.motivo }, m.ctx);
      let ls = await lineas(m, reg.id);
      expect(linea(ls, lt)).toMatchObject({ concepto_precio: 'logistica_flit', precio: '9000.00', tarifa_vigencia_id: vig });
      expect(linea(ls, placa)).toMatchObject({ concepto_precio: 'incluido', precio: '0.00', cobra_en_linea_id: linea(ls, lt).id });

      await svc.despacharTraslado(reg.id, { mensajeroId: m.mensajero }, m.ctx);
      const [entrega] = await m.tx`SELECT modo, firma_storage_key, usuario_id FROM flito_logistica_acta_firmas WHERE acta_id = ${reg.actaId} AND rol = 'entrega'`;
      expect(entrega).toEqual({ modo: 'sesion', firma_storage_key: null, usuario_id: m.op });

      const r = await confirmarLlegadaFlitConSesion(reg.id, { ltsDevueltas: [lt] }, m.ctx);
      expect(r).toMatchObject({ entregados: 1, devueltos: 1 });
      ls = await lineas(m, reg.id);
      expect(linea(ls, placa)).toMatchObject({ estado: 'entregado', concepto_precio: 'logistica_flit', precio: '9000.00', tarifa_vigencia_id: vig, cobra_en_linea_id: null });
      expect(linea(ls, lt)).toMatchObject({ estado: 'devuelto', concepto_precio: 'logistica_flit', precio: '9000.00' });
      const [recibe] = await m.tx`SELECT modo, firma_storage_key, usuario_id FROM flito_logistica_acta_firmas WHERE acta_id = ${reg.actaId} AND rol = 'recibe'`;
      expect(recibe).toEqual({ modo: 'sesion', firma_storage_key: null, usuario_id: m.op });
    });
  });

  it('reversa de la LT entregada con la placa entregada: el EXISTS la ve y la placa queda cobrando (con la vigencia de la LT)', async () => {
    await conMundo(async (m) => {
      const vig = await tarifa(m, 'logistica_flit', 9000);
      const { lt, placa } = await tramite(m);
      const reg = await svc.registrarTraslado({ companiaId: m.cia, destino: 'flit', lts: [{ documentoId: lt }, { documentoId: placa }], motivoLlegadaId: m.motivo }, m.ctx);
      await svc.despacharTraslado(reg.id, { mensajeroId: m.mensajero }, m.ctx);
      await confirmarLlegadaFlitConSesion(reg.id, {}, m.ctx);
      expect(await svc.anularLineaEntregadaSiHay(actual.db as never, lt, m.ctx, 'reversa', 'clasificado' as never)).toBe(true);
      const ls = await lineas(m, reg.id);
      expect(linea(ls, lt)).toMatchObject({ estado: 'anulado', precio: '9000.00' });
      expect(linea(ls, placa)).toMatchObject({ estado: 'entregado', concepto_precio: 'logistica_flit', precio: '9000.00', tarifa_vigencia_id: vig, cobra_en_linea_id: null });
    });
  });

  it('FLIT → cliente sin tarifa `logistica_flit_cliente`: el manual responde 422 y no deja filas', async () => {
    await conMundo(async (m) => {
      const { lt } = await tramite(m);
      await m.tx`UPDATE flito_logistica_documentos SET estado = 'en_flit' WHERE id = ${lt}`;
      const e = await rechazo(svc.registrarTraslado({ companiaId: m.cia, destino: 'cliente', origen: 'flit', lts: [{ documentoId: lt }] }, m.ctx));
      expect([e.status, e.codigo]).toEqual([422, 'PRECIO_TRASLADO_NO_CONFIGURADO']);
      const [{ cuantos }] = await m.tx`SELECT count(*)::int AS cuantos FROM flito_logistica_traslados WHERE compania_id = ${m.cia}`;
      expect(cuantos).toBe(0);
    });
  });

  it('R40 (ADR-0065): al cliente, el acta copia la predeterminada de la libreta o sale sin dirección; hacia FLIT, la de la ficha', async () => {
    await conMundo(async (m) => {
      await tarifa(m, 'logistica_cliente', 12000); await tarifa(m, 'logistica_flit', 9000);
      await m.tx`UPDATE clients SET address = 'Carrera 50 # 10-20 (ficha)' WHERE id = ${m.cia}`;
      const registrar = async (destino: 'cliente' | 'flit') => {
        const { lt } = await tramite(m);
        const r = await svc.registrarTraslado({
          companiaId: m.cia, destino, lts: [{ documentoId: lt }], ...(destino === 'flit' ? { motivoLlegadaId: m.motivo } : {}),
        }, m.ctx);
        return (await m.tx`SELECT direccion_entrega, direccion_municipio, direccion_id, contacto_nombre FROM flito_logistica_actas WHERE id = ${r.actaId}`)[0]!;
      };
      const dir = async (alias: string, predeterminada: boolean, activa = true) => (await m.tx`INSERT INTO flito_cliente_direcciones
        (compania_id, alias, direccion, municipio, contacto_nombre, predeterminada, activa, creado_por_id)
        VALUES (${m.cia}, ${alias}, ${`Calle ${alias}`}, 'Loma Verde', 'Laura Demo', ${predeterminada}, ${activa}, ${m.op}) RETURNING id`)[0]!.id as string;

      await dir('Vieja', false, false); await dir('Bodega', false);
      expect(await registrar('cliente')).toMatchObject({ direccion_entrega: null, direccion_municipio: null, direccion_id: null });
      const sede = await dir('Sede', true);
      expect(await registrar('cliente')).toEqual({
        direccion_entrega: 'Calle Sede', direccion_municipio: 'Loma Verde', direccion_id: sede, contacto_nombre: 'Laura Demo',
      });
      expect(await registrar('flit')).toMatchObject({ direccion_entrega: 'Carrera 50 # 10-20 (ficha)', direccion_id: null });
    });
  });

  it('motivos del sistema sembrados por la 0363: 409 al desactivar o renombrar, y siguen igual', async () => {
    await conMundo(async (m) => {
      const sistema = await m.tx`SELECT id, nombre, activo FROM flito_logistica_motivos_llegada WHERE clave IN ('ruta_por_flit', 'correo_externo') ORDER BY clave`;
      expect(sistema).toHaveLength(2);
      expect(sistema.map((s) => s.activo)).toEqual([true, true]); // la 0363 los deja activos
      for (const s of sistema) {
        expect((await rechazo(motivosSvc.cambiarEstadoMotivoLlegada(s.id as string, false))).name).toBe('MotivoLlegadaDelSistemaError');
        expect((await rechazo(motivosSvc.actualizarMotivoLlegada(s.id as string, { nombre: `Otro ${sello()}` }))).name).toBe('MotivoLlegadaDelSistemaError');
      }
      expect(await m.tx`SELECT id, nombre, activo FROM flito_logistica_motivos_llegada WHERE clave IN ('ruta_por_flit', 'correo_externo') ORDER BY clave`).toEqual(sistema);
    });
  });

  it('idMotivoLlegadaDelSistema: el id de cada clave, también con el motivo inactivo (no filtra por `activo`)', async () => {
    await conMundo(async (m) => {
      const sistema = await m.tx`SELECT id, clave FROM flito_logistica_motivos_llegada WHERE clave IN ('ruta_por_flit', 'correo_externo') ORDER BY clave`;
      expect(sistema).toHaveLength(2);
      await m.tx`UPDATE flito_logistica_motivos_llegada SET activo = false WHERE clave IN ('ruta_por_flit', 'correo_externo')`;
      for (const s of sistema) {
        expect(await motivosSvc.idMotivoLlegadaDelSistema(actual.db as never, s.clave as 'ruta_por_flit' | 'correo_externo')).toBe(s.id);
      }
    });
  });

  it('CHECK `cobra_en` de la 0363: el puntero de cobro solo en una `incluido`, nunca a sí misma, y con concepto NULL tampoco; la FK no deja borrar la que cobra', async () => {
    await conMundo(async (m) => {
      await tarifa(m, 'logistica_flit', 9000);
      const { lt, placa } = await tramite(m);
      const reg = await svc.registrarTraslado({ companiaId: m.cia, destino: 'flit', lts: [{ documentoId: lt }, { documentoId: placa }], motivoLlegadaId: m.motivo }, m.ctx);
      const ls = await lineas(m, reg.id);
      const incluida = linea(ls, placa).id as string;
      const cobra = linea(ls, lt).id as string;
      const fallo = async (q: Promise<unknown>) => { try { await q; return null; } catch (e) { return (e as { constraint_name?: string }).constraint_name ?? null; } };
      await m.tx`SAVEPOINT c`;
      expect(await fallo(m.tx`UPDATE flito_logistica_traslado_lts SET concepto_precio = 'logistica_flit', precio = 9000 WHERE id = ${incluida}`))
        .toBe('ck_flito_log_traslado_lts_cobra_en');
      await m.tx`ROLLBACK TO SAVEPOINT c`;
      expect(await fallo(m.tx`UPDATE flito_logistica_traslado_lts SET cobra_en_linea_id = id WHERE id = ${incluida}`))
        .toBe('ck_flito_log_traslado_lts_cobra_en');
      await m.tx`ROLLBACK TO SAVEPOINT c`;
      expect(await fallo(m.tx`UPDATE flito_logistica_traslado_lts SET concepto_precio = NULL WHERE id = ${incluida}`))
        .toBe('ck_flito_log_traslado_lts_cobra_en');
      await m.tx`ROLLBACK TO SAVEPOINT c`;
      // FK `cobra_en_linea_id` (ON DELETE RESTRICT): la línea que cobra no se borra mientras una `incluido` apunte a ella.
      const fk = await m.tx`DELETE FROM flito_logistica_traslado_lts WHERE id = ${cobra}`
        .then(() => null, (e: { code?: string; constraint_name?: string }) => [e.code, e.constraint_name]);
      expect(fk).toEqual(['23503', 'fk_flito_log_traslado_lts_cobra_en_linea']);
      await m.tx`ROLLBACK TO SAVEPOINT c`;
      // Lo que hace el traslado del cobro, en UNA sentencia: deja de ser `incluido` y suelta el puntero. Pasa.
      await m.tx`UPDATE flito_logistica_traslado_lts SET concepto_precio = 'logistica_flit', precio = 9000, cobra_en_linea_id = NULL WHERE id = ${incluida}`;
      expect(linea(await lineas(m, reg.id), placa)).toMatchObject({ concepto_precio: 'logistica_flit', precio: '9000.00', cobra_en_linea_id: null });
    });
  });

  it('CHECK de la 0363: medio fuera de su ruta y firma de sesión sin usuario los rechaza la base', async () => {
    await conMundo(async (m) => {
      const fallo = async (q: Promise<unknown>) => { try { await q; return null; } catch (e) { return (e as { constraint_name?: string }).constraint_name ?? null; } };
      await m.tx`SAVEPOINT a`;
      expect(await fallo(m.tx`INSERT INTO flito_logistica_traslados (compania_id, destino, origen, estado, medio) VALUES (${m.cia}, 'cliente', 'organismo', 'registrado', 'tercero')`))
        .toBe('ck_flito_log_traslados_medio_ruta');
      await m.tx`ROLLBACK TO SAVEPOINT a`;
      const [acta] = await m.tx`INSERT INTO flito_logistica_actas (compania_id, punto, estado) VALUES (${m.cia}, 'cliente', 'generada') RETURNING id`;
      expect(await fallo(m.tx`INSERT INTO flito_logistica_acta_firmas (acta_id, rol, nombre, modo) VALUES (${acta!.id}, 'entrega', 'x', 'sesion')`))
        .toBe('ck_flito_log_acta_firmas_sesion');
      await m.tx`ROLLBACK TO SAVEPOINT a`;
    });
  });
});
