// Una base mínima en memoria para probar concurrencia y pertenencia SIN PostgreSQL (el CI no lo tiene). Evalúa de verdad el WHERE que
// arma Drizzle y el bloqueo de `for(...)`: si alguien quita una condición o el bloqueo, cambia el resultado y la prueba falla.
//
// Reproduce lo que esas pruebas necesitan: READ COMMITTED (lo de otra transacción, insertado o cambiado, no se ve hasta confirmar), bloqueo
// de fila hasta el final de la transacción (también el del UPDATE) con `SKIP LOCKED`, candados `pg_advisory_xact_lock`, deshacer al lanzar,
// y los únicos de `UNICAS` con ON CONFLICT, esperando a quien insertó primero. Cada consulta cede el turno. No
// comprueba tipos, FKs ni CHECK, y de las subconsultas solo interpreta `not exists`: lo demás es de los `.pg.test.ts`.
import { randomUUID } from 'node:crypto';
import { getTableColumns, getTableName, is, Column, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

type Fila = Record<string, unknown>;
/** `antes`: cómo estaba confirmada, mientras `cambiadaPor` no termine. */
interface Guardada { fila: Fila; de: Transaccion | null; antes?: Fila; cambiadaPor?: Transaccion }
interface Transaccion { deshacer: (() => void)[]; fin: Promise<void>; terminar: () => void; bloqueos: Map<object, Modo[]> }
/** Los cuatro bloqueos de fila y con cuáles choca cada uno (PostgreSQL, «Row-Level Locks»). */
type Modo = 'key share' | 'share' | 'no key update' | 'update';
const CHOCA: Record<Modo, Modo[]> = {
  'key share': ['update'], share: ['no key update', 'update'], 'no key update': ['share', 'no key update', 'update'],
  update: ['key share', 'share', 'no key update', 'update'],
};
type Union = Record<string, Fila>;
/** Una consulta usada dentro de otra: si alguna de sus filas cumple junto con la de afuera. */
interface Subconsulta { hay: (u: Union) => boolean }
interface Encontrada { union: Union; g: Guardada }

const UNICAS: Record<string, { claves: string[]; donde?: (f: Fila) => boolean }[]> = {
  flito_tickets: [{ claves: ['origenId', 'claveIdempotencia'] }],
  flito_ticket_sistemas: [{ claves: ['codigo'] }],
  flito_ticket_credenciales: [{ claves: ['secretoHash'] }],
  flito_ticket_correos: [{ claves: ['clave'] }],
  flito_ticket_enlaces: [{ claves: ['ticketId'], donde: (f) => f.revocadoEn === null }],
  flito_avisos_usuario: [{ claves: ['usuarioId', 'clave'] }],
};
const dialecto = new PgDialect();
const turno = () => new Promise<void>((r) => { setImmediate(r); });
const esSql = (v: unknown): v is SQL => typeof v === 'object' && v !== null && 'queryChunks' in v;
/** Los instantes se comparan en milisegundos: Drizzle los envía como texto ISO. */
const comparable = (v: unknown) =>
  (v instanceof Date ? v.getTime() : typeof v === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? Date.parse(v) : v);

/** La expresión SQL como función de la fila. Solo la gramática que usa el módulo de tickets; con otra lanza, no adivina. */
function compilar(sql: string, params: unknown[]): (u: Union) => unknown {
  const js = sql
    .replace(/interval '1 hour'/g, '3600000')
    .replace(/"(\w+)"\."(\w+)"/g, 'v("$1","$2")')
    .replace(/(v\("\w+","\w+"\)) not in \(([^)]*)\)/g, '![$2].includes($1)')
    .replace(/(lower\(v\("\w+","\w+"\)\)|v\("\w+","\w+"\)) in \(([^)]*)\)/g, '[$2].includes($1)')
    .replace(/not exists (\$\d+)/g, '!hay($1)')
    .replace(/\$(\d+)/g, (_m, n: string) => `p[${Number(n) - 1}]`)
    .replace(/\bcase when (.+?) then (.+?) else (.+?) end\b/gi, '($1 ? $2 : $3)')
    .replace(/ is not null/gi, ' != null').replace(/ is null/gi, ' == null').replace(/ <> /g, ' !== ').replace(/ = /g, ' === ').replace(/ and /gi, ' && ').replace(/ or /gi, ' || ')
    .replace(/now\(\)/g, 'Date.now()');
  if (/\b(select|exists|like|not|count)\b/i.test(js)) throw new Error(`db-en-memoria no interpreta: ${sql}`);
  const f = new Function('v', 'p', 'lower', 'coalesce', 'hay', `return ${js};`) as (v: (t: string, c: string) => unknown, p: unknown[], ...f: unknown[]) => unknown;
  const ps = params.map(comparable);
  return (u) => f((t, c) => comparable(u[t]?.[c]), ps, (x: string | null) => x?.toLowerCase() ?? null,
    (...xs: unknown[]) => xs.find((x) => x != null) ?? null, (c: Subconsulta) => c.hay(u));
}
const expresion = (e: SQL): (u: Union) => unknown => {
  const { sql, params } = dialecto.sqlToQuery(e);
  return compilar(sql, params);
};
const predicado = (cond: SQL | undefined): ((u: Union) => unknown) => (cond ? expresion(cond) : () => true);

