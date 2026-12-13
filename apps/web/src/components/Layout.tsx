import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { RUTA_CONSOLA_LOGISTICA } from '@operaciones/shared-types';
import AppShell from './flit/AppShell';
import CommandPalette from './shell/CommandPalette';
import DrFlitMontaje from './shell/DrFlitMontaje';
import ErrorBoundary from './ErrorBoundary';
import { prefetchCoreRoutes } from '../lib/prefetchCoreRoutes';
import { useRefrescoPermisos } from '../lib/useRefrescoPermisos';

// Páginas con sub-rutas propias: navegar DENTRO de ellas no las remonta. La consola de Logística (Épica #15021) tiene
// una URL por etapa, y lo ya cargado y la regla 2 (la etapa que respondió 403 sale de la tira) tienen que sobrevivir al
// cambio de etapa. El resto de rutas, una clave por ruta, como siempre.
const PAGINAS_CON_SUBRUTAS = [RUTA_CONSOLA_LOGISTICA];
const claveDePagina = (pathname: string) =>
  PAGINAS_CON_SUBRUTAS.find((p) => pathname === p || pathname.startsWith(`${p}/`)) ?? pathname;

// Layout FLIT 2026 — AppShell sin sidebar (decisión PO 2026-06-12): topbar +
// FlitNavBar (dock flotante al pie) en desktop, drawer en mobile. El CommandPalette (⌘K)
// se CONSERVA como atajo de poder. La lógica de rutas/permisos no cambia.
export default function Layout() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const location = useLocation();
  // HU #12872 (AC7): páginas y funciones se refrescan al volver a la pestaña o al navegar.
  useRefrescoPermisos();

  // SPRINT-PERF-UX-NAV-2026: Layout solo monta dentro de ProtectedRoute (usuario
  // autenticado), así que prefetcheamos los chunks de rutas core en idle una vez.
  // Idempotente (guard de módulo) — no compite con el render inicial.
  useEffect(() => { prefetchCoreRoutes(); }, []);

  // Cmd+K / Ctrl+K abre paleta global. Bloquea binding del navegador.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => { setPaletteOpen(false); }, [location.pathname]);

  // Scroll restoration suave al cambiar de ruta. Skip si hay hash/query.
  useEffect(() => {
    if (location.hash || location.search) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  }, [location.pathname, location.hash, location.search]);

  return (
    <>
      <AppShell onOpenPalette={() => setPaletteOpen(true)}>
        <div
          key={claveDePagina(location.pathname)}
          data-vt="page-main"
          className="animate-in fade-in slide-in-from-bottom-2 duration-500 ease-out motion-reduce:animate-none"
        >
          {/* Keyed por página → un crash de página no tumba el shell y se recupera al navegar a otra. */}
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </div>
      </AppShell>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <DrFlitMontaje />
    </>
  );
}
