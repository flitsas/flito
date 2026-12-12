// Épica #14911 (ADR-0061) — `GET /api/flito/clientes-360/clientes`: la lista del selector con el resumen de las 7 alertas
// de cada cliente, SIN N+1. Diseño: docs/diseno/epica-14911-clientes-360-informes.md §2.5 (RN-C360-R1..R6).
//
//   R1  Clientes: UNA consulta a `clients` (no borrados) con su cabeza de concesión. La cabeza se resuelve con los MISMOS
//       predicados que `companiasDeConcesion` (hija `vinculado` de un padre `CONCESION` sin padre y no borrado), para que
//       el plegado de R4 cuadre con el alcance de la ficha. La lista muestra solo los activos; las hijas inactivas (no
//       borradas) siguen sumando en su cabeza, igual que en `companiasDeConcesion`.
//   R2  Con datos: UNA consulta (`EXISTS` en trámites, SOAT, impuestos y derechos por compañía; la RN-10 del motor en lote).
//   R3  Alertas por compañía en una sola pasada: contexto del motor con alcance `publico_companias` = las compañías con
//       datos, el rango por defecto (`resolverRangoCliente({}, hoy)`) y los mismos umbrales. Por alerta,
//       `contarPorDimension(conjunto, 'compania')`; en las 5 con «crítico», la misma con el segmento `severidad = critico`;
//       y `en_curso` por compañía para «en curso hoy». 13 consultas, sin importar cuántos clientes haya.
//   R4  Plegado por concesión en memoria: cabeza = ella + sus hijas; hija o independiente = sola (aditivo: cada fila de
//       los conjuntos tiene una sola `compania_id`).
//   R5  Severidad y salud con `severidadAlerta` / `saludDe` del motor (las mismas de la ficha).
//   R6  Caché Redis 60 s de las cuentas POR COMPAÑÍA (no del plegado: un cambio de jerarquía aplica de inmediato), solo
//       si todo salió bien. Sin Redis se calcula igual (RN-TOR-M8).
//   Aislamiento: si falla el motor, `resumen = { estado: 'error' }` y la lista de clientes llega igual. Si falla R1 → 503.
//   Logs: solo el nombre de la operación y el motivo; nunca nombres de clientes.
import {
  ALERTAS_TORRE_CLIENTE, CATALOGO_ORIGENES_TORRE_CLIENTE,
  type BloqueTorreCliente, type ClaveAlertaTorreCliente, type ClienteLista360, type ClienteRef360, type ListaClientes360,
  type MotivoErrorBloqueTorreCliente, type ResumenAlertasCliente360,
} from '@operaciones/shared-types';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../db/client.js';
import { clients, flitoCompaniaFlit2, flitoDerechosTramite, flitoImpuestos, flitoSoat, flitoTramites } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { contarPorDimension } from '../flito-torre/flito-torre.conjuntos.js';
import { claveCache, enTorre, guardarCache, leerCache, type Ejecutor } from '../flito-torre/flito-torre.metricas.service.js';
import { valoresUmbrales } from '../flito-torre/flito-torre.umbrales.service.js';
import { CON_CRITICO, saludDe, severidadAlerta } from '../flito-torre-cliente/flito-torre-cliente.bloques.js';
import { ALERTAS_DEF, OPCIONES_TABLERO, ORIGENES_INTERNOS, segmentosDe } from '../flito-torre-cliente/flito-torre-cliente.origenes.js';
import { TIEMPO_BLOQUE_MS, contextoPublico, resolverRangoCliente } from '../flito-torre-cliente/flito-torre-cliente.tablero.service.js';
import { Clientes360NoDisponibleError } from './flito-clientes-360.errors.js';

const log = loggerFor('flito-clientes-360');

/** Una fila de R1: el cliente y la cabeza de su concesión (`null` si es cabeza, independiente o hija de otra cosa). */
export interface FilaCliente360 {
  id: number;
  nombre: string;
  activo: boolean;
  cabezaId: number | null;
  cabezaNombre: string | null;
}

/** Las cuentas del motor POR COMPAÑÍA (claves = `String(compania_id)`). Es lo que se guarda en Redis (R6). */
export interface CuentasPorCompania {
  conDatos: number[];
  valor: Record<ClaveAlertaTorreCliente, Record<string, number>>;
  criticos: Partial<Record<ClaveAlertaTorreCliente, Record<string, number>>>;
  enCurso: Record<string, number>;
}

const fc = alias(flitoCompaniaFlit2, 'c360_fc');     // espejo de la compañía
const pfc = alias(flitoCompaniaFlit2, 'c360_pfc');   // espejo de su padre
const padre = alias(clients, 'c360_padre');          // clients del padre (no borrado)

/**
 * Acceso a datos de R1 y R2. Objeto (no funciones sueltas) para que los tests lo sustituyan con `vi.spyOn`.
 * Solo ids y nombres de `clients`: ni documento ni NIT.
 */
