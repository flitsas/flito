// Épica #14706 — pasos L2 (código de la app) y L3 (código de respaldo) del ingreso (spec UX §2).
//
// Vive en la misma tarjeta `ingreso__tarjeta` de `Login.tsx`, reemplazando el formulario; voz «tú».
// El desafío NO entra aquí: `Login.tsx` lo guarda en su estado y expone `enviar(codigo)`. Este
// componente solo pinta, normaliza y devuelve el foco. Viaja en el chunk de /login (pequeño).

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import CampoCodigoMfa, { codigoCompleto, type ModoCodigo, type ResultadoPaso } from '../../components/mfa/CampoCodigoMfa';

const COPY: Record<ModoCodigo, { titulo: string; instrucciones: string; invalido: string; alterno: string }> = {
  app: {
    titulo: 'Verificación en dos pasos',
    instrucciones: 'Abre Google Authenticator o Microsoft Authenticator y escribe el código de 6 dígitos de FLITO.',
    invalido: 'El código no es válido o ya venció. Escribe el código que muestra la app ahora.',
    alterno: 'Usar un código de respaldo',
  },
  respaldo: {
    titulo: 'Usa un código de respaldo',
    instrucciones: 'Escribe uno de los 10 códigos que guardaste al activar la verificación. Cada código sirve una sola vez.',
    invalido: 'El código de respaldo no es válido o ya se usó.',
    alterno: 'Usar el código de la app',
  },
};

export default function PasoCodigoMfa({ enviar, onVolver }: {
  enviar: (codigo: string) => Promise<ResultadoPaso>;
  onVolver: () => void;
}) {
  const [modo, setModo] = useState<ModoCodigo>('app');
  const [valor, setValor] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const campoRef = useRef<HTMLInputElement>(null);
  const instruccionesId = useId();
  const c = COPY[modo];

  // Foco al campo al llegar al paso y al cambiar de modo (spec §4).
  useEffect(() => { campoRef.current?.focus(); }, [modo]);

  const cambiarModo = (): void => {
    setModo((m) => (m === 'app' ? 'respaldo' : 'app'));
    setValor('');
    setError(null);
  };

  const onSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (enviando || !codigoCompleto(modo, valor)) return;
    setEnviando(true);
    setError(null);
    const r = await enviar(valor);
    // `null` = aceptado: `Login.tsx` ya cambió de paso (este componente se desmonta).
    if (r === null) return;
    setEnviando(false);
    if (r.tipo === 'invalido') setError(c.invalido);
    else setError(r.mensaje);
    if (r.tipo === 'invalido' || !r.conservar) setValor('');
    requestAnimationFrame(() => campoRef.current?.focus());
  };

  return (
    <>
      <div>
        <h2>{c.titulo}</h2>
        <p id={instruccionesId} className="nota">{c.instrucciones}</p>
      </div>
      <form onSubmit={onSubmit} className="grid gap-[18px]" noValidate>
        <CampoCodigoMfa
          id={`login-codigo-${modo}`}
          modo={modo}
          valor={valor}
          onCambio={(v) => { setValor(v); if (error) setError(null); }}
          error={error}
          readOnly={enviando}
          inputRef={campoRef}
          describedBy={instruccionesId}
          variante="ingreso"
        />
        <button type="submit" disabled={enviando || !codigoCompleto(modo, valor)} aria-busy={enviando || undefined}
          className="btn ingreso__boton" data-variante="primario">
          <span>{enviando ? 'Verificando…' : 'Verificar'}</span>
        </button>
      </form>
      <div className="flex flex-col items-start gap-1">
        <button type="button" className="btn ghost" onClick={cambiarModo} disabled={enviando}>{c.alterno}</button>
        <button type="button" className="btn ghost" onClick={onVolver} disabled={enviando}>Volver al inicio de sesión</button>
      </div>
      {modo === 'respaldo' && (
        <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
          ¿Sin celular ni códigos? Pide a tu administrador que restablezca tu verificación en dos pasos.
        </p>
      )}
    </>
  );
}
