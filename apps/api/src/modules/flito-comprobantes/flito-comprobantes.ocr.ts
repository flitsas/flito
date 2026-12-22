// FLITO Comprobantes — lectura de cualquier documento y partición de consolidados (HU #12610,
// Feature #12605, Épica #12245, ADR-0018 §2-3).
//
// Tres etapas, y este archivo une las tres:
//   (a) **Partición** (`particionar`): un archivo entra y salen N sub-documentos. Una imagen o un PDF
//       de una página ES el documento (no se toca ni se reserializa: el dedup por hash depende de
//       ello). Un PDF de 2..100 páginas se delimita con una pasada barata del modelo
//       (`PROMPT_PARTICION_CONSOLIDADO`); si la respuesta no sirve —no parsea, páginas fuera de
//       rango, solapes— o el OCR está caído, se cae a UNA PÁGINA = UN DOCUMENTO (`separarPaginas`,
//       el patrón de derechos). De 101 a 150 páginas ni se intenta el modelo; más de 150 es
//       `PdfDemasiadoGrandeError` y el archivo entero va a `fallidos`.
//   (b) **Universal** (`extraerComprobanteUniversal`, en flito-ocr.service.ts): qué es, si es un
//       pago, de qué concepto, llaves y valor.
//   (c) **Especializada** (`leerSubDocumento`): si la universal dice con confianza que es un SOAT, un
//       recibo de impuesto, un recibo de caja o un derecho, se relee con el extractor de siempre y se
//       conserva su forma nativa (`extraccionDestino`, la que `marcarPagado`/`conciliar`/
//       `registrarDesdeRevision` ya saben persistir). La universal se corrige campo a campo SOLO
//       cuando la especializada trae MAYOR confianza: la etapa (c) afina, no pisa.
//   (d) **Segunda opinión** (Bug #15217): si el comprobante podría auto-aplicarse, se contrasta con el
//       OCR local y con el nombre del archivo y queda como `evidencia`. Nunca rompe la lectura.
//
// Qué NO hace: persistir, cruzar con trámites ni decidir motivos de pendiente. Eso es de las HUs de
// carga y cruce. Y NUNCA escribe en el log el contenido leído: solo cuentas y banderas (Habeas Data).

