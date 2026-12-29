// Confirmación del «Procesar todo» (Épica #15156): todos los pendientes o desde una fecha, con el
// conteo que da el servidor antes de arrancar.

import { useCallback, useEffect, useState, type RefObject } from 'react';
import toast from 'react-hot-toast';
import { ApiError, api } from '../../../lib/api';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { URL_DRIVE, archivosTexto, hoyBogota, type EstadoLote } from './tipos';

export default function ModalProcesarTodo({ desdeInicial = '', onClose, onIniciado, onYaEnCurso, restoreFocusRef }: {
  desdeInicial?: string;
  onClose: () => void;
  onIniciado: (lote: EstadoLote, desde: string) => void;
  onYaEnCurso: () => void;
  restoreFocusRef: RefObject<HTMLElement | null>;
}) {
  const [porFecha, setPorFecha] = useState(desdeInicial !== '');
  const [fecha, setFecha] = useState(desdeInicial);
  const [n, setN] = useState<number | null>(null);
  const [errorConteo, setErrorConteo] = useState(false);
  const [vez, setVez] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [errorInicio, setErrorInicio] = useState<string | null>(null);
  const desde = porFecha ? fecha : '';
  const sinFecha = porFecha && !fecha;

  useEffect(() => {
    let vivo = true;
    setN(null); setErrorConteo(false); setErrorInicio(null);
    if (sinFecha) return;
    api.get<{ total: number }>(`${URL_DRIVE}/lote/previa${desde ? `?desde=${desde}` : ''}`)
      .then((r) => { if (vivo) setN(r.total); })
      .catch(() => { if (vivo) setErrorConteo(true); });
    return () => { vivo = false; };
  }, [desde, sinFecha, vez]);

  const iniciar = useCallback(async () => {
    setEnviando(true); setErrorInicio(null);
    try {
      const lote = await api.post<EstadoLote>(`${URL_DRIVE}/lote`, desde ? { desde } : {});
      onIniciado(lote, desde);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 409) {
        toast.error('Ya hay un proceso en curso.');
        onYaEnCurso();
        return;
      }
      setErrorInicio(status === 429
        ? 'Espera un momento antes de volver a intentarlo.'
        : 'No se pudo iniciar el proceso. Inténtalo de nuevo.');
      setEnviando(false);
    }
  }, [desde, onIniciado, onYaEnCurso]);

  const mensaje = sinFecha
    ? 'Elige una fecha para ver cuántos archivos son.'
    : errorConteo ? null
      : n === null ? 'Contando los archivos…'
        : n === 0 ? (porFecha ? 'No hay pendientes desde esa fecha. Elige una anterior.' : 'No hay pendientes.')
          : null;

  return (
    <FlitModal title="Procesar todo" onClose={onClose} restoreFocusRef={restoreFocusRef} cierreBloqueado={enviando}>
      <fieldset className="campo">
        <legend className="mb-2 text-sm font-semibold">Qué consolidados pendientes</legend>
        <label className="flex min-h-9 cursor-pointer items-center gap-2 !font-normal">
          <input type="radio" name="alcance-lote" checked={!porFecha} disabled={enviando} onChange={() => setPorFecha(false)} /> Todos los pendientes
        </label>
        <label className="flex min-h-9 cursor-pointer items-center gap-2 !font-normal">
          <input type="radio" name="alcance-lote" checked={porFecha} disabled={enviando} onChange={() => setPorFecha(true)} /> Desde una fecha
        </label>
      </fieldset>
      {porFecha && (
        <div className="campo mt-3">
          <label htmlFor="lote-desde">Consolidados desde</label>
          <input id="lote-desde" type="date" className="control" max={hoyBogota()} value={fecha} disabled={enviando}
            onChange={(e) => setFecha(e.target.value)} />
        </div>
      )}
      <div className="mt-4" aria-live="polite">
        {mensaje && <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">{mensaje}</p>}
        {n !== null && n > 0 && <InlineAlert tono="warn" titulo={`Se ${n === 1 ? 'va' : 'van'} a procesar ${archivosTexto(n)}.`} vivo={false} />}
      </div>
      {errorConteo && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          <span>No pudimos contar los archivos.</span>
          <GradientButton variant="secondary" size="sm" onClick={() => setVez((v) => v + 1)}>Reintentar</GradientButton>
        </div>
      )}
      {errorInicio && <p role="alert" className="m-0 mt-3 text-sm text-[color:var(--kit-rojo-texto)]">{errorInicio}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <GradientButton variant="secondary" disabled={enviando} onClick={onClose}>Cancelar</GradientButton>
        <GradientButton ocupado={enviando} disabled={!n} onClick={iniciar}>
          {n ? `Procesar ${archivosTexto(n)}` : 'Procesar'}
        </GradientButton>
      </div>
    </FlitModal>
  );
}
