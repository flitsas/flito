// FLITO Logística — piezas compartidas de la consola (HU #14353): tipos del detalle, tonos, botón de fila,
// avisos y esqueletos. Salieron de `FlitoLogistica.tsx` para que la página no pase de 800 líneas.
import type { ReactNode } from 'react';
import type { ActaFilaLogistica, EstadoLogisticaSimple, TramiteFilaLogistica } from '@operaciones/shared-types';
import type { ChipTone } from '../../flit/StatusChip';
import { FlitCard, flitBtnSecondary, flitBtnSecondaryStyle } from '../../flit/flitPageKit';

interface EventoDocumento { id: string; tipo: string | null; estadoAnterior: string | null; estadoNuevo: string; actorNombre: string | null; lat: string | null; lng: string | null; motivo: string | null; origen: string; creadoEn: string }
export interface TramiteDetalle extends TramiteFilaLogistica { propietarioDocumento?: string | null; combustible: string | null; tieneFoto?: boolean; eventos: EventoDocumento[] }
/** `propietario` no le llega al proveedor en las licencias del acta (H2). */
interface ActaLinea { id: string; placa: string | null; secretaria: string | null; propietario?: string | null; numeroLicencia: string | null; numeroLt: string | null; estado: string; estadoLabel: string; idFlit: string }
interface ActaEvento { id: string; documentoId: string; placa: string | null; tipo: string | null; estadoAnterior: string | null; estadoNuevo: string; actorNombre: string | null; motivo: string | null; origen: string; creadoEn: string }
export interface ActaDetalle { acta: ActaFilaLogistica; tienePdf: boolean; firmaEntrega: boolean; firmaRecibe: boolean; entregaNombre: string | null; documentos: ActaLinea[]; bitacora: ActaEvento[] }

export const TONO_SIMPLE: Record<EstadoLogisticaSimple, ChipTone> = {
  pendiente: 'neutral', registrada: 'active', en_flit: 'active', despachada: 'warning', entregada: 'success', novedad: 'danger',
  gestion_cliente: 'neutral', // Épica #15021 (ADR-0062 IH1): sale de FLITO; ni avance ni novedad
  sin_recogida: 'neutral', // Épica #15021 (§3.3): la LT no se recoge (cierre histórico, [P-C] o anulado)
};
export const TONO_ACTA: Record<string, ChipTone> = { generada: 'neutral', despachada: 'warning', entregada: 'success', devuelta: 'danger' };

export const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/** Desde `lg` tabla; por debajo, tarjetas. Vive en el shell; se re-exporta para TabTramites/TabActas. */
export { useDesdeLg } from '../../shell/useDesdeLg';

/** Botón de texto de una fila, con el hover y el foco que la tabla no le daba. */
export function BotonFila({ children, peligro, aria, onClick }: { children: ReactNode; peligro?: boolean; aria: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={aria} onClick={onClick}
      className={`flit-focus rounded-full px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-[var(--kit-hover)] ${peligro ? 'text-[color:var(--kit-naranja-texto)]' : 'text-[color:var(--color-action)]'}`}>
      {children}
    </button>
  );
}

/** Acción de peligro al pie de una tarjeta móvil: texto, sin borde, 44 px. */
export function BotonTarjetaPeligro({ children, aria, onClick }: { children: ReactNode; aria: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={aria} onClick={onClick}
      className="flit-focus min-h-11 rounded-full px-3 text-sm font-semibold text-[color:var(--kit-naranja-texto)] transition-colors hover:bg-[var(--kit-hover)]">
      {children}
    </button>
  );
}

export function TarjetaError({ texto, onReintentar }: { texto: string; onReintentar: () => void }) {
  return (
    <FlitCard>
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
        <p className="flex-1">{texto}</p>
        <button type="button" className={flitBtnSecondary} style={flitBtnSecondaryStyle} onClick={onReintentar}>Reintentar</button>
      </div>
    </FlitCard>
  );
}

/** Falló un refresco con datos a la vista: lo visible no se borra. */
export function AvisoNoActualizado({ onReintentar }: { onReintentar: () => void }) {
  return (
    <FlitCard>
      <div role="status" className="flex flex-wrap items-center gap-3 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
        <p className="flex-1">No se pudo actualizar.</p>
        <button type="button" className={flitBtnSecondary} style={flitBtnSecondaryStyle} onClick={onReintentar}>Reintentar</button>
      </div>
    </FlitCard>
  );
}

export function BarraEsqueleto({ w }: { w: string }) {
  return <div className={`kit-esqueleto h-3 ${w}`} />;
}

/** Tres tarjetas de esqueleto para móvil. */
export function EsqueletoTarjetas() {
  return (
    <div className="space-y-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="rounded-[9px] border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] p-3">
          <BarraEsqueleto w="w-1/3" />
          <div className="mt-3"><BarraEsqueleto w="w-2/3" /></div>
          <div className="mt-2"><BarraEsqueleto w="w-1/2" /></div>
        </div>
      ))}
    </div>
  );
}
