/**
 * Épica #15149 (ADR-0067 D14) — registro de carpetas por conexión (`flito_drive_carpetas`) y navegación manual del árbol.
 *
 * RN-DRVK-1 · Anclaje (S2). Una fila del registro solo nace en `upsertHijas`, con el resultado de un listado que hizo el SERVIDOR
 *   de una carpeta que ya es raíz o ya está en el registro. No hay endpoint que acepte un id del proveedor: el cliente navega con
 *   el uuid del registro y `filaDeCarpeta` lo busca SOLO dentro de su conexión (otra conexión → 404 `CARPETA_NO_ENCONTRADA`).
 *   En OneDrive el adaptador exige además que la carpeta siga dentro de la ruta de la raíz (si no, 404).
 * RN-DRVK-2 · Alta pendiente (RN-DRVC-8 regla 2): una subcarpeta nace con `linea_base_en = NULL` si la conexión no está sellada
 *   (`auto_arrancado_en` o `subcarpetas_arrancado_en` en NULL) o si su padre (no raíz) está pendiente; si no, nace con línea base
 *   (es nueva de verdad: lo que contenga se procesa). El upsert NUNCA toca `excluida` ni `linea_base_en` de una fila existente.
 * RN-DRVK-3 · Lista (P1): se lista UNA carpeta con tope ({@link NAV_MAX_ELEMENTOS}), se cruza con el ledger en lotes, se filtra
 *   por estado y por nombre (subcadena sin mayúsculas ni tildes, solo esta carpeta) y se pagina en el servidor. `truncado` = la
 *   carpeta superó el tope. Ni `q` ni nombres de carpeta o archivo entran a un log.
 * RN-DRVK-4 · Exclusión (solo el automático; nunca la raíz → 400 `CARPETA_RAIZ`): heredada por el subárbol. Reincluir pone
 *   pendiente (`linea_base_en = NULL`) la carpeta y sus descendientes del registro: lo que ya estaba se da por visto sin OCR
 *   (RN-DRVC-8 regla 6). Idempotente. `audit()` con el uuid, sin el nombre.
 * RN-DRVK-5 · Migas con CTE recursiva acotada a {@link MAX_SALTOS} saltos (un registro desfasado por carpetas movidas podría
 *   formar un ciclo transitorio: el tope lo corta).
 * RN-DRVK-6 · Desligue (S2, sin llamadas extra al proveedor): cuando el SERVIDOR lista una carpeta del registro de forma COMPLETA
 *   (sin `truncado`, sin `fueraDeRaiz`), las hijas registradas bajo ella que no aparecieron en ese listado se BORRAN del registro
 *   (`desligarAusentes`). La FK `padre_id ON DELETE CASCADE` se lleva su subárbol y el ledger conserva `carpeta_ruta` (su
 *   `carpeta_id` pasa a NULL). Su uuid deja de existir: `buscar`, `procesar` y `exclusion` responden 404 `CARPETA_NO_ENCONTRADA`.
 *   Aplica al navegar (`buscarArchivos`) y al recorrido del automático. Listado truncado, cortado o fallido → no se borra nada
 *   (falla segura: un listado parcial no hace perder exclusiones). Efecto aceptado: una carpeta que sale y vuelve renace como
 *   nueva (RN-DRVK-2) y pierde su marca de exclusión; su contenido ya tiene fila en el ledger por `fileId`, así que no se
 *   reprocesa. Una carpeta MOVIDA a otro padre ya listado cambia de `padre_id` en el upsert y no la toca el desligue del viejo.
 */
