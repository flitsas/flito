/**
 * Épica #15149 (ADR-0067 D14) — recorrido del árbol de una conexión para el automático (R1: BFS por carpeta, profundidad ≤ 2).
 *
 * RN-DRVR-1 · Orden: la raíz siempre; todo el nivel 1 siempre (por `modificadoEn` desc si hay que cortar); el nivel 2 por RONDA del
 *   registro (`listada_en ASC NULLS FIRST`: las recién descubiertas primero, luego la que hace más que no se lee). Un barrido que
 *   corta por tope sigue donde quedó en el siguiente: ninguna carpeta se queda sin leer para siempre.
 * RN-DRVR-2 · Una carpeta excluida no se lista ni se baja (su subárbol hereda la exclusión). Nivel 3 o más nunca se lee en automático.
 * RN-DRVR-3 · Topes por conexión y barrido: {@link MAX_CARPETAS_POR_BARRIDO} listados, {@link MAX_PAGINAS_POR_BARRIDO} páginas,
 *   {@link LIMITE_BARRIDO} PDF considerados; por carpeta, {@link MAX_ELEMENTOS_POR_CARPETA} elementos (más → `truncado`).
 * RN-DRVR-4 · Fallos: la RAÍZ se propaga (el cron la trata como hoy: `error_acceso` / `no_configurado`). En una subcarpeta, una falla
 *   transitoria tras el reintento (429/5xx/red/timeout) CORTA el recorrido (no se sigue golpeando al proveedor; `corte =
 *   'proveedor_no_disponible'`, sin cambiar el estado de la conexión); un 403/404 (o, en OneDrive, fuera de la raíz) se salta esa
 *   carpeta y se sigue. La saltada cuenta como leída para la ronda (no bloquea el sello).
 * RN-DRVR-5 · `completo` (precondición del sello, RN-DRVC-8 regla 5): se listó la raíz y todo el nivel 1 no excluido sin corte, y
 *   en el registro no queda ninguna carpeta de profundidad 1–2 vista en este barrido, fuera de subárbol excluido, que nunca se listó.
 * RN-DRVR-6 · Desligue (RN-DRVK-6): todo listado COMPLETO de una carpeta del registro (raíz y niveles 1–2; sin `truncado` ni
 *   `fueraDeRaiz`) borra del registro las hijas que ya no aparecen. Un listado fallido o truncado no borra nada.
 * Ley 1581: el log lleva ids de conexión/registro y conteos; nunca nombres de carpeta ni ids del proveedor.
 */
import { inArray, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoDriveCarpetas, type flitoDriveConexiones } from '../../db/schema.js';
import type { ArchivoDriveMeta, DriveAdapter } from './flito-drives-secretarias.adapters.js';
import { desligarAusentes, rutaDeCadena, upsertHijas, type FilaCarpeta } from './flito-drives-secretarias.carpetas.js';
import { DriveAccesoDenegadoError } from './flito-drives-secretarias.errors.js';

/** Niveles bajo la raíz que lee el automático (decisión 2). */
export const MAX_PROFUNDIDAD_AUTO = 2;
/** Listados de carpeta por conexión y barrido (raíz incluida). */
export const MAX_CARPETAS_POR_BARRIDO = 80;
/** Páginas de listado por conexión y barrido (corte duro de llamadas). */
export const MAX_PAGINAS_POR_BARRIDO = 200;
/** Elementos que se listan de UNA carpeta (Google 10 × 1000; Graph 50 × 200). Más → la carpeta queda `truncado`. */
export const MAX_ELEMENTOS_POR_CARPETA = 10_000;
/** PDF considerados por conexión y barrido, en todo el árbol. */
export const LIMITE_BARRIDO = 5000;

const CODIGOS_TRANSITORIOS = new Set(['proveedor_no_disponible', 'timeout']);

type FilaConexion = typeof flitoDriveConexiones.$inferSelect;

/** Una carpeta leída en este barrido. */
export interface CarpetaRecorrida {
  fila: FilaCarpeta;
  /** «Raíz › 2026 › Diciembre»; `null` = raíz. */
  ruta: string | null;
  pdfs: ArchivoDriveMeta[];
  /** La carpeta superó {@link MAX_ELEMENTOS_POR_CARPETA}: nunca recibe línea base ni OCR automático (falla cerrada). */
  truncado: boolean;
  /** Se cortaron PDF por {@link LIMITE_BARRIDO}: lo visto es parcial (no recibe línea base en este barrido). */
  recortado: boolean;
}

export type CorteRecorrido = 'proveedor_no_disponible' | 'tope';

export interface ResultadoRecorrido {
  raiz: CarpetaRecorrida;
  subcarpetas: CarpetaRecorrida[];
  corte: CorteRecorrido | null;
  completo: boolean;
  /** Subcarpetas saltadas por 403/404/fuera de la raíz. */
  saltadas: number;
  listados: number;
  paginas: number;
}

const porModificacionDesc = (mod: Map<string, string | null>) => (a: FilaCarpeta, b: FilaCarpeta): number =>
  (mod.get(b.proveedorCarpetaId) ?? '').localeCompare(mod.get(a.proveedorCarpetaId) ?? '');

/** Ronda: nunca listadas primero, luego la que hace más que no se lee. */
export const porRonda = (a: FilaCarpeta, b: FilaCarpeta): number => {
  if (!a.listadaEn && !b.listadaEn) return 0;
  if (!a.listadaEn) return -1;
  if (!b.listadaEn) return 1;
  return a.listadaEn.getTime() - b.listadaEn.getTime();
};

