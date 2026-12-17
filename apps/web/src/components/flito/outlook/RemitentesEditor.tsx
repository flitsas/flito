// Épica #15147 — Lista de remitentes permitidos: chips removibles + «Agregar remitente o dominio». Presentacional:
// la página (o el modal del admin) es dueña del arreglo y de guardarlo. El valor tecleado NUNCA sale de aquí hacia un
// toast ni un log; los rechazos del servidor llegan como índices (`invalidos`) y solo se marca el chip.
import { useId, useState } from 'react';
import GradientButton from '../../flit/GradientButton';
import { flitInp } from '../../flit/flitPageKit';
import { Icono } from '../../flit/kit/Icono';
import { errorDePatron, normalizarPatron } from '../../../lib/outlook';

export default function RemitentesEditor({ patrones, onChange, invalidos = [], deshabilitado = false }: {
  patrones: string[];
  onChange: (patrones: string[]) => void;
  /** Índices que el servidor rechazó (400). */
  invalidos?: number[];
  deshabilitado?: boolean;
}) {
  const idCampo = useId();
  const idError = `${idCampo}-error`;
  const idAyuda = `${idCampo}-ayuda`;
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);

  const agregar = () => {
    const err = errorDePatron(texto, patrones);
    if (err) { setError(err); return; }
    onChange([...patrones, normalizarPatron(texto)]);
    setTexto(''); setError(null);
  };
  const quitar = (i: number) => onChange(patrones.filter((_, j) => j !== i));

  return (
    <div className="space-y-4">
      {patrones.length > 0 ? (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Remitentes permitidos">
          {patrones.map((p, i) => {
            const malo = invalidos.includes(i);
            return (
              <li key={p} data-invalido={malo || undefined}
                className="inline-flex max-w-full items-center gap-1 rounded-full border py-1 pl-3 pr-1 text-sm"
                style={{ borderColor: malo ? 'var(--kit-naranja)' : 'var(--color-border)', background: 'var(--color-surface-elevated)', color: 'var(--color-text-primary)' }}>
                <span className="min-w-0 break-all">{p}</span>
                {malo && <span className="sr-only"> (no es válido)</span>}
                <button type="button" disabled={deshabilitado} onClick={() => quitar(i)}
                  className="flit-focus inline-grid size-7 shrink-0 place-items-center rounded-full hover:bg-[var(--kit-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  aria-label={`Quitar remitente ${p}`}>
                  <Icono nombre="cerrar" size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div>
        <label htmlFor={idCampo} className="mb-1 block text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
          Agregar remitente o dominio
        </label>
        <div className="flex items-start gap-2">
          <input id={idCampo} type="text" inputMode="email" autoComplete="off" spellCheck={false} maxLength={254}
            className={`${flitInp} min-w-0 flex-1`} placeholder="ops@aseguradora.example"
            value={texto} disabled={deshabilitado}
            aria-invalid={error ? true : undefined} aria-describedby={error ? `${idError} ${idAyuda}` : idAyuda}
            onChange={(e) => { setTexto(e.target.value); if (error) setError(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregar(); } }} />
          <GradientButton type="button" variant="secondary" disabled={deshabilitado} onClick={agregar} className="shrink-0">Agregar</GradientButton>
        </div>
        <p id={idAyuda} className="m-0 mt-1 text-xs" style={{ color: 'var(--color-text-secondary)' }}>Un correo (ana@ejemplo.com) o un dominio completo (@ejemplo.com).</p>
        {error && <p id={idError} role="alert" className="m-0 mt-1 text-xs" style={{ color: 'var(--kit-rojo-texto)' }}>{error}</p>}
      </div>
    </div>
  );
}