import type { Request } from 'express';
import { and, asc, count, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import {
  DRIVE_EXCLUIDAS_TOPE, DRIVE_SUBCARPETAS_TOPE,
  type DriveArchivoDto, type DriveArchivoEstado, type DriveArchivoFiltroEstado, type DriveCarpetaDto,
  type RespuestaBuscarArchivosDrive, type RespuestaCarpetasExcluidasDrive, type RespuestaExclusionCarpetaDrive,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoDriveArchivosProcesados, flitoDriveCarpetas, type flitoDriveConexiones } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import { loggerFor } from '../../shared/logger.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import {
  carpetaRaizProveedorId, crearAdaptador, type CarpetaDriveMeta, type DriveAdapter,
} from './flito-drives-secretarias.adapters.js';
import { DriveCarpetaNoEncontradaError, DriveCarpetaRaizError } from './flito-drives-secretarias.errors.js';
import { cargarFila, cargarFilaActiva } from './flito-drives-secretarias.service.js';

const log = loggerFor('flito-drives-secretarias-carpetas');
const reg = flitoDriveCarpetas;
const ledger = flitoDriveArchivosProcesados;

/** Elementos (de todo tipo) que se listan de una carpeta en la navegación manual (P1). */
export const NAV_MAX_ELEMENTOS = 2000;
/** Saltos máximos de una cadena de carpetas (CHECK de profundidad y migas). */
export const MAX_SALTOS = 64;
/** Lote del cruce con el ledger y del upsert del registro. */
export const LOTE_REGISTRO = 500;
export const NOMBRE_RAIZ = 'Raíz';
const SEP_RUTA = ' › ';
const RUTA_MAX = 500;

export type FilaCarpeta = typeof flitoDriveCarpetas.$inferSelect;
type FilaConexion = typeof flitoDriveConexiones.$inferSelect;
type ConexionSellos = Pick<FilaConexion, 'id' | 'autoArrancadoEn' | 'subcarpetasArrancadoEn'>;

/** Paso de una cadena raíz → carpeta. */
export interface EslabonCarpeta { id: string; nombre: string; excluida: boolean }

function filasDe(r: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(r)) return r as Array<Record<string, unknown>>;
  const rows = (r as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [];
}

// ── Registro ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** ¿La conexión ya tiene línea base de raíz Y de subcarpetas? */
export const conexionSellada = (f: Pick<FilaConexion, 'autoArrancadoEn' | 'subcarpetasArrancadoEn'>): boolean =>
  f.autoArrancadoEn != null && f.subcarpetasArrancadoEn != null;

/** RN-DRVK-2 (regla 2 de RN-DRVC-8): ¿una hija nueva de `padre` nace pendiente? */
export function hijaNacePendiente(conexion: Pick<FilaConexion, 'autoArrancadoEn' | 'subcarpetasArrancadoEn'>, padre: Pick<FilaCarpeta, 'profundidad' | 'lineaBaseEn'>): boolean {
  if (!conexionSellada(conexion)) return true;
  return padre.profundidad > 0 && padre.lineaBaseEn == null;
}

/** Fila raíz del registro; se crea perezosamente desde la conexión. Un registro de otra raíz (defensa) se descarta entero. */
export async function asegurarRaiz(fila: Pick<FilaConexion, 'id' | 'proveedor' | 'googleFolderId' | 'onedriveItemId'>): Promise<FilaCarpeta> {
  const proveedorId = carpetaRaizProveedorId(fila);
  const buscar = async (): Promise<FilaCarpeta | undefined> =>
    (await db.select().from(reg).where(and(eq(reg.conexionId, fila.id), isNull(reg.padreId))).limit(1))[0];
  let raiz = await buscar();
  if (raiz && raiz.proveedorCarpetaId !== proveedorId) {
    // RN-DRV-4 borra el registro al cambiar la carpeta; si aun así quedó uno viejo, sus ids ya no significan nada.
    await db.delete(reg).where(eq(reg.conexionId, fila.id));
    log.warn({ conexionId: fila.id }, 'registro de carpetas de otra raíz descartado');
    raiz = undefined;
  }
  if (raiz) return raiz;
  await db.insert(reg).values({ conexionId: fila.id, proveedorCarpetaId: proveedorId, padreId: null, profundidad: 0, nombre: NOMBRE_RAIZ })
    .onConflictDoNothing();
  raiz = await buscar();
  if (!raiz) throw new DriveCarpetaNoEncontradaError();
  return raiz;
}

