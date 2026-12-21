/**
 * Épica #15149 (ADR-0067 D2/D4/D12, bloque 2) — interfaz común de los adaptadores de Drive y su fábrica.
 *
 * Un adaptador habla con UN proveedor (Google Drive o OneDrive/SharePoint vía Graph) sobre el árbol de UNA conexión: `listarPdfs`
 * (solo la raíz, para `probar`), `listarHijos` (una carpeta: PDF + subcarpetas, paginado con tope), `metaArchivo`/`descargar` (con
 * guarda de carpeta) y `probar`. Quien lo usa (servicio, pipeline, cron) no sabe de proveedores.
 *
 * Reglas comunes (Ley 1581 / secretos):
 *   · Solo PDF (D8): el filtro vive en el adaptador, no en quien lista.
 *   · Toda falla del proveedor sale como UN error propio del módulo con un CÓDIGO corto (`acceso_denegado`, `carpeta_no_encontrada`,
 *     `credenciales_invalidas`, `proveedor_no_disponible`, `timeout`…) — NUNCA el cuerpo ni el mensaje del proveedor, ni
 *     credenciales, ni ids de carpeta. Falta de identidad global → `DriveSecretariasNoConfiguradoError` (503).
 *   · Timeouts en cada llamada y reintento ACOTADO solo ante fallas transitorias (red, 429, 5xx): 1 reintento.
 *   · `metaArchivo`/`descargar` solo entregan archivos que cuelgan de la carpeta indicada, y el proveedor lo confirma en la misma
 *     llamada (un `fileId` ajeno no se baja). Quién garantiza que esa carpeta es del árbol de la conexión: el registro
 *     `flito_drive_carpetas` (D14) y, en OneDrive, además la ruta dentro de la raíz (`rutaDentroDeRaiz`).
 *   · Atajos de Google (`application/vnd.google-apps.*`) y elementos remotos de Graph (`remoteItem`) NO se siguen nunca (D14).
 */
import { DRIVE_PROBAR_MAX_ARCHIVOS } from '@operaciones/shared-types';
import type { flitoDriveConexiones } from '../../db/schema.js';
import { descifrarCredenciales } from './flito-drives-secretarias.cifrado.js';
import { DriveAccesoDenegadoError } from './flito-drives-secretarias.errors.js';

/** Un PDF de la carpeta (metadatos; sin contenido). */
export interface ArchivoDriveMeta {
  /** Google fileId / Graph itemId. */
  fileId: string;
  nombre: string;
  tamanoBytes: number | null;
  modificadoEn: string | null;
  /** Cuasi-PII (nombre de quien tocó el archivo): no se loguea. */
  modificadoPor: string | null;
}

/** Una subcarpeta del listado (metadatos; el id del proveedor NUNCA sale al cliente). */
export interface CarpetaDriveMeta {
  /** Google folderId / Graph itemId. */
  carpetaId: string;
  /** Cuasi-PII (puede nombrar personas o placas): no se loguea. */
  nombre: string;
  modificadoEn: string | null;
}

/** Resultado de listar UNA carpeta (hijos directos). */
export interface ResultadoListarHijos {
  pdfs: ArchivoDriveMeta[];
  carpetas: CarpetaDriveMeta[];
  /** Hubo más elementos que el tope pedido: el listado es parcial. */
  truncado: boolean;
  /** Páginas pedidas al proveedor (tope por barrido del cron). */
  paginas: number;
  /** OneDrive: la carpeta quedó FUERA de la raíz de la conexión (ruta). El llamador responde 404. Google: siempre `false`. */
  fueraDeRaiz: boolean;
}

export interface OpcionesListarHijos {
  /** Elementos (de todo tipo) que se listan como máximo; el resto marca `truncado`. */
  maxElementos: number;
}

export interface ResultadoProbarAdaptador {
  ok: boolean;
  archivosPdf: number;
  /** Nombres de ejemplo (cuasi-identificadores: no se loguean). */
  muestra: string[];
  /** Código corto del fallo, `null` si ok. */
  errorCodigo: string | null;
}

