import {
  DRIVE_AUTO_INTERVALO_MAX, DRIVE_AUTO_INTERVALO_MIN, DRIVE_ETIQUETA_MAX, getOrganismoByCodigo,
  type CrearConexionDriveBody, type DriveArchivoDto, type DriveArchivoFiltroEstado, type DriveAutoModo, type DriveCarpetaDto,
  type DriveCarpetaExcluidaDto, type DriveClasificacion, type DriveConcepto, type DriveConexionDto, type DriveEstadoConexion, type DriveHistorialItemDto, type DriveModoAcceso, type DriveProveedor,
  type DriveTramiteResultado, type EditarConexionDriveBody,
} from '@operaciones/shared-types';
import { ApiError } from './api';
import type { ChipTone } from '../components/flit/StatusChip';

// Épica #15149 — helpers puros de la página «Drives y secretarías» (copy, validación espejo del servidor, armado de
// cuerpos). Nada de esto toca la red ni la consola: las credenciales viven solo en el estado del formulario.

export const RUTA_DRIVES_SECRETARIAS = '/flito/drives-secretarias';

export const ETIQUETA_PROVEEDOR: Record<DriveProveedor, string> = { google: 'Google Drive', onedrive: 'OneDrive' };
export const ETIQUETA_PROVEEDOR_CORTA: Record<DriveProveedor, string> = { google: 'Google', onedrive: 'OneDrive' };

export const ETIQUETA_ESTADO: Record<DriveEstadoConexion, string> = {
  activa: 'Activa', pausada: 'Pausada', error_acceso: 'Sin acceso', desactivada: 'Desactivada',
};
export const TONO_ESTADO: Record<DriveEstadoConexion, ChipTone> = {
  activa: 'success', pausada: 'draft', error_acceso: 'danger', desactivada: 'neutral',
};

export const ETIQUETA_MODO_ACCESO: Record<DriveModoAcceso, string> = {
  identidad_flito: 'Identidad de FLITO', credenciales_propias: 'Credenciales de la secretaría',
};

export const ETIQUETA_CLASIFICACION: Record<DriveClasificacion, string> = {
  derechos: 'Derechos', impuestos_suelto: 'Impuestos (recibo suelto)', impuestos_consolidado: 'Impuestos (consolidado)', desconocido: 'Sin clasificar',
};
export const ETIQUETA_CONCEPTO: Record<DriveConcepto, string> = { derechos: 'Derechos', impuestos: 'Impuestos' };
export const ETIQUETA_TRAMITE_RESULTADO: Record<DriveTramiteResultado, string> = {
  aplicado: 'Aplicado', duplicado: 'Ya estaba aplicado', sin_coincidencia: 'Sin trámite coincidente', omitido: 'Omitido', error: 'Con error',
};

export const nombreOrganismo = (codigo: string): string => getOrganismoByCodigo(codigo)?.nombre ?? `Organismo ${codigo}`;
export const ciudadOrganismo = (codigo: string): string => getOrganismoByCodigo(codigo)?.ciudad ?? '';

// ── Automático ────────────────────────────────────────────────────────────────────────────────────────────────────
export const HORAS_DEL_DIA = Array.from({ length: 24 }, (_, h) => h);
export const textoHora = (h: number): string => `${String(h).padStart(2, '0')}:00`;

function textoIntervalo(min: number): string {
  if (min % 60 === 0) { const h = min / 60; return h === 1 ? 'cada hora' : `cada ${h} h`; }
  return `cada ${min} min`;
}

/** «Manual», «Auto · 06:00», «Auto · cada 2 h». */
export function resumenAutomatico(c: Pick<DriveConexionDto, 'automatico' | 'autoModo' | 'autoHora' | 'autoIntervaloMinutos'>): string {
  if (!c.automatico) return 'Manual';
  if (c.autoModo === 'hora_fija' && c.autoHora !== null) return `Auto · ${textoHora(c.autoHora)}`;
  if (c.autoModo === 'intervalo' && c.autoIntervaloMinutos !== null) return `Auto · ${textoIntervalo(c.autoIntervaloMinutos)}`;
  return 'Auto';
}

