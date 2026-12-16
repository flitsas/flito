// Épica #14706 — el campo del código de la verificación en dos pasos (spec UX §3, `CampoCodigo`).
//
// UN solo `<input>` con su `<label>` (nunca 6 cajas: rompen el pegado, el autocompletado del sistema
// y el lector de pantalla anuncia 6 campos). Modo `app`: 6 dígitos, teclado numérico y
// `autocomplete="one-time-code"`. Modo `respaldo`: 10 caracteres (`XXXXX-XXXXX`, ADR-0059), con guion
// o sin él, en mayúsculas o minúsculas; el API normaliza igual. No se envía solo al completar (D6).
//
// Lo comparten el ingreso (`variante="ingreso"`, clases `.campo`/`.control` de la tarjeta) y los
// modales de Perfil (`variante="kit"`, con la clase `flitInp` que pasa quien lo monta). Este archivo
// viaja en el chunk de /login: no importa nada del kit (el `Icono` arrastraría todos los glifos).

import type { RefObject } from 'react';

export type ModoCodigo = 'app' | 'respaldo';

/**
 * Resultado de enviar un paso con código o dato: `null` = se aceptó (quien llama avanza);
 * `invalido` = el servidor lo rechazó (el componente pinta SU copy, vacía el campo y devuelve el
 * foco); `mensaje` = otro fallo con copy propio (`conservar` deja el valor: red o 5xx).
 */
export type ResultadoPaso = null | { tipo: 'invalido' } | { tipo: 'mensaje'; mensaje: string; conservar?: boolean };

/** Filtra lo que no corresponde al modo y recorta al largo máximo («123 456» → «123456»). */
export function normalizarCodigo(modo: ModoCodigo, valor: string): string {
  if (modo === 'app') return valor.replace(/\D/g, '').slice(0, 6);
  return valor.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 11);
}

/** ¿Hay un código completo para habilitar la primaria? */
export function codigoCompleto(modo: ModoCodigo, valor: string): boolean {
  if (modo === 'app') return /^\d{6}$/.test(valor);
  // Alfabeto de ADR-0059: sin 0/O ni 1/I (A-H, J-N, P-Z, 2-9).
  return /^[A-HJ-NP-Z2-9]{10}$/.test(valor.replace(/-/g, ''));
}

const ETIQUETA: Record<ModoCodigo, string> = { app: 'Código de 6 dígitos', respaldo: 'Código de respaldo' };

export default function CampoCodigoMfa({
  id, modo, valor, onCambio, error, readOnly = false, inputRef, describedBy, variante, claseControl,
}: {
  id: string;
  modo: ModoCodigo;
  valor: string;
  onCambio: (valor: string) => void;
  error?: string | null;
  readOnly?: boolean;
  inputRef?: RefObject<HTMLInputElement>;
  /** Id de las instrucciones del paso, para que el lector de pantalla las anuncie con el campo. */
  describedBy?: string;
  variante: 'ingreso' | 'kit';
  /** Clase del control en `variante="kit"` (p. ej. `flitInp`). En el ingreso, `.control`. */
  claseControl?: string;
}) {
  const errorId = `${id}-error`;
  const describe = [describedBy, error ? errorId : undefined].filter(Boolean).join(' ') || undefined;
  const claseCodigo = modo === 'app'
    ? 'tabular-nums tracking-[0.35em] text-xl'
    : 'font-mono uppercase tracking-[0.12em]';
  const control = variante === 'ingreso' ? 'control' : `${claseControl ?? ''} h-11`;
  return (
    <div className={variante === 'ingreso' ? 'campo' : 'grid gap-1.5'}>
      <label
        htmlFor={id}
        className={variante === 'kit' ? 'text-xs font-semibold text-[color:var(--color-text-primary)]' : undefined}
      >
        {ETIQUETA[modo]}
      </label>
      <input
        ref={inputRef}
        id={id}
        name={modo === 'app' ? 'codigo' : 'codigo-respaldo'}
        type="text"
        value={valor}
        onChange={(e) => onCambio(normalizarCodigo(modo, e.target.value))}
        readOnly={readOnly}
        aria-invalid={error ? true : undefined}
        aria-describedby={describe}
        className={`${control} ${claseCodigo}`}
        // Sin `maxLength` nativo: truncaría el pegado ANTES de normalizar («123 456» → «123 45»). El
        // largo efectivo (6 / 11) lo pone `normalizarCodigo`.
        {...(modo === 'app'
          ? { inputMode: 'numeric' as const, autoComplete: 'one-time-code', pattern: '[0-9]*' }
          : { autoComplete: 'off', autoCapitalize: 'characters', spellCheck: false })}
      />
      {error && (
        <p id={errorId} role="alert" className="m-0 text-[0.8125rem] font-medium text-[color:var(--kit-naranja-texto)]">
          {error}
        </p>
      )}
    </div>
  );
}
