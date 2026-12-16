// SOLO MAQUETA (Épica #15021, B5U): campana de la barra superior y su panel. Propuesta para
// `components/flit/AvisosUsuario.tsx` (tipos nuevos, «Ver todos») + la campana en `FlitTopbar.tsx`.
// Compone el kit que ya existe en CSS y aún no se usaba en React: `.icono-btn` con `.punto` (contador) y
// `.menu-flotante.menu-avisos` (panel). En teléfono el kit convierte el `.menu-flotante` en una hoja bajo la barra.
import { useEffect, useRef, useState } from 'react';
import { Icono } from '@/components/flit/kit/Icono';
import { flitBtnIconoSm, flitBtnSecondarySm } from '@/components/flit/flitPageKit';
import Bitacora from './Bitacora';
import { AVISOS, DESTINO_AVISO, ES_COORDINADOR, ES_MENSAJERO, ICONO_AVISO, VISTA, copyAviso, type AvisoMock } from './mocks';

type Fase = 'cargando' | 'error' | 'listo';
const VISIBLES_PANEL = 6;

/**
 * Fila de un aviso con el patrón del kit `.menu-flotante.menu-avisos` (kit-ui.css): botón con el ícono y un `span` en
 * grid con `strong` (qué pasó), el cuerpo (qué sigue) y `small` (cuándo · adónde lleva). El texto lleva a su pantalla y
 * lo marca visto; el botón de visto solo lo marca. Ojo: `.menu-flotante button` pinta entradas de menú (flex, 40 px,
 * ancho completo); el botón de visto y los del pie reponen su forma con utilidades `!`.
 */
export function FilaAviso({ a, onIr, onVisto, conVisto = true }: {
  a: AvisoMock; onIr: (a: AvisoMock) => void; onVisto?: (a: AvisoMock) => void; conVisto?: boolean;
}) {
  const { titulo, cuerpo } = copyAviso(a);
  const destino = DESTINO_AVISO[a.tipo];
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1 border-t border-[color:var(--color-border)] py-1 first:border-t-0">
      <button type="button" onClick={() => onIr(a)} className="flit-focus flex w-full items-start! gap-3! rounded-[9px]! border-0! px-2! py-2! text-left transition-colors hover:bg-[var(--kit-hover)]">
        <span aria-hidden="true" className="kico mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--kit-hover)] text-[color:var(--color-action)]">
          <Icono nombre={ICONO_AVISO[a.tipo]} size={18} />
        </span>
        <span className="grid min-w-0 gap-0.5">
          <strong className={`flex items-start gap-1.5 text-[0.8125rem] leading-snug text-[color:var(--color-text-primary)] ${a.visto ? 'font-normal!' : 'font-semibold'}`}>
            {!a.visto && <span aria-hidden="true" className="mt-[0.4rem] h-2 w-2 shrink-0 rounded-full bg-[var(--kit-azul)]" />}
            <span>{!a.visto && <span className="sr-only">Sin ver: </span>}{titulo}</span>
          </strong>
          <span className="block text-xs leading-snug text-[color:var(--color-text-secondary)]">{cuerpo}</span>
          <small className="mt-0.5 block text-xs text-[color:var(--color-text-tertiary)]">
            {a.cuando} · <span className="inline! text-[color:var(--color-action)]">Ir a {destino.texto}</span>
          </small>
        </span>
      </button>
      {conVisto && !a.visto && onVisto ? (
        <button type="button" className={`${flitBtnIconoSm} mt-2 inline-grid! h-8! min-h-0! w-8! rounded-full! p-0! max-sm:h-11! max-sm:w-11!`}
          aria-label={`Marcar como visto: ${titulo}`} title="Marcar como visto" onClick={() => onVisto(a)}>
          <Icono nombre="check" size={16} />
        </button>
      ) : conVisto ? <span className="mt-2.5 w-8 text-center text-xs text-[color:var(--color-text-tertiary)]">{a.visto ? 'Visto' : ''}</span> : <span />}
    </li>
  );
}

function Esqueleto() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando avisos…" className="space-y-3 py-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-start gap-3" aria-hidden="true">
          <span className="kit-esqueleto h-9 w-9 shrink-0 rounded-full!" />
          <span className="flex flex-1 flex-col gap-1.5">
            <span className="kit-esqueleto h-3 w-4/5" />
            <span className="kit-esqueleto h-2.5 w-3/5 opacity-60" />
          </span>
        </div>
      ))}
    </div>
  );
}

