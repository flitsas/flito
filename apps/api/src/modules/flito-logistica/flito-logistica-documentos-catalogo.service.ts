// Épica #15055, B1a (ADR-0063 rev. 2) — Catálogo de documentos que se recogen. Tabla
// `flito_logistica_documentos_catalogo` (0369). HTTP en `flito-logistica-documentos-catalogo.routes.ts`.
//
// RN del catálogo:
//   · La `clave` la genera el servidor desde el nombre al crear (slug con sufijo si choca) y es inmutable: es el `tipo`
//     de los documentos y de los ítems (FK por clave, RESTRICT). No hay DELETE.
//   · LT y placa (`es_sistema`) no se renombran (409). Sí se desactivan o dejan de ser por defecto, como cualquier otra.
//   · Invariante: siempre queda al menos una entrada `activo AND por_defecto` (409 `ULTIMO_POR_DEFECTO`). Desactivar una
//     entrada por defecto también le quita la marca; una inactiva no se marca por defecto (409, y CHECK en la BD).
//   · Desactivar no toca lo que está en curso: la respuesta informa `documentosAbiertos` de esa clave.
// Las escrituras van en una transacción que bloquea el catálogo (`FOR UPDATE`, filas en orden de id) y verifica el
// invariante DESPUÉS de escribir: dos cambios concurrentes no pueden dejarlo sin ninguna entrada por defecto.
import { and, asc, eq, ne, notInArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { DocumentoRecogidaCatalogoDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoLogisticaDocumentos, flitoLogisticaDocumentosCatalogo } from '../../db/schema.js';
import type { DbOrTx, Tx } from './flito-logistica.base.js';

const C = flitoLogisticaDocumentosCatalogo;
export const INDICE_DOCUMENTO_CATALOGO_NOMBRE = 'uq_flito_log_doc_cat_nombre';
const INDICE_DOCUMENTO_CATALOGO_CLAVE = 'uq_flito_log_doc_cat_clave';
/** Estados en los que el ciclo de un documento terminó: no cuentan como «abiertos». */
const ESTADOS_CERRADOS = ['entregado', 'devuelto'] as const;

export type FilaDocumentoCatalogo = typeof C.$inferSelect;

export class DocumentoCatalogoNoEncontradoError extends Error {
  constructor() { super('Documento del catálogo no encontrado'); this.name = 'DocumentoCatalogoNoEncontradoError'; }
}
export class DocumentoCatalogoDuplicadoError extends Error {
  readonly codigo = 'DOCUMENTO_RECOGIDA_DUPLICADO';
  constructor(nombre: string) { super(`Ya existe un documento llamado "${nombre}".`); this.name = 'DocumentoCatalogoDuplicadoError'; }
}
export class DocumentoCatalogoDelSistemaError extends Error {
  readonly codigo = 'DOCUMENTO_RECOGIDA_DEL_SISTEMA';
  constructor() { super('Este documento lo usa el sistema: no se le puede cambiar el nombre.'); this.name = 'DocumentoCatalogoDelSistemaError'; }
}
export class UltimoPorDefectoError extends Error {
  readonly codigo = 'ULTIMO_POR_DEFECTO';
  constructor() { super('Debe quedar al menos un documento que se recoja por defecto.'); this.name = 'UltimoPorDefectoError'; }
}
export class DocumentoCatalogoInactivoPorDefectoError extends Error {
  readonly codigo = 'DOCUMENTO_RECOGIDA_INACTIVO';
  constructor() { super('Un documento inactivo no puede recogerse por defecto. Actívelo primero.'); this.name = 'DocumentoCatalogoInactivoPorDefectoError'; }
}

export function documentoCatalogoDto(f: FilaDocumentoCatalogo): DocumentoRecogidaCatalogoDto {
  return {
    id: f.id, clave: f.clave, nombre: f.nombre, activo: f.activo, porDefecto: f.porDefecto, esSistema: f.esSistema,
    orden: f.orden, actualizadoEn: f.updatedAt.toISOString(),
  };
}

// ── Lectura (la usan el pool, `asegurarDocumentos` y los mapeadores de nombres) ────────────────────────────────────────

export async function listarDocumentosCatalogo(o: { soloActivos?: boolean; exec?: DbOrTx } = {}): Promise<FilaDocumentoCatalogo[]> {
  const exec = o.exec ?? db;
  const q = exec.select().from(C);
  const filtrado = o.soloActivos === true ? q.where(eq(C.activo, true)) : q;
  return filtrado.orderBy(asc(C.orden), asc(C.nombre));
}

export interface EntradaCatalogo { clave: string; nombre: string; orden: number; activo: boolean; porDefecto: boolean }
/** El catálogo completo (también las inactivas: un documento materializado conserva su nombre), por clave. */
export type MapaCatalogo = ReadonlyMap<string, EntradaCatalogo>;

export async function mapaCatalogoDocumentos(exec: DbOrTx = db): Promise<MapaCatalogo> {
  const filas = await exec.select({ clave: C.clave, nombre: C.nombre, orden: C.orden, activo: C.activo, porDefecto: C.porDefecto }).from(C);
  return new Map(filas.map((f) => [f.clave, f]));
}

/** Nombre de una clave; si no está en el catálogo (no debería: FK), la propia clave. */
export const nombreDocumentoDe = (m: MapaCatalogo, clave: string): string => m.get(clave)?.nombre ?? clave;
/** Orden de una clave; desconocida, al final. */
export const ordenDocumentoDe = (m: MapaCatalogo, clave: string): number => m.get(clave)?.orden ?? Number.MAX_SAFE_INTEGER;

/** El nombre del catálogo de la clave de `col`, en el SELECT (si no estuviera, la clave). */
export const nombreDocumentoSql = (col: AnyColumn | SQL): SQL<string> =>
  sql<string>`COALESCE((SELECT dcn.nombre FROM ${C} dcn WHERE dcn.clave = ${col}), ${col})`;

/** Un mapeador de nombres para quien solo necesita el nombre (una lectura del catálogo por petición). */
export async function nombresDocumento(exec: DbOrTx = db): Promise<(clave: string) => string> {
  const m = await mapaCatalogoDocumentos(exec);
  return (clave) => nombreDocumentoDe(m, clave);
}

// ── Escritura ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Slug de la clave: minúsculas, sin tildes, `[a-z0-9_]`, hasta 36 (deja sitio al sufijo `_NNN`). */
export function claveDesdeNombre(nombre: string): string {
  const base = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36).replace(/_+$/g, '');
  return base || 'documento';
}

