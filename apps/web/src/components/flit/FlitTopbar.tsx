import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../lib/theme';
import { startViewTransition } from '../../lib/viewTransitions';
import { useNavSections } from '../shell/useNavSections';
import { Icono } from './kit/Icono';
import FlitModal from './FlitModal';
import { flitBtnDanger, flitBtnSecondary } from './flitPageKit';

/**
 * Barra superior del UI Kit 2026 (`header.barra` de index.html de la propuesta-2; SuiteShell de flit develop):
 * marca por tema + «FLITO» · buscador «Buscar o ir a sección» (Ctrl K) · interruptor de tema del kit ·
 * usuario (nombre, avatar con aro turquesa, puntos y menú: perfil, ayuda, contraseña y salir).
 * Solo presentación: la sesión, el perfil y la salida son los de siempre. Administración vive en el dock, como
 * sección del menú (SECTION_ORDER), no aquí. Por debajo de 1024 px (sin dock) el ☰ abre el menú lateral.
 */
interface FlitTopbarProps {
  onOpenPalette: () => void;
  /** Abre el menú lateral (<1024 px, donde no hay dock). Sin él no se pinta el ☰. */
  onOpenSidebar?: () => void;
  /** Estado del menú lateral, para `aria-expanded` del ☰. */
  sidebarAbierto?: boolean;
  /** Ref del ☰: el menú lateral devuelve el foco aquí al cerrarse. */
  menuBotonRef?: RefObject<HTMLButtonElement>;
}

type MenuId = 'usuario' | 'avisos' | null;

// Épica #15021, bloque 5 (§9.2 del delta): la campana va perezosa y solo se monta para quien puede recibir avisos de
// logística (spec §9.1; la compañía no) o de tickets de soporte (Épica #15202). Así no toca el entry de /login ni engorda la barra de quien no la ve.
const CampanaAvisos = lazy(() => import('./CampanaAvisos'));
const FUNCIONES_CAMPANA = ['logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.asignar', 'logistica.ruta.ver', 'tickets.consola.ver'];

function iniciales(nombre: string | undefined): string {
  const partes = (nombre ?? '').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '·';
  return (partes[0][0] + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

export default function FlitTopbar({ onOpenPalette, onOpenSidebar, sidebarAbierto = false, menuBotonRef }: FlitTopbarProps) {
  const { user, logout, hasFuncion, tipoEnlace } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const { visibleItems } = useNavSections();
  const navigate = useNavigate();
  const [menu, setMenu] = useState<MenuId>(null);
  const barraRef = useRef<HTMLElement>(null);

  const isMac = useMemo(() => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || ''), []);

  // Un menú a la vez; se cierra al pulsar fuera o con Escape (y devuelve el foco a su botón).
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
  const verCampana = tipoEnlace !== 'compania' && FUNCIONES_CAMPANA.some((f) => hasFuncion(f));
  const nombre = user?.name ?? 'Sesión';
  // Rol · empresa: /auth/me no trae la empresa del usuario; se muestra el nombre de negocio del rol.
  const rol = user?.rolNombre ?? user?.role ?? '—';

  const ir = (to: string) => { setMenu(null); startViewTransition(() => navigate(to)); };
  const usuarioRef = useRef<HTMLButtonElement>(null);
  // PT6 (Épica #15021): los cambios de campo del mensajero que siguen sin enviar se borran al cerrar sesión; antes se avisa
  // con el conteo. Import dinámico: la cola no entra al chunk del shell.
  const [sinEnviar, setSinEnviar] = useState<number | null>(null);
  const cerrarSesion = () => { setSinEnviar(null); startViewTransition(() => navigate('/login')); logout(); };
  const salir = () => {
    setMenu(null);
    import('../../lib/offlineQueue')
      .then((m) => m.contarCambiosSinEnviar())
      .catch(() => 0)
      .then((n) => { if (n > 0) setSinEnviar(n); else cerrarSesion(); });
  };

  return (
    <header ref={barraRef} className="barra flit-app" role="banner" data-kit="barra">
      {/* ☰ solo <1024 px (el CSS del kit lo oculta desde lg, donde la navegación es el dock). */}
      {onOpenSidebar && (
        <button ref={menuBotonRef} type="button" className="barra__menu" aria-label="Abrir menú de navegación"
          aria-expanded={sidebarAbierto} aria-controls={sidebarAbierto ? 'flit-menu-lateral' : undefined} aria-haspopup="dialog" onClick={onOpenSidebar}>
          {/* El kit no trae glifo de menú («lista» es un portapapeles): tres rayas en línea, mismo trazo que «cerrar». */}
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

        {verCampana && (
          <Suspense fallback={null}>
            <CampanaAvisos abierto={menu === 'avisos'} onAlternar={() => alternar('avisos')} onCerrar={() => setMenu(null)} />
          </Suspense>
        )}

        <MenuAncla abierto={menu === 'usuario'}
          boton={
            <button ref={usuarioRef} type="button" className="usuario" data-menu="usuario" aria-expanded={menu === 'usuario'} aria-controls={menu === 'usuario' ? 'flit-usuario-menu' : undefined}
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
              {/* Cuenta. */}
              {puedeVerPerfil && (
                <li><button type="button" role="menuitem" className="menu-usuario__entrada" onClick={() => ir('/perfil')}>
                  <span className="kico" aria-hidden="true"><Icono nombre="persona" /></span><span><strong>Perfil</strong><small>Tus datos y preferencias</small></span>
                </button></li>
              )}
              {puedeVerPerfil && (
                <li><button type="button" role="menuitem" className="menu-usuario__entrada" onClick={() => ir('/perfil?accion=contrasena')}>
                  <span className="kico" aria-hidden="true"><Icono nombre="ojo" /></span><span><strong>Cambiar contraseña</strong><small>Actualiza tu clave de acceso</small></span>
                </button></li>
              )}
              {puedeVerAyuda && (
                <li><button type="button" role="menuitem" className="menu-usuario__entrada" onClick={() => ir('/flito/ayuda')}>
                  <span className="kico" aria-hidden="true"><Icono nombre="ayuda" /></span><span><strong>Ayuda</strong><small>Manual y preguntas frecuentes</small></span>
                </button></li>
              )}
            </ul>
            {/* Salir en naranja (ui-kit-2026.css pinta así el .btn del pie). */}
            <div className="menu-usuario__pie">
              <button type="button" role="menuitem" className="btn sm secondary" data-variante="alerta" onClick={salir}>Cerrar sesión</button>
            </div>
          </div>
        </MenuAncla>
      </div>
      {sinEnviar !== null && (
        <FlitModal title="¿Cerrar sesión?" onClose={() => setSinEnviar(null)} restoreFocusRef={usuarioRef}>
          <div className="space-y-4">
            <p className="mx-0 mt-0 text-base text-[color:var(--color-text-primary)]">
              {sinEnviar === 1 ? 'Tiene 1 cambio sin enviar. Si cierra sesión, se borra.' : `Tiene ${sinEnviar} cambios sin enviar. Si cierra sesión, se borran.`}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={flitBtnSecondary} onClick={() => setSinEnviar(null)}>Cancelar</button>
              <button type="button" className={flitBtnDanger} onClick={cerrarSesion}>Cerrar sesión</button>
            </div>
          </div>
        </FlitModal>
      )}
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
