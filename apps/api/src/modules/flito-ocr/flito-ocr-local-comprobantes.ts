// FLITO OCR — reglas locales de COMPROBANTES (Bug #15217): lee, del texto de pdftotext/Tesseract, los tres formatos que
// concentran el volumen (recibo de caja de Envigado, cuenta de cobro de Medellín, declaración del impuesto de Antioquia).
// Sirve de segunda opinión de la lectura de Claude y de respaldo cuando Claude no responde.
//
// Aparte de `camposDesdeTexto`, que comparten otros módulos y cuyo `tipoDocumento` significa otra cosa. Puro: sin IO, sin
// logs. Un formato no reconocido da todo `null`; no se adivina.

import { ConceptoCosto, TipoDocumentoComprobante } from '@operaciones/shared-types';
import type { CampoCrudo } from './flito-ocr.prompts.js';

export type FormatoLocal = 'derecho_envigado' | 'derecho_medellin' | 'impuesto_antioquia';

export interface AnalisisLocal {
  formato: FormatoLocal | null;
  placa: string | null;
  /** Pesos enteros, solo dígitos. */
  valor: string | null;
  /** Al menos dos vías independientes del documento dan ese valor. */
  valorVerificado: boolean;
  /** `null` = el documento no lo dice. */
  esPago: boolean | null;
}

const NO_RECONOCIDO: AnalisisLocal = { formato: null, placa: null, valor: null, valorVerificado: false, esPago: null };

/**
 * Un recibo real ocupa una o dos páginas y una página densa de `pdftotext -layout` ronda los 8.000 caracteres: esto son más
 * de diez. Por encima no se analiza; truncar escondería una segunda placa que contradiga a la primera.
 */
export const MAX_CARACTERES = 100_000;

// ─────────────────────────── Piezas ──────────────────────────────────────────

const PLACA = '[A-Z]{3}\\d{2}[A-Z0-9]';
const MONTO = '\\d{1,3}(?:\\.\\d{3})+';

/**
 * Mayúsculas, sin tildes, espacios colapsados y sin líneas vacías. Se descompone carácter a carácter: `normalize` sobre el
 * texto entero ordena las rachas de diacríticos en tiempo cuadrático.
 */
function preparar(texto: string): string[] {
  return texto.replace(/[\u0080-\u{10ffff}]/gu, (c) => c.normalize('NFD')).replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .split(/\r?\n/).map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
}

/** El primer grupo de `patron` si todas sus apariciones dicen lo mismo; con dos distintas no se elige. */
function unico(texto: string, patron: RegExp): string | null {
  const vistos = new Set([...texto.matchAll(patron)].map((m) => m[1]!));
  return vistos.size === 1 ? [...vistos][0]! : null;
}

/** «345.678,00» → «345678». `null` si no queda un número positivo. */
function pesos(monto: string | null | undefined): string | null {
  const n = Number((monto ?? '').replace(/,\d{2}$/, '').replace(/\D/g, ''));
  return n > 0 ? String(n) : null;
}

const NUMEROS: Record<string, number> = {
  UN: 1, UNO: 1, DOS: 2, TRES: 3, CUATRO: 4, CINCO: 5, SEIS: 6, SIETE: 7, OCHO: 8, NUEVE: 9, DIEZ: 10, ONCE: 11, DOCE: 12,
  TRECE: 13, CATORCE: 14, QUINCE: 15, DIECISEIS: 16, DIECISIETE: 17, DIECIOCHO: 18, DIECINUEVE: 19, VEINTE: 20, VEINTIUN: 21,
  VEINTIUNO: 21, VEINTIDOS: 22, VEINTITRES: 23, VEINTICUATRO: 24, VEINTICINCO: 25, VEINTISEIS: 26, VEINTISIETE: 27,
  VEINTIOCHO: 28, VEINTINUEVE: 29, TREINTA: 30, CUARENTA: 40, CINCUENTA: 50, SESENTA: 60, SETENTA: 70, OCHENTA: 80,
  NOVENTA: 90, CIEN: 100, CIENTO: 100, DOSCIENTOS: 200, TRESCIENTOS: 300, CUATROCIENTOS: 400, QUINIENTOS: 500,
  SEISCIENTOS: 600, SETECIENTOS: 700, OCHOCIENTOS: 800, NOVECIENTOS: 900,
};
const ESCALAS: Record<string, number> = { MIL: 1000, MILLON: 1_000_000, MILLONES: 1_000_000 };

/**
 * «DOSCIENTOS MIL TRESCIENTOS PESOS» → «200300». Se admite ruido ANTES del primer número; una palabra desconocida después
 * anula la vía: un número en letras leído a medias parece válido y no lo es.
 */
export function valorEnLetras(linea: string): string | null {
  const antes = /^(.*?)\bPESOS\b/.exec(linea)?.[1];
  if (antes === undefined) return null;
  let total = 0; let grupo = 0; let empezo = false;
  for (const palabra of antes.replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean)) {
    if (NUMEROS[palabra] !== undefined) { grupo += NUMEROS[palabra]; empezo = true; }
    else if (ESCALAS[palabra] !== undefined) { total += (grupo || 1) * ESCALAS[palabra]; grupo = 0; empezo = true; }
    else if (empezo && palabra !== 'Y' && palabra !== 'DE') return null;
  }
  return total + grupo > 0 ? String(total + grupo) : null;
}

