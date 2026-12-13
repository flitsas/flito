// Épica #15021 (B4-UI) — piezas de formulario de la libreta de direcciones: composición del kit `components/flit/`
// (`flitInp`, tokens `--color-*` / `--kit-*`), sin colores ni componentes de kit nuevos. Calco de las piezas de la
// maqueta aprobada (`docs/ux/maquetas/epica-15021-direcciones/piezas.tsx`, que a su vez calca las de B3U).
// Cuando B3U llegue a `develop` (fase 2), `Campo`/`Casilla`/`Botonera` se unifican con las suyas.
import { useId, type ReactNode, type Ref } from 'react';
import { flitInp } from '../../../flit/flitPageKit';

export const TINTA_1 = 'text-[color:var(--color-text-primary)]';
export const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
const ROTULO = `mb-1.5 block text-[0.8125rem] font-semibold ${TINTA_1}`;
const ERROR = 'mb-0 mt-1.5 text-[0.8125rem] font-semibold text-[color:var(--flit-danger-ink)]';
export const AYUDA = `mb-0 mt-1.5 text-xs ${TINTA_2}`;

/** Dos líneas en una celda: la de abajo, secundaria. */
export function DosLineas({ arriba, abajo }: { arriba: ReactNode; abajo: ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block">{arriba}</span>
      <span className={`block text-xs ${TINTA_2}`}>{abajo}</span>
    </span>
  );
}

/** Botonera de la tarjeta: en celular se apila con la primaria arriba (mismo patrón que `MotivoModal`). */
export function Botonera({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

/**
 * Campo de texto del kit (`flitInp`) con rótulo, ayuda y error enlazados por `aria-describedby`. Al intentar guardar,
 * el foco va al primer campo inválido y el lector lee su descripción. `maxLength` = el largo de la columna.
 */
export function Campo({
  label, valor, onCambio, error, ayuda, obligatorio, opcional, placeholder, tel, disabled, maxLength, className = '', inputRef,
}: {
  label: string; valor: string; onCambio: (v: string) => void; error?: string; ayuda?: ReactNode;
  obligatorio?: boolean; opcional?: boolean; placeholder?: string; tel?: boolean;
  disabled?: boolean; maxLength: number; className?: string; inputRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const describe = [error ? `${id}-error` : '', ayuda ? `${id}-ayuda` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className={ROTULO}>
        {label}{obligatorio ? ' (obligatorio)' : opcional ? ' (opcional)' : ''}
      </label>
      <input ref={inputRef} id={id} type={tel ? 'tel' : 'text'} inputMode={tel ? 'tel' : undefined} autoComplete="off"
        className={flitInp} value={valor} placeholder={placeholder} disabled={disabled} maxLength={maxLength}
        aria-required={obligatorio || undefined} aria-invalid={error ? true : undefined} aria-describedby={describe}
        onChange={(e) => onCambio(e.target.value)} />
      {error && <p id={`${id}-error`} className={ERROR}>{error}</p>}
      {ayuda && <p id={`${id}-ayuda`} className={AYUDA}>{ayuda}</p>}
    </div>
  );
}

/** Casilla nativa con rótulo y ayuda: hover sutil y foco del kit. */
export function Casilla({ checked, onCambio, titulo, ayuda, disabled }: {
  checked: boolean; onCambio: (v: boolean) => void; titulo: string; ayuda?: ReactNode; disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id}
      className={`flex items-start gap-2.5 rounded-[9px] px-2 py-1.5 text-sm transition-colors ${disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-[var(--kit-hover)]'}`}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onCambio(e.target.checked)}
        aria-describedby={ayuda ? `${id}-ayuda` : undefined} className="flit-focus mt-0.5 h-4 w-4 shrink-0 accent-[var(--kit-azul)]" />
      <span className="min-w-0">
        <span className={`block font-semibold ${TINTA_1} ${disabled ? 'opacity-60' : ''}`}>{titulo}</span>
        {ayuda && <span id={`${id}-ayuda`} className={`block text-xs ${TINTA_2}`}>{ayuda}</span>}
      </span>
    </label>
  );
}
