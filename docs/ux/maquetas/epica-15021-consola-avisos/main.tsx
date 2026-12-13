// Entrada de la maqueta descartable «Consola por etapas y avisos» (Épica #15021, B5U). Shell REAL (AppShell) con la
// barra superior real más la campana (`TopbarConCampana.tsx`, sustituye a FlitTopbar en vite.config.mts), ThemeProvider
// real y auth sustituido por `authStub.tsx`. Sin API ni login: los datos salen de `mocks.ts`.
// Parámetros: ?vista=… (lista en mocks.ts) · &rol=operaciones|coordinador|compania|mensajero · &tema=oscuro.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import './maqueta.css';
import { ThemeProvider } from '@/lib/theme';
import AppShell from '@/components/flit/AppShell';
import Consola from './Consola';
import MiRuta from './MiRuta';
import { VISTA, rutaInicial } from './mocks';

document.title = `Maqueta · ${VISTA} · Consola por etapas y avisos · FLITO`;

function Pagina() {
  const { pathname } = useLocation();
  return pathname.startsWith('/flito/ruta') ? <MiRuta /> : <Consola />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <MemoryRouter initialEntries={[rutaInicial()]}>
        <AppShell onOpenPalette={() => undefined}>
          <Routes>
            <Route path="*" element={<Pagina />} />
          </Routes>
        </AppShell>
        <Toaster position="top-right" />
      </MemoryRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
