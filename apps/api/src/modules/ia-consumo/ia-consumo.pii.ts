// Épica #14548 (ADR-0051) — Lo que el visor escribe en `pii_access_log` (Ley 1581, AGENTS §16). Solo nombres, claves y
// formatos: el valor de un filtro, un motivo libre o el texto de un registro nunca llegan a la auditoría ni a un log.
// Búsqueda y detalle son vía abierta (`logPiiAccess`): si la escritura falla, la respuesta sale y el fallo queda en el log.
// Contenido y exportación (bloque B) son vía cerrada (`logPiiAccessOrThrow`): si la escritura falla, lanza
// `PiiAccessLogError`, la ruta responde 503 `auditoria_no_disponible` y el dato no sale. Más estricto que AGENTS §16, por
// decisión del diseño (§10). La exportación rechazada por el tope no entrega nada: va por la vía abierta.
import type { Request } from 'express';
import { loggerFor } from '../../shared/logger.js';
import { logPiiAccess, logPiiAccessOrThrow } from '../../shared/pii-audit.js';
import type { FiltrosIaEntrada } from './ia-consumo.esquemas.js';

const log = loggerFor('ia-consumo-visor');

export const RECURSO_IA_LOG = 'ia_consumo_log';
/** El texto de una llamada (`ia_consumo_detalle`): recurso propio, para distinguirlo en la auditoría de la fila. */
export const RECURSO_IA_CONTENIDO = 'ia_consumo_contenido';

/** Ancho de `pii_access_log.motivo` (`varchar(200)`). */
const MOTIVO_AUDITORIA_MAX = 200;

/** Lo que proyecta el endpoint de contenido, y nada más. */
const CAMPOS_PII_CONTENIDO = ['prompt_texto', 'respuesta_texto'];

/**
 * Vía abierta (AGENTS §16): si el registro no se puede escribir, la respuesta sale igual y el fallo queda en el log.
 * `logPiiAccess` ya absorbe sus errores; este `catch` es el cinturón del contrato, y no registra ningún valor.
 */
function viaAbierta(escritura: Promise<void>): Promise<void> {
  return escritura.catch((e: unknown) => {
    log.error({ err: e instanceof Error ? e.message : undefined }, 'fallo escribiendo pii_access_log (visor de IA)');
  });
}

/** Claves de filtro con datos personales. En la auditoría viaja la clave, nunca el valor. */
const CLAVES_PII = ['usuario', 'placa', 'entidad'] as const;

/** Columnas personales que proyecta la lista (`ia_consumo_log`). */
const CAMPOS_PII_LISTA = ['usuario_id', 'usuario_login', 'placa', 'entidad_id'];

/** Lo que el detalle añade a la lista: el mensaje de error, y los metadatos solo si se devuelven. */
const CAMPO_PII_ERROR = 'error_mensaje';
const CAMPO_PII_METADATOS = 'metadatos';

/** Las claves de filtro con datos personales que vinieron en la búsqueda. */
export function clavesPiiDe(filtros: FiltrosIaEntrada | undefined): string[] {
  return CLAVES_PII.filter((clave) => filtros?.[clave] !== undefined);
}

/** `filas=<n> filtros_pii=<claves>` (`pii_access_log.motivo` es varchar(200); aquí cabe de sobra). */
export function motivoBusqueda(filas: number, claves: readonly string[]): string {
  return `filas=${filas} filtros_pii=${claves.length > 0 ? claves.join(',') : 'ninguno'}`;
}

/** Auditoría de una búsqueda, con o sin filas: una petición válida que proyecta datos personales queda registrada. */
export function auditarBusqueda(req: Request, filas: number, claves: readonly string[]): Promise<void> {
  return viaAbierta(logPiiAccess(req, {
    resourceTipo: RECURSO_IA_LOG,
    resourceId: null,
    accion: 'search',
    camposAccedidos: CAMPOS_PII_LISTA,
    motivo: motivoBusqueda(filas, claves),
  }));
}

/** Auditoría de un detalle: `id:<uuid>` como motivo (el id es técnico, no personal). */
export function auditarDetalle(req: Request, id: string, conMetadatos: boolean): Promise<void> {
  return viaAbierta(logPiiAccess(req, {
    resourceTipo: RECURSO_IA_LOG,
    resourceId: null,
    accion: 'read',
    camposAccedidos: [...CAMPOS_PII_LISTA, CAMPO_PII_ERROR, ...(conMetadatos ? [CAMPO_PII_METADATOS] : [])],
    motivo: `id:${id}`,
  }));
}

/**
 * `id:<uuid> · <motivo del lector>`: 3 + 36 + 3 + 150 = 192 caracteres, dentro de los 200 de la columna. El recorte es
 * el cinturón: el esquema ya limita el motivo a 150. El motivo pasó la regla del esquema (sin dígitos largos ni correos).
 */
export function motivoContenido(id: string, motivo: string): string {
  return `id:${id} · ${motivo}`.slice(0, MOTIVO_AUDITORIA_MAX);
}

/** `filas=0 resultado=export_demasiado_grande filtros_pii=<claves>`: el marcador va delante de los filtros. */
export function motivoExportRechazado(claves: readonly string[]): string {
  return `filas=0 resultado=export_demasiado_grande filtros_pii=${claves.length > 0 ? claves.join(',') : 'ninguno'}`;
}

/**
 * Auditoría de la lectura del contenido, por la vía CERRADA: se espera antes de leer el texto y, si no se escribe,
 * lanza `PiiAccessLogError` y el texto no se lee.
 */
export function auditarContenido(req: Request, id: string, motivo: string): Promise<void> {
  return logPiiAccessOrThrow(req, {
    resourceTipo: RECURSO_IA_CONTENIDO,
    resourceId: null,
    accion: 'read',
    camposAccedidos: [...CAMPOS_PII_CONTENIDO],
    motivo: motivoContenido(id, motivo),
  });
}

/**
 * Auditoría de una exportación entregada, por la vía CERRADA: con `filas` = las que lleva el fichero y `campos` = todas
 * las columnas exportadas (D7). Se espera antes del primer byte; si falla, no hay fichero.
 */
export function auditarExportacion(req: Request, filas: number, claves: readonly string[], campos: readonly string[]): Promise<void> {
  return logPiiAccessOrThrow(req, {
    resourceTipo: RECURSO_IA_LOG,
    resourceId: null,
    accion: 'export',
    camposAccedidos: [...campos],
    motivo: motivoBusqueda(filas, claves),
  });
}

/**
 * La exportación que choca con el tope también deja rastro, como `search` y no como `export`: la consulta corrió, pero
 * no se entregó nada. Vía abierta: el 422 no lleva datos que proteger.
 */
export function auditarExportRechazado(req: Request, claves: readonly string[], campos: readonly string[]): Promise<void> {
  return viaAbierta(logPiiAccess(req, {
    resourceTipo: RECURSO_IA_LOG,
    resourceId: null,
    accion: 'search',
    camposAccedidos: [...campos],
    motivo: motivoExportRechazado(claves),
  }));
}
