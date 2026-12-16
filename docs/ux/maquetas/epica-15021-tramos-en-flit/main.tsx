// Entrada de la maqueta descartable «En camino y En FLIT» (Épica #15021, pieza B3U). Shell REAL (AppShell),
// ThemeProvider real, auth sustituido por `authStub.tsx` (vite.config.mts). Sin API: los datos salen de `mocks.ts`.
// Parámetros: ?vista=… (lista en mocks.ts) · &rol=proveedor · &tema=oscuro.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import './maqueta.css';
import { ThemeProvider } from '@/lib/theme';
import AppShell from '@/components/flit/AppShell';
import Consola from './Consola';
import RutaMensajero from './RutaMensajero';
import { PaginaFilaViaje, PaginaFinanzas, PaginaTarifas } from './Deltas';
import { ROL, VISTA } from './mocks';

document.title = `Maqueta · ${VISTA}${ROL === 'proveedor' ? ' · proveedor' : ''} · En camino y En FLIT · FLITO`;

function Raiz() {
  if (ROL === 'mensajero') return <RutaMensajero />;
  if (VISTA.startsWith('tarifas')) return <PaginaTarifas />;
  if (VISTA.startsWith('finanzas')) return <PaginaFinanzas />;
  if (VISTA === 'fila-viaje') return <PaginaFilaViaje />;
  return <Consola />;
}

const inicial = ROL === 'mensajero' ? '/flito/ruta'
  : VISTA.startsWith('tarifas') ? '/tarifas'
    : VISTA.startsWith('finanzas') ? '/finanzas/reporte-costos'
      : '/flito/logistica';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <MemoryRouter initialEntries={[inicial]}>
        <AppShell onOpenPalette={() => undefined}>
          <Routes>
            <Route path="*" element={<Raiz />} />
          </Routes>
        </AppShell>
        <Toaster position="top-right" />
      </MemoryRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