/**
 * Registra (o refresca) las subcarpetas que el SERVIDOR acaba de listar bajo `padre` (RN-DRVK-1/2). Devuelve sus filas (con su
 * `excluida` y `linea_base_en` vigentes). Nunca convierte la raíz en hija (`setWhere padre_id IS NOT NULL`).
 */
export async function upsertHijas(conexion: ConexionSellos, padre: FilaCarpeta, hijas: CarpetaDriveMeta[], ahora: Date = new Date()): Promise<FilaCarpeta[]> {
  if (padre.conexionId !== conexion.id) throw new DriveCarpetaNoEncontradaError();
  if (padre.profundidad >= MAX_SALTOS) return [];
  const lineaBaseEn = hijaNacePendiente(conexion, padre) ? null : ahora;
  const unicas = [...new Map(hijas.filter((h) => h.carpetaId && h.carpetaId.length <= 128 && h.carpetaId !== padre.proveedorCarpetaId)
    .map((h) => [h.carpetaId, h])).values()];
  const out: FilaCarpeta[] = [];
  for (let i = 0; i < unicas.length; i += LOTE_REGISTRO) {
    const filas = await db.insert(reg).values(unicas.slice(i, i + LOTE_REGISTRO).map((h) => ({
      conexionId: conexion.id, proveedorCarpetaId: h.carpetaId, padreId: padre.id, profundidad: padre.profundidad + 1,
      nombre: (h.nombre.trim() || '(sin nombre)').slice(0, 255), lineaBaseEn, vistaEn: ahora,
    }))).onConflictDoUpdate({
      target: [reg.conexionId, reg.proveedorCarpetaId],
      set: { nombre: sql`excluded.nombre`, padreId: sql`excluded.padre_id`, profundidad: sql`excluded.profundidad`, vistaEn: sql`excluded.vista_en` },
      setWhere: sql`${reg.padreId} IS NOT NULL`,
    }).returning();
    out.push(...filas);
  }
  return out;
}

/**
 * RN-DRVK-6: borra del registro las hijas de `padre` que NO están en `presentes` (ids del proveedor del listado COMPLETO que el
 * servidor acaba de hacer). Con `truncado` no hace nada (falla segura). El CASCADE se lleva el subárbol. Devuelve cuántas borró.
 * Log: solo uuids del registro y el conteo (Ley 1581).
 */
export async function desligarAusentes(padre: FilaCarpeta, presentes: CarpetaDriveMeta[], truncado: boolean): Promise<number> {
  if (truncado) return 0;
  const ids = [...new Set(presentes.map((h) => h.carpetaId).filter((id) => !!id))];
  const borradas = await db.delete(reg).where(and(
    eq(reg.conexionId, padre.conexionId), eq(reg.padreId, padre.id),
    ids.length ? notInArray(reg.proveedorCarpetaId, ids) : undefined,
  )).returning({ id: reg.id });
  if (borradas.length) {
    log.info({ conexionId: padre.conexionId, carpetaId: padre.id, desligadas: borradas.length }, 'subcarpetas fuera del árbol desligadas del registro');
  }
  return borradas.length;
}

/** La fila `carpetaId` SOLO si es de esa conexión; si no, 404 `CARPETA_NO_ENCONTRADA`. */
export async function filaDeCarpeta(conexionId: string, carpetaId: string): Promise<FilaCarpeta> {
  const [f] = await db.select().from(reg).where(and(eq(reg.id, carpetaId), eq(reg.conexionId, conexionId))).limit(1);
  if (!f) throw new DriveCarpetaNoEncontradaError();
  return f;
}