/** Suma de las líneas de concepto: «1001 DERECHOS RUNT 30.000». */
function sumaConceptos(lineas: string[]): string | null {
  const renglon = new RegExp(`^\\W*\\d{1,10} \\D.* (${MONTO})\\W*$`);
  const suma = lineas.reduce((s, l) => s + Number(pesos(renglon.exec(l)?.[1]) ?? 0), 0);
  return suma > 0 ? String(suma) : null;
}

// ─────────────────────────── Formatos ────────────────────────────────────────

const CONCEPTOS_DERECHO = /MATRICULA|TRASPASO DE PROPIEDAD|DERECHOS (?:RUNT|MINISTERIO)|ESPECIE VENAL|GRAVAMEN/;

/** Total, suma de conceptos y valor en letras: con dos iguales el valor queda verificado aunque la tercera se leyera mal. */
function analizarDerecho(formato: FormatoLocal, lineas: string[], texto: string): AnalisisLocal {
  const total = pesos(new RegExp(`\\bTOTAL \\$? ?(${MONTO})`).exec(texto)?.[1]);
  const suma = sumaConceptos(lineas);
  const letras = lineas.map(valorEnLetras).find((v) => v !== null) ?? null;
  const vias = [total, letras, suma].filter((v): v is string => v !== null);
  const repetido = vias.find((v, i) => vias.indexOf(v) !== i);
  return {
    formato,
    placa: unico(texto, new RegExp(`\\((${PLACA})\\)`, 'g')),
    valor: repetido ?? vias[0] ?? null,
    valorVerificado: repetido !== undefined,
    esPago: /RECIBO DE CAJA|FACTURA CANCELADA/.test(texto) ? true : null,
  };
}

/**
 * Los montos se leen SOLO en el renglón de su etiqueta: con el sello puesto, `pdftotext -layout` separa «TOTAL A PAGAR» de
 * su columna y el primer número que sigue es el del cargo. «VALOR PAGADO» conserva su renglón en los dos casos. Aquí las
 * vías son texto nativo: cualquier desacuerdo deja el valor sin verificar, y entonces se prefiere el código de barras.
 */
function analizarImpuesto(texto: string): AnalisisLocal {
  const barras = pesos(unico(texto, /\(3900\)0*(\d+)/g));
  const total = pesos(unico(texto, new RegExp(`\\bTOTAL A PAGAR \\$? ?(${MONTO})`, 'g')));
  const pagado = pesos(unico(texto, new RegExp(`\\bVALOR PAGADO \\$? ?(${MONTO})`, 'g')));
  const vias = [barras, total, pagado].filter((v): v is string => v !== null);
  return {
    formato: 'impuesto_antioquia',
    placa: unico(texto, new RegExp(`\\bPLACA:?\\s*(${PLACA})\\b`, 'g')),
    valor: vias[0] ?? null,
    valorVerificado: vias.length >= 2 && new Set(vias).size === 1,
    esPago: /PRESENTADAS Y PAGADAS/.test(texto),
  };
}

const TITULO_IMPUESTO = 'SOBRE VEHICULOS AUTOMOTORES';

/** «IMPUESTO … SOBRE VEHICULOS AUTOMOTORES» en una línea, o con «IMPUESTO» cerrando la anterior. Sin regex: `IMPUESTO.*` es cuadrática. */
function esDeclaracionImpuesto(lineas: string[]): boolean {
  return lineas.some((l, i) => {
    const titulo = l.lastIndexOf(TITULO_IMPUESTO);
    if (titulo < 0) return false;
    return l.slice(0, titulo).includes('IMPUESTO') || (lineas[i - 1]?.endsWith('IMPUESTO') ?? false);
  });
}

/** Reconoce el formato por sus CONCEPTOS, no por el emisor, y lo lee. */
export function analizarTextoLocal(textoCrudo: string): AnalisisLocal {
  if (textoCrudo.length > MAX_CARACTERES) return NO_RECONOCIDO;
  const lineas = preparar(textoCrudo);
  const texto = lineas.join('\n');
  if (esDeclaracionImpuesto(lineas)) return analizarImpuesto(texto);
  if (!CONCEPTOS_DERECHO.test(texto)) return NO_RECONOCIDO;
  if (/RECIBO DE CAJA/.test(texto)) return analizarDerecho('derecho_envigado', lineas, texto);
  if (/CUENTA DE COBRO/.test(texto)) return analizarDerecho('derecho_medellin', lineas, texto);
  return NO_RECONOCIDO;
}

/**
 * El análisis en la forma que el motor espera de una lectura (`OpcionesLectura.lecturaLocal`). Sirve a la universal y a las
 * especializadas de impuesto y derecho: cada extractor toma solo los campos que pide.
 */
export function lecturaLocalComprobante(texto: string): Record<string, CampoCrudo> {
  const a = analizarTextoLocal(texto);
  if (!a.formato) return {};
  const impuesto = a.formato === 'impuesto_antioquia';
  const seguro = (valor: string | null): CampoCrudo => ({ valor, confianza: valor === null ? null : 'alta' });
  const pago = seguro(a.esPago === null ? null : String(a.esPago));
  return {
    tipoDocumento: seguro(impuesto ? TipoDocumentoComprobante.RECIBO_IMPUESTO : TipoDocumentoComprobante.RECIBO_DERECHO),
    concepto: seguro(impuesto ? ConceptoCosto.IMPUESTO : ConceptoCosto.DERECHO),
    esComprobantePago: pago,
    selloPagado: pago,
    placa: seguro(a.placa),
    valorTotal: { valor: a.valor, confianza: a.valor === null ? null : a.valorVerificado ? 'alta' : 'media' },
  };
}
