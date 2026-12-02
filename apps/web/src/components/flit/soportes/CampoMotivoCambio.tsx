// Campo «Motivo» del cambio de un soporte (Épica #14783, decisión 2-dic-2026): opcional por defecto y OBLIGATORIO si
// el trámite afectado está Aprobado o Entregado (`motivoObligatorio` del API). Lo comparten los paneles de Reemplazar y
// Eliminar del visor y la ventana heredada «Reemplazar comprobante». El motivo queda en la auditoría y el historial.

import type { Ref } from 'react';
import { MOTIVO_CAMBIO_SOPORTE_MAX } from '@operaciones/shared-types';
import { flitInp } from '../flitPageKit';
import { AYUDA_MOTIVO_OBLIGATORIO, AYUDA_MOTIVO_OPCIONAL } from './copy-cambio-soporte';

export default function CampoMotivoCambio({ idCampo, idAyuda, obligatorio, valor, onCambio, disabled, describedBy, campoRef, invalido }: {
  idCampo: string;
  idAyuda: string;
  obligatorio: boolean;
  valor: string;
  onCambio: (v: string) => void;
  disabled?: boolean;
  /** Ids de contexto extra (el texto del panel, el error en línea). */
  describedBy?: string;
  campoRef?: Ref<HTMLTextAreaElement>;
  invalido?: boolean;
}) {
  return (
    <div>
      <label htmlFor={idCampo} className="mb-1.5 block text-[0.8125rem] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
        {obligatorio ? 'Motivo (obligatorio)' : 'Motivo (opcional)'}
      </label>
      <textarea id={idCampo} ref={campoRef} className={`${flitInp} min-h-[72px] resize-y`} value={valor}
        maxLength={MOTIVO_CAMBIO_SOPORTE_MAX} disabled={disabled} aria-required={obligatorio || undefined}
        aria-invalid={invalido || undefined} aria-describedby={[describedBy, idAyuda].filter(Boolean).join(' ')}
        onChange={(e) => onCambio(e.target.value)} />
      <p id={idAyuda} className="m-0 mt-1 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
        {obligatorio ? AYUDA_MOTIVO_OBLIGATORIO : AYUDA_MOTIVO_OPCIONAL}
      </p>
    </div>
  );
}
