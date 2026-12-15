/** Interruptor del UI Kit 2026: el dibujo del paquete de íconos (68×36; verde encendido, gris apagado). */
import { forwardRef, useId } from 'react';

export interface FlitSwitchProps {
  checked: boolean;
  onToggle: (siguiente: boolean) => void;
  etiqueta: string;
  ocupado?: boolean;
  describedBy?: string;
  testId?: string;
  /** Encendido en naranja: para interruptores cuyo «encendido» es una emergencia o suspensión. */
  alerta?: boolean;
  /**
   * No se puede cambiar (p. ej. una regla del negocio lo impide). Sigue enfocable (`aria-disabled`, no `disabled`) para
   * que el lector lea el motivo de `describedBy`.
   */
  deshabilitado?: boolean;
}

const FlitSwitch = forwardRef<HTMLButtonElement, FlitSwitchProps>(function FlitSwitch(
  { checked, onToggle, etiqueta, ocupado = false, describedBy, testId, alerta = false, deshabilitado = false },
  ref,
) {
  const idEtiqueta = useId();
  const bloqueado = ocupado || deshabilitado;
  return (
    <>
      <span id={idEtiqueta} className="sr-only">{etiqueta}</span>
      <button ref={ref} type="button" role="switch" aria-checked={checked}
        aria-labelledby={idEtiqueta} aria-describedby={describedBy}
        aria-disabled={bloqueado || undefined} aria-busy={ocupado || undefined}
        data-testid={testId}
        onClick={() => { if (!bloqueado) onToggle(!checked); }}
        className={`kit-interruptor${alerta ? ' kit-interruptor--alerta' : ''}`} />
    </>
  );
});

export default FlitSwitch;
