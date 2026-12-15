// Épica #14911 (ADR-0061, PR c1) — piezas del correo de un informe (diseño §4.3, D-c9, D-c10, S-c1, N-c5).
//
// · From = remitente del ajuste del sistema (el mismo del envío de soportes, con su caché); sin él no se encola (503)
//   ni se toma nada. Sin Reply-To propio (D-c10).
// · Asunto: una línea (CR/LF → espacio) y ≤ `ASUNTO_INFORME_MAX`; si una plantilla sustituida se pasa, se recorta y
//   termina en «…» (decisión del hilo, hueco (c) de C0).
// · Cuerpo: texto plano → HTML con `escapeHtml` (línea en blanco → `<p>`, salto simple → `<br>`), más la parte `text`.
// · Plantillas: `{cliente}`, `{periodo}`, `{desde}`, `{hasta}` en UNA sola pasada (lo que traiga un valor no se vuelve a
//   interpretar). `{desde}`/`{hasta}` con `fechaCortaInforme` («1 nov 2026», N-c5) — la UI reutiliza esta función.
// · Adjunto: el PDF de S3 por stream, comprobando que empieza por `%PDF-`; nombre opaco `Informe-<desde>_<hasta>.pdf`.
import type { Readable } from 'node:stream';
import {
  ASUNTO_INFORME_MAX, ASUNTO_INFORME_POR_DEFECTO, CUERPO_INFORME_MAX, CUERPO_INFORME_POR_DEFECTO,
} from '@operaciones/shared-types';
import { escapeHtml, isSmtpConfigured } from '../../services/email.js';
import { remitenteEnvioSoportes } from '../flito-envio-soportes/flito-envio-soportes.ajustes.js';
import { leerPdf } from './flito-informes.almacenamiento.js';

/** From de los informes: el remitente guardado en el sistema; null si no hay. */
export function fromInformes(): Promise<string | null> {
  return remitenteEnvioSoportes();
}

export type CorreoDisponible = { codigo: 'sin_smtp' | 'sin_remitente' } | { codigo: null; from: string };

