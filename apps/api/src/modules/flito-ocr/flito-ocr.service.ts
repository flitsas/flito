// FLITO OCR — motor de extracción. REUSA el cliente Anthropic resiliente del grande
// (modules/tramites/anthropic.ts: timeout/retry/métricas/sin PII); NO abre un cliente nuevo
// (decisión D-OCR de la migración). Sustituye a packages/server/src/adaptadores/ocr/* del pequeño
// (pdftotext/pdftoppm/Tesseract + patrones.ts), que desaparecen. Ver docs §8.
//
// Contrato de salida: el shared-type CampoExtraido {valor, confianza(0..1), confiable}. El grande
// devuelve confianza CATEGÓRICA ('alta'|'media'|'baja'|null); aquí se mapea a numérica para
// preservar el contrato del pequeño y el umbral de RN-04/CA-06 sin tocar el tipo compartido.
// Con OCR_UMBRAL_DEFECTO=0.85 solo 'alta' resulta confiable; media/baja/null → cola de revisión.

import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';
import { createHash } from 'node:crypto';
import { anthropicMessages } from '../tramites/anthropic.js';
import { conContextoIa, leerContextoIa, type ArchivoIa } from '../../shared/ia-consumo/contexto.js';
import { procesoIa, type ProcesoIaFlito } from '../../shared/ia-consumo/catalogo.js';
import { anotarConsumoIa } from '../../shared/ia-consumo/escritor.js';
import { registrarConsumoIa } from '../../shared/ia-consumo/registro.js';
import {
  CampoSoat, CampoImpuesto, CampoFacturaVenta, CampoVehiculoFacturaVenta, CampoDocumentoFacturaImpuesto, CampoDerechoTramite, CampoComprobante,
  CAMPOS_COMPRADOR_FACTURA, TIPOS_DOCUMENTO_RUNT, TIPOS_DOCUMENTO_COMPROBANTE, CONCEPTOS_COSTO,
  type CampoExtraido, type ExtraccionSoat, type ExtraccionImpuesto, type ExtraccionFacturaVenta,
  type ExtraccionDerechoTramite, type ExtraccionComprobante, type ExtraccionFacturaVentaImpuestoCampos,
} from '@operaciones/shared-types';
import {
  SISTEMA_OCR, PROMPT_FACTURA_SOAT, PROMPT_RECIBO_IMPUESTO, PROMPT_RECIBO_CAJA, PROMPT_FACTURA_VENTA, PROMPT_DERECHO_TRAMITE,
  PROMPT_COMPROBANTE_UNIVERSAL, PROMPT_PARTICION_CONSOLIDADO, PROMPT_FACTURA_VENTA_VEHICULO,
  type CampoCrudo, type ConfianzaCategorica,
} from './flito-ocr.prompts.js';
import { textoDocumento, camposDesdeTexto } from './flito-ocr-local.js';
import {
  anioVehiculoN, CAMPOS_DOCUMENTO_FACTURA, cilindradaN, fechaFacturaN, importeFacturaN, lineaN, numeroFacturaN, vinFacturaN,
} from './flito-ocr-factura-flit.js';

const log = loggerFor('flito-ocr');

/** El OCR (Anthropic) no está disponible: sin API key, timeout, o error del upstream. */
export class OcrNoDisponibleError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface DocumentoAAnalizar {
  nombreArchivo: string;
  contentType: string;
  contenido: Buffer;
  /** `confianza >= umbral` marca cada campo como confiable. Lo decide quien llama (§6), no el motor. */
  umbral: number;
}

/** Quién respondió la lectura: Claude o el respaldo local. */
export type MotorLectura = 'claude' | 'local';

/**
 * Bug #15217: lo que Comprobantes cambia del motor. Todo es opcional y, sin opciones, la lectura es la de siempre: los
 * demás módulos (SOAT, impuestos, derechos, drives-secretarias) no las pasan.
 */
export interface OpcionesLectura {
  /** Modelo de la primera pasada; la segunda sigue siendo `ANTHROPIC_MODEL_SONNET`. */
  modelo?: string;
  maxTokens?: number;
  prompt?: string;
  /** Sustituye a «algún campo de escalación no salió alta». Recibe lo crudo de la primera pasada. */
  debeEscalar?: (crudo: Record<string, CampoCrudo>) => boolean;
  /** Reglas del respaldo local en lugar de `camposDesdeTexto`. */
  lecturaLocal?: (texto: string) => Record<string, CampoCrudo>;
  /** De dónde sale el texto local, para que quien lee varias veces el documento lo memorice. */
  textoLocal?: () => Promise<string>;
  alLeer?: (motor: MotorLectura) => void;
}

export type OpcionesParticion = Pick<OpcionesLectura, 'modelo' | 'maxTokens'>;

// Categórica → numérica. Los cortes se eligen para que, con el umbral por defecto (0.85), solo
// 'alta' pase: es la traducción exacta de "alta→confiable, media/baja/null→revisión" (§8.2) sin
// cambiar el tipo compartido CampoExtraido.
const CONFIANZA_NUMERICA: Record<'alta' | 'media' | 'baja', number> = { alta: 0.95, media: 0.6, baja: 0.3 };

function aNumerica(c: ConfianzaCategorica): number {
  return c ? CONFIANZA_NUMERICA[c] : 0;
}

// ─────────────────────────── Normalización (portada de patrones.ts) ──────────

const MESES: Record<string, string> = {
  enero: '01', febrero: '02', marzo: '03', abril: '04', mayo: '05', junio: '06',
  julio: '07', agosto: '08', septiembre: '09', setiembre: '09', octubre: '10',
  noviembre: '11', diciembre: '12',
};

