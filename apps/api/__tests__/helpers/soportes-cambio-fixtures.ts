// Épica #14783 — fixtures SQL de los tests del núcleo de Reemplazar/Eliminar soportes, contra PostgreSQL de verdad.
// Todo corre dentro de una transacción de Drizzle que termina en ROLLBACK (`enTxDrizzle`): la base local no se ensucia.
// Se activa con `TEST_DATABASE_URL`; sin ella los tests se SALTAN (el CI no levanta Postgres). Datos sintéticos.
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import { URL_BASE } from './base-en-tx.js';

export type DTx = Parameters<Parameters<ReturnType<typeof drizzle>['transaction']>[0]>[0];
export type Fila = Record<string, unknown>;

const ROLLBACK = Symbol('rollback');
let cliente: postgres.Sql | null = null;
let ddb: ReturnType<typeof drizzle> | null = null;

export function abrirDrizzle(): void {
  if (!URL_BASE || ddb) return;
  cliente = postgres(URL_BASE, { max: 1, onnotice: () => {} });
  ddb = drizzle(cliente);
}
export async function cerrarDrizzle(): Promise<void> { if (cliente) await cliente.end(); cliente = null; ddb = null; }

export async function enTxDrizzle(fn: (tx: DTx) => Promise<void>): Promise<void> {
  try {
    await ddb!.transaction(async (tx) => { await fn(tx); throw ROLLBACK; });
  } catch (e) { if (e !== ROLLBACK) throw e; }
}

export const filas = async (tx: DTx, q: ReturnType<typeof sql>): Promise<Fila[]> => (await tx.execute(q)) as unknown as Fila[];
export const una = async (tx: DTx, q: ReturnType<typeof sql>): Promise<Fila> => (await filas(tx, q))[0]!;

let n = 0;
export const sufijo = (): string => `${Date.now().toString(36)}${(n += 1)}`.toUpperCase();

export interface Base { usuarioId: number; usuario: string; companiaA: number; companiaB: number; org: string }

export async function base(tx: DTx): Promise<Base> {
  const s = sufijo();
  const usuario = `t14783_${s}`;
  const u = await una(tx, sql`INSERT INTO users (username, name, password_hash, role) VALUES (${usuario}, 'Prueba 14783', 'h', 'admin') RETURNING id`);
  const a = await una(tx, sql`INSERT INTO clients (name) VALUES (${`Cliente A ${s}`}) RETURNING id`);
  const b = await una(tx, sql`INSERT INTO clients (name) VALUES (${`Cliente B ${s}`}) RETURNING id`);
  const org = await una(tx, sql`SELECT codigo FROM organismos_transito_config ORDER BY codigo LIMIT 1`);
  return { usuarioId: Number(u.id), usuario, companiaA: Number(a.id), companiaB: Number(b.id), org: String(org.codigo) };
}

export async function vehiculo(tx: DTx): Promise<number> {
  const vin = `9FK14783${sufijo()}`.slice(0, 17).padEnd(17, '0');
  return Number((await una(tx, sql`INSERT INTO vehicles (vin) VALUES (${vin}) RETURNING id`)).id);
}

export async function tramite(tx: DTx, o: {
  vehiculoId: number; companiaId: number | null; org: string; estado?: string | null; flitEstado?: string | null;
  fechaAprobacion?: string | null; soatId?: string | null; creado?: string; documento?: string | null;
}): Promise<string> {
  const t = await una(tx, sql`INSERT INTO flito_tramites
      (id_flit, sincronizado_en, vehiculo_id, compania_id, organismo_codigo, estado, flit_estado, soat_id, created_at, fecha_aprobacion)
    VALUES (${`R14783-${sufijo()}`}, now(), ${o.vehiculoId}, ${o.companiaId}, ${o.org}, ${o.estado ?? null}, ${o.flitEstado ?? 'Asignado'},
            ${o.soatId ?? null}, ${o.creado ?? '2026-11-01T00:00:00Z'}::timestamptz, ${o.fechaAprobacion ?? null}::timestamptz)
    RETURNING id`);
  const id = String(t.id);
  if (o.documento !== null) {
    await tx.execute(sql`INSERT INTO flito_compradores (tramite_id, nombre_completo, numero_documento, orden)
      VALUES (${id}, 'Comprador Sintético', ${o.documento ?? '1000000001'}, 0)`);
  }
  return id;
}

export async function soat(tx: DTx, o: { vehiculoId: number; companiaId: number; org: string; estado: string }): Promise<string> {
  const vin = `9FS14783${sufijo()}`.slice(0, 17).padEnd(17, '0');
  return String((await una(tx, sql`INSERT INTO flito_soat (vin, vehiculo_id, compania_id, organismo_codigo, estado, origen)
    VALUES (${vin}, ${o.vehiculoId}, ${o.companiaId}, ${o.org}, ${o.estado}::flito_soat_estado, 'tramite') RETURNING id`)).id);
}

export async function impuesto(tx: DTx, o: { tramiteId: string; companiaId: number; org: string; estado: string; liquidado?: boolean }): Promise<string> {
  return String((await una(tx, sql`INSERT INTO flito_impuestos (tramite_id, compania_id, organismo_codigo, modalidad_aplicada, estado, liquidado_en)
    VALUES (${o.tramiteId}, ${o.companiaId}, ${o.org}, 'requiere_gestion', ${o.estado}::flito_impuesto_estado,
            ${o.liquidado ? new Date().toISOString() : null}::timestamptz) RETURNING id`)).id);
}

export async function derecho(tx: DTx, tramiteId: string): Promise<string> {
  return String((await una(tx, sql`INSERT INTO flito_derechos_tramite (tramite_id, origen) VALUES (${tramiteId}, 'manual') RETURNING id`)).id);
}

export async function soporte(tx: DTx, o: {
  tipo: string; soatId?: string; impuestoId?: string; derechoId?: string; nombre?: string; subido?: string; descartado?: boolean;
}): Promise<string> {
  const s = sufijo();
  return String((await una(tx, sql`INSERT INTO flito_soportes
      (tipo, nombre_archivo, content_type, tamano_bytes, storage_key, hash, soat_id, impuesto_id, derecho_id, subido_por_nombre, subido_en, descartado)
    VALUES (${o.tipo}, ${o.nombre ?? `doc-${s}.pdf`}, 'application/pdf', 8, ${`t14783/${s}.pdf`}, ${`h14783${s}`.padEnd(64, '0').slice(0, 64)},
            ${o.soatId ?? null}, ${o.impuestoId ?? null}, ${o.derechoId ?? null}, 'Prueba', ${o.subido ?? new Date().toISOString()}::timestamptz,
            ${o.descartado ?? false})
    RETURNING id`)).id);
}