/** Para la ficha del detalle. */
export function descripcionAutomatico(c: Pick<DriveConexionDto, 'automatico' | 'autoModo' | 'autoHora' | 'autoIntervaloMinutos'>): string {
  if (!c.automatico) return 'Apagado';
  if (c.autoModo === 'hora_fija' && c.autoHora !== null) return `Todos los días a las ${textoHora(c.autoHora)}`;
  if (c.autoModo === 'intervalo' && c.autoIntervaloMinutos !== null) return `Se revisa ${textoIntervalo(c.autoIntervaloMinutos)}`;
  return 'Encendido';
}

export function errorDeIntervalo(valor: string): string | null {
  const n = Number(valor);
  if (valor.trim() === '' || !Number.isInteger(n) || n < DRIVE_AUTO_INTERVALO_MIN) return `Indica al menos ${DRIVE_AUTO_INTERVALO_MIN} minutos.`;
  if (n > DRIVE_AUTO_INTERVALO_MAX) return `Indica como máximo ${DRIVE_AUTO_INTERVALO_MAX} minutos (un día).`;
  return null;
}

// ── Formato ───────────────────────────────────────────────────────────────────────────────────────────────────────
export function formatoTamano(bytes: number | null): string {
  if (bytes === null || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function fechaCorta(iso: string | null): string {
  if (!iso) return '—';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '—';
  return t.toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Enlace «Ver trámite»: la placa solo viaja en este href (patrón de Comprobantes), nunca en la URL de la página. */
export const hrefVerTramite = (placa: string): string => `/flito/tramites?placa=${encodeURIComponent(placa)}`;

// ── Archivos ──────────────────────────────────────────────────────────────────────────────────────────────────────
export type EstadoVistaArchivo = 'nuevo' | 'visto' | 'procesando' | 'procesado' | 'error';
export const ETIQUETA_ESTADO_ARCHIVO: Record<EstadoVistaArchivo, string> = {
  nuevo: 'Nuevo', visto: 'Visto', procesando: 'Procesando', procesado: 'Procesado', error: 'Error',
};
export const TONO_ESTADO_ARCHIVO: Record<EstadoVistaArchivo, ChipTone> = {
  nuevo: 'active', visto: 'draft', procesando: 'warning', procesado: 'success', error: 'danger',
};

export function estadoVistaArchivo(a: Pick<DriveArchivoDto, 'procesado' | 'omitido' | 'estado'>): EstadoVistaArchivo {
  if (a.estado === 'procesando') return 'procesando';
  if (a.estado === 'error') return 'error';
  if (a.procesado || a.estado === 'completado') return 'procesado';
  if (a.omitido || a.estado === 'omitido') return 'visto';
  return 'nuevo';
}

// ── Carpetas (subcarpetas, Épica #15149 PR-b) ────────────────────────────────────────────────────────────────────
export const NOMBRE_RAIZ = 'Carpeta raíz';
/** El automático lee la raíz y hasta 2 niveles de subcarpetas (RN-DRVC-8). */
export const NIVELES_AUTOMATICO = 2;
const SEP = ' › ';

export type FiltroEstadoPdf = 'todos' | DriveArchivoFiltroEstado;
/** «omitido» se rotula «Vistos»: es el nombre que ya muestra el chip de la fila (decisión 9). */
export const OPCIONES_ESTADO_PDF: ReadonlyArray<{ valor: FiltroEstadoPdf; etiqueta: string }> = [
  { valor: 'todos', etiqueta: 'Todos' }, { valor: 'nuevo', etiqueta: 'Nuevos' }, { valor: 'procesado', etiqueta: 'Procesados' },
  { valor: 'error', etiqueta: 'Con error' }, { valor: 'omitido', etiqueta: 'Vistos' },
];
const PLURAL_ESTADO: Record<DriveArchivoFiltroEstado, string> = { nuevo: 'nuevos', procesado: 'procesados', error: 'con error', omitido: 'vistos' };

/** Nombre visible de una carpeta: la raíz siempre es «Carpeta raíz» (su nombre en el proveedor no aporta). */
export const nombreCarpeta = (c: Pick<DriveCarpetaDto, 'profundidad' | 'nombre'>): string => (c.profundidad === 0 ? NOMBRE_RAIZ : c.nombre);

/** Copy del vacío por búsqueda o filtro. El término lo escribió el usuario: se muestra, nunca se loguea ni va a la URL. */
export function textoSinResultados(q: string, estado: FiltroEstadoPdf): string {
  const etiqueta = OPCIONES_ESTADO_PDF.find((o) => o.valor === estado)?.etiqueta ?? '';
  if (q !== '' && estado !== 'todos') return `Ningún PDF coincide con «${q}» en ${etiqueta}.`;
  if (q !== '') return `Ningún PDF coincide con «${q}».`;
  return estado === 'todos' ? 'No hay PDF en esta carpeta.' : `No hay PDF ${PLURAL_ESTADO[estado]} en esta carpeta.`;
}

const cuenta = (n: number, uno: string, varios: string): string => (n === 1 ? `1 ${uno}` : `${n} ${varios}`);

/** Anuncio polite al cargar una carpeta: «Diciembre: 2 subcarpetas y 61 PDF.» */
export function anuncioCarpeta(nombre: string, subcarpetas: number, pdf: number): string {
  if (subcarpetas === 0 && pdf === 0) return `${nombre} está vacía.`;
  if (subcarpetas === 0) return `${nombre}: ${pdf} PDF.`;
  if (pdf === 0) return `${nombre}: ${cuenta(subcarpetas, 'subcarpeta', 'subcarpetas')}.`;
  return `${nombre}: ${cuenta(subcarpetas, 'subcarpeta', 'subcarpetas')} y ${pdf} PDF.`;
}

/** «Raíz › 2026 › Diciembre» (o ya cortada por la izquierda, «… › Diciembre › Semana 1») → tramos bajo la raíz. */
function tramosBajoRaiz(ruta: string): { tramos: string[]; cortada: boolean } {
  const partes = ruta.split('›').map((p) => p.trim()).filter((p) => p !== '');
  if (partes[0] === '…') return { tramos: partes.slice(1), cortada: true };
  return { tramos: partes.slice(1), cortada: false };
}

/**
 * Ruta corta de una carpeta (historial, resumen de excluidas): los 2 últimos tramos bajo la raíz, con «… › » si hay más.
 * `null` = raíz: el ledger deja NULL para la raíz, que es también donde estaba todo lo procesado antes de las subcarpetas.
 */
export function rutaCortaCarpeta(ruta: string | null): string {
  if (!ruta) return NOMBRE_RAIZ;
  const { tramos, cortada } = tramosBajoRaiz(ruta);
  if (tramos.length === 0) return NOMBRE_RAIZ;
  return `${cortada || tramos.length > 2 ? `…${SEP}` : ''}${tramos.slice(-2).join(SEP)}`;
}

/** Ruta completa para el lector de pantalla y la modal de detalle: «Carpeta raíz › 2026 › Diciembre». */
export function rutaCompletaCarpeta(ruta: string | null): string {
  if (!ruta) return NOMBRE_RAIZ;
  const { tramos, cortada } = tramosBajoRaiz(ruta);
  return [cortada ? '…' : NOMBRE_RAIZ, ...tramos].join(SEP);
}

/** Resumen del bloque Automático: hasta 3 rutas cortas («2025 · 2026 › Marzo») o la cifra. `null` = no hay excluidas. */
export function resumenExcluidas(carpetas: ReadonlyArray<Pick<DriveCarpetaExcluidaDto, 'ruta'>>, total: number):
  { tipo: 'rutas'; texto: string } | { tipo: 'cifra'; texto: string } | null {
  if (total === 0) return null;
  if (total > 3 || carpetas.length < total) return { tipo: 'cifra', texto: `No lee ${cuenta(total, 'subcarpeta', 'subcarpetas')}.` };
  return { tipo: 'rutas', texto: carpetas.map((c) => rutaCortaCarpeta(c.ruta)).join(' · ') };
}

/** Subcarpetas con la modificación más reciente primero (el mes en curso arriba); sin fecha, al final y por nombre. */
export function ordenarSubcarpetas<T extends Pick<DriveCarpetaDto, 'nombre' | 'modificadoEn'>>(lista: readonly T[]): T[] {
  return [...lista].sort((a, b) => {
    const ta = a.modificadoEn ? Date.parse(a.modificadoEn) : Number.NEGATIVE_INFINITY;
    const tb = b.modificadoEn ? Date.parse(b.modificadoEn) : Number.NEGATIVE_INFINITY;
    if (ta !== tb) return tb - ta;
    return a.nombre.localeCompare(b.nombre, 'es');
  });
}

/** Resultado (OK / Error / …) de una fila del historial. */
export const ETIQUETA_RESULTADO: Record<DriveHistorialItemDto['estado'], string> = {
  completado: 'OK', error: 'Error', procesando: 'En proceso', omitido: 'Visto',
};
export const TONO_RESULTADO: Record<DriveHistorialItemDto['estado'], ChipTone> = {
  completado: 'success', error: 'danger', procesando: 'warning', omitido: 'draft',
};

/** Una frase de producto: nunca el mensaje crudo del API ni la telemetría del OCR. */
export function resumenHistorial(h: Pick<DriveHistorialItemDto, 'estado' | 'numTramites' | 'clasificacion'>): string {
  if (h.estado === 'procesando') return 'Se está procesando.';
  if (h.estado === 'omitido') return 'Marcado como visto; no se procesó.';
  if (h.estado === 'error') return 'No se pudo leer este PDF.';
  if (h.clasificacion === 'desconocido') return 'No se reconoció el tipo de documento.';
  if (h.numTramites === 0) return 'No se encontró trámite.';
  return h.numTramites === 1 ? 'Asociado a 1 trámite.' : `Asociado a ${h.numTramites} trámites.`;
}

// ── Errores ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const esNoDisponible = (e: unknown): boolean => e instanceof ApiError && e.status === 503;
export const esLimiteDeUso = (e: unknown): boolean => e instanceof ApiError && e.status === 429;
export const esSinImplementar = (e: unknown): boolean => e instanceof ApiError && e.status === 501;

export function motivoDe(e: unknown): string | null {
  if (!(e instanceof ApiError)) return null;
  const m = (e.rawDetails as { motivo?: unknown } | null | undefined)?.motivo;
  return typeof m === 'string' ? m : null;
}

/** Mensajes de campo del 400 (el servidor jamás repite el valor recibido). */
export function mensajesDeCampos(e: unknown): string[] {
  if (!(e instanceof ApiError) || e.status !== 400) return [];
  const campos = (e.rawDetails as { campos?: unknown } | null | undefined)?.campos;
  if (!Array.isArray(campos)) return [];
  return campos.map((c) => (c as { mensaje?: unknown }).mensaje).filter((m): m is string => typeof m === 'string' && m !== '');
}

// ── Formulario de alta / edición ─────────────────────────────────────────────────────────────────────────────────
export interface FormConexion {
  organismoCodigo: string;
  proveedor: DriveProveedor;
  modoAcceso: DriveModoAcceso;
  etiqueta: string;
  /** Google: ID o enlace de la carpeta. */
  carpetaGoogle: string;
  /** OneDrive: enlace que se resuelve a site/drive/item. */
  enlace: string;
  siteId: string;
  driveId: string;
  itemId: string;
  webUrl: string;
  tenantId: string;
  clientId: string;
  clientSecret: string;
  credencialesJson: string;
  pausada: boolean;
  /** Edición: la conexión ya tiene credenciales; solo se envían si se pide reemplazarlas. */
  reemplazarCredenciales: boolean;
}

export const formVacio = (): FormConexion => ({
  organismoCodigo: '', proveedor: 'google', modoAcceso: 'identidad_flito', etiqueta: '', carpetaGoogle: '', enlace: '', siteId: '',
  driveId: '', itemId: '', webUrl: '', tenantId: '', clientId: '', clientSecret: '', credencialesJson: '', pausada: false,
  reemplazarCredenciales: false,
});

export function formDesdeConexion(c: DriveConexionDto): FormConexion {
  return {
    ...formVacio(), organismoCodigo: c.organismoCodigo, proveedor: c.proveedor, modoAcceso: c.modoAcceso, etiqueta: c.etiqueta,
    carpetaGoogle: c.googleFolderId ?? '', siteId: c.onedriveSiteId ?? '', driveId: c.onedriveDriveId ?? '',
    itemId: c.onedriveItemId ?? '', webUrl: c.onedriveWebUrl ?? '', pausada: c.estado === 'pausada',
  };
}

/**
 * Acepta el ID suelto o enlaces comunes de carpeta:
 * `/drive/folders/<id>`, `/drive/u/0/folders/<id>`, `open?id=<id>`, `?id=<id>`.
 * Devuelve `null` si no encuentra un ID válido. No hace falta Graph Explorer ni sacar IDs a mano.
 */
export function extraerGoogleFolderId(texto: string): string | null {
  const t = texto.trim();
  if (t === '') return null;
  const m =
    /\/(?:drive\/(?:u\/\d+\/)?)?folders\/([A-Za-z0-9_-]+)/.exec(t)
    ?? /(?:\/open\?|[?&])id=([A-Za-z0-9_-]+)/.exec(t)
    ?? /\/folders\/([A-Za-z0-9_-]+)/.exec(t);
  const id = m ? m[1] : t;
  return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null;
}

/** `null` si el JSON parece una cuenta de servicio completa; si no, el copy (nunca incluye el contenido pegado). */
export function errorDeCredencialesGoogle(texto: string): string | null {
  if (texto.trim() === '') return 'Pega el JSON de la cuenta de servicio.';
  try {
    const j = JSON.parse(texto) as { type?: unknown; client_email?: unknown; private_key?: unknown };
    if (j.type !== 'service_account' || typeof j.client_email !== 'string' || typeof j.private_key !== 'string') {
      return 'Ese JSON no es de una cuenta de servicio. Pega el archivo completo que descargó la secretaría.';
    }
    return null;
  } catch {
    return 'Ese texto no es un JSON válido. Pega el archivo completo, sin recortarlo.';
  }
}

export type ErroresForm = Partial<Record<'organismo' | 'etiqueta' | 'carpeta' | 'enlace' | 'driveId' | 'itemId' | 'tenantId' | 'clientId' | 'clientSecret' | 'credencialesJson', string>>;

export function validarForm(f: FormConexion, edicion: boolean): ErroresForm {
  const e: ErroresForm = {};
  if (!/^[0-9]{5}$/.test(f.organismoCodigo)) e.organismo = 'Elige el organismo de la secretaría.';
  if (f.etiqueta.trim().length > DRIVE_ETIQUETA_MAX) e.etiqueta = `Usa hasta ${DRIVE_ETIQUETA_MAX} caracteres.`;
  if (f.proveedor === 'google') {
    if (extraerGoogleFolderId(f.carpetaGoogle) === null) e.carpeta = 'Pega el ID o el enlace de la carpeta de Google Drive.';
  } else {
    if (f.driveId.trim() === '') e.driveId = 'Resuelve el enlace o indica el ID del drive.';
    if (f.itemId.trim() === '') e.itemId = 'Resuelve el enlace o indica el ID de la carpeta.';
  }
  if (f.modoAcceso === 'credenciales_propias' && (!edicion || f.reemplazarCredenciales)) {
    if (f.proveedor === 'google') {
      const err = errorDeCredencialesGoogle(f.credencialesJson);
      if (err) e.credencialesJson = err;
    } else {
      if (f.tenantId.trim() === '') e.tenantId = 'Indica el identificador del inquilino.';
      if (f.clientId.trim() === '') e.clientId = 'Indica el identificador de la aplicación.';
      if (f.clientSecret.trim() === '') e.clientSecret = 'Indica el secreto de cliente.';
    }
  }
  return e;
}

const opcional = (v: string): string | null => (v.trim() === '' ? null : v.trim());

/** Cuerpo del alta según proveedor y modo. La etiqueta, si se deja vacía, es el nombre del organismo. */
export function cuerpoAlta(f: FormConexion): CrearConexionDriveBody {
  const base = { etiqueta: f.etiqueta.trim() || nombreOrganismo(f.organismoCodigo).slice(0, DRIVE_ETIQUETA_MAX), organismoCodigo: f.organismoCodigo };
  if (f.proveedor === 'google') {
    const googleFolderId = extraerGoogleFolderId(f.carpetaGoogle) ?? '';
    return f.modoAcceso === 'identidad_flito'
      ? { ...base, proveedor: 'google', modoAcceso: 'identidad_flito', googleFolderId }
      : { ...base, proveedor: 'google', modoAcceso: 'credenciales_propias', googleFolderId, credencialesJson: f.credencialesJson };
  }
  const carpeta = { onedriveSiteId: opcional(f.siteId), onedriveDriveId: f.driveId.trim(), onedriveItemId: f.itemId.trim(), onedriveWebUrl: opcional(f.webUrl) };
  return f.modoAcceso === 'identidad_flito'
    ? { ...base, proveedor: 'onedrive', modoAcceso: 'identidad_flito', ...carpeta }
    : {
      ...base, proveedor: 'onedrive', modoAcceso: 'credenciales_propias', ...carpeta,
      credenciales: { tenantId: f.tenantId.trim(), clientId: f.clientId.trim(), clientSecret: f.clientSecret },
    };
}

/** Edición parcial: solo lo que cambió respecto a la conexión (no se reenvían IDs iguales ni secretos sin pedirlo). */
export function cuerpoEdicion(f: FormConexion, c: DriveConexionDto): EditarConexionDriveBody {
  const b: EditarConexionDriveBody = {};
  if (f.organismoCodigo !== c.organismoCodigo) b.organismoCodigo = f.organismoCodigo;
  const etiqueta = f.etiqueta.trim();
  if (etiqueta !== '' && etiqueta !== c.etiqueta) b.etiqueta = etiqueta;
  if (f.pausada !== (c.estado === 'pausada')) b.estado = f.pausada ? 'pausada' : 'activa';
  if (f.proveedor === 'google') {
    const id = extraerGoogleFolderId(f.carpetaGoogle);
    if (id && id !== c.googleFolderId) b.googleFolderId = id;
    if (f.reemplazarCredenciales) b.credencialesJson = f.credencialesJson;
  } else {
    if (f.driveId.trim() !== (c.onedriveDriveId ?? '')) b.onedriveDriveId = f.driveId.trim();
    if (f.itemId.trim() !== (c.onedriveItemId ?? '')) b.onedriveItemId = f.itemId.trim();
    if (opcional(f.siteId) !== c.onedriveSiteId) b.onedriveSiteId = opcional(f.siteId);
    if (opcional(f.webUrl) !== c.onedriveWebUrl) b.onedriveWebUrl = opcional(f.webUrl);
    if (f.reemplazarCredenciales) b.credenciales = { tenantId: f.tenantId.trim(), clientId: f.clientId.trim(), clientSecret: f.clientSecret };
  }
  return b;
}

export type { DriveAutoModo };