/** ISO (yyyy-mm-dd) desde los formatos que se ven en Colombia. Día primero (convención local). */
export function normalizarFecha(crudo: string): string | null {
  const texto = crudo.trim().toLowerCase();
  const iso = texto.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = texto.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const largo = texto.match(/^(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})$/);
  if (largo && MESES[largo[2]]) return `${largo[3]}-${MESES[largo[2]]}-${largo[1].padStart(2, '0')}`;
  return null;
}

/**
 * Pesos colombianos a número entero (string). "1.234.567,89" → "1234567". Un separador final
 * seguido de 1-2 dígitos es la parte decimal y se descarta (SOAT/impuesto se cobran en pesos
 * enteros); los demás separadores son de miles, sin importar si son punto o coma.
 */
export function normalizarPesos(crudo: string): string | null {
  let limpio = String(crudo).replace(/[^\d.,]/g, '');
  if (!limpio) return null;
  const decimal = limpio.match(/[.,]\d{1,2}$/);
  if (decimal) limpio = limpio.slice(0, decimal.index);
  const numero = Number(limpio.replace(/[^\d]/g, ''));
  return Number.isFinite(numero) && numero > 0 ? String(numero) : null;
}

/**
 * Placa deducida del NOMBRE del archivo, respaldo del OCR (§8.4, memoria
 * facturas-nombradas-por-placa). El pequeño la usa para enrutar comprobantes en la carga masiva
 * cuando el OCR no logra leer la placa del contenido.
 */
export function placaDesdeNombre(nombre: string): string | null {
  const limpio = nombre.toUpperCase().replace(/\.[A-Z0-9]+$/, '');
  const m = limpio.match(/([A-Z]{3})[\s_-]?(\d{3}|\d{2}[A-Z])/);
  return m ? `${m[1]}${m[2]}` : null;
}

// ─────────────────────────── Parsing de la respuesta ─────────────────────────

function parseJSONLoose(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim());
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch { return null; } }
    return null;
  }
}

function leerCampoCrudo(raw: unknown): CampoCrudo {
  if (!raw || typeof raw !== 'object') return { valor: null, confianza: null };
  const o = raw as { valor?: unknown; confianza?: unknown };
  const conf = typeof o.confianza === 'string' ? o.confianza.toLowerCase() : null;
  const confianza = (conf === 'alta' || conf === 'media' || conf === 'baja') ? conf : null;
  const valor = o.valor === null || o.valor === undefined || o.valor === '' ? null : String(o.valor);
  return { valor, confianza };
}

// ─────────────────────────── Llamada al modelo ───────────────────────────────

function bloqueDocumento(doc: DocumentoAAnalizar): Record<string, unknown> {
  const data = doc.contenido.toString('base64');
  const ct = doc.contentType.toLowerCase();
  if (ct.includes('pdf')) {
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } };
  }
  // Imagen (jpg/png/webp/gif). Media type acotado a lo que Anthropic acepta.
  const media = ct.includes('png') ? 'image/png'
    : ct.includes('webp') ? 'image/webp'
    : ct.includes('gif') ? 'image/gif'
    : 'image/jpeg';
  return { type: 'image', source: { type: 'base64', media_type: media, data } };
}

/** Adjunto para el registro de consumo de IA (contrato `ia-consumo` v1): tipo, tamaño y huella, nunca el contenido. */
function archivoIa(doc: Pick<DocumentoAAnalizar, 'contentType' | 'contenido'>): ArchivoIa {
  return {
    mime: doc.contentType || null,
    bytes: doc.contenido.length,
    sha256: createHash('sha256').update(doc.contenido).digest('hex'),
  };
}

/**
 * Abre el ámbito de IA de un documento: proceso del catálogo y, si quien llama no dio una placa, la del
 * nombre del archivo (`placaDesdeNombre`). Todas las pasadas del documento comparten `correlacion_id`.
 */
function enContextoDocumento<T>(proceso: ProcesoIaFlito, doc: Pick<DocumentoAAnalizar, 'nombreArchivo'>, fn: () => Promise<T>): Promise<T> {
  const placa = leerContextoIa().placa ?? placaDesdeNombre(doc.nombreArchivo ?? '');
  return conContextoIa({ ...procesoIa(proceso), promptCodigo: proceso, placa }, fn);
}

/** Texto de la respuesta: los modelos con razonamiento anteponen un bloque `thinking`, así que el texto no siempre es el primero. */
function textoDeRespuesta(data: unknown): string {
  const bloques = (data as { content?: Array<{ type?: string; text?: string }> } | null)?.content ?? [];
  return bloques.filter((b) => (b.type ?? 'text') === 'text').map((b) => b.text ?? '').join('');
}

const MAX_TOKENS_PASADA = 1500;
const MAX_TOKENS_PARTICION = 2000;

/** Una pasada contra un modelo. Devuelve el mapa crudo campo→{valor,confianza} o null si no parseó. */
export async function pasada(
  doc: DocumentoAAnalizar,
  modelo: string,
  prompt: string,
  systemExtra: string,
  maxTokens: number = MAX_TOKENS_PASADA,
): Promise<Record<string, CampoCrudo> | null> {
  const payload = {
    model: modelo,
    max_tokens: maxTokens,
    system: SISTEMA_OCR + (systemExtra ? `\n\n${systemExtra}` : ''),
    messages: [{ role: 'user', content: [bloqueDocumento(doc), { type: 'text', text: prompt }] }],
  };

  // La huella se calcula una vez por documento: `extraer` ya la abrió para las dos pasadas.
  const archivo = leerContextoIa().archivo?.sha256 ? {} : { archivo: archivoIa(doc) };
  const res = await conContextoIa(archivo, () => anthropicMessages(payload, 'ocr'));
  if (!res.ok) throw new OcrNoDisponibleError(res.status, res.message);

  const text = textoDeRespuesta(res.data);
  const parsed = parseJSONLoose(text);
  if (!parsed) {
    log.warn({ modelo }, 'OCR: respuesta no parseable como JSON');
    anotarConsumoIa(res.consumoId, { resultado: 'respuesta_invalida', errorCodigo: 'json_no_parseable' });
    return null;
  }

  const salida: Record<string, CampoCrudo> = {};
  for (const [k, v] of Object.entries(parsed)) salida[k] = leerCampoCrudo(v);
  return salida;
}

