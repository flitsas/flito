// Torre de control del cliente por enlace sin login (Épica #14682, B2; ADR-0058; UX aprobada 2026-12-09).
// Ruta pública `/torre-cliente#<token>`: fuera de ProtectedRoute, sin sesión.
//
// Ley 1581 / AGENTS §14: el token se lee SOLO del fragmento, se valida con la forma de 43 caracteres base64url,
// vive en el estado de la página y viaja en el BODY (sin navigate, sin query, sin path, sin storage). El fragmento se
// QUEDA en la barra (decisión de David, 2026-12-09) para que recargar y los favoritos funcionen: el navegador nunca lo
// envía al servidor ni en el Referer. Hash ausente o mal formado = la misma pantalla que un 404, sin llamar al API.
// Nada se escribe en consola.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  TOKEN_TORRE_CLIENTE_RE,
  type BloquesTorreCliente,
  type RangoFechasTorreCliente,
  type RangoTorreClienteBody,
  type RespuestaTorreCliente,
} from '@operaciones/shared-types';
import LayoutPublico from '../components/flit/LayoutPublico';
import InlineAlert from '../components/flit/InlineAlert';
import { claseBoton } from '../components/flit/GradientButton';
import {
  consultarTorreCliente, detalleTorreCliente, exportarDetalleTorreCliente, exportarTorreCliente, mensajeErrorTorreCliente,
} from '../lib/torreClientePublica';
import { BotonTemaTorreCliente, useTemaTorreCliente } from '../components/torre-cliente/TemaTorreCliente';
import { AbrirDetalleContexto, TituloSeccion, horaBogota, rangoCorto, rangoLargo, fmt, type AperturaDetalle } from '../components/torre-cliente/piezas';
import BloqueAlertas from '../components/torre-cliente/BloqueAlertas';
import BloqueIndicadores from '../components/torre-cliente/BloqueIndicadores';
import { BloqueAntiguedad, BloqueAvance, BloqueTendencia } from '../components/torre-cliente/BloqueGraficas';
import { BloquePorCompania, BloquePorEstado, BloquePorGestor, BloquePorOrganismo, BloquePorTipo } from '../components/torre-cliente/TablaTorreCliente';
import BloqueServicios from '../components/torre-cliente/BloqueServicios';
import PanelDetalle from '../components/torre-cliente/PanelDetalle';
import { PeriodoTorreCliente } from '../components/torre-cliente/PeriodoTorreCliente';
import { BotonExcelTorre, useDescargaExcelTorre } from '../components/torre-cliente/ExcelTorreCliente';
import BloqueMisTramites from '../components/torre-cliente/BloqueMisTramites';

type ClaveBloque = keyof BloquesTorreCliente;
type EstadoPagina =
  | { tipo: 'cargando' }
  | { tipo: 'invalido' }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'respuesta'; r: RespuestaTorreCliente };

function leerToken(): string | null {
  const h = window.location.hash.replace(/^#/, '');
  return TOKEN_TORRE_CLIENTE_RE.test(h) ? h : null;
}

/** `<meta>` del canal público mientras la página vive (referrer y robots); se restauran al salir. */
function useMetaPublica() {
  useEffect(() => {
    const previoTitulo = document.title;
    document.title = 'Torre de control · FLITO';
    const restaurar = (['referrer', 'robots'] as const).map((nombre) => {
      const valor = nombre === 'referrer' ? 'no-referrer' : 'noindex, nofollow';
      let meta = document.head.querySelector<HTMLMetaElement>(`meta[name="${nombre}"]`);
      const creada = !meta;
      const previo = meta?.content ?? null;
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = nombre;
        document.head.appendChild(meta);
      }
      meta.content = valor;
      const m = meta;
      return () => { if (creada) m.remove(); else if (previo !== null) m.content = previo; };
    });
    return () => { document.title = previoTitulo; restaurar.forEach((f) => f()); };
  }, []);
}