/** Cadena raíz → carpeta (RN-DRVK-5). Con un ciclo en el registro, se corta a {@link MAX_SALTOS} saltos. */
export async function cadenaDeCarpeta(conexionId: string, carpetaId: string): Promise<EslabonCarpeta[]> {
  const r = await db.execute(sql`
    WITH RECURSIVE cadena(id, nombre, excluida, padre_id, n) AS (
      SELECT id, nombre, excluida, padre_id, 0 FROM flito_drive_carpetas WHERE id = ${carpetaId} AND conexion_id = ${conexionId}
      UNION ALL
      SELECT c.id, c.nombre, c.excluida, c.padre_id, cadena.n + 1
        FROM flito_drive_carpetas c JOIN cadena ON c.id = cadena.padre_id
       WHERE cadena.n < ${MAX_SALTOS} AND c.conexion_id = ${conexionId}
    )
    SELECT id, nombre, excluida FROM cadena ORDER BY n DESC`);
  return filasDe(r).map((f) => ({ id: String(f.id), nombre: String(f.nombre), excluida: f.excluida === true }));
}

/** «Raíz › 2026 › Diciembre» (≤ 500, truncada por la izquierda con «… › »). `null` = la raíz. */
export function rutaDeCadena(cadena: Pick<EslabonCarpeta, 'nombre'>[]): string | null {
  if (cadena.length <= 1) return null;
  const nombres = cadena.map((e) => e.nombre);
  const completa = nombres.join(SEP_RUTA);
  if (completa.length <= RUTA_MAX) return completa;
  const prefijo = `…${SEP_RUTA}`;
  let ruta = nombres[nombres.length - 1]!;
  for (let i = nombres.length - 2; i >= 0; i--) {
    const candidata = `${nombres[i]}${SEP_RUTA}${ruta}`;
    if (candidata.length + prefijo.length > RUTA_MAX) break;
    ruta = candidata;
  }
  return `${prefijo}${ruta}`.slice(-RUTA_MAX);
}

/** OneDrive: guarda en la raíz del registro la ruta que el adaptador conoce (evita una llamada en el siguiente uso). */
export async function guardarRutaRaiz(raiz: FilaCarpeta, adaptador: Pick<DriveAdapter, 'rutaRaizConocida'>): Promise<void> {
  const ruta = adaptador.rutaRaizConocida();
  if (ruta && ruta !== raiz.rutaProveedor) {
    await db.update(reg).set({ rutaProveedor: ruta }).where(eq(reg.id, raiz.id));
    raiz.rutaProveedor = ruta;
  }
}

/** Estado del ledger de cada `fileId` de la conexión (lotes de {@link LOTE_REGISTRO}). */
export async function estadosDelLedger(conexionId: string, fileIds: string[]): Promise<Map<string, { id: string; estado: string }>> {
  const m = new Map<string, { id: string; estado: string }>();
  for (let i = 0; i < fileIds.length; i += LOTE_REGISTRO) {
    const filas = await db.select({ fileId: ledger.proveedorFileId, estado: ledger.estado, id: ledger.id }).from(ledger)
      .where(and(eq(ledger.conexionId, conexionId), inArray(ledger.proveedorFileId, fileIds.slice(i, i + LOTE_REGISTRO))));
    for (const f of filas) m.set(f.fileId, { id: f.id, estado: f.estado });
  }
  return m;
}

// ── Navegación manual (P1) ──────────────────────────────────────────────────────────────────────────────────────────
/** Sin mayúsculas ni tildes. */
export const normalizarBusqueda = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Estado del ledger → filtro de la lista (`procesando` no cae en ningún filtro). */
export function filtroDeEstado(estado: string | undefined): DriveArchivoFiltroEstado | null {
  if (estado === undefined) return 'nuevo';
  if (estado === 'completado') return 'procesado';
  if (estado === 'error' || estado === 'omitido') return estado;
  return null;
}

const ordenNombre = (a: { nombre: string }, b: { nombre: string }): number =>
  a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' });

export interface ConsultaArchivos {
  carpetaId?: string;
  estado?: DriveArchivoFiltroEstado;
  q?: string;
  limite: number;
  desde: number;
}

