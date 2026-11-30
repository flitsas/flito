// Épica #14548 (ADR-0051, bloque B) — Exportación a CSV de los registros de consumo de IA.
// El orden es normativo, como en `POST /registros/export` de comparendos (B-11, B-12):
//   1. La misma ventana y el mismo rango que la búsqueda (`validarRango`). `fuera_de_ventana` y los demás 400 salen antes
//      de leer nada y sin auditoría (B-22).
//   2. Una sola lectura con `LIMIT tope + 1`, sin `count`: si llegan más filas que el tope, auditoría `search`
//      `filas=0 resultado=export_demasiado_grande` y 422. Del fichero no se escribe nada.
//   3. Si no, la auditoría `export` por la vía cerrada, ANTES del primer byte. Si falla, `PiiAccessLogError` → 503.
//   4. Solo entonces se arma el CSV. La ruta pone las cabeceras de fichero al final.
// Columnas: las 43 de `ia_consumo_log` en el orden del esquema, en una lista blanca escrita a mano (nada de `select *`),
// y ninguna de `ia_consumo_detalle`: el CSV no lleva ni prompt ni respuesta (B-10).
import type { Request } from 'express';
import { and, desc, type SQL } from 'drizzle-orm';
import { iaConsumoLog } from '../../db/schema.js';
import { env } from '../../config/env.js';
import { csvDesdeFilas, type ValorCsv } from '../../shared/utils/csv.js';
import { createdInRangeCondition, hoyColombia, TZ_COLOMBIA } from '../../shared/utils/fecha-rango.js';
import { IaExportDemasiadoGrandeError } from './ia-consumo.errors.js';
import type { ExportarIaEntrada } from './ia-consumo.esquemas.js';
import { auditarExportacion, auditarExportRechazado, clavesPiiDe } from './ia-consumo.pii.js';
import { condicionesDeFiltros, enLecturaAcotada, validarRango, ventanaVigente } from './ia-consumo.service.js';

/** Las 43 columnas de `ia_consumo_log`, en el orden del esquema. La cabecera del CSV es el nombre de cada columna. */
const COLUMNAS_EXPORT = {
  id: iaConsumoLog.id,
  correlacionId: iaConsumoLog.correlacionId,
  intento: iaConsumoLog.intento,
  pasada: iaConsumoLog.pasada,
  fechaInicio: iaConsumoLog.fechaInicio,
  fechaFin: iaConsumoLog.fechaFin,
  latenciaMs: iaConsumoLog.latenciaMs,
  aplicativo: iaConsumoLog.aplicativo,
  servicio: iaConsumoLog.servicio,
  ambiente: iaConsumoLog.ambiente,
  tenantId: iaConsumoLog.tenantId,
  usuarioId: iaConsumoLog.usuarioId,
  usuarioLogin: iaConsumoLog.usuarioLogin,
  origen: iaConsumoLog.origen,
  modulo: iaConsumoLog.modulo,
  proceso: iaConsumoLog.proceso,
  tipoTarea: iaConsumoLog.tipoTarea,
  placa: iaConsumoLog.placa,
  entidadTipo: iaConsumoLog.entidadTipo,
  entidadId: iaConsumoLog.entidadId,
  archivoMime: iaConsumoLog.archivoMime,
  archivoBytes: iaConsumoLog.archivoBytes,
  archivoPaginas: iaConsumoLog.archivoPaginas,
  archivoSha256: iaConsumoLog.archivoSha256,
  proveedor: iaConsumoLog.proveedor,
  modeloSolicitado: iaConsumoLog.modeloSolicitado,
  modeloRespondido: iaConsumoLog.modeloRespondido,
  idRespuestaProveedor: iaConsumoLog.idRespuestaProveedor,
  maxTokens: iaConsumoLog.maxTokens,
  promptCodigo: iaConsumoLog.promptCodigo,
  promptVersion: iaConsumoLog.promptVersion,
  promptHash: iaConsumoLog.promptHash,
  httpStatus: iaConsumoLog.httpStatus,
  resultado: iaConsumoLog.resultado,
  stopReason: iaConsumoLog.stopReason,
  errorCodigo: iaConsumoLog.errorCodigo,
  errorMensaje: iaConsumoLog.errorMensaje,
  tokensEntrada: iaConsumoLog.tokensEntrada,
  tokensSalida: iaConsumoLog.tokensSalida,
  tokensCacheLectura: iaConsumoLog.tokensCacheLectura,
  tokensCacheEscritura: iaConsumoLog.tokensCacheEscritura,
  costoUsdEstimado: iaConsumoLog.costoUsdEstimado,
  metadatos: iaConsumoLog.metadatos,
} as const;

type ClaveExport = keyof typeof COLUMNAS_EXPORT;
type FilaExport = Pick<typeof iaConsumoLog.$inferSelect, ClaveExport>;

const CLAVES_EXPORT = Object.keys(COLUMNAS_EXPORT) as ClaveExport[];
/** Cabecera del CSV y `campos_accedidos` de la auditoría: los nombres de columna exportados, todos (D7). */
export const CABECERA_EXPORT: readonly string[] = CLAVES_EXPORT.map((clave) => COLUMNAS_EXPORT[clave].name);

