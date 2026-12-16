// SOLO MAQUETA (Épica #15021, B5U): copia de `apps/web/src/components/flit/FlitTopbar.tsx` con la campana propuesta
// entre el interruptor de tema y el menú de usuario. `vite.config.mts` la sirve en lugar de la barra real.
// Lo único nuevo es <Campana />; el resto es la barra de hoy, sin cambios.
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { startViewTransition } from '@/lib/viewTransitions';
import { useNavSections } from '@/components/shell/useNavSections';
import { Icono } from '@/components/flit/kit/Icono';
import Campana from './Campana';
import { ES_COMPANIA } from './mocks';

interface FlitTopbarProps {
  onOpenPalette: () => void;
  onOpenSidebar?: () => void;
  sidebarAbierto?: boolean;
  menuBotonRef?: RefObject<HTMLButtonElement>;
}

type MenuId = 'usuario' | 'avisos' | null;

function iniciales(nombre: string | undefined): string {
  const partes = (nombre ?? '').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '·';
  return (partes[0][0] + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

export default function FlitTopbar({ onOpenPalette, onOpenSidebar, sidebarAbierto = false, menuBotonRef }: FlitTopbarProps) {
  const { user, logout, hasFuncion } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const { visibleItems } = useNavSections();
  const navigate = useNavigate();
  const vista = new URLSearchParams(location.search).get('vista') ?? '';
  const [menu, setMenu] = useState<MenuId>(/^(campana|ruta-campana)/.test(vista) ? 'avisos' : null);
  const barraRef = useRef<HTMLElement>(null);

  const isMac = useMemo(() => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || ''), []);

  useEffect(() => {
    if (!menu) return undefined;
    const fuera = (e: MouseEvent) => { if (!barraRef.current?.contains(e.target as Node)) setMenu(null); };
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const boton = barraRef.current?.querySelector<HTMLButtonElement>(`[data-menu="${menu}"]`);
      setMenu(null);
      boton?.focus();
    };
    window.addEventListener('mousedown', fuera);
    window.addEventListener('keydown', tecla);
    return () => { window.removeEventListener('mousedown', fuera); window.removeEventListener('keydown', tecla); };
  }, [menu]);

  const alternar = (id: Exclude<MenuId, null>) => setMenu((m) => (m === id ? null : id));
  const puedeVerPerfil = hasFuncion('perfil.datos.ver');
  const puedeVerAyuda = visibleItems.some((it) => it.to === '/flito/ayuda');
  const oscuro = resolvedTheme === 'dark';
  const nombre = user?.name ?? 'Sesión';
  const rol = user?.rolNombre ?? user?.role ?? '—';

  const ir = (to: string) => { setMenu(null); startViewTransition(() => navigate(to)); };
  const salir = () => { setMenu(null); startViewTransition(() => navigate('/login')); logout(); };

  return (
    <header ref={barraRef} className="barra flit-app" role="banner" data-kit="barra">
      {onOpenSidebar && (
        <button ref={menuBotonRef} type="button" className="barra__menu" aria-label="Abrir menú de navegación"
          aria-expanded={sidebarAbierto} aria-controls={sidebarAbierto ? 'flit-menu-lateral' : undefined} aria-haspopup="dialog" onClick={onOpenSidebar}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22px" height="22px" focusable="false" className="kit-icono" aria-hidden="true" data-glifo="menu">
            <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      )}
      <Link className="barra__marca" to="/" aria-label="FLITO, ir al inicio">
        <img className="logo logo--claro" src="/kit/logo-claro.svg" alt="FLIT" />
        <img className="logo logo--oscuro" src="/kit/logo-oscuro.svg" alt="FLIT" />
        <span className="barra__producto">FLITO</span>
      </Link>
      <div className="barra__acciones">
        <button type="button" className="buscar" onClick={onOpenPalette} aria-label={`Buscar o ir a sección (${isMac ? 'Command' : 'Control'} K)`}>
          <Icono nombre="buscar" size={20} />
          <span>Buscar o ir a sección…</span>
          <kbd aria-hidden="true">{isMac ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>

        <button type="button" className="tema-kit" aria-pressed={oscuro} aria-label="Tema oscuro" data-tip="Preferencias de visualización"
          onClick={() => setTheme(oscuro ? 'light' : 'dark')} />

        {/* B5U: la campana. Solo para quien puede recibir avisos de logística (la compañía no). */}
        {!ES_COMPANIA && (
          <Campana abierto={menu === 'avisos'} onAlternar={() => alternar('avisos')} onCerrar={() => setMenu(null)} onIr={ir} />
        )}

        <MenuAncla abierto={menu === 'usuario'}
          boton={
            <button type="button" className="usuario" data-menu="usuario" aria-expanded={menu === 'usuario'} aria-controls={menu === 'usuario' ? 'flit-usuario-menu' : undefined}
              aria-haspopup="menu" aria-label={`Menú de usuario · ${user?.name ?? 'sesión'}`} onClick={() => alternar('usuario')}>
              <span className="usuario__avatar" aria-hidden="true">{iniciales(user?.name)}</span>
              <span className="usuario__texto"><strong className="max-w-[18ch] truncate">{nombre}</strong><small className="max-w-[22ch] truncate">{rol}</small></span>
              <span className="usuario__puntos" aria-hidden="true"><Icono nombre="puntos" /></span>
            </button>
          }>
          <div className="menu-flotante menu-usuario" id="flit-usuario-menu" role="menu" aria-label="Opciones de usuario">
            <div className="menu-usuario__cabeza">
              <span className="menu-usuario__avatar" aria-hidden="true">{iniciales(user?.name)}</span>
              <div><strong className="truncate">{user?.name ?? 'Sin nombre'}</strong><small>{rol}</small></div>
            </div>
            <ul>
              {puedeVerPerfil && (
                <li><button type="button" role="menuitem" className="menu-usuario__entrada" onClick={() => ir('/perfil')}>
                  <span className="kico" aria-hidden="true"><Icono nombre="persona" /></span><span><strong>Perfil</strong><small>Tus datos y preferencias</small></span>
                </button></li>
              )}
              {puedeVerAyuda && (
                <li><button type="button" role="menuitem" className="menu-usuario__entrada" onClick={() => ir('/flito/ayuda')}>
                  <span className="kico" aria-hidden="true"><Icono nombre="ayuda" /></span><span><strong>Ayuda</strong><small>Manual y preguntas frecuentes</small></span>
                </button></li>
              )}
            </ul>
            <div className="menu-usuario__pie">
              <button type="button" role="menuitem" className="btn sm secondary" data-variante="alerta" onClick={salir}>Cerrar sesión</button>
            </div>
          </div>
        </MenuAncla>
      </div>
    </header>
  );
}

function MenuAncla({ boton, abierto, children, clase = '' }: { boton: ReactNode; abierto: boolean; children: ReactNode; clase?: string }) {
  return (
    <div className={`menu-ancla ${clase}`}>
      {boton}
      {abierto && children}
    </div>
  );
}
