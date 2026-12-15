// HU #14119 (Feature C3.1 #14093, Épica #13758, ADR-0030) — Catálogo «Motivos de viaje»: por qué un documento pasa por FLIT y,
// desde la Épica #15055 (B3, ADR-0065), por qué hubo un viaje adicional. Cada motivo marca dónde se usa, al menos en un sitio.
// Tabla `flito_logistica_motivos_llegada` (0276). HTTP en `flito-logistica-motivos.routes.ts`.
// Sin DELETE: inactivar conserva el id para el histórico (`flito_logistica_traslado_lts.motivo_llegada_id`).
// «Destino lejano (transportadora externa)» es SOLO un nombre del catálogo: sin precio, guía ni proveedor.
// Épica #15021 (0363): un motivo con `clave` es del sistema (los tramos automáticos lo buscan por ella): no se
// desactiva ni se renombra (409), ni cambia de uso (ADR-0065, R25). El orden sí se puede cambiar.
import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import type { CausalViajeDto, ClaveMotivoLlegadaSistema, MotivoLlegadaDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoLogisticaMotivosLlegada } from '../../db/schema.js';
import type { DbOrTx } from './flito-logistica.base.js';

export const INDICE_MOTIVO_LLEGADA_NOMBRE = 'uq_flito_log_motivos_llegada_nombre';
/** CHECK de la 0373: al menos un uso. */
export const CHECK_MOTIVO_USO = 'ck_flito_log_motivos_uso';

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
    super('Este motivo lo usa el sistema: no se puede desactivar ni cambiarle el nombre o el uso.');
    this.name = 'MotivoLlegadaDelSistemaError';
  }
}

/** ADR-0065 (R23): el motivo quedaría sin ningún sitio donde usarse. */
export class MotivoSinUsoError extends Error {
  readonly codigo = 'MOTIVO_SIN_USO';
  constructor() {
    super('Marque al menos un lugar donde se usa el motivo.');
    this.name = 'MotivoSinUsoError';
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

/** ¿El error (o su causa) es esa violación de esa restricción? */
function viola(e: unknown, codigo: '23505' | '23514', restriccion: string): boolean {
  for (let x: unknown = e, i = 0; x && typeof x === 'object' && i < 3; x = (x as { cause?: unknown }).cause, i++) {
    const pg = x as { code?: unknown; constraint_name?: unknown; constraint?: unknown };
    if (pg.code === codigo && (pg.constraint_name ?? pg.constraint) === restriccion) return true;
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
    if (nombre !== undefined && viola(e, '23505', INDICE_MOTIVO_LLEGADA_NOMBRE)) throw new MotivoLlegadaDuplicadoError(nombre);
    if (viola(e, '23514', CHECK_MOTIVO_USO)) throw new MotivoSinUsoError();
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
 * sistema no se elige en ningún lado: ni en «Pasar por FLIT» de la ruta ni en «Registrar viaje a FLIT». Desde la 0373
 * (ADR-0065, R24), solo los que se usan al pasar por FLIT: una causal de viaje adicional no se ofrece ni se acepta aquí.
 */
export async function listarMotivosElegibles(): Promise<FilaMotivoLlegada[]> {
  return db.select().from(M).where(and(eq(M.activo, true), eq(M.usaEnLlegada, true), isNull(M.clave)))
    .orderBy(asc(M.orden), asc(M.nombre));
}

/** ADR-0065 (R5, R24): las causales de un viaje adicional — activas, de ese uso y SIN `clave`. Lo ofrecido y lo aceptado. */
export const causalDeViajeSql = () => and(eq(M.activo, true), eq(M.usaEnViajeAdicional, true), isNull(M.clave));

export async function listarCausalesViaje(): Promise<CausalViajeDto[]> {
  return db.select({ id: M.id, nombre: M.nombre, exigeDetalle: M.exigeDetalle }).from(M)
    .where(causalDeViajeSql())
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

/** Sin los usos (una web anterior a B3), el motivo nace como siempre: solo al pasar por FLIT. */
export async function crearMotivoLlegada(d: {
  nombre: string; orden?: number; usaEnLlegada?: boolean; usaEnViajeAdicional?: boolean; creadoPorId: number;
}): Promise<FilaMotivoLlegada> {
  const usos = { usaEnLlegada: d.usaEnLlegada ?? true, usaEnViajeAdicional: d.usaEnViajeAdicional ?? false };
  if (!usos.usaEnLlegada && !usos.usaEnViajeAdicional) throw new MotivoSinUsoError();
  if (await nombreTomado(d.nombre)) throw new MotivoLlegadaDuplicadoError(d.nombre);
  const [creado] = await escribir(() => db.insert(flitoLogisticaMotivosLlegada).values({
    nombre: d.nombre, orden: d.orden ?? 0, ...usos, creadoPorId: d.creadoPorId,
  }).returning(), d.nombre);
  return creado!;
}

/**
 * Con un solo uso en el cuerpo, si el motivo queda sin ninguno lo dice el CHECK de la tabla (`MotivoSinUsoError`): se
 * decide en el mismo UPDATE, sin leer antes. Quitar un uso no toca lo ya registrado (R26).
 */
export async function actualizarMotivoLlegada(
  id: string, d: { nombre?: string; orden?: number; usaEnLlegada?: boolean; usaEnViajeAdicional?: boolean },
): Promise<FilaMotivoLlegada> {
  if (d.usaEnLlegada === false && d.usaEnViajeAdicional === false) throw new MotivoSinUsoError();
  if (d.nombre !== undefined && await nombreTomado(d.nombre, id)) throw new MotivoLlegadaDuplicadoError(d.nombre);
  // Un motivo del sistema no cambia de nombre ni de uso (los mismos valores sí: no es cambiarlos). En el mismo UPDATE.
  const iguales = [
    d.nombre === undefined ? undefined : eq(M.nombre, d.nombre),
    d.usaEnLlegada === undefined ? undefined : eq(M.usaEnLlegada, d.usaEnLlegada),
    d.usaEnViajeAdicional === undefined ? undefined : eq(M.usaEnViajeAdicional, d.usaEnViajeAdicional),
  ].filter((c) => c !== undefined);
  const donde = iguales.length === 0 ? eq(M.id, id) : and(eq(M.id, id), or(isNull(M.clave), and(...iguales)));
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
