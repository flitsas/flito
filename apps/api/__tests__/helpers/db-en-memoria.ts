// Una base mínima en memoria para probar concurrencia y pertenencia SIN PostgreSQL (el CI no lo tiene). Evalúa de verdad el WHERE que
// arma Drizzle y el bloqueo de `for(...)`: si alguien quita una condición o el bloqueo, cambia el resultado y la prueba falla.
//
// Reproduce lo que esas pruebas necesitan: READ COMMITTED (lo de otra transacción no se ve hasta confirmar), bloqueo de fila hasta el
// final de la transacción, deshacer al lanzar, y ON CONFLICT sobre las claves de `UNICAS`, esperando a quien insertó primero. Cada
// consulta cede el turno. No comprueba tipos, FKs ni CHECK, y no interpreta ORDER BY ni LIMIT: eso es de los `.pg.test.ts`.
import { randomUUID } from 'node:crypto';
import { getTableColumns, getTableName, is, Column, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

type Fila = Record<string, unknown>;
interface Guardada { fila: Fila; de: Transaccion | null }
interface Transaccion { deshacer: (() => void)[]; fin: Promise<void>; terminar: () => void; bloqueos: Set<Fila> }
type Union = Record<string, Fila>;

const UNICAS: Record<string, string[]> = {
  flito_tickets: ['origenId', 'claveIdempotencia'], flito_ticket_sistemas: ['codigo'], flito_ticket_credenciales: ['secretoHash'],
};
const dialecto = new PgDialect();
const turno = () => new Promise<void>((r) => { setImmediate(r); });

/** El WHERE como función. Solo la gramática que usa el módulo de tickets; con otra lanza, no adivina. */
function predicado(cond: SQL | undefined): (u: Union) => boolean {
  if (!cond) return () => true;
  const { sql, params } = dialecto.sqlToQuery(cond);
  const js = sql
    .replace(/interval '1 hour'/g, '3600000')
    .replace(/"(\w+)"\."(\w+)"/g, 'v("$1","$2")')
    .replace(/(v\("\w+","\w+"\)) in \(([^)]*)\)/g, '[$2].includes($1)')
    .replace(/\$(\d+)/g, (_m, n: string) => `p[${Number(n) - 1}]`)
    .replace(/ is null/g, ' == null').replace(/ = /g, ' === ').replace(/ and /g, ' && ').replace(/ or /g, ' || ')
    .replace(/now\(\)/g, 'Date.now()');
  if (/\b(select|exists|like|coalesce|not|lower)\b/i.test(js)) throw new Error(`db-en-memoria no interpreta: ${sql}`);
  const f = new Function('v', 'p', `return ${js};`) as (v: (t: string, c: string) => unknown, p: unknown[]) => boolean;
  return (u) => f((t, c) => u[t]?.[c], params);
}

/** Las filas se guardan por propiedad de Drizzle; el SQL las nombra por columna. */
const porColumna = (t: Table, fila: Fila): Fila =>
  Object.fromEntries(Object.entries(getTableColumns(t)).map(([k, c]) => [(c as Column).name, fila[k] ?? null]));

