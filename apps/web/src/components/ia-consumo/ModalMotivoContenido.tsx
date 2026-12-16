// Épica #14548, bloque C2 (C2-01, C2-03) — Modal del motivo para ver el contenido de una llamada (spec UX Pantalla 3).
// El motivo queda en la auditoría de accesos con el usuario. La primaria está deshabilitada hasta que el motivo es
// válido (10–150 caracteres, sin 6 o más dígitos seguidos y sin correos). Cada respuesta del servidor tiene su estado:
// explicación final con «Cerrar», error del campo, error con reintento, o el 503 de auditoría que cierra el modal y deja
// el aviso en el panel (lo pinta quien abre el modal).
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { IA_MOTIVO_MAX, type IaContenidoRespuesta } from '@operaciones/shared-types';
import FlitModal from '../flit/FlitModal';
import GradientButton from '../flit/GradientButton';
import InlineAlert from '../flit/InlineAlert';
import {
  errorDeMotivo, falloDeContenido, iaConsumoApi, normalizarMotivo, type FalloContenido,
} from '../../lib/ia-consumo';

export default function ModalMotivoContenido({ registroId, onCerrar, onContenido, onAuditoria, restoreFocusRef }: {
  registroId: string;
  onCerrar: () => void;
  /** 200: el texto de la llamada. El motivo se descarta al cerrarse este modal. */
  onContenido: (c: IaContenidoRespuesta) => void;
  /** 503 `auditoria_no_disponible`: el modal se cierra y el panel muestra el aviso persistente. */
  onAuditoria: () => void;
  restoreFocusRef: RefObject<HTMLElement | null>;
}) {
  const [motivo, setMotivo] = useState('');
  const [tocado, setTocado] = useState(false);
  const [enVuelo, setEnVuelo] = useState(false);
  const [fallo, setFallo] = useState<FalloContenido | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const vivo = useRef(true);
  const id = useId();
  const idAyuda = `${id}-ayuda`;
  const idContador = `${id}-contador`;
  const idError = `${id}-error`;

  useEffect(() => {
    vivo.current = true;
    const t = window.setTimeout(() => campo.current?.focus(), 0);
    return () => { vivo.current = false; window.clearTimeout(t); };
  }, []);

  const errorLocal = errorDeMotivo(motivo);
  const valido = errorLocal === null;
  const errorCampo = fallo?.tipo === 'campo' ? fallo.texto : tocado ? errorLocal : null;
  const final = fallo?.tipo === 'final' ? fallo : null;
  const n = motivo.length;

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setTocado(true);
    if (!valido || enVuelo) return;
    setEnVuelo(true);
    setFallo(null);
    iaConsumoApi.contenido(registroId, normalizarMotivo(motivo))
      .then((r) => { if (vivo.current) onContenido(r); })
      .catch((err) => {
        if (!vivo.current) return;
        const f = falloDeContenido(err);
        if (f.tipo === 'auditoria') { onAuditoria(); return; }
        setFallo(f);
        setEnVuelo(false);
      });
  };

  return (
    <FlitModal title="Ver contenido de la llamada" onClose={onCerrar} restoreFocusRef={restoreFocusRef} cierreBloqueado={enVuelo}>
      {final ? (
        <div className="flex flex-col gap-4" data-ia="motivo-final">
          <InlineAlert tono={final.tono}>{final.texto}</InlineAlert>
          <div className="flex justify-end">
            <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" onClick={onCerrar}>Cerrar</GradientButton>
          </div>
        </div>
      ) : (
        <form className="flex flex-col gap-4" noValidate onSubmit={enviar} data-ia="motivo">
          <p className="m-0 text-sm">
            El prompt y la respuesta pueden contener datos personales. Escribe por qué necesitas verlos: el motivo queda en
            la auditoría de accesos con tu usuario.
          </p>
          <div className="campo">
            <label htmlFor={id}>Motivo del acceso</label>
            <textarea ref={campo} id={id} className="control min-h-[5.5rem] resize-y py-2" rows={3} maxLength={IA_MOTIVO_MAX}
              value={motivo} disabled={enVuelo}
              aria-invalid={errorCampo ? true : undefined}
              aria-describedby={[idAyuda, idContador, errorCampo ? idError : ''].filter(Boolean).join(' ')}
              onChange={(e) => { setMotivo(e.target.value); if (fallo?.tipo === 'campo') setFallo(null); }}
              onBlur={() => { if (motivo.length > 0) setTocado(true); }} />
            <div className="flex flex-wrap items-start justify-between gap-2">
              <small id={idAyuda}>Entre 10 y 150 caracteres. Sin números de documento ni correos.</small>
              <small id={idContador} className="tabular-nums">{n}/{IA_MOTIVO_MAX}{n < 10 ? ' · mínimo 10' : ''}</small>
            </div>
            <p className="sr-only" role="status">{n >= IA_MOTIVO_MAX ? `Llegaste al máximo de ${IA_MOTIVO_MAX} caracteres.` : ''}</p>
            {errorCampo && (
              <p id={idError} role="alert" className="m-0 text-sm font-semibold" style={{ color: 'var(--flit-danger-ink)' }}>{errorCampo}</p>
            )}
          </div>
          {fallo?.tipo === 'reintento' && <InlineAlert tono="danger">{fallo.texto}</InlineAlert>}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <GradientButton type="button" variant="secondary" onClick={onCerrar} disabled={enVuelo}>Cancelar</GradientButton>
            <GradientButton type="submit" disabled={!valido || enVuelo} aria-busy={enVuelo || undefined}>
              {enVuelo ? 'Consultando…' : 'Ver contenido'}
            </GradientButton>
          </div>
        </form>
      )}
    </FlitModal>
  );
}
