// Épica #14706 — paso L5 «Registra tu correo» del ingreso (spec UX §2, F4).
//
// Va después de la identidad completa (contraseña y, si aplica, segundo factor). Sin «Omitir»: la
// única otra salida es «Cerrar sesión». Voz «tú». El 409 (correo de otra cuenta) tiene copy propio;
// nunca se muestra el texto crudo del API.

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ResultadoPaso } from '../../components/mfa/CampoCodigoMfa';

/** Formato mínimo en cliente; el servidor valida con Zod y decide. */
export const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const COPY = {
  vacio: 'Escribe tu correo para continuar.',
  formato: 'Escribe un correo válido, por ejemplo nombre@empresa.com.',
} as const;

export default function PasoCorreo({ enviar, onCerrarSesion }: {
  /** `invalido` = el servidor rechazó el formato; `mensaje` = duplicado, red u otro (con su copy). */
  enviar: (email: string) => Promise<ResultadoPaso>;
  onCerrarSesion: () => void;
}) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const campoRef = useRef<HTMLInputElement>(null);

  useEffect(() => { campoRef.current?.focus(); }, []);

  const fallo = (mensaje: string): void => {
    setError(mensaje);
    requestAnimationFrame(() => campoRef.current?.focus());
  };

  const onSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (enviando) return;
    const valor = email.trim();
    if (!valor) return fallo(COPY.vacio);
    if (!CORREO_VALIDO.test(valor)) return fallo(COPY.formato);
    setEnviando(true);
    setError(null);
    const r = await enviar(valor);
    if (r === null) return;
    setEnviando(false);
    fallo(r.tipo === 'invalido' ? COPY.formato : r.mensaje);
  };

  return (
    <>
      <div>
        <h2>Registra tu correo</h2>
        <p id="login-correo-nota" className="nota">Tu cuenta aún no tiene un correo registrado. Escríbelo para continuar.</p>
      </div>
      <form onSubmit={onSubmit} className="grid gap-[18px]" noValidate>
        <div className="campo">
          <label htmlFor="login-correo">Correo electrónico</label>
          <input
            ref={campoRef}
            id="login-correo"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => { setEmail(e.target.value); if (error) setError(null); }}
            readOnly={enviando}
            placeholder="nombre@empresa.com"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'login-correo-nota login-correo-error' : 'login-correo-nota'}
            className="control"
          />
          {error && (
            <p id="login-correo-error" role="alert" className="m-0 text-[0.8125rem] font-medium text-[color:var(--kit-naranja-texto)]">
              {error}
            </p>
          )}
        </div>
        <button type="submit" disabled={enviando} aria-busy={enviando || undefined} className="btn ingreso__boton" data-variante="primario">
          <span>{enviando ? 'Guardando…' : 'Guardar y continuar'}</span>
        </button>
      </form>
      <div className="flex flex-col items-start gap-1">
        <button type="button" className="btn ghost" onClick={onCerrarSesion} disabled={enviando}>Cerrar sesión</button>
      </div>
    </>
  );
}
