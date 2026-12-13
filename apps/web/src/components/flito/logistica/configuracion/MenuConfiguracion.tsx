// Botón y menú «Configuración» de la cabecera de Logística (Épica #15021, bloque 5; spec §6.3, D-B5-5).
// El panel es el `.menu-flotante.menu-usuario` del kit, con las entradas del menú de usuario (`kico`, `strong`, `small`).
// Va en un portal a <body> con `position: fixed`, como `MenuFila`: `.page-header` recorta lo que sobresale.
// Teclado (patrón «menu button» de WAI-ARIA, el mismo de `MenuFila`): Enter, Espacio o ↓ abren con el foco en la primera
// entrada y ↑ en la última; ↑/↓ circulares, Inicio/Fin; Esc cierra y devuelve el foco al botón; Tab cierra; clic fuera
// cierra; elegir cierra.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import GradientButton from '../../../flit/GradientButton';
import { Icono } from '../../../flit/kit/Icono';
import type { EntradaConfiguracion } from './entradasConfiguracion';

const MARGEN = 8;

export default function MenuConfiguracion({ entradas, onElegir }: {
  entradas: readonly EntradaConfiguracion[];
  onElegir: (id: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const refBoton = useRef<HTMLButtonElement>(null);
  const refPanel = useRef<HTMLDivElement>(null);
  const refItems = useRef<(HTMLButtonElement | null)[]>([]);
  const idPanel = useId();

  const cerrar = (devolverFoco: boolean) => {
    setAbierto(false);
    setPos(null);
    if (devolverFoco) refBoton.current?.focus();
  };
  const abrir = (indice: number) => { setActivo(indice); setAbierto(true); };

  // Alineado al borde derecho del botón, debajo; nunca fuera del viewport (a 375 el botón ocupa el ancho).
  useLayoutEffect(() => {
    if (!abierto) return undefined;
    const colocar = () => {
      const b = refBoton.current?.getBoundingClientRect();
      const ancho = refPanel.current?.offsetWidth ?? 304;
      if (!b) return;
      setPos({ top: b.bottom + MARGEN, left: Math.max(MARGEN, Math.min(b.right - ancho, window.innerWidth - ancho - MARGEN)) });
    };
    colocar();
    window.addEventListener('resize', colocar);
    window.addEventListener('scroll', colocar, true);
    return () => { window.removeEventListener('resize', colocar); window.removeEventListener('scroll', colocar, true); };
  }, [abierto]);

  // Foco itinerante: la entrada activa recibe el foco real (cuando el panel ya está colocado).
  useEffect(() => { if (abierto && pos) refItems.current[activo]?.focus(); }, [abierto, pos, activo]);

  // Clic fuera cierra, sin robar el foco a lo que se pulsó.
  useEffect(() => {
    if (!abierto) return undefined;
    const alPulsar = (e: MouseEvent) => {
      const t = e.target as Node;
      if (refPanel.current?.contains(t) || refBoton.current?.contains(t)) return;
      setAbierto(false); setPos(null);
    };
    document.addEventListener('mousedown', alPulsar);
    return () => document.removeEventListener('mousedown', alPulsar);
  }, [abierto]);

  if (entradas.length === 0) return null;

  const elegir = (e: EntradaConfiguracion) => { cerrar(true); onElegir(e.id); };

  const teclaBoton = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (abierto) cerrar(true); else abrir(0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      abrir(entradas.length - 1);
    }
  };
  const teclaPanel = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = entradas.length;
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); setActivo((i) => (i + 1) % n); break;
      case 'ArrowUp': e.preventDefault(); setActivo((i) => (i - 1 + n) % n); break;
      case 'Home': e.preventDefault(); setActivo(0); break;
      case 'End': e.preventDefault(); setActivo(n - 1); break;
      case 'Escape': e.preventDefault(); e.stopPropagation(); cerrar(true); break;
      case 'Tab': cerrar(false); refBoton.current?.focus(); break;
      default: break;
    }
  };

  return (
    <div className="menu-ancla">
      <GradientButton ref={refBoton} type="button" variant="secondary" size="sm" aria-haspopup="menu" aria-expanded={abierto}
        aria-controls={abierto ? idPanel : undefined} data-testid="configuracion-logistica"
        onClick={() => (abierto ? cerrar(true) : abrir(0))} onKeyDown={teclaBoton}>
        <Icono nombre="ajustes" size={16} /> Configuración <Icono nombre="abajo" size={14} />
      </GradientButton>
      {abierto && createPortal(
        <div ref={refPanel} id={idPanel} role="menu" aria-label="Configuración de Logística" onKeyDown={teclaPanel}
          className="menu-flotante menu-usuario fixed! z-[55] w-[min(19rem,calc(100vw-1rem))]"
          // Hasta medir, invisible: así no parpadea en (0,0).
          style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, right: 'auto', visibility: pos ? 'visible' : 'hidden' }}>
          {/* `role="none"`: la lista solo da el aspecto del menú de usuario; para el lector, el menú tiene entradas. */}
          <ul role="none">
            {entradas.map((o, i) => (
              <li key={o.id} role="none">
                <button ref={(el) => { refItems.current[i] = el; }} type="button" role="menuitem" tabIndex={-1}
                  aria-labelledby={`${idPanel}-${o.id}`} aria-describedby={`${idPanel}-${o.id}-detalle`}
                  className={`menu-usuario__entrada focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--kit-azul)]${i === activo ? ' bg-[var(--kit-hover)]!' : ''}`}
                  onMouseEnter={() => setActivo(i)} onClick={() => elegir(o)}>
                  <span className="kico" aria-hidden="true"><Icono nombre={o.icono} /></span>
                  <span><strong id={`${idPanel}-${o.id}`}>{o.nombre}</strong><small id={`${idPanel}-${o.id}-detalle`}>{o.detalle}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  );
}
