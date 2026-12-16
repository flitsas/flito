// Épica #14713 — retiro por conjuntos de los SOAT/impuestos `pendiente` sin gestión al pasar a autogestionado, y la ida
// y vuelta (habilitar de nuevo recrea). Contra PostgreSQL de verdad, dentro de una transacción con ROLLBACK
// (`base-en-tx.ts`); se SALTA sin TEST_DATABASE_URL. Patrón `flito-tramites.vincular-empresa-arranque.pg.test.ts`.
import { describe, it, expect, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import * as schema from '../../src/db/schema.js';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';

type Db = ReturnType<typeof drizzle<typeof schema>>;
const actual: { db: Db | null } = { db: null };
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', () => ({
  db: new Proxy({}, {
    get(_t, prop) {
      const d = actual.db as unknown as Record<string | symbol, unknown>;
      const v = d[prop];
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v;
    },
  }),
  getPoolStats: vi.fn(),
}));

const { retirarPendientes } = await import('../../src/modules/flito-sync/retirar-pendientes-autogestion.js');
const { encolarArranque, procesarLote } = await import('../../src/modules/flito-sync/reconciliar-por-modalidad.js');
const { anioGravableEnCurso } = await import('../../src/modules/flito-impuestos/impuesto-por-vehiculo.js');

type Tx = postgres.TransactionSql;
const ANIO = anioGravableEnCurso();
const SUFIJO = String(Date.now()).slice(-6);
let secuencia = 0;
let opciones: postgres.Sql['options'];
const ACTOR = { usuarioId: null, usuarioEmail: 'operaciones.prueba' };
const MOTIVO = 'Retirado: prueba Épica 14713.';

/** Drizzle sobre la tx o un savepoint; su `transaction` abre un SAVEPOINT (la TransactionSql no tiene `begin`). */
function drizzleSobre(t: Tx): Db {
  const d = drizzle(Object.assign(t, { options: opciones }) as unknown as postgres.Sql, { schema }) as Db;
  return Object.assign(d, {
    transaction: (fn: (tx: unknown) => unknown) => t.savepoint(async (sp) => fn(drizzleSobre(sp as unknown as Tx))),
  }) as Db;
}

async function organismo(tx: Tx, modalidad: 'requiere_gestion' | 'autogestionado'): Promise<string> {
  const codigo = `9${String(++secuencia).padStart(4, '0')}`.slice(0, 5);
  await tx`INSERT INTO organismos_transito_config (codigo, alias) VALUES (${codigo}, 'E14713') ON CONFLICT (codigo) DO NOTHING`;
  await tx`UPDATE flito_organismo_vigencias SET hasta = now() WHERE organismo_codigo = ${codigo} AND hasta IS NULL`;
  await tx`INSERT INTO flito_organismo_vigencias (organismo_codigo, modalidad, desde, motivo, actor_nombre)
    VALUES (${codigo}, ${modalidad}, now() - interval '1 day', 'test E14713', 'test')`;
  return codigo;
}

async function compania(tx: Tx, o: { soat?: boolean; impuestos?: boolean } = {}): Promise<number> {
  const [c] = await tx`INSERT INTO clients (name, document, active, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
    VALUES ('Cliente E14713', ${`E14713${SUFIJO}${++secuencia}`}, true, ${o.soat ?? false}, ${o.impuestos ?? false}, false) RETURNING id`;
  return c!.id as number;
}

interface OpcTramite { organismo: string; companiaId: number; flitEstado?: string; creado?: string; vehiculoId?: number }

async function tramite(tx: Tx, o: OpcTramite): Promise<{ id: string; idFlit: string; vehiculoId: number; vin: string }> {
  const vin = `VE14713${SUFIJO}${String(++secuencia).padStart(4, '0')}`;
  const vehiculoId = o.vehiculoId ?? (await tx`INSERT INTO vehicles (vin, plate) VALUES (${vin}, ${`E${secuencia}`}) RETURNING id`)[0]!.id as number;
  const idFlit = `E14713-${SUFIJO}-${++secuencia}`;
  const [t] = await tx`INSERT INTO flito_tramites (id_flit, flit_estado, compania_id, organismo_codigo, vehiculo_id, fuente,
      retenido, sincronizado_en, fecha_creacion_flit)
    VALUES (${idFlit}, ${o.flitEstado ?? 'Asignado'}, ${o.companiaId}, ${o.organismo}, ${vehiculoId}, 'flit', false, now(),
      ${o.creado ?? null}::timestamptz)
    RETURNING id`;
  return { id: t!.id as string, idFlit, vehiculoId, vin };
}

