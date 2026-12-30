// Artefacto completo del módulo de Soporte (Épica #15202): la maqueta con el kit real, la guía y el recorrido. Sin API.
import { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import './maqueta.css';
import { ThemeProvider } from '@/lib/theme';
import AppShell from '@/components/flit/AppShell';
import { FlitEmpty } from '@/components/flit/flitPageKit';
import { Memoria } from './estado';
import { R } from './piezas';
import Bandeja from './Bandeja';
import Detalle from './Detalle';
import { DetalleIncidente, ListaIncidentes } from './Incidentes';
import { Personas, Tablero } from './Personas';
import Configuracion from './Configuracion';
import Correos from './Correos';
import { Asignado, Cliente } from './Externas';
import PaginaPedir from './Pedir';
import Guia from './Guia';
import { VISTAS } from './vistas';

const deHash = () => VISTAS.find((v) => v.id === window.location.hash.slice(1));

function Recorrido() {
  const { pathname, search } = useLocation(); const navigate = useNavigate();
  const [i, setI] = useState(0); const [hay, setHay] = useState(true); const primera = useRef(true);
  useEffect(() => {
    const k = VISTAS.findIndex((v) => v.r === pathname + search);
    if (k >= 0) { setI(k); setHay(true); if (!primera.current || window.location.hash) try { if (window.location.hash.slice(1) !== VISTAS[k].id) window.location.hash = VISTAS[k].id; } catch { /* sin barra de direcciones */ } }
    else setHay(VISTAS[i].r.split('?')[0] === pathname);
    primera.current = false; if (!search) window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, search]);
  useEffect(() => { const f = () => { const v = deHash(); if (v) navigate(v.r); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, [navigate]);
  const ir = (k: number) => navigate(VISTAS[k].r);
  const grupos = [...new Set(VISTAS.map((v) => v.g))];
  const b = 'h-9 rounded-full border border-white/50 px-3.5 text-sm font-semibold text-white hover:bg-white/15 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
  return (
    <nav aria-label="Recorrido de la maqueta" className="bg-[var(--kit-tinta-fija)] px-4 py-2.5 text-white sm:px-7">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-2">
        <button type="button" className={b} onClick={() => ir(0)}>Índice</button>
        <label className="min-w-0 flex-1 basis-48 sm:max-w-xs"><span className="sr-only">Ir a una vista</span>
          <select id="ir-a" className="h-9 w-full rounded-full bg-white px-3 text-sm text-[#162744]" value={hay ? VISTAS[i].id : ''} onChange={(e) => ir(VISTAS.findIndex((v) => v.id === e.target.value))}>
            <option value="" disabled>Otra vista</option>{grupos.map((g) => <optgroup key={g} label={g}>{VISTAS.filter((v) => v.g === g).map((v) => <option key={v.id} value={v.id}>{v.n}</option>)}</optgroup>)}
          </select></label>
        <button type="button" className={b} disabled={i === 0} onClick={() => ir(i - 1)}>Anterior</button>
        <button type="button" className={b} disabled={i === VISTAS.length - 1} onClick={() => ir(i + 1)}>Siguiente</button>
        {hay && <p className="m-0 min-w-0 basis-full text-sm lg:flex-1 lg:basis-0 lg:pl-2">{VISTAS[i].q}</p>}
      </div>
    </nav>
  );
}
const Otro = () => <FlitEmpty><p className="m-0">Este módulo de FLITO no hace parte de la maqueta.</p></FlitEmpty>;
function Interno() {
  return <AppShell onOpenPalette={() => undefined}><Routes>
    <Route path={R} element={<Bandeja />} /><Route path={`${R}/tickets/:n`} element={<Detalle />} />
    <Route path={`${R}/incidentes`} element={<ListaIncidentes />} /><Route path={`${R}/incidentes/:n`} element={<DetalleIncidente />} />
    <Route path={`${R}/personas`} element={<Personas />} /><Route path={`${R}/tablero`} element={<Tablero />} />
    <Route path={`${R}/configuracion/:seccion`} element={<Configuracion />} /><Route path="/maqueta/correos" element={<Correos />} />
    <Route path="/maqueta/pedir" element={<PaginaPedir />} /><Route path="*" element={<Otro />} /></Routes></AppShell>;
}
/** `key`: cambia al saltar entre vistas del recorrido, para que cada una abra en su estado; no al abrir un modal a mano. */
function Raiz() {
  const { pathname, search } = useLocation();
  const variante = new URLSearchParams(search); variante.delete('modal'); variante.delete('mas'); variante.delete('paso'); variante.delete('enviado');
  return <><Recorrido /><Routes key={`${pathname}?${variante}`}><Route path="/" element={<Navigate to="/guia" replace />} /><Route path="/guia/:s?" element={<Guia />} /><Route path="/soporte/asignado" element={<Asignado />} /><Route path="/soporte/responder" element={<Cliente />} /><Route path="*" element={<Interno />} /></Routes></>;
}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <ThemeProvider><MemoryRouter initialEntries={[(deHash() ?? VISTAS[0]).r]}><Memoria><Raiz /></Memoria><Toaster position="top-right" /></MemoryRouter></ThemeProvider>,
);
