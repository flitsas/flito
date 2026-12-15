// Épica #15021 (bloque 4; diseño §5.4 y §7.4; UX `docs/ux/logistica-direcciones-15021.md` §3 y §13, cerradas) — la
// libreta de direcciones de entrega por compañía. HTTP en `flito-logistica-direcciones.routes.ts`; la copia al acta, en
// `flito-logistica.direccion-entrega.ts`.
//
// Reglas:
//   · nunca se borra: se desactiva. Desactivar la predeterminada le quita la marca en el mismo UPDATE (P3; CHECK
//     `NOT predeterminada OR activa`). Una dirección inactiva no se edita ni se marca: 404, «ya no está» (UX §5);
//   · desactivar borra también el nombre y el teléfono del contacto, en el mismo UPDATE (minimización, Ley 1581): la
//     copia del acta no cambia (`docs/privacy/retencion-flito-logistica.md`);
//   · a lo sumo una predeterminada activa (único parcial): marcar otra quita la anterior en la misma transacción (P5).
//     Omitida en el alta, queda predeterminada solo si la compañía no tiene una activa (D7, P1);
//   · alias único entre las activas sin distinguir mayúsculas (único parcial sobre `lower(alias)`) → 409
//     `DIRECCION_ALIAS_REPETIDO`; máximo 50 activas → 409 `DIRECCIONES_TOPE` (P2);
//   · las escrituras de UNA libreta se serializan con un candado consultivo por compañía, así el tope, el alias y la
//     predeterminada no se saltan en una carrera. No toca filas de `clients`: no choca con el `FOR SHARE` que los
//     llamadores de la copia al acta toman sobre la compañía.
// Alcance: el proveedor solo alcanza las compañías gestionadas cuya logística presta (`condicionCompaniasLogistica`).
// Fuera de alcance: 404 en lectura y 403 en escritura (sin oráculo: no dice si existe).
// Compañía apagada con logística pendiente (ADR-0065, R41): su proveedor ve la libreta (`soloLectura: true`) y programa
// entregas con ella, pero no la cambia: 403 `LIBRETA_SOLO_LECTURA` en las cinco escrituras (alta, edición, desactivar,
// predeterminada y «Guardar para la próxima»). Operaciones, sin cambio (R42).
// PII (regla 16): la lectura que proyecta columnas personales se registra en `pii_access_log` (falla abierto). La lista
// de campos se DERIVA de la proyección, como en `clients.pii.ts`. Nada de PII en logs.

import type { Request } from 'express';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import {
  CODIGO_ERROR_DIRECCIONES, TOPE_DIRECCIONES_ACTIVAS,
  type CompaniaDireccionesDto, type DireccionClienteDto, type DireccionesCompaniaDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoClienteDirecciones } from '../../db/schema.js';
import { AlcanceAjenoError } from '../../shared/alcance-filas.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { clienteVigente } from '../clients/cliente-operable.js';
import { registrarAccesoCliente } from '../siigo/siigo.pii.js';
import { condicionCompaniasLogistica } from './flito-logistica.alcance.js';
import { companiaConLogisticaSql } from './flito-logistica.gestion.js';
import { LogisticaError, log, type DbOrTx } from './flito-logistica.base.js';

const D = flitoClienteDirecciones;

/** Índices únicos parciales de la 0365 (solo SQL): su 23505 se traduce a 409. */
export const INDICE_ALIAS_DIRECCION = 'uq_flito_cli_dir_alias';

/** `resource_tipo` de la lectura de la libreta en `pii_access_log`; también el `resource` de `audit()`. */
export const RECURSO_DIRECCIONES = 'flito_cliente_direcciones';

/** Tope del listado de compañías (P4): el selector de la consola no pagina. Las compañías gestionadas caben con holgura. */
export const MAX_COMPANIAS_DIRECCIONES = 500;

// ── Errores (extienden `LogisticaError`: la ruta y `ejecutar` de N2 los traducen a `{ error, codigo }`) ─────────────

export class DireccionNoEncontradaError extends LogisticaError {
  constructor() { super('Esa dirección ya no está.', 404, undefined, 'DIRECCION_NO_ENCONTRADA'); this.name = 'DireccionNoEncontradaError'; }
}