async function impuesto(tx: Tx, t: { id: string }, org: string, cia: number, extra: Record<string, unknown> = {}): Promise<string> {
  const [i] = await tx`INSERT INTO flito_impuestos (tramite_id, estado, organismo_codigo, compania_id, modalidad_aplicada)
    VALUES (${t.id}, 'pendiente', ${org}, ${cia}, 'requiere_gestion') RETURNING id`;
  const id = i!.id as string;
  const cols = extra.estado === 'descartado'
    ? { ...extra, descartado_en: new Date().toISOString(), motivo_descarte: 'anulado' } : extra;
  if (Object.keys(cols).length) await tx`UPDATE flito_impuestos SET ${tx(cols as Record<string, string | boolean>)} WHERE id = ${id}`;
  return id;
}

async function soat(tx: Tx, t: { id: string; vehiculoId: number; vin: string }, cia: number, org: string): Promise<string> {
  const [s] = await tx`INSERT INTO flito_soat (vin, vehiculo_id, estado, compania_id, organismo_codigo, tramite_origen_id)
    VALUES (${t.vin}, ${t.vehiculoId}, 'pendiente', ${cia}, ${org}, ${t.id}) RETURNING id`;
  await tx`UPDATE flito_tramites SET soat_id = ${s!.id} WHERE id = ${t.id}`;
  return s!.id as string;
}

const existe = async (tx: Tx, tabla: 'flito_impuestos' | 'flito_soat', id: string) =>
  (await tx`SELECT 1 FROM ${tx(tabla)} WHERE id = ${id}`).length === 1;

function conBase(fn: (tx: Tx) => Promise<void>): () => Promise<void> {
  return async () => {
    const sql = abrirBase();
    try {
      await enTx(sql, async (tx) => {
        opciones = sql.options;
        actual.db = drizzleSobre(tx);
        await fn(tx);
      });
    } finally {
      actual.db = null;
      await sql.end();
    }
  };
}

const retirarImpuestos = (organismoCodigo: string) => retirarPendientes(actual.db as never, {
  concepto: 'impuesto', ambito: { tipo: 'organismo', organismoCodigo }, anio: ANIO, motivo: MOTIVO, actor: ACTOR,
});

