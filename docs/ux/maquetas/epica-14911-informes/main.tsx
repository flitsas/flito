// Entrada de la maqueta descartable de Informes (Épica #14911, PR b). Shell REAL (AppShell), ThemeProvider real, auth
// sustituido por `authStub.tsx` (vite.config.mts). Sin API: los datos salen de `mocks.ts`.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import './maqueta.css';
import { ThemeProvider } from '@/lib/theme';
import AppShell from '@/components/flit/AppShell';
import { NAV_ITEMS } from '@/components/shell/navItems';
import ListaInformes from './ListaInformes';
import NuevoInforme from './NuevoInforme';
import DetalleInforme from './DetalleInforme';
import Modelos from './Modelos';
import Programaciones from './Programaciones';
import FichaConSuDia from './SuDia';
import { VISTA } from './mocks';

// Ítems nuevos de Operaciones (PageSlugs `flito_informes` y `flito_informes_modelos` en el diseño). La maqueta los
// cuelga del permiso de una página que ya existe para que el filtrado real del menú los deje pasar.
const i360 = NAV_ITEMS.findIndex((it) => it.to === '/flito/clientes-360');
NAV_ITEMS.splice(i360 + 1, 0,
  { page: 'clients', to: '/flito/informes', label: 'Informes', section: 'operaciones' },
  { page: 'clients', to: '/flito/informes/modelos', label: 'Modelos de informe', section: 'operaciones' });

/** `?vista=` → ruta inicial. Las vistas que empiezan igual comparten página y cambian su estado inicial. */
function rutaDe(v: string): string {
  if (v.startsWith('nuevo')) return '/flito/informes/nuevo';
  if (v.startsWith('programacion')) return '/flito/informes/programaciones';
  // (c) Vista → informe de `mocks.ts` (los de envío viven en INFORMES_C).
  const DETALLE_C: Record<string, string> = {
    'enviar': 'i09', 'enviar-errores': 'i09', 'enviar-cargando': 'i09', 'enviar-error': 'i09', 'enviar-503': 'i09', 'enviar-version': 'i09',
    'enviar-primero': 'i08', 'enviar-programacion': 'i16', 'enviar-reintento': 'i03',
    'informe-enviando': 'i09', 'informe-reintentando': 'i09', 'informe-enviando-tarde': 'i09',
    'informe-enviado': 'i04', 'informe-error-envio': 'i03', 'informe-editado-tras-envio': 'i15', 'informe-programado-por-revisar': 'i17',
    'informe-programado-generado': 'i16',
  };
  if (DETALLE_C[v]) return `/flito/informes/${DETALLE_C[v]}`;
  if (v.startsWith('informe-')) {
    const id = v === 'informe-generado' ? 'i09' : v === 'informe-sin-ia' ? 'i13' : v === 'informe-modelo-sin-hallazgos' ? 'i07' : 'i14';
    return `/flito/informes/${id}`;
  }
  if (v.startsWith('modelo')) return '/flito/informes/modelos';
  if (v.startsWith('su-dia')) return '/flito/clientes-360/401';
  return '/flito/informes';
}
document.title = `Maqueta · ${VISTA} · Informes · FLITO`;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <MemoryRouter initialEntries={[rutaDe(VISTA)]}>
        <AppShell onOpenPalette={() => undefined}>
          <Routes>
            <Route path="/flito/informes" element={<ListaInformes />} />
            <Route path="/flito/informes/nuevo" element={<NuevoInforme />} />
            <Route path="/flito/informes/modelos" element={<Modelos />} />
            <Route path="/flito/informes/programaciones" element={<Programaciones />} />
            <Route path="/flito/informes/:id" element={<DetalleInforme />} />
            <Route path="/flito/clientes-360/:clienteId" element={<FichaConSuDia />} />
            <Route path="*" element={<ListaInformes />} />
          </Routes>
        </AppShell>
        <Toaster position="top-right" />
      </MemoryRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
