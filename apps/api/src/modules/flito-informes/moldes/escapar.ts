// Épica #14911 (ADR-0061, PR b) — escape y formato del molde del informe. TODO valor dinámico que entra al HTML pasa
// por `esc` (texto) o por un formateador que devuelve texto ya escapado: hallazgos editados a mano, etiquetas de
// tipos/organismos/estados y nombres de compañías son texto de usuario o de catálogo y se tratan como no confiables.

const ENTIDADES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapa para contenido y atributos HTML. `null`/`undefined` → cadena vacía. */
export function esc(v: string | number | null | undefined): string {
  if (v == null) return '';
  return String(v).replace(/[&<>"']/g, (c) => ENTIDADES[c]!);
}

const ENTERO = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });

/** Conteo (`1.234`); `—` sin dato. */
export const fmtN = (v: number | null | undefined): string => (v == null ? '—' : esc(ENTERO.format(v)));
/** Porcentaje (`12,5 %`); `—` sin dato. */
export const fmtPct = (v: number | null | undefined): string => (v == null ? '—' : esc(`${DECIMAL.format(v)} %`));
/** Días (`3,5 días`); `—` sin dato. */
export const fmtDias = (v: number | null | undefined): string => (v == null ? '—' : esc(`${DECIMAL.format(v)} ${v === 1 ? 'día' : 'días'}`));
/** Variación con signo (`+12,5 %`); vacío sin dato. */
export const fmtVar = (v: number | null | undefined): string => (v == null ? '' : esc(`${v > 0 ? '+' : ''}${DECIMAL.format(v)} %`));

const MESES = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.'];

/** `YYYY-MM-DD` → `3 dic. 2026` (sin zona: es una fecha de calendario). */
export function fmtFecha(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return esc(iso);
  return esc(`${Number(m[3])} ${MESES[Number(m[2]) - 1] ?? ''} ${m[1]}`);
}
