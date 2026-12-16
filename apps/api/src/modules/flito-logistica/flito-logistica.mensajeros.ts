// HU #14347 (Feature #14326, ADR-0039 §6.2, R14) — quién puede llevar un despacho. Una sola regla para listar y para
// exigir, en servidor: `POST /traslados`, `/traslados/:id/despachar`, `/actas/:id/despachar` y `mensajerosAsignables`.
//
// Mensajero = usuario activo que tiene `logistica.actas.entregar` y no tiene `operar_ajenas`, leído de sus funciones
// efectivas. Es de FLITO si su rol tiene enlace `ninguno`; es del proveedor P si tiene enlace `proveedor` y su
// `flito_proveedor_id` es P.
//   · Alcance de proveedor: solo los suyos.
//   · Operaciones: los de FLITO y los del proveedor dueño del acta (R13).
//   · Otro enlace, o sin resolver: ninguno. Falla cerrado. D7 (David Chica, 2026-11-06): `/actas/:id/despachar` rechaza a la compañía.
//
// Épica #15021 (diseño §3.6.1): la OT de recogida usa la MISMA regla (`candidatos` + `esAsignable`) y suma una: el
// mensajero es del proveedor de la OT. Los de FLITO no tienen proveedor, así que no toman OT de recogida (regla de las
// 17:40); R13 (despachar actas con los de FLITO) no cambia.
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { DocumentoConflictoProveedor, MensajeroDeActa } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoProveedores, permisosRoles, users } from '../../db/schema.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { usuariosConFuncion } from '../../shared/permisos-efectivos.js';
import { LogisticaError, type DbOrTx } from './flito-logistica.base.js';

const FUNCION_ENTREGAR = 'logistica.actas.entregar';
export const FUNCION_OPERAR_AJENAS = 'logistica.actas.operar_ajenas';

export class MensajeroNoAsignableError extends LogisticaError {
  constructor() { super('El mensajero seleccionado no se puede asignar a este despacho', 422, undefined, 'MENSAJERO_NO_ASIGNABLE'); }
}

interface FilaMensajero { id: number; nombre: string; tipoEnlace: string; proveedorId: string | null }

/**
 * La regla. `proveedorDelActa`: `undefined` = sin acta a la vista (el listado de facetas, que trae a los de todos los
 * proveedores con su `proveedorId` para que la pantalla filtre por el dueño de cada acta); `null` = acta sin dueño.
 */
function esAsignable(m: FilaMensajero, alcance: AlcanceResuelto, proveedorDelActa: string | null | undefined): boolean {
  const delProveedor = m.tipoEnlace === 'proveedor' && m.proveedorId !== null;
  if (alcance.enlace === 'proveedor') return alcance.proveedorId !== null && delProveedor && m.proveedorId === alcance.proveedorId;
  if (alcance.enlace !== 'ninguno') return false;
  if (m.tipoEnlace === 'ninguno') return true;
  return delProveedor && (proveedorDelActa === undefined || m.proveedorId === proveedorDelActa);
}

async function candidatos(exec: DbOrTx, solo?: number | readonly number[]): Promise<FilaMensajero[]> {
  const ids = await usuariosConFuncion(FUNCION_ENTREGAR, { sin: FUNCION_OPERAR_AJENAS });
  const pedidos = solo === undefined ? null : new Set(typeof solo === 'number' ? [solo] : solo);
  const elegidos = pedidos === null ? ids : ids.filter((id) => pedidos.has(id));
  if (elegidos.length === 0) return [];
  return exec.select({ id: users.id, nombre: users.name, tipoEnlace: permisosRoles.tipoEnlace, proveedorId: users.flitoProveedorId })
    .from(users).innerJoin(permisosRoles, eq(permisosRoles.codigo, users.role))
    .where(and(inArray(users.id, elegidos), eq(users.active, true), isNull(users.deletedAt)));
}

export interface MensajeroAsignable { id: number; nombre: string; proveedorId: string | null }

/** Los mensajeros que este alcance puede elegir. Con `proveedorDelActa`, los de esa acta; sin él, ver `esAsignable`. */
export async function mensajerosAsignables(alcance: AlcanceResuelto, proveedorDelActa?: string | null): Promise<MensajeroAsignable[]> {
  return (await candidatos(db)).filter((m) => esAsignable(m, alcance, proveedorDelActa))
    .map(({ id, nombre, proveedorId }) => ({ id, nombre, proveedorId: proveedorId ?? null }));
}