function violacion(e: unknown, indice: string): boolean {
  for (let x: unknown = e, i = 0; x && typeof x === 'object' && i < 3; x = (x as { cause?: unknown }).cause, i++) {
    const pg = x as { code?: unknown; constraint_name?: unknown; constraint?: unknown };
    if (pg.code === '23505' && (pg.constraint_name ?? pg.constraint) === indice) return true;
  }
  return false;
}

async function nombreTomado(tx: Tx, nombre: string, excluirId?: string): Promise<boolean> {
  const mismo = sql`lower(${C.nombre}) = lower(${nombre})`;
  const filas = await tx.select({ id: C.id }).from(C).where(excluirId === undefined ? mismo : and(mismo, ne(C.id, excluirId))).limit(1);
  return filas.length > 0;
}

/** Bloquea el catálogo entero (decenas de filas) en orden de id: serializa los cambios que tocan el invariante. */
async function bloquearCatalogo(tx: Tx): Promise<void> {
  await tx.select({ id: C.id }).from(C).orderBy(asc(C.id)).for('update');
}

async function verificarInvariante(tx: Tx): Promise<void> {
  const [r] = await tx.select({ n: sql<number>`count(*)::int` }).from(C).where(and(eq(C.activo, true), eq(C.porDefecto, true)));
  if ((r?.n ?? 0) < 1) throw new UltimoPorDefectoError();
}

