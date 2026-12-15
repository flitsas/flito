// HU #14119 (Feature C3.1 #14093, Épica #13758, ADR-0030) — Catálogo de motivos de llegada a FLIT.
// Tabla `flito_logistica_motivos_llegada` (0276). HTTP en `flito-logistica-motivos.routes.ts`.
// Sin DELETE: inactivar conserva el id para el histórico (`flito_logistica_traslado_lts.motivo_llegada_id`).
// «Destino lejano (transportadora externa)» es SOLO un nombre del catálogo: sin precio, guía ni proveedor.
// Épica #15021 (0363): un motivo con `clave` es del sistema (los tramos automáticos lo buscan por ella): no se
// desactiva ni se renombra (409). El orden sí se puede cambiar.
import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import type { CausalViajeDto, ClaveMotivoLlegadaSistema, MotivoLlegadaDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoLogisticaMotivosLlegada } from '../../db/schema.js';
import type { DbOrTx } from './flito-logistica.base.js';

export const INDICE_MOTIVO_LLEGADA_NOMBRE = 'uq_flito_log_motivos_llegada_nombre';

export class MotivoLlegadaNoEncontradoError extends Error {
  constructor() { super('Motivo de llegada no encontrado'); this.name = 'MotivoLlegadaNoEncontradoError'; }
}
export class MotivoLlegadaDuplicadoError extends Error {
  constructor(nombre: string) {
    super(`Ya existe un motivo de llegada llamado "${nombre}".`);
    this.name = 'MotivoLlegadaDuplicadoError';
  }
}

/** Épica #15021: el motivo es del sistema (tiene `clave`). */
export class MotivoLlegadaDelSistemaError extends Error {
  readonly codigo = 'MOTIVO_LLEGADA_DEL_SISTEMA';
  constructor() {
    super('Este motivo lo usa el sistema: no se puede desactivar ni cambiarle el nombre.');
    this.name = 'MotivoLlegadaDelSistemaError';
  }
}

export type FilaMotivoLlegada = typeof flitoLogisticaMotivosLlegada.$inferSelect;

const M = flitoLogisticaMotivosLlegada;

/** El UPDATE condicionado no tocó la fila: 409 si existe con `clave`, 404 si no existe. */
async function noActualizado(id: string): Promise<never> {
  const [m] = await db.select({ clave: M.clave }).from(M).where(eq(M.id, id)).limit(1);
  if (m?.clave) throw new MotivoLlegadaDelSistemaError();
  throw new MotivoLlegadaNoEncontradoError();
}

/** G6 (Épica #15021, bloque 2): `esSistema` = tiene `clave` (los crea la 0363); la `clave` no viaja en el DTO. */
export function motivoLlegadaDto(m: FilaMotivoLlegada): MotivoLlegadaDto {
  // `typeof` y no `!== null`: una proyección que no trae `clave` no debe volver «del sistema» a todos los motivos.
  return {
    id: m.id, nombre: m.nombre, activo: m.activo, orden: m.orden, esSistema: typeof m.clave === 'string',
    usaEnLlegada: m.usaEnLlegada, usaEnViajeAdicional: m.usaEnViajeAdicional, exigeDetalle: m.exigeDetalle,
  };
}

function esDuplicadoNombre(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && typeof x === 'object' && i < 3; x = (x as { cause?: unknown }).cause, i++) {
    const pg = x as { code?: unknown; constraint_name?: unknown; constraint?: unknown };
    if (pg.code === '23505' && (pg.constraint_name ?? pg.constraint) === INDICE_MOTIVO_LLEGADA_NOMBRE) return true;
  }
  return false;
}

async function nombreTomado(nombre: string, excluirId?: string): Promise<boolean> {
  const filas = await db.select({ id: flitoLogisticaMotivosLlegada.id })
    .from(flitoLogisticaMotivosLlegada)
    .where(
      excluirId === undefined
        ? sql`lower(${flitoLogisticaMotivosLlegada.nombre}) = lower(${nombre})`
        : sql`lower(${flitoLogisticaMotivosLlegada.nombre}) = lower(${nombre}) AND ${ne(flitoLogisticaMotivosLlegada.id, excluirId)}`,
    )
    .limit(1);
  return filas.length > 0;
}

async function escribir<T>(fn: () => Promise<T>, nombre?: string): Promise<T> {
  try { return await fn(); } catch (e) {
    if (nombre !== undefined && esDuplicadoNombre(e)) throw new MotivoLlegadaDuplicadoError(nombre);
    throw e;
  }
}

