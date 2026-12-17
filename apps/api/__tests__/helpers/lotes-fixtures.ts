// Épica #14782 (ADR-0057) — Fixtures de PostgreSQL REAL para los lotes «entregado» para FLIT 2. Todo dentro de una
// transacción que se revierte (`enTx`): crea las tablas de la 0339 en la propia transacción y siembra compañías,
// vehículos, trámites, SOAT e impuestos mínimos. Patrón de `flito-sync.retirar-pendientes-autogestion.pg.test.ts`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '../../src/db/schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SQL_0339 = readFileSync(path.resolve(__dirname, '../../src/db/migrations/0339_flito_lotes_cambio_estado.sql'), 'utf8');

export type Tx = postgres.TransactionSql;
export type Db = ReturnType<typeof drizzle<typeof schema>>;

/** El `db` que ven los módulos bajo prueba (proxy a `actual.db`, que cada test fija sobre su transacción). */
export const actual: { db: Db | null } = { db: null };
export const dbProxy = new Proxy({}, {
  get(_t, prop) {
    const d = actual.db as unknown as Record<string | symbol, unknown>;
    const v = d[prop];
    return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v;
  },
});

/** Drizzle sobre la tx o un savepoint; su `transaction` abre un SAVEPOINT (la TransactionSql no tiene `begin`). */
export function drizzleSobre(t: Tx, opciones: postgres.Sql['options']): Db {
  const d = drizzle(Object.assign(t, { options: opciones }) as unknown as postgres.Sql, { schema }) as Db;
  return Object.assign(d, {
    transaction: (fn: (tx: unknown) => unknown) => t.savepoint(async (sp) => fn(drizzleSobre(sp as unknown as Tx, opciones))),
  }) as Db;
}

const SUFIJO = String(Date.now()).slice(-6);
let secuencia = 0;

export async function organismo(tx: Tx): Promise<string> {
  const codigo = `8${String(++secuencia).padStart(4, '0')}`.slice(0, 5);
  await tx`INSERT INTO organismos_transito_config (codigo, alias) VALUES (${codigo}, 'E14782') ON CONFLICT (codigo) DO NOTHING`;
  return codigo;
}

export async function compania(tx: Tx, o: { soat?: boolean; impuestos?: boolean } = {}): Promise<number> {
  const [c] = await tx`INSERT INTO clients (name, document, active, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
    VALUES (${`Cliente E14782 ${++secuencia}`}, ${`E14782${SUFIJO}${secuencia}`}, true, ${o.soat ?? false}, ${o.impuestos ?? false}, false) RETURNING id`;
  return c!.id as number;
}

export interface OpcTramite {
  companiaId: number | null;
  organismo: string;
  flit2?: boolean;
  estado?: 'asignado' | 'entregado' | 'aprobado' | 'anulado' | 'rechazado' | null;
  flitEstado?: string;
  retenido?: boolean;
  tipoServicio?: string | null;
  factura?: string | null;
  placa?: string;
}

export interface TramiteFx { id: string; idFlit: string; idFlit2: string | null; vehiculoId: number; vin: string; companiaId: number | null; organismo: string }

export async function tramite(tx: Tx, o: OpcTramite): Promise<TramiteFx> {
  const n = ++secuencia;
  const vin = `VE14782${SUFIJO}${String(n).padStart(4, '0')}`;
  const [v] = await tx`INSERT INTO vehicles (vin, plate, tipo_servicio) VALUES (${vin}, ${o.placa ?? `L${n}`}, ${o.tipoServicio ?? 'Particular'}) RETURNING id`;
  const idFlit = `E14782-${SUFIJO}-${n}`;
  const flit2 = o.flit2 ?? true;
  const [t] = await tx`INSERT INTO flito_tramites (id_flit, estado, flit_estado, compania_id, organismo_codigo, vehiculo_id, fuente,
      id_flit2, sync_version, retenido, sincronizado_en, factura_venta_flit_id, plate_complete)
    VALUES (${idFlit}, ${o.estado === undefined ? 'asignado' : o.estado}, ${o.flitEstado ?? 'Asignado'}, ${o.companiaId}, ${o.organismo},
      ${v!.id}, ${flit2 ? 'flit2' : 'flit'}, ${flit2 ? tx`gen_random_uuid()` : null}, ${flit2 ? 1 : null}, ${o.retenido ?? false}, now(),
      ${o.factura === undefined ? 'FV-1' : o.factura}, ${o.placa ?? `L${n}`})
    RETURNING id, id_flit2`;
  return { id: t!.id as string, idFlit, idFlit2: (t!.id_flit2 as string | null) ?? null, vehiculoId: v!.id as number, vin, companiaId: o.companiaId, organismo: o.organismo };
}

export async function impuesto(tx: Tx, t: TramiteFx, estado: 'pendiente' | 'pagado' | 'solicitado' | 'con_novedad'): Promise<string> {
  const [i] = await tx`INSERT INTO flito_impuestos (tramite_id, estado, organismo_codigo, compania_id, modalidad_aplicada)
    VALUES (${t.id}, ${estado}, ${t.organismo}, ${t.companiaId}, 'requiere_gestion') RETURNING id`;
  return i!.id as string;
}

export async function soat(tx: Tx, t: TramiteFx, estado: 'pendiente' | 'solicitado' | 'pagado' | 'con_novedad', o: { excepcion?: boolean } = {}): Promise<string> {
  const [s] = await tx`INSERT INTO flito_soat (vin, vehiculo_id, estado, compania_id, organismo_codigo, tramite_origen_id, excepcion_autogestion)
    VALUES (${t.vin}, ${t.vehiculoId}, ${estado}, ${t.companiaId}, ${t.organismo}, ${t.id}, ${o.excepcion ?? false}) RETURNING id`;
  await tx`UPDATE flito_tramites SET soat_id = ${s!.id} WHERE id = ${t.id}`;
  return s!.id as string;
}

/** Un trámite de FLIT 2 que entra al lote: asignado en FLITO y en FLIT 2, SOAT pagado, sin impuesto. */
export async function tramiteListo(tx: Tx, companiaId: number, org: string, extra: Partial<OpcTramite> = {}): Promise<TramiteFx> {
  const t = await tramite(tx, { companiaId, organismo: org, ...extra });
  await soat(tx, t, 'pagado');
  return t;
}

/** Lote con ítems pendientes (insertado a mano). `vencido` = vence_en ya pasó (sin barrer). */
export async function loteManual(tx: Tx, tramites: TramiteFx[], o: { vencido?: boolean } = {}): Promise<string> {
  const [l] = await tx`INSERT INTO flito_lotes_cambio_estado (modo_seleccion, n_seleccionados, n_items, n_companias, creado_por_nombre,
      creado_en, vence_en)
    VALUES ('ids', ${tramites.length}, ${tramites.length}, 1, 'prueba',
      ${o.vencido ? tx`now() - interval '10 days'` : tx`now()`}, ${o.vencido ? tx`now() - interval '3 days'` : tx`now() + interval '7 days'`})
    RETURNING id`;
  let orden = 0;
  for (const t of tramites) {
    await tx`INSERT INTO flito_lotes_cambio_estado_items (lote_id, tramite_id, orden, id_flit2, radicado, compania_id)
      VALUES (${l!.id}, ${t.id}, ${++orden}, ${t.idFlit2}, ${t.idFlit}, ${t.companiaId})`;
  }
  return l!.id as string;
}
