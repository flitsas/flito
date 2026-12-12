// Épica #14682 (§13.5) — BD falsa para «Mis trámites» y el ZIP ampliado: cada SELECT se resuelve con una función que
// recibe la consulta YA RENDERIZADA (tabla, joins, campos pedidos y el `where`/`on` como SQL + parámetros con
// `PgDialect`). Así el test responde por lo que la consulta DICE (anclas, tipos, `punto='cliente'`, vigencia) y no por
// el orden de llamada, y puede contar cuántas consultas emite un lote.
import { vi } from 'vitest';
import { getTableName, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const dialecto = new PgDialect();

export interface Renderizado { sql: string; params: unknown[] }
export const renderizar = (s: SQL | undefined): Renderizado => {
  if (!s) return { sql: '', params: [] };
  const q = dialecto.sqlToQuery(s);
  return { sql: q.sql, params: q.params };
};

export interface ConsultaFalsa {
  tipo: 'select' | 'distinctOn';
  campos: string[];
  tabla: string;
  joins: { tabla: string; on: Renderizado }[];
  where: Renderizado;
  ordenada: boolean;
  limite?: number;
}

export type Responder = (q: ConsultaFalsa) => unknown[];

const nombre = (t: unknown): string => {
  try { return getTableName(t as never); } catch { return '__expr__'; }
};

export function crearBdFalsa() {
  let responder: Responder = () => [];
  let execute: (s: Renderizado) => unknown[] = () => [];
  let insertar: (tabla: string, v: Record<string, unknown>) => void = () => undefined;
  const consultas: ConsultaFalsa[] = [];

  const cadena = (tipo: ConsultaFalsa['tipo'], campos: Record<string, unknown> | undefined) => {
    const q: ConsultaFalsa = { tipo, campos: Object.keys(campos ?? {}), tabla: '', joins: [], where: renderizar(undefined), ordenada: false };
    const c: Record<string, unknown> = {
      from(t: unknown) { q.tabla = nombre(t); return c; },
      leftJoin(t: unknown, on: SQL) { q.joins.push({ tabla: nombre(t), on: renderizar(on) }); return c; },
      innerJoin(t: unknown, on: SQL) { q.joins.push({ tabla: nombre(t), on: renderizar(on) }); return c; },
      where(w: SQL) { q.where = renderizar(w); return c; },
      orderBy() { q.ordenada = true; return c; },
      limit(n: number) { q.limite = n; return c; },
      offset() { return c; },
      then(ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) {
        consultas.push(q);
        return new Promise((res) => res(responder(q))).then(ok, ko);
      },
    };
    return c;
  };

  const db = {
    select: vi.fn((campos?: Record<string, unknown>) => cadena('select', campos)),
    selectDistinctOn: vi.fn((_on: unknown, campos?: Record<string, unknown>) => cadena('distinctOn', campos)),
    execute: vi.fn(async (s: SQL) => { const r = renderizar(s); consultas.push({ tipo: 'select', campos: [], tabla: '__execute__', joins: [], where: r, ordenada: false }); return execute(r); }),
    insert: vi.fn((t: unknown) => ({
      values: async (v: Record<string, unknown>) => { insertar(nombre(t), v); },
    })),
    update: vi.fn(), delete: vi.fn(), transaction: vi.fn(),
  };

  return {
    db,
    consultas,
    alResponder(f: Responder) { responder = f; },
    alEjecutar(f: (s: Renderizado) => unknown[]) { execute = f; },
    alInsertar(f: (tabla: string, v: Record<string, unknown>) => void) { insertar = f; },
    reiniciar() {
      consultas.length = 0;
      responder = () => [];
      execute = () => [];
      insertar = () => undefined;
    },
  };
}