export const repoClientes360 = {
  /** R1. Con `clienteId`, solo ese cliente (la ficha). Mismos predicados de cabeza que `companiasDeConcesion`. */
  async filas(clienteId?: number): Promise<FilaCliente360[]> {
    const esHijaDeCabeza = sql`(${fc.estadoVinculo} = ${'vinculado'} and ${padre.id} is not null and ${padre.id} <> ${clients.id}
      and ${pfc.padreClienteId} is null and ${pfc.parentTenantId} is null and upper(trim(${pfc.tipo})) = ${'CONCESION'})`;
    return db
      .select({
        id: clients.id, nombre: clients.name, activo: clients.active,
        cabezaId: sql<number | null>`case when ${esHijaDeCabeza} then ${padre.id} end`,
        cabezaNombre: sql<string | null>`case when ${esHijaDeCabeza} then ${padre.name} end`,
      })
      .from(clients)
      .leftJoin(fc, eq(fc.clienteId, clients.id))
      .leftJoin(padre, and(eq(padre.id, fc.padreClienteId), isNull(padre.deletedAt)))
      .leftJoin(pfc, eq(pfc.clienteId, fc.padreClienteId))
      .where(and(isNull(clients.deletedAt), clienteId === undefined ? undefined : eq(clients.id, clienteId)))
      .orderBy(asc(clients.name), asc(clients.id));
  },

  /** R2. Las compañías de `ids` con al menos un trámite, SOAT, impuesto o derecho (la RN-10 del motor, en lote). */
  async conDatos(q: Ejecutor, ids: readonly number[]): Promise<number[]> {
    if (!ids.length) return [];
    const lista = sql.join(ids.map((id) => sql`${id}`), sql`, `);
    const existe = (tabla: typeof flitoTramites | typeof flitoSoat | typeof flitoImpuestos | typeof flitoDerechosTramite) =>
      sql`exists (select 1 from ${tabla} where ${tabla.companiaId} = x.id)`;
    const filas = await q<{ id: number }>(sql`select x.id from unnest(array[${lista}]::int[]) as x(id)
      where ${existe(flitoTramites)} or ${existe(flitoSoat)} or ${existe(flitoImpuestos)} or ${existe(flitoDerechosTramite)}`);
    return filas.map((f) => Number(f.id));
  },
};

/** R4. El alcance de cada cliente: la cabeza con sus hijas (por nombre, como `companiasDeConcesion`); el resto, solo. */
export function plegarPorConcesion(filas: readonly FilaCliente360[]): Map<number, number[]> {
  const hijas = new Map<number, number[]>();
  for (const f of filas) if (f.cabezaId != null) hijas.set(f.cabezaId, [...(hijas.get(f.cabezaId) ?? []), f.id]);
  return new Map(filas.map((f) => [f.id, [f.id, ...(hijas.get(f.id) ?? [])]]));
}

/** R3. Las 13 consultas del motor sobre las compañías con datos. */
async function cuentasDelMotor(q: Ejecutor, ids: readonly number[], hoy: string): Promise<CuentasPorCompania> {
  const conDatos = await repoClientes360.conDatos(q, ids);
  const vacio = Object.fromEntries(ALERTAS_TORRE_CLIENTE.map((c) => [c, {}])) as CuentasPorCompania['valor'];
  const cuentas: CuentasPorCompania = { conDatos, valor: vacio, criticos: {}, enCurso: {} };
  if (!conDatos.length) return cuentas;

  const ctx = contextoPublico({ clienteId: 0, esCabeza: false, companias: conDatos.map((id) => ({ id, nombre: '' })) },
    resolverRangoCliente({}, hoy), hoy);
  const u = await valoresUmbrales();
  const aObjeto = (m: Map<string | null, number>): Record<string, number> =>
    Object.fromEntries([...m].filter((x): x is [string, number] => x[0] != null));
  const porCompania = async (origen: keyof typeof ORIGENES_INTERNOS, critico = false) => aObjeto(await contarPorDimension(
    q, ctx, u, ORIGENES_INTERNOS[origen].conjunto, 'compania', OPCIONES_TABLERO[CATALOGO_ORIGENES_TORRE_CLIENTE[origen].modo],
    critico ? segmentosDe({ dimension: 'severidad', valor: 'critico' }) : [],
  ));
  for (const clave of ALERTAS_TORRE_CLIENTE) {
    const origen = ALERTAS_DEF[clave].origen;
    cuentas.valor[clave] = await porCompania(origen);
    if (CON_CRITICO.has(clave)) cuentas.criticos[clave] = await porCompania(origen, true);
  }
  cuentas.enCurso = await porCompania('en_curso');
  return cuentas;
}

/** R4 + R5: el resumen de un cliente sumando las cuentas de las compañías de su alcance. */
export function resumirCliente(alcance: readonly number[], c: CuentasPorCompania): ResumenAlertasCliente360 {
  const suma = (m: Record<string, number> | undefined) => alcance.reduce((a, id) => a + (m?.[String(id)] ?? 0), 0);
  const porClave = {} as Record<ClaveAlertaTorreCliente, number>;
  const severidades = ALERTAS_TORRE_CLIENTE.map((clave) => {
    porClave[clave] = suma(c.valor[clave]);
    return { clave, criticos: suma(c.criticos[clave]), severidad: severidadAlerta(porClave[clave], suma(c.criticos[clave])) };
  });
  const conDatos = new Set(c.conDatos);
  return {
    salud: alcance.some((id) => conDatos.has(id)) ? saludDe(severidades) : 'sin_datos',
    total: Object.values(porClave).reduce((a, b) => a + b, 0),
    criticas: severidades.reduce((a, s) => a + s.criticos, 0),
    porClave,
    enCursoHoy: suma(c.enCurso),
  };
}

