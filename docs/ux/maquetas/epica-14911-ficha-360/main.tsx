// Entrada de la maqueta descartable v4 (Épica #14911). Shell REAL (AppShell: FlitTopbar + FlitNavBar/FlitSidebar),
// ThemeProvider real, auth sustituido por `authStub.tsx` (vite.config.mts) y `fetch` interceptado: sin API ni login.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import './maqueta.css';
import { ThemeProvider } from '@/lib/theme';
import AppShell from '@/components/flit/AppShell';
import { NAV_ITEMS } from '@/components/shell/navItems';
import FichaCliente360, { type Vista } from './FichaCliente360';
import { detalleFicticio } from './mocks';

// Ítem nuevo «Operaciones › Cliente 360» (PageSlug nuevo en el diseño). La maqueta lo cuelga del permiso de una
// página que ya existe para que el filtrado real del menú lo deje pasar.
const iEnvios = NAV_ITEMS.findIndex((it) => it.to === '/flito/envios/config');
NAV_ITEMS.splice(iEnvios + 1, 0, { page: 'clients', to: '/flito/clientes-360', label: 'Cliente 360', section: 'operaciones' });

// Sin API: el PanelDetalle real pide `POST /api/public/torre-cliente/detalle`; la maqueta responde con datos ficticios.
const fetchReal = window.fetch.bind(window);
window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
  if (url.includes('/api/public/torre-cliente/detalle') && !url.includes('exportar')) {
    await new Promise((r) => setTimeout(r, 400));
    const cuerpo = JSON.parse(String(init?.body ?? '{}'));
    return new Response(JSON.stringify(detalleFicticio(cuerpo)), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.includes('/api/')) return new Response('{}', { status: 503 });
  return fetchReal(entrada, init);
};

const VISTAS: Vista[] = [
  'lleno', 'hija', 'al-dia', 'independiente-vacio', 'combobox', 'cargando', 'error-seccion', 'error-lista',
  'sin-clientes', 'sin-cliente', 'no-encontrado',
];
const consulta = new URLSearchParams(location.search);
const pedida = consulta.get('vista') as Vista | null;
const vista: Vista = pedida && VISTAS.includes(pedida) ? pedida : 'lleno';
// `&cliente=<id>` (301…322) abre cualquier cliente; si no, cada vista trae el suyo (ver FichaCliente360).
const cliente = consulta.get('cliente');
const ruta = vista === 'sin-cliente' || vista === 'sin-clientes' ? '/flito/clientes-360' : `/flito/clientes-360/${cliente ?? 'x'}`;
document.title = `Maqueta v4 · ${vista} · Cliente 360 · FLITO`;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <MemoryRouter initialEntries={[ruta]}>
        <AppShell onOpenPalette={() => undefined}>
          <FichaCliente360 vista={vista} />
        </AppShell>
      </MemoryRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