function Cabecera({ titulo, children, acciones }: { titulo: ReactNode; children?: ReactNode; acciones?: ReactNode }) {
  return (
    <div className="page-header kit-header--sin-ilus">
      <div className="page-header__texto min-w-0">
        <h1>{titulo}</h1>
        {children}
      </div>
      {acciones && <div className="page-header__acciones">{acciones}</div>}
    </div>
  );
}

function Etiqueta({ tono, children }: { tono: 'ok' | 'neutro'; children: ReactNode }) {
  return <span className="kit-etiqueta" data-tono={tono}><span className="kit-etiqueta__punto" aria-hidden="true" />{children}</span>;
}

function AvisoPagina({ icono, titulo, texto, alerta = false, accion }: { icono: ReactNode; titulo: string; texto: string; alerta?: boolean; accion?: ReactNode }) {
  return (
    <section className="card m-0!">
      <div className="kit-vacio" data-kit={alerta ? 'error' : 'vacio'} role={alerta ? 'alert' : 'status'}>
        <span className="kit-disco grid h-[72px] w-[72px] place-items-center">
          <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">{icono}</svg>
        </span>
        <p className="text-[color:var(--color-text-primary)]"><strong>{titulo}</strong></p>
        <small>{texto}</small>
        {accion}
      </div>
    </section>
  );
}

const ICONO_ENLACE = <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /><path d="M4 4l16 16" /></>;
const ICONO_NUBE = <><path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z" /><path d="M12 10v3.5M12 16v.01" /></>;
const ICONO_CANDADO = <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>;
const ICONO_BARRAS = <path d="M4 19h16M7 16V9M12 16V5M17 16v-4" />;

/** Copy del error del panel de detalle en el enlace público (el mismo que antes de inyectar `cargar`, Épica #14911). */
function mensajeErrorDetalle(e: unknown): string | null {
  const m = mensajeErrorTorreCliente(e);
  if (!m) return null;
  return m.tipo === 'enlace_no_valido' ? 'Este enlace ya no es válido. Pida el enlace vigente a su contacto en FLITO.' : m.mensaje;
}