/** Las filas se guardan por propiedad de Drizzle; el SQL las nombra por columna. */
const porColumna = (t: Table, fila: Fila): Fila =>
  Object.fromEntries(Object.entries(getTableColumns(t)).map(([k, c]) => [(c as Column).name, fila[k] ?? null]));

const valorDe = (e: unknown, u: Union): unknown =>
  (is(e, Column) ? u[getTableName(e.table)]?.[e.name] ?? null : expresion(e as SQL)(u));

function ordenar(filas: Encontrada[], por: unknown[]): Encontrada[] {
  const criterios = por.map((e) => {
    const { sql, params } = is(e, Column) ? { sql: `"${getTableName(e.table)}"."${e.name}"`, params: [] } : dialecto.sqlToQuery(e as SQL);
    const m = /^(.+?)(?: (asc|desc))?(?: nulls last)?$/.exec(sql)!;
    return { valor: compilar(m[1]!, params), signo: m[2] === 'desc' ? -1 : 1 };
  });
  return [...filas].sort((a, b) => {
    for (const { valor, signo } of criterios) {
      const [x, y] = [valor(a.union), valor(b.union)] as [string | null, string | null];
      if (x === y) continue;
      if (x == null || y == null) return x == null ? 1 : -1; // Los nulos, al final.
      return (x < y ? -1 : 1) * signo;
    }
    return 0;
  });
}

