// Épica #14548 (ADR-0051), bloque C1 — Llamadas del visor de consumo de IA (`/api/ia-consumo`), solo por `api`.
// Los filtros viajan en el CUERPO (AGENTS §14): ningún dato personal ni de filtro va en la URL. Bloque C2: el contenido
// con motivo (aquí) y la exportación CSV (`components/ia-consumo/ExportarConsumo.tsx`, por `api.downloadPostNamed`).
import {
  IA_MOTIVO_MAX, IA_MOTIVO_MIN,
  type IaBusquedaCuerpo, type IaBusquedaRespuesta, type IaCatalogos, type IaContenidoRespuesta, type IaRegistroDetalle,
} from '@operaciones/shared-types';
import { api, ApiError } from './api';

export const iaConsumoApi = {
  catalogos: () => api.get<IaCatalogos>('/ia-consumo/catalogos'),
  buscar: (cuerpo: IaBusquedaCuerpo) => api.post<IaBusquedaRespuesta>('/ia-consumo/registros/buscar', cuerpo),
  detalle: (id: string) => api.get<IaRegistroDetalle>(`/ia-consumo/registros/${encodeURIComponent(id)}`),
  /** El texto de la llamada. El motivo va en el cuerpo y queda en la auditoría de accesos con el usuario. */
  contenido: (id: string, motivo: string) =>
    api.post<IaContenidoRespuesta>(`/ia-consumo/registros/${encodeURIComponent(id)}/contenido`, { motivo }),
};

// ── Motivo del acceso al contenido (C2-01) ─────────────────────────────────────────────────────────────────────

/** El motivo tal como se envía: sin caracteres de control (saltos de línea → espacio) y recortado. */
export function normalizarMotivo(texto: string): string {
  // eslint-disable-next-line no-control-regex
  return texto.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
}

/** Mensaje en línea del motivo, o null si es válido (mismas reglas que el servidor). */
export function errorDeMotivo(texto: string): string | null {
  const m = normalizarMotivo(texto);
  if (m.length < IA_MOTIVO_MIN) return `Escribe al menos ${IA_MOTIVO_MIN} caracteres.`;
  if (m.length > IA_MOTIVO_MAX) return `El motivo admite hasta ${IA_MOTIVO_MAX} caracteres.`;
  if (/\d{6,}/.test(m)) return 'Quita el número largo: el motivo no puede incluir números de 6 o más cifras.';
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(m)) return 'Quita el correo: el motivo no puede incluir direcciones de correo.';
  return null;
}

/**
 * Qué hacer con un fallo de `POST …/contenido` (spec UX, «Estados del modal»):
 * - `final`: el campo se oculta y queda la explicación con «Cerrar» (no hay nada que corregir);
 * - `campo`: error del motivo, que se conserva; `reintento`: error en el modal, motivo conservado;
 * - `auditoria`: el modal se cierra y el panel pinta el aviso persistente.
 */
export type FalloContenido =
  | { tipo: 'final'; texto: string; tono: 'info' | 'danger' }
  | { tipo: 'campo'; texto: string }
  | { tipo: 'reintento'; texto: string }
  | { tipo: 'auditoria' };

export function falloDeContenido(e: unknown): FalloContenido {
  const codigo = codigoDeError(e);
  const status = e instanceof ApiError ? e.status : 0;
  if (codigo === 'contenido_restringido') {
    return { tipo: 'final', tono: 'info', texto: 'El contenido de este tipo de consulta no se muestra desde aquí, por política de datos personales.' };
  }
  if (codigo === 'sin_contenido') return { tipo: 'final', tono: 'info', texto: 'Este registro no tiene contenido guardado.' };
  if (codigo === 'no_encontrado' || status === 404) {
    return { tipo: 'final', tono: 'info', texto: 'No encontramos ese registro. Puede haber salido de la ventana de consulta.' };
  }
  if (status === 403) {
    return { tipo: 'final', tono: 'danger', texto: 'Tu usuario ya no puede ver el contenido de las llamadas. Pídeselo a un administrador.' };
  }
  if (codigo === 'datos_invalidos' || status === 400) {
    return { tipo: 'campo', texto: 'El motivo debe tener entre 10 y 150 caracteres y no puede incluir números de 6 o más cifras ni correos.' };
  }
  if (codigo === 'auditoria_no_disponible') return { tipo: 'auditoria' };
  if (status === 429) return { tipo: 'reintento', texto: 'Hiciste demasiadas consultas seguidas. Espera un minuto y vuelve a intentarlo.' };
  return { tipo: 'reintento', texto: 'No pudimos traer el contenido. Vuelve a intentarlo.' };
}

