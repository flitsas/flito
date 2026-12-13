// FLITO Logística — «Anular viaje» (solo viajes `registrado`, función logistica.traslado.anular).
// Motivo obligatorio (máx. 300). Copy fijo por causa: nunca el texto crudo del API.
// Épica #15021, B3U-b (P13, G13): la misma ventana anula una ENTREGA PROGRAMADA desde «Actas» (`programacion`): misma
// ruta y mismo `{ motivo }`; los documentos vuelven a «En FLIT» y el mensajero recibe el aviso.
import { useRef, useState } from 'react';
import { DESTINO_TRASLADO_LOGISTICA_LABEL, type FilaEntregaLogistica } from '@operaciones/shared-types';
import { ApiError, api } from '../../../lib/api';
import { anularProgramacion, crearClaveIdempotente, errorFlit } from '../../../lib/logisticaTramosApi';
import { plural } from '../../../lib/recogidaHoy';
import { nombreCompania } from '../../../lib/viajesCliente';
import { toastOk } from '../../flit/ToastFlito';
import FlitModal from '../../flit/FlitModal';
import { FlitField, flitBtnDanger, flitBtnSecondary, flitBtnSecondaryStyle, flitInp } from '../../flit/flitPageKit';

const MAX_MOTIVO = 300;

/** Una entrega programada desde FLIT, vista desde su acta `generada`. */
export interface ProgramacionAAnular {
  trasladoId: string;
  companiaNombre: string;
  mensajeroNombre: string | null;
  documentos: number;
}

interface Comunes {
  onClose: () => void;
  /** `recargar`: el viaje cambió de estado (409) o se anuló; `sinPermiso`: 403, oculta la columna. */
  onTermino: (r: { anulado: boolean; recargar: boolean; sinPermiso: boolean }) => void;
}
type Props = Comunes & (
  | { viaje: FilaEntregaLogistica; fechaTexto: string; programacion?: undefined }
  | { programacion: ProgramacionAAnular; viaje?: undefined; fechaTexto?: undefined }
);

export default function ModalAnularViaje({ viaje, fechaTexto, programacion, onClose, onTermino }: Props) {
  const [motivo, setMotivo] = useState('');
  const [tocado, setTocado] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estado, setEstado] = useState<{ recargar: boolean; sinPermiso: boolean }>({ recargar: false, sinPermiso: false });
  // La anulación de una programación lleva `Idempotency-Key`: el mismo intento tras un fallo de red la reusa.
  const clave = useRef(crearClaveIdempotente());
  const vacio = motivo.trim() === '';

  const cerrar = () => {
    if (estado.recargar || estado.sinPermiso) onTermino({ anulado: false, ...estado });
    else onClose();
  };

  const anularLaProgramacion = async (p: ProgramacionAAnular) => {
    setBusy(true); setError(null);
    const m = motivo.trim();
    const k = clave.current.para({ trasladoId: p.trasladoId, motivo: m });
    try {
      await anularProgramacion(p.trasladoId, m, k);
      clave.current.olvidar();
      toastOk('Programación anulada. Los documentos volvieron a «En FLIT».');
      onTermino({ anulado: true, recargar: true, sinPermiso: false });
    } catch (e) {
      const er = errorFlit(e, 'anular');
      if (!er.reintentable) clave.current.olvidar();
      setEstado({ recargar: er.recargar, sinPermiso: er.status === 403 && !er.codigo });
      setError(er.texto);
    } finally {
      setBusy(false);
    }
  };

  const anular = async () => {
    if (vacio || busy) return;
    if (programacion) { await anularLaProgramacion(programacion); return; }
    if (!viaje) return;
    setBusy(true); setError(null);
    try {
      await api.post(`/flito/logistica/traslados/${viaje.id}/anular`, { motivo: motivo.trim() });
      toastOk('Viaje anulado. Las LT quedaron disponibles de nuevo.');
      onTermino({ anulado: true, recargar: true, sinPermiso: false });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setEstado({ recargar: true, sinPermiso: false });
        setError('Este viaje ya no se puede anular porque cambió de estado.');
      } else if (e instanceof ApiError && e.status === 403) {
        setEstado({ recargar: false, sinPermiso: true });
        setError('No tiene permiso para anular viajes.');
      } else {
        setError('No se pudo anular el viaje. Inténtelo de nuevo.');
      }
    } finally {
      setBusy(false);
    }
  };

  const contexto = programacion
    ? [programacion.companiaNombre, plural(programacion.documentos, 'documento', 'documentos'),
      programacion.mensajeroNombre ? `con ${programacion.mensajeroNombre}` : null].filter(Boolean).join(' · ')
    : viaje ? `${nombreCompania(viaje.companiaNombre, viaje.companiaId)} · ${DESTINO_TRASLADO_LOGISTICA_LABEL[viaje.destino]} · ${viaje.cantidadLt} LT · registrado el ${fechaTexto}` : '';
  const efecto = programacion
    ? `Los documentos vuelven a «En FLIT» y ${programacion.mensajeroNombre ?? 'el mensajero'} recibe el aviso de que se anuló. Esta acción no se puede deshacer.`
    : 'Las LT volverán a estar disponibles en Viajes. Esta acción no se puede deshacer.';
  const accion = programacion ? 'Anular programación' : 'Anular viaje';

  return (
    <FlitModal title={accion} onClose={cerrar} cierreBloqueado={busy} icono="alerta">
      <div className="space-y-3" aria-busy={busy || undefined}>
        <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>{contexto}</p>
        <p className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>{efecto}</p>

        <FlitField label="Motivo de la anulación (obligatorio)">
          <textarea
            className={`${flitInp} hover:bg-[var(--kit-hover)]`}
            rows={3}
            maxLength={MAX_MOTIVO}
            autoFocus
            value={motivo}
            disabled={busy}
            placeholder={programacion ? 'Por ejemplo: la compañía cambió la fecha de entrega' : 'Por ejemplo: viaje registrado por error'}
            aria-describedby="anular-motivo-ayuda"
            aria-invalid={tocado && vacio ? true : undefined}
            onBlur={() => setTocado(true)}
            onChange={(e) => setMotivo(e.target.value.slice(0, MAX_MOTIVO))}
          />
        </FlitField>
        <div id="anular-motivo-ayuda" className="flex items-start justify-between gap-3 text-xs">
          <span role={tocado && vacio ? 'alert' : undefined} style={{ color: 'var(--kit-naranja-texto)' }}>
            {tocado && vacio ? 'Escriba el motivo de la anulación.' : ''}
          </span>
          <span aria-live="polite" className="tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>{motivo.length}/{MAX_MOTIVO}</span>
        </div>

        {error && (
          <div role="alert" className="rounded-[9px] border px-3 py-2 text-sm" style={{ borderColor: 'var(--color-border)', color: 'var(--kit-rojo-texto)', background: 'var(--color-surface-elevated)' }}>
            {error}
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={`${flitBtnSecondary} w-full justify-center sm:w-auto`} style={flitBtnSecondaryStyle} onClick={cerrar} disabled={busy}>Volver</button>
          <button type="button" className={`${flitBtnDanger} w-full sm:w-auto`} disabled={vacio || busy || estado.sinPermiso || estado.recargar} onClick={() => void anular()}>
            <span aria-live="polite">{busy ? 'Anulando…' : accion}</span>
          </button>
        </div>
      </div>
    </FlitModal>
  );
}
