// Bug #15217 — descartar un pendiente desde el menú de su fila: tres motivos rápidos u otro texto.
import { useId, useRef, useState, type FormEvent } from 'react';
import { CodigoErrorComprobante, type ComprobanteListaDto } from '@operaciones/shared-types';
import { ApiError } from '../../../lib/api';
import { MOTIVO_MAX, MOTIVO_MIN, descartarComprobante, errorComprobante } from '../../../lib/comprobantes';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import { FlitPillButton, flitInp } from '../../flit/flitPageKit';

const MOTIVOS_DESCARTE = ['Está repetido', 'No es de un trámite', 'No se puede leer'];

export function MotivosRapidos({ valor, onElegir }: { valor: string; onElegir: (m: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Motivos frecuentes">
      {MOTIVOS_DESCARTE.map((m) => <FlitPillButton key={m} active={valor === m} pressed={valor === m} onClick={() => onElegir(m)}>{m}</FlitPillButton>)}
    </div>
  );
}

export default function DialogoDescartar({ c, onCerrar, onDescartado, onYaResuelto }: {
  c: ComprobanteListaDto; onCerrar: () => void; onDescartado: () => void; onYaResuelto: () => void;
}) {
  const id = useId();
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const campoRef = useRef<HTMLInputElement>(null);
  const elegir = (m: string) => { setMotivo(m); setError(''); };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    if (motivo.trim().length < MOTIVO_MIN) { setError('Escribe el motivo del descarte (mínimo 5 caracteres).'); campoRef.current?.focus(); return; }
    setEnviando(true); setError('');
    try {
      await descartarComprobante(c.id, motivo.trim());
      onDescartado();
    } catch (x) {
      const codigo = errorComprobante(x)?.codigo;
      if (codigo === CodigoErrorComprobante.YA_RESUELTO || codigo === CodigoErrorComprobante.NO_ENCONTRADO) { onYaResuelto(); return; }
      setError(x instanceof ApiError && x.status === 403 ? 'Tu usuario no puede descartar comprobantes.' : 'No se pudo descartar. Vuelve a intentarlo.');
      setEnviando(false);
    }
  };

  return (
    <FlitModal title="Descartar comprobante" onClose={onCerrar} cierreBloqueado={enviando}>
      <form className="grid gap-5" noValidate onSubmit={enviar}>
        <p className="m-0 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
          <strong className="break-words" style={{ color: 'var(--color-text-primary)' }}>{c.archivo.nombre}</strong> saldrá de Pendientes y no se aplicará a ningún trámite. Lo encuentras en Descartados.
        </p>
        <div className="grid gap-2">
          <label htmlFor={`${id}-motivo`} className="block text-[0.8125rem] font-semibold" style={{ color: 'var(--color-text-primary)' }}>Motivo</label>
          <MotivosRapidos valor={motivo} onElegir={elegir} />
          <input id={`${id}-motivo`} ref={campoRef} className={flitInp} value={motivo} placeholder="O escribe otro" maxLength={MOTIVO_MAX} autoComplete="off"
            aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} onChange={(e) => elegir(e.target.value)} />
          {error && <p id={`${id}-error`} role="alert" className="m-0 text-xs text-[color:var(--kit-naranja-texto)]">{error}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <GradientButton type="button" variant="secondary" disabled={enviando} onClick={onCerrar}>Cancelar</GradientButton>
          <GradientButton type="submit" variant="alerta" disabled={enviando}>{enviando ? 'Descartando…' : 'Descartar'}</GradientButton>
        </div>
      </form>
    </FlitModal>
  );
}
