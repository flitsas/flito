// Cabecera del documento activo en modo gestión (Épica #14783): tipo y nombre, la marca «Llegó del trámite …» y, a la
// derecha, «Reemplazar» / «Eliminar» del documento que se está mirando (o el motivo de que no estén). Los botones no
// se repiten por ítem: la lista sigue siendo de consulta. Con el panel abierto, el panel sustituye a la barra.

import { useId, type Ref } from 'react';
import { claseBoton } from '../GradientButton';
import type { Soporte } from '../VisorSoportes';
import { MOTIVO_DERECHO_REGISTRADO, MOTIVO_NO_CAMBIABLE, rotuloSoporte } from './copy-cambio-soporte';

/** Secundario del kit con 44 px táctiles bajo `lg`. «Eliminar» en tinta neutra: no se alarma en una lista de consulta. */
const BTN = claseBoton('secondary', 'sm', 'max-lg:min-h-11');

export default function BarraAccionesSoporte({ soporte, acciones, conBarra, onReemplazar, onEliminar, reemplazarRef, eliminarRef }: {
  soporte: Soporte;
  /** Función `tramites.soportes.cambiar` + registro en curso + estado cargado. Sin esto: ni botones ni motivos. */
  acciones: boolean;
  /** `false` con el panel abierto (lo sustituye). */
  conBarra: boolean;
  onReemplazar: () => void;
  onEliminar: () => void;
  reemplazarRef?: Ref<HTMLButtonElement>;
  eliminarRef?: Ref<HTMLButtonElement>;
}) {
  const idMotivo = useId();
  const rotulo = rotuloSoporte(soporte);
  const c = soporte.cambio;
  const heredado = soporte.heredadoDe ?? null;

  let barra = null;
  if (conBarra && acciones && c) {
    const motivo = !c.cambiable
      ? (c.motivoNoCambiable ? MOTIVO_NO_CAMBIABLE[c.motivoNoCambiable] : null)
      : (!c.eliminable && c.motivoNoEliminable === 'derecho_registrado' ? MOTIVO_DERECHO_REGISTRADO : null);
    barra = (
      <div className="flex flex-wrap items-start gap-2 lg:justify-end" data-barra-soporte="">
        {c.cambiable && (
          <button ref={reemplazarRef} type="button" className={BTN} onClick={onReemplazar}
            aria-label={`Reemplazar ${rotulo} — ${soporte.nombreArchivo}`} aria-describedby={motivo ? idMotivo : undefined}>
            Reemplazar
          </button>
        )}
        {c.cambiable && c.eliminable && (
          <button ref={eliminarRef} type="button" className={BTN} onClick={onEliminar}
            aria-label={`Eliminar ${rotulo} — ${soporte.nombreArchivo}`}>
            Eliminar
          </button>
        )}
        {motivo && (
          <p id={idMotivo} className="m-0 max-w-[22rem] text-xs lg:order-first" style={{ color: 'var(--color-text-tertiary)' }}>{motivo}</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <p className="m-0 break-all text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
          {rotulo} — {soporte.nombreArchivo}
        </p>
        {heredado && (
          <p className="m-0 mt-1 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            Llegó del trámite <strong>{heredado.idFlit}</strong>. Este trámite se creó con los mismos datos y el comprobante vigente pasó aquí.
          </p>
        )}
      </div>
      {barra}
    </div>
  );
}