/**
 * Pasada de PARTICIÓN de un consolidado (Épica #12245): Haiku, `PROMPT_PARTICION_CONSOLIDADO`, sin
 * escalación. No devuelve campos sino el JSON crudo del modelo (`{ total_paginas, documentos }`) o
 * `null` si no parseó; validar rango, solapes y cobertura es de quien parte
 * (`flito-comprobantes.ocr.ts`), que ante cualquier fallo cae a una página por documento. `max_tokens`
 * más alto que el de `pasada` porque un consolidado de 100 páginas puede devolver 100 grupos.
 *
 * Lanza `OcrNoDisponibleError` como las demás pasadas; el que parte decide si eso es una caída
 * (lo es) o un error (no lo es).
 */
export async function particionConsolidado(
  doc: Omit<DocumentoAAnalizar, 'umbral'>, opciones: OpcionesParticion = {},
): Promise<Record<string, unknown> | null> {
  return enContextoDocumento('particion_consolidado', doc, () => particionConsolidadoEnContexto(doc, opciones));
}

async function particionConsolidadoEnContexto(doc: Omit<DocumentoAAnalizar, 'umbral'>, opciones: OpcionesParticion): Promise<Record<string, unknown> | null> {
  const payload = {
    model: opciones.modelo ?? env.ANTHROPIC_MODEL_HAIKU,
    max_tokens: opciones.maxTokens ?? MAX_TOKENS_PARTICION,
    system: SISTEMA_OCR,
    messages: [{ role: 'user', content: [bloqueDocumento({ ...doc, umbral: 0 }), { type: 'text', text: PROMPT_PARTICION_CONSOLIDADO }] }],
  };
  const res = await conContextoIa({ archivo: archivoIa(doc) }, () => anthropicMessages(payload, 'ocr'));
  if (!res.ok) throw new OcrNoDisponibleError(res.status, res.message);
  const text = textoDeRespuesta(res.data);
  const parsed = parseJSONLoose(text);
  if (!parsed) {
    log.warn('OCR: partición de consolidado no parseable como JSON');
    anotarConsumoIa(res.consumoId, { resultado: 'respuesta_invalida', errorCodigo: 'json_no_parseable' });
  }
  return parsed;
}

/** Contrato `ia-consumo` v1: la lectura local también deja su fila (proveedor `tesseract`, 0 tokens, costo NULL). */
async function textoConConsumo(
  obtener: () => Promise<string>, motivo: 'sin_api_key' | 'anthropic_fallo' | 'segunda_opinion',
): Promise<string> {
  const inicio = new Date();
  try {
    const texto = await obtener();
    registrarConsumoIa({ proveedor: 'tesseract', inicio, fin: new Date(), resultado: 'exito', metadatos: { motivo, caracteres: texto.length } });
    return texto;
  } catch (e) {
    registrarConsumoIa({
      proveedor: 'tesseract', inicio, fin: new Date(), resultado: 'error_proveedor',
      errorCodigo: (e as Error)?.name ?? 'Error', metadatos: { motivo },
    });
    throw e;
  }
}

/** Bug #15217: el texto local de un comprobante que Claude SÍ leyó, para contrastar las dos lecturas. */
export async function textoSegundaOpinion(doc: Omit<DocumentoAAnalizar, 'umbral'>, obtener: () => Promise<string>): Promise<string> {
  return enContextoDocumento('ocr_comprobante_universal', doc,
    () => conContextoIa({ archivo: archivoIa(doc) }, () => textoConConsumo(obtener, 'segunda_opinion')));
}

/**
 * Fallback local (pdftotext/Tesseract + patrones). Solo la LECTURA es local; el cruce placa/VIN,
 * el umbral y el veredicto siguen siendo la lógica de quien llama. Siempre disponible (Bug #14229):
 * sin API key o cuando Anthropic falla en la 1.ª pasada — sin interruptor `OCR_LOCAL`.
 */
async function extraerLocal(
  doc: DocumentoAAnalizar,
  campos: readonly string[],
  normalizadores: Record<string, (v: string) => string | null>,
  motivo: 'sin_api_key' | 'anthropic_fallo',
  camposSinLecturaLocal: readonly string[],
  opciones: OpcionesLectura,
): Promise<Record<string, CampoExtraido>> {
  const texto = await textoConConsumo(opciones.textoLocal ?? (() => textoDocumento(doc)), motivo);
  const crudoLocal = (opciones.lecturaLocal
    ? opciones.lecturaLocal(texto)
    : camposDesdeTexto(texto, campos.filter((c) => !camposSinLecturaLocal.includes(c)))) ?? {};
  const salidaLocal: Record<string, CampoExtraido> = {};
  for (const campo of campos) {
    salidaLocal[campo] = aCampoExtraido(crudoLocal[campo] ?? { valor: null, confianza: null }, doc.umbral, normalizadores[campo]);
  }
  log.info({ motivo, campos: campos.length, chars: texto.length }, 'OCR local (fallback)');
  opciones.alLeer?.('local');
  return salidaLocal;
}

