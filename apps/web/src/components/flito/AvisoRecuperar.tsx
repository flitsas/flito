// Aviso persistente tras activar cobertura o reactivar una bolsa (Bug #15068, ítem 3). No abre nada solo.
import GradientButton from '../flit/GradientButton';

export default function AvisoRecuperar({ texto, onRevisar, onDescartar }: {
  texto: string; onRevisar: () => void; onDescartar: () => void;
}) {
  return (
    <div role="status" data-testid="aviso-recuperar"
      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-secondary)' }}>
      <p className="min-w-0 flex-1">{texto} ¿Recuperar los movimientos del mes de los comprobantes ya aplicados?</p>
      <div className="flex flex-wrap items-center gap-2">
        <GradientButton variant="secondary" type="button" onClick={onRevisar}>Revisar movimientos</GradientButton>
        <GradientButton variant="ghost" type="button" onClick={onDescartar}>Ahora no</GradientButton>
      </div>
    </div>
  );
}
