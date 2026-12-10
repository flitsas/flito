// Épica #14712 (ADR-0060 + delta D1/D5/D7) — constantes y reglas puras del motor (firma, desenlace de un intento).
// Sin I/O: los tests P1 ejercen estas reglas sin BD.
import { createHash } from 'node:crypto';

export const TIPOS_SOPORTE_ENVIO = ['soat', 'impuesto', 'derecho_transito'] as const;
export type TipoSoporteEnvio = (typeof TIPOS_SOPORTE_ENVIO)[number];

export const ESTADOS_CONFIG_ENVIO = ['activa', 'en_prueba', 'pausada'] as const;
export type EstadoConfigEnvio = (typeof ESTADOS_CONFIG_ENVIO)[number];

export const MAX_INTENTOS_ENVIO_SOPORTES = 5;
/** Tope agregado de adjuntos (1–3, uno por tipo; Q4: 25 MB). Pasarlo es terminal: reintentar no lo arregla. */
export const MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES = 25 * 1024 * 1024;
/** Filas que toma un drenaje. Concurrencia 1 por proceso (adjuntos por stream, uno tras otro). */
export const LOTE_ENVIO_SOPORTES = 25;
/** Trámites que encola una corrida por compañía; lo que no cabe entra en el siguiente slot (los más viejos primero). */
export const LOTE_ENCOLADO_ENVIO_SOPORTES = 500;
/** Arrendamiento SKIP LOCKED: una fila tomada vuelve a la cola pasado este plazo (proceso caído a mitad). */
export const ARRENDAMIENTO_ENVIO_SOPORTES_MIN = 5;
/** Prefijo del asunto en `en_prueba` y en «Probar envío». */
export const PREFIJO_ASUNTO_PRUEBA = '[PRUEBA] ';
/**
 * Formatos que se adjuntan (Q3): PDF, JPEG y PNG. Un soporte vigente en otro formato cuenta como «falta». La extensión
 * nombra el adjunto (`<placa>-<tipo>.<ext>`) y `firma` son los primeros bytes del MIME real: el stream que no empieza
 * así se corta (`formato_invalido`), porque el `content_type` del registro no basta para mandar el archivo.
 */
