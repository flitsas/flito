// Épica #14911 (ADR-0061, PR b) — hallazgos del informe redactados por la IA (diseño §3.5, RN-INF-4).
//
// · El prompt lleva SOLO cifras de `DatosInforme` y etiquetas de agrupación (tipos de trámite, estados, organismos,
//   tramos): ni el nombre del cliente ni el de sus compañías (la portada no entra), ni gestores, ni placas, ni
//   documentos. `DatosInforme` no tiene esos campos: la garantía es estructural y además se arma con lista blanca.
// · La IA NO bloquea: sin llave, error del proveedor, respuesta no-200, respuesta vacía o ilegible, o más de 25 s →
//   `{ texto: '', origen: 'sin_ia' }`. Nunca se inventa texto de relleno y nunca se propaga el error.
// · Nunca se loguea el prompt ni la respuesta: el log lleva solo el resultado, el status y la duración. El registro
//   de consumo (`ia-consumo`, `flito_informes` / `hallazgos_informe`) lo escribe `anthropicPeticion`.
import { HALLAZGOS_INFORME_MAX, type DatosInforme, type OrigenHallazgosInforme } from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { conContextoIa, procesoIa } from '../../shared/ia-consumo/index.js';
import { loggerFor } from '../../shared/logger.js';
import { anthropicPeticion } from '../tramites/anthropic.js';

const log = loggerFor('flito-informes.ia');

/** N2: la IA tiene 25 s; con el render (≤ 20 s) la generación cabe en los 90 s del cliente web. */
export const TIEMPO_IA_HALLAZGOS_MS = 25_000;
const MAX_TOKENS = 900;

export interface ResultadoHallazgos { texto: string; origen: Extract<OrigenHallazgosInforme, 'ia' | 'sin_ia'> }

/** La llamada HTTP (inyectable en tests). Devuelve status y cuerpo crudo. */
export type PeticionIa = (payload: object) => Promise<{ statusCode: number; buffer: Buffer }>;

const SIN_IA: ResultadoHallazgos = { texto: '', origen: 'sin_ia' };

const SISTEMA = [
  'Eres analista de operaciones de una empresa colombiana que gestiona trámites de tránsito para sus clientes.',
  'Con las cifras agregadas del periodo, redacta en español neutro y formal entre 3 y 6 hallazgos breves y, al final,',
  'de 1 a 3 recomendaciones accionables. Usa solo las cifras dadas; si una cifra falta, no la menciones ni la estimes.',
  'Texto plano: una línea por punto que empiece con «- ». Sin títulos, sin markdown, sin saludos, sin nombres de personas.',
].join(' ');

const num = (v: number | null | undefined): string => (v == null ? 's/d' : String(v));

/**
 * El texto que ve la IA. Lista blanca explícita: solo secciones de cifras y, de cada fila, la etiqueta del grupo y
 * sus conteos. La portada (cliente y compañías) y las notas no entran.
 */