/**
 * Extrae los campos pedidos. Doble pasada como el pipeline del grande: primero Haiku (barato); si
 * algún campo de `camposEscalacion` no salió 'alta', reintenta con Sonnet y se queda, por campo, con
 * la lectura de mayor confianza. Así lo dudoso se verifica con el modelo más capaz antes de decidir
 * revisión, y lo nítido no gasta una segunda llamada.
 *
 * Si no hay API key, o la 1.ª pasada (Haiku) lanza `OcrNoDisponibleError` (cuota, 429, timeout, 5xx),
 * cae al fallback local. Si el local también falla, el error se propaga. Sonnet caído no dispara
 * fallback: se conserva Haiku (Bug #14229).
 */
async function extraer(
  proceso: ProcesoIaFlito,
  doc: DocumentoAAnalizar,
  prompt: string,
  campos: readonly string[],
  camposEscalacion: readonly string[],
  normalizadores: Record<string, (v: string) => string | null>,
  camposSinLecturaLocal: readonly string[] = [],
  opciones: OpcionesLectura = {},
): Promise<Record<string, CampoExtraido>> {
  return enContextoDocumento(proceso, doc, () => conContextoIa({ archivo: archivoIa(doc) },
    () => extraerEnContexto(doc, opciones.prompt ?? prompt, campos, camposEscalacion, normalizadores, camposSinLecturaLocal, opciones)));
}

async function extraerEnContexto(
  doc: DocumentoAAnalizar,
  prompt: string,
  campos: readonly string[],
  camposEscalacion: readonly string[],
  normalizadores: Record<string, (v: string) => string | null>,
  camposSinLecturaLocal: readonly string[],
  opciones: OpcionesLectura,
): Promise<Record<string, CampoExtraido>> {
  if (!env.ANTHROPIC_API_KEY) {
    return extraerLocal(doc, campos, normalizadores, 'sin_api_key', camposSinLecturaLocal, opciones);
  }

  let crudo: Record<string, CampoCrudo>;
  try {
    const p1 = await pasada(doc, opciones.modelo ?? env.ANTHROPIC_MODEL_HAIKU, prompt, '', opciones.maxTokens);
    crudo = p1 ?? {};
  } catch (e) {
    if (!(e instanceof OcrNoDisponibleError)) throw e;
    // Sin PII del documento: solo status/mensaje del upstream.
    log.warn({ status: e.status, err: e.message }, 'OCR: Anthropic no disponible; se usa fallback local');
    return extraerLocal(doc, campos, normalizadores, 'anthropic_fallo', camposSinLecturaLocal, opciones);
  }

  opciones.alLeer?.('claude');

  const necesitaEscalar = opciones.debeEscalar
    ? opciones.debeEscalar(crudo)
    : camposEscalacion.some((c) => crudo[c]?.confianza !== 'alta');
  if (necesitaEscalar) {
    const extra = 'La lectura previa con un modelo rápido dejó campos dudosos. Verifica cada campo con máximo rigor citando la zona del documento que lo soporta. Si aun así no puedes leer un campo, valor=null y confianza=null.';
    try {
      const p2 = await conContextoIa({ pasada: 2 }, () => pasada(doc, env.ANTHROPIC_MODEL_SONNET, prompt, extra, opciones.maxTokens));
      if (p2) crudo = fusionar(crudo, p2, campos);
    } catch (e) {
      // Sonnet caído no invalida la primera pasada: seguimos con Haiku (mejor que nada). Un fallo
      // total (ambas pasadas) ya habría lanzado en la primera → fallback local arriba.
      log.warn({ err: (e as Error).message }, 'OCR: segunda pasada (Sonnet) falló; se usa Haiku');
    }
  }

  const salida: Record<string, CampoExtraido> = {};
  for (const campo of campos) {
    salida[campo] = aCampoExtraido(crudo[campo] ?? { valor: null, confianza: null }, doc.umbral, normalizadores[campo]);
  }
  return salida;
}

/** Por campo, gana la pasada con mayor confianza (desempate: la segunda, más capaz). */
function fusionar(a: Record<string, CampoCrudo>, b: Record<string, CampoCrudo>, campos: readonly string[]): Record<string, CampoCrudo> {
  const out: Record<string, CampoCrudo> = {};
  for (const c of campos) {
    const ca = a[c] ?? { valor: null, confianza: null };
    const cb = b[c] ?? { valor: null, confianza: null };
    out[c] = aNumerica(cb.confianza) >= aNumerica(ca.confianza) ? cb : ca;
  }
  return out;
}

function aCampoExtraido(crudo: CampoCrudo, umbral: number, normalizar?: (v: string) => string | null): CampoExtraido {
  const valor = crudo.valor !== null && normalizar ? normalizar(crudo.valor) : crudo.valor;
  // Si la normalización descarta el valor (p.ej. un "valor" que no era un número), no puede ser
  // confiable aunque el modelo dijera 'alta': no hay dato que dar por bueno.
  const confianza = valor === null ? 0 : aNumerica(crudo.confianza);
  return { valor, confianza, confiable: confianza >= umbral };
}

// ─────────────────────────── Normalizadores por campo ────────────────────────

const placaN = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '') || null;
const vinN = (v: string) => v.toUpperCase().replace(/\s/g, '') || null; // exacto salvo espacios
const textoExactoN = (v: string) => v.trim().toUpperCase() || null;     // póliza/factura/recibo: NO se tocan separadores
const trimN = (v: string) => v.trim() || null;
const anioN = (v: string) => { const m = v.match(/(?:19|20)\d{2}/); return m ? m[0] : null; };

// ── Normalizadores del COMPRADOR de la factura de venta (HU #12092, AC5) ─────────────────────────
//
// **Lo que no cabe en su columna destino se descarta, no se trunca.** Es el mismo mecanismo que ya
// usa `normalizarPesos`: `aCampoExtraido` convierte un `null` de la normalización en
// `confianza: 0, confiable: false`, así que el campo llega al formulario vacío en vez de llegar con
// un valor recortado que `altaSchema` rechazaría después con un 400 sobre algo que el usuario nunca
// escribió. Un nombre cortado por la mitad es peor que un nombre ausente: parece correcto.