/** `codigo` estable del cuerpo de error del visor (`IaErrorRespuesta`), o null si no vino. */
export function codigoDeError(e: unknown): string | null {
  if (!(e instanceof ApiError)) return null;
  const c = (e.rawDetails as { codigo?: unknown } | null | undefined)?.codigo;
  return typeof c === 'string' ? c : null;
}

export interface ErrorTraducido {
  texto: string;
  /** Si el paso siguiente es repetir la misma consulta (no cambiar el rango o los filtros). */
  reintentar: boolean;
}

const TXT_403 = 'Tu usuario ya no tiene acceso al consumo de IA. Pídeselo a un administrador.';

/**
 * Copy de la UI por `codigo` (spec UX, «Errores de búsqueda»). Nunca se pinta `e.message`: el texto se decide aquí.
 * `ventana` alimenta el mensaje de `fuera_de_ventana`.
 */
export function errorDeBusqueda(e: unknown, ventana?: { desde: string; meses: number }): ErrorTraducido {
  const codigo = codigoDeError(e);
  const status = e instanceof ApiError ? e.status : 0;
  switch (codigo) {
    case 'rango_invalido':
      return { texto: 'El rango de fechas no es válido. La fecha de inicio debe ser anterior o igual a la de fin, y no puede ser futura.', reintentar: false };
    case 'rango_demasiado_amplio':
      return { texto: 'Una consulta admite hasta 31 días. Acota el rango.', reintentar: false };
    case 'fuera_de_ventana':
      return {
        texto: ventana
          ? `Solo se puede consultar desde el ${fechaLarga(ventana.desde)}, los últimos ${ventana.meses} meses.`
          : 'El rango está fuera de la ventana de consulta.',
        reintentar: false,
      };
    case 'datos_invalidos':
      return { texto: 'Revisa los filtros: hay un valor que no es válido.', reintentar: false };
    case 'cursor_invalido':
      return { texto: 'La página ya no es válida. Vuelve a buscar desde el principio.', reintentar: false };
    case 'consulta_demasiado_lenta':
      return { texto: 'La consulta tardó demasiado. Reduce el rango de fechas y vuelve a intentarlo.', reintentar: true };
    default:
      break;
  }
  if (status === 429) return { texto: 'Demasiadas consultas seguidas. Espera un minuto y vuelve a intentarlo.', reintentar: true };
  if (status === 403) return { texto: TXT_403, reintentar: false };
  if (!(e instanceof ApiError) || status === 0) {
    return { texto: 'No pudimos conectar con FLITO. Revisa tu conexión y vuelve a intentarlo.', reintentar: true };
  }
  return { texto: 'No se pudo consultar el registro. Inténtalo de nuevo.', reintentar: true };
}

/** Error al abrir el visor (catálogos). */
export function errorDeCatalogos(e: unknown): ErrorTraducido {
  if (e instanceof ApiError && e.status === 403) return { texto: TXT_403, reintentar: false };
  return { texto: 'No pudimos abrir el visor de consumo de IA. Revisa tu conexión y vuelve a intentarlo.', reintentar: true };
}

// ── Formato ────────────────────────────────────────────────────────────────────────────────────────────────────

