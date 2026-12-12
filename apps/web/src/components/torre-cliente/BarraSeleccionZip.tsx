// Barra de selección de «Mis trámites» (Épica #14682, PR3; UX §2): fija al pie de la tarjeta mientras haya ≥1 trámite
// marcado. Contador `aria-live`, «Quitar selección» y la primaria del bloque, «Descargar ZIP» (abre el modal Z1).
import type { RefObject } from 'react';
import GradientButton from '../flit/GradientButton';
import { Icono } from '../flit/kit/Icono';
import { fmt } from './piezas';
import { plural } from './soportesTorreCliente';

export default function BarraSeleccionZip({ n, fuera, alQuitar, alDescargar, botonRef }: {
  n: number; fuera: number; alQuitar: () => void; alDescargar: () => void; botonRef: RefObject<HTMLButtonElement>;
}) {
  return (
    <div role="region" aria-label="Selección para descargar" data-testid="barra-seleccion-zip"
      className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-[var(--radius-md)] border-t border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-4 py-3 min-[641px]:-mx-6 min-[641px]:-mb-6 min-[641px]:px-6">
      <p className="m-0 w-full text-sm md:w-auto md:flex-1" aria-live="polite" data-testid="contador-seleccion">
        <strong>{plural(n, 'trámite seleccionado', 'trámites seleccionados')}</strong>
        {fuera > 0 && <span className="text-[color:var(--color-text-secondary)]"> · {fmt(fuera)} fuera de esta vista</span>}
      </p>
      <button type="button" className="enlace-btn inline-flex h-11 items-center" onClick={alQuitar}>Quitar selección</button>
      <GradientButton ref={botonRef} type="button" className="h-11 flex-1 md:flex-none" onClick={alDescargar}>
        <Icono nombre="nube-bajar" size={18} />Descargar ZIP
      </GradientButton>
    </div>
  );
}
