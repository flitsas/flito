// Épica #15136 — input de valor COP con punto de miles. Nunca `type="number"`.

import { useId, type InputHTMLAttributes, type Ref } from 'react';
import { flitInp } from './flitPageKit';
import { PLACEHOLDER_VALOR_MILES, alEscribirValorMiles, pistaValorMiles } from '../../lib/valorMiles';

type Props = {
  id?: string;
  valor: string;
  onCambio: (texto: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  'aria-label'?: string;
} & Pick<InputHTMLAttributes<HTMLInputElement>, 'name' | 'autoFocus'>;

export default function CampoValorMiles({
  id, valor, onCambio, inputRef, className, disabled, required, name, autoFocus,
  'aria-describedby': describedBy, 'aria-invalid': invalido, 'aria-label': ariaLabel,
}: Props) {
  const pistaId = useId();
  const pista = pistaValorMiles(valor);
  const described = [describedBy, pista ? pistaId : undefined].filter(Boolean).join(' ') || undefined;
  return (
    <span className="block">
    <input
      id={id}
      ref={inputRef}
      name={name}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      autoFocus={autoFocus}
      required={required}
      disabled={disabled}
      placeholder={PLACEHOLDER_VALOR_MILES}
      className={className ?? flitInp}
      value={valor}
      aria-label={ariaLabel}
      aria-invalid={invalido ? true : undefined}
      aria-describedby={described}
      onChange={(e) => {
        const tipo = 'inputType' in e.nativeEvent ? (e.nativeEvent as InputEvent).inputType : undefined;
        onCambio(alEscribirValorMiles(e.target.value, valor, tipo));
      }}
    />
    {pista && (
      <p id={pistaId} className="mt-1 text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>{pista}</p>
    )}
    </span>
  );
}