export const FORMATOS_ADJUNTO_ENVIO_SOPORTES = {
  'application/pdf': { extension: 'pdf', firma: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  'image/jpeg': { extension: 'jpg', firma: [0xff, 0xd8, 0xff] },
  'image/png': { extension: 'png', firma: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
} as const satisfies Record<string, { extension: string; firma: readonly number[] }>;
export type ContentTypeAdjunto = keyof typeof FORMATOS_ADJUNTO_ENVIO_SOPORTES;
export const CONTENT_TYPES_ADJUNTO = Object.keys(FORMATOS_ADJUNTO_ENVIO_SOPORTES) as ContentTypeAdjunto[];

/** MIME canónico de un `content_type` guardado (sin parámetros, en minúsculas) si es adjuntable; si no, `null`. */
export function formatoAdjunto(contentType: string | null | undefined): ContentTypeAdjunto | null {
  const base = (contentType ?? '').split(';')[0].trim().toLowerCase();
  return (CONTENT_TYPES_ADJUNTO as string[]).includes(base) ? base as ContentTypeAdjunto : null;
}

/**
 * Códigos de resultado de un intento. Los transitorios (`smtp_error`, `s3_error`) gastan intento; el resto no.
 * `sin_from` / `smtp_off` ni siquiera dejan tomar la fila (el motor falla cerrado antes de la cola).
 */
export type CodigoResultadoEnvioSoportes =
  | 'enviado'
  | 'ya_enviado'
  | 'smtp_error'
  | 's3_error'
  | 'smtp_rechazo_tamano'
  | 'formato_invalido'
  | 'excede_tope'
  | 'sin_destinatarios'
  | 'soportes_incompletos'
  | 'config_inexistente'
  | 'config_pausada'
  | 'sin_usuario_prueba'
  | 'sin_from'
  | 'smtp_off';

/** Fallos transitorios: gastan un intento y se reprograman al próximo slot de la config. */
export const CODIGOS_TRANSITORIOS: ReadonlySet<CodigoResultadoEnvioSoportes> = new Set(['smtp_error', 's3_error']);

/**
 * Cierran la fila como `error` sin gastar intento: el servidor rechazó el tamaño, o los bytes del objeto no son del
 * formato que dice su registro (Q3). Reintentar no lo arregla; queda como aviso.
 */
export const CODIGOS_ERROR_TERMINAL: ReadonlySet<CodigoResultadoEnvioSoportes> = new Set([
  'smtp_rechazo_tamano', 'formato_invalido',
]);

/** Cierran la fila como `omitido` sin gastar intento: precondición del dato o de la config, no del servidor. */
export const CODIGOS_OMITIDO: ReadonlySet<CodigoResultadoEnvioSoportes> = new Set([
  'ya_enviado', 'excede_tope', 'sin_destinatarios', 'soportes_incompletos', 'config_inexistente', 'sin_usuario_prueba',
]);

/** Dejan la fila pendiente tal cual, sin gastar intento (gate de envío o config pausada entre toma y envío). */
export const CODIGOS_SIN_INTENTO: ReadonlySet<CodigoResultadoEnvioSoportes> = new Set([
  'sin_from', 'smtp_off', 'config_pausada',
]);

export function esTipoSoporteEnvio(v: string): v is TipoSoporteEnvio {
  return (TIPOS_SOPORTE_ENVIO as readonly string[]).includes(v);
}

/** Soporte vigente elegido para un tipo (el más reciente con padre alcanzable desde el trámite). */
export interface SoporteElegido {
  soporteId: string;
  tipo: TipoSoporteEnvio;
  hash: string;
  contentType: string;
  tamanoBytes: number;
}

/**
 * «Listo según la config» (Q7): cada tipo pedido tiene un soporte vigente adjuntable (PDF, JPEG o PNG — Q3). El estado
 * del trámite NO cuenta. RN-14 (Q1) se cumple por construcción: solo llegan aquí soportes alcanzados desde el trámite
 * por su padre (SOAT / impuesto / derecho de tránsito); uno «pendiente de asociar» (sin padre) nunca está en `porTipo` y el tipo
 * cuenta como falta.
 */
export function evaluarSoportes(
  tiposPedidos: readonly TipoSoporteEnvio[],
  porTipo: ReadonlyMap<TipoSoporteEnvio, SoporteElegido>,
): { listo: boolean; faltan: TipoSoporteEnvio[]; formatoNoAdmitido: TipoSoporteEnvio[] } {
  const faltan: TipoSoporteEnvio[] = [];
  const formatoNoAdmitido: TipoSoporteEnvio[] = [];
  for (const t of tiposPedidos) {
    const s = porTipo.get(t);
    if (!s) faltan.push(t);
    else if (!formatoAdjunto(s.contentType)) formatoNoAdmitido.push(t);
  }
  const listo = tiposPedidos.length > 0 && faltan.length === 0 && formatoNoAdmitido.length === 0;
  return { listo, faltan, formatoNoAdmitido };
}

/**
 * Firma de los soportes (D1): sha256 hex de `tipo:hash` en orden alfabético de tipo, unidos por `|`. Misma fórmula
 * que el SQL de elegibilidad (`firmaSql` en `.elegibilidad.ts`); si cambia una, cambia la otra (test de paridad).
 */
export function firmaSoportes(soportes: ReadonlyArray<Pick<SoporteElegido, 'tipo' | 'hash'>>): string {
  const canon = [...soportes]
    .sort((a, b) => a.tipo.localeCompare(b.tipo))
    .map((s) => `${s.tipo}:${s.hash}`)
    .join('|');
  return createHash('sha256').update(canon, 'utf8').digest('hex');
}

export type DesenlaceIntento =
  | { accion: 'enviado' }
  | { accion: 'reintentar'; intentos: number }
  | { accion: 'error'; intentos: number }
  | { accion: 'omitido' }
  | { accion: 'pendiente_sin_intento' };

/**
 * Tras un intento: enviado; transitorio → reintentar al próximo slot (5.º ⇒ error); terminal → error sin gastar;
 * precondición → omitido; gate → pendiente sin gastar.
 */
export function desenlaceTrasIntento(entrada: {
  codigo: CodigoResultadoEnvioSoportes;
  intentosActuales: number;
  maxIntentos?: number;
}): DesenlaceIntento {
  const max = entrada.maxIntentos ?? MAX_INTENTOS_ENVIO_SOPORTES;
  const { codigo, intentosActuales } = entrada;
  if (codigo === 'enviado') return { accion: 'enviado' };
  if (CODIGOS_SIN_INTENTO.has(codigo)) return { accion: 'pendiente_sin_intento' };
  if (CODIGOS_OMITIDO.has(codigo)) return { accion: 'omitido' };
  if (CODIGOS_ERROR_TERMINAL.has(codigo)) return { accion: 'error', intentos: intentosActuales };
  const n = Math.min(intentosActuales + 1, max);
  return n >= max ? { accion: 'error', intentos: n } : { accion: 'reintentar', intentos: n };
}