async function claveLibre(tx: Tx, base: string): Promise<string> {
  const tomadas = new Set((await tx.select({ clave: C.clave }).from(C)
    .where(sql`${C.clave} = ${base} OR ${C.clave} LIKE ${`${base}\\_%`}`)).map((f) => f.clave));
  if (!tomadas.has(base)) return base;
  // Base de 36 como máximo + `_999` = 40, el tope del CHECK de la clave: más allá, 409 en vez de un 500 del CHECK.
  for (let i = 2; i <= 999; i++) { const c = `${base}_${i}`; if (!tomadas.has(c)) return c; }
  throw new DocumentoCatalogoDuplicadoError(base);
}

async function escribir<T>(fn: () => Promise<T>, nombre?: string): Promise<T> {
  try { return await fn(); } catch (e) {
    if (nombre !== undefined && violacion(e, INDICE_DOCUMENTO_CATALOGO_NOMBRE)) throw new DocumentoCatalogoDuplicadoError(nombre);
    throw e;
  }
}

export async function crearDocumentoCatalogo(d: {
  nombre: string; orden?: number; porDefecto?: boolean; creadoPorId: number;
}): Promise<FilaDocumentoCatalogo> {
  // Dos intentos: una carrera en la clave generada (único `uq_flito_log_doc_cat_clave`) se reintenta con otro sufijo.
  for (let intento = 0; ; intento++) {
    try {
      return await escribir(() => db.transaction(async (tx) => {
        if (await nombreTomado(tx, d.nombre)) throw new DocumentoCatalogoDuplicadoError(d.nombre);
        const clave = await claveLibre(tx, claveDesdeNombre(d.nombre));
        const [creado] = await tx.insert(C).values({
          clave, nombre: d.nombre, orden: d.orden ?? 0, porDefecto: d.porDefecto ?? false, creadoPorId: d.creadoPorId,
        }).returning();
        return creado!;
      }), d.nombre);
    } catch (e) {
      if (intento === 0 && violacion(e, INDICE_DOCUMENTO_CATALOGO_CLAVE)) continue;
      throw e;
    }
  }
}

export async function actualizarDocumentoCatalogo(
  id: string, d: { nombre?: string; orden?: number; porDefecto?: boolean },
): Promise<FilaDocumentoCatalogo> {
  return escribir(() => db.transaction(async (tx) => {
    if (d.porDefecto !== undefined) await bloquearCatalogo(tx);
    const [actual] = await tx.select().from(C).where(eq(C.id, id)).limit(1);
    if (!actual) throw new DocumentoCatalogoNoEncontradoError();
    // El mismo nombre exacto no es renombrar.
    if (d.nombre !== undefined && actual.esSistema && d.nombre !== actual.nombre) throw new DocumentoCatalogoDelSistemaError();
    if (d.porDefecto === true && !actual.activo) throw new DocumentoCatalogoInactivoPorDefectoError();
    if (d.nombre !== undefined && await nombreTomado(tx, d.nombre, id)) throw new DocumentoCatalogoDuplicadoError(d.nombre);
    const [act] = await tx.update(C).set({ ...d, updatedAt: new Date() }).where(eq(C.id, id)).returning();
    if (d.porDefecto === false) await verificarInvariante(tx);
    return act!;
  }), d.nombre);
}

export async function cambiarEstadoDocumentoCatalogo(
  id: string, activo: boolean,
): Promise<{ documento: FilaDocumentoCatalogo; documentosAbiertos: number }> {
  return db.transaction(async (tx) => {
    await bloquearCatalogo(tx);
    // Desactivar también quita la marca de por defecto (decisión 3 de David, ADR-0063 rev. 2).
    const [act] = await tx.update(C)
      .set(activo ? { activo, updatedAt: new Date() } : { activo, porDefecto: false, updatedAt: new Date() })
      .where(eq(C.id, id)).returning();
    if (!act) throw new DocumentoCatalogoNoEncontradoError();
    if (!activo) await verificarInvariante(tx);
    const [r] = await tx.select({ n: sql<number>`count(*)::int` }).from(flitoLogisticaDocumentos)
      .where(and(eq(flitoLogisticaDocumentos.tipo, act.clave), notInArray(flitoLogisticaDocumentos.estado, [...ESTADOS_CERRADOS])));
    return { documento: act, documentosAbiertos: r?.n ?? 0 };
  });
}
