// FLITO Logística — hoja «Elige el trámite» (resultado `elegir_tramite`, HU #14111). Cada fila es la acción:
// no hay botón primario. Lista lo que devuelve la API, que ya solo trae trámites gestionables (HU #14350).
// «Dejar pendiente» solo se ofrece con la función `logistica.documento.dejar_pendiente`.

import { useRef } from 'react';
import ModalPortal from '../../flit/ModalPortal';
import { useEscape, useFocusTrap } from '../../../lib/hooks';
import { flitBtnSecondary } from '../../flit/flitPageKit';
import type { Candidato } from './recogidaTipos';

interface Props {
  placa: string; candidatos: Candidato[]; puedeDejarPendiente: boolean;
  onElegir: (c: Candidato) => void; onPendiente: () => void; onCancelar: () => void;
}

export default function HojaElegirTramite({ placa, candidatos, puedeDejarPendiente, onElegir, onPendiente, onCancelar }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEscape(onCancelar);
  useFocusTrap(ref, true);
  return (
    <ModalPortal>
    <div data-flit-modal="" className="kit-velo fixed inset-0 z-50 flex items-end justify-center lg:items-center"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onCancelar(); }}>
      {/* Hoja inferior en móvil (<lg); modal centrado en escritorio. */}
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="hoja-tramite-titulo" data-testid="hoja-tramite"
        className="max-h-[85vh] w-full overflow-y-auto rounded-t-[20px] border-t bg-flit-card px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 lg:max-w-md lg:rounded-[20px] lg:border"
        style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}>
        <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-10 rounded-full lg:hidden" style={{ background: 'var(--color-border-control)' }} />
        <h2 id="hoja-tramite-titulo" tabIndex={-1} className="mb-3 text-[1.375rem] font-bold leading-tight" style={{ color: 'var(--color-action)' }}>{placa} tiene varios trámites</h2>
      <div className="space-y-3">
        <p className="text-sm" style={{ color: 'var(--color-text-primary)' }}>¿A cuál corresponde esta licencia?</p>
        <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
          {puedeDejarPendiente
            ? 'Si no sabe cuál es, deje la licencia pendiente: Operaciones de FLITO la asigna después y la firma ya queda tomada.'
            : 'Si no sabe cuál es, quite esta licencia y consúltelo antes de seguir.'}
        </p>
        <ul className="space-y-2">
          {candidatos.map((c) => (
            <li key={c.tramiteId}>
              <button type="button" onClick={() => onElegir(c)}
                className="flit-focus flex w-full flex-col items-start gap-0.5 rounded-[9px] border bg-flit-card px-4 py-3 text-left transition-colors hover:bg-[var(--kit-hover)]"
                style={{ borderColor: 'var(--color-border)', minHeight: 56 }}>
                <span className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                  {c.idFlit}{c.companiaNombre ? ` · ${c.companiaNombre}` : ''}
                </span>
                <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Org. {c.organismoCodigo ?? '—'}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {puedeDejarPendiente && (
          <button type="button" className={`${flitBtnSecondary} min-h-12 w-full justify-center`} onClick={onPendiente}>
            No sé cuál: dejar pendiente
          </button>
        )}
        <button type="button" onClick={onCancelar}
          className="flit-focus mx-auto block rounded px-2 py-2 text-sm font-medium underline-offset-2 transition-colors hover:underline"
          style={{ color: 'var(--color-text-secondary)', minHeight: 44 }}>
          Cancelar (quitar esta licencia)
        </button>
      </div>
      </div>
    </div>
    </ModalPortal>
  );
}