export default function PublicTorreCliente() {
  const [token] = useState<string | null>(leerToken);
  const [tema, alternarTema] = useTemaTorreCliente();
  useMetaPublica();

  useEffect(() => {
    // Pegar otro enlace en la misma pestaña solo cambia el fragmento (no recarga): se recarga para leer el token nuevo.
    const alCambiarFragmento = () => { if (leerToken()) window.location.reload(); };
    window.addEventListener('hashchange', alCambiarFragmento);
    return () => window.removeEventListener('hashchange', alCambiarFragmento);
  }, []);

  const [estado, setEstado] = useState<EstadoPagina>(token ? { tipo: 'cargando' } : { tipo: 'invalido' });
  const [recargando, setRecargando] = useState(false);
  const [errorRecarga, setErrorRecarga] = useState<string | null>(null);
  const [errorRango, setErrorRango] = useState<string | null>(null);
  const [bloquesCargando, setBloquesCargando] = useState<ReadonlySet<ClaveBloque>>(new Set());
  const [apertura, setApertura] = useState<AperturaDetalle | null>(null);
  const [concesionAbierta, setConcesionAbierta] = useState(false);
  const ultimoRango = useRef<RangoTorreClienteBody>({});
  const ctrlRef = useRef<AbortController | null>(null);
  const excel = useDescargaExcelTorre('torre-cliente-excel');
  // «Mis trámites» (L1): el atajo hace scroll + foco al `h2` y fuerza la carga perezosa. Nunca `href="#…"`: el hash es el token.
  const tituloMisTramites = useRef<HTMLHeadingElement>(null);
  const [cargarMisTramites, setCargarMisTramites] = useState(false);
  const irAMisTramites = () => {
    setCargarMisTramites(true);
    tituloMisTramites.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    tituloMisTramites.current?.focus({ preventScroll: true });
  };
  const enlaceNoValido = useCallback(() => setEstado({ tipo: 'invalido' }), []);

  const consultar = useCallback((rango: RangoTorreClienteBody, conDatos: boolean) => {
    if (!token) return;
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    if (conDatos) setRecargando(true); else setEstado({ tipo: 'cargando' });
    setErrorRecarga(null);
    consultarTorreCliente({ token, ...rango }, ctrl.signal)
      .then((r) => {
        if (ctrl.signal.aborted) return;
        ultimoRango.current = rango;
        setErrorRango(null);
        setEstado({ tipo: 'respuesta', r });
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        const m = mensajeErrorTorreCliente(e);
        if (!m) return;
        if (m.tipo === 'enlace_no_valido') setEstado({ tipo: 'invalido' });
        else if (m.tipo === 'rango_excedido') setErrorRango(m.mensaje);
        else if (conDatos) setErrorRecarga(m.mensaje);
        else setEstado({ tipo: 'error', mensaje: m.mensaje });
      })
      .finally(() => { if (ctrlRef.current === ctrl) setRecargando(false); });
  }, [token]);

  useEffect(() => {
    consultar({}, false);
    return () => ctrlRef.current?.abort();
  }, [consultar]);

  const resp = estado.tipo === 'respuesta' ? estado.r : null;
  const activa = resp?.estado === 'activa' ? resp : null;
  const conDatos = resp !== null && resp.estado !== 'inactiva';

  /** Reintento de UN bloque (RN-11): se vuelve a consultar y solo se reemplaza ese sobre. */
  const reintentarBloque = useCallback((clave: ClaveBloque) => {
    if (!token) return;
    setBloquesCargando((s) => new Set(s).add(clave));
    consultarTorreCliente({ token, ...ultimoRango.current })
      .then((r) => {
        if (r.estado !== 'activa') return;
        setEstado((prev) => {
          if (prev.tipo !== 'respuesta' || prev.r.estado !== 'activa') return prev;
          return { tipo: 'respuesta', r: { ...prev.r, bloques: { ...prev.r.bloques, [clave]: r.bloques[clave] } } };
        });
      })
      .catch(() => { /* el bloque sigue en su estado de error, con su reintento */ })
      .finally(() => setBloquesCargando((s) => { const n = new Set(s); n.delete(clave); return n; }));
  }, [token]);

  const rangoDetalle = useMemo<RangoTorreClienteBody>(
    () => (resp && resp.estado !== 'inactiva' ? { desde: resp.rango.desde, hasta: resp.rango.hasta } : {}),
    [resp],
  );
  const cargando = (k: ClaveBloque) => recargando || bloquesCargando.has(k);
  const reintentar = (k: ClaveBloque) => () => reintentarBloque(k);
  const ocupado = estado.tipo === 'cargando' || recargando;

  const alCambiarRango = (r: RangoFechasTorreCliente) => consultar(r, conDatos);

  let contenido: ReactNode;
  if (estado.tipo === 'invalido') {
    contenido = (
      <>
        <Cabecera titulo="Torre de control" />
        <AvisoPagina icono={ICONO_ENLACE} titulo="Este enlace no es válido." texto="Puede que lo hayan cambiado. Pida el enlace vigente a su contacto en FLITO." />
      </>
    );
  } else if (estado.tipo === 'error') {
    contenido = (
      <>
        <Cabecera titulo="Torre de control" />
        <AvisoPagina alerta icono={ICONO_NUBE} titulo="No pudimos cargar la torre de control." texto={estado.mensaje}
          accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => consultar(ultimoRango.current, false)}>Reintentar</button>} />
      </>
    );
  } else if (estado.tipo === 'cargando') {
    contenido = (
      <div className="flex flex-col gap-4" role="status" aria-busy="true" aria-label="Cargando la torre de control">
        <div className="page-header kit-header--sin-ilus"><div className="page-header__texto flex flex-col gap-2">
          <div className="kit-esqueleto h-[1.6em] w-[22rem] max-w-full" /><div className="kit-esqueleto h-[1em] w-64 max-w-full" />
        </div></div>
        <div className="kit-esqueleto h-24" />
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="kit-esqueleto h-[150px]" />)}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="kit-esqueleto h-[190px]" />)}
        </div>
      </div>
    );
  } else if (resp?.estado === 'inactiva') {
    contenido = (
      <>
        <Cabecera titulo={resp.cliente.nombre}><div className="mt-2 flex flex-wrap items-center gap-2"><Etiqueta tono="neutro">Torre inactiva</Etiqueta></div></Cabecera>
        <AvisoPagina icono={ICONO_CANDADO} titulo="La torre de control de este cliente está inactiva." texto="Cuando FLITO la active, verá aquí sus cifras con este mismo enlace." />
      </>
    );
  } else if (resp) {
    const cliente = resp.cliente;
    const ind = activa?.bloques.indicadores.estado === 'ok' ? activa.bloques.indicadores.datos : null;
    const otras = cliente.companias.filter((c) => c !== cliente.nombre);
    // Excel (UX §4.7): solo con la torre activa y con datos; el MISMO rango que la consulta vigente.
    const botonExcel = activa && (
      <BotonExcelTorre testId="torre-excel" preparando={excel.preparando} className="w-full lg:w-auto"
        onClick={() => {
          if (!token) return;
          const { desde, hasta } = activa.rango;
          void excel.descargar(() => exportarTorreCliente({ token, desde, hasta }),
            `Listo: se descargó el Excel ${rangoLargo(activa.rango).replace(/^D/, 'd').replace(/^E/, 'e')}.`);
        }} />
    );
    contenido = (
      <>
        <Cabecera titulo={cliente.nombre} acciones={botonExcel}>
          {activa && (
            <p className="m-0">
              {ind ? (
                <>
                  {rangoLargo(activa.rango)}: <strong>{fmt(ind.aprobados.valor)} trámites aprobados y {fmt(ind.creados.valor)} creados</strong>.
                  {ind.tiempoAprobacion.medianaDias !== null && <> La mitad se aprobó en {fmt(Math.round(ind.tiempoAprobacion.medianaDias))} días o menos.</>}
                </>
              ) : 'Cómo van sus trámites con FLITO en el periodo que elija.'}
              <br />Toque cualquier cifra para ver qué trámites la forman.
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Etiqueta tono="ok">Torre activa</Etiqueta>
            {cliente.esCabeza && cliente.companias.length > 0 && (
              <button type="button" className="enlace-btn" aria-expanded={concesionAbierta} aria-controls="torre-concesion" onClick={() => setConcesionAbierta((v) => !v)}>
                Concesión: {cliente.companias.length} compañías <span aria-hidden="true" className={`transition-transform ${concesionAbierta ? 'rotate-180' : ''}`}>▾</span>
              </button>
            )}
            {activa && (
              <button type="button" className="enlace-btn" onClick={irAMisTramites} data-testid="atajo-mis-tramites">
                Ver mis trámites y soportes <span aria-hidden="true">↓</span>
              </button>
            )}
            {activa && <span className="nota text-[color:var(--color-text-secondary)]">Actualizado hoy a las {horaBogota(activa.generadoEn)}</span>}
          </div>
          {cliente.esCabeza && (
            <p id="torre-concesion" hidden={!concesionAbierta} className="m-0 mt-2 text-sm text-[color:var(--color-text-secondary)]">
              {cliente.nombre} (cabeza){otras.length ? ` · ${otras.join(' · ')}` : ''}
            </p>
          )}
        </Cabecera>

        <PeriodoTorreCliente rango={resp.rango} hoy={resp.hoy} periodoAnterior={activa?.periodoAnterior ?? null}
          errorRango={errorRango} setErrorRango={setErrorRango} alCambiar={alCambiarRango} />
        {errorRango && (
          <InlineAlert tono="info">Las cifras corresponden al último periodo válido: {rangoCorto(resp.rango)}.</InlineAlert>
        )}
        {errorRecarga && (
          <InlineAlert tono="danger" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => consultar(ultimoRango.current, true)}>Reintentar</button>}>
            No pudimos actualizar el periodo. {errorRecarga}
          </InlineAlert>
        )}

        {resp.estado === 'sin_datos' && (
          <AvisoPagina icono={ICONO_BARRAS} titulo="Sin datos para este cliente."
            texto="Todavía no hay trámites, SOAT, impuestos ni derechos de tránsito registrados en FLITO. Cuando los haya, aparecerán aquí." />
        )}

        {activa && (
          <>
            <BloqueAlertas bloque={activa.bloques.alertas} cargando={cargando('alertas')} alReintentar={reintentar('alertas')} />
            <section aria-label="Cómo va el periodo" className="flex flex-col gap-3">
              <TituloSeccion titulo="Cómo va el periodo" detalle={`${rangoCorto(activa.rango)} · comparado con ${rangoCorto(activa.periodoAnterior)}`} />
              <BloqueIndicadores bloque={activa.bloques.indicadores} cargando={cargando('indicadores')} alReintentar={reintentar('indicadores')} />
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <BloqueTendencia bloque={activa.bloques.tendencia} cargando={cargando('tendencia')} alReintentar={reintentar('tendencia')} />
                <BloqueAvance bloque={activa.bloques.avance} cargando={cargando('avance')} alReintentar={reintentar('avance')} />
              </div>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <BloquePorOrganismo bloque={activa.bloques.porOrganismo} cargando={cargando('porOrganismo')} alReintentar={reintentar('porOrganismo')} />
                <BloqueAntiguedad bloque={activa.bloques.antiguedad} cargando={cargando('antiguedad')} alReintentar={reintentar('antiguedad')} />
              </div>
              <div className={`grid grid-cols-1 gap-3 md:grid-cols-2 ${activa.bloques.porCompania ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
                <BloquePorEstado bloque={activa.bloques.porEstado} cargando={cargando('porEstado')} alReintentar={reintentar('porEstado')} />
                <BloquePorTipo bloque={activa.bloques.porTipo} cargando={cargando('porTipo')} alReintentar={reintentar('porTipo')} />
                <BloquePorGestor bloque={activa.bloques.porGestor} cargando={cargando('porGestor')} alReintentar={reintentar('porGestor')} />
                {activa.bloques.porCompania && (
                  <BloquePorCompania bloque={activa.bloques.porCompania} cargando={cargando('porCompania')} alReintentar={reintentar('porCompania')} />
                )}
              </div>
            </section>
            <section aria-label="SOAT, impuestos y derechos de tránsito" className="flex flex-col gap-3">
              <TituloSeccion titulo="SOAT, impuestos y derechos de tránsito" detalle="Lo que FLITO gestiona para su flota" />
              <BloqueServicios soat={activa.bloques.soat} impuestos={activa.bloques.impuestos} derechos={activa.bloques.derechos}
                cargando={cargando} alReintentar={reintentarBloque} />
            </section>
            {token && (
              <BloqueMisTramites token={token} rango={activa.rango} tituloRef={tituloMisTramites} cargarYa={cargarMisTramites}
                alEnlaceNoValido={enlaceNoValido} />
            )}
            <footer className="flex flex-wrap gap-x-6 gap-y-2 border-t border-[var(--color-border)] pt-3 text-xs text-[color:var(--color-text-tertiary)]">
              <span>Solo trámites de {cliente.nombre}{otras.length ? ` y su concesión: ${otras.join(', ')}` : ''}.</span>
              <span>Cada detalle sale de la misma consulta que su cifra.</span>
            </footer>
          </>
        )}
      </>
    );
  }

  return (
    <LayoutPublico producto="Torre de control" ancho={1240} acciones={<BotonTemaTorreCliente tema={tema} alternar={alternarTema} />}>
      <AbrirDetalleContexto.Provider value={setApertura}>
        <div className="flex flex-col gap-4" aria-busy={ocupado}>{contenido}</div>
        {apertura && token && (
          <PanelDetalle rango={rangoDetalle} apertura={apertura} onClose={() => setApertura(null)}
            cargar={(pedido, signal) => detalleTorreCliente({ token, ...pedido }, signal)}
            exportar={(pedido) => exportarDetalleTorreCliente({ token, ...pedido })}
            mensajeError={mensajeErrorDetalle} />
        )}
      </AbrirDetalleContexto.Provider>
    </LayoutPublico>
  );
}