/**
 * `POST /conexiones/:id/archivos/buscar` → `RespuestaBuscarArchivosDrive` (RN-DRVK-1/3). Fallo del proveedor → 502/503 como el
 * resto del módulo; carpeta ajena o (OneDrive) fuera de la raíz → 404. Deja registro PII (nombres de archivo, autor y carpetas).
 */
export async function buscarArchivos(conexionId: string, c: ConsultaArchivos, req: Request): Promise<RespuestaBuscarArchivosDrive> {
  const fila = await cargarFilaActiva(conexionId);
  const raiz = await asegurarRaiz(fila);
  const carpeta = c.carpetaId ? await filaDeCarpeta(conexionId, c.carpetaId) : raiz;
  const adaptador = await crearAdaptador(fila, { rutaRaiz: raiz.rutaProveedor });
  const r = await adaptador.listarHijos(carpeta.proveedorCarpetaId, { maxElementos: NAV_MAX_ELEMENTOS });
  if (r.fueraDeRaiz) {
    log.warn({ conexionId, carpetaId: carpeta.id }, 'carpeta de Drive fuera de la raíz de la conexión');
    throw new DriveCarpetaNoEncontradaError();
  }
  await guardarRutaRaiz(raiz, adaptador);
  const hijas = await upsertHijas(fila, carpeta, r.carpetas);
  await desligarAusentes(carpeta, r.carpetas, r.truncado);
  const estados = await estadosDelLedger(conexionId, r.pdfs.map((a) => a.fileId));

  const q = c.q ? normalizarBusqueda(c.q) : null;
  const casa = (nombre: string): boolean => !q || normalizarBusqueda(nombre).includes(q);
  const pdfs = r.pdfs.filter((a) => casa(a.nombre));
  const conteos: Record<DriveArchivoFiltroEstado, number> = { nuevo: 0, procesado: 0, error: 0, omitido: 0 };
  for (const a of pdfs) {
    const f = filtroDeEstado(estados.get(a.fileId)?.estado);
    if (f) conteos[f]++;
  }
  const filtrados = c.estado ? pdfs.filter((a) => filtroDeEstado(estados.get(a.fileId)?.estado) === c.estado) : pdfs;
  const archivos: DriveArchivoDto[] = filtrados.slice(c.desde, c.desde + c.limite).map((a) => {
    const marca = estados.get(a.fileId);
    const estado = (marca?.estado as DriveArchivoEstado | undefined) ?? null;
    return {
      fileId: a.fileId, archivoId: marca?.id ?? null, nombre: a.nombre, tamanoBytes: a.tamanoBytes, modificadoEn: a.modificadoEn,
      modificadoPor: a.modificadoPor, procesado: estado === 'completado', omitido: estado === 'omitido', estado,
    };
  });

  const cadena = await cadenaDeCarpeta(conexionId, carpeta.id);
  const excluidaArriba = cadena.slice(0, -1).some((e) => e.excluida);
  const modificadaEn = new Map(r.carpetas.map((h) => [h.carpetaId, h.modificadoEn]));
  const subcarpetas: DriveCarpetaDto[] = hijas.filter((h) => casa(h.nombre)).sort(ordenNombre).slice(0, DRIVE_SUBCARPETAS_TOPE)
    .map((h) => ({
      id: h.id, nombre: h.nombre, profundidad: h.profundidad, excluida: h.excluida,
      excluidaPorAncestro: excluidaArriba || carpeta.excluida, modificadoEn: modificadaEn.get(h.proveedorCarpetaId) ?? null,
    }));

  await logPiiAccess(req, {
    resourceTipo: 'drive_secretaria_archivos', accion: 'read', camposAccedidos: ['nombre_archivo', 'modificado_por', 'nombre_carpeta'],
    motivo: `listado de carpeta de Drive de secretaría (${archivos.length} archivo(s), ${subcarpetas.length} subcarpeta(s))`,
  });
  return {
    carpeta: {
      id: carpeta.id, nombre: carpeta.nombre, profundidad: carpeta.profundidad, excluida: carpeta.excluida,
      excluidaPorAncestro: excluidaArriba, modificadoEn: null,
    },
    migas: cadena.map((e) => ({ id: e.id, nombre: e.nombre })),
    subcarpetas, archivos, total: filtrados.length, conteos, truncado: r.truncado,
  };
}

