// «Mis trámites» de la torre pública del cliente (Épica #14682, PR3; UX docs/ux/epica-14682-mis-tramites.md, aprobada
// por David el 2026-12-11: L1, Z1, Q1, Q2 y mapa de etiquetas de estado).
//
// - Carga perezosa: `/tramites` comparte limitador con el detalle, así que no se pide hasta que el bloque se acerca a la
//   vista (`IntersectionObserver`, ~400 px) o se toca el atajo de la cabecera (`cargarYa`). `AbortController` por pedido.
// - Cuatro estados (regla 9): cargando (esqueleto; en recarga, filas previas con `aria-busy`), error (primera carga o
//   recarga, con reintento), dos vacíos (periodo y búsqueda) y lleno.
// - Selección: `Map<id, fila>`; persiste al paginar y al buscar, se borra al cambiar el periodo (aviso `aria-live`).
//   Tope `ZIP_SOPORTES_MAX_REGISTROS` en cliente (el 400 del API es la red).
// - ZIP (ajuste 2026-12-17): un archivo por soporte en una carpeta por trámite; «Seleccionar todos los del periodo»
//   (`useSeleccionPeriodo`) reemplaza la selección con hasta 300 trámites del API; tras la descarga, si el servidor
//   declara faltantes (cabeceras), el aviso persistente lleva las cifras; si todo entró, un toast corto.
// - Ley 1581 / AGENTS §14: token y placa solo en el body (los pone `lib/torreClientePublica.ts`).
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import {
  TAMANOS_PAGINA_TORRE_CLIENTE,
  ZIP_SOPORTES_MAX_REGISTROS,
  type RangoFechasTorreCliente,
  type ResultadoTramitesTorreCliente,
  type TamanoPaginaTorreCliente,
  type TramiteTorreCliente,
} from '@operaciones/shared-types';
import InlineAlert from '../flit/InlineAlert';
import Paginacion from '../flit/Paginacion';
import StatusChip from '../flit/StatusChip';
import GradientButton, { claseBoton } from '../flit/GradientButton';
import { Icono } from '../flit/kit/Icono';
import { toastError, toastOk } from '../flit/ToastFlito';
import {
  descargarSoporteTorreCliente, listarTramitesTorreCliente, mensajeErrorSoporteTorreCliente, mensajeErrorTorreCliente,
} from '../../lib/torreClientePublica';
import { TituloSeccion, fechaCorta, rangoCorto } from './piezas';
import ChipSoporte from './ChipSoporte';
import BarraSeleccionZip from './BarraSeleccionZip';
import ModalZipSoportes from './ModalZipSoportes';
import { useSeleccionPeriodo } from './useSeleccionPeriodo';
import {
  avisoDeZip, chipsDeFila, esSinSoportes, etiquetaEstado, placaDe, plural, tieneZip, tonoEstado, tramiteDe, type ChipDeFila,
} from './soportesTorreCliente';

const PLACA_RE = /^[A-Z0-9]{3,7}$/;
const CLASE_ROTULO = 'text-xs font-semibold text-[color:var(--color-text-secondary)]';
const CLASE_CASILLA = 'h-4 w-4 accent-[var(--kit-azul)] disabled:cursor-not-allowed disabled:opacity-40';
const ID_TOAST_SOPORTE = 'torre-cliente-soporte';
const AVISO_PERIODO = 'Se quitó la selección porque cambió el periodo.';
const AVISO_TOPE = `Llegó al máximo de ${ZIP_SOPORTES_MAX_REGISTROS} trámites por ZIP. Quite algunos para marcar otros.`;

type Seleccion = ReadonlyMap<string, TramiteTorreCliente>;

function Soportes({ fila, alDescargar }: { fila: TramiteTorreCliente; alDescargar: (f: TramiteTorreCliente, c: ChipDeFila) => Promise<void> }) {
  if (fila.soportes.length === 0) {
    return esSinSoportes(fila)
      ? <span className="text-sm text-[color:var(--color-text-tertiary)]">Sin soportes</span>
      : <span className="inline-flex items-center gap-1.5 text-sm text-[color:var(--color-text-tertiary)]"><Icono nombre="reloj" size={14} />En gestión</span>;
  }
  return (
    <div className="flex min-w-0 flex-wrap justify-end gap-2 lg:justify-start">
      {chipsDeFila(fila).map((c) => <ChipSoporte key={c.s.id} fila={fila} chip={c} alDescargar={alDescargar} />)}
    </div>
  );
}

