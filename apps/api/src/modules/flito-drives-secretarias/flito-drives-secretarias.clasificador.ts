/**
 * Épica #15149 (ADR-0067 D10, bloque 2) — clasificación de un PDF de Drive: derechos de tránsito | impuesto suelto | impuesto
 * consolidado | desconocido. Quien da de alta la conexión NO elige concepto: lo decide el OCR.
 *
 * Reutiliza lo que ya existe, sin un clasificador nuevo:
 *   · `extraerComprobanteUniversal` (Comprobantes, ADR-0018) dice QUÉ ES cada página (`tipoDocumento`, `concepto`). Se sondean hasta
 *     {@link PAGINAS_DE_SONDEO} páginas (una portada o un resumen no clasifican nada) y decide la primera que da un tipo decisivo
 *     CON confianza. Una sola llamada por página sondeada: el análisis caro (una por página) es el de cada pipeline.
 *   · `particionar` (Comprobantes) delimita los documentos de un PDF de impuestos: uno → suelto; varios → consolidado.
 *
 * Sin PII en logs: solo conteos y la clasificación.
 */
import { CampoComprobante, TipoDocumentoComprobante, type DriveClasificacion, type DriveConcepto } from '@operaciones/shared-types';
import { loggerFor } from '../../shared/logger.js';
import { recortarPaginas } from '../../shared/pdf/separar-paginas.js';
import { extraerComprobanteUniversal } from '../flito-ocr/flito-ocr.service.js';
import { particionar, type SubDocumentoApi } from '../flito-comprobantes/flito-comprobantes.ocr.js';
import { umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';

const log = loggerFor('flito-drives-secretarias-clasificador');

/** Páginas que se sondean como máximo para decidir qué es el PDF. */
export const PAGINAS_DE_SONDEO = 3;

export interface ResultadoClasificacion {
  clasificacion: DriveClasificacion;
  /** Sub-documentos del PDF de impuestos (ya partido); `null` en derechos y en desconocido. */
  documentos: SubDocumentoApi[] | null;
  /** Páginas del PDF. */
  paginas: number;
}

type Decision = 'derechos' | 'impuestos' | null;

/** Qué concepto de negocio sugiere una lectura universal CONFIABLE; `null` si no decide (portada, resumen, otro tipo). */
function decisionDe(extraccion: Awaited<ReturnType<typeof extraerComprobanteUniversal>>): Decision {
  const tipo = extraccion[CampoComprobante.TIPO_DOCUMENTO];
  if (!tipo?.confiable || !tipo.valor) return null;
  const concepto = extraccion[CampoComprobante.CONCEPTO];
  switch (tipo.valor) {
    case TipoDocumentoComprobante.RECIBO_DERECHO: return 'derechos';
    case TipoDocumentoComprobante.RECIBO_IMPUESTO:
    case TipoDocumentoComprobante.RECIBO_CAJA_IMPUESTO: return 'impuestos';
    // «Cuenta de cobro que no encaja»: solo cuenta como derechos si el concepto confiable es derecho.
    case TipoDocumentoComprobante.CUENTA_COBRO: return concepto?.confiable && concepto.valor === 'derecho' ? 'derechos' : null;
    default: return null;
  }
}

async function paginasDe(buffer: Buffer): Promise<number> {
  const { PDFDocument } = await import('pdf-lib');
  return (await PDFDocument.load(buffer)).getPageCount();
}

async function sondear(buffer: Buffer, nombre: string, total: number): Promise<Decision> {
  const n = Math.min(PAGINAS_DE_SONDEO, total);
  for (let pagina = 1; pagina <= n; pagina++) {
    const contenido = total === 1 ? buffer : await recortarPaginas(buffer, [pagina]);
    const lectura = await extraerComprobanteUniversal({
      nombreArchivo: nombre, contentType: 'application/pdf', contenido, umbral: umbralPara(null),
    });
    const d = decisionDe(lectura);
    if (d) return d;
  }
  return null;
}

/**
 * Clasifica el PDF. `forzado` (el operador lo declaró al procesar a mano) se salta el sondeo: `derechos` no parte nada;
 * `impuestos` solo parte. Un PDF que no se reconoce como ninguno es `desconocido` (no se procesa ni se gasta más OCR).
 */
export async function clasificarPdf(buffer: Buffer, nombre: string, forzado?: DriveConcepto): Promise<ResultadoClasificacion> {
  const paginas = await paginasDe(buffer);
  const concepto: Decision = forzado ?? await sondear(buffer, nombre, paginas);
  if (concepto === 'derechos') return { clasificacion: 'derechos', documentos: null, paginas };
  if (concepto === null) {
    log.info({ paginas }, 'PDF de Drive no reconocido como derecho ni impuesto');
    return { clasificacion: 'desconocido', documentos: null, paginas };
  }
  const { documentos, metodo } = await particionar({ nombre, contentType: 'application/pdf', buffer });
  const clasificacion: DriveClasificacion = documentos.length > 1 ? 'impuestos_consolidado' : 'impuestos_suelto';
  log.info({ paginas, documentos: documentos.length, metodo, clasificacion }, 'PDF de Drive clasificado como impuestos');
  return { clasificacion, documentos, paginas };
}