export class CompaniaDireccionesNoEncontradaError extends LogisticaError {
  constructor() { super('Compañía no encontrada', 404, undefined, 'COMPANIA_NO_ENCONTRADA'); this.name = 'CompaniaDireccionesNoEncontradaError'; }
}

/** P2: el alias ya existe entre las activas de la compañía, sin distinguir mayúsculas. */
export class DireccionAliasRepetidoError extends LogisticaError {
  constructor(alias: string) {
    super(`Ya hay una dirección activa con el alias «${alias}».`, 409, undefined, CODIGO_ERROR_DIRECCIONES.ALIAS_REPETIDO);
    this.name = 'DireccionAliasRepetidoError';
  }
}

/** P2: la compañía ya tiene el máximo de direcciones activas. */
export class DireccionesTopeError extends LogisticaError {
  constructor() {
    super(
      `La compañía ya tiene ${TOPE_DIRECCIONES_ACTIVAS} direcciones activas, el máximo. Desactive una para agregar otra.`,
      409, undefined, CODIGO_ERROR_DIRECCIONES.TOPE,
    );
    this.name = 'DireccionesTopeError';
  }
}

/** ADR-0065 (R41): la logística de la compañía está apagada. Su proveedor ve la libreta, pero no la cambia. */
export class LibretaSoloLecturaError extends LogisticaError {
  constructor() {
    super(
      'La logística de esta compañía está apagada: puede ver sus direcciones, pero no cambiarlas.',
      403, undefined, CODIGO_ERROR_DIRECCIONES.SOLO_LECTURA,
    );
    this.name = 'LibretaSoloLecturaError';
  }
}

/**
 * R41 y R42 (ADR-0065): ¿esta libreta es de solo lectura para quien pregunta? Solo para el proveedor de una compañía con la
 * logística apagada, que aún la alcanza porque tiene logística pendiente (`condicionCompaniasLogistica`). Para Operaciones,
 * nunca. Que la compañía sea suya se exige ANTES: una ajena sigue en 403 «Sin permisos».
 */
export const libretaSoloLectura = (a: AlcanceResuelto, logisticaApagada: boolean): boolean => a.enlace === 'proveedor' && logisticaApagada;

// ── Proyección, DTO y registro de lectura (PII) ──────────────────────────────────────────────────────────────────────

/** Lo que entrega el DTO, columna a columna. Cambiar esto cambia `CAMPOS_PII_DIRECCION` en la misma edición. */
const COLUMNAS_DIRECCION = {
  id: D.id, companiaId: D.companiaId, alias: D.alias, direccion: D.direccion, municipio: D.municipio,
  indicaciones: D.indicaciones, contactoNombre: D.contactoNombre, contactoTelefono: D.contactoTelefono,
  predeterminada: D.predeterminada, activa: D.activa, actualizadoEn: D.actualizadoEn,
};
type ClaveDireccion = keyof typeof COLUMNAS_DIRECCION;
export type FilaDireccion = Pick<typeof D.$inferSelect, ClaveDireccion>;

/**
 * Lo que no identifica ni ubica al titular ni a su contacto: ids, el alias (los toasts lo nombran, UX §3), la marca y la
 * fecha. Todo lo demás —dirección, municipio, indicaciones, contacto y teléfono— se registra al leerse.
 */
const COLUMNAS_IMPERSONALES = new Set<ClaveDireccion>(['id', 'companiaId', 'alias', 'predeterminada', 'activa', 'actualizadoEn']);

/** Columnas personales de la libreta que el GET entrega, con su nombre en la base. Se DERIVA de la proyección. */
export const CAMPOS_PII_DIRECCION: readonly string[] = Object.entries(COLUMNAS_DIRECCION)
  .filter(([clave]) => !COLUMNAS_IMPERSONALES.has(clave as ClaveDireccion))
  .map(([, columna]) => columna.name);

