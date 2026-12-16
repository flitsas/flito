// FLITO torre de control por cliente — COMPOSICIÓN del tablero público (`POST /api/public/torre-cliente/consultar`).
// Épica #14682, ADR-0058. Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.2 (con las decisiones del CF de B2).
//
//   RN-2   Enlace inactivo o cliente desactivado → `{ estado: 'inactiva', cliente: { nombre } }`: ninguna cifra.
//   RN-3   El alcance es `publico_companias` con las compañías que resuelve el SERVIDOR (`companiasDeConcesion`): la
//          cabeza ve sus hijas, una hija se ve sola. El visitante no manda compañías ni filtros (Zod `.strict()`).
//   RN-10  `sin_datos` = la concesión no tiene NINGÚN trámite, SOAT, impuesto ni derecho de tránsito, sin mirar el rango
//          (un `EXISTS` por tabla con el alcance). Con datos pero nada en el rango → `activa` con los bloques vacíos.
//   RN-11  Cada bloque va en su sobre `ok | error`, con su propia transacción (`statement_timeout` 15 s) y un tope de
//          tiempo propio: si uno falla, los demás siguen y nunca se inventa un total. Si fallan TODOS → 503.
//   Caché  60 s (`claveCache` con compañías + rango + hoy), y SOLO si todos los bloques salieron bien.
//   Logs   Nunca el body ni el token: solo el nombre del bloque y el motivo.
import type {
  BloqueTorreCliente, BloquesTorreCliente, ClienteTorreCliente, MotivoErrorBloqueTorreCliente, RangoFechasTorreCliente,
  RespuestaTorreCliente,
} from '@operaciones/shared-types';
import { sql, type AnyColumn } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { db } from '../../db/client.js';
import { flitoDerechosTramite, flitoImpuestos, flitoSoat, flitoTramites } from '../../db/schema.js';
import { condicionPorCompania } from '../../shared/alcance-filas.js';
import { loggerFor } from '../../shared/logger.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { exigirTopesRango, periodoAnterior, type RangoResuelto } from '../flito-torre/flito-torre.filtro.js';
import { claveCache, enTorre, guardarCache, leerCache, type Ejecutor } from '../flito-torre/flito-torre.metricas.service.js';
import type { ContextoTablero } from '../flito-torre/flito-torre.tablero-comun.js';
import { valoresUmbrales } from '../flito-torre/flito-torre.umbrales.service.js';
import { agrupacionDe, calculosBloque, type AlcancePublico, type EntornoTablero, type NombreBloque } from './flito-torre-cliente.bloques.js';

const log = loggerFor('flito-torre-cliente');

/** Tope de tiempo de un bloque (además del `statement_timeout` de cada consulta). */
export const TIEMPO_BLOQUE_MS = 15_000;
/** Bloques que se calculan a la vez: cada uno ocupa una conexión del pool mientras dura. */
const BLOQUES_A_LA_VEZ = 3;

/** 503: falló el lookup o fallaron todos los bloques. */
export class TorreClienteNoDisponibleError extends Error {
  readonly status = 503;
  constructor() {
    super('torre del cliente no disponible');
    this.name = 'TorreClienteNoDisponibleError';
  }
}

class BloqueTiempoAgotadoError extends Error {}

/** 400: `desde` posterior a `hasta`. */
export class RangoClienteInvalidoError extends Error {
  readonly status = 400;
  constructor() {
    super('La fecha inicial no puede ser posterior a la final.');
    this.name = 'RangoClienteInvalidoError';
  }
}

/**
 * Rango de la torre del cliente (vista pública, Excel y descarga del Administrador): mes en curso de Bogotá por
 * defecto; `hasta` se recorta a hoy; `desde ≤ hasta`; tope de 24 meses (`RangoTorreExcedidoError`, RN-TOR-F3).
 */
export function resolverRangoCliente(b: { desde?: string; hasta?: string }, hoy: string): RangoResuelto {
  const desde = b.desde ?? `${hoy.slice(0, 7)}-01`;
  const hasta = b.hasta && b.hasta < hoy ? b.hasta : hoy;
  if (desde > hasta) throw new RangoClienteInvalidoError();
  const r = { desde, hasta };
  exigirTopesRango(r);
  return r;
}

/** El alcance del motor para la vista pública. Solo este módulo construye `publico_companias` (ADR-0058 C1). */
export const alcancePublico = (alc: AlcancePublico): AlcanceResuelto =>
  ({ enlace: 'publico_companias', companiaIds: alc.companias.map((c) => c.id) });

/** Contexto del motor: sin filtros de barra, sin dinero y sin funciones (diseño §11.2). */
export function contextoPublico(alc: AlcancePublico, rango: RangoResuelto, hoy: string): ContextoTablero {
  return {
    filtro: { rango: { desde: rango.desde, hasta: rango.hasta } }, alcance: alcancePublico(alc), dinero: false, hoy,
    funciones: new Set<string>(),
  };
}

/**
 * Acceso a datos del RN-10. Objeto (no funciones sueltas) para que los tests lo sustituyan con `vi.spyOn`. Es una
 * comprobación de existencia, no una cifra: no hay `count(*)` aquí.
 */
