// Comprobantes universales — Bug #15217: la EVIDENCIA de una lectura y las reglas que deciden con ella. Un derecho o un
// impuesto solo se aplica solo si dos fuentes independientes (Claude, OCR local, nombre del archivo) dan la misma placa.
//
// Puro: sin IO ni logs. Lo consultan la carga, la relectura y el detalle, para que todos decidan igual. La evidencia repite
// la placa leída: no sale en listados ni en logs.

import {
  CampoImpuesto, ConceptoCosto, type CampoExtraido, type ExtraccionImpuesto, type ResultadoFuentesPlaca,
} from '@operaciones/shared-types';
import type { FormatoLocal } from '../flito-ocr/flito-ocr-local-comprobantes.js';

/**
 * Qué pasó con el OCR local: `no_aplica` (no podía auto-aplicarse), `innecesaria` (escaneado y el nombre ya trae placa),
 * `presupuesto` (se agotó el tiempo de Tesseract del envío), `fallo`.
 */
export type EstadoLecturaLocal = 'corrida' | 'no_aplica' | 'innecesaria' | 'presupuesto' | 'fallo';

/** Tesseract máximo por envío (o por documento releído): el cliente corta la carga a los 600 s. */
export const PRESUPUESTO_LOCAL_MS = 60_000;

export interface EvidenciaLectura {
  v: 1;
  /** Una placa leída por el respaldo local va en `local`, nunca en `claude`: si no, la misma fuente contaría dos veces. */
  placas: { claude: string | null; local: string | null; nombre: string | null };
  /** Universal y especializada, las dos de Claude, leyeron placas distintas. */
  claudeInconsistente: boolean;
  local: {
    estado: EstadoLecturaLocal;
    formato: FormatoLocal | null;
    valor: string | null;
    /** Al menos dos vías del documento coinciden en `valor`. */
    valorVerificado: boolean;
    esPago: boolean | null;
  };
}

export const normalizarPlaca = (v: string | null | undefined): string | null => v?.toUpperCase().replace(/[^A-Z0-9]/g, '') || null;

/** Los conceptos que exigen dos fuentes de placa. */
export const exigeDosFuentes = (c: string | null | undefined): boolean => c === ConceptoCosto.DERECHO || c === ConceptoCosto.IMPUESTO;

// ─────────────────────────── Placa en el nombre ──────────────────────────────

/** Prefijos de nombres de archivo corrientes que, seguidos de un número, tienen forma de placa (`IMG-001`). */
const PREFIJOS_SIN_PLACA: readonly string[] = ['IMG', 'DOC', 'PDF', 'REC', 'FAC', 'PAG', 'CTA', 'WHA'];

/**
 * La placa del nombre del archivo solo si es un token delimitado y es la única. Estricta a propósito, a diferencia de
 * `placaDesdeNombre`: aquí una placa falsa no aplicaría nada, pero bloquearía por contradicción.
 */
export function placaEstrictaDeNombre(nombre: string): string | null {
  const tokens = nombre.toUpperCase().matchAll(/(?<![\p{L}\p{N}])([A-Z]{3})-?(\d{2}[A-Z0-9])(?![\p{L}\p{N}])/gu);
  const placas = new Set<string>();
  for (const [, letras, resto] of tokens) if (!PREFIJOS_SIN_PLACA.includes(letras!)) placas.add(`${letras}${resto}`);
  return placas.size === 1 ? [...placas][0]! : null;
}

// ─────────────────────────── Reglas ──────────────────────────────────────────

/** Las placas que leyó cada fuente, normalizadas y sin las vacías (con repetidas: son las coincidencias). */
export const placasDe = (e: EvidenciaLectura): string[] =>
  [e.placas.claude, e.placas.local, e.placas.nombre].map(normalizarPlaca).filter((p): p is string => p !== null);

/**
 * `placaCandidato` es la del trámite al que se aplicaría (el cruce pudo llegar por ID FLIT o VIN): `null` = el trámite no
 * tiene placa y no puede confirmarse; `undefined` = no hay trámite todavía y solo se comparan las fuentes entre sí.
 */
export function veredictoPlaca(e: EvidenciaLectura, placaCandidato?: string | null): ResultadoFuentesPlaca {
  const fuentes = placasDe(e);
  if (e.claudeInconsistente || new Set(fuentes).size > 1) return 'contradicen';
  if (fuentes.length < 2) return 'insuficiente';
  if (placaCandidato !== undefined && normalizarPlaca(placaCandidato) !== fuentes[0]) return 'contradicen';
  return 'coinciden';
}

/** Qué se sabe del sello de pago de un impuesto. Basta una lectura que lo niegue; `null` = documento anterior a la evidencia. */
export function selloDe(e: EvidenciaLectura | null, destino: ExtraccionImpuesto | null, umbral: number): 'afirmado' | 'negado' | 'desconocido' {
  const sello: CampoExtraido | undefined = destino?.[CampoImpuesto.SELLO_PAGADO];
  if (sello?.valor === 'false' || e?.local.esPago === false) return 'negado';
  const afirmado = e?.local.esPago === true || (sello?.valor === 'true' && sello.confiable && sello.confianza >= umbral);
  return afirmado ? 'afirmado' : 'desconocido';
}

/** El impuesto se da por pagado solo si alguna lectura vio la constancia de pago y ninguna la niega. */
export const impuestoConPagoAfirmado = (e: EvidenciaLectura, destino: ExtraccionImpuesto | null, umbral: number): boolean =>
  selloDe(e, destino, umbral) === 'afirmado';

/** El OCR local verificó por dos vías un valor distinto. Con una sola vía no contradice: ahí es quien suele equivocarse. */
export function valorContradicho(e: EvidenciaLectura, valor: string): boolean {
  return e.local.valorVerificado && e.local.valor !== null && Number(e.local.valor) !== Number(valor);
}
