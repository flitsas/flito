// Épica #15149 — Estados comunes de los paneles de la conexión (Archivos, Historial): cargando y error con reintento.
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';

export function PanelCargando({ etiqueta }: { etiqueta: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={etiqueta} data-kit="esqueleto" className="space-y-3">
      {[0, 1, 2, 3].map((i) => <div key={i} className="kit-esqueleto h-10 w-full" />)}
    </div>
  );
}

export function PanelError({ titulo, onReintentar }: { titulo: string; onReintentar: () => void }) {
  return (
    <InlineAlert tono="danger" titulo={titulo}
      accion={<GradientButton variant="secondary" size="sm" onClick={onReintentar}>Reintentar</GradientButton>}>
      <p className="m-0">Comprueba la conexión e inténtalo de nuevo.</p>
    </InlineAlert>
  );
}
