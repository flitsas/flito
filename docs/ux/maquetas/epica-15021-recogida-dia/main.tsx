// Entrada de la maqueta descartable «Recogida del día» (Épica #15021, bloque 1). Shell REAL (AppShell), ThemeProvider
// real, auth sustituido por `authStub.tsx` (vite.config.mts). Sin API: los datos salen de `mocks.ts`.
// Parámetros: ?rol=operaciones|lider · ?vista=… (lista en mocks.ts) · ?tema=oscuro · ?consola=etapas.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import './maqueta.css';
import { ThemeProvider } from '@/lib/theme';
import AppShell from '@/components/flit/AppShell';
import Consola from './Consola';
import { CONSOLA, ROL, VISTA } from './mocks';

document.title = `Maqueta · ${ROL} · ${VISTA}${CONSOLA === 'etapas' ? ' · etapas' : ''} · Recogida del día · FLITO`;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <MemoryRouter initialEntries={['/flito/logistica']}>
        <AppShell onOpenPalette={() => undefined}>
          <Routes>
            <Route path="*" element={<Consola />} />
          </Routes>
        </AppShell>
        <Toaster position="top-right" />
      </MemoryRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