/**
 * Aviso con una acción debajo del texto en móvil (con la acción como hermana del texto, `InlineAlert` la deja en una
 * columna de ~90 px y el mensaje se parte palabra por palabra a 375 px) y a su derecha desde `sm`.
 */
function AvisoConAccion({ tono, etiqueta, alPulsar, children }: {
  tono: 'info' | 'warn' | 'danger'; etiqueta: string; alPulsar: () => void; children: ReactNode;
}) {
  return (
    <InlineAlert tono={tono}>
      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0">{children}</div>
        <button type="button" className={claseBoton('secondary', 'sm', 'shrink-0')} onClick={alPulsar}>{etiqueta}</button>
      </div>
    </InlineAlert>
  );
}

function Esqueleto() {
  return (
    <div className="flex flex-col gap-2" role="status" aria-busy="true" aria-label="Cargando sus trámites" data-testid="mis-tramites-cargando">
      <div className="flex flex-wrap gap-3"><div className="kit-esqueleto h-11 w-56 max-w-full" /><div className="kit-esqueleto h-11 w-32" /></div>
      {Array.from({ length: 8 }, (_, i) => <div key={i} className="kit-esqueleto h-11" />)}
    </div>
  );
}

export default function BloqueMisTramites({ token, rango, tituloRef, cargarYa, alEnlaceNoValido }: {
  token: string;
  /** Rango vigente de la página: cambiarlo recarga la lista desde la página 1 y borra la selección. */
  rango: RangoFechasTorreCliente;
  tituloRef: RefObject<HTMLHeadingElement>;
  /** El atajo de la cabecera fuerza la carga aunque el bloque no esté cerca de la vista. */
  cargarYa: boolean;
  /** Un 404 en cualquiera de los tres endpoints = el mismo «enlace no válido» de la página. */
  alEnlaceNoValido: () => void;
}) {
  const seccionRef = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [tamano, setTamano] = useState<TamanoPaginaTorreCliente>(25);
  const [placaEscrita, setPlacaEscrita] = useState('');
  const [placa, setPlaca] = useState('');
  const [avisoPlaca, setAvisoPlaca] = useState<string | null>(null);
  const [datos, setDatos] = useState<ResultadoTramitesTorreCliente | null>(null);
  const [totalPeriodo, setTotalPeriodo] = useState<number | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [sel, setSel] = useState<Seleccion>(() => new Map());
  const [avisoPeriodo, setAvisoPeriodo] = useState(false);
  const [modal, setModal] = useState(false);
  const [avisoZip, setAvisoZip] = useState<string | null>(null);
  const botonZip = useRef<HTMLButtonElement>(null);
  const cabecera = useRef<HTMLInputElement>(null);
  const cabeceraMovil = useRef<HTMLInputElement>(null);
  const ctrlRef = useRef<AbortController | null>(null);
  const rangoPrevio = useRef(`${rango.desde}|${rango.hasta}`);
  const selRef = useRef<Seleccion>(sel);
  useEffect(() => { selRef.current = sel; }, [sel]);
  const seleccion = useMemo(() => [...sel.values()], [sel]);

  // «Seleccionar todos los del periodo»: las filas del API reemplazan la selección (con el tope del ZIP).
  const reemplazarSeleccion = useCallback((filas: readonly TramiteTorreCliente[]) => {
    setAvisoPeriodo(false);
    setAvisoZip(null);
    setSel(new Map(filas.filter(tieneZip).slice(0, ZIP_SOPORTES_MAX_REGISTROS).map((f) => [f.id, f])));
  }, []);
  const todosPeriodo = useSeleccionPeriodo({ token, rango, placa, alFilas: reemplazarSeleccion, alEnlaceNoValido });

  // Carga perezosa: el bloque está al final de la página.
  useEffect(() => {
    if (visible) return undefined;
    if (cargarYa) { setVisible(true); return undefined; }
    const el = seccionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return undefined; }
    const obs = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting)) { setVisible(true); obs.disconnect(); }
    }, { rootMargin: '400px 0px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [visible, cargarYa]);

  // Cambio de periodo: página 1, sin selección (con aviso) y el total del periodo se vuelve a contar.
  useEffect(() => {
    const clave = `${rango.desde}|${rango.hasta}`;
    if (clave === rangoPrevio.current) return;
    rangoPrevio.current = clave;
    setPagina(1);
    setTotalPeriodo(null);
    setAvisoZip(null);
    if (selRef.current.size > 0) { setSel(new Map()); setAvisoPeriodo(true); }
  }, [rango.desde, rango.hasta]);

  const aplicarResultado = useCallback((r: ResultadoTramitesTorreCliente, conPlaca: boolean) => {
    setDatos(r);
    if (!conPlaca) setTotalPeriodo(r.total);
    // La selección guarda la fila completa: se refresca con la versión nueva de las filas que siguen en la página.
    setSel((s) => {
      if (!r.filas.some((f) => s.has(f.id))) return s;
      const n = new Map(s);
      r.filas.forEach((f) => { if (n.has(f.id)) { if (tieneZip(f)) n.set(f.id, f); else n.delete(f.id); } });
      return n;
    });
  }, []);

  const pedirLista = useCallback((signal?: AbortSignal) => listarTramitesTorreCliente({
    token, desde: rango.desde, hasta: rango.hasta, pagina, tamano, ...(placa ? { placa } : {}),
  }, signal), [token, rango.desde, rango.hasta, pagina, tamano, placa]);

  useEffect(() => {
    if (!visible) return undefined;
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setCargando(true);
    setError(null);
    pedirLista(ctrl.signal)
      .then((r) => { if (!ctrl.signal.aborted) aplicarResultado(r, placa !== ''); })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        const m = mensajeErrorTorreCliente(e);
        if (!m) return;
        if (m.tipo === 'enlace_no_valido') { alEnlaceNoValido(); return; }
        setError(m.mensaje);
      })
      .finally(() => { if (ctrlRef.current === ctrl) setCargando(false); });
    return () => ctrl.abort();
  }, [visible, pedirLista, placa, intento, aplicarResultado, alEnlaceNoValido]);

  /** Un soporte uno a uno; ante el 404 se re-pide la lista (si también es 404, el enlace dejó de valer). */
  const descargarSoporte = useCallback(async function descargar(fila: TramiteTorreCliente, chip: ChipDeFila): Promise<void> {
    const placaTxt = placaDe(fila);
    try {
      await descargarSoporteTorreCliente({ token, tramiteId: fila.id, soporteId: chip.s.id }, chip.s.nombreArchivo || 'soporte');
      toastOk(`Listo: se descargó ${chip.def.larga} de ${placaTxt}.`, { id: ID_TOAST_SOPORTE });
    } catch (e) {
      const m = mensajeErrorSoporteTorreCliente(e, chip.def.larga, placaTxt);
      if (m) {
        toastError(m.mensaje, m.reintentable ? () => { void descargar(fila, chip); } : undefined, { id: ID_TOAST_SOPORTE });
        return;
      }
      try {
        const r = await pedirLista();
        aplicarResultado(r, placa !== '');
        toastError('Este soporte ya no está disponible. Actualizamos la lista.', undefined, { id: ID_TOAST_SOPORTE });
      } catch (e2) {
        const m2 = mensajeErrorTorreCliente(e2);
        if (m2?.tipo === 'enlace_no_valido') { alEnlaceNoValido(); return; }
        toastError(`No pudimos descargar ${chip.def.larga} de ${placaTxt}. Intente de nuevo.`, () => { void descargar(fila, chip); }, { id: ID_TOAST_SOPORTE });
      }
    }
  }, [token, pedirLista, aplicarResultado, placa, alEnlaceNoValido]);

  // ── Derivados ───────────────────────────────────────────────────────────────────────────────────────────
  const filas = datos?.filas ?? [];
  const total = datos?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / tamano));
  const marcables = filas.filter(tieneZip);
  const marcadasPagina = marcables.filter((f) => sel.has(f.id)).length;
  const todas = marcables.length > 0 && marcadasPagina === marcables.length;
  const algunas = marcadasPagina > 0 && !todas;
  const tope = sel.size >= ZIP_SOPORTES_MAX_REGISTROS;
  const fuera = [...sel.keys()].filter((id) => !filas.some((f) => f.id === id)).length;
  const sinPedir = datos === null && error === null;
  const vacioPeriodo = datos !== null && datos.total === 0 && placa === '';
  const vacioBusqueda = datos !== null && datos.total === 0 && placa !== '';

  useEffect(() => {
    if (cabecera.current) cabecera.current.indeterminate = algunas;
    if (cabeceraMovil.current) cabeceraMovil.current.indeterminate = algunas;
  });

  const alternar = (f: TramiteTorreCliente) => {
    setAvisoPeriodo(false);
    setAvisoZip(null);
    setSel((m) => {
      const s = new Map(m);
      if (s.has(f.id)) s.delete(f.id); else if (s.size < ZIP_SOPORTES_MAX_REGISTROS) s.set(f.id, f);
      return s;
    });
  };
  const alternarPagina = () => {
    setAvisoPeriodo(false);
    setAvisoZip(null);
    setSel((m) => {
      const s = new Map(m);
      if (todas) marcables.forEach((f) => s.delete(f.id));
      else marcables.forEach((f) => { if (s.size < ZIP_SOPORTES_MAX_REGISTROS) s.set(f.id, f); });
      return s;
    });
  };
  const quitar = () => {
    setSel(new Map());
    setAvisoZip(null);
    todosPeriodo.limpiar();
    // Foco a la casilla de cabecera visible (la de la tabla en escritorio; «Seleccionar esta página» en tarjetas).
    const destino = cabecera.current?.offsetParent ? cabecera.current : cabeceraMovil.current;
    destino?.focus();
  };
  const aplicarPlaca = (v: string) => {
    if (v === '' || PLACA_RE.test(v)) { setAvisoPlaca(null); setPagina(1); setPlaca(v); }
    else setAvisoPlaca('Escriba al menos 3 caracteres de la placa (letras y números).');
  };
  const alBuscar = (e: FormEvent) => { e.preventDefault(); aplicarPlaca(placaEscrita); };
  const borrarBusqueda = () => { setPlacaEscrita(''); aplicarPlaca(''); };
  const cambiarPeriodo = () => document.getElementById('torre-desde')?.focus();

  const n = totalPeriodo;
  const detalle = n === null
    ? `Creados · ${rangoCorto(rango)} · todos los estados`
    : `${plural(n, 'trámite creado', 'trámites creados')} · ${rangoCorto(rango)} · todos los estados`;
  const recargando = cargando && datos !== null;
  const aviso = avisoPeriodo ? AVISO_PERIODO : tope ? AVISO_TOPE : null;

  let cuerpo;
  if (sinPedir || (cargando && datos === null)) {
    cuerpo = <Esqueleto />;
  } else if (datos === null) {
    cuerpo = (
      <InlineAlert tono="danger" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setIntento((i) => i + 1)}>Reintentar</button>}>
        No pudimos cargar sus trámites. {error}
      </InlineAlert>
    );
  } else if (vacioPeriodo && !recargando) {
    cuerpo = (
      <div className="kit-vacio" data-kit="vacio" role="status" data-testid="mis-tramites-vacio-periodo">
        <p className="text-[color:var(--color-text-primary)]"><strong>No hay trámites creados en este periodo.</strong></p>
        <small>La lista muestra los trámites según la fecha en que se crearon. Elija un periodo más amplio para ver los anteriores.</small>
        <button type="button" className={claseBoton('secondary', 'sm')} onClick={cambiarPeriodo}>Cambiar periodo</button>
      </div>
    );
  } else {
    cuerpo = (
      <>
        <form className="flex flex-wrap items-end gap-3" role="search" aria-label="Buscar en mis trámites" onSubmit={alBuscar}>
          <div className="flex min-w-[min(220px,100%)] flex-1 flex-col gap-1.5 sm:flex-none">
            <label htmlFor="mis-tramites-placa" className={CLASE_ROTULO}>Placa</label>
            <input id="mis-tramites-placa" className="control h-11" type="search" autoComplete="off" placeholder="Buscar placa" maxLength={7}
              value={placaEscrita} aria-invalid={avisoPlaca ? true : undefined} aria-describedby={avisoPlaca ? 'mis-tramites-placa-aviso' : undefined}
              onChange={(e) => {
                const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
                setPlacaEscrita(v);
                if (v === '' && placa !== '') aplicarPlaca('');
              }} />
          </div>
          <button type="submit" className={claseBoton('secondary', 'md', 'h-11')}>Buscar</button>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="mis-tramites-tamano" className={CLASE_ROTULO}>Filas por página</label>
            <select id="mis-tramites-tamano" className="control h-11" value={tamano}
              onChange={(e) => { setTamano(Number(e.target.value) as TamanoPaginaTorreCliente); setPagina(1); }}>
              {TAMANOS_PAGINA_TORRE_CLIENTE.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </form>
        {avisoPlaca && <p id="mis-tramites-placa-aviso" role="alert" className="m-0 -mt-2 text-xs text-[color:var(--flit-danger-ink)]">{avisoPlaca}</p>}
        {error && (
          <InlineAlert tono="danger" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setIntento((i) => i + 1)}>Reintentar</button>}>
            No pudimos actualizar la lista. {error}
          </InlineAlert>
        )}

        {vacioBusqueda && !recargando ? (
          <div className="kit-vacio" data-kit="vacio" role="status" data-testid="mis-tramites-vacio-busqueda">
            <p className="text-[color:var(--color-text-primary)]"><strong>Ninguna placa de este periodo empieza por «{placa}».</strong></p>
            <small>Revise la placa o borre la búsqueda. La búsqueda solo mira los trámites creados en el periodo.</small>
            <button type="button" className={claseBoton('secondary', 'sm')} onClick={borrarBusqueda}>Borrar búsqueda</button>
          </div>
        ) : (
          <div className={`flex flex-col gap-4 transition-opacity ${recargando ? 'opacity-60' : ''}`} aria-busy={recargando || undefined}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="inline-flex h-11 items-center gap-2.5 text-sm lg:hidden">
                <input ref={cabeceraMovil} type="checkbox" className={CLASE_CASILLA} checked={todas} disabled={marcables.length === 0} onChange={alternarPagina} />
                Seleccionar esta página
              </label>
              <GradientButton type="button" variant="secondary" className="h-11 w-full sm:w-auto" ocupado={todosPeriodo.buscando}
                data-testid="seleccionar-todos-periodo" onClick={() => { void todosPeriodo.seleccionar(); }}>
                {todosPeriodo.buscando ? 'Seleccionando…' : 'Seleccionar todos los del periodo'}
              </GradientButton>
            </div>
            {todosPeriodo.error && (
              <AvisoConAccion tono="danger" etiqueta="Reintentar" alPulsar={() => { void todosPeriodo.seleccionar(); }}>
                {todosPeriodo.error}
              </AvisoConAccion>
            )}
            {todosPeriodo.aviso && (
              <AvisoConAccion tono={todosPeriodo.aviso.tono} etiqueta="Cerrar aviso" alPulsar={todosPeriodo.cerrarAviso}>
                <span data-testid="aviso-seleccion-periodo">{todosPeriodo.aviso.texto}</span>
              </AvisoConAccion>
            )}
            <div className="tabla-wrap" data-kit="tabla" data-modo="tarjetas">
              <table className="w-full text-sm" aria-label={`Mis trámites, ${rangoCorto(rango)}`} data-testid="tabla-mis-tramites">
                <thead>
                  <tr>
                    <th scope="col" className="w-10">
                      <input ref={cabecera} type="checkbox" className={CLASE_CASILLA} aria-label="Seleccionar los trámites de esta página"
                        checked={todas} disabled={marcables.length === 0} onChange={alternarPagina} />
                    </th>
                    <th scope="col" className="text-left">Placa</th>
                    <th scope="col" className="text-left">Trámite</th>
                    <th scope="col" className="text-left">Estado</th>
                    <th scope="col" className="text-left">Soportes</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f) => {
                    const marcable = tieneZip(f);
                    const marcada = sel.has(f.id);
                    const motivo = marcable ? undefined
                      : f.soportes.length === 0 ? `${placaDe(f)}: todavía no tiene soportes para el ZIP` : `${placaDe(f)}: sus soportes se descargan uno por uno`;
                    const casilla = (
                      <input type="checkbox" className={CLASE_CASILLA} checked={marcada} disabled={!marcable || (tope && !marcada)}
                        aria-label={motivo ?? `Seleccionar ${placaDe(f)}, ${tramiteDe(f)}`} title={motivo} onChange={() => alternar(f)} />
                    );
                    return (
                      <tr key={f.id} aria-selected={marcada} data-testid="fila-mis-tramites" data-id={f.id}>
                        <td className="solo-escritorio w-10 align-top">{casilla}</td>
                        <td data-etiqueta="Placa" className="align-top">
                          <div className="flex items-start gap-2.5">
                            <span className="lg:hidden">{casilla}</span>
                            <div className="flex flex-col text-right lg:text-left">
                              <strong className="whitespace-nowrap">{placaDe(f)}</strong>
                              {f.compania && <span className="text-xs text-[color:var(--color-text-tertiary)]">{f.compania}</span>}
                            </div>
                          </div>
                        </td>
                        <td data-etiqueta="Trámite" className="align-top">
                          <div className="flex flex-col text-right lg:text-left">
                            <span>{tramiteDe(f)}</span>
                            <span className="text-xs text-[color:var(--color-text-tertiary)] lg:whitespace-nowrap">Radicado {f.idFlit} · creado el {fechaCorta(f.creadoEn)}</span>
                          </div>
                        </td>
                        <td data-etiqueta="Estado" className="whitespace-nowrap align-top">
                          {f.estado ? <StatusChip tone={tonoEstado(f.estado)}>{etiquetaEstado(f.estado)}</StatusChip> : <span className="text-[color:var(--color-text-tertiary)]">Sin estado</span>}
                        </td>
                        <td data-etiqueta="Soportes" className="align-top"><Soportes fila={f} alDescargar={descargarSoporte} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Paginacion total={total} page={pagina} totalPaginas={totalPaginas} sustantivo="trámites" singular="trámite"
              onPrev={() => setPagina((p) => Math.max(1, p - 1))} onNext={() => setPagina((p) => Math.min(totalPaginas, p + 1))} />
          </div>
        )}
        <p className="nota m-0 text-[color:var(--color-text-tertiary)]">Sin cédulas, propietarios ni valores. La placa nunca viaja en la dirección de la página.</p>
      </>
    );
  }

  return (
    <section ref={seccionRef} aria-labelledby="mis-tramites-titulo" className="flex scroll-mt-4 flex-col gap-3" data-testid="mis-tramites">
      <TituloSeccion id="mis-tramites-titulo" tituloRef={tituloRef} enfocable titulo="Mis trámites" detalle={detalle} />
      <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">Toque un soporte para descargarlo, o marque varios trámites para descargar sus soportes en un ZIP.</p>

      <div className="card m-0! flex flex-col gap-4 overflow-visible">
        {/* El aviso visible y su anuncio: la región viva queda siempre montada para que el lector la lea al cambiar. */}
        {aviso && <InlineAlert tono="info">{aviso}</InlineAlert>}
        <p className="sr-only" aria-live="polite">{aviso ?? todosPeriodo.anuncio}</p>
        {avisoZip && (
          <AvisoConAccion tono="warn" etiqueta="Cerrar aviso" alPulsar={() => setAvisoZip(null)}>
            <span data-testid="aviso-zip">{avisoZip}</span>
          </AvisoConAccion>
        )}
        {cuerpo}
        {sel.size > 0 && (
          <BarraSeleccionZip n={sel.size} fuera={fuera} botonRef={botonZip} alQuitar={quitar} alDescargar={() => setModal(true)} />
        )}
      </div>

      {modal && sel.size > 0 && (
        <ModalZipSoportes token={token} seleccion={seleccion} volverA={botonZip} alCerrar={() => setModal(false)}
          alEnlaceNoValido={alEnlaceNoValido}
          alListo={(k, r) => {
            setModal(false);
            const parcial = avisoDeZip(k, r);
            if (parcial) { setAvisoZip(parcial); return; }
            toastOk(`Listo: se descargó el ZIP con los soportes de ${plural(k, 'trámite', 'trámites')}.`, { id: 'torre-cliente-zip' });
          }} />
      )}
    </section>
  );
}
