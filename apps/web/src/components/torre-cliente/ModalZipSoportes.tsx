// Modal del ZIP de «Mis trámites» (Épica #14682, PR3; decisión Z1, UX §4 y §5).
//
// Tipos marcados por defecto: los que tiene al menos un trámite seleccionado; los de conteo 0 van deshabilitados.
// Conteos en cliente sobre la selección completa. Un pedido a la vez; «Cancelar» (o cerrar) aborta el pedido en curso.
// El ZIP lleva un archivo por soporte en una carpeta por trámite (incluye factura de venta y recibo de caja). Las cifras
// de las cabeceras suben a la página (`alListo`), que muestra el aviso persistente si faltó algo.
// Errores dentro del modal (`InlineAlert`), con el copy de `mensajeErrorZipTorreCliente`; el 404 lo resuelve la página.
// Reintentar = volver a tocar «Descargar ZIP» (los no reintentables piden cambiar tipos o selección antes).
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { TipoZipTorreCliente, TramiteTorreCliente } from '@operaciones/shared-types';
import FlitModal from '../flit/FlitModal';
import InlineAlert from '../flit/InlineAlert';
import GradientButton, { claseBoton } from '../flit/GradientButton';
import { Icono } from '../flit/kit/Icono';
import { descargarZipTorreCliente, mensajeErrorZipTorreCliente, type ResultadoZipTorreCliente } from '../../lib/torreClientePublica';
import { fmt } from './piezas';
import { OPCIONES_ZIP, conteosZip, plural } from './soportesTorreCliente';

export default function ModalZipSoportes({ token, seleccion, volverA, alCerrar, alListo, alEnlaceNoValido }: {
  token: string;
  seleccion: readonly TramiteTorreCliente[];
  volverA: RefObject<HTMLElement | null>;
  alCerrar: () => void;
  /** Termina la descarga: cuántos trámites se pidieron y las cifras de las cabeceras (la página arma el aviso). */
  alListo: (n: number, resultado: ResultadoZipTorreCliente) => void;
  alEnlaceNoValido: () => void;
}) {
  const n = seleccion.length;
  const conteos = useMemo(() => conteosZip(seleccion), [seleccion]);
  const [marcados, setMarcados] = useState<ReadonlySet<TipoZipTorreCliente>>(
    () => new Set(OPCIONES_ZIP.filter((o) => conteos[o.tipo] > 0).map((o) => o.tipo)),
  );
  const [preparando, setPreparando] = useState(false);
  const [validacion, setValidacion] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ctrlRef = useRef<AbortController | null>(null);

  useEffect(() => () => ctrlRef.current?.abort(), []);

  const cerrar = () => { ctrlRef.current?.abort(); alCerrar(); };
  const alternar = (t: TipoZipTorreCliente) => {
    setValidacion(false);
    setError(null);
    setMarcados((m) => { const s = new Set(m); if (s.has(t)) s.delete(t); else s.add(t); return s; });
  };

  const descargar = async () => {
    if (preparando) return;
    if (marcados.size === 0) { setValidacion(true); return; }
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setError(null);
    setPreparando(true);
    try {
      // Orden estable de `tipos` (el del modal), sin depender del orden en que se marcaron.
      const tipos = OPCIONES_ZIP.map((o) => o.tipo).filter((t) => marcados.has(t));
      const resultado = await descargarZipTorreCliente({ token, tramiteIds: seleccion.map((f) => f.id), tipos }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      alListo(n, resultado);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      const m = mensajeErrorZipTorreCliente(e);
      if (!m) return;
      if (m.tipo === 'enlace_no_valido') { alEnlaceNoValido(); return; }
      setError(m.mensaje);
    } finally {
      if (ctrlRef.current === ctrl) { ctrlRef.current = null; setPreparando(false); }
    }
  };

  return (
    <FlitModal title="Descargar soportes en ZIP" antetitulo="Mis trámites" onClose={cerrar} restoreFocusRef={volverA}>
      <div className="flex flex-col gap-4" data-testid="modal-zip-soportes">
        <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
          <strong className="text-[color:var(--color-text-primary)]">{plural(n, 'trámite seleccionado', 'trámites seleccionados')}.</strong>{' '}
          Recibirá un ZIP con un archivo por soporte, en una carpeta por trámite, con los tipos que marque.
        </p>
        <fieldset className="m-0 flex flex-col gap-1 rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 pb-3 pt-1" disabled={preparando}
          aria-describedby={validacion ? 'zip-validacion' : undefined}>
          <legend className="px-1 text-xs font-semibold text-[color:var(--color-text-secondary)]">Qué soportes incluir</legend>
          {OPCIONES_ZIP.map((o) => {
            const k = conteos[o.tipo];
            const id = `zip-${o.tipo}`;
            return (
              <div key={o.tipo} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4">
                <label htmlFor={id} className={`inline-flex min-h-11 items-center gap-2.5 text-sm ${k === 0 ? 'text-[color:var(--color-text-tertiary)]' : 'cursor-pointer text-[color:var(--color-text-primary)]'}`}>
                  <input id={id} type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)]" disabled={k === 0} checked={marcados.has(o.tipo)}
                    aria-describedby={`${id}-conteo`} onChange={() => alternar(o.tipo)} />
                  {o.etiqueta}
                </label>
                <span id={`${id}-conteo`} className="max-w-[11rem] text-right text-xs text-[color:var(--color-text-tertiary)]">
                  {k === 0 ? 'Ninguno de los seleccionados lo tiene' : `en ${fmt(k)} de los ${fmt(n)}`}
                </span>
              </div>
            );
          })}
        </fieldset>
        {validacion && <p id="zip-validacion" role="alert" className="m-0 text-xs text-[color:var(--flit-danger-ink)]">Marque al menos un tipo de soporte.</p>}
        <div aria-live="polite">
          {error && <InlineAlert tono="danger">{error}</InlineAlert>}
        </div>
        {preparando && (
          <p className="m-0 text-sm text-[color:var(--color-text-secondary)]" role="status">Puede tardar hasta un minuto si son muchos trámites. No cierre esta página.</p>
        )}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" className={claseBoton('secondary', 'md', 'w-full sm:w-auto')} onClick={cerrar}>Cancelar</button>
          <GradientButton type="button" className="w-full sm:w-auto" ocupado={preparando} onClick={() => { void descargar(); }}
            data-testid="zip-descargar">
            {!preparando && <Icono nombre="nube-bajar" size={18} />}
            {preparando ? 'Preparando ZIP…' : 'Descargar ZIP'}
          </GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