export function dbEnMemoria() {
  const tablas = new Map<string, Guardada[]>();
  const abiertas = new Set<Transaccion>();
  const candados = new Map<string, object>();
  const opciones = { candados: true };
  let numero = 100_000;
  let orden = 0;
  const de = (t: Table) => {
    const n = getTableName(t);
    if (!tablas.has(n)) tablas.set(n, []);
    return tablas.get(n)!;
  };

  const porDefecto = (t: Table, valores: Fila): Fila => {
    const fila: Fila = {};
    for (const [k, c] of Object.entries(getTableColumns(t)) as [string, Column][]) {
      fila[k] = valores[k] !== undefined ? (esSql(valores[k]) ? new Date() : valores[k])
        : k === 'id' ? randomUUID()
          : k === 'numero' ? ++numero
            : k === 'orden' ? ++orden
              : c.hasDefault && c.default !== undefined && typeof c.default !== 'object' ? c.default
                : c.hasDefault && c.dataType === 'date' ? new Date() : null;
    }
    return fila;
  };

  function consulta(ejecutar: (q: Fila) => Promise<unknown>) {
    const q: Fila = { uniones: [], orden: [] };
    const c: Record<string, unknown> = { q };
    for (const m of ['from', 'where', 'values', 'set', 'limit', 'groupBy', 'offset']) c[m] = (x: unknown) => { q[m] = x; return c; };
    c.orderBy = (...x: unknown[]) => { q.orden = x; return c; };
    c.for = (modo: Modo, x?: { skipLocked?: boolean }) => { q.for = { modo, saltar: x?.skipLocked === true }; return c; };
    c.returning = (x?: unknown) => { q.returning = x ?? true; return c; };
    c.onConflictDoNothing = () => { q.sinConflicto = true; return c; };
    const unir = (izquierda: boolean) => (t: Table, en: SQL) => { (q.uniones as unknown[]).push([t, en, izquierda]); return c; };
    c.innerJoin = unir(false);
    c.leftJoin = unir(true);
    let hecha: Promise<unknown> | undefined;
    c.then = (ok: never, no: never) => (hecha ??= ejecutar(q)).then(ok, no);
    return c;
  }
  const devolver = (cual: unknown, t: Table, fila: Fila): Fila => (cual === true ? { ...fila }
    : Object.fromEntries(Object.entries(cual as Record<string, Column>).map(([k, c]) => [k, porColumna(t, fila)[c.name]])));

  function conexion(tx: Transaccion | null) {
    /** Lo que ve esta transacción: lo confirmado y lo suyo. */
    const version = (g: Guardada) => (g.cambiadaPor && g.cambiadaPor !== tx ? g.antes! : g.fila);
    const visibles = (t: Table) => de(t).filter((g) => g.de === null || g.de === tx);

    const buscar = (q: Fila): Encontrada[] => {
      const t = q.from as Table;
      let filas = visibles(t).map((g): Encontrada => ({ union: { [getTableName(t)]: porColumna(t, version(g)) }, g }));
      for (const [otra, en, izquierda] of q.uniones as [Table, SQL, boolean][]) {
        const cumple = predicado(en);
        filas = filas.flatMap((f) => {
          const pares = visibles(otra).map((g) => ({ union: { ...f.union, [getTableName(otra)]: porColumna(otra, version(g)) }, g: f.g }))
            .filter((x) => cumple(x.union));
          return pares.length || !izquierda ? pares : [f];
        });
      }
      const donde = filas.length ? predicado(q.where as SQL | undefined) : () => true;
      return ordenar(filas.filter((f) => donde(f.union)), q.orden as unknown[]);
    };

    const ocupada = (cosa: object, modo: Modo) =>
      [...abiertas].find((x) => x !== tx && x.bloqueos.get(cosa)?.some((otro) => CHOCA[modo].includes(otro)));
    const bloquear = async (cosa: object, modo: Modo) => {
      for (let otra = ocupada(cosa, modo); otra; otra = ocupada(cosa, modo)) await otra.fin;
      tx?.bloqueos.set(cosa, [...tx.bloqueos.get(cosa) ?? [], modo]);
    };
    /** Como PostgreSQL: en orden, y tras esperar un bloqueo se reevalúa esa fila. */
    const bloqueadas = async (q: Fila, { modo, saltar }: { modo: Modo; saltar: boolean }, limite: number): Promise<Encontrada[]> => {
      const listas: Encontrada[] = [];
      for (const { g } of buscar(q)) {
        if (listas.length >= limite) break;
        if (saltar && ocupada(g, modo)) continue;
        await bloquear(g, modo);
        const actual = buscar(q).find((f) => f.g === g);
        if (actual) listas.push(actual);
      }
      return listas;
    };

    const comoSubconsulta = (c: Record<string, unknown>) => Object.assign(c, { hay: (u: Union) => {
      const q = c.q as Fila;
      const t = q.from as Table;
      const cumple = predicado(q.where as SQL | undefined);
      return visibles(t).some((g) => cumple({ ...u, [getTableName(t)]: porColumna(t, version(g)) }));
    } });
    const select = (cols?: Record<string, unknown>) => comoSubconsulta(consulta(async (q) => {
      await turno();
      const limite = (q.limit as number | undefined) ?? Infinity;
      const filas = q.for ? await bloqueadas(q, q.for as { modo: Modo; saltar: boolean }, limite) : buscar(q);
      if (!cols) return filas.slice(0, limite).map((f) => ({ ...version(f.g) }));
      const [[k, primera]] = Object.entries(cols) as [[string, unknown]];
      if (!is(primera, Column) && dialecto.sqlToQuery(primera as SQL).sql === 'count(*)') return [{ [k]: filas.length }];
      if (q.groupBy) {
        const grupos = Map.groupBy(filas, (f) => valorDe(q.groupBy, f.union));
        return [...grupos.values()].map((g) => Object.fromEntries(Object.entries(cols).map(([n, c]) => [n, is(c, Column) ? valorDe(c, g[0]!.union) : g.length])));
      }
      return filas.slice(0, limite).map((f) => Object.fromEntries(Object.entries(cols).map(([n, c]) => [n, valorDe(c, f.union)])));
    }));

    const insert = (t: Table) => consulta(async (q) => {
      await turno();
      const nuevas: Fila[] = [];
      for (const v of [q.values].flat() as Fila[]) {
        const fila = porDefecto(t, v);
        const choque = () => (UNICAS[getTableName(t)] ?? []).flatMap(({ claves, donde }) => (donde && !donde(fila) ? [] : de(t).filter((g) =>
          (!donde || donde(g.fila)) && claves.every((k) => fila[k] !== null && g.fila[k] === fila[k]))))[0];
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
      return q.returning ? nuevas.map((f) => devolver(q.returning, t, f)) : [];
    });

    const update = (t: Table) => consulta(async (q) => {
      await turno();
      const cambiadas: Fila[] = [];
      for (const { union, g } of await bloqueadas({ ...q, from: t }, { modo: 'no key update', saltar: false }, Infinity)) {
        const cambios = Object.fromEntries(Object.entries(q.set as Fila).filter(([, v]) => v !== undefined).map(([k, v]) => {
          if (!esSql(v)) return [k, v];
          const r = expresion(v)(union);
          return [k, dialecto.sqlToQuery(v).sql.includes('now()') ? new Date(r as number) : r];
        }));
        const antes = { ...g.fila };
        if (tx && !g.cambiadaPor) Object.assign(g, { antes, cambiadaPor: tx });
        Object.assign(g.fila, cambios);
        tx?.deshacer.push(() => { Object.assign(g.fila, antes); });
        cambiadas.push(g.fila);
      }
      return q.returning ? cambiadas.map((f) => devolver(q.returning, t, f)) : [];
    });

    /** Solo `SELECT pg_advisory_xact_lock(...)`: dura hasta el final de la transacción. */
    const execute = async (e: SQL) => {
      await turno();
      const { sql } = dialecto.sqlToQuery(e);
      if (!tx || !/^SELECT pg_advisory_xact_lock\(.+\)$/.test(sql)) throw new Error(`db-en-memoria no ejecuta: ${sql}`);
      if (!opciones.candados) return;
      if (!candados.has(sql)) candados.set(sql, {});
      await bloquear(candados.get(sql)!, 'update');
    };
    return { select, insert, update, execute };
  }

  async function transaction<T>(hacer: (tx: unknown) => Promise<T>): Promise<T> {
    let terminar!: () => void;
    const tx: Transaccion = { deshacer: [], bloqueos: new Map(), fin: new Promise<void>((r) => { terminar = r; }), terminar: () => terminar() };
    abiertas.add(tx);
    try {
      const r = await hacer(conexion(tx));
      await turno();
      for (const g of [...tablas.values()].flat()) if (g.de === tx) g.de = null;
      return r;
    } catch (e) {
      for (const d of tx.deshacer.reverse()) d();
      throw e;
    } finally {
      for (const g of [...tablas.values()].flat()) if (g.cambiadaPor === tx) { delete g.antes; delete g.cambiadaPor; }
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
    vaciar: () => { tablas.clear(); numero = 100_000; opciones.candados = true; },
    /** `candados: false` anula `pg_advisory_xact_lock`, para probar lo que protege solo el bloqueo de fila. */
    opciones,
  };
}