/** La dirección de la ficha (P6): `clients.address` + `clients.city`, personales en `clients.pii.ts`. */
const COLUMNAS_FICHA = { address: clients.address, city: clients.city };
const CAMPOS_PII_FICHA: readonly string[] = Object.values(COLUMNAS_FICHA).map((c) => c.name);
/** El listado de compañías (P4) entrega `clients.name`, que `clients.pii.ts` trata como personal. */
const CAMPOS_PII_COMPANIAS: readonly string[] = [clients.name.name];

export function direccionDto(f: FilaDireccion): DireccionClienteDto {
  return { ...f, actualizadoEn: new Date(f.actualizadoEn).toISOString() };
}

/** Ley 1581 (regla 16): la lectura de la libreta y de la ficha de UNA compañía. Falla abierto (`logPiiAccess`). */
export async function registrarLecturaLibreta(req: Request, companiaId: number, r: DireccionesCompaniaDto): Promise<void> {
  if (r.direcciones.length > 0) {
    await logPiiAccess(req, {
      resourceTipo: RECURSO_DIRECCIONES, resourceId: companiaId, accion: 'read',
      camposAccedidos: [...CAMPOS_PII_DIRECCION], motivo: `filas=${r.direcciones.length}`,
    });
  }
  // La ficha es una lectura de cliente: mismo contrato (`resource_tipo = client`) que el resto de las fichas.
  if (r.ficha) await registrarAccesoCliente(req, { accion: 'read', campos: CAMPOS_PII_FICHA, clienteId: companiaId });
}

/** El listado de compañías del selector (P4). */
export async function registrarLecturaCompanias(req: Request, filas: number): Promise<void> {
  if (filas > 0) await registrarAccesoCliente(req, { accion: 'search', campos: CAMPOS_PII_COMPANIAS, filas });
}