/** Descarta lo que no quepa en la columna a la que este valor va a acabar yendo. */
const cota = (max: number) => (v: string | null): string | null => (v !== null && v.length > max ? null : v);

/**
 * Texto libre del titular: se conserva tal como está escrito, solo sin espacios de borde.
 *
 * `trimN` y NO `textoExactoN`: este valor no se persiste directamente, se PRELLENA en un formulario
 * que una persona lee y corrige. Forzar mayúsculas convertiría «Juana Pérez» en «JUANA PÉREZ» y
 * obligaría a reescribirlo; el `numeroPoliza` sí se sube a mayúsculas porque es un identificador.
 */
const textoTitularN = (max: number) => (v: string) => cota(max)(trimN(v));

/**
 * Documento del comprador: sin puntos, comas ni espacios, en mayúsculas (AC5).
 *
 * **Conserva letras y el guion.** El AC nombra puntos y comas; quitar el guion borraría el dígito de
 * verificación de un NIT («900.123.456-7» → «9001234567» pierde el 7) y quitar las letras rompería un
 * pasaporte o una cédula de extranjería. Destino: `flito_compradores.numero_documento`, varchar(30).
 */
const numeroDocumentoN = (v: string) => cota(30)(v.toUpperCase().replace(/[.,\s]/g, '').trim() || null);

/** Celular: SOLO dígitos (AC5). Destino `flito_compradores.celular`, varchar(30). */
const celularN = (v: string) => cota(30)(v.replace(/\D/g, '') || null);

/**
 * Tipo de documento: uno de `TIPOS_DOCUMENTO_RUNT` o `null`, **nunca un valor inventado** (AC5).
 *
 * Se cruza contra la MISMA constante que valida el alta del canal (`documentoSchema`): si el modelo
 * devuelve «CEDULA» o «NIT.», el campo llega vacío y la persona lo elige, en vez de llegar con un
 * valor que el `z.enum` del alta rechazaría con un 400 sobre un desplegable que se rellenó solo.
 */
const tipoDocumentoN = (v: string): string | null => {
  const limpio = v.trim().toUpperCase().replace(/[^A-Z]/g, '');
  return (TIPOS_DOCUMENTO_RUNT as readonly string[]).includes(limpio) ? limpio : null;
};

// ── Normalizadores del COMPROBANTE UNIVERSAL (Épica #12245, HU #12610) ───────────────────────────
//
// Tres catálogos cerrados con el mismo mecanismo que `tipoDocumentoN`: fuera del catálogo → `null`,
// y `aCampoExtraido` lo convierte en `confianza: 0`. Un modelo que responde «factura» o «sí» no
// rellena nada: el documento cae a la cola como sin identificar y una persona lo clasifica.

/** Catálogo cerrado genérico: el literal en minúsculas, o `null`. Nunca un valor inventado. */
const deCatalogoN = (catalogo: readonly string[]) => (v: string): string | null => {
  const limpio = v.trim().toLowerCase();
  return catalogo.includes(limpio) ? limpio : null;
};
const tipoDocumentoComprobanteN = deCatalogoN(TIPOS_DOCUMENTO_COMPROBANTE);
const conceptoN = deCatalogoN(CONCEPTOS_COSTO);
const booleanoN = deCatalogoN(['true', 'false']);
/** El ID FLIT conserva sus separadores («FLIT-ARHZZ1» ≠ «FLITARHZZ1»): es `textoExactoN` con nombre. */
const idFlitN = textoExactoN;

// ─────────────────────────── Extractores públicos ────────────────────────────

/** Factura/póliza de SOAT. Vigencia y expedición se extraen pero NO se exigen (D-7). */
export async function extraerFacturaSoat(doc: DocumentoAAnalizar, opciones: OpcionesLectura = {}): Promise<ExtraccionSoat> {
  const campos = [
    CampoSoat.PLACA, CampoSoat.VIN, CampoSoat.NUMERO_POLIZA, CampoSoat.VALOR_TOTAL,
    CampoSoat.ASEGURADORA, CampoSoat.FECHA_EXPEDICION, CampoSoat.VIGENCIA_DESDE, CampoSoat.VIGENCIA_HASTA,
  ] as const;
  // Escalar si la llave o algún campo requerido para pagar (§ CAMPOS_REQUERIDOS) queda dudoso.
  const escalacion = [CampoSoat.PLACA, CampoSoat.VIN, CampoSoat.NUMERO_POLIZA, CampoSoat.VALOR_TOTAL, CampoSoat.ASEGURADORA];
  const r = await extraer('ocr_factura_soat', doc, PROMPT_FACTURA_SOAT, campos, escalacion, {
    [CampoSoat.PLACA]: placaN, [CampoSoat.VIN]: vinN, [CampoSoat.NUMERO_POLIZA]: textoExactoN,
    [CampoSoat.VALOR_TOTAL]: normalizarPesos, [CampoSoat.ASEGURADORA]: trimN,
    [CampoSoat.FECHA_EXPEDICION]: normalizarFecha, [CampoSoat.VIGENCIA_DESDE]: normalizarFecha,
    [CampoSoat.VIGENCIA_HASTA]: normalizarFecha,
  }, [], opciones);
  return r as ExtraccionSoat;
}

/**
 * Recibo de impuesto. Solo valorTotal bloquea el avance a pagado (§8.3).
 *
 * HU #12614: `selloPagado` se lee en la MISMA llamada (`"true"` | `"false"` | null; fuera de catálogo
 * → null con confianza 0). No entra en `escalacion`: el sello es un veto y ante la duda se respeta
 * la fase declarada, así que una lectura floja no justifica la segunda pasada por archivo.
 */