export function dbEnMemoria() {
  const tablas = new Map<string, Guardada[]>();
  let numero = 100_000;
  const de = (t: Table) => {
    const n = getTableName(t);
    if (!tablas.has(n)) tablas.set(n, []);
    return tablas.get(n)!;
  };

  const porDefecto = (t: Table, valores: Fila): Fila => {
    const fila: Fila = {};
    for (const [k, c] of Object.entries(getTableColumns(t)) as [string, Column][]) {
      fila[k] = valores[k] !== undefined ? valores[k]
        : k === 'id' ? randomUUID()
          : k === 'numero' ? ++numero
            : c.hasDefault && c.default !== undefined && typeof c.default !== 'object' ? c.default
              : c.hasDefault && c.dataType === 'date' ? new Date() : null;
    }
    return fila;
  };
  const evaluar = (valores: Fila): Fila =>
    Object.fromEntries(Object.entries(valores).filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, v && typeof v === 'object' && 'queryChunks' in v ? new Date() : v]));

  function consulta(ejecutar: (q: Fila) => Promise<unknown>) {
    const q: Fila = { uniones: [] };
    const c: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'for', 'values', 'set', 'limit', 'orderBy']) c[m] = (x: unknown) => { q[m] = x; return c; };
    c.returning = (x?: unknown) => { q.returning = x ?? true; return c; };
    c.onConflictDoNothing = () => { q.sinConflicto = true; return c; };
    c.innerJoin = (t: Table, en: SQL) => { (q.uniones as unknown[]).push([t, en]); return c; };
    let hecha: Promise<unknown> | undefined;
    c.then = (ok: never, no: never) => (hecha ??= ejecutar(q)).then(ok, no);
    return c;
  }

  function conexion(tx: Transaccion | null) {
    const visibles = (t: Table) => de(t).filter((g) => g.de === null || g.de === tx);

    const buscar = (q: Fila): { union: Union; fila: Fila }[] => {
      const t = q.from as Table;
      let filas = visibles(t).map((g) => ({ union: { [getTableName(t)]: porColumna(t, g.fila) } as Union, fila: g.fila }));
      for (const [otra, en] of q.uniones as [Table, SQL][]) {
        const cumple = predicado(en);
        filas = filas.flatMap((f) => visibles(otra)
          .map((g) => ({ union: { ...f.union, [getTableName(otra)]: porColumna(otra, g.fila) }, fila: f.fila })).filter((f2) => cumple(f2.union)));
      }
      const donde = filas.length ? predicado(q.where as SQL | undefined) : () => true;
      return filas.filter((f) => donde(f.union));
    };

    const bloquear = async (fila: Fila) => {
      if (!tx) return;
      for (;;) {
        const otra = [...abiertas].find((x) => x !== tx && x.bloqueos.has(fila));
        if (!otra) break;
        await otra.fin;
      }
      tx.bloqueos.add(fila);
    };

    const select = (cols?: Record<string, unknown>) => consulta(async (q) => {
      await turno();
      let filas = buscar(q);
      if (q.for) {
        for (const f of filas) await bloquear(f.fila);
        filas = buscar(q); // Como PostgreSQL: tras esperar el bloqueo se reevalúa la fila.
      }
      if (!cols) return filas.map((f) => ({ ...f.fila }));
      const [[k, primera]] = Object.entries(cols) as [[string, unknown]];
      if (!is(primera, Column)) return [{ [k]: filas.length }]; // count()
      return filas.map((f) => Object.fromEntries((Object.entries(cols) as [string, Column][]).map(([n, c]) => [n, f.union[getTableName(c.table)]![c.name]])));
    });

    const insert = (t: Table) => consulta(async (q) => {
      await turno();
      const nuevas: Fila[] = [];
      for (const v of [q.values].flat() as Fila[]) {
        const fila = porDefecto(t, evaluar(v));
        const unica = UNICAS[getTableName(t)];
        const choque = () => unica && de(t).find((g) => unica.every((k) => g.fila[k] === fila[k]));
        for (let g = choque(); g?.de && g.de !== tx; g = choque()) await g.de.fin;
        if (choque()) {
          if (q.sinConflicto) continue;
          throw Object.assign(new Error('duplicado'), { code: '23505' });
        }
        const g: Guardada = { fila, de: tx };
        de(t).push(g);
        tx?.deshacer.push(() => { de(t).splice(de(t).indexOf(g), 1); });
        nuevas.push(fila);
      }
      const r = q.returning as Record<string, Column> | true | undefined;
      if (!r) return [];
      return nuevas.map((f) => (r === true ? { ...f } : Object.fromEntries(Object.keys(r).map((k) => [k, f[k]]))));
    });

    const update = (t: Table) => consulta(async (q) => {
      await turno();
      for (const { fila } of buscar({ ...q, from: t })) {
        const antes = { ...fila };
        Object.assign(fila, evaluar(q.set as Fila));
        tx?.deshacer.push(() => { Object.assign(fila, antes); });
      }
      return [];
    });
    return { select, insert, update };
  }

  const abiertas = new Set<Transaccion>();
  async function transaction<T>(hacer: (tx: unknown) => Promise<T>): Promise<T> {
    let terminar!: () => void;
    const tx: Transaccion = { deshacer: [], bloqueos: new Set(), fin: new Promise<void>((r) => { terminar = r; }), terminar: () => terminar() };
    abiertas.add(tx);
    try {
      const r = await hacer(conexion(tx));
      await turno();
      for (const filas of tablas.values()) for (const g of filas) if (g.de === tx) g.de = null;
      return r;
    } catch (e) {
      for (const d of tx.deshacer.reverse()) d();
      throw e;
    } finally {
      abiertas.delete(tx);
      tx.terminar();
    }
  }

  return {
    db: { ...conexion(null), transaction },
    /** Siembra filas ya confirmadas y las devuelve con sus valores por defecto. */
    sembrar: (t: Table, ...filas: Fila[]): Fila[] => filas.map((v) => {
      const fila = porDefecto(t, v);
      de(t).push({ fila, de: null });
      return fila;
    }),
    filas: (t: Table): Fila[] => de(t).map((g) => g.fila),
    vaciar: () => { tablas.clear(); numero = 100_000; },
  };
}