export function armarPromptHallazgos(d: DatosInforme): string {
  const s = d.secciones;
  const l: string[] = [`Periodo: ${d.periodo.desde} a ${d.periodo.hasta}.`];
  if (s.kpis?.estado === 'ok') {
    l.push('Indicadores:');
    for (const k of s.kpis.datos.indicadores) {
      l.push(`- ${k.etiqueta}: ${num(k.valor)} (${k.unidad}); periodo anterior ${num(k.anterior)}; variación ${num(k.variacionPct)} %.`);
    }
  }
  if (s.vision_general?.estado === 'ok') {
    const v = s.vision_general.datos;
    l.push(`Avance de los creados: ${v.avance.map((a) => `${a.paso} ${a.n} (${num(a.pct)} %)`).join(', ')}.`);
    l.push(`Antigüedad de los en curso: ${v.antiguedad.map((a) => `${a.etiqueta} ${a.n}`).join(', ')}.`);
  }
  if (s.ans_equipo?.estado === 'ok') {
    const a = s.ans_equipo.datos;
    l.push(`Tiempo de aprobación: mediana ${num(a.tiempoAprobacionMedianaDias)} días, p90 ${num(a.tiempoAprobacionP90Dias)} días; tasa de aprobación ${num(a.tasaAprobacionPct)} %.`);
    for (const o of a.porOrganismo) {
      l.push(`- Organismo ${o.etiqueta}: creados ${o.creados}, aprobados ${o.aprobados}, rechazados ${o.rechazados} (${num(o.pctRechazo)} %), mediana de respuesta ${num(o.medianaDiasRespuesta)} días.`);
    }
  }
  if (s.por_ot?.estado === 'ok') {
    const p = s.por_ot.datos;
    l.push(`Trámites creados ${p.creados}, aprobados ${p.aprobados}, en curso hoy ${p.enCurso}. Por estado: ${p.porEstado.map((e) => `${e.etiqueta} ${e.n}`).join(', ')}.`);
  }
  if (s.tipos_tramite?.estado === 'ok') {
    for (const f of s.tipos_tramite.datos.filas) l.push(`- Tipo ${f.etiqueta}: creados ${f.creados}, aprobados ${f.aprobados}, en curso hoy ${f.enCursoHoy}.`);
  }
  return l.join('\n');
}

/** El texto de la respuesta de Mensajes, o null si el cuerpo no es lo esperado. */
function textoDeRespuesta(buffer: Buffer): string | null {
  let json: { content?: { type?: string; text?: unknown }[]; error?: unknown } | null;
  try { json = JSON.parse(buffer.toString('utf8')); } catch { return null; }
  if (!json || json.error || !Array.isArray(json.content)) return null;
  return json.content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text as string).join('').trim();
}

const peticionReal: PeticionIa = (payload) => conContextoIa(
  { ...procesoIa('hallazgos_informe'), promptCodigo: 'informe_hallazgos', promptVersion: '1' },
  () => anthropicPeticion(payload, 'informe', { timeoutMs: TIEMPO_IA_HALLAZGOS_MS, retries: 0 }),
);

/** Rechaza a los `ms`: el tope duro de la IA, aunque la petición no respete el suyo. */
function conTope<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  const tope = new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error('tiempo_agotado')), ms); });
  return Promise.race([p, tope]).finally(() => clearTimeout(t));
}

export interface DepsHallazgos { peticion?: PeticionIa; apiKey?: string | undefined; topeMs?: number }

/** Hallazgos del periodo. Nunca lanza (ver cabecera). */
export async function redactarHallazgos(datos: DatosInforme, deps: DepsHallazgos = {}): Promise<ResultadoHallazgos> {
  const apiKey = 'apiKey' in deps ? deps.apiKey : env.ANTHROPIC_API_KEY;
  if (!apiKey) return SIN_IA;
  const payload = {
    model: env.ANTHROPIC_MODEL_SONNET,
    max_tokens: MAX_TOKENS,
    system: SISTEMA,
    messages: [{ role: 'user', content: armarPromptHallazgos(datos) }],
  };
  const t0 = Date.now();
  try {
    const r = await conTope((deps.peticion ?? peticionReal)(payload), deps.topeMs ?? TIEMPO_IA_HALLAZGOS_MS);
    const texto = r.statusCode === 200 ? textoDeRespuesta(r.buffer) : null;
    if (!texto) {
      log.warn({ resultado: 'sin_ia', status: r.statusCode, ms: Date.now() - t0 }, 'hallazgos: la IA no dio texto utilizable');
      return SIN_IA;
    }
    return { texto: texto.slice(0, HALLAZGOS_INFORME_MAX), origen: 'ia' };
  } catch (err) {
    log.warn({ resultado: 'sin_ia', motivo: (err as Error)?.message === 'tiempo_agotado' ? 'tiempo_agotado' : 'error', ms: Date.now() - t0 },
      'hallazgos: la IA falló; el informe sale con hallazgos vacíos');
    return SIN_IA;
  }
}
