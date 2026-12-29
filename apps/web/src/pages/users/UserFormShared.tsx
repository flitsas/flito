// FLITO — piezas que comparten los tres formularios de usuario (alta, edición y contraseña).
// Extraído de `pages/Users.tsx` sin cambios. HU #12175 / Feature #12072.
//
// **Esto NO es kit.** Igual que `AtaduraFields.tsx`, no vive en `components/flit/` y solo lo
// importan los formularios de esta carpeta: son el envoltorio de etiqueta, el pie de modal y la
// clase del input que ya existían dentro de la página, movidos tal cual para que los tres
// formularios pudieran salir a archivos propios.

import { ApiError, errorMessage } from '../../lib/api';
import GradientButton from '../../components/flit/GradientButton';
import { flitInp } from '../../components/flit/flitPageKit';

export const PASSWORD_PATTERN = '^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[!@#$%^&*]).{8,}$';
export const PASSWORD_TITLE = 'Mín 8 caracteres con minúscula, mayúscula, número y un especial (!@#$%^&*)';
// Campo del UI Kit 2026 (`flitInp` = `.control`): borde línea, radio 9, foco azul con la sombra del kit, inválido naranja.
export const inputCls = flitInp;

export const formatErrors = errorMessage;

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}>{label}</span>
      {children}
    </label>
  );
}

export function Footer({ onClose, submitting, label }: { onClose: () => void; submitting: boolean; label: string }) {
  return (
    <div className="mt-5 flex justify-end gap-2 border-t pt-4" style={{ borderColor: 'var(--color-border)' }}>
      <GradientButton type="button" variant="secondary" onClick={onClose}>
        Cancelar
      </GradientButton>
      <GradientButton type="submit" disabled={submitting} ocupado={submitting}>
        {submitting ? 'Guardando...' : label}
      </GradientButton>
    </div>
  );
}

// ── Correo obligatorio (Épica #14706, ADR-0059 D8): alta Y edición; único sin distinguir mayúsculas ──

export const EMAIL_COPY = {
  vacio: 'Escriba el correo del usuario.',
  formato: 'Escriba un correo válido, por ejemplo nombre@empresa.com.',
  ingreso: 'La persona puede ingresar con su usuario o con este correo.',
  duplicado: 'Ese correo ya está registrado en otro usuario.',
  sinCorreo: 'Este usuario no tiene correo. Es obligatorio para guardar.',
} as const;

/** Formato mínimo en cliente (el servidor valida con Zod y decide). `null` = válido. */
export function errorEmail(valor: string): string | null {
  const v = valor.trim();
  if (!v) return EMAIL_COPY.vacio;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : EMAIL_COPY.formato;
}

/** ¿El error del API es el 409 de correo duplicado («Email ya registrado…»)? El resto de 409 sigue su camino. */
export function esCorreoDuplicado(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && /correo|email/i.test(err.message);
}

/**
 * Copy pulido para un error del API sobre el correo, o `null` si no es de correo: 409 → duplicado;
 * 400 que habla del correo («El usuario no tiene un correo válido…», Zod de `email`) → formato.
 */
export function errorCorreoDelApi(err: unknown): string | null {
  if (esCorreoDuplicado(err)) return EMAIL_COPY.duplicado;
  if (err instanceof ApiError && err.status === 400 && /correo|email/i.test(`${err.message} ${JSON.stringify(err.fieldErrors ?? {})}`)) {
    return EMAIL_COPY.formato;
  }
  return null;
}

/**
 * Campo «Email» obligatorio: se valida al salir del campo y al guardar; error en línea con
 * `aria-invalid` + `aria-describedby`, en `--kit-naranja-texto` (precedente de Perfil).
 */
export function CampoEmail({ id, valor, onCambio, error, onError, inputRef, ayuda }: {
  id: string;
  valor: string;
  onCambio: (v: string) => void;
  error: string | null;
  onError: (e: string | null) => void;
  inputRef: React.RefObject<HTMLInputElement>;
  /** Ayuda persistente (p. ej. «Este usuario no tiene correo…» al editar). */
  ayuda?: string;
}) {
  const describe = [`${id}-ingreso`, ayuda ? `${id}-ayuda` : null, error ? `${id}-error` : null].filter(Boolean).join(' ');
  return (
    <div>
      <Field label="Email">
        <input ref={inputRef} id={id} name="email" type="text" inputMode="email" aria-required="true" maxLength={150} autoComplete="off" value={valor}
          onChange={(e) => { onCambio(e.target.value); if (error) onError(null); }}
          onBlur={() => onError(errorEmail(valor))}
          aria-invalid={error ? true : undefined} aria-describedby={describe} className={inputCls} />
      </Field>
      <p id={`${id}-ingreso`} className="mt-1 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{EMAIL_COPY.ingreso}</p>
      {ayuda && <p id={`${id}-ayuda`} className="mt-1 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{ayuda}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs font-medium text-[color:var(--kit-naranja-texto)]">{error}</p>
      )}
    </div>
  );
}