export async function listarMotivos(opts: { soloActivos?: boolean } = {}): Promise<FilaMotivoLlegada[]> {
  const q = db.select().from(flitoLogisticaMotivosLlegada);
  const filtrado = opts.soloActivos === true ? q.where(eq(flitoLogisticaMotivosLlegada.activo, true)) : q;
  return filtrado.orderBy(asc(flitoLogisticaMotivosLlegada.orden), asc(flitoLogisticaMotivosLlegada.nombre));
}

/** Para el viaje a FLIT (HU #14122): no montar GET público. */
export async function listarMotivosActivos(): Promise<FilaMotivoLlegada[]> {
  return listarMotivos({ soloActivos: true });
}

/**
 * G3 / [P7] (Épica #15021, bloque 2): los que se eligen a mano — activos y SIN `clave`, por `orden`. El motivo del
 * sistema no se elige en ningún lado: ni en «Pasar por FLIT» de la ruta ni en «Registrar viaje a FLIT».
 */
export async function listarMotivosElegibles(): Promise<FilaMotivoLlegada[]> {
  return db.select().from(M).where(and(eq(M.activo, true), isNull(M.clave))).orderBy(asc(M.orden), asc(M.nombre));
}

/** ADR-0065 (R5, R24): las causales que se ofrecen al registrar un viaje adicional — activas, de ese uso y SIN `clave`. */
export async function listarCausalesViaje(): Promise<CausalViajeDto[]> {
  return db.select({ id: M.id, nombre: M.nombre, exigeDetalle: M.exigeDetalle }).from(M)
    .where(and(eq(M.activo, true), eq(M.usaEnViajeAdicional, true), isNull(M.clave)))
    .orderBy(asc(M.orden), asc(M.nombre));
}

/**
 * Épica #15021 (B2a, N2): id del motivo del sistema con esa `clave`, para los tramos automáticos. Va en la
 * transacción del llamador. No filtra por `activo`: el motivo del sistema no se desactiva (409) y la 0363 lo deja
 * activo; aun así, un tramo automático no depende de ese flag. Si la clave no existe es una invariante rota (la 0363
 * crea las dos): error interno, no de negocio.
 */
export async function idMotivoLlegadaDelSistema(tx: DbOrTx, clave: ClaveMotivoLlegadaSistema): Promise<string> {
  const [m] = await tx.select({ id: M.id }).from(M).where(eq(M.clave, clave)).limit(1);
  if (m === undefined) throw new Error(`Invariante rota: no existe el motivo de llegada del sistema con clave '${clave}' (lo crea la migración 0363)`);
  return m.id;
}

export async function crearMotivoLlegada(d: {
  nombre: string; orden?: number; creadoPorId: number;
}): Promise<FilaMotivoLlegada> {
  if (await nombreTomado(d.nombre)) throw new MotivoLlegadaDuplicadoError(d.nombre);
  const [creado] = await escribir(() => db.insert(flitoLogisticaMotivosLlegada).values({
    nombre: d.nombre, orden: d.orden ?? 0, creadoPorId: d.creadoPorId,
  }).returning(), d.nombre);
  return creado!;
}

export async function actualizarMotivoLlegada(
  id: string, d: { nombre?: string; orden?: number },
): Promise<FilaMotivoLlegada> {
  if (d.nombre !== undefined && await nombreTomado(d.nombre, id)) throw new MotivoLlegadaDuplicadoError(d.nombre);
  // Un motivo del sistema no cambia de nombre (el mismo nombre exacto sí: no es renombrar). En el mismo UPDATE.
  const donde = d.nombre === undefined ? eq(M.id, id) : and(eq(M.id, id), or(isNull(M.clave), eq(M.nombre, d.nombre)));
  const [act] = await escribir(() => db.update(M)
    .set({ ...d, updatedAt: new Date() })
    .where(donde).returning(), d.nombre);
  if (act === undefined) return noActualizado(id);
  return act;
}

export async function cambiarEstadoMotivoLlegada(id: string, activo: boolean): Promise<FilaMotivoLlegada> {
  // Un motivo del sistema no se desactiva (activarlo sí). En el mismo UPDATE: sin carrera entre leer y escribir.
  const [act] = await db.update(M)
    .set({ activo, updatedAt: new Date() })
    .where(activo ? eq(M.id, id) : and(eq(M.id, id), isNull(M.clave))).returning();
  if (act === undefined) return noActualizado(id);
  return act;
}