const ZONA = 'America/Bogota';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Hoy en Colombia como `YYYY-MM-DD`. */
export function hoyColombia(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

/** Desplaza un día civil `YYYY-MM-DD` n días (aritmética en UTC, sin zona). */
export function sumarDiasIso(base: string, n: number): string {
  const [y, m, d] = base.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Días naturales entre dos fechas, ambos extremos incluidos. */
export function diasIncluidos(desde: string, hasta: string): number {
  const a = Date.parse(`${desde}T00:00:00Z`);
  const b = Date.parse(`${hasta}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

/** '2026-08-30' → '30 ago 2026'. */
export function fechaLarga(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${Number(d)} ${MESES[Number(m) - 1]} ${y}`;
}

interface PartesFecha { y: string; m: number; d: number; hh: string; mm: string; ss: string }

function partes(instante: string): PartesFecha | null {
  const t = Date.parse(instante);
  if (Number.isNaN(t)) return null;
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(t));
  const v = (tipo: string) => p.find((x) => x.type === tipo)?.value ?? '';
  return { y: v('year'), m: Number(v('month')), d: Number(v('day')), hh: v('hour'), mm: v('minute'), ss: v('second') };
}

/** Instante en hora de Colombia: `30 nov · 10:42:15` (con año si `conAnio`). */
export function fechaHora(instante: string, conAnio = false): string {
  const p = partes(instante);
  if (!p) return '—';
  return `${p.d} ${MESES[p.m - 1]}${conAnio ? ` ${p.y}` : ''} · ${p.hh}:${p.mm}:${p.ss}`;
}

/** Solo la hora de Colombia: `10:42:15`. */
export function hora(instante: string): string {
  const p = partes(instante);
  return p ? `${p.hh}:${p.mm}:${p.ss}` : '—';
}

const MILES = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
export const miles = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : MILES.format(n));

/** Duración: `< 1000 ms` → «820 ms»; si no, segundos con un decimal («2,1 s»). */
export function duracion(ms: number): string {
  if (ms < 1000) return `${MILES.format(ms)} ms`;
  return `${(ms / 1000).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}

/** Costo con `decimales` y coma; null si no hay costo calculado. */
export function costo(valor: string | null, decimales: number): string | null {
  if (valor === null || valor === '') return null;
  const n = Number(valor);
  if (!Number.isFinite(n)) return null;
  return n.toLocaleString('es-CO', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

/** Tamaño legible: «182 KB», «12,4 KB», «1,2 MB». */
export function tamano(bytes: number | null): string {
  if (bytes === null) return '—';
  if (bytes < 1024) return `${MILES.format(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toLocaleString('es-CO', { maximumFractionDigits: kb < 100 ? 1 : 0 })} KB`;
  return `${(kb / 1024).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB`;
}

/** Modelo sin el sufijo de fecha (`-20251001`). */
export const modeloCorto = (m: string | null): string => (m ? m.replace(/-\d{8}$/, '') : '—');

// ── Catálogos legibles ─────────────────────────────────────────────────────────────────────────────────────────

export const ETIQUETA_ORIGEN: Record<string, string> = {
  usuario: 'Usuario', job: 'Tarea programada', sistema: 'Sistema', ciudadano: 'Ciudadano', prueba_prompt: 'Prueba de prompt',
};
export const ETIQUETA_TIPO_TAREA: Record<string, string> = {
  ocr: 'Lectura de documento (OCR)', clasificacion: 'Clasificación', orientacion: 'Orientación', particion: 'Partición',
  chat: 'Chat', redaccion: 'Redacción', captcha: 'Captcha', validacion_identidad: 'Validación de identidad',
  recorte: 'Recorte', salud: 'Chequeo de salud',
};
export const ETIQUETA_PROVEEDOR: Record<string, string> = {
  anthropic: 'Anthropic', openai: 'OpenAI', kimi: 'Kimi', deepseek: 'DeepSeek', tesseract: 'Tesseract',
};

type Tono = 'success' | 'warning' | 'danger' | 'neutral';
export const RESULTADO: Record<string, { texto: string; tono: Tono }> = {
  exito: { texto: 'Éxito', tono: 'success' },
  rate_limit: { texto: 'Límite del proveedor', tono: 'warning' },
  timeout: { texto: 'Tiempo agotado', tono: 'warning' },
  cancelado: { texto: 'Cancelado', tono: 'neutral' },
  no_configurado: { texto: 'Sin configurar', tono: 'neutral' },
  red: { texto: 'Error de red', tono: 'danger' },
  error_proveedor: { texto: 'Error del proveedor', tono: 'danger' },
  rechazado: { texto: 'Rechazado', tono: 'danger' },
  respuesta_invalida: { texto: 'Respuesta inválida', tono: 'danger' },
};

/** Etiqueta legible de un valor de catálogo; si no está en el mapa, el valor tal cual (el servidor manda). */
export const legible = (mapa: Record<string, string>, v: string | null | undefined): string =>
  (v ? mapa[v] ?? v : '—');

/** Usuario de la fila: login, o lo que dice el origen cuando no hay login. */
export function usuarioVisible(login: string | null, origen: string): { texto: string; esLogin: boolean } {
  if (login) return { texto: login, esLogin: true };
  const porOrigen: Record<string, string> = { job: 'Tarea programada', sistema: 'Sistema', ciudadano: 'Ciudadano' };
  return { texto: porOrigen[origen] ?? '—', esLogin: false };
}