describe.skipIf(!URL_BASE)('Épica #14713 — retiro de impuestos pendientes al pasar el organismo a autogestionado', () => {
  it('borra el pendiente intacto con rastro (historial eliminado, historial del trámite, auditoría sin VIN)', conBase(async (tx) => {
    const org = await organismo(tx, 'autogestionado');
    const cia = await compania(tx);
    const t = await tramite(tx, { organismo: org, companiaId: cia });
    const id = await impuesto(tx, t, org, cia, { valor_liquidado: '250000' }); // D-1: el valor copiado de FLIT no cuenta

    const r = await retirarImpuestos(org);

    expect(r).toEqual({ concepto: 'impuesto', revisados: 1, borrados: 1, conservados: { conDatos: 0, excepcion: 0, compartido: 0 } });
    expect(await existe(tx, 'flito_impuestos', id)).toBe(false);
    const [h] = await tx`SELECT estado_anterior, estado_nuevo, motivo FROM flito_estado_historial WHERE concepto = 'impuesto' AND registro_id = ${id}`;
    expect(h).toMatchObject({ estado_anterior: 'pendiente', estado_nuevo: 'eliminado', motivo: MOTIVO });
    const [th] = await tx`SELECT valor_anterior, valor_nuevo, origen FROM flito_tramite_historial WHERE tramite_id = ${t.id} AND campo = 'impuesto_id'`;
    expect(th).toMatchObject({ valor_anterior: id, valor_nuevo: null, origen: 'usuario' });
    const [a] = await tx`SELECT action::text AS action, user_email, detail FROM audit_logs WHERE resource = 'flito_impuesto' AND resource_id = ${id}`;
    expect(a).toMatchObject({ action: 'delete', user_email: 'operaciones.prueba' });
    expect(a!.detail).toContain(t.idFlit);
    expect(a!.detail).not.toContain(t.vin);
  }));

  it('conserva lo que tiene algo cargado y no toca lo que avanzó de pendiente', conBase(async (tx) => {
    const org = await organismo(tx, 'autogestionado');
    const cia = await compania(tx);
    const conLiquidacion = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia }), org, cia, { liquidado_en: new Date().toISOString() });
    const conAdquirido = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia }), org, cia, { adquirido_fuente: 'runt_impuesto', adquirido_en: new Date().toISOString() });
    const conExcepcion = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia }), org, cia, { excepcion_autogestion: true });
    const deOperaciones = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia }), org, cia, { gestion_operaciones: true });
    const conMovimiento = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia }), org, cia);
    await tx`INSERT INTO flito_estado_historial (concepto, registro_id, estado_anterior, estado_nuevo, origen)
      VALUES ('impuesto', ${conMovimiento}, 'solicitado', 'pendiente', 'usuario')`;
    const solicitado = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia }), org, cia, { estado: 'solicitado' });
    const pagado = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia }), org, cia, { estado: 'pagado' });
    const descartado = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia }), org, cia, { estado: 'descartado' });
    const anioPasado = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia, creado: `${ANIO - 1}-06-01T12:00:00-05:00` }), org, cia);
    const radicado = await impuesto(tx, await tramite(tx, { organismo: org, companiaId: cia, flitEstado: 'Radicado' }), org, cia);

    const r = await retirarImpuestos(org);

    expect(r).toEqual({ concepto: 'impuesto', revisados: 5, borrados: 0, conservados: { conDatos: 3, excepcion: 2, compartido: 0 } });
    for (const id of [conLiquidacion, conAdquirido, conExcepcion, deOperaciones, conMovimiento, solicitado, pagado, descartado, anioPasado, radicado]) {
      expect(await existe(tx, 'flito_impuestos', id)).toBe(true);
    }
  }));

  it('cancela el arranque en curso del mismo ámbito y borra lo que alcanzó a crear', conBase(async (tx) => {
    const org = await organismo(tx, 'requiere_gestion');
    const cia = await compania(tx);
    const t = await tramite(tx, { organismo: org, companiaId: cia });
    const trabajo = await encolarArranque(actual.db as never, {
      concepto: 'impuesto', ambito: { tipo: 'organismo', organismoCodigo: org }, anio: ANIO, actor: { usuarioId: null, nombre: 'test' },
    });
    await tx`UPDATE flito_reconciliaciones SET creado_en = now() - interval '1 hour' WHERE id = ${trabajo.id}`;
    await tx`UPDATE flito_reconciliaciones SET estado = 'terminado', terminado_en = now()
      WHERE estado = 'en_curso' AND id <> ${trabajo.id}`; // aísla el lote de trabajos ajenos de la base local
    expect((await procesarLote())?.trabajoId).toBe(trabajo.id);
    const [creado] = await tx`SELECT id FROM flito_impuestos WHERE tramite_id = ${t.id}`;
    expect(creado).toBeDefined();
    await tx`UPDATE flito_reconciliaciones SET estado = 'en_curso', terminado_en = NULL WHERE id = ${trabajo.id}`;

    await tx`UPDATE flito_organismo_vigencias SET hasta = now() WHERE organismo_codigo = ${org} AND hasta IS NULL`; // → autogestionado
    const r = await retirarImpuestos(org);

    expect(r.borrados).toBe(1);
    expect(await existe(tx, 'flito_impuestos', creado!.id as string)).toBe(false);
    const [j] = await tx`SELECT estado, terminado_en FROM flito_reconciliaciones WHERE id = ${trabajo.id}`;
    expect(j!.estado).toBe('cancelado');
    expect(j!.terminado_en).not.toBeNull();
  }));

  it('ida y vuelta: retirar y volver a habilitar recrea un impuesto pendiente nuevo', conBase(async (tx) => {
    const org = await organismo(tx, 'autogestionado');
    const cia = await compania(tx);
    const t = await tramite(tx, { organismo: org, companiaId: cia });
    const viejo = await impuesto(tx, t, org, cia);
    expect((await retirarImpuestos(org)).borrados).toBe(1);

    await tx`UPDATE flito_organismo_vigencias SET hasta = now() WHERE organismo_codigo = ${org} AND hasta IS NULL`;
    await tx`INSERT INTO flito_organismo_vigencias (organismo_codigo, modalidad, desde, motivo, actor_nombre)
      VALUES (${org}, 'requiere_gestion', now(), 'vuelta', 'test')`;
    await tx`UPDATE flito_reconciliaciones SET estado = 'terminado', terminado_en = now() WHERE estado = 'en_curso'`;
    const trabajo = await encolarArranque(actual.db as never, {
      concepto: 'impuesto', ambito: { tipo: 'organismo', organismoCodigo: org }, anio: ANIO, actor: { usuarioId: null, nombre: 'test' },
    });
    const lote = await procesarLote();

    expect(lote).toEqual({ trabajoId: trabajo.id, procesados: 1, terminado: true });
    const [nuevo] = await tx`SELECT id, estado::text AS estado FROM flito_impuestos WHERE tramite_id = ${t.id}`;
    expect(nuevo).toMatchObject({ estado: 'pendiente' });
    expect(nuevo!.id).not.toBe(viejo);
    const [j] = await tx`SELECT estado, revisados, creados FROM flito_reconciliaciones WHERE id = ${trabajo.id}`;
    expect(j).toMatchObject({ estado: 'terminado', revisados: 1, creados: 1 });
  }));
});

