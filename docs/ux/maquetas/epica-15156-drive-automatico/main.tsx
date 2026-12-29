// Maqueta descartable (Épica #15156). Shell y kit reales; datos ficticios, sin API ni login.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import './maqueta.css';
import { ThemeProvider } from '@/lib/theme';
import AppShell from '@/components/flit/AppShell';
import Maqueta, { type Vista } from './Maqueta';

window.fetch = async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
const vista = (new URLSearchParams(location.search).get('vista') ?? 'lleno') as Vista;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <MemoryRouter initialEntries={['/flito/derechos']}>
      <AppShell onOpenPalette={() => undefined}>
        <Maqueta vista={vista} />
      </AppShell>
    </MemoryRouter>
  </ThemeProvider>,
);
