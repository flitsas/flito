// Entrada de la maqueta descartable de B3 (Épica #15055). Shell REAL (AppShell), ThemeProvider real y auth sustituido por
// `authStub.tsx`. Sin API: todo sale de `mocks.ts`. Parámetros: ?vista=… (lista en mocks.ts) · &rol=financiera · &tema=oscuro.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import './maqueta.css';
import { ThemeProvider } from '@/lib/theme';
import AppShell from '@/components/flit/AppShell';
import Consola from './Consola';
import { VISTA, rutaInicial } from './mocks';

document.title = `Maqueta · ${VISTA} · Viajes adicionales y mes del proveedor · FLITO`;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <MemoryRouter initialEntries={[rutaInicial()]}>
        <AppShell onOpenPalette={() => undefined}><Consola /></AppShell>
        <Toaster position="top-right" />
      </MemoryRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