describe.skipIf(!URL_BASE)('Épica #14713 — retiro de SOAT pendientes al pasar la compañía a autogestionar SOAT', () => {
  it('borra el SOAT intacto, desliga el trámite y conserva el compartido con una compañía que sí gestiona', conBase(async (tx) => {
    const org = await organismo(tx, 'requiere_gestion');
    const cia = await compania(tx, { soat: true }); // ya actualizada en la tx del guardado
    const otra = await compania(tx, { soat: false });
    const t = await tramite(tx, { organismo: org, companiaId: cia });
    const intacto = await soat(tx, t, cia, org);
    const t2 = await tramite(tx, { organismo: org, companiaId: cia });
    const compartido = await soat(tx, t2, cia, org);
    const hermano = await tramite(tx, { organismo: org, companiaId: otra, vehiculoId: t2.vehiculoId });
    await tx`UPDATE flito_tramites SET soat_id = ${compartido} WHERE id = ${hermano.id}`;

    const r = await retirarPendientes(actual.db as never, {
      concepto: 'soat', ambito: { tipo: 'compania', companiaId: cia }, anio: ANIO, motivo: MOTIVO, actor: ACTOR,
    });

    expect(r).toEqual({ concepto: 'soat', revisados: 2, borrados: 1, conservados: { conDatos: 0, excepcion: 0, compartido: 1 } });
    expect(await existe(tx, 'flito_soat', intacto)).toBe(false);
    expect(await existe(tx, 'flito_soat', compartido)).toBe(true);
    const [tt] = await tx`SELECT soat_id FROM flito_tramites WHERE id = ${t.id}`;
    expect(tt!.soat_id).toBeNull();
    const [th] = await tx`SELECT valor_anterior FROM flito_tramite_historial WHERE tramite_id = ${t.id} AND campo = 'soat_id'`;
    expect(th!.valor_anterior).toBe(intacto);
    const [h] = await tx`SELECT estado_nuevo FROM flito_estado_historial WHERE concepto = 'soat' AND registro_id = ${intacto}`;
    expect(h!.estado_nuevo).toBe('eliminado');
    const [a] = await tx`SELECT detail FROM audit_logs WHERE resource = 'flito_soat' AND resource_id = ${intacto}`;
    expect(a!.detail).not.toContain(t.vin);
  }));
});
