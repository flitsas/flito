// Épica #15147 — Confirmar el cambio de aplicación de Entra o de tenant cuando hay conexiones con autorización guardada.
// Acción con consecuencias para otras personas: el foco inicial va en Cancelar.
import { useEffect, useRef, type RefObject } from 'react';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';

export default function ModalCambiarAplicacionOutlook({ conexiones, ocupado, onClose, onConfirmar, restoreFocusRef }: {
  conexiones: number; ocupado: boolean; onClose: () => void; onConfirmar: () => void; restoreFocusRef: RefObject<HTMLElement | null>;
}) {
  const cancelar = useRef<HTMLButtonElement>(null);
  // La trampa de foco del modal enfoca el diálogo al montar; Cancelar lo toma justo después.
  useEffect(() => { const t = setTimeout(() => cancelar.current?.focus(), 0); return () => clearTimeout(t); }, []);
  const actuales = conexiones === 1 ? 'La conexión actual quedará' : `Las ${conexiones} conexiones actuales quedarán`;
  return (
    <FlitModal title="Cambiar la aplicación de Outlook" onClose={onClose} cierreBloqueado={ocupado} restoreFocusRef={restoreFocusRef}>
      <div className="flex flex-col gap-4 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
        <p className="m-0" style={{ color: 'var(--color-text-primary)' }}>
          Cambiar la aplicación de Entra o el tenant invalida las autorizaciones guardadas. {actuales} en pausa y cada persona
          deberá volver a conectar su buzón. ¿Continuar?
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton ref={cancelar} variant="secondary" disabled={ocupado} onClick={onClose}>Cancelar</GradientButton>
          <GradientButton variant="alerta" ocupado={ocupado} onClick={onConfirmar}>Continuar</GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