export interface DriveAdapter {
  /** PDF de la RAÍZ (más recientes primero), hasta `limite`. Lo usa `probar`. Lanza `Drive*Error`. */
  listarPdfs(limite?: number): Promise<ArchivoDriveMeta[]>;
  /** Hijos directos de una carpeta del árbol: PDF (más recientes primero) y subcarpetas navegables. Lanza `Drive*Error`. */
  listarHijos(carpetaProveedorId: string, opts: OpcionesListarHijos): Promise<ResultadoListarHijos>;
  /** Metadatos de un PDF SOLO si cuelga de `carpetaProveedorId` (guarda); si no, `DriveAccesoDenegadoError('carpeta_no_encontrada')`. */
  metaArchivo(fileId: string, carpetaProveedorId: string): Promise<ArchivoDriveMeta>;
  /** Baja un PDF de la carpeta (misma guarda). Lanza `Drive*Error`; el tope de tamaño lo aplica el adaptador cuando el proveedor lo informa. */
  descargar(fileId: string, carpetaProveedorId: string): Promise<{ buffer: Buffer; nombre: string; meta: ArchivoDriveMeta }>;
  /** OneDrive: ruta de la raíz que el adaptador conoce (para guardarla en el registro). Google: `null`. */
  rutaRaizConocida(): string | null;
  /** Lista hasta `max` PDF y devuelve el resultado SIN lanzar por fallas del proveedor (las deja en `errorCodigo`). */
  probar(max?: number): Promise<ResultadoProbarAdaptador>;
}

/** Tope de bytes de un PDF de Drive. Más alto que el de la carga manual (15 MiB): un consolidado escaneado de ~100 páginas pesa más. */
export const MAX_BYTES_PDF = 40 * 1024 * 1024;
/** Cuántos PDF pide `listarPdfs` por defecto. */
export const LIMITE_LISTADO_DEFECTO = 500;

export const ES_PDF = /\.pdf$/i;
/** Todo lo nativo de Google (atajos, Docs, carpetas): nunca es un PDF descargable (D14). */
export const PREFIJO_MIME_GOOGLE = 'application/vnd.google-apps.';
export const MIME_PDF = 'application/pdf';

/** Ajustes de red/reintento. Mutable solo para que los tests no esperen de verdad. */
export const ajustesAdaptadores = { esperaReintentoMs: 400, timeoutListaMs: 20_000, timeoutDescargaMs: 60_000 };

const esperar = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/** Falla del proveedor ya traducida, con la señal de si vale la pena reintentar. */
export class FallaProveedor extends Error {
  readonly transitoria: boolean;
  readonly codigo: string;
  constructor(codigo: string, transitoria: boolean) {
    super(`Falla del proveedor de Drive (${codigo})`);
    this.name = 'FallaProveedor';
    this.codigo = codigo;
    this.transitoria = transitoria;
  }
}

/**
 * Ejecuta `fn` con timeout; reintenta UNA vez si `traducir` la declara transitoria. Siempre termina en `DriveAccesoDenegadoError`
 * con el código corto (nunca el error original).
 */
export async function conTimeoutYReintento<T>(
  fn: () => Promise<T>, traducir: (e: unknown) => FallaProveedor, timeoutMs: number,
): Promise<T> {
  let ultima: FallaProveedor | null = null;
  for (let intento = 0; intento < 2; intento++) {
    if (intento > 0) await esperar(ajustesAdaptadores.esperaReintentoMs);
    let temporizador: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        fn(),
        new Promise<never>((_, rechazar) => { temporizador = setTimeout(() => rechazar(new FallaProveedor('timeout', true)), timeoutMs); }),
      ]);
    } catch (e) {
      ultima = e instanceof FallaProveedor ? e : traducir(e);
      if (!ultima.transitoria) break;
    } finally {
      if (temporizador) clearTimeout(temporizador);
    }
  }
  throw new DriveAccesoDenegadoError(ultima?.codigo ?? 'proveedor_no_disponible');
}

/** `probar` genérico: lista y traduce el fallo a código corto. Nunca lanza por el proveedor. */
export async function probarListando(adaptador: Pick<DriveAdapter, 'listarPdfs'>, max = DRIVE_PROBAR_MAX_ARCHIVOS): Promise<ResultadoProbarAdaptador> {
  try {
    const pdfs = await adaptador.listarPdfs(max);
    return { ok: true, archivosPdf: pdfs.length, muestra: pdfs.slice(0, 5).map((a) => a.nombre), errorCodigo: null };
  } catch (e) {
    if (e instanceof DriveAccesoDenegadoError) return { ok: false, archivosPdf: 0, muestra: [], errorCodigo: e.codigo };
    throw e;
  }
}

