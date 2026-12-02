// Bloque irreversible de FLIT (Épica #14783, D2): el comprobante ya salió a FLIT y lo que se haga aquí no lo retira de
// allá. Neutro (borde de tarjeta, sin rojo ni ícono): lo distingue la casilla, que habilita la misma primaria. Lo usan
// el panel de Eliminar del visor y la reversa de `DetalleImpuesto`. La casilla nace SIN marcar y no se recuerda.

import type { Ref } from 'react';

export interface CopyBloqueFlit { fuerte: string; resto: string; casilla: string }

export default function BloqueIrreversibleFlit({ copy, idAviso, marcada, onCambio, disabled, casillaRef }: {
  copy: CopyBloqueFlit;
  /** `id` del aviso: la casilla y la primaria lo referencian por `aria-describedby`. */
  idAviso: string;
  marcada: boolean;
  onCambio: (v: boolean) => void;
  disabled?: boolean;
  casillaRef?: Ref<HTMLInputElement>;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-[9px] border p-3"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)' }}>
      <p id={idAviso} className="m-0 text-sm" style={{ color: 'var(--color-text-primary)' }}>
        <span className="font-medium">{copy.fuerte}</span> {copy.resto}
      </p>
      {/* Toda la etiqueta es clicable: área táctil de 44 px bajo `lg`. */}
      <label className={'inline-flex min-h-11 items-center gap-2 rounded-[9px] px-1 text-sm transition-colors lg:min-h-10 '
        + (disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-[color:var(--kit-hover)]')}
        style={{ color: 'var(--color-text-primary)' }}>
        <input ref={casillaRef} type="checkbox" className="flit-focus size-4 shrink-0 cursor-pointer accent-[var(--kit-azul)]"
          checked={marcada} disabled={disabled} aria-describedby={idAviso} onChange={(e) => onCambio(e.target.checked)} />
        {copy.casilla}
      </label>
    </div>
  );
}
