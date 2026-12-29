// Épica #15149 (UX slim §3.3, decisión 11) — Bloque «Subcarpetas»: teselas para bajar de nivel, ENCIMA de la tabla de PDF
// (navegar y procesar no se mezclan). Orden: modificación más reciente primero. Se ven 9 (escritorio) / 6 (teléfono) y
// «Ver las N subcarpetas» despliega el resto. Solo la excepción lleva marca: el chip «Excluida».
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DriveCarpetaDto } from '@operaciones/shared-types';
import GradientButton from '../../flit/GradientButton';
import StatusChip from '../../flit/StatusChip';
import { Icono } from '../../flit/kit/Icono';
import { NIVELES_AUTOMATICO, ordenarSubcarpetas } from '../../../lib/drivesSecretarias';

const VISIBLES_ESCRITORIO = 9;
const VISIBLES_MOVIL = 6;
const secundario = { color: 'var(--color-text-secondary)' } as const;

export default function BloqueSubcarpetas({ subcarpetas, profundidadActual, deshabilitado, enfocarId, onAbrir, onFocoResuelto }: {
  subcarpetas: DriveCarpetaDto[];
  /** Profundidad de la carpeta que se está viendo (0 = raíz). */
  profundidadActual: number;
  /** Mientras se procesa un lote no se cambia de carpeta. */
  deshabilitado: boolean;
  /** Al subir de nivel, el foco vuelve a la tesela de la carpeta de la que se viene. */
  enfocarId: string | null;
  onAbrir: (c: DriveCarpetaDto) => void;
  /** `true` si encontró la tesela y le dio el foco; `false` si no está (el foco va entonces a las migas). */
  onFocoResuelto: (enfocada: boolean) => void;
}) {
  const [todas, setTodas] = useState(false);
  const rejillaRef = useRef<HTMLUListElement>(null);
  const orden = useMemo(() => ordenarSubcarpetas(subcarpetas), [subcarpetas]);
  const n = orden.length;

  useEffect(() => {
    if (!enfocarId) return;
    const el = [...(rejillaRef.current?.querySelectorAll<HTMLButtonElement>('button[data-carpeta-id]') ?? [])]
      .find((b) => b.dataset.carpetaId === enfocarId);
    if (!el) { onFocoResuelto(false); return; }
    // Está tras «Ver las N»: se despliega y el efecto vuelve a correr con la tesela ya visible.
    if (el.offsetParent === null && !todas) { setTodas(true); return; }
    el.focus();
    onFocoResuelto(true);
  }, [enfocarId, todas, onFocoResuelto]);

  if (n === 0) return null;

  const claseOculta = (i: number): string => {
    if (todas) return '';
    if (i >= VISIBLES_ESCRITORIO) return 'hidden';
    if (i >= VISIBLES_MOVIL) return 'max-sm:hidden';
    return '';
  };
  // El botón solo existe donde hay algo oculto: con 7–9 subcarpetas, solo en el teléfono.
  const claseVerMas = n > VISIBLES_ESCRITORIO ? '' : 'sm:hidden';

  return (
    <div className="space-y-2" data-testid="bloque-subcarpetas">
      <h4 className="m-0 text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}>Subcarpetas ({n})</h4>
      {profundidadActual === NIVELES_AUTOMATICO && (
        <p className="m-0 text-xs" style={secundario}>El automático no llega a estas subcarpetas: sus PDF se procesan a mano.</p>
      )}
      <ul ref={rejillaRef} className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {orden.map((c, i) => (
          <li key={c.id} className={`min-w-0 ${claseOculta(i)}`}>
            <button type="button" data-carpeta-id={c.id} disabled={deshabilitado} onClick={() => onAbrir(c)}
              aria-label={`Abrir la carpeta ${c.nombre}${c.excluida ? ', excluida del automático' : ''}`}
              className="flit-focus flex h-11 w-full min-w-0 items-center gap-2 rounded-[9px] border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] px-3 text-left text-sm font-semibold text-[color:var(--color-text-primary)] transition-colors hover:bg-[var(--flit-bg-hover)] disabled:cursor-not-allowed disabled:opacity-60">
              <span className="shrink-0 text-[color:var(--kit-azul)]"><Icono nombre="carpeta" size={18} /></span>
              <span className="min-w-0 flex-1 truncate">{c.nombre}</span>
              {c.excluida && <StatusChip tone="draft">Excluida</StatusChip>}
              <span aria-hidden="true" className="shrink-0" style={secundario}>›</span>
            </button>
          </li>
        ))}
      </ul>
      {n > VISIBLES_MOVIL && (
        <div className={todas ? (n > VISIBLES_ESCRITORIO ? '' : 'sm:hidden') : claseVerMas}>
          <GradientButton variant="ghost" size="sm" aria-expanded={todas} onClick={() => setTodas((t) => !t)}>
            {todas ? 'Ver menos' : `Ver las ${n} subcarpetas`}
          </GradientButton>
        </div>
      )}
    </div>
  );
}
