// SOLO MAQUETA (Épica #15021, B5U): menú «Configuración» de la cabecera de Logística y sus sub-vistas.
// El menú reutiliza el `.menu-flotante` del kit (el mismo del menú de usuario): título y una línea por entrada.
// Como `.page-header` recorta lo que sobresale, el panel cuelga de <body> con `position: fixed`, igual que `MenuFila`.
// Cada sub-vista vive en `/flito/logistica/configuracion/<id>` con «Volver a Hoy» arriba.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import { Icono } from '@/components/flit/kit/Icono';
import { claseBoton } from '@/components/flit/GradientButton';
import { FlitCard, FlitTable, FlitTh, FlitTr } from '@/components/flit/flitPageKit';
import StatusChip from '@/components/flit/StatusChip';
import FlitSwitch from '@/components/flit/FlitSwitch';
import { CONFIG, ES_COORDINADOR, ORG_LOMA, ORG_PUERTO, ORG_SANTA, VISTA, type Config } from './mocks';

const TINTA_2 = 'text-[color:var(--color-text-secondary)]';

export function MenuConfiguracion({ opciones, onElegir }: { opciones: typeof CONFIG; onElegir: (id: Config) => void }) {
  const [abierto, setAbierto] = useState(VISTA === 'config-menu');
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ancla = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ancla.current?.contains(t) && !panel.current?.contains(t)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAbierto(false); boton.current?.focus(); } };
    window.addEventListener('mousedown', fuera);
    window.addEventListener('keydown', tecla);
    return () => { window.removeEventListener('mousedown', fuera); window.removeEventListener('keydown', tecla); };
  }, [abierto]);
  // Alineado al borde derecho del botón, debajo; en teléfono el kit lo vuelve hoja fija bajo la barra.
  useLayoutEffect(() => {
    if (!abierto) { setPos(null); return undefined; }
    const colocar = () => {
      const b = boton.current?.getBoundingClientRect();
      const ancho = panel.current?.offsetWidth ?? 304;
      if (!b) return;
      setPos({ top: b.bottom + 8, left: Math.max(8, Math.min(b.right - ancho, window.innerWidth - ancho - 8)) });
    };
    colocar();
    window.addEventListener('resize', colocar);
    window.addEventListener('scroll', colocar, true);
    return () => { window.removeEventListener('resize', colocar); window.removeEventListener('scroll', colocar, true); };
  }, [abierto]);
  return (
    <div ref={ancla} className="menu-ancla">
      <button ref={boton} type="button" className={claseBoton('secondary', 'sm')} aria-haspopup="menu" aria-expanded={abierto}
        aria-controls={abierto ? 'logistica-config-menu' : undefined} onClick={() => setAbierto((x) => !x)}>
        <Icono nombre="ajustes" size={16} /> Configuración <Icono nombre="abajo" size={14} />
      </button>
      {abierto && createPortal(
        <div ref={panel} id="logistica-config-menu" className="menu-flotante menu-usuario fixed! z-[55] min-w-[19rem]" role="menu"
          aria-label="Configuración de Logística"
          style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, right: 'auto', visibility: pos ? 'visible' : 'hidden' }}>
          <ul>
            {opciones.map((o) => (
              <li key={o.id}>
                <button type="button" role="menuitem" className="menu-usuario__entrada" onClick={() => { setAbierto(false); onElegir(o.id); }}>
                  <span className="kico" aria-hidden="true"><Icono nombre={o.icono} /></span>
                  <span><strong>{o.nombre}</strong><small>{o.detalle}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  );
}

function CabeceraSubvista({ titulo, linea }: { titulo: string; linea: string }) {
  const navigate = useNavigate();
  return (
    <FlitCard>
      <button type="button" className="enlace-btn mb-2 inline-flex items-center gap-1 text-sm" onClick={() => navigate('/flito/logistica/hoy')}>
        <Icono nombre="izquierda" size={14} /> Volver a Hoy
      </button>
      <p className={`m-0 text-xs font-bold uppercase tracking-wide ${TINTA_2}`}>Configuración</p>
      <h2 className="m-0 mt-1 text-lg font-semibold text-[color:var(--color-text-primary)]">{titulo}</h2>
      <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>{linea}</p>
    </FlitCard>
  );
}

const FESTIVOS = [['8 dic. 2026', 'Inmaculada Concepción'], ['25 dic. 2026', 'Navidad'], ['1 ene. 2027', 'Año Nuevo'], ['11 ene. 2027', 'Reyes Magos']];

export function SubvistaConfig() {
  const { id } = useParams();
  const c = CONFIG.find((x) => x.id === id) ?? CONFIG[0];
  const edita = !ES_COORDINADOR;
  if (c.id !== 'parametros') {
    return (
      <div className="space-y-4">
        <CabeceraSubvista titulo={c.nombre} linea={c.detalle} />
        <FlitCard><p className={`m-0 text-sm ${TINTA_2}`}>Aquí va la pantalla de hoy, sin cambios (se mueve de la tira de pestañas a este menú).</p></FlitCard>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <CabeceraSubvista titulo="Parámetros y festivos de la recogida"
        linea={edita
          ? 'Cuántos días hábiles esperan los documentos antes de la alerta, qué trámites traen placa, qué organismos visita el mensajero y qué días no cuentan.'
          : 'Puede consultar estos parámetros; cambiarlos requiere el permiso de Operaciones.'} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <FlitCard>
          <h3 className="m-0 text-base font-semibold text-[color:var(--color-text-primary)]">Alertas</h3>
          <dl className="m-0 mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
            <dt className={TINTA_2}>Alerta por días sin recoger</dt><dd className="m-0 font-semibold">desde 3 días hábiles</dd>
            <dt className={TINTA_2}>Alerta por días en FLIT</dt><dd className="m-0 font-semibold">desde 3 días hábiles</dd>
            <dt className={TINTA_2}>Trámites que traen placa física</dt><dd className="m-0 font-semibold">Ninguno por ahora</dd>
          </dl>
          {edita && <button type="button" className={claseBoton('secondary', 'sm', 'mt-4')}>Editar parámetros</button>}
        </FlitCard>
        <FlitCard>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-base font-semibold text-[color:var(--color-text-primary)]">Festivos</h3>
            {edita && <button type="button" className={claseBoton('secondary', 'sm')}>Agregar festivo</button>}
          </div>
          <ul className="m-0 mt-3 list-none space-y-1.5 p-0 text-sm">
            {FESTIVOS.map(([f, n]) => (
              <li key={f} className="flex justify-between gap-3"><span className="tabular-nums">{f}</span><span className={TINTA_2}>{n}</span></li>
            ))}
          </ul>
        </FlitCard>
      </div>
      <FlitCard>
        <h3 className="m-0 text-base font-semibold text-[color:var(--color-text-primary)]">Organismos en ruta</h3>
        <p className={`mb-3 mt-1 text-sm ${TINTA_2}`}>Los que están fuera de ruta no van en una OT: sus documentos llegan por correo a FLIT.</p>
        <FlitTable label="Organismos en ruta">
          <thead><tr><FlitTh>Organismo</FlitTh><FlitTh>Estado</FlitTh>{edita && <FlitTh>En ruta</FlitTh>}</tr></thead>
          <tbody>
            {[[ORG_LOMA, true], [ORG_PUERTO, false], [ORG_SANTA, true]].map(([o, enRuta]) => (
              <FlitTr key={String(o)}>
                <td className="px-3.5 py-2">{o}</td>
                <td className="px-3.5 py-2"><StatusChip tone={enRuta ? 'success' : 'neutral'}>{enRuta ? 'En ruta' : 'Fuera de ruta · por correo'}</StatusChip></td>
                {edita && <td className="px-3.5 py-2"><FlitSwitch checked={Boolean(enRuta)} onToggle={() => undefined} etiqueta={`${o} en ruta`} /></td>}
              </FlitTr>
            ))}
          </tbody>
        </FlitTable>
      </FlitCard>
    </div>
  );
}