// ── Internos ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Serializa las escrituras de UNA libreta. Candado consultivo de la transacción: no toca `clients` (precedente: escaneo). */
async function bloquearLibreta(tx: DbOrTx, companiaId: number): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`flito_cliente_direcciones:${companiaId}`}))`);
}

/** El 23505 del único de alias (carrera que el candado no cubre, p. ej. un INSERT fuera de este servicio) → 409. */
function esAliasRepetido(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && typeof x === 'object' && i < 3; x = (x as { cause?: unknown }).cause, i++) {
    const pg = x as { code?: unknown; constraint_name?: unknown; constraint?: unknown };
    if (pg.code === '23505' && (pg.constraint_name ?? pg.constraint) === INDICE_ALIAS_DIRECCION) return true;
  }
  return false;
}

async function escribir<T>(fn: () => Promise<T>, alias: string | undefined): Promise<T> {
  try { return await fn(); } catch (e) {
    if (alias !== undefined && esAliasRepetido(e)) throw new DireccionAliasRepetidoError(alias);
    throw e;
  }
}

/** La compañía vigente y en el alcance, con su dirección de ficha y si tiene la logística apagada. `null` = no existe, está eliminada o es ajena. */
async function companiaDeLibreta(tx: DbOrTx, companiaId: number, a: AlcanceResuelto) {
  const [c] = await tx.select({ id: clients.id, apagada: clients.logisticaAutogestionable, ...COLUMNAS_FICHA }).from(clients)
    .where(and(eq(clients.id, companiaId), clienteVigente(), condicionCompaniasLogistica(a))).limit(1);
  return c ?? null;
}

/**
 * La compañía de una dirección ACTIVA que se va a cambiar. Inactiva, inexistente o id mal formado → 404 (UX §5: «ya no
 * está»); de solo lectura para quien la cambia → 403 (R41).
 */
async function companiaDeDireccionEditable(tx: DbOrTx, id: string, a: AlcanceResuelto): Promise<number> {
  if (!UUID.test(id)) throw new DireccionNoEncontradaError();
  const [f] = await tx.select({ companiaId: D.companiaId, apagada: clients.logisticaAutogestionable }).from(D)
    .innerJoin(clients, eq(clients.id, D.companiaId)).where(and(eq(D.id, id), eq(D.activa, true))).limit(1);
  if (!f) throw new DireccionNoEncontradaError();
  if (libretaSoloLectura(a, f.apagada)) throw new LibretaSoloLecturaError();
  return f.companiaId;
}

async function quitarPredeterminada(tx: DbOrTx, companiaId: number, usuarioId: number, salvoId?: string): Promise<void> {
  await tx.update(D).set({ predeterminada: false, actualizadoPorId: usuarioId, actualizadoEn: new Date() })
    .where(and(eq(D.companiaId, companiaId), eq(D.predeterminada, true), salvoId ? ne(D.id, salvoId) : undefined));
}

// ── Lectura ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * P4: las compañías del selector de la consola. Las gestionadas por FLITO (`companiaConLogisticaSql`) y
 * vigentes; al proveedor, solo las suyas. Por nombre. El nombre no viaja en la query (regla 14): no hay filtro por texto.
 */
export async function companiasDeLaLibreta(a: AlcanceResuelto): Promise<CompaniaDireccionesDto[]> {
  const filas = await db.select({ id: clients.id, nombre: clients.name }).from(clients)
    .where(and(clienteVigente(), companiaConLogisticaSql(), condicionCompaniasLogistica(a)))
    .orderBy(asc(clients.name), asc(clients.id)).limit(MAX_COMPANIAS_DIRECCIONES);
  if (filas.length === MAX_COMPANIAS_DIRECCIONES) {
    log.warn({ tope: MAX_COMPANIAS_DIRECCIONES }, 'libreta de direcciones: el listado de compañías llegó al tope');
  }
  return filas;
}

/** P6: las activas (la predeterminada primero, después por alias) y la dirección de la ficha. Ajena o eliminada → 404. */
export async function direccionesDeCompania(companiaId: number, a: AlcanceResuelto): Promise<DireccionesCompaniaDto> {
  const c = await companiaDeLibreta(db, companiaId, a);
  if (!c) throw new CompaniaDireccionesNoEncontradaError();
  const filas = await db.select(COLUMNAS_DIRECCION).from(D)
    .where(and(eq(D.companiaId, companiaId), eq(D.activa, true)))
    .orderBy(desc(D.predeterminada), sql`lower(${D.alias})`, asc(D.id)).limit(TOPE_DIRECCIONES_ACTIVAS);
  const direccion = c.address?.trim();
  return {
    direcciones: filas.map(direccionDto),
    ficha: direccion ? { direccion, municipio: c.city?.trim() || null } : null,
    soloLectura: libretaSoloLectura(a, c.apagada),
  };
}

// ── Escritura ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface DatosDireccion {
  alias: string;
  direccion: string;
  municipio: string;
  indicaciones: string | null;
  contactoNombre: string | null;
  contactoTelefono: string | null;
}

/** Quién escribe en la libreta y qué alcanza. */
export interface AutorLibreta { usuarioId: number; alcance: AlcanceResuelto }

/** PATCH: solo lo que llega. `null` vacía un opcional. */
export type CambiosDireccion = Partial<DatosDireccion> & { predeterminada?: boolean };

/**
 * Agrega una dirección a la libreta DENTRO de la transacción del llamador: el alta de la ruta y `guardar: true` de la
 * copia al acta. Bajo el candado de la libreta: tope (409), alias (409) y predeterminada. `predeterminada` omitida = solo
 * si la compañía no tiene una activa (D7 y P1). No valida la compañía ni si la libreta es de solo lectura (R41): lo hace el
 * llamador.
 */
export async function insertarEnLibreta(tx: DbOrTx, d: {
  companiaId: number; datos: DatosDireccion; predeterminada?: boolean; usuarioId: number;
}): Promise<FilaDireccion> {
  await bloquearLibreta(tx, d.companiaId);
  const [estado] = await tx.select({
    activas: sql<number>`count(*)::int`,
    hayPredeterminada: sql<boolean>`coalesce(bool_or(${D.predeterminada}), false)`,
    aliasTomado: sql<boolean>`coalesce(bool_or(lower(${D.alias}) = lower(${d.datos.alias})), false)`,
  }).from(D).where(and(eq(D.companiaId, d.companiaId), eq(D.activa, true)));
  if (Number(estado?.activas ?? 0) >= TOPE_DIRECCIONES_ACTIVAS) throw new DireccionesTopeError();
  if (estado?.aliasTomado) throw new DireccionAliasRepetidoError(d.datos.alias);
  const hayPredeterminada = estado?.hayPredeterminada === true;
  const predeterminada = d.predeterminada ?? !hayPredeterminada;
  if (predeterminada && hayPredeterminada) await quitarPredeterminada(tx, d.companiaId, d.usuarioId);
  const [fila] = await escribir(() => tx.insert(D).values({
    ...d.datos, companiaId: d.companiaId, predeterminada, activa: true, creadoPorId: d.usuarioId,
  }).returning(COLUMNAS_DIRECCION), d.datos.alias);
  return fila!;
}

/** `POST /companias/:companiaId`. Compañía ajena (proveedor) → 403; inexistente o eliminada → 404; de solo lectura → 403 (R41). */
export async function crearDireccion(
  companiaId: number, cuerpo: { datos: DatosDireccion; predeterminada?: boolean },
  ctx: AutorLibreta,
): Promise<FilaDireccion> {
  return db.transaction(async (tx) => {
    const c = await companiaDeLibreta(tx, companiaId, ctx.alcance);
    if (!c) throw ctx.alcance.enlace === 'proveedor' ? new AlcanceAjenoError() : new CompaniaDireccionesNoEncontradaError();
    if (libretaSoloLectura(ctx.alcance, c.apagada)) throw new LibretaSoloLecturaError();
    return insertarEnLibreta(tx, { companiaId, datos: cuerpo.datos, predeterminada: cuerpo.predeterminada, usuarioId: ctx.usuarioId });
  });
}

/**
 * `PATCH /:id` (parcial) y `POST /:id/predeterminada`. `predeterminada: true` quita la anterior en la misma transacción
 * (P5); `false` deja la compañía sin predeterminada. El alcance del proveedor lo exige la ruta ANTES (403).
 */
export async function actualizarDireccion(id: string, cambios: CambiosDireccion, ctx: AutorLibreta): Promise<FilaDireccion> {
  const { usuarioId } = ctx;
  return db.transaction(async (tx) => {
    const companiaId = await companiaDeDireccionEditable(tx, id, ctx.alcance);
    await bloquearLibreta(tx, companiaId);
    if (cambios.alias !== undefined) {
      const [otra] = await tx.select({ id: D.id }).from(D).where(and(
        eq(D.companiaId, companiaId), eq(D.activa, true), ne(D.id, id), sql`lower(${D.alias}) = lower(${cambios.alias})`,
      )).limit(1);
      if (otra) throw new DireccionAliasRepetidoError(cambios.alias);
    }
    if (cambios.predeterminada === true) await quitarPredeterminada(tx, companiaId, usuarioId, id);
    const [fila] = await escribir(() => tx.update(D).set({ ...cambios, actualizadoPorId: usuarioId, actualizadoEn: new Date() })
      .where(and(eq(D.id, id), eq(D.activa, true))).returning(COLUMNAS_DIRECCION), cambios.alias);
    // Otra petición la desactivó entre la lectura y el candado.
    if (!fila) throw new DireccionNoEncontradaError();
    return fila;
  });
}

/**
 * `POST /:id/desactivar`: nunca se borra. En el mismo UPDATE pierde la marca si era la predeterminada (P3) y pierde el
 * contacto, nombre y teléfono (minimización, Ley 1581). La copia del acta no cambia.
 */
export async function desactivarDireccion(id: string, ctx: AutorLibreta): Promise<FilaDireccion> {
  return db.transaction(async (tx) => {
    const companiaId = await companiaDeDireccionEditable(tx, id, ctx.alcance);
    await bloquearLibreta(tx, companiaId);
    const [fila] = await tx.update(D)
      .set({
        activa: false, predeterminada: false, contactoNombre: null, contactoTelefono: null,
        actualizadoPorId: ctx.usuarioId, actualizadoEn: new Date(),
      })
      .where(and(eq(D.id, id), eq(D.activa, true))).returning(COLUMNAS_DIRECCION);
    if (!fila) throw new DireccionNoEncontradaError();
    return fila;
  });
}