/** Qué impide encolar y tomar AHORA (sin SMTP o sin remitente guardado); `codigo: null` = se puede, con ese From. */
export async function correoDisponible(): Promise<CorreoDisponible> {
  if (!isSmtpConfigured()) return { codigo: 'sin_smtp' };
  const from = await fromInformes();
  return from ? { codigo: null, from } : { codigo: 'sin_remitente' };
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const partes = (f: string): { y: number; m: number; d: number } => {
  const [y, m, d] = f.split('-').map(Number);
  return { y, m: m - 1, d };
};

/** N-c5: `YYYY-MM-DD` → «1 nov 2026». Única función de formato de `{desde}` / `{hasta}`. */
export function fechaCortaInforme(f: string): string {
  const p = partes(f);
  return `${p.d} ${MESES_CORTOS[p.m]} ${p.y}`;
}

/** D-c9: `{periodo}` — «1 al 30 de noviembre de 2026», «1 de octubre al 31 de diciembre de 2026», «5 de mayo de 2026». */
export function periodoLegible(desde: string, hasta: string): string {
  const a = partes(desde);
  const b = partes(hasta);
  const finTxt = `${b.d} de ${MESES_LARGOS[b.m]} de ${b.y}`;
  if (desde === hasta) return finTxt;
  if (a.y !== b.y) return `${a.d} de ${MESES_LARGOS[a.m]} de ${a.y} al ${finTxt}`;
  if (a.m !== b.m) return `${a.d} de ${MESES_LARGOS[a.m]} al ${finTxt}`;
  return `${a.d} al ${finTxt}`;
}

export interface VariablesPlantilla { cliente: string; desde: string; hasta: string }

/** Sustituye las variables en una sola pasada; lo desconocido queda literal. */
export function renderPlantilla(plantilla: string, v: VariablesPlantilla): string {
  const valores: Record<string, string> = {
    cliente: v.cliente, periodo: periodoLegible(v.desde, v.hasta), desde: fechaCortaInforme(v.desde), hasta: fechaCortaInforme(v.hasta),
  };
  return plantilla.replace(/\{(cliente|periodo|desde|hasta)\}/g, (_m, k: string) => valores[k]);
}

/** Asunto en una línea y ≤ `ASUNTO_INFORME_MAX`; si se pasa, se recorta y termina en «…». */
export function asuntoEnUnaLinea(asunto: string): string {
  const linea = asunto.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return linea.length > ASUNTO_INFORME_MAX ? `${linea.slice(0, ASUNTO_INFORME_MAX - 1).trimEnd()}…` : linea;
}

/** Asunto y cuerpo de una plantilla (programación o por defecto) ya sustituidos y dentro de sus topes. */
export function textosDePlantilla(
  plantillas: { asunto: string | null; cuerpo: string | null }, v: VariablesPlantilla,
): { asunto: string; cuerpo: string } {
  const asunto = asuntoEnUnaLinea(renderPlantilla(plantillas.asunto || ASUNTO_INFORME_POR_DEFECTO, v));
  const cuerpo = renderPlantilla(plantillas.cuerpo || CUERPO_INFORME_POR_DEFECTO, v).slice(0, CUERPO_INFORME_MAX);
  return { asunto, cuerpo };
}

/** Texto plano → HTML escapado: párrafos por línea en blanco, `<br>` por salto simple. Nada del usuario es HTML. */
export function cuerpoHtml(texto: string): string {
  return texto.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)
    .map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${p.split('\n').map(escapeHtml).join('<br>')}</p>`)
    .join('\n');
}

/** S-c1: nombre opaco, sin el cliente. */
export const nombreAdjunto = (desde: string, hasta: string): string => `Informe-${desde}_${hasta}.pdf`;

/** El objeto de S3 no empieza por `%PDF-`: error terminal del envío (`PDF_FORMATO_INVALIDO`). */
export class PdfFormatoInvalidoError extends Error {
  constructor() { super('pdf_formato_invalido'); this.name = 'PdfFormatoInvalidoError'; }
}

const FIRMA_PDF = Buffer.from('%PDF-');

/** Lee al menos `n` bytes del inicio sin consumirlos (`unshift`). Menos = el objeto acabó. */
export async function asomarCabecera(origen: Readable, n: number): Promise<Buffer> {
  const trozos: Buffer[] = [];
  let total = 0;
  while (total < n) {
    const chunk = origen.read() as Buffer | null;
    if (chunk) { trozos.push(Buffer.from(chunk)); total += chunk.length; continue; }
    if (origen.readableEnded || origen.destroyed) break;
    await new Promise<void>((resolve, reject) => {
      const seguir = () => { limpiar(); resolve(); };
      const fallar = (e: Error) => { limpiar(); reject(e); };
      const limpiar = () => { origen.off('readable', seguir); origen.off('end', seguir); origen.off('error', fallar); };
      origen.once('readable', seguir);
      origen.once('end', seguir);
      origen.once('error', fallar);
    });
  }
  const cabecera = Buffer.concat(trozos);
  if (cabecera.length > 0 && !origen.readableEnded) origen.unshift(cabecera);
  return cabecera;
}

/** El PDF por stream desde S3, con la firma comprobada. Lanza `PdfFormatoInvalidoError` o el error de S3. */
export async function abrirAdjuntoPdf(key: string): Promise<Readable> {
  const stream = await leerPdf(key);
  try {
    const cabecera = await asomarCabecera(stream, FIRMA_PDF.length);
    if (cabecera.length < FIRMA_PDF.length || !cabecera.subarray(0, FIRMA_PDF.length).equals(FIRMA_PDF)) {
      throw new PdfFormatoInvalidoError();
    }
    return stream;
  } catch (e) {
    stream.destroy();
    throw e;
  }
}