/**
 * Segmentos de una ruta CRUDA de Graph, cada uno decodificado por separado (se parte por `/` ANTES de decodificar: un `%2F` queda
 * dentro de su segmento y no fabrica otro). Las barras finales sobran. `null` si algún segmento no decodifica (URI mal formada).
 */
export function segmentosDeRuta(ruta: string): string[] | null {
  const crudos = ruta.split('/');
  while (crudos.length > 1 && crudos[crudos.length - 1] === '') crudos.pop();
  const out: string[] = [];
  for (const s of crudos) {
    try {
      out.push(decodeURIComponent(s));
    } catch {
      return null;
    }
  }
  return out;
}

/**
 * ¿La ruta cruda de Graph `ruta` está dentro de `rutaRaiz` (también cruda)? Los segmentos de la raíz deben ser PREFIJO EXACTO de
 * los de la ruta: `/Raiz2` no está dentro de `/Raiz`, ni la hermana `Raiz%2Fx` (un solo segmento «Raiz/x»). Un segmento mal
 * codificado en cualquiera de las dos rechaza (falla cerrada).
 */
export function rutaDentroDeRaiz(ruta: string | null | undefined, rutaRaiz: string | null | undefined): boolean {
  if (!ruta || !rutaRaiz) return false;
  const r = segmentosDeRuta(ruta);
  const raiz = segmentosDeRuta(rutaRaiz);
  if (!r || !raiz || r.length < raiz.length) return false;
  return raiz.every((s, i) => s === r[i]);
}

type FilaConexion = typeof flitoDriveConexiones.$inferSelect;
/** Lo que necesita la fábrica de una fila del catálogo. */
export type FilaAdaptable = Pick<FilaConexion,
  'id' | 'proveedor' | 'modoAcceso' | 'credencialesCifradas' | 'googleFolderId' | 'onedriveDriveId' | 'onedriveItemId'>;

/** Descifra y parsea las credenciales propias de la fila (JSON). Blob ilegible → `credenciales_invalidas` (sin detalle). */
export function credencialesDeFila(fila: FilaAdaptable): Record<string, unknown> {
  if (!fila.credencialesCifradas) throw new DriveAccesoDenegadoError('credenciales_invalidas');
  // Un `DrivesEncKeyError` (llave del ambiente ausente o inválida) se deja pasar: es 503, no un fallo de la secretaría.
  const plano = descifrarCredenciales(fila.credencialesCifradas, fila.id, fila.proveedor);
  try {
    const o = JSON.parse(plano) as unknown;
    if (o && typeof o === 'object' && !Array.isArray(o)) return o as Record<string, unknown>;
  } catch { /* cae abajo */ }
  throw new DriveAccesoDenegadoError('credenciales_invalidas');
}

/** Id de la carpeta raíz de la conexión en el proveedor. */
export function carpetaRaizProveedorId(fila: Pick<FilaConexion, 'proveedor' | 'googleFolderId' | 'onedriveItemId'>): string {
  const id = fila.proveedor === 'google' ? fila.googleFolderId : fila.onedriveItemId;
  if (!id) throw new DriveAccesoDenegadoError('carpeta_no_encontrada');
  return id;
}

/** Lo que el llamador ya sabe de la raíz (OneDrive: su ruta guardada en el registro; evita una llamada). */
export interface SemillaAdaptador { rutaRaiz?: string | null }

/** Fábrica: el adaptador del proveedor de la fila. (Importación diferida de los módulos para no acoplar cargas.) */
export async function crearAdaptador(fila: FilaAdaptable, semilla: SemillaAdaptador = {}): Promise<DriveAdapter> {
  if (fila.proveedor === 'google') {
    const { crearAdaptadorGoogle } = await import('./flito-drives-secretarias.google.js');
    return crearAdaptadorGoogle(fila);
  }
  const { crearAdaptadorOnedrive } = await import('./flito-drives-secretarias.onedrive.js');
  return crearAdaptadorOnedrive(fila, semilla);
}