/**
 * A quién se puede despachar un acta (R1, HU #14351, AC8 y AC9). Al proveedor, solo `id` y `nombre`. A Operaciones, los de
 * FLITO y los del proveedor dueño de ESA acta, con `grupo` y, en los del proveedor, `proveedorNombre`.
 */
export async function mensajerosParaActa(alcance: AlcanceResuelto, proveedorDelActa: string | null): Promise<MensajeroDeActa[]> {
  const lista = await mensajerosAsignables(alcance, proveedorDelActa);
  if (alcance.enlace !== 'ninguno') return lista.map(({ id, nombre }) => ({ id, nombre }));
  const conNombre = proveedorDelActa !== null && lista.some((m) => m.proveedorId !== null);
  const [p] = conNombre
    ? await db.select({ nombre: flitoProveedores.nombre }).from(flitoProveedores).where(eq(flitoProveedores.id, proveedorDelActa)).limit(1)
    : [];
  return lista.map(({ id, nombre, proveedorId }) => (proveedorId === null
    ? { id, nombre, grupo: 'flito' as const }
    : { id, nombre, grupo: 'proveedor' as const, ...(p ? { proveedorNombre: p.nombre } : {}) }));
}

/** Lanza `MENSAJERO_NO_ASIGNABLE` (422), con la misma respuesta para un mensajero inexistente, inactivo o ajeno. */
export async function exigirMensajeroAsignable(exec: DbOrTx, mensajeroId: number, alcance: AlcanceResuelto, proveedorDelActa: string | null): Promise<void> {
  const [m] = await candidatos(exec, mensajeroId);
  if (!m || !esAsignable(m, alcance, proveedorDelActa)) throw new MensajeroNoAsignableError();
}

// ── OT de recogida (Épica #15021, §3.6.1) ───────────────────────────────────────────────────────────────────────────

/**
 * 422: el mensajero no es del proveedor de la OT (o es de FLITO, sin proveedor). En el envío lleva la lista de los
 * documentos en conflicto (ids opacos, con el proveedor que necesitan); en el cambio de mensajero va sin lista: la OT
 * viaja en el path.
 */
export class MensajeroDeOtroProveedorError extends LogisticaError {
  constructor(documentos?: DocumentoConflictoProveedor[]) {
    super('El mensajero elegido no es del proveedor de logística de esos documentos', 422, documentos ? { documentos } : undefined, 'MENSAJERO_DE_OTRO_PROVEEDOR');
  }
}

/** El proveedor del mensajero para la OT: el suyo si su rol es de enlace proveedor; `null` si es de FLITO. */
const proveedorDelMensajero = (m: FilaMensajero): string | null => (m.tipoEnlace === 'proveedor' ? m.proveedorId : null);

/** D1: quién puede llevar una OT de ese proveedor. R14 (`mensajerosAsignables`) y, además, del proveedor: sin los de FLITO. */
export async function mensajerosParaOt(alcance: AlcanceResuelto, proveedorId: string): Promise<MensajeroAsignable[]> {
  return (await candidatos(db)).filter((m) => esAsignable(m, alcance, proveedorId) && proveedorDelMensajero(m) === proveedorId)
    .map(({ id, nombre }) => ({ id, nombre, proveedorId }));
}

/**
 * R14 sin acta a la vista, para cada id: devuelve su proveedor (`null` = de FLITO), o lanza `MENSAJERO_NO_ASIGNABLE`
 * con el mensaje de siempre. El envío lo llama ANTES de bloquear nada; la igualdad de proveedor la decide después,
 * documento a documento, `conflictosDeProveedor`.
 */
export async function proveedoresDeMensajeros(exec: DbOrTx, ids: readonly number[], alcance: AlcanceResuelto): Promise<Map<number, string | null>> {
  const unicos = [...new Set(ids)];
  const porId = new Map((await candidatos(exec, unicos)).map((m) => [m.id, m]));
  const salida = new Map<number, string | null>();
  for (const id of unicos) {
    const m = porId.get(id);
    if (!m || !esAsignable(m, alcance, undefined)) throw new MensajeroNoAsignableError();
    salida.set(id, proveedorDelMensajero(m));
  }
  return salida;
}

/** Cambio de mensajero (D2): R14 y, además, del proveedor de la OT. Si no lo es, 422 sin lista. */
export async function exigirMensajeroDeOt(exec: DbOrTx, mensajeroId: number, alcance: AlcanceResuelto, proveedorId: string): Promise<void> {
  const [m] = await candidatos(exec, mensajeroId);
  if (!m || !esAsignable(m, alcance, undefined)) throw new MensajeroNoAsignableError();
  if (proveedorDelMensajero(m) !== proveedorId) throw new MensajeroDeOtroProveedorError();
}