import {
  CampoComprobante, CampoDerechoTramite, CampoImpuesto, CampoSoat, TipoDocumentoComprobante,
  type CampoExtraido, type ExtraccionComprobante, type ExtraccionDerechoTramite, type ExtraccionImpuesto,
  type ExtraccionSoat, type SubDocumento,
} from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';
import {
  MAX_PAGINAS, PdfDemasiadoGrandeError, nombrePagina, recortarPaginas, separarPaginas,
} from '../../shared/pdf/separar-paginas.js';
import {
  extraerComprobanteUniversal, extraerDerechoTramite, extraerFacturaSoat, extraerReciboCaja,
  extraerReciboImpuesto, particionConsolidado, textoSegundaOpinion,
  type DocumentoAAnalizar, type MotorLectura, type OpcionesLectura, type OpcionesParticion,
} from '../flito-ocr/flito-ocr.service.js';
import { PROMPT_COMPROBANTE_UNIVERSAL_V2, type CampoCrudo } from '../flito-ocr/flito-ocr.prompts.js';
import { textoDocumento, textoNativo } from '../flito-ocr/flito-ocr-local.js';
import { analizarTextoLocal, lecturaLocalComprobante } from '../flito-ocr/flito-ocr-local-comprobantes.js';
import { umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import {
  exigeDosFuentes, normalizarPlaca, placaEstrictaDeNombre, PRESUPUESTO_LOCAL_MS, type EstadoLecturaLocal, type EvidenciaLectura,
} from './flito-comprobantes.evidencia.js';

const log = loggerFor('flito-comprobantes-ocr');

/**
 * Hasta cuántas páginas se le pide al modelo que delimite. Por encima, una página por documento sin
 * preguntar: un PDF de 120 páginas es casi seguro un lote de recibos sueltos, y la pasada de
 * partición costaría más que lo que ahorra.
 */
export const MAX_PAGINAS_PARTICION_MODELO = 100;

/** Un archivo tal como llega de la carga (multer) o del soporte (S3). */
export interface ArchivoComprobante {
  nombre: string;
  contentType: string;
  buffer: Buffer;
}

/** `SubDocumento` del shared-type con el contenido como `Buffer`, que es lo que el OCR consume. */
export type SubDocumentoApi = SubDocumento<Buffer>;

export type MetodoParticion = 'unico' | 'modelo' | 'por_pagina';

export interface ResultadoParticion {
  documentos: SubDocumentoApi[];
  /**
   * Páginas del consolidado que el modelo dejó fuera de todo documento (portadas, resúmenes, hojas
   * en blanco). Se devuelven para que la carga se lo diga a la persona («la p. 7 no se leyó»); con
   * `unico` o `por_pagina` siempre está vacío porque no se descarta nada.
   */
  paginasNoLeidas: number[];
  metodo: MetodoParticion;
}

// ─────────────────────────── (a) Partición ───────────────────────────────────

const esPdf = (contentType: string) => contentType.toLowerCase().includes('pdf');

/** Nombre del sub-documento derivado del consolidado: «x - pág 3.pdf» o «x - págs 3-5.pdf». */
function nombreSubDocumento(nombreOriginal: string, paginas: number[]): string {
  if (paginas.length === 1) return nombrePagina(nombreOriginal, paginas[0]!);
  const base = nombreOriginal.replace(/\.pdf$/i, '');
  const primera = paginas[0]!;
  const ultima = paginas[paginas.length - 1]!;
  const contiguas = ultima - primera === paginas.length - 1;
  return `${base} - págs ${contiguas ? `${primera}-${ultima}` : paginas.join(',')}.pdf`;
}

/**
 * Valida la respuesta del modelo y la convierte en grupos de páginas ordenados. `null` ante
 * cualquier cosa que no sea una partición usable: sin `documentos`, un grupo vacío, una página que
 * no es entero en 1..total, o una página en dos grupos. Ante `null` se cae a página por documento;
 * NO se «repara» una respuesta a medias, porque un grupo corregido a mano se leería como un
 * documento incompleto sin que nadie lo supiera.
 */
export function gruposDeParticion(parsed: Record<string, unknown> | null, total: number): number[][] | null {
  const docs = parsed?.documentos;
  if (!Array.isArray(docs) || docs.length === 0) return null;
  const vistas = new Set<number>();
  const grupos: number[][] = [];
  for (const d of docs) {
    const paginas = (d as { paginas?: unknown } | null)?.paginas;
    if (!Array.isArray(paginas) || paginas.length === 0) return null;
    const grupo: number[] = [];
    for (const p of paginas) {
      const n = Number(p);
      if (!Number.isInteger(n) || n < 1 || n > total || vistas.has(n)) return null;
      vistas.add(n);
      grupo.push(n);
    }
    grupos.push(grupo.sort((a, b) => a - b));
  }
  return grupos.sort((a, b) => a[0]! - b[0]!);
}

async function porPagina(archivo: ArchivoComprobante): Promise<SubDocumentoApi[]> {
  const paginas = await separarPaginas(archivo.buffer);
  return paginas.map((p) => ({
    buffer: p.buffer, contentType: archivo.contentType, paginas: [p.numero], nombre: nombrePagina(archivo.nombre, p.numero),
  }));
}

/**
 * Pide al modelo la partición y la valida. Devuelve `null` cuando hay que caer a página por
 * documento, y lo hace TAMBIÉN si el OCR está caído: la partición es una optimización, y un
 * consolidado no se queda sin leer porque el modelo no estuvo para delimitarlo (la lectura de cada
 * página fallará después con su propio `OcrNoDisponibleError`, y ese sí se persiste como pendiente).
 */
async function particionPorModelo(archivo: ArchivoComprobante, total: number, opciones: OpcionesParticion): Promise<number[][] | null> {
  try {
    const parsed = await particionConsolidado({ nombreArchivo: archivo.nombre, contentType: archivo.contentType, contenido: archivo.buffer }, opciones);
    const grupos = gruposDeParticion(parsed, total);
    if (!grupos) log.warn({ total }, 'Partición del consolidado no usable; se cae a una página por documento');
    return grupos;
  } catch (e) {
    log.warn({ total, err: (e as Error).message }, 'Partición del consolidado falló; se cae a una página por documento');
    return null;
  }
}

/**
 * Parte un archivo en los documentos que contiene. Ver la cabecera del archivo para el reparto por
 * tamaño. Lanza solo `PdfDemasiadoGrandeError` (más de `MAX_PAGINAS`) y lo que pdf-lib lance ante
 * un PDF dañado o cifrado: ambos son «fallido» para la carga, no «pendiente».
 * `opciones` (modelo, tope de tokens) solo las pasa la carga de Comprobantes; `flito-drives-secretarias` parte sin ellas.
 */
export async function particionar(archivo: ArchivoComprobante, opciones: OpcionesParticion = {}): Promise<ResultadoParticion> {
  const unico: ResultadoParticion = {
    documentos: [{ buffer: archivo.buffer, contentType: archivo.contentType, paginas: null, nombre: archivo.nombre }],
    paginasNoLeidas: [],
    metodo: 'unico',
  };
  if (!esPdf(archivo.contentType)) return unico;

  const { PDFDocument } = await import('pdf-lib');
  const total = (await PDFDocument.load(archivo.buffer)).getPageCount();
  if (total > MAX_PAGINAS) throw new PdfDemasiadoGrandeError(total);
  if (total <= 1) return unico;

  const grupos = total <= MAX_PAGINAS_PARTICION_MODELO ? await particionPorModelo(archivo, total, opciones) : null;
  if (!grupos) {
    const documentos = await porPagina(archivo);
    log.info({ total, documentos: documentos.length, metodo: 'por_pagina' }, 'Consolidado partido');
    return { documentos, paginasNoLeidas: [], metodo: 'por_pagina' };
  }

  const documentos: SubDocumentoApi[] = [];
  for (const paginas of grupos) {
    documentos.push({
      buffer: await recortarPaginas(archivo.buffer, paginas),
      contentType: archivo.contentType,
      paginas,
      nombre: nombreSubDocumento(archivo.nombre, paginas),
    });
  }
  const cubiertas = new Set(grupos.flat());
  const paginasNoLeidas = Array.from({ length: total }, (_, i) => i + 1).filter((p) => !cubiertas.has(p));
  log.info({ total, documentos: documentos.length, noLeidas: paginasNoLeidas.length, metodo: 'modelo' }, 'Consolidado partido');
  return { documentos, paginasNoLeidas, metodo: 'modelo' };
}

// ─────────────────────────── (b) + (c) Lectura ───────────────────────────────

/** Los cuatro tipos con extractor propio; el resto se queda con la lectura universal. */
export type TipoConExtractor =
  | typeof TipoDocumentoComprobante.FACTURA_SOAT
  | typeof TipoDocumentoComprobante.RECIBO_IMPUESTO
  | typeof TipoDocumentoComprobante.RECIBO_CAJA_IMPUESTO
  | typeof TipoDocumentoComprobante.RECIBO_DERECHO;

export type ExtraccionDestino = ExtraccionSoat | ExtraccionImpuesto | ExtraccionDerechoTramite;

export interface LecturaSubDocumento {
  /** Los diez campos del catálogo, ya afinados con la especializada cuando la hubo. */
  extraccion: ExtraccionComprobante;
  /** Qué extractor corrió, o `null` si el tipo no es de los cuatro o no fue confiable. */
  tipoDestino: TipoConExtractor | null;
  /** La lectura nativa del destino (la forma que sus dueños persisten), o `null`. */
  extraccionDestino: ExtraccionDestino | null;
  /** Con qué contrastar la placa, el valor y el pago. `null` = fila anterior al Bug #15217 (sin contraste). */
  evidencia: EvidenciaLectura | null;
  /** Claude no respondió en alguna etapa y la leyó el respaldo local. */
  claudeFallo: boolean;
}

/**
 * Tiempo de Tesseract que le queda a un envío. Los documentos se leen en paralelo contra UN worker, así que se descuenta
 * el tiempo en que hubo alguno en curso, no la suma de lo que esperó cada uno.
 */
export interface PresupuestoLocal { restanteMs: number; enCurso?: number; marca?: number }

export interface ContextoLectura {
  /** El nombre del archivo identifica a ESTE documento. Falso en un consolidado: nombra al archivo, no a cada recibo. */
  nombreEsFuente: boolean;
  /** Compartido por todos los documentos del envío; sin él, uno propio. */
  presupuesto?: PresupuestoLocal;
}

type Extractor = (doc: DocumentoAAnalizar, opciones: OpcionesLectura) => Promise<ExtraccionDestino>;

/**
 * Extractor y correspondencia de campos por tipo. La correspondencia dice qué campo NATIVO del
 * destino responde a cada campo universal; los que no aparecen (p. ej. `vin` en un recibo de caja)
 * no se tocan. La fecha del SOAT es la de expedición: es la que el documento trae y la que el
 * destino guarda. `lecturaLocal` marca los dos que tienen reglas propias si Claude no responde.
 */
const ESPECIALIZADOS: Record<TipoConExtractor, { extraer: Extractor; campos: Partial<Record<CampoComprobante, string>>; lecturaLocal?: OpcionesLectura['lecturaLocal'] }> = {
  factura_soat: {
    extraer: extraerFacturaSoat,
    campos: {
      [CampoComprobante.PLACA]: CampoSoat.PLACA, [CampoComprobante.VIN]: CampoSoat.VIN,
      [CampoComprobante.VALOR_TOTAL]: CampoSoat.VALOR_TOTAL, [CampoComprobante.FECHA_PAGO]: CampoSoat.FECHA_EXPEDICION,
      [CampoComprobante.NUMERO_DOCUMENTO]: CampoSoat.NUMERO_POLIZA,
    },
  },
  recibo_impuesto: {
    extraer: extraerReciboImpuesto,
    lecturaLocal: lecturaLocalComprobante,
    campos: {
      [CampoComprobante.PLACA]: CampoImpuesto.PLACA, [CampoComprobante.VALOR_TOTAL]: CampoImpuesto.VALOR_TOTAL,
      [CampoComprobante.FECHA_PAGO]: CampoImpuesto.FECHA_PAGO, [CampoComprobante.NUMERO_DOCUMENTO]: CampoImpuesto.NUMERO_RECIBO,
    },
  },
  recibo_caja_impuesto: {
    extraer: extraerReciboCaja,
    campos: {
      [CampoComprobante.VALOR_TOTAL]: CampoImpuesto.VALOR_TOTAL, [CampoComprobante.FECHA_PAGO]: CampoImpuesto.FECHA_PAGO,
      [CampoComprobante.NUMERO_DOCUMENTO]: CampoImpuesto.NUMERO_RECIBO,
    },
  },
  recibo_derecho: {
    extraer: (doc, opciones) => extraerDerechoTramite(doc, null, opciones),
    lecturaLocal: lecturaLocalComprobante,
    campos: {
      [CampoComprobante.PLACA]: CampoDerechoTramite.PLACA, [CampoComprobante.VALOR_TOTAL]: CampoDerechoTramite.VALOR_TOTAL,
      [CampoComprobante.FECHA_PAGO]: CampoDerechoTramite.FECHA_PAGO, [CampoComprobante.NUMERO_DOCUMENTO]: CampoDerechoTramite.NUMERO_RADICADO,
    },
  },
};

function tipoConExtractor(campo: CampoExtraido | undefined): TipoConExtractor | null {
  if (!campo?.confiable || campo.valor === null) return null;
  return Object.prototype.hasOwnProperty.call(ESPECIALIZADOS, campo.valor) ? (campo.valor as TipoConExtractor) : null;
}

/**
 * Fusión hacia la universal: por cada campo con correspondencia, el destino SUSTITUYE solo si trae
 * MAYOR confianza (estricta). En empate se queda la universal, que ya pasó por su propia escalación;
 * un destino sin el campo (`undefined` o `valor: null`, confianza 0) nunca borra un valor leído.
 */
export function fusionarConDestino(
  universal: ExtraccionComprobante,
  destino: ExtraccionDestino,
  campos: Partial<Record<CampoComprobante, string>>,
): ExtraccionComprobante {
  const salida: ExtraccionComprobante = { ...universal };
  for (const [campoUniversal, campoDestino] of Object.entries(campos) as Array<[CampoComprobante, string]>) {
    const d = (destino as Record<string, CampoExtraido | undefined>)[campoDestino];
    const u = salida[campoUniversal];
    if (d && d.confianza > (u?.confianza ?? 0)) salida[campoUniversal] = { ...d };
  }
  return salida;
}

// ─────────────────────────── (d) Segunda opinión ─────────────────────────────

/** Tope de salida de Comprobantes: su modelo razona antes de responder y con 1500 la respuesta se corta. */
const MAX_TOKENS_LECTURA = 4000;

const DECISIVOS = [CampoComprobante.TIPO_DOCUMENTO, CampoComprobante.ES_COMPROBANTE_PAGO, CampoComprobante.CONCEPTO, CampoComprobante.VALOR_TOTAL];
const LLAVES = [CampoComprobante.PLACA, CampoComprobante.VIN, CampoComprobante.ID_FLIT];

/**
 * Cuándo la universal pide la segunda pasada: si lo decisivo no salió en alta, si una llave leída es dudosa o si no leyó
 * ninguna. Una llave AUSENTE no escala: un recibo de derechos casi nunca trae VIN ni ID FLIT.
 */
export function debeEscalarUniversal(crudo: Record<string, CampoCrudo>): boolean {
  const leidas = LLAVES.map((c) => crudo[c]).filter((c) => c !== undefined && c.valor !== null);
  return DECISIVOS.some((c) => crudo[c]?.confianza !== 'alta') || leidas.length === 0 || leidas.some((c) => c.confianza !== 'alta');
}

function descontar(p: PresupuestoLocal): void {
  const ahora = Date.now();
  if (p.enCurso) p.restanteMs -= ahora - (p.marca ?? ahora);
  p.marca = ahora;
}

async function cronometrar<T>(p: PresupuestoLocal, fn: () => Promise<T>): Promise<T> {
  descontar(p);
  p.enCurso = (p.enCurso ?? 0) + 1;
  try { return await fn(); } finally { descontar(p); p.enCurso -= 1; }
}

/** El texto local del documento, leído una sola vez aunque lo pidan la universal, la especializada y la segunda opinión. */
function lectorLocal(sub: SubDocumentoApi, presupuesto: PresupuestoLocal) {
  const doc = { contentType: sub.contentType, contenido: sub.buffer };
  let nativo: Promise<string | null> | null = null;
  let texto: Promise<string> | null = null;
  const leerNativo = () => (nativo ??= textoNativo(doc));
  const leer = () => (texto ??= leerNativo().then((t) => t ?? cronometrar(presupuesto, () => textoDocumento(doc))));
  return { leerNativo, leer };
}

type LecturaLocal = EvidenciaLectura['local'];

const sinLocal = (estado: EstadoLecturaLocal): LecturaLocal => ({ estado, formato: null, valor: null, valorVerificado: false, esPago: null });

function conLocal(texto: string): { local: LecturaLocal; placa: string | null } {
  const { placa, ...resto } = analizarTextoLocal(texto);
  return { local: { estado: 'corrida', ...resto }, placa };
}

/** Un derecho o un impuesto pagado, con placa y valor confiables: lo único que la segunda opinión puede cambiar. */
function podriaAplicarse(e: ExtraccionComprobante): boolean {
  const confiable = (c: CampoComprobante): string | null => (e[c]?.confiable ? e[c]!.valor : null);
  return exigeDosFuentes(confiable(CampoComprobante.CONCEPTO)) && confiable(CampoComprobante.ES_COMPROBANTE_PAGO) === 'true'
    && confiable(CampoComprobante.PLACA) !== null && confiable(CampoComprobante.VALOR_TOTAL) !== null;
}

/** Contrasta con el OCR local lo que Claude leyó, gastando Tesseract solo cuando es la única segunda fuente posible. */
async function segundaOpinion(
  doc: DocumentoAAnalizar, extraccion: ExtraccionComprobante, placaNombre: string | null,
  lector: ReturnType<typeof lectorLocal>, presupuesto: PresupuestoLocal,
): Promise<{ local: LecturaLocal; placa: string | null }> {
  if (!podriaAplicarse(extraccion)) return { local: sinLocal('no_aplica'), placa: null };
  try {
    if (await lector.leerNativo() === null) {
      if (placaNombre) return { local: sinLocal('innecesaria'), placa: null };
      descontar(presupuesto);
      if (presupuesto.restanteMs <= 0) return { local: sinLocal('presupuesto'), placa: null };
    }
    return conLocal(await textoSegundaOpinion(doc, lector.leer));
  } catch (e) {
    log.warn({ err: (e as Error)?.name ?? 'Error' }, 'Segunda opinión local fallida; el comprobante no se auto-aplica');
    return { local: sinLocal('fallo'), placa: null };
  }
}

/**
 * Lee UN sub-documento: universal siempre; especializada solo si el tipo salió confiable y tiene
 * extractor; y la evidencia para decidir si se auto-aplica. `umbral` marca `confiable`; por defecto el
 * global (`umbralPara(null)`), porque al leer todavía no se sabe de qué organismo es el documento —
 * quien cruce lo re-marca.
 *
 * Ante fallo de Anthropic (sin API key, 429, 503) `extraer*()` cae al OCR local (Bug #14229) y
 * esta función resuelve con lo que el local reconozca o con campos vacíos. Solo lanza
 * `OcrNoDisponibleError` si el local también falla: entonces la carga lo persiste como pendiente
 * `ocr_no_disponible` y «Releer» vuelve a entrar por aquí.
 */
export async function leerSubDocumento(
  sub: SubDocumentoApi, umbral: number = umbralPara(null), contexto: ContextoLectura = { nombreEsFuente: false },
): Promise<LecturaSubDocumento> {
  const doc: DocumentoAAnalizar = { nombreArchivo: sub.nombre, contentType: sub.contentType, contenido: sub.buffer, umbral };
  const presupuesto = contexto.presupuesto ?? { restanteMs: PRESUPUESTO_LOCAL_MS };
  const lector = lectorLocal(sub, presupuesto);
  const motores: { universal: MotorLectura | null; destino: MotorLectura | null } = { universal: null, destino: null };
  const comunes: OpcionesLectura = { modelo: env.ANTHROPIC_MODEL_COMPROBANTES, maxTokens: MAX_TOKENS_LECTURA, textoLocal: lector.leer };

  const universal = await extraerComprobanteUniversal(doc, {
    ...comunes, prompt: PROMPT_COMPROBANTE_UNIVERSAL_V2, debeEscalar: debeEscalarUniversal, lecturaLocal: lecturaLocalComprobante,
    alLeer: (m) => { motores.universal = m; },
  });

  const tipoDestino = tipoConExtractor(universal[CampoComprobante.TIPO_DOCUMENTO]);
  let extraccion = universal;
  let extraccionDestino: ExtraccionDestino | null = null;
  let placaDestino: string | null = null;
  if (tipoDestino) {
    const { extraer, campos, lecturaLocal } = ESPECIALIZADOS[tipoDestino];
    extraccionDestino = await extraer(doc, { ...comunes, ...(lecturaLocal ? { lecturaLocal } : {}), alLeer: (m) => { motores.destino = m; } });
    extraccion = fusionarConDestino(universal, extraccionDestino, campos);
    const campoPlaca = campos[CampoComprobante.PLACA];
    placaDestino = campoPlaca ? (extraccionDestino as Record<string, CampoExtraido | undefined>)[campoPlaca]?.valor ?? null : null;
  }

  const claudeFallo = motores.universal === 'local' || motores.destino === 'local';
  const nombre = contexto.nombreEsFuente ? placaEstrictaDeNombre(sub.nombre) : null;
  // Con el respaldo ya corrido el texto está memorizado: se analiza sin volver a leer.
  const opinion = claudeFallo ? conLocal(await lector.leer()) : await segundaOpinion(doc, extraccion, nombre, lector, presupuesto);

  const deUniversal = motores.universal === 'claude' ? normalizarPlaca(universal[CampoComprobante.PLACA]?.valor) : null;
  const deDestino = motores.destino === 'claude' ? normalizarPlaca(placaDestino) : null;
  const claudeInconsistente = deUniversal !== null && deDestino !== null && deUniversal !== deDestino;
  const evidencia: EvidenciaLectura = {
    v: 1,
    placas: {
      claude: claudeInconsistente ? normalizarPlaca(extraccion[CampoComprobante.PLACA]?.valor) : deUniversal ?? deDestino,
      local: opinion.placa, nombre,
    },
    claudeInconsistente,
    local: opinion.local,
  };
  log.info({ especializada: tipoDestino !== null, paginas: sub.paginas?.length ?? null, local: opinion.local.estado }, 'Comprobante leído');
  return { extraccion, tipoDestino, extraccionDestino, evidencia, claudeFallo };
}