export const repoTorreCliente = {
  async tieneDatos(alcance: AlcanceResuelto): Promise<boolean> {
    const tablas: [PgTable, AnyColumn][] = [
      [flitoTramites, flitoTramites.companiaId], [flitoSoat, flitoSoat.companiaId],
      [flitoImpuestos, flitoImpuestos.companiaId], [flitoDerechosTramite, flitoDerechosTramite.companiaId],
    ];
    for (const [tabla, col] of tablas) {
      const cond = condicionPorCompania(col, alcance) ?? sql`false`;
      const filas = await db.execute(sql`SELECT 1 FROM ${tabla} WHERE ${cond} LIMIT 1`);
      if ((filas as unknown as unknown[]).length > 0) return true;
    }
    return false;
  },
};

async function bloque<T>(nombre: NombreBloque, calcular: (q: Ejecutor) => Promise<T>): Promise<BloqueTorreCliente<T>> {
  let temporizador: NodeJS.Timeout | undefined;
  const tope = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new BloqueTiempoAgotadoError()), TIEMPO_BLOQUE_MS);
    temporizador.unref?.();
  });
  try {
    return { estado: 'ok', datos: await Promise.race([enTorre(calcular), tope]) };
  } catch (e) {
    const codigo = (e as { code?: string }).code;
    const motivo: MotivoErrorBloqueTorreCliente = e instanceof BloqueTiempoAgotadoError || codigo === 'TORRE_TIEMPO_AGOTADO'
      ? 'tiempo_agotado' : 'no_disponible';
    log.warn({ bloque: nombre, motivo, err: e instanceof Error ? e.name : undefined }, 'bloque de la torre del cliente con error');
    return { estado: 'error', motivo };
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }
}

/** Corre las tareas de a `limite` a la vez, conservando el orden del resultado. */
async function enTandas<T>(tareas: readonly (() => Promise<T>)[], limite: number): Promise<T[]> {
  const salida: T[] = new Array(tareas.length);
  let siguiente = 0;
  const trabajador = async () => {
    while (siguiente < tareas.length) {
      const i = siguiente++;
      salida[i] = await tareas[i]!();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, tareas.length) }, trabajador));
  return salida;
}

const ORDEN_BLOQUES = [
  'alertas', 'indicadores', 'tendencia', 'avance', 'antiguedad', 'porOrganismo', 'porGestor', 'porEstado', 'porTipo',
  'porCompania', 'soat', 'impuestos', 'derechos',
] as const satisfies readonly NombreBloque[];

export interface ConsultaTableroCliente {
  /** Nombre del cliente (de `clients`). */
  nombre: string;
  alc: AlcancePublico;
  rango: RangoResuelto;
  hoy: string;
}

/** `estado: 'activa' | 'sin_datos'` del tablero del cliente (la ruta resuelve antes el 404 y la `inactiva`). */
export async function consultarTableroCliente(c: ConsultaTableroCliente): Promise<RespuestaTorreCliente> {
  const { alc, rango, hoy } = c;
  const cliente: ClienteTorreCliente = {
    nombre: c.nombre, esCabeza: alc.esCabeza, companias: alc.esCabeza ? alc.companias.map((x) => x.nombre) : [],
  };
  const rangoDto: RangoFechasTorreCliente = { desde: rango.desde, hasta: rango.hasta };
  if (!(await repoTorreCliente.tieneDatos(alcancePublico(alc)))) return { estado: 'sin_datos', cliente, rango: rangoDto, hoy };

  const clave = claveCache('tablero-cliente', alc.companias.map((x) => x.id), alc.esCabeza, rango, hoy);
  const cacheado = await leerCache<RespuestaTorreCliente>(clave);
  if (cacheado) return cacheado;

  const anterior = periodoAnterior(rango);
  const e: EntornoTablero = {
    alc, u: await valoresUmbrales(), rango, hoy, agrupacion: agrupacionDe(rango),
    ctx: contextoPublico(alc, rango, hoy), ctxAnterior: contextoPublico(alc, anterior, hoy),
    ctxHoy: contextoPublico(alc, { desde: hoy, hasta: hoy }, hoy),
  };
  const nombres = ORDEN_BLOQUES.filter((n) => n !== 'porCompania' || alc.esCabeza);
  const resultados = await enTandas(
    nombres.map((n) => () => bloque(n, (q) => (calculosBloque[n] as (q: Ejecutor, e: EntornoTablero) => Promise<unknown>)(q, e))),
    BLOQUES_A_LA_VEZ,
  );
  if (resultados.every((r) => r.estado === 'error')) throw new TorreClienteNoDisponibleError();
  const porNombre = new Map<string, BloqueTorreCliente<unknown>>(nombres.map((n, i) => [n, resultados[i]!]));
  const bloques = Object.fromEntries(ORDEN_BLOQUES.map((n) => [n, porNombre.get(n) ?? null])) as unknown as BloquesTorreCliente;

  const respuesta: RespuestaTorreCliente = {
    estado: 'activa', cliente, rango: rangoDto, periodoAnterior: anterior, hoy, generadoEn: new Date().toISOString(), bloques,
  };
  if (resultados.every((r) => r.estado === 'ok')) await guardarCache(clave, respuesta);
  return respuesta;
}
