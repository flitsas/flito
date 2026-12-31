// Campana de avisos de la barra (Épica #15021, bloque 5; spec §9, delta §9.2, X1). Perezosa dentro de `FlitTopbar`:
// solo se monta para quien tiene alguna de las cuatro funciones del §9.1, y así no engorda el entry de /login.
//
// [X1] Sondea `GET /flito/avisos/conteo`, como mucho una vez cada 30 s: al montar, al navegar, al volver a la pestaña
// y cada 2 minutos con la pestaña visible. La lista (`GET /flito/avisos`, la unión de todos los tipos) se pide solo al
// abrir el panel. Un refresco en segundo plano que falla deja el último conteo conocido; el error solo se ve con el
// panel abierto. Marcar visto es optimista: si el POST falla, la fila vuelve y sale un toast.
//
// El panel es un diálogo NO modal (`aria-modal="false"`): no atrapa el foco; al abrir, el foco va a su título. Escape
// y el clic fuera los resuelve `FlitTopbar`, que devuelve el foco a la campana (`data-menu="avisos"`).
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { AvisoUsuarioDto } from '@operaciones/shared-types';
import { avisosApi } from '../../lib/avisosApi';
import { useAuth } from '../../lib/auth';
import { resincronizar } from '../../lib/push';
import { Icono } from './kit/Icono';
import { flitBtnIconoSm, flitBtnSecondarySm } from './flitPageKit';
import { toastError } from './ToastFlito';
import { cuandoAviso, destinoAviso, iconoAviso, textoAviso } from './avisosTextos';

const BitacoraAvisos = lazy(() => import('./BitacoraAvisos'));

/** Filas visibles en el panel; el resto, en «Ver todos». */
const VISIBLES = 6;
const MIN_ENTRE_CONTEOS_MS = 30_000;
const CADA_MS = 120_000;
const ID_PANEL = 'flit-avisos-panel';
const ID_TITULO = 'flit-avisos-titulo';
const ERROR_VISTO = 'No pudimos marcar el aviso como visto. Intente de nuevo.';

/** La resincronización del push corre una vez por sesión (por usuario), no en cada montaje de la barra. */
let resincronizadoPara: number | null = null;

type Lista = { fase: 'cargando' } | { fase: 'error' } | { fase: 'listo'; avisos: AvisoUsuarioDto[] };

const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const masReciente = (a: AvisoUsuarioDto, b: AvisoUsuarioDto) => b.creadoEn.localeCompare(a.creadoEn);

/** Una fila de aviso (§9.3): la usan el panel y el panel lateral «Avisos». */
export function FilaAviso({ a, onIr, onVisto, ahora }: {
  a: AvisoUsuarioDto;
  onIr: (a: AvisoUsuarioDto) => void;
  /** Sin él (o ya visto), en su lugar va «Visto» o nada. */
  onVisto?: (a: AvisoUsuarioDto) => void;
  ahora: Date;
}) {
  const { titulo, cuerpo } = textoAviso(a);
  const destino = destinoAviso(a);
  const visto = a.vistoEn != null;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1 border-t border-[color:var(--color-border)] py-1 first:border-t-0">
      <button type="button" onClick={() => onIr(a)}
        className="flit-focus flex w-full items-start! gap-3! rounded-[9px]! border-0! px-2! py-2! text-left transition-colors hover:bg-[var(--kit-hover)]!">
        <span aria-hidden="true" className="kico mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--kit-hover)] text-[color:var(--color-action)]">
          <Icono nombre={iconoAviso(a)} size={18} />
        </span>
        <span className="grid min-w-0 gap-0.5">
          <strong className={`flex items-start gap-1.5 text-[0.8125rem] leading-snug text-[color:var(--color-text-primary)] ${visto ? 'font-normal!' : 'font-semibold'}`}>
            {!visto && <span aria-hidden="true" className="mt-[0.4rem] h-2 w-2 shrink-0 rounded-full bg-[var(--kit-azul)]" />}
            <span>{!visto && <span className="sr-only">Sin ver: </span>}{titulo}</span>
          </strong>
          <span className="block text-xs leading-snug text-[color:var(--color-text-secondary)]">{cuerpo}</span>
          <small className="mt-0.5 block text-xs text-[color:var(--color-text-tertiary)]">
            {cuandoAviso(a.creadoEn, ahora)} · <span className="inline! text-[color:var(--color-action)]">Ir a {destino.texto}</span>
          </small>
        </span>
      </button>
      {!visto && onVisto ? (
        // 32 px; en teléfono, 44 (piso táctil, sin pisar la altura del kit).
        <button type="button" className={`${flitBtnIconoSm} mt-2 max-sm:min-h-11 max-sm:min-w-11`}
          aria-label={`Marcar como visto: ${titulo}`} title="Marcar como visto" onClick={() => onVisto(a)}>
          <Icono nombre="check" size={16} />
        </button>
      ) : <span className="mt-2.5 w-8 text-center text-xs text-[color:var(--color-text-tertiary)]">{visto ? 'Visto' : ''}</span>}
    </li>
  );
}

