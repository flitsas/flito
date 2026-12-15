import { NavLink, useLocation } from 'react-router-dom';
import { useEffect, type ReactNode } from 'react';
import { useDesbordeScroll } from './kit/useDesbordeScroll';

/**
 * Pestañas del UI Kit 2026 (`.pestanas`): línea inferior gris 2 px, mayúscula 14 bold; activa azul con 3 px.
 * Se desliza en horizontal en teléfono. Dos modos: enlaces (`to`) o pestañas en página (`onElegir`, role tablist).
 */
/**
 * `nombre`: nombre accesible explícito cuando la etiqueta lleva un contador visual (p. ej. «LT pendientes, 3»).
 * `end` (modo enlace, `true` por defecto): con `false` la pestaña sigue activa en sus sub-rutas
 * (Épica #15021: «Hoy» sigue marcada en `/hoy/licencias-pendientes`).
 */
export interface Pestana { id: string; etiqueta: ReactNode; to?: string; cuenta?: number; nombre?: string; end?: boolean }

/** La activa entra a la vista de la tira deslizable, solo en horizontal: la página no se mueve (spec 15021 §4.3). */
function activaALaVista(tira: HTMLElement | null) {
  const activa = tira?.querySelector<HTMLElement>('[aria-current="page"], [aria-selected="true"]');
  if (!tira || !activa) return;
  const t = tira.getBoundingClientRect();
  const a = activa.getBoundingClientRect();
  if (a.left < t.left) tira.scrollLeft -= t.left - a.left;
  else if (a.right > t.right) tira.scrollLeft += a.right - t.right;
}

export default function Pestanas({ pestanas, activa, onElegir, etiqueta }: {
  pestanas: Pestana[]; activa?: string; onElegir?: (id: string) => void; etiqueta: string;
}) {
  // Pista de desborde (V6): `data-desborda` mientras queden pestañas ocultas a la derecha.
  const tiraRef = useDesbordeScroll<HTMLDivElement>();
  const { pathname } = useLocation();
  useEffect(() => { activaALaVista(tiraRef.current); }, [pathname, activa, tiraRef]);
  if (!onElegir) {
    return (
      <nav ref={tiraRef} aria-label={etiqueta} className="kit-pestanas" data-kit="pestanas">
        {pestanas.map((p) => (
          <NavLink key={p.id} to={p.to ?? '#'} end={p.end ?? true} className="kit-pestana" aria-label={p.nombre}>
            {p.etiqueta}{p.cuenta !== undefined && <span className="acordeon__cuenta !h-6 !min-w-6 text-xs">{p.cuenta}</span>}
          </NavLink>
        ))}
      </nav>
    );
  }
  return (
    <div ref={tiraRef} role="tablist" aria-label={etiqueta} className="kit-pestanas" data-kit="pestanas">
      {pestanas.map((p) => (
        <button key={p.id} type="button" role="tab" aria-selected={p.id === activa} aria-label={p.nombre} className="kit-pestana" onClick={() => onElegir(p.id)}>
          {p.etiqueta}{p.cuenta !== undefined && <span className="acordeon__cuenta !h-6 !min-w-6 text-xs">{p.cuenta}</span>}
        </button>
      ))}
    </div>
  );
}
