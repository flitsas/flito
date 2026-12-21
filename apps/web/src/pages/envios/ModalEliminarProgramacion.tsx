// Bug #15200 — confirmación de «Eliminar programación» (UX slim §2; calca el modal «Pausar programación»).
// Foco inicial en «Cancelar»; al cerrar sin eliminar vuelve al botón que lo abrió. Un fallo de red/5xx se muestra
// dentro del modal sin cerrarlo (nunca el error crudo); 404/409 los resuelve la página (cierra, recarga y toast).
import { useEffect, useRef, type RefObject } from 'react';
import FlitModal from '../../components/flit/FlitModal';
import GradientButton from '../../components/flit/GradientButton';
import InlineAlert from '../../components/flit/InlineAlert';
import { conPunto } from '../../components/flito/envios/enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';

export default function ModalEliminarProgramacion({
  nombre, compania, unica, eliminando, error, restoreFocusRef, onCancelar, onConfirmar,
}: {
  nombre: string;
  compania: string;
  /** Es la única programación abierta de la compañía. */
  unica: boolean;
  eliminando: boolean;
  error: string | null;
  restoreFocusRef: RefObject<HTMLElement | null>;
  onCancelar: () => void;
  onConfirmar: () => void;
}) {
  const cancelarRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => cancelarRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <FlitModal title="Eliminar programación" icono="alerta" onClose={onCancelar} cierreBloqueado={eliminando} restoreFocusRef={restoreFocusRef}>
      <div className="space-y-4 text-sm text-[color:var(--color-text-primary)]">
        <div>
          <p className="m-0">Vas a eliminar <strong className="break-words">«{nombre}»</strong> de {conPunto(compania)}</p>
          <ul className="m-0 mt-2 list-disc space-y-1 pl-5">
            <li>Desde ya no sale ningún correo de esta programación, ni automático ni a mano.</li>
            <li><strong>Los correos que tenga en cola se cancelan</strong> y no se envían.</li>
            <li>Su historial se conserva en «Historial de la configuración».</li>
            {!unica && <li>Las otras programaciones de {compania} no se tocan.</li>}
          </ul>
          <p className={`m-0 mt-3 ${secundario}`}>
            No se puede deshacer. Si solo quieres detenerla un tiempo, usa <strong>Pausar</strong>: lo que está en cola se queda esperando.
          </p>
        </div>
        {unica && (
          <InlineAlert tono="warn" titulo={`Es la única programación de ${conPunto(compania)}`} vivo={false}>
            <p className="m-0">Después no saldrá ningún soporte automático para esta compañía hasta que crees otra.</p>
          </InlineAlert>
        )}
        {error && (
          <InlineAlert tono="danger" titulo="No se pudo eliminar la programación.">
            <p className="m-0">{error}</p>
          </InlineAlert>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton ref={cancelarRef} variant="secondary" onClick={onCancelar} disabled={eliminando}>Cancelar</GradientButton>
          <GradientButton variant="alerta" onClick={onConfirmar} disabled={eliminando}>
            {eliminando ? 'Eliminando…' : 'Eliminar programación'}
          </GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
