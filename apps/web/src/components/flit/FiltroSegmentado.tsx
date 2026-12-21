// FLITO kit — Filtro segmentado: un grupo de botones exclusivos para filtros rápidos de conjunto
// («Todas · X · Y»). Lo estrenó la fuente del trámite (HU #13071) y a él migró el de autogestión.
//
// El activo es tinta azul sobre velo (`--flit-pill-active-ink` sobre `--flit-bg-app`), el par que ya
// usan las pills y que tiene par oscuro. NO blanco sobre `--flit-blue-text`: en oscuro ese azul es
// claro y el contraste cae a ~1,8:1. La transición es solo del hover (lección de la HU #12997): el
// cambio de activo no se anima.

import { useDesbordeScroll } from './kit/useDesbordeScroll';

export interface OpcionSegmento<T extends string> {
  valor: T;
  etiqueta: string;
  /** Épica #15149: cuántos hay en esa opción. Se pinta en secundario tras la etiqueta y solo si es > 0. */
  cuenta?: number;
}

interface Props<T extends string> {
  opciones: ReadonlyArray<OpcionSegmento<T>>;
  valor: T;
  onCambio: (v: T) => void;
  /** Nombre accesible del grupo (p. ej. «Filtrar por fuente»). */
  ariaLabel: string;
  /** Rótulo visible delante del grupo; opcional. */
  rotulo?: string;
  /**
   * Épica #15149: en vez de la tira con scroll de <768 px, el grupo envuelve en varias filas y se ven
   * todas las opciones a la vez (mismo criterio que `envolver` de FlitPillGroup, Bug #15151). Para
   * barras donde el filtro es de pocas opciones y esconder alguna tras el borde confunde.
   */
  envolver?: boolean;
}

// Chips de filtro del UI Kit 2026 (`.chip--sm`): borde línea, activo borde azul + fondo hover + texto azul.
const CHIP = 'chip chip--sm h-10 min-h-0 whitespace-nowrap transition-colors';

export default function FiltroSegmentado<T extends string>({ opciones, valor, onCambio, ariaLabel, rotulo, envolver = false }: Props<T>) {
  const grupoRef = useDesbordeScroll<HTMLDivElement>();
  const etiquetaRotulo = rotulo && (
    <span className="mr-1 text-xs font-semibold text-[color:var(--color-text-tertiary)]" aria-hidden="true">
      {rotulo}
    </span>
  );
  const botones = opciones.map((o) => {
    const activa = o.valor === valor;
    return (
      <button key={o.valor || 'todas'} type="button" aria-pressed={activa} onClick={() => onCambio(o.valor)}
        className={CHIP}>
        {o.etiqueta}
        {o.cuenta !== undefined && o.cuenta > 0 && (
          <span className="ml-1.5 text-[0.6875rem] font-medium text-[color:var(--color-text-secondary)]">{` ${o.cuenta.toLocaleString('es-CO')}`}</span>
        )}
      </button>
    );
  });
  if (envolver) {
    // Sin `.kit-segmentado` ni `.kit-segmentado-caja`: no hay scroll ni máscara, y al envolver la fila ya
    // no aporta su ancho entero al min-content de los ancestros (solo el del chip más ancho).
    return (
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1" role="group" aria-label={ariaLabel}>
        {etiquetaRotulo}
        {botones}
      </div>
    );
  }
  return (
    <div className="kit-segmentado-caja flex min-w-0 flex-nowrap items-center gap-1">
      {etiquetaRotulo}
      {/* <768 px una sola fila con scroll táctil y desvanecido a la derecha mientras quede algo oculto
          (`.kit-segmentado` en kit-responsive.css); ≥768 px envuelve. Sin contenedor píldora: al
          envolver, un `rounded-full` quedaba como un óvalo deforme (V1). */}
      <div ref={grupoRef} className="kit-segmentado -m-0.5 flex min-w-0 flex-nowrap items-center gap-1 p-0.5 md:flex-wrap" role="group" aria-label={ariaLabel}>
        {botones}
      </div>
    </div>
  );
}
