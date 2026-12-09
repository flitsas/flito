// FLITO — Lote «entregado» para FLIT 2 (Épica #14782, ADR-0057): presentación compartida por la página de lotes y
// sus tablas. Solo formato: el estado del lote lo calcula el servidor (`estadoLote()` + conciliación).
import { ESTADO_LOTE_LABEL, type LoteResumen } from '@operaciones/shared-types';
import type { TonoKit } from '../../flit/kit/tonos';

const DIA_MS = 86_400_000;
const inicioDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const hora = (d: Date) => d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
const diaMes = (d: Date) => d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }).replace('.', '');

/** «Hoy, 9:40» · «Ayer, 16:12» · «2 dic, 11:05». */
export function fechaHoraCorta(iso: string | null, ahora = new Date()): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const dias = Math.round((inicioDia(ahora) - inicioDia(d)) / DIA_MS);
  const dia = dias === 0 ? 'Hoy' : dias === 1 ? 'Ayer' : diaMes(d);
  return `${dia}, ${hora(d)}`;
}

/** Vencimiento de un lote abierto: «Hoy» · «Mañana» · «En 7 días»; cerrado por vencer, «Vencido 9 dic»; si no, «—». */
export function textoVence(l: Pick<LoteResumen, 'abierto' | 'venceEn' | 'estado'>, ahora = new Date()): string {
  const v = new Date(l.venceEn);
  if (l.abierto) {
    const dias = Math.round((inicioDia(v) - inicioDia(ahora)) / DIA_MS);
    return dias <= 0 ? 'Hoy' : dias === 1 ? 'Mañana' : `En ${dias} días`;
  }
  return l.estado === 'expirado' ? `Vencido ${diaMes(v)}` : '—';
}

/** Chip del estado: Generado (info) · Parcial · N pendientes (warn) · Aplicado (ok) · Expirado · N sin aplicar · Anulado (neutros). */
export function chipEstadoLote(l: Pick<LoteResumen, 'estado' | 'nItems' | 'nAplicados' | 'nPendientes'>): { tono: TonoKit; texto: string } {
  switch (l.estado) {
    case 'generado': return { tono: 'info', texto: ESTADO_LOTE_LABEL.generado };
    case 'parcial': return { tono: 'warn', texto: `${ESTADO_LOTE_LABEL.parcial} · ${l.nPendientes} ${l.nPendientes === 1 ? 'pendiente' : 'pendientes'}` };
    case 'aplicado': return { tono: 'ok', texto: ESTADO_LOTE_LABEL.aplicado };
    case 'expirado': {
      const sin = Math.max(0, l.nItems - l.nAplicados);
      return { tono: 'neutro', texto: `${ESTADO_LOTE_LABEL.expirado} · ${sin} sin aplicar` };
    }
    default: return { tono: 'neutro', texto: ESTADO_LOTE_LABEL.anulado };
  }
}

/** «k de n» del avance: aplicados (FLIT 2 los reportó en Entregado) de los ítems del lote. */
export const avanceLote = (l: Pick<LoteResumen, 'nAplicados' | 'nItems'>) => `${l.nAplicados} de ${l.nItems}`;