export async function extraerReciboImpuesto(doc: DocumentoAAnalizar, opciones: OpcionesLectura = {}): Promise<ExtraccionImpuesto> {
  const campos = [
    CampoImpuesto.PLACA, CampoImpuesto.VALOR_TOTAL, CampoImpuesto.NUMERO_RECIBO,
    CampoImpuesto.FECHA_PAGO, CampoImpuesto.ANIO_GRAVABLE, CampoImpuesto.SELLO_PAGADO,
  ] as const;
  const escalacion = [CampoImpuesto.PLACA, CampoImpuesto.VALOR_TOTAL];
  const r = await extraer('ocr_recibo_impuesto', doc, PROMPT_RECIBO_IMPUESTO, campos, escalacion, {
    [CampoImpuesto.PLACA]: placaN, [CampoImpuesto.VALOR_TOTAL]: normalizarPesos,
    [CampoImpuesto.NUMERO_RECIBO]: textoExactoN, [CampoImpuesto.FECHA_PAGO]: normalizarFecha,
    [CampoImpuesto.ANIO_GRAVABLE]: anioN, [CampoImpuesto.SELLO_PAGADO]: booleanoN,
  }, [], opciones);
  return r as ExtraccionImpuesto;
}

/**
 * Recibo de caja del pago en ventanilla (HU #12591). Tres campos y ninguna placa: el impuesto ya
 * está identificado porque se carga desde su detalle. Devuelve la misma forma `ExtraccionImpuesto`
 * (un subconjunto) para que conciliar/revisión/pantalla funcionen sin tipo nuevo. Solo valorTotal
 * escala y bloquea el avance a pagado.
 */
export async function extraerReciboCaja(doc: DocumentoAAnalizar, opciones: OpcionesLectura = {}): Promise<ExtraccionImpuesto> {
  const campos = [CampoImpuesto.VALOR_TOTAL, CampoImpuesto.FECHA_PAGO, CampoImpuesto.NUMERO_RECIBO] as const;
  const escalacion = [CampoImpuesto.VALOR_TOTAL];
  const r = await extraer('ocr_recibo_caja', doc, PROMPT_RECIBO_CAJA, campos, escalacion, {
    [CampoImpuesto.VALOR_TOTAL]: normalizarPesos, [CampoImpuesto.FECHA_PAGO]: normalizarFecha,
    [CampoImpuesto.NUMERO_RECIBO]: textoExactoN,
  }, [], opciones);
  return r as ExtraccionImpuesto;
}

/**
 * Recibo / cuenta de cobro de DERECHO DE TRÁMITE (HU #10950). Solo `valorTotal` bloquea el registro
 * (la placa se valida aparte: es la llave de cruce). Radicado, organismo y tipo se extraen pero no
 * se exigen — varían mucho entre organismos y su ausencia no impide saber cuánto se pagó.
 *
 * `promptHint` es la pista opcional del organismo (`flito_ocr_prompt_hint`): así un formato rebelde
 * se resuelve con una línea de configuración en vez de con un extractor propio.
 */
export async function extraerDerechoTramite(
  doc: DocumentoAAnalizar,
  promptHint?: string | null,
  opciones: OpcionesLectura = {},
): Promise<ExtraccionDerechoTramite> {
  const campos = [
    CampoDerechoTramite.PLACA, CampoDerechoTramite.VALOR_TOTAL, CampoDerechoTramite.FECHA_PAGO,
    CampoDerechoTramite.NUMERO_RADICADO, CampoDerechoTramite.ORGANISMO, CampoDerechoTramite.TIPO_TRAMITE,
    CampoDerechoTramite.CLASE,
  ] as const;
  const escalacion = [CampoDerechoTramite.PLACA, CampoDerechoTramite.VALOR_TOTAL];
  const hint = promptHint?.trim();
  const prompt = hint
    ? `${PROMPT_DERECHO_TRAMITE}\n\nPISTA ESPECÍFICA DE ESTE ORGANISMO (tiene prioridad sobre las indicaciones genéricas de arriba): ${hint}`
    : PROMPT_DERECHO_TRAMITE;
  const r = await extraer('ocr_derecho_tramite', doc, prompt, campos, escalacion, {
    [CampoDerechoTramite.PLACA]: placaN,
    [CampoDerechoTramite.VALOR_TOTAL]: normalizarPesos,
    [CampoDerechoTramite.FECHA_PAGO]: normalizarFecha,
    [CampoDerechoTramite.NUMERO_RADICADO]: textoExactoN,
    [CampoDerechoTramite.ORGANISMO]: textoExactoN,
    [CampoDerechoTramite.TIPO_TRAMITE]: textoExactoN,
    [CampoDerechoTramite.CLASE]: textoExactoN,
  }, [], opciones);
  return r as ExtraccionDerechoTramite;
}

