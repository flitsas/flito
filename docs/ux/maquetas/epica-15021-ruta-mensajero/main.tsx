// Entrada de la maqueta descartable «Ruta del mensajero» (Épica #15021, bloque 2). Shell REAL (AppShell), ThemeProvider
// real, auth sustituido por `authStub.tsx` (vite.config.mts). Sin API: los datos salen de `mocks.ts`.
// Parámetros: ?vista=… (lista en mocks.ts; las `ops-*` son de Operaciones) · ?tema=oscuro.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import './maqueta.css';
import { ThemeProvider } from '@/lib/theme';
import AppShell from '@/components/flit/AppShell';
import RutaMensajero from './RutaMensajero';
import Operaciones from './Operaciones';
import { DE_OPERACIONES, VISTA } from './mocks';

document.title = `Maqueta · ${VISTA} · Ruta del mensajero · FLITO`;

const inicial = !DE_OPERACIONES ? '/flito/ruta' : VISTA === 'ops-destino' ? '/clients' : '/flito/logistica';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <MemoryRouter initialEntries={[inicial]}>
        <AppShell onOpenPalette={() => undefined}>
          <Routes>
            <Route path="*" element={DE_OPERACIONES ? <Operaciones /> : <RutaMensajero />} />
          </Routes>
        </AppShell>
        <Toaster position="top-right" />
      </MemoryRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