function Esqueleto() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando avisos…" className="space-y-3 py-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-start gap-3 px-2" aria-hidden="true">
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

export default function CampanaAvisos({ abierto, onAlternar, onCerrar }: {
  abierto: boolean;
  onAlternar: () => void;
  onCerrar: () => void;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user, hasFuncion, tipoEnlace } = useAuth();
  const [noVistos, setNoVistos] = useState<number | null>(null);
  const [anuncio, setAnuncio] = useState('');
  const [lista, setLista] = useState<Lista>({ fase: 'cargando' });
  const [recargaLista, setRecargaLista] = useState(0);
  const [bitacora, setBitacora] = useState(false);
  const [ahora, setAhora] = useState(() => new Date());
  const botonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const ultimoConteo = useRef(0);
  const previo = useRef<number | null>(null);
  const abiertoRef = useRef(abierto);
  useEffect(() => { abiertoRef.current = abierto; }, [abierto]);

  const verRuta = hasFuncion('logistica.ruta.ver');
  const esMensajero = verRuta && !['logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.asignar'].some((f) => hasFuncion(f));
  const esCoordinador = !esMensajero && tipoEnlace === 'proveedor';
  const soloSoporte = hasFuncion('tickets.consola.ver') && !verRuta && !['logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.asignar'].some((f) => hasFuncion(f));

  /** El anuncio para el lector de pantalla solo sale cuando el número SUBE, nunca en la primera carga. */
  const fijarConteo = useCallback((n: number, anunciar = true) => {
    const antes = previo.current;
    previo.current = n;
    setNoVistos(n);
    if (anunciar && antes != null && n > antes) {
      const nuevos = n - antes;
      setAnuncio(nuevos === 1 ? 'Tiene un aviso nuevo' : `Tiene ${nuevos} avisos nuevos`);
    }
  }, []);

  const contar = useCallback((forzar = false) => {
    const t = Date.now();
    if (!forzar && t - ultimoConteo.current < MIN_ENTRE_CONTEOS_MS) return;
    ultimoConteo.current = t;
    avisosApi.conteo()
      .then((r) => {
        if (!esNumero(r?.noVistos)) return;
        const local = previo.current;
        fijarConteo(r.noVistos);
        // Con el panel abierto, si el número cambió por algo que no fue de aquí, la lista se vuelve a pedir.
        if (abiertoRef.current && local != null && r.noVistos !== local) setRecargaLista((x) => x + 1);
      })
      .catch(() => { /* se queda el último valor conocido (§9.4) */ });
  }, [fijarConteo]);

  // Al montar y al navegar entre páginas.
  useEffect(() => { contar(); }, [pathname, contar]);

  // Al volver a la pestaña o a la ventana, y cada 2 minutos mientras la pestaña está visible.
  useEffect(() => {
    const visible = () => document.visibilityState === 'visible';
    const alVolver = () => { if (visible()) contar(); };
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('focus', alVolver);
    const reloj = window.setInterval(() => { if (visible()) contar(); }, CADA_MS);
    return () => {
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('focus', alVolver);
      window.clearInterval(reloj);
    };
  }, [contar]);

  // Push del mensajero: una vez por sesión, solo con el permiso concedido y este usuario en «activo» (delta §9.2).
  useEffect(() => {
    if (!user || !verRuta || resincronizadoPara === user.id) return;
    resincronizadoPara = user.id;
    void resincronizar(user.id);
  }, [user, verRuta]);

  // La lista se pide al abrir el panel (y otra vez si el conteo cambió con el panel abierto).
  useEffect(() => {
    if (!abierto) return undefined;
    let vivo = true;
    setAhora(new Date());
    setLista({ fase: 'cargando' });
    avisosApi.listar()
      .then((r) => {
        if (!vivo) return;
        const avisos = Array.isArray(r?.avisos) ? r.avisos.filter((a) => a.vistoEn == null).sort(masReciente) : [];
        setLista({ fase: 'listo', avisos });
        ultimoConteo.current = Date.now();
        if (esNumero(r?.noVistos)) fijarConteo(r.noVistos);
      })
      .catch(() => { if (vivo) setLista({ fase: 'error' }); });
    return () => { vivo = false; };
  }, [abierto, recargaLista, fijarConteo]);

  // Al abrir, el foco va al título del panel.
  useEffect(() => {
    if (abierto) panelRef.current?.querySelector<HTMLElement>(`#${ID_TITULO}`)?.focus();
  }, [abierto]);

  /** POST optimista del conteo; quien llama quita (y repone) sus filas. Rechaza si el servidor falla. */
  const enviarVistos = async (ids: string[]): Promise<void> => {
    if (ids.length === 0) return;
    const antes = previo.current;
    if (antes != null) fijarConteo(Math.max(0, antes - ids.length), false);
    try {
      await avisosApi.marcarVisto(ids);
    } catch (e) {
      if (antes != null) fijarConteo(antes, false);
      toastError(ERROR_VISTO, undefined, { id: 'avisos-visto' });
      throw e;
    }
    contar(true);
  };

  const marcarEnPanel = (ids: string[]) => {
    if (lista.fase !== 'listo') return;
    const quitados = lista.avisos.filter((a) => ids.includes(a.id));
    if (quitados.length === 0) return;
    setLista({ fase: 'listo', avisos: lista.avisos.filter((a) => !ids.includes(a.id)) });
    enviarVistos(quitados.map((a) => a.id)).catch(() => {
      setLista((l) => (l.fase === 'listo'
        ? { fase: 'listo', avisos: [...l.avisos.filter((a) => !ids.includes(a.id)), ...quitados].sort(masReciente) }
        : l));
    });
  };

  const ir = (a: AvisoUsuarioDto) => {
    if (a.vistoEn == null) {
      if (lista.fase === 'listo' && lista.avisos.some((x) => x.id === a.id)) marcarEnPanel([a.id]);
      else enviarVistos([a.id]).catch(() => undefined);
    }
    onCerrar();
    setBitacora(false);
    navigate(destinoAviso(a).ruta);
  };

  const sinVer = lista.fase === 'listo' ? lista.avisos : [];
  const visibles = sinVer.slice(0, VISIBLES);
  const total = Math.max(noVistos ?? 0, sinVer.length);
  const mas = total - visibles.length;
  const etiqueta = noVistos == null ? 'Avisos' : noVistos === 0 ? 'Avisos, ninguno sin ver' : `Avisos, ${noVistos} sin ver`;
  const vacioDetalle = soloSoporte
    ? 'Aquí te avisamos cuando llegue un ticket, te asignen uno o cambie uno tuyo.'
    : esMensajero
    ? 'Aquí le avisamos cuando le asignen una parada o una entrega.'
    : esCoordinador
      ? 'Aquí le avisamos lo de su proveedor: OT cerradas, novedades de la ruta y llegadas a FLIT.'
      : 'Aquí le avisamos cuando se cierre una OT, llegue algo a FLIT, se firme una entrega o algo pase de su plazo.';

  return (
    <div className="menu-ancla">
      <button ref={botonRef} type="button" className="icono-btn" data-menu="avisos" aria-label={etiqueta}
        aria-haspopup="dialog" aria-expanded={abierto} aria-controls={abierto ? ID_PANEL : undefined} onClick={onAlternar}>
        <span className="kico" aria-hidden="true"><Icono nombre="campana" /></span>
        {noVistos != null && noVistos > 0 && (
          // El par accesible del botón «Cerrar sesión» (blanco sobre --kit-naranja-boton), no el naranja del kit (§9.1).
          <span className="punto punto--accesible" aria-hidden="true">{noVistos > 99 ? '99+' : noVistos}</span>
        )}
      </button>
      <span className="sr-only" aria-live="polite">{anuncio}</span>

      {abierto && (
        <div ref={panelRef} id={ID_PANEL} role="dialog" aria-modal="false" aria-labelledby={ID_TITULO}
          className="menu-flotante menu-avisos w-[min(26rem,calc(100vw-1rem))] p-0!">
          <div className="flex items-baseline justify-between gap-3 border-b border-[color:var(--color-border)] px-4 pb-2.5 pt-3">
            <h2 id={ID_TITULO} tabIndex={-1} className="m-0 text-base font-semibold text-[color:var(--color-text-primary)] outline-none">Avisos</h2>
            {lista.fase === 'listo' && (
              <span className="text-xs text-[color:var(--color-text-secondary)]">{total === 0 ? 'Todo visto' : `${total} sin ver`}</span>
            )}
          </div>
          <div className="max-h-[min(28rem,calc(100vh-12rem))] overflow-y-auto px-4 py-1">
            {lista.fase === 'cargando' && <Esqueleto />}
            {lista.fase === 'error' && (
              <div role="alert" className="py-4 text-sm">
                <p className="m-0 font-semibold text-[color:var(--color-text-primary)]">No pudimos cargar sus avisos.</p>
                <p className="m-0 mt-1 text-[color:var(--color-text-secondary)]">Revise la conexión e intente de nuevo.</p>
                <button type="button" className={`${flitBtnSecondarySm} mt-3 max-sm:min-h-11`} onClick={() => setRecargaLista((x) => x + 1)}>
                  <Icono nombre="reintento" size={16} /> Reintentar
                </button>
              </div>
            )}
            {lista.fase === 'listo' && sinVer.length === 0 && (
              <div className="py-5 text-center">
                <span aria-hidden="true" className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full bg-[var(--kit-hover)] text-[color:var(--color-action)]">
                  <Icono nombre="check" size={20} />
                </span>
                <p className="m-0 text-sm font-semibold text-[color:var(--color-text-primary)]">No tiene avisos sin ver.</p>
                <p className="m-0 mt-1 text-xs text-[color:var(--color-text-secondary)]">{vacioDetalle}</p>
              </div>
            )}
            {lista.fase === 'listo' && sinVer.length > 0 && (
              <ul className="m-0 list-none p-0" aria-label="Avisos sin ver">
                {visibles.map((a) => <FilaAviso key={a.id} a={a} ahora={ahora} onIr={ir} onVisto={(x) => marcarEnPanel([x.id])} />)}
              </ul>
            )}
            {lista.fase === 'listo' && mas > 0 && (
              <p className="m-0 pb-2 text-xs text-[color:var(--color-text-secondary)]">Y {mas} más en «Ver todos».</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--color-border)] px-4 py-2.5">
            <button type="button" className="enlace-btn w-auto! min-h-9! px-2! text-sm font-semibold! max-sm:min-h-11!"
              onClick={() => { onCerrar(); setBitacora(true); }}>
              Ver todos los avisos
            </button>
            {lista.fase === 'listo' && visibles.length > 0 && (
              <button type="button" className={`${flitBtnSecondarySm} max-sm:min-h-11`} onClick={() => marcarEnPanel(visibles.map((a) => a.id))}>
                <Icono nombre="doble-check" size={16} />
                {visibles.length === 1 ? 'Marcar como visto' : `Marcar los ${visibles.length} como vistos`}
              </button>
            )}
          </div>
        </div>
      )}

      {bitacora && (
        <Suspense fallback={null}>
          <BitacoraAvisos esMensajero={esMensajero} soloSoporte={soloSoporte} restoreFocusRef={botonRef} onCerrar={() => setBitacora(false)} onIr={ir}
            onVisto={(a) => enviarVistos([a.id])} />
        </Suspense>
      )}
    </div>
  );
}