/** ¿Queda en el registro alguna carpeta 1–2 vista en este barrido, fuera de subárbol excluido, que nunca se listó? */
async function quedanSinLeer(conexionId: string, ahora: Date): Promise<boolean> {
  const r = await db.execute(sql`
    SELECT 1 FROM flito_drive_carpetas c LEFT JOIN flito_drive_carpetas p ON p.id = c.padre_id
     WHERE c.conexion_id = ${conexionId} AND c.profundidad BETWEEN 1 AND ${MAX_PROFUNDIDAD_AUTO}
       AND c.listada_en IS NULL AND c.vista_en >= ${ahora}
       AND NOT c.excluida AND NOT coalesce(p.excluida, false)
     LIMIT 1`);
  const filas = Array.isArray(r) ? r : ((r as { rows?: unknown[] } | null)?.rows ?? []);
  return filas.length > 0;
}

/** BFS del árbol de UNA conexión (RN-DRVR-1…5). Registra lo descubierto y sella la ronda (`listada_en`). */
export async function recorrerArbol(
  conexion: FilaConexion, adaptador: Pick<DriveAdapter, 'listarHijos'>, raiz: FilaCarpeta, ahora: Date = new Date(),
): Promise<ResultadoRecorrido> {
  let paginas = 0;
  let listados = 0;
  let pdfsVistos = 0;
  let saltadas = 0;
  // En un objeto: lo muta el cierre `leer` (TS no ve esa asignación si fuera un `let` suelto).
  const estado: { corte: CorteRecorrido | null } = { corte: null };
  const leidas: string[] = [raiz.id];
  const subcarpetas: CarpetaRecorrida[] = [];

  const recortar = (pdfs: ArchivoDriveMeta[]): ArchivoDriveMeta[] => {
    const tomados = pdfs.slice(0, Math.max(0, LIMITE_BARRIDO - pdfsVistos));
    pdfsVistos += tomados.length;
    return tomados;
  };

  // Raíz: su fallo se propaga (RN-DRVR-4).
  const r0 = await adaptador.listarHijos(raiz.proveedorCarpetaId, { maxElementos: MAX_ELEMENTOS_POR_CARPETA });
  listados++;
  paginas += r0.paginas;
  const pdfsRaiz = recortar(r0.pdfs);
  const resultadoRaiz: CarpetaRecorrida = {
    fila: raiz, ruta: null, pdfs: pdfsRaiz, truncado: r0.truncado, recortado: pdfsRaiz.length < r0.pdfs.length,
  };
  const modNivel1 = new Map(r0.carpetas.map((c) => [c.carpetaId, c.modificadoEn]));
  const nivel1 = (await upsertHijas(conexion, raiz, r0.carpetas, ahora)).sort(porModificacionDesc(modNivel1));
  await desligarAusentes(raiz, r0.carpetas, r0.truncado);
  const nivel2: Array<{ fila: FilaCarpeta; padre: FilaCarpeta }> = [];

  /** Lista una subcarpeta. `false` = hay que cortar el recorrido. */
  const leer = async (c: FilaCarpeta, padre: FilaCarpeta | null): Promise<boolean> => {
    if (listados >= MAX_CARPETAS_POR_BARRIDO || paginas >= MAX_PAGINAS_POR_BARRIDO || pdfsVistos >= LIMITE_BARRIDO) {
      estado.corte = 'tope';
      return false;
    }
    let r;
    try {
      r = await adaptador.listarHijos(c.proveedorCarpetaId, { maxElementos: MAX_ELEMENTOS_POR_CARPETA });
    } catch (e) {
      if (!(e instanceof DriveAccesoDenegadoError)) throw e;
      if (CODIGOS_TRANSITORIOS.has(e.codigo)) {
        estado.corte = 'proveedor_no_disponible';
        return false;
      }
      saltadas++;
      leidas.push(c.id);
      return true;
    }
    listados++;
    paginas += r.paginas;
    leidas.push(c.id);
    if (r.fueraDeRaiz) { saltadas++; return true; }
    // El nivel 2 no registra a sus hijas (no baja), pero su listado completo sí dice cuáles ya no están.
    await desligarAusentes(c, r.carpetas, r.truncado);
    const pdfs = recortar(r.pdfs);
    const ruta = rutaDeCadena(padre ? [raiz, padre, c] : [raiz, c]);
    subcarpetas.push({ fila: c, ruta, pdfs, truncado: r.truncado, recortado: pdfs.length < r.pdfs.length });
    if (c.profundidad < MAX_PROFUNDIDAD_AUTO) {
      for (const h of await upsertHijas(conexion, c, r.carpetas, ahora)) if (!h.excluida) nivel2.push({ fila: h, padre: c });
    }
    return true;
  };

  let nivel1Completo = true;
  for (const c of nivel1) {
    if (c.excluida) continue;
    if (!(await leer(c, null))) { nivel1Completo = false; break; }
  }
  if (!estado.corte) {
    nivel2.sort((a, b) => porRonda(a.fila, b.fila));
    for (const { fila, padre } of nivel2) if (!(await leer(fila, padre))) break;
  }

  await db.update(flitoDriveCarpetas).set({ listadaEn: ahora }).where(inArray(flitoDriveCarpetas.id, leidas));
  // Un corte por tope en el nivel 2 no impide el sello (la ronda avanza entre barridos); uno del proveedor sí (barrido parcial).
  const completo = nivel1Completo && estado.corte !== 'proveedor_no_disponible' && !(await quedanSinLeer(conexion.id, ahora));
  return { raiz: resultadoRaiz, subcarpetas, corte: estado.corte, completo, saltadas, listados, paginas };
}