/**
 * Factura de VENTA del vehículo: los cinco campos documentales de siempre MÁS los nueve del
 * COMPRADOR (HU #12092, Feature #12073).
 *
 * ── Un solo llamador, y decirlo es parte del contrato ────────────────────────────────────────────
 *
 * Lo usa **el canal Cliente** (`leerFacturaVenta` en `flito-soat-cliente.service.ts`) y nadie más:
 * es una lectura que PRELLENA un formulario, no persiste nada y no decide nada. El flujo de
 * impuestos/FLIT sigue sin analizar la factura con OCR (ver la nota del final del archivo).
 *
 * ── Escalación a Sonnet: los cinco campos que acaban siendo el TITULAR LEGAL ─────────────────────
 *
 * `numeroDocumento`, `tipoDocumento`, `nombres`, `apellidos` y `razonSocial` van a la escalación
 * junto a la llave del vehículo y al valor. No es por importancia abstracta: son los que deciden a
 * nombre de quién queda la solicitud, y son justo donde el error caro de esta plantilla —confundir
 * al comprador con el concesionario emisor— produce un valor plausible y equivocado. Con catorce
 * campos la segunda pasada se disparará casi siempre; es UNA llamada más en un endpoint que el rate
 * limit del canal acota a 20 por ventana, y es lo que compra el «no inventar» del AC3.
 *
 * `direccion`, `municipio`, `departamento` y `celular` NO escalan: son datos de contacto que la
 * persona ve y corrige en el formulario, y un error ahí no cambia de quién es el vehículo.
 */
export async function extraerFacturaVenta(doc: DocumentoAAnalizar): Promise<ExtraccionFacturaVenta> {
  const campos = [
    CampoFacturaVenta.PLACA, CampoFacturaVenta.VIN, CampoFacturaVenta.NUMERO_FACTURA,
    CampoFacturaVenta.FECHA_FACTURA, CampoFacturaVenta.VALOR_VEHICULO,
    ...CAMPOS_COMPRADOR_FACTURA,
  ] as const;
  const escalacion = [
    CampoFacturaVenta.PLACA, CampoFacturaVenta.VIN, CampoFacturaVenta.VALOR_VEHICULO,
    CampoFacturaVenta.NUMERO_DOCUMENTO, CampoFacturaVenta.TIPO_DOCUMENTO,
    CampoFacturaVenta.NOMBRES, CampoFacturaVenta.APELLIDOS, CampoFacturaVenta.RAZON_SOCIAL,
  ];
  const r = await extraer('ocr_factura_venta', doc, PROMPT_FACTURA_VENTA, campos, escalacion, {
    [CampoFacturaVenta.PLACA]: placaN,
    [CampoFacturaVenta.VIN]: vinN,
    [CampoFacturaVenta.NUMERO_FACTURA]: textoExactoN,
    [CampoFacturaVenta.FECHA_FACTURA]: normalizarFecha,
    [CampoFacturaVenta.VALOR_VEHICULO]: normalizarPesos,
    // Las cotas son las de las columnas de `flito_compradores` a las que el alta del canal manda
    // cada valor, y las mismas que declara `titularCampos` en la ruta del canal.
    [CampoFacturaVenta.NOMBRES]: textoTitularN(200),
    [CampoFacturaVenta.APELLIDOS]: textoTitularN(200),
    [CampoFacturaVenta.RAZON_SOCIAL]: textoTitularN(200),
    [CampoFacturaVenta.TIPO_DOCUMENTO]: tipoDocumentoN,
    [CampoFacturaVenta.NUMERO_DOCUMENTO]: numeroDocumentoN,
    [CampoFacturaVenta.DIRECCION]: textoTitularN(300),
    [CampoFacturaVenta.MUNICIPIO]: textoTitularN(100),
    [CampoFacturaVenta.DEPARTAMENTO]: textoTitularN(100),
    [CampoFacturaVenta.CELULAR]: celularN,
  });
  return r as ExtraccionFacturaVenta;
}

/**
 * Fallback OCR del análisis post-envío de Impuestos (HU #12826, AC2): la factura FLIT no trae Notas
 * Finales reconocibles. Mismo motor (`extraer`, Haiku → Sonnet) con `PROMPT_FACTURA_VENTA_VEHICULO`;
 * escalan VIN, año y marca, que son las llaves del cruce con el RUNT (HU 12827). Los normalizadores
 * de VIN/año/cilindrada/línea son los del parser determinístico, para que las dos fuentes
 * persistan la misma forma.
 *
 * HU #14293: número, fecha de emisión y avalúo tienen también los normalizadores del parser, y no
 * escalan: se muestran, no deciden.
 *
 * HU #14663: el fallback local SÍ los lee (`camposSinLecturaLocal = []`), con tope de confianza
 * `'media'` —nunca `'alta'`: el motor local no confirma el orden día/mes de la fecha de emisión ni
 * la fila del producto del avalúo— y solo con etiqueta explícita en el documento (`FECHA DE
 * EMISIÓN`, `SUBTOTAL BASE GRAVABLE`); sin esa etiqueta el campo queda ausente en vez de tomar por
 * accidente otra fecha u otro monto del documento.
 *
 * HU #14665: además los cinco campos de IDENTIDAD del propietario/comprador (`tipoDocumento`,
 * `numeroDocumento`, `nombres`, `apellidos`, `razonSocial`), con los MISMOS normalizadores que usa
 * `extraerFacturaVenta` para esos campos. Entran a `escalacion` por el mismo criterio que allí: son
 * los que decidan a nombre de quién queda la certificación, y es donde el error caro de esta
 * plantilla —confundir al comprador con el concesionario emisor— produce un valor plausible y
 * equivocado. El fallback local no tiene patrón de identidad: sin motor esos cinco quedan ausentes.
 */