export default function Campana({ abierto, onAlternar, onCerrar, onIr }: {
  abierto: boolean; onAlternar: () => void; onCerrar: () => void; onIr: (ruta: string) => void;
}) {
  const faseInicial: Fase = VISTA === 'campana-cargando' ? 'cargando' : VISTA === 'campana-error' ? 'error' : 'listo';
  const [fase, setFase] = useState<Fase>(faseInicial);
  const [avisos, setAvisos] = useState<AvisoMock[]>(() => (VISTA === 'campana-vacia' ? AVISOS.map((a) => ({ ...a, visto: true })) : AVISOS));
  const [bitacora, setBitacora] = useState(VISTA.startsWith('bitacora'));
  const panelRef = useRef<HTMLDivElement>(null);
  const botonRef = useRef<HTMLButtonElement>(null);

  // Al abrir, el foco entra al panel (a su título): el teclado sigue en orden y Escape lo devuelve a la campana.
  useEffect(() => { if (abierto && !VISTA.startsWith('campana')) panelRef.current?.querySelector<HTMLElement>('h2')?.focus(); }, [abierto]);

  const sinVer = avisos.filter((a) => !a.visto);
  const noVistos = fase === 'listo' ? sinVer.length : null;
  const visibles = sinVer.slice(0, VISIBLES_PANEL);
  const marcar = (ids: string[]) => setAvisos((prev) => prev.map((a) => (ids.includes(a.id) ? { ...a, visto: true } : a)));
  const ir = (a: AvisoMock) => { marcar([a.id]); onCerrar(); onIr(DESTINO_AVISO[a.tipo].ruta); };
  const reintentar = () => { setFase('cargando'); window.setTimeout(() => setFase('listo'), 900); };

  const etiqueta = noVistos == null ? 'Avisos' : noVistos === 0 ? 'Avisos, ninguno sin ver' : `Avisos, ${noVistos} sin ver`;
  const vacioDetalle = ES_MENSAJERO
    ? 'Aquí le avisamos cuando le asignen una parada o una entrega.'
    : ES_COORDINADOR
      ? 'Aquí le avisamos lo de su proveedor: OT cerradas, novedades de la ruta y llegadas a FLIT.'
      : 'Aquí le avisamos cuando se cierre una OT, llegue algo a FLIT, se firme una entrega o algo pase de su plazo.';

  return (
    <div className="menu-ancla">
      <button ref={botonRef} type="button" className="icono-btn" data-menu="avisos" aria-label={etiqueta}
        aria-expanded={abierto} aria-controls={abierto ? 'flit-avisos-panel' : undefined} aria-haspopup="dialog" onClick={onAlternar}>
        <span className="kico" aria-hidden="true"><Icono nombre="campana" /></span>
        {noVistos != null && noVistos > 0 && (
          // Contador con el par accesible del botón «Cerrar sesión» (blanco sobre --kit-naranja-boton, 4,6:1).
          <span className="punto" aria-hidden="true"
            style={{ background: 'var(--kit-naranja-boton)', color: 'var(--kit-sobre-relleno)' }}>
            {noVistos > 99 ? '99+' : noVistos}
          </span>
        )}
      </button>

      {abierto && (
        <div ref={panelRef} id="flit-avisos-panel" role="dialog" aria-modal="false" aria-labelledby="flit-avisos-titulo"
          className="menu-flotante menu-avisos w-[min(26rem,calc(100vw-1rem))] p-0!">
          <div className="flex items-baseline justify-between gap-3 border-b border-[color:var(--color-border)] px-4 pb-2.5 pt-3">
            <h2 id="flit-avisos-titulo" tabIndex={-1} className="m-0 text-base font-semibold text-[color:var(--color-text-primary)] outline-none">Avisos</h2>
            {fase === 'listo' && (
              <span className="text-xs text-[color:var(--color-text-secondary)]">
                {sinVer.length === 0 ? 'Todo visto' : sinVer.length === 1 ? '1 sin ver' : `${sinVer.length} sin ver`}
              </span>
            )}
          </div>

          <div className="max-h-[min(28rem,calc(100vh-12rem))] overflow-y-auto px-4 py-1">
            {fase === 'cargando' && <Esqueleto />}
            {fase === 'error' && (
              <div role="alert" className="py-4 text-sm">
                <p className="m-0 font-semibold text-[color:var(--color-text-primary)]">No pudimos cargar sus avisos.</p>
                <p className="m-0 mt-1 text-[color:var(--color-text-secondary)]">Revise la conexión e intente de nuevo.</p>
                <button type="button" className={`${flitBtnSecondarySm} mt-3 h-8! min-h-0! w-auto! rounded-full! px-3.5!`} onClick={reintentar}>
                  <Icono nombre="reintento" size={16} /> Reintentar
                </button>
              </div>
            )}
            {fase === 'listo' && sinVer.length === 0 && (
              <div className="py-5 text-center">
                <span aria-hidden="true" className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full bg-[var(--kit-hover)] text-[color:var(--color-action)]">
                  <Icono nombre="check" size={20} />
                </span>
                <p className="m-0 text-sm font-semibold text-[color:var(--color-text-primary)]">No tiene avisos sin ver.</p>
                <p className="m-0 mt-1 text-xs text-[color:var(--color-text-secondary)]">{vacioDetalle}</p>
              </div>
            )}
            {fase === 'listo' && sinVer.length > 0 && (
              <ul className="m-0 list-none p-0" aria-label="Avisos sin ver">
                {visibles.map((a) => <FilaAviso key={a.id} a={a} onIr={ir} onVisto={(x) => marcar([x.id])} />)}
              </ul>
            )}
            {fase === 'listo' && sinVer.length > VISIBLES_PANEL && (
              <p className="m-0 pb-2 text-xs text-[color:var(--color-text-secondary)]">Y {sinVer.length - VISIBLES_PANEL} más en «Ver todos».</p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--color-border)] px-4 py-2.5">
            <button type="button" className="enlace-btn w-auto! min-h-9! px-2! text-sm font-semibold! max-sm:min-h-11!" onClick={() => { onCerrar(); setBitacora(true); }}>
              Ver todos los avisos
            </button>
            {fase === 'listo' && visibles.length > 0 && (
              <button type="button" className={`${flitBtnSecondarySm} h-8! min-h-0! w-auto! rounded-full! px-3.5! max-sm:h-11!`} onClick={() => marcar(visibles.map((a) => a.id))}>
                <Icono nombre="doble-check" size={16} />
                {visibles.length === 1 ? 'Marcar como visto' : `Marcar los ${visibles.length} como vistos`}
              </button>
            )}
          </div>
        </div>
      )}

      {bitacora && <Bitacora onCerrar={() => { setBitacora(false); botonRef.current?.focus(); }} onIr={(a) => { setBitacora(false); ir(a); }} />}
    </div>
  );
}
