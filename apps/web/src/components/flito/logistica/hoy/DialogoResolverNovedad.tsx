// Épica #15021 (bloque 2, delta G5) — diálogo «Resolver la novedad» de un duplicado (spec UX §5.2). Tres respuestas
// [P4] (`RESOLUCIONES_POR_TIPO_NOVEDAD.duplicado`) y una nota opcional. Al cerrar sin guardar, el kit devuelve el foco a
// «Resolver…»; al guardar, `NovedadesRecogida` lo lleva a la fila siguiente. La nota tiene el tope del API
// (`MAX_MOTIVO_RECOGIDA`, el mismo de toda nota de la recogida).
import { useId, useRef, useState } from 'react';
import { MAX_MOTIVO_RECOGIDA, type NovedadRecogidaDto, type ResolucionManualNovedad } from '@operaciones/shared-types';
import FlitModal from '../../../flit/FlitModal';
import InlineAlert from '../../../flit/InlineAlert';
import { flitBtnPrimary, flitBtnSecondary, flitInp } from '../../../flit/flitPageKit';
import { Botonera, ROTULO, TINTA_1 } from './piezasHoy';
import { placaNovedad, preguntaDuplicado } from './novedades';

const OPCIONES: ReadonlyArray<{ valor: ResolucionManualNovedad; texto: string }> = [
  { valor: 'sin_accion', texto: 'Era la misma licencia, registrada dos veces: no hay nada que hacer' },
  { valor: 'descartado', texto: 'Era un papel repetido: se descartó' },
  { valor: 'devuelto', texto: 'El papel se devolvió al organismo o a la compañía' },
];

export default function DialogoResolverNovedad({ novedad, guardando, error, onCerrar, onConfirmar }: {
  novedad: NovedadRecogidaDto;
  guardando: boolean;
  /** Error que no es 409 (ese cierra el diálogo): se pinta dentro, sobre los botones. */
  error: boolean;
  onCerrar: () => void;
  onConfirmar: (resolucion: ResolucionManualNovedad, nota: string) => void;
}) {
  const id = useId();
  const [valor, setValor] = useState<ResolucionManualNovedad | null>(null);
  const [nota, setNota] = useState('');
  const [falta, setFalta] = useState(false);
  const primera = useRef<HTMLInputElement>(null);

  const confirmar = () => {
    if (!valor) { setFalta(true); primera.current?.focus(); return; }
    onConfirmar(valor, nota.trim());
  };

  return (
    <FlitModal antetitulo={`Duplicado · ${placaNovedad(novedad)}`} title="Resolver la novedad" onClose={onCerrar} cierreBloqueado={guardando}>
      <p className={`m-0 text-sm ${TINTA_1}`}>{preguntaDuplicado(novedad)}</p>
      <fieldset className="m-0 mt-3 space-y-1 border-0 p-0" aria-describedby={falta && !valor ? `${id}-falta` : undefined}>
        <legend className="sr-only">Qué pasó con el papel</legend>
        {OPCIONES.map((o, i) => (
          <label key={o.valor}
            className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-[9px] px-3 py-2 text-sm transition-colors hover:bg-[var(--kit-hover)] ${TINTA_1}`}>
            <input ref={i === 0 ? primera : undefined} type="radio" name={`${id}-resolucion`} value={o.valor} checked={valor === o.valor}
              disabled={guardando} className="flit-focus mt-0.5 h-4 w-4 flex-none accent-[var(--color-action)]"
              onChange={() => { setValor(o.valor); setFalta(false); }} />
            <span>{o.texto}</span>
          </label>
        ))}
      </fieldset>
      {falta && !valor && (
        <p id={`${id}-falta`} role="alert" className="mb-0 mt-2 text-sm text-[color:var(--flit-danger-ink)]">Elija qué pasó con el papel.</p>
      )}
      <div className="mt-4">
        <label htmlFor={`${id}-nota`} className={ROTULO}>Nota (opcional)</label>
        <textarea id={`${id}-nota`} className={flitInp} rows={2} maxLength={MAX_MOTIVO_RECOGIDA} value={nota}
          disabled={guardando} onChange={(e) => setNota(e.target.value)} />
      </div>
      {error && (
        <div className="mt-4">
          <InlineAlert tono="danger"><p className="m-0">No se pudo guardar. Inténtelo de nuevo.</p></InlineAlert>
        </div>
      )}
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={guardando} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={guardando} aria-busy={guardando || undefined}
          onClick={confirmar}>
          {guardando ? 'Guardando…' : 'Marcar como resuelta'}
        </button>
      </Botonera>
    </FlitModal>
  );
}
