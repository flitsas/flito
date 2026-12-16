// Entrada de la maqueta descartable «Direcciones de entrega» (Épica #15021, pieza B4). Shell REAL (AppShell),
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
import PaginaClientes from './PaginaClientes';
import RutaMensajero from './RutaMensajero';
import { ROL, VISTA } from './mocks';

document.title = `Maqueta · ${VISTA}${ROL === 'proveedor' ? ' · proveedor' : ''} · Direcciones de entrega · FLITO`;

const deClientes = VISTA.startsWith('ficha');

function Raiz() {
  if (ROL === 'mensajero') return <RutaMensajero />;
  if (deClientes) return <PaginaClientes />;
  return <Consola />;
}

const inicial = ROL === 'mensajero' ? '/flito/ruta' : deClientes ? '/clients' : '/flito/logistica';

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