/** Orden del selector (§2.5): `criticas` ↓ → `total` ↓ → nombre. Sin resumen, por nombre. */
export function ordenarClientes360(clientes: readonly ClienteLista360[], resumen?: Record<number, ResumenAlertasCliente360>): ClienteLista360[] {
  const porNombre = (a: ClienteLista360, b: ClienteLista360) => a.nombre.localeCompare(b.nombre, 'es') || a.id - b.id;
  if (!resumen) return [...clientes].sort(porNombre);
  return [...clientes].sort((a, b) => {
    const ra = resumen[a.id];
    const rb = resumen[b.id];
    return (rb?.criticas ?? 0) - (ra?.criticas ?? 0) || (rb?.total ?? 0) - (ra?.total ?? 0) || porNombre(a, b);
  });
}

class TiempoAgotadoError extends Error {}

/** El motor con su tope de tiempo (además del `statement_timeout` de cada consulta), como un bloque del tablero. */
async function conTope<T>(trabajo: Promise<T>): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const tope = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new TiempoAgotadoError()), TIEMPO_BLOQUE_MS);
    temporizador.unref?.();
  });
  try {
    return await Promise.race([trabajo, tope]);
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }
}

/** R3 + R6: las cuentas por compañía, de Redis si están (60 s) o del motor. */
async function cuentas(ids: readonly number[], hoy: string): Promise<CuentasPorCompania> {
  const rango = resolverRangoCliente({}, hoy);
  const clave = claveCache('clientes-360-resumen', hoy, rango, [...ids].sort((a, b) => a - b));
  const cacheado = await leerCache<CuentasPorCompania>(clave);
  if (cacheado) return cacheado;
  const calculadas = await conTope(enTorre((q) => cuentasDelMotor(q, ids, hoy)));
  await guardarCache(clave, calculadas);
  return calculadas;
}

/**
 * R1 sin alertas ni motor (Épica #14911, PR b): los clientes activos no borrados, por nombre, solo id y nombre. La usa
 * `GET /api/flito/informes/clientes` (quien usa Informes puede no tener `clientes_360.ver`). Mismo error que la lista.
 */
export async function listarClientesBase(): Promise<ClienteRef360[]> {
  let filas: FilaCliente360[];
  try {
    filas = await repoClientes360.filas();
  } catch (e) {
    log.error({ op: 'listar-clientes-base', err: e instanceof Error ? e.name : undefined }, 'no se pudo leer la lista de clientes');
    throw new Clientes360NoDisponibleError({ cause: e });
  }
  return filas.filter((f) => f.activo).map((f) => ({ id: f.id, nombre: f.nombre }));
}

/** `GET /clientes`. */
export async function listarClientes360(hoy: string): Promise<ListaClientes360> {
  let filas: FilaCliente360[];
  try {
    filas = await repoClientes360.filas();
  } catch (e) {
    log.error({ op: 'listar-clientes-360', err: e instanceof Error ? e.name : undefined }, 'no se pudo leer la lista de clientes');
    throw new Clientes360NoDisponibleError({ cause: e });
  }
  const alcances = plegarPorConcesion(filas);
  const clientes: ClienteLista360[] = filas.filter((f) => f.activo).map((f) => ({
    id: f.id, nombre: f.nombre, activo: f.activo, esCabeza: (alcances.get(f.id)?.length ?? 1) > 1,
    padre: f.cabezaId != null && f.cabezaNombre != null ? { id: f.cabezaId, nombre: f.cabezaNombre } : null,
  }));

  let resumen: BloqueTorreCliente<Record<number, ResumenAlertasCliente360>>;
  try {
    const c = await cuentas(filas.map((f) => f.id), hoy);
    resumen = { estado: 'ok', datos: Object.fromEntries(clientes.map((x) => [x.id, resumirCliente(alcances.get(x.id) ?? [x.id], c)])) };
  } catch (e) {
    const codigo = (e as { code?: string }).code;
    const motivo: MotivoErrorBloqueTorreCliente = e instanceof TiempoAgotadoError || codigo === 'TORRE_TIEMPO_AGOTADO' ? 'tiempo_agotado' : 'no_disponible';
    log.warn({ op: 'resumen-clientes-360', motivo, err: e instanceof Error ? e.name : undefined }, 'resumen de alertas de Cliente 360 con error');
    resumen = { estado: 'error', motivo };
  }

  const rango = resolverRangoCliente({}, hoy);
  return {
    hoy, rango: { desde: rango.desde, hasta: rango.hasta }, generadoEn: new Date().toISOString(),
    clientes: ordenarClientes360(clientes, resumen.estado === 'ok' ? resumen.datos : undefined),
    resumen,
  };
}
