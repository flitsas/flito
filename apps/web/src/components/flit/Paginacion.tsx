import { Icono } from './kit/Icono';

/**
 * Paginador del UI Kit 2026: texto gris, flechas del kit y página actual en círculo azul.
 * Modo cursor (`total` y `totalPaginas` omitidos): solo anterior/siguiente, con `hayAnterior`/`haySiguiente`.
 */
export default function Paginacion({
  total, page, totalPaginas, onPrev, onNext, sustantivo = 'registros', singular, hayAnterior, haySiguiente, porPagina,
}: {
  total?: number; page: number; totalPaginas?: number;
  onPrev: () => void; onNext: () => void;
  sustantivo?: string;
  singular?: string;
  hayAnterior?: boolean;
  haySiguiente?: boolean;
  /** Épica #15149: con el tamaño de página, el texto dice el rango visible («Mostrando 26–50 de 61 PDF»). */
  porPagina?: number;
}) {
  const cursor = total === undefined || totalPaginas === undefined;
  const puedeAtras = hayAnterior ?? page > 1;
  const puedeAdelante = haySiguiente ?? (!cursor && page < (totalPaginas ?? 1));
  return (
    <div className="kit-paginacion paginador" data-kit="paginacion">
      <span className="paginador__texto text-sm">
        {cursor ? (
          <>Página {page}</>
        ) : porPagina ? (
          <>
            Mostrando{' '}
            <strong className="text-[color:var(--color-text-primary)]">
              {`${((page - 1) * porPagina + 1).toLocaleString('es-CO')}–${Math.min(page * porPagina, total).toLocaleString('es-CO')}`}
            </strong>{' '}
            de {total.toLocaleString('es-CO')} {total === 1 && singular ? singular : sustantivo}
          </>
        ) : (
          <>
            <strong className="text-[color:var(--color-text-primary)]">{total.toLocaleString('es-CO')}</strong>{' '}
            {total === 1 && singular ? singular : sustantivo} · página {page} de {totalPaginas}
          </>
        )}
      </span>
      <div className="flex items-center gap-1">
        <button type="button" className="paginador__flecha grid h-9 w-9 place-items-center rounded-full transition-colors hover:bg-[var(--kit-hover)]" disabled={!puedeAtras} onClick={onPrev} aria-label="Página anterior">
          <Icono nombre="izquierda" size={18} />
        </button>
        <span className="paginador__num grid h-9 min-w-9 place-items-center rounded-full px-2 text-sm font-semibold" aria-current="page">{page}</span>
        <button type="button" className="paginador__flecha grid h-9 w-9 place-items-center rounded-full transition-colors hover:bg-[var(--kit-hover)]" disabled={!puedeAdelante} onClick={onNext} aria-label="Página siguiente">
          <Icono nombre="derecha" size={18} />
        </button>
      </div>
    </div>
  );
}