/** Metadatos por encima de este largo (en caracteres del JSON compacto) se recortan y se marcan (B-13). */
const METADATOS_MAX_CARACTERES = 4_096;
export const MARCA_RECORTE = '…[recortado]';

/**
 * Hora de Colombia por PARTES y no recortando el `format()`: entre versiones de ICU el separador entre fecha y hora
 * cambia (coma, espacio estrecho, espacio duro). `h23` evita el «24:00» de medianoche.
 */
const FORMATO_INSTANTE = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ_COLOMBIA,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function partesColombia(fecha: Date): Record<string, string> {
  const p: Record<string, string> = {};
  for (const parte of FORMATO_INSTANTE.formatToParts(fecha)) p[parte.type] = parte.value;
  return p;
}

/**
 * `YYYY-MM-DD HH:mm:ss` en hora de Colombia (B-15). Va como texto y no como celda de fecha de Excel: una celda de fecha
 * se reinterpreta con la zona de quien abre el fichero. El orden ISO conserva la ordenación cronológica.
 */
export function instanteColombiaCsv(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  const fecha = valor instanceof Date ? valor : new Date(String(valor));
  if (Number.isNaN(fecha.getTime())) return null;
  const p = partesColombia(fecha);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/**
 * `consumo-ia_AAAAMMDD-HHmm.csv` en hora de Colombia. Lleva la marca de tiempo para que dos descargas no se pisen, y
 * nada del filtro: el usuario o la placa acabarían escritos en el disco de quien descarga (§10, cabeceras).
 */
export function nombreArchivoExportIa(ahora: Date = new Date()): string {
  const p = partesColombia(ahora);
  return `consumo-ia_${p.year}${p.month}${p.day}-${p.hour}${p.minute}.csv`;
}

/**
 * `numeric(12,6)` llega del driver como texto (`0.000100`): coma decimal y seis decimales, sin pasar por el `double`
 * de JavaScript, que es como un importe pierde la última cifra.
 */
export function costoCsv(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  const [entero, fraccion = ''] = String(valor).split('.');
  return `${entero},${fraccion.padEnd(6, '0').slice(0, 6)}`;
}

/**
 * JSON compacto (D7). Si pasa de 4 096 caracteres, los primeros 4 096 y la marca `…[recortado]`; con 4 096 o menos,
 * entero y sin marca (B-13). Se cuenta por puntos de código para no partir un carácter en dos.
 */
export function metadatosCsv(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  const json = JSON.stringify(valor);
  // `length` cuenta unidades UTF-16, nunca menos que puntos de código: si cabe así, cabe.
  if (json.length <= METADATOS_MAX_CARACTERES) return json;
  const caracteres = Array.from(json);
  if (caracteres.length <= METADATOS_MAX_CARACTERES) return json;
  return caracteres.slice(0, METADATOS_MAX_CARACTERES).join('') + MARCA_RECORTE;
}

function celdaDe(clave: ClaveExport, fila: FilaExport): ValorCsv {
  if (clave === 'fechaInicio' || clave === 'fechaFin') return instanteColombiaCsv(fila[clave]);
  if (clave === 'costoUsdEstimado') return costoCsv(fila[clave]);
  if (clave === 'metadatos') return metadatosCsv(fila[clave]);
  return fila[clave] as ValorCsv;
}

export interface ExportacionIa {
  nombre: string;
  contenido: Buffer;
  filas: number;
}

/**
 * Las filas del filtro en CSV, con la auditoría escrita antes de armar el fichero. `req` solo viaja hasta la auditoría.
 * Lanza `IaConsumoError` (400 de rango, 422 del tope, 5xx de la base) o `PiiAccessLogError` (la ruta lo vuelve 503).
 */
export async function exportarRegistros(entrada: ExportarIaEntrada, req: Request, ahora: Date = new Date()): Promise<ExportacionIa> {
  const ventana = ventanaVigente(ahora);
  const rango = validarRango({ desde: entrada.desde, hasta: entrada.hasta }, ventana, hoyColombia(ahora));
  const tope = env.IA_CONSUMO_EXPORT_MAX_FILAS;
  const claves = clavesPiiDe(entrada.filtros);
  const condiciones: SQL[] = [createdInRangeCondition(iaConsumoLog.fechaInicio, rango)!, ...condicionesDeFiltros(entrada.filtros)];
  const filas: FilaExport[] = await enLecturaAcotada((tx) => tx
    .select(COLUMNAS_EXPORT)
    .from(iaConsumoLog)
    .where(and(...condiciones))
    .orderBy(desc(iaConsumoLog.fechaInicio), desc(iaConsumoLog.id))
    .limit(tope + 1));
  if (filas.length > tope) {
    // La consulta corrió, pero no se entrega nada: queda como `search` con `filas=0`, nunca como `export`.
    await auditarExportRechazado(req, claves, CABECERA_EXPORT);
    throw new IaExportDemasiadoGrandeError(tope);
  }
  await auditarExportacion(req, filas.length, claves, CABECERA_EXPORT);
  const csv = csvDesdeFilas(CABECERA_EXPORT, filas.map((fila) => CLAVES_EXPORT.map((clave) => celdaDe(clave, fila))));
  return { nombre: nombreArchivoExportIa(ahora), contenido: Buffer.from(csv, 'utf8'), filas: filas.length };
}
