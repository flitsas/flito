// Comprobantes universales — Bug #15217: dos recibos de la misma placa y concepto los decide una persona. Mientras haya otro
// PENDIENTE igual, el reintento y el script del acumulado no aplican ninguno; al descartar uno, el otro vuelve a poder.
//
// «Igual» = mismo concepto y mismo trámite, o misma placa, ID FLIT o VIN. Se compara con las columnas guardadas y con las
// llaves del trámite al que apunta: así se encuentran un recibo leído por placa y otro leído por ID FLIT.
// Cuenta cualquier pendiente (también el acumulado y lo desaplicado) salvo el que se leyó como «no es un pago».

import { and, eq, ne, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { db } from '../../db/client.js';
import { flitoComprobantes, flitoTramites, vehicles } from '../../db/schema.js';
import type { ResultadoCruce } from './flito-comprobantes.cruce.js';
import { normalizarPlaca } from './flito-comprobantes.evidencia.js';
import type { columnasDeLectura } from './flito-comprobantes.service.js';

/** Código de esta razón en el informe del acumulado. */
export const RAZON_OTRO_RECIBO = 'otro_recibo_igual';

const C = flitoComprobantes;

/** La misma normalización que `normalizarPlaca`: solo letras y dígitos, en mayúsculas; vacío no iguala a nada. */
const enSql = (columna: AnyPgColumn): SQL => sql`nullif(upper(regexp_replace(${columna}, '[^A-Za-z0-9]', '', 'g')), '')`;

/** Un pendiente que puede ser «el otro». */
const ES_RECIBO_PENDIENTE = sql`${C.estado} = 'pendiente' and ${C.esPago} is distinct from false`;

export interface LlavesRecibo { id: string; concepto: string | null; tramiteId: string | null; placas: string[]; idFlits: string[]; vins: string[] }

/** Las llaves de un recibo recién decidido: lo leído y, si se fijó un trámite, las de ese trámite. */
export function llavesDeRecibo(id: string, leido: ReturnType<typeof columnasDeLectura>, cruce: ResultadoCruce | null): LlavesRecibo {
  const destino = leido.tramiteId ? cruce?.candidatos.find((c) => c.tramiteId === leido.tramiteId) : undefined;
  const distintas = (...v: (string | null | undefined)[]): string[] => [...new Set(v.map(normalizarPlaca).filter((x): x is string => x !== null))];
  return {
    id, concepto: leido.concepto, tramiteId: leido.tramiteId,
    placas: distintas(leido.placaLeida, destino?.placa), idFlits: distintas(leido.idFlitLeido, destino?.idFlit), vins: distintas(leido.vinLeido, destino?.vin),
  };
}

/** ¿Hay otro recibo igual? Se pregunta justo antes de aplicar, con lo que se acaba de decidir. */
export async function hayOtroRecibo(r: LlavesRecibo): Promise<boolean> {
  const destinos = [
    ...(r.tramiteId ? [eq(C.tramiteId, r.tramiteId)] : []),
    ...r.placas.map((v) => sql`${enSql(C.placaLeida)} = ${v}`), ...r.idFlits.map((v) => sql`${enSql(C.idFlitLeido)} = ${v}`),
    ...r.vins.map((v) => sql`${enSql(C.vinLeido)} = ${v}`),
  ];
  if (!r.concepto || destinos.length === 0) return false;
  const filas = await db.select({ id: C.id }).from(C).where(and(ES_RECIBO_PENDIENTE, eq(C.concepto, r.concepto), ne(C.id, r.id), or(...destinos))).limit(1);
  return filas.length > 0;
}

/**
 * Cuáles de esos comprobantes tienen otro igual, para la pantalla. Por conjuntos (una fila por llave y unión por igualdad):
 * con un EXISTS por fila del listado, una página de 200 tardaba más de medio segundo.
 */
export async function conOtroRecibo(ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const llaves = sql`select ${C.id} as id, ${C.concepto} as concepto, k.llave from ${C}
    left join ${flitoTramites} on ${flitoTramites.id} = ${C.tramiteId} left join ${vehicles} on ${vehicles.id} = ${flitoTramites.vehiculoId}
    cross join lateral (values ('tramite ' || ${C.tramiteId}), ('placa ' || ${enSql(C.placaLeida)}), ('placa ' || ${enSql(vehicles.plate)}),
      ('idflit ' || ${enSql(C.idFlitLeido)}), ('idflit ' || ${enSql(flitoTramites.idFlit)}), ('vin ' || ${enSql(C.vinLeido)}), ('vin ' || ${enSql(vehicles.vin)})) as k(llave)
    where ${ES_RECIBO_PENDIENTE} and ${C.concepto} is not null and k.llave is not null`;
  const filas = await db.select({ id: sql<string>`x.id` }).from(sql`(with recibos as materialized (${llaves})
    select distinct uno.id from recibos uno join recibos otro on otro.concepto = uno.concepto and otro.llave = uno.llave and otro.id <> uno.id
    where uno.id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})) as x`);
  return new Set(filas.map((f) => f.id));
}