// ── Exclusiones (RN-DRVK-4) ─────────────────────────────────────────────────────────────────────────────────────────
/** `PUT /conexiones/:id/carpetas/:carpetaId/exclusion` → estado resultante. Idempotente. `audit()` sin el nombre. */
export async function fijarExclusion(
  conexionId: string, carpetaId: string, excluida: boolean, userId: number, req: Request,
): Promise<RespuestaExclusionCarpetaDrive> {
  await cargarFilaActiva(conexionId);
  const carpeta = await filaDeCarpeta(conexionId, carpetaId);
  if (carpeta.profundidad === 0) throw new DriveCarpetaRaizError();
  if (carpeta.excluida !== excluida) {
    if (excluida) {
      await db.update(reg).set({ excluida: true, excluidaPorId: userId, excluidaEn: new Date() })
        .where(and(eq(reg.id, carpetaId), eq(reg.conexionId, conexionId)));
    } else {
      await db.transaction(async (tx) => {
        await tx.update(reg).set({ excluida: false, excluidaPorId: null, excluidaEn: null })
          .where(and(eq(reg.id, carpetaId), eq(reg.conexionId, conexionId)));
        // Regla 6: ella y su subárbol registrado vuelven a pendiente (lo existente se da por visto sin OCR).
        await tx.execute(sql`
          WITH RECURSIVE sub(id, n) AS (
            SELECT id, 0 FROM flito_drive_carpetas WHERE id = ${carpetaId} AND conexion_id = ${conexionId}
            UNION ALL
            SELECT c.id, sub.n + 1 FROM flito_drive_carpetas c JOIN sub ON c.padre_id = sub.id
             WHERE sub.n < ${MAX_SALTOS} AND c.conexion_id = ${conexionId}
          )
          UPDATE flito_drive_carpetas SET linea_base_en = NULL WHERE id IN (SELECT id FROM sub)`);
      });
    }
    await audit(req, {
      action: 'update', resource: 'flito_drive_carpetas', resourceId: carpetaId,
      detail: excluida ? 'Subcarpeta de Drive excluida del procesamiento automático'
        : 'Subcarpeta de Drive reincluida en el procesamiento automático (lo existente se da por visto)',
    });
  }
  const cadena = await cadenaDeCarpeta(conexionId, carpetaId);
  return { carpetaId, excluida, excluidaPorAncestro: cadena.slice(0, -1).some((e) => e.excluida) };
}

/** `GET /conexiones/:id/carpetas/excluidas` → las subcarpetas excluidas con su ruta. Deja registro PII (nombres de carpeta). */
export async function listarExcluidas(conexionId: string, req: Request): Promise<RespuestaCarpetasExcluidasDrive> {
  await cargarFila(conexionId);
  const donde = and(eq(reg.conexionId, conexionId), eq(reg.excluida, true));
  const [filas, [tot]] = await Promise.all([
    db.select({ id: reg.id, nombre: reg.nombre }).from(reg).where(donde)
      .orderBy(desc(reg.excluidaEn), asc(reg.nombre)).limit(DRIVE_EXCLUIDAS_TOPE),
    db.select({ total: count() }).from(reg).where(donde),
  ]);
  const carpetas = [];
  for (const f of filas) {
    const ruta = rutaDeCadena(await cadenaDeCarpeta(conexionId, f.id)) ?? f.nombre;
    carpetas.push({ id: f.id, nombre: f.nombre, ruta });
  }
  await logPiiAccess(req, {
    resourceTipo: 'flito_drive_carpetas', accion: 'read', camposAccedidos: ['nombre_carpeta'],
    motivo: `subcarpetas de Drive excluidas del automático (${carpetas.length})`,
  });
  return { carpetas, total: Number(tot?.total ?? 0) };
}
