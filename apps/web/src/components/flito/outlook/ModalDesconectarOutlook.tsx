// Épica #15147 (UX §2.6) — Confirmar «Desconectar Outlook». Acción destructiva: el foco inicial va en Cancelar.
import { useEffect, useRef, useState, type RefObject } from 'react';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import { toastError } from '../../flit/ToastFlito';
import { outlookApi } from '../../../lib/outlookApi';

export default function ModalDesconectarOutlook({ mailbox, onClose, onDesconectado, restoreFocusRef }: {
  mailbox: string | null; onClose: () => void; onDesconectado: () => void; restoreFocusRef: RefObject<HTMLElement | null>;
}) {
  const [ocupado, setOcupado] = useState(false);
  const cancelar = useRef<HTMLButtonElement>(null);
  // La trampa de foco del modal enfoca el diálogo al montar; Cancelar lo toma justo después.
  useEffect(() => { const t = setTimeout(() => cancelar.current?.focus(), 0); return () => clearTimeout(t); }, []);

  const desconectar = async () => {
    setOcupado(true);
    try { await outlookApi.desconectar(); onDesconectado(); }
    catch { setOcupado(false); toastError('No se pudo desconectar. Inténtalo de nuevo.', () => void desconectar()); }
  };

  return (
    <FlitModal title="Desconectar Outlook" onClose={onClose} cierreBloqueado={ocupado} restoreFocusRef={restoreFocusRef}>
      <div className="flex flex-col gap-4 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
        <p className="m-0 font-semibold" style={{ color: 'var(--color-text-primary)' }}>¿Desconectar {mailbox ?? 'tu buzón'}?</p>
        <p className="m-0">FLITO dejará de leer tu bandeja y borrará la autorización.</p>
        <p className="m-0">Los comprobantes que ya están en la cola no se eliminan. Los correos en Outlook no se mueven ni se borran.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton ref={cancelar} variant="secondary" disabled={ocupado} onClick={onClose}>Cancelar</GradientButton>
          <GradientButton variant="alerta" ocupado={ocupado} onClick={() => void desconectar()}>Desconectar</GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