export async function extraerVehiculoFacturaVenta(doc: DocumentoAAnalizar): Promise<ExtraccionFacturaVentaImpuestoCampos> {
  const campos = [
    CampoVehiculoFacturaVenta.VIN, CampoVehiculoFacturaVenta.MARCA, CampoVehiculoFacturaVenta.LINEA, CampoVehiculoFacturaVenta.ANIO_VEHICULO,
    CampoVehiculoFacturaVenta.COLOR, CampoVehiculoFacturaVenta.CILINDRADA, CampoVehiculoFacturaVenta.CLASE,
    CampoFacturaVenta.DIRECCION, CampoFacturaVenta.MUNICIPIO, CampoFacturaVenta.DEPARTAMENTO,
    CampoFacturaVenta.TIPO_DOCUMENTO, CampoFacturaVenta.NUMERO_DOCUMENTO,
    CampoFacturaVenta.NOMBRES, CampoFacturaVenta.APELLIDOS, CampoFacturaVenta.RAZON_SOCIAL,
    ...CAMPOS_DOCUMENTO_FACTURA,
  ] as const;
  const escalacion = [
    CampoVehiculoFacturaVenta.VIN, CampoVehiculoFacturaVenta.ANIO_VEHICULO, CampoVehiculoFacturaVenta.MARCA,
    CampoFacturaVenta.TIPO_DOCUMENTO, CampoFacturaVenta.NUMERO_DOCUMENTO,
    CampoFacturaVenta.NOMBRES, CampoFacturaVenta.APELLIDOS, CampoFacturaVenta.RAZON_SOCIAL,
  ];
  const r = await extraer('ocr_vehiculo_factura_venta', doc, PROMPT_FACTURA_VENTA_VEHICULO, campos, escalacion, {
    [CampoDocumentoFacturaImpuesto.NUMERO_FACTURA]: numeroFacturaN,
    [CampoDocumentoFacturaImpuesto.FECHA_FACTURA]: fechaFacturaN,
    [CampoDocumentoFacturaImpuesto.AVALUO_COMERCIAL]: importeFacturaN,
    [CampoVehiculoFacturaVenta.VIN]: vinFacturaN,
    [CampoVehiculoFacturaVenta.MARCA]: textoTitularN(60),
    [CampoVehiculoFacturaVenta.LINEA]: lineaN,
    [CampoVehiculoFacturaVenta.ANIO_VEHICULO]: (v: string) => anioVehiculoN(v),
    [CampoVehiculoFacturaVenta.COLOR]: textoTitularN(60),
    [CampoVehiculoFacturaVenta.CILINDRADA]: cilindradaN,
    [CampoVehiculoFacturaVenta.CLASE]: textoTitularN(60),
    [CampoFacturaVenta.DIRECCION]: textoTitularN(300),
    [CampoFacturaVenta.MUNICIPIO]: textoTitularN(100),
    [CampoFacturaVenta.DEPARTAMENTO]: textoTitularN(100),
    // Mismos normalizadores que `extraerFacturaVenta` para el titular (HU #14665).
    [CampoFacturaVenta.TIPO_DOCUMENTO]: tipoDocumentoN,
    [CampoFacturaVenta.NUMERO_DOCUMENTO]: numeroDocumentoN,
    [CampoFacturaVenta.NOMBRES]: textoTitularN(200),
    [CampoFacturaVenta.APELLIDOS]: textoTitularN(200),
    [CampoFacturaVenta.RAZON_SOCIAL]: textoTitularN(200),
  }, []);
  return r as ExtraccionFacturaVentaImpuestoCampos;
}

/**
 * Lectura UNIVERSAL de un comprobante (Épica #12245, ADR-0018 §2): qué documento es, si acredita un
 * pago, de qué concepto, las tres llaves de cruce y el valor. Un solo prompt para todo el catálogo;
 * los tipos con extractor propio se releen después con él (`leerSubDocumento`, en
 * flito-comprobantes.ocr.ts), que es quien fusiona.
 *
 * Escalan a Sonnet la clasificación entera (tipo, es-pago, concepto), el valor y las tres llaves:
 * son los campos que deciden a qué trámite y a qué columna va el dinero. Fecha, número y emisor no
 * escalan: se muestran, no deciden. Solo los diez campos del catálogo salen; cualquier otra clave que
 * devuelva el modelo (un nombre, una cédula) se descarta aquí y no llega a persistirse.
 */
export async function extraerComprobanteUniversal(doc: DocumentoAAnalizar, opciones: OpcionesLectura = {}): Promise<ExtraccionComprobante> {
  const campos = Object.values(CampoComprobante);
  const escalacion = [
    CampoComprobante.TIPO_DOCUMENTO, CampoComprobante.ES_COMPROBANTE_PAGO, CampoComprobante.CONCEPTO,
    CampoComprobante.VALOR_TOTAL, CampoComprobante.PLACA, CampoComprobante.VIN, CampoComprobante.ID_FLIT,
  ];
  const r = await extraer('ocr_comprobante_universal', doc, PROMPT_COMPROBANTE_UNIVERSAL, campos, escalacion, {
    [CampoComprobante.TIPO_DOCUMENTO]: tipoDocumentoComprobanteN,
    [CampoComprobante.ES_COMPROBANTE_PAGO]: booleanoN,
    [CampoComprobante.CONCEPTO]: conceptoN,
    [CampoComprobante.PLACA]: placaN,
    [CampoComprobante.VIN]: vinN,
    [CampoComprobante.ID_FLIT]: idFlitN,
    [CampoComprobante.VALOR_TOTAL]: normalizarPesos,
    [CampoComprobante.FECHA_PAGO]: normalizarFecha,
    [CampoComprobante.NUMERO_DOCUMENTO]: textoExactoN,
    // Cota de `flito_comprobantes.emisor` (varchar(150)); lo que no cabe se descarta, no se trunca.
    [CampoComprobante.EMISOR]: textoTitularN(150),
  }, [], opciones);
  return r as ExtraccionComprobante;
}

// Integración FLIT (Fase 8): en el flujo de IMPUESTOS/FLIT la factura de venta viene de FLIT y no se
// analiza con OCR — ahí el extractor de arriba no se llama y esa decisión sigue en pie. Lo que la HU
// #12092 reinstaura es su uso en el canal Cliente, donde la factura la adjunta el propio cliente y es
// la única fuente documental del comprador. SOAT y recibo de impuesto mantienen su OCR de siempre.
