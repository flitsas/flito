// Épica #15021 (bloque 1) — pestaña «Hoy» de Logística: lo que se recoge hoy (spec UX v2.1, diseño §3.5–§3.8).
// Lo entregado y lo aprobado entra solo a «Pendientes»; Operaciones marca lo que se recoge y lo manda con un mensajero por OT. Cada
// envío es una recogida con su número, su hora y su estado; se puede devolver un documento, liberar una OT o cambiar el
// mensajero mientras no haya empezado.
//
// Datos: `GET …/recogida/hoy` (no-store) y, con el filtro de situación «Los gestiona el cliente» o si la lectura vino
// `truncado`, `POST …/hoy/buscar` con los filtros en el body (regla 14: nada en la URL). Las cifras, las recogidas y los
// avisos salen siempre de la lectura base; las listas, de la búsqueda cuando la hay. Refresco silencioso tras cada acción y
// al volver a la pestaña del navegador (N12). Las acciones no son optimistas.
//
// Permisos (§8): `logistica.recogida.ver` (la pestaña), `…operar` (mandar a recoger, acciones, devolver y liberar;
// el API exige además usuario sin enlace) y `…asignar` (cambiar el mensajero; también el proveedor).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MAX_DOCUMENTOS_POR_PETICION_RECOGIDA,
  type AccionDocumentosRecogida, type DocumentoHoyDto, type ErrorDocumentosNoDevolviblesDto, type ErrorDocumentosNoEnviablesDto,
  type FiltrosHoyCuerpo, type HoyRecogidaDto, type OtRecogidaDto,
} from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { recogidaApi } from '../../../../lib/recogidaApi';
import { useAuth } from '../../../../lib/auth';
import { hasPage } from '../../../../lib/permissions';
import { codigoDe, nuevaKey } from '../../../../lib/viajesCliente';
import GradientButton from '../../../flit/GradientButton';
import InlineAlert from '../../../flit/InlineAlert';
import KpiCard from '../../../flit/KpiCard';
import { Cargador, ErrorVista, Vacio } from '../../../flit/Cargador';
import { toastError, toastOk } from '../../../flit/ToastFlito';
import { FlitCard, flitBtnSecondarySm } from '../../../flit/flitPageKit';
import type { OpcionFiltro } from '../../../flit/CampoFiltro';
import { AvisoNoActualizado } from '../consolaLogistica';
import {
  FILTROS_HOY_VACIOS, agruparHoy, aplica, bloqueDe, cifrasPendientes, conAlerta, cuantosFiltros, cuerpoBuscarHoy, cuerpoDelEnvio, esBloqueado,
  etiquetaRecogida, fechaLarga, filtrarHoy, lista, llaveDe, llaveDocumento, nombreOt, parDe, piePendientes, pieAlerta, plural,
  principalDe, recogidasDelDia, siguienteNumero, textoLineaLista, textoOmitidos, textoOtroEnvio, cuandoRecogida,
  type Agrupar, type FiltrosHoy as Filtros, type RecogidaVista,
} from '../../../../lib/recogidaHoy';
import BarraAccionesLote, { type ConteoLote } from './BarraAccionesLote';
import FiltrosHoy from './FiltrosHoy';
import { nombreDocumento } from '../../../../lib/documentosRecogida';
import ListaHoy, { etiquetaVolver, type AccionFila } from './ListaHoy';
import ModalEnvio, { type ResultadoModalEnvio } from './ModalEnvio';
import ModalMotivoAccion, { type AccionConMotivo } from './ModalMotivoAccion';
import NovedadesRecogida from './NovedadesRecogida';
import OtsRecogidas, { selectorTarjeta } from './OtsRecogidas';
import PanelDocumentosRecogida, { etiquetaDevolver, etiquetaLiberar, otsDelPanel } from './PanelDocumentosRecogida';
import {
  EsqueletoHoy, FUNCION_RECOGIDA_ASIGNAR, FUNCION_RECOGIDA_OPERAR, H2_HOY, TINTA_1, TINTA_2, accionesDe, objetoDoc, sujetoDoc,
} from './piezasHoy';
import {
  ENVIO_MENSAJERO_INACTIVO, ENVIO_NADA_ENVIABLE, ENVIO_OTRO_PROVEEDOR, ERROR_CAMBIO, ERROR_ENVIO, ERROR_LIBERAR, ERROR_MOTIVO,
  OT_YA_LIBERADA, SIN_PERMISO, TOPE_SELECCION, textoAccionError, textoAccionOk, textoCambioGuardado, textoCambioParcial,
  textoEnviada, textoNoDevolvible, textoOtNoEditable,
} from './textosHoy';

const FOCO_PENDIENTES = '[data-foco="pendientes"]';
const FOCO_LISTA = '[data-foco="lista"]';
const MAX = MAX_DOCUMENTOS_POR_PETICION_RECOGIDA;
const cmpEs = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' });

type Envio =
  | { modo: 'enviar'; n: number; docs: DocumentoHoyDto[]; antetitulo: string }
  | { modo: 'cambiar'; n: number; recogidaId: string; docs: DocumentoHoyDto[]; antetitulo: string; inicial: { principal: number | null; porOt: Record<string, number> } };

type ResultadoAccion = { estado: 'ok'; foco: string[] } | { estado: 'error' } | { estado: 'sin-permiso' };

/** Opciones de un filtro con su conteo de pendientes: «Flota Demo S.A.S. (5)». */
function opciones(docs: readonly DocumentoHoyDto[], clave: (d: DocumentoHoyDto) => [string, string] | null): OpcionFiltro[] {
  const mapa = new Map<string, { label: string; n: number }>();
  for (const d of docs) {
    const c = clave(d);
    if (!c) continue;
    const x = mapa.get(c[0]) ?? { label: c[1], n: 0 };
    x.n += 1;
    mapa.set(c[0], x);
  }
  return [...mapa.entries()].sort((a, b) => cmpEs(a[1].label, b[1].label)).map(([value, x]) => ({ value, label: `${x.label} (${x.n})` }));
}

/**
 * Opciones de «Documento» (B1a, #15055): las claves con pendientes y su nombre del catálogo, en el orden del catálogo
 * (`ordenDocumento`) y luego por nombre. Un DTO sin nombre enseña la clave.
 */
function opcionesDocumento(docs: readonly DocumentoHoyDto[]): OpcionFiltro[] {
  const mapa = new Map<string, { label: string; orden: number; n: number }>();
  for (const d of docs) {
    const x = mapa.get(d.tipoDocumento) ?? { label: nombreDocumento(d), orden: d.ordenDocumento, n: 0 };
    x.n += 1;
    mapa.set(d.tipoDocumento, x);
  }
  return [...mapa.entries()].sort((a, b) => a[1].orden - b[1].orden || cmpEs(a[1].label, b[1].label))
    .map(([value, x]) => ({ value, label: `${x.label} (${x.n})` }));
}

/** Lo que lleva una recogida, con el organismo y el proveedor de SU OT (la compañía pudo cambiar de proveedor después). */
function docsDeLaRecogida(v: RecogidaVista): DocumentoHoyDto[] {
  const otsAbiertas = new Map(v.ots.filter((o) => o.estado === 'enviada').map((o) => [o.id, o]));
  return v.docs.flatMap((d) => {
    const ot = d.ot ? otsAbiertas.get(d.ot.id) : undefined;
    return ot
      ? [{ ...d, organismoCodigo: ot.organismoCodigo, organismoNombre: ot.organismoNombre, proveedorLogisticaId: ot.proveedor.id, proveedorNombre: ot.proveedor.nombre }]
      : [];
  });
}

export default function EtapaHoy({ ltPendientes, onVerLtPendientes, onSinAcceso }: {
  /** «LT pendientes de trámite»; `null` sin la función que las resuelve (la cifra no se pinta). */
  ltPendientes: number | null;
  onVerLtPendientes: () => void;
  /** 403 al leer: la consola quita la pestaña (patrón `perder`). */
  onSinAcceso: () => void;
}) {
  const navigate = useNavigate();
  const { hasFuncion, tipoEnlace, user, refrescarSesion } = useAuth();
  const conEnlace = !!tipoEnlace && tipoEnlace !== 'ninguno';
  const puedeOperar = hasFuncion(FUNCION_RECOGIDA_OPERAR) && !conEnlace;
  const puedeAsignar = hasFuncion(FUNCION_RECOGIDA_ASIGNAR) && (!conEnlace || tipoEnlace === 'proveedor');
  const botonClientes = puedeOperar && hasPage(user, 'clients');

  const sinAcceso = useRef(onSinAcceso);
  useEffect(() => { sinAcceso.current = onSinAcceso; }, [onSinAcceso]);
  const sinPermiso = useCallback(() => {
    toastError(SIN_PERMISO, undefined, { id: 'recogida-sin-permiso' });
    void refrescarSesion();
  }, [refrescarSesion]);

  // ── Lectura base ──
  const [datos, setDatos] = useState<HoyRecogidaDto | null>(null);
  const [falloCarga, setFalloCarga] = useState(false);
  const [noActualizado, setNoActualizado] = useState(false);
  const hayDatos = useRef(false);
  const cargar = useCallback(async (): Promise<HoyRecogidaDto | null> => {
    try {
      const d = await recogidaApi.hoy();
      // Una respuesta sin la forma del contrato es un error de lectura, no una vista rota.
      if (!d || !Array.isArray(d.documentos) || !Array.isArray(d.recogidas) || !Array.isArray(d.ots)) throw new Error('forma');
      hayDatos.current = true;
      setDatos(d);
      setFalloCarga(false);
      setNoActualizado(false);
      return d;
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) { sinAcceso.current(); return null; }
      if (hayDatos.current) setNoActualizado(true); else setFalloCarga(true);
      return null;
    }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible') void cargar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [cargar]);

  // ── Filtros y búsqueda en el servidor ──
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_HOY_VACIOS);
  const [agrupar, setAgrupar] = useState<Agrupar>('compania');
  const nFiltros = cuantosFiltros(filtros);
  const claveBusqueda = datos && (filtros.situacion || (datos.truncado && nFiltros > 0)) ? JSON.stringify(cuerpoBuscarHoy(filtros)) : '';
  const claveRef = useRef(claveBusqueda);
  useEffect(() => { claveRef.current = claveBusqueda; }, [claveBusqueda]);
  const [busqueda, setBusqueda] = useState<{ clave: string; docs: DocumentoHoyDto[] } | null>(null);
  const [falloBusqueda, setFalloBusqueda] = useState(false);
  const [intentoBusqueda, setIntentoBusqueda] = useState(0);
  useEffect(() => {
    if (!claveBusqueda) return;
    let vivo = true;
    setFalloBusqueda(false);
    const t = window.setTimeout(() => {
      recogidaApi.buscarHoy(JSON.parse(claveBusqueda) as FiltrosHoyCuerpo)
        .then((d) => {
          if (!vivo) return;
          if (Array.isArray(d?.documentos)) setBusqueda({ clave: claveBusqueda, docs: d.documentos }); else setFalloBusqueda(true);
        })
        .catch((e: unknown) => {
          if (!vivo) return;
          if (e instanceof ApiError && e.status === 403) { sinAcceso.current(); return; }
          setFalloBusqueda(true);
        });
    }, 300);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [claveBusqueda, intentoBusqueda]);

  /** Tras una acción: la lectura base y, si hay búsqueda, la búsqueda (se esperan las dos para no ver filas viejas). */
  const recargar = useCallback(async (): Promise<HoyRecogidaDto | null> => {
    const d = await cargar();
    const clave = claveRef.current;
    if (clave) {
      try {
        const b = await recogidaApi.buscarHoy(JSON.parse(clave) as FiltrosHoyCuerpo);
        if (Array.isArray(b?.documentos)) setBusqueda({ clave, docs: b.documentos }); else setFalloBusqueda(true);
      } catch {
        setFalloBusqueda(true);
      }
    }
    return d;
  }, [cargar]);

  // ── Selección (una sola para toda la página), grupos y foco ──
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(() => new Set());
  const [celular] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 767px)').matches);
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [enfocar, setEnfocar] = useState<string[] | null>(null);
  useEffect(() => {
    if (!enfocar) return;
    for (const s of [...enfocar, FOCO_PENDIENTES]) {
      const el = document.querySelector<HTMLElement>(s);
      if (el) { el.focus(); break; }
    }
    setEnfocar(null);
  }, [enfocar]);
  const refPendientes = useRef<HTMLHeadingElement>(null);

  // ── Acciones en curso ──
  const [ocupados, setOcupados] = useState<ReadonlySet<string>>(() => new Set());
  const [accionEnCurso, setAccionEnCurso] = useState(false);
  const [dlgMotivo, setDlgMotivo] = useState<{ accion: AccionConMotivo; docs: DocumentoHoyDto[] } | null>(null);
  const [guardandoMotivo, setGuardandoMotivo] = useState(false);
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);
  const [envio, setEnvio] = useState<Envio | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const [recargaMensajeros, setRecargaMensajeros] = useState(0);
  const [avisoOtroEnvio, setAvisoOtroEnvio] = useState<string | null>(null);
  const idem = useRef<{ cuerpo: string; key: string } | null>(null);
  const [panelId, setPanelId] = useState<string | null>(null);
  const [devolviendo, setDevolviendo] = useState<string[]>([]);
  const [liberarOt, setLiberarOt] = useState<OtRecogidaDto | null>(null);
  const [liberando, setLiberando] = useState(false);
  const [errorLiberar, setErrorLiberar] = useState<string | null>(null);

  if (!datos) {
    return falloCarga
      ? <FlitCard><ErrorVista texto="No pudimos cargar las recogidas." onReintentar={() => { setFalloCarga(false); void cargar(); }} /></FlitCard>
      : <EsqueletoHoy />;
  }

  // ── Derivados ──
  const pool = claveBusqueda ? (busqueda?.clave === claveBusqueda ? busqueda.docs : null) : datos.documentos;
  const listas = pool ? filtrarHoy(pool, filtros) : null;
  const base = filtrarHoy(datos.documentos, FILTROS_HOY_VACIOS);
  const cifrasPool = cifrasPendientes(base.pendientes);
  const cifras = datos.truncado ? { ...cifrasPool, total: datos.cifras.porEnviar + datos.cifras.bloqueados } : cifrasPool;
  const umbral = datos.parametros.diasAlertaSinRecoger;
  const { anteriores, deHoy } = recogidasDelDia(datos);
  const grupos = listas ? agruparHoy(listas.pendientes, agrupar) : [];
  const seleccionables = listas ? (filtros.situacion ? listas.cliente : listas.pendientes) : [];
  const visibles = listas ? [...listas.pendientes, ...listas.correo, ...listas.cliente] : [];
  const seleccion = visibles.filter((d) => marcados.has(llaveDe(d)));
  const vivos: ReadonlySet<string> = new Set(seleccion.map(llaveDe));
  const ocupadoGlobal = accionEnCurso || enviando || devolviendo.length > 0 || liberando;
  const vistaPanel = panelId ? [...anteriores, ...deHoy].find((v) => v.recogida.id === panelId) ?? null : null;

  const conteo: ConteoLote = {
    n: seleccion.length,
    enviables: seleccion.filter((d) => aplica(d, 'enviar')).length,
    bloqueados: seleccion.filter(esBloqueado).length,
    sinOrganismo: seleccion.filter((d) => esBloqueado(d) && d.bloqueo !== 'sin_proveedor').length,
    correo: seleccion.filter((d) => bloqueDe(d) === 'correo').length,
    cliente: seleccion.filter((d) => bloqueDe(d) === 'cliente').length,
    alCliente: seleccion.filter((d) => aplica(d, 'in_house')).length,
    alCorreo: seleccion.filter((d) => aplica(d, 'por_correo')).length,
    volver: seleccion.filter((d) => aplica(d, 'volver_a_pendientes')).length,
  };

  const abierto = (clave: string) => abiertos[clave] ?? (clave === 'correo' ? false : clave === 'cliente' ? !!filtros.situacion : !celular);
  const alternar = (clave: string) => setAbiertos((prev) => ({ ...prev, [clave]: !abierto(clave) }));

  const fijarSeleccion = (siguiente: Set<string>) => {
    if (siguiente.size > MAX) { toastError(TOPE_SELECCION(MAX), undefined, { id: 'recogida-tope' }); return; }
    setMarcados(siguiente);
  };
  const onSeleccion = (llaves: string[], sig: ReadonlySet<string>) => {
    const s = new Set(vivos);
    for (const k of llaves) s.delete(k);
    for (const k of sig) s.add(k);
    fijarSeleccion(s);
  };
  const onMarcarTodos = (llaves: string[], si: boolean) => {
    const s = new Set(vivos);
    for (const k of llaves) { if (si) s.add(k); else s.delete(k); }
    fijarSeleccion(s);
  };
  /** Cambiar un filtro vacía la selección (D-UX-5): no se actúa sobre filas que ya no se ven. */
  const cambiarFiltros = (c: Partial<Filtros>) => { setFiltros((f) => ({ ...f, ...c })); setMarcados(new Set()); };
  const limpiarFiltros = () => { setFiltros(FILTROS_HOY_VACIOS); setMarcados(new Set()); };
  const elegirAlerta = (si: boolean) => {
    cambiarFiltros({ alerta: si });
    if (!si || !pool) return;
    const conAlertas = agruparHoy(filtrarHoy(pool, { ...filtros, alerta: true }).pendientes, agrupar);
    setAbiertos((prev) => ({ ...prev, ...Object.fromEntries(conAlertas.map((g) => [g.clave, true])) }));
  };

  // ── Foco cuando una fila sale de su lista: a la vecina; si no queda, a la línea de la lista ──
  const listaDe = (d: DocumentoHoyDto): DocumentoHoyDto[] => {
    const b = bloqueDe(d);
    if (b === 'correo') return listas?.correo ?? [];
    if (b === 'cliente') return listas?.cliente ?? [];
    return grupos.find((g) => g.docs.some((x) => llaveDe(x) === llaveDe(d)))?.docs ?? [];
  };
  const focoVecino = (movidos: readonly DocumentoHoyDto[]): string[] => {
    if (movidos.length !== 1) return [FOCO_LISTA];
    const filas = listaDe(movidos[0]);
    const i = filas.findIndex((x) => llaveDe(x) === llaveDe(movidos[0]));
    const v = filas[i + 1] ?? filas[i - 1];
    if (!v) return [FOCO_LISTA];
    return [`[aria-label="${bloqueDe(v) === 'cliente' ? etiquetaVolver(v) : accionesDe(v)}"]`, FOCO_LISTA];
  };

  // ── Acciones de documentos (§3.7) ──
  const ejecutarAccion = async (accion: AccionDocumentosRecogida, docs: DocumentoHoyDto[], motivo?: string): Promise<ResultadoAccion> => {
    const aplicables = docs.filter((d) => aplica(d, accion));
    if (!aplicables.length) return { estado: 'ok', foco: [FOCO_LISTA] };
    const llaves = aplicables.map(llaveDe);
    const antes = new Map(aplicables.map((d) => [llaveDe(d), d]));
    const foco = focoVecino(aplicables);
    setOcupados(new Set(llaves));
    setAccionEnCurso(true);
    try {
      const r = await recogidaApi.acciones({ accion, documentos: aplicables.map(llaveDocumento), ...(motivo ? { motivo } : {}) });
      const fresco = await recargar();
      const despues = new Map((fresco?.documentos ?? []).map((d) => [llaveDe(d), d]));
      setMarcados((prev) => new Set([...prev].filter((k) => !antes.has(k))));
      if (r.aplicados > 0) {
        const omitidos = r.omitidos.length ? ` ${textoOmitidos(r.omitidos, antes, despues, objetoDoc)}` : '';
        toastOk(`${textoAccionOk(accion, aplicables, r.aplicados)}${omitidos}`);
      } else if (r.omitidos.length) {
        toastError(textoOmitidos(r.omitidos, antes, despues, objetoDoc));
      }
      return { estado: 'ok', foco };
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) { sinPermiso(); return { estado: 'sin-permiso' }; }
      return { estado: 'error' };
    } finally {
      setOcupados(new Set());
      setAccionEnCurso(false);
    }
  };
  const volverAPendientes = async (docs: DocumentoHoyDto[]) => {
    const r = await ejecutarAccion('volver_a_pendientes', docs);
    if (r.estado === 'ok') setEnfocar(r.foco);
    else if (r.estado === 'error') {
      toastError(textoAccionError('volver_a_pendientes', docs.filter((d) => aplica(d, 'volver_a_pendientes'))), () => { void volverAPendientes(docs); });
    }
  };
  const abrirMotivo = (accion: AccionConMotivo, docs: DocumentoHoyDto[]) => {
    setErrorMotivo(null);
    setDlgMotivo({ accion, docs: docs.filter((d) => aplica(d, accion)) });
  };
  const confirmarMotivo = async (motivo: string) => {
    if (!dlgMotivo) return;
    setGuardandoMotivo(true);
    setErrorMotivo(null);
    const r = await ejecutarAccion(dlgMotivo.accion, dlgMotivo.docs, motivo);
    setGuardandoMotivo(false);
    if (r.estado === 'error') { setErrorMotivo(ERROR_MOTIVO); return; }
    setDlgMotivo(null);
    if (r.estado === 'ok') setEnfocar(r.foco);
  };
  const onAccionFila = (accion: AccionFila, docs: DocumentoHoyDto[]) => {
    if (accion === 'volver_a_pendientes') void volverAPendientes(docs);
    else abrirMotivo(accion, docs);
  };

  // ── Mandar a recoger (§5) ──
  const abrirEnvio = () => {
    setErrorEnvio(null);
    setAvisoOtroEnvio(null);
    setEnvio({
      modo: 'enviar', n: Date.now(), docs: seleccion.filter((d) => aplica(d, 'enviar')),
      antetitulo: `Recogida ${siguienteNumero(deHoy)} · ${fechaLarga(datos.hoy)}`,
    });
  };
  const confirmarEnvio = async ({ ots }: ResultadoModalEnvio) => {
    if (envio?.modo !== 'enviar') return;
    const cuerpo = cuerpoDelEnvio(ots);
    // Una Idempotency-Key por intento: se reutiliza al reintentar el MISMO cuerpo (N11).
    const json = JSON.stringify(cuerpo);
    if (idem.current?.cuerpo !== json) idem.current = { cuerpo: json, key: nuevaKey() };
    setEnviando(true);
    setErrorEnvio(null);
    try {
      const r = await recogidaApi.enviar(cuerpo, idem.current.key);
      idem.current = null;
      const enviados = new Set(cuerpo.documentos.map(llaveDe));
      await recargar();
      setMarcados((prev) => new Set([...prev].filter((k) => !enviados.has(k))));
      setEnvio(null);
      toastOk(textoEnviada(r));
      setEnfocar([selectorTarjeta(r.recogidaId)]);
    } catch (e) {
      const codigo = codigoDe(e);
      if (e instanceof ApiError && e.status === 403) { setEnvio(null); sinPermiso(); }
      else if (codigo === 'DOCUMENTOS_NO_ENVIABLES') {
        const afectadas = (e instanceof ApiError ? (e.rawDetails as ErrorDocumentosNoEnviablesDto | undefined)?.detalle?.documentos : undefined) ?? [];
        const fresco = await recargar();
        setEnvio(null);
        setMarcados(new Set());
        // Lo que el operador sumó en el modal no estaba en la página: se nombra con la fila del modal (ADR-0063).
        const enPagina = new Set(envio.docs.map(llaveDe));
        const sumadas = new Map(ots.flatMap((o) => o.marcados).filter((d) => !enPagina.has(llaveDe(d))).map((d) => [llaveDe(d), objetoDoc(d)]));
        setAvisoOtroEnvio(fresco ? textoOtroEnvio(cuerpo.documentos.length, afectadas, fresco, sumadas) : ENVIO_NADA_ENVIABLE);
        setEnfocar([FOCO_PENDIENTES]);
      } else if (codigo === 'MENSAJERO_DE_OTRO_PROVEEDOR') {
        const fresco = await recargar();
        const llaves = new Set(envio.docs.map(llaveDe));
        const nuevos = (fresco?.documentos ?? []).filter((d) => llaves.has(llaveDe(d)) && aplica(d, 'enviar'));
        if (nuevos.length) { setEnvio({ ...envio, docs: nuevos }); setErrorEnvio(ENVIO_OTRO_PROVEEDOR); }
        else { setEnvio(null); setAvisoOtroEnvio(ENVIO_NADA_ENVIABLE); setEnfocar([FOCO_PENDIENTES]); }
      } else if (codigo === 'MENSAJERO_NO_ASIGNABLE') {
        setRecargaMensajeros((n) => n + 1);
        setErrorEnvio(ENVIO_MENSAJERO_INACTIVO);
      } else {
        setErrorEnvio(ERROR_ENVIO);
      }
    } finally {
      setEnviando(false);
    }
  };

  // ── Cambiar mensajero (§6, D2): devuelve lo desmarcado y cambia el mensajero de las OT que siguen con documentos ──
  const abrirCambio = (v: RecogidaVista) => {
    const principal = principalDe(v);
    const provPrincipal = v.ots.find((o) => o.mensajero.id === principal)?.proveedor.id;
    const porOt: Record<string, number> = {};
    for (const ot of v.ots) {
      if (ot.estado !== 'enviada') continue;
      if (!(ot.proveedor.id === provPrincipal && ot.mensajero.id === principal)) porOt[`${ot.organismoCodigo}|${ot.proveedor.id}`] = ot.mensajero.id;
    }
    setErrorEnvio(null);
    setEnvio({
      modo: 'cambiar', n: Date.now(), recogidaId: v.recogida.id, docs: docsDeLaRecogida(v), inicial: { principal, porOt },
      antetitulo: `Recogida ${v.recogida.numero} · ${cuandoRecogida(v)}`,
    });
  };
  const confirmarCambio = async ({ ots, sel }: ResultadoModalEnvio) => {
    if (envio?.modo !== 'cambiar') return;
    const v = [...anteriores, ...deHoy].find((x) => x.recogida.id === envio.recogidaId);
    if (!v) { setEnvio(null); return; }
    const otPorPar = new Map(v.ots.map((o) => [`${o.organismoCodigo}|${o.proveedor.id}`, o]));
    const devolver = envio.docs.filter((d) => sel.desmarcados.has(llaveDe(d)));
    const cambios = ots.flatMap((o) => {
      const ot = otPorPar.get(o.par);
      return ot && o.marcados.length > 0 && o.mensajeroId != null && o.mensajeroId !== ot.mensajero.id ? [{ ot, mensajeroId: o.mensajeroId }] : [];
    });
    if (!devolver.length && !cambios.length) { setEnvio(null); setEnfocar([selectorTarjeta(v.recogida.id)]); return; }
    setEnviando(true);
    setErrorEnvio(null);
    let devueltos = 0;
    let cambiadas = 0;
    let otEnCurso: OtRecogidaDto | null = null;
    try {
      if (devolver.length) devueltos = (await recogidaApi.devolver({ documentos: devolver.map(llaveDocumento) })).devueltos;
      // Devolver sube la versión de la OT: se relee para mandar la vigente.
      let versiones = new Map(v.ots.map((o) => [o.id, o.version]));
      if (devueltos && cambios.length) {
        const fresco = await cargar();
        if (fresco) versiones = new Map(fresco.ots.map((o) => [o.id, o.version]));
      }
      for (const c of cambios) {
        otEnCurso = c.ot;
        await recogidaApi.cambiarMensajero(c.ot.id, { mensajeroId: c.mensajeroId, version: versiones.get(c.ot.id) ?? c.ot.version });
        cambiadas += 1;
      }
      await recargar();
      setEnvio(null);
      toastOk(textoCambioGuardado(v, devueltos));
      setEnfocar([selectorTarjeta(v.recogida.id)]);
    } catch (e) {
      const codigo = codigoDe(e);
      if (e instanceof ApiError && e.status === 403) { setEnvio(null); sinPermiso(); return; }
      const motivoDev = codigo === 'DOCUMENTOS_NO_DEVOLVIBLES'
        ? (e instanceof ApiError ? (e.rawDetails as ErrorDocumentosNoDevolviblesDto | undefined)?.detalle?.documentos?.[0]?.motivo : undefined)
        : undefined;
      const delNegocio = codigo === 'DOCUMENTOS_NO_DEVOLVIBLES' && devolver[0]
        ? textoNoDevolvible(motivoDev, devolver[0], v)
        : otEnCurso ? textoOtNoEditable(codigo, otEnCurso, v, 'cambiar') : null;
      if (delNegocio || devueltos || cambiadas) {
        await recargar();
        setEnvio(null);
        toastError(delNegocio ?? textoCambioParcial(v, devueltos, cambiadas));
        setEnfocar([selectorTarjeta(v.recogida.id)]);
      } else {
        setErrorEnvio(ERROR_CAMBIO);
      }
    } finally {
      setEnviando(false);
    }
  };
  const cerrarEnvio = () => {
    const e = envio;
    setEnvio(null);
    if (e?.modo === 'cambiar') setEnfocar([selectorTarjeta(e.recogidaId)]);
  };

  // ── Panel «Ver documentos»: devolver un documento y «Liberar OT» ──
  const focoTrasAnular = (v: RecogidaVista) => (v.deHoy ? [selectorTarjeta(v.recogida.id)] : [FOCO_PENDIENTES]);
  const devolverDoc = async (d: DocumentoHoyDto) => {
    const v = vistaPanel;
    if (!v) return;
    const filas = otsDelPanel(v).flatMap((o) => o.docs);
    const i = filas.findIndex((x) => llaveDe(x) === llaveDe(d));
    const vecino = filas[i + 1] ?? filas[i - 1];
    setDevolviendo([llaveDe(d)]);
    try {
      const r = await recogidaApi.devolver({ documentos: [llaveDocumento(d)] });
      await recargar();
      const anulada = r.recogidasAnuladas.includes(v.recogida.id);
      const etiqueta = etiquetaRecogida(v);
      toastOk(`${sujetoDoc(d)} salió de la recogida ${etiqueta} y volvió a pendientes.${
        anulada ? ` La recogida ${etiqueta} quedó sin documentos y se anuló.` : ''}`);
      if (anulada) { setPanelId(null); setEnfocar(focoTrasAnular(v)); }
      else if (vecino) setEnfocar([`[aria-label="${etiquetaDevolver(vecino)}"]`]);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) { sinPermiso(); return; }
      if (codigoDe(e) === 'DOCUMENTOS_NO_DEVOLVIBLES') {
        const motivo = e instanceof ApiError ? (e.rawDetails as ErrorDocumentosNoDevolviblesDto | undefined)?.detalle?.documentos?.[0]?.motivo : undefined;
        await recargar();
        setPanelId(null);
        toastError(textoNoDevolvible(motivo, d, v));
        setEnfocar(focoTrasAnular(v));
        return;
      }
      toastError(textoAccionError('volver_a_pendientes', [d]), () => { void devolverDoc(d); });
    } finally {
      setDevolviendo([]);
    }
  };
  const confirmarLiberar = async (motivo: string) => {
    const v = vistaPanel;
    const ot = liberarOt;
    if (!v || !ot) return;
    const otsLista = otsDelPanel(v).map((o) => o.ot);
    const i = otsLista.findIndex((o) => o.id === ot.id);
    const vecina = otsLista[i + 1] ?? otsLista[i - 1];
    setLiberando(true);
    setErrorLiberar(null);
    try {
      const r = await recogidaApi.liberarOt(ot.id, motivo);
      await recargar();
      setLiberarOt(null);
      const anulada = r.recogidasAnuladas.includes(v.recogida.id);
      toastOk(`OT ${nombreOt(ot.organismoNombre, ot.proveedor.nombre)} liberada: ${r.devueltos === 1 ? '1 documento volvió' : `${r.devueltos} documentos volvieron`} a pendientes.${
        anulada ? ` La recogida ${etiquetaRecogida(v)} quedó sin documentos y se anuló.` : ''}`);
      if (anulada) { setPanelId(null); setEnfocar(focoTrasAnular(v)); }
      else if (vecina) setEnfocar([`[aria-label="${etiquetaLiberar(vecina, v)}"]`]);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) { setLiberarOt(null); sinPermiso(); return; }
      const codigo = codigoDe(e);
      const texto = textoOtNoEditable(codigo, ot, v, 'liberar');
      if (texto) {
        await recargar();
        setLiberarOt(null);
        if (texto === OT_YA_LIBERADA) toastOk(texto); else toastError(texto);
        return;
      }
      setErrorLiberar(ERROR_LIBERAR);
    } finally {
      setLiberando(false);
    }
  };
  const cerrarPanel = () => {
    const id = panelId;
    setPanelId(null);
    setLiberarOt(null);
    if (id) setEnfocar([selectorTarjeta(id)]);
  };

  // ── Avisos de lo bloqueado (sobre TODO lo pendiente) ──
  const sinProveedor = base.pendientes.filter((d) => esBloqueado(d) && d.bloqueo === 'sin_proveedor');
  const sinOrganismo = base.pendientes.filter((d) => esBloqueado(d) && d.bloqueo !== 'sin_proveedor');
  const companiasSinProveedor = [...new Set(sinProveedor.map((d) => d.companiaNombre))].sort(cmpEs);
  const una = companiasSinProveedor.length === 1;
  const lo = sinProveedor.length === 1 ? 'lo' : 'los';
  const avisoSinProveedor = sinProveedor.length > 0 && (
    <InlineAlert tono="warn"
      titulo={`${plural(sinProveedor.length, 'documento bloqueado', 'documentos bloqueados')}: ${una ? 'su compañía no tiene' : 'sus compañías no tienen'} proveedor de logística`}>
      {/* Sin decir si la compañía tiene la logística prendida: con «Agregar a la cuenta» (Épica #15055) puede estar apagada. */}
      <p className="m-0">
        Ningún mensajero puede recoger {sinProveedor.length === 1 ? 'el documento' : 'los documentos'} de {lista(companiasSinProveedor)}. {botonClientes
          ? `Asígne${una ? 'le' : 'les'} un proveedor en «Clientes y proveedores» y podrá mandar${lo} a recoger, con sus días contados.`
          : `Pídale a quien administra «Clientes y proveedores» que ${una ? 'le' : 'les'} asigne un proveedor.`}
      </p>
      {/* El botón va debajo del texto y no en `accion` (Nota N20): el kit no envuelve la acción en pantallas estrechas. */}
      {botonClientes && (
        <div className="mt-3">
          <button type="button" className={flitBtnSecondarySm} onClick={() => navigate('/clients')}>Ir a Clientes y proveedores</button>
        </div>
      )}
    </InlineAlert>
  );
  const loOrg = sinOrganismo.length === 1 ? 'lo' : 'los';
  const avisoSinOrganismo = sinOrganismo.length > 0 && (
    <InlineAlert tono="warn"
      titulo={`${plural(sinOrganismo.length, 'documento bloqueado', 'documentos bloqueados')}: ${sinOrganismo.length === 1 ? 'su trámite no tiene' : 'sus trámites no tienen'} organismo`}>
      <p className="m-0">
        Sin organismo no hay OT ni mensajero que pueda recoger{loOrg}: hay que corregir el organismo del trámite. Mientras tanto no se
        puede{sinOrganismo.length === 1 ? '' : 'n'} mandar a recoger ni pasar al correo o al cliente.
      </p>
    </InlineAlert>
  );

  // ── Vacíos ──
  const sinNada = !base.pendientes.length && !base.correo.length && !base.cliente.length && !anteriores.length && !deHoy.length && !filtros.situacion;
  const botonLimpiar = (texto: string) => <button type="button" className={flitBtnSecondarySm} onClick={limpiarFiltros}>{texto}</button>;
  const vacioLista = !listas ? null
    : filtros.situacion
      ? (listas.cliente.length ? null : <Vacio icono="check" texto="Ningún documento que gestione el cliente coincide con los filtros." accion={botonLimpiar('Limpiar filtros')} />)
      : listas.pendientes.length ? null
        : nFiltros === 0
          ? <Vacio icono="check" texto="No queda nada pendiente."
            detalle={anteriores.length || deHoy.length ? 'Lo que se apruebe desde ahora aparece aquí para la siguiente recogida.'
              : 'Lo que hay llega por correo a FLIT o lo gestiona el cliente. Lo que se entregue o se apruebe aparece aquí al momento.'} />
          : nFiltros === 1 && filtros.alerta
            ? <Vacio icono="check" texto={`Ningún documento pendiente lleva ${umbral} días hábiles o más esperando.`} accion={botonLimpiar('Ver todos')} />
            : <Vacio icono="check" texto="Ningún documento coincide con los filtros." accion={botonLimpiar('Limpiar filtros')} />;

  const textoLinea = filtros.situacion
    ? `Se ven ${plural(seleccionables.length, 'documento que gestiona el cliente', 'documentos que gestiona el cliente')}.`
    : textoLineaLista(cifras, listas?.pendientes.length ?? 0, nFiltros, puedeOperar);
  const lineaCabecera = puedeOperar
    ? 'Lo entregado y lo aprobado entra solo a «Pendientes». Marque lo que se recoge y pulse «Mandar a recoger»: cada envío es una recogida, con su mensajero. Puede mandar varias en el día.'
    : puedeAsignar
      ? 'Puede consultar las recogidas y cambiar su mensajero; mandar a recoger requiere el permiso de Operaciones.'
      : 'Puede consultar las recogidas; mandar a recoger o cambiar el mensajero requiere el permiso de Operaciones.';
  // Épica #15021 (B5U, spec §7.1): el acordeón de parámetros, organismos y festivos pasó a «Configuración › Parámetros y
  // festivos» (`configuracion/ConfigParametros.tsx`).

  // Bloque 2 (spec §5.1): tercera en «Hoy», tras la cabecera y los avisos; se relee con cada lectura de «Hoy».
  const novedades = (
    <NovedadesRecogida hoy={datos.hoy} clave={datos} puedeOperar={puedeOperar}
      onVerLtPendientes={ltPendientes != null ? onVerLtPendientes : undefined} onSinPermiso={sinPermiso} />
  );

  if (sinNada) {
    return (
      <div className="space-y-6">
        {noActualizado && <AvisoNoActualizado onReintentar={() => { void recargar(); }} />}
        {novedades}
        <FlitCard>
          <Vacio icono="check" texto="No hay documentos por recoger."
            detalle="Cuando se apruebe un trámite de una compañía con logística activa, aparece aquí al momento." />
        </FlitCard>
        {/* Sin nada que recoger, la tarjeta de licencias pendientes sigue a mano: es su única entrada (spec §4.1). */}
        {ltPendientes != null && ltPendientes > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <KpiCard label="Licencias pendientes de trámite" value={ltPendientes}>
              <button type="button" className={flitBtnSecondarySm} onClick={onVerLtPendientes}>Ver licencias pendientes</button>
            </KpiCard>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="etapa-hoy">
      <div className="space-y-4">
        <FlitCard>
          <h2 className={`m-0 text-lg font-semibold ${TINTA_1}`}>Recogidas del {fechaLarga(datos.hoy)}</h2>
          <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>{lineaCabecera}</p>
        </FlitCard>
        {avisoOtroEnvio && <InlineAlert tono="info"><p className="m-0">{avisoOtroEnvio}</p></InlineAlert>}
        {noActualizado && <AvisoNoActualizado onReintentar={() => { void recargar(); }} />}
        {datos.truncado && (
          <InlineAlert tono="info">
            <p className="m-0">Hay más documentos de los que caben en esta vista. Use los filtros para encontrar los que busca: la búsqueda los incluye todos.</p>
          </InlineAlert>
        )}
      </div>

      {novedades}

      <OtsRecogidas anteriores={anteriores} deHoy={deHoy} puedeOperar={puedeOperar} puedeAsignar={puedeAsignar} ocupado={ocupadoGlobal}
        onVer={(v) => setPanelId(v.recogida.id)} onCambiar={abrirCambio} />

      <section aria-labelledby="titulo-pendientes" className="space-y-4">
        <h2 id="titulo-pendientes" ref={refPendientes} data-foco="pendientes" tabIndex={-1} className={H2_HOY}>Pendientes</h2>
        {avisoSinProveedor}
        {avisoSinOrganismo}
        <div className={`grid grid-cols-1 gap-4 ${ltPendientes != null ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <KpiCard label="Pendientes" value={cifras.total} hint={piePendientes(cifras)} />
          <KpiCard label="Con alerta" value={cifras.conAlerta} pendiente={cifras.conAlerta > 0} hint={pieAlerta(cifras, umbral)}>
            {cifras.conAlerta > 0 && !filtros.alerta && (
              <button type="button" className={flitBtnSecondarySm} onClick={() => { elegirAlerta(true); setEnfocar([FOCO_LISTA]); }}>Ver cuáles</button>
            )}
          </KpiCard>
          {ltPendientes != null && (
            <KpiCard label="Licencias pendientes de trámite" value={ltPendientes}>
              <button type="button" className={flitBtnSecondarySm} onClick={onVerLtPendientes}>Ver licencias pendientes</button>
            </KpiCard>
          )}
        </div>

        <FiltrosHoy filtros={filtros} agrupar={agrupar}
          companias={datos.truncado
            ? datos.facetas.companias.map((c) => ({ value: String(c.id), label: `${c.nombre} (${c.total})` }))
            : opciones(base.pendientes, (d) => [String(d.companiaId), d.companiaNombre])}
          pares={datos.truncado
            ? datos.facetas.pares.map((p) => ({ value: `${p.organismoCodigo}|${p.proveedorLogisticaId}`, label: `${nombreOt(p.organismoNombre, p.proveedorNombre)} (${p.total})` }))
            : opciones(base.pendientes, (d) => { const p = parDe(d); return p ? [p, nombreOt(d.organismoNombre ?? '', d.proveedorNombre ?? '')] : null; })}
          documentos={datos.truncado
            // La faceta no trae el orden del catálogo: va en el orden de la lista del servidor.
            ? datos.facetas.tiposDocumento.map((t) => ({ value: t.tipo, label: `${t.nombre} (${t.total})` }))
            : opcionesDocumento(base.pendientes)}
          conAlerta={base.pendientes.filter(conAlerta).length}
          onCambiar={cambiarFiltros} onAlerta={elegirAlerta} onAgrupar={setAgrupar} onLimpiar={limpiarFiltros} />

        {puedeOperar && conteo.n > 0 ? (
          <BarraAccionesLote conteo={conteo} ocupado={ocupadoGlobal}
            visibles={{ total: seleccionables.length, faltan: seleccionables.filter((d) => !vivos.has(llaveDe(d))).length }}
            onEnviar={abrirEnvio} onCliente={() => abrirMotivo('in_house', seleccion)} onCorreo={() => abrirMotivo('por_correo', seleccion)}
            onVolver={() => { void volverAPendientes(seleccion); }} onSeleccionarVisibles={() => onMarcarTodos(seleccionables.map(llaveDe), true)}
            onLimpiar={() => { setMarcados(new Set()); setEnfocar([FOCO_LISTA]); }} />
        ) : listas && (seleccionables.length > 0 || nFiltros > 0) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p role="status" data-foco="lista" tabIndex={-1} className={`m-0 mr-auto text-sm ${TINTA_2} outline-none`}>{textoLinea}</p>
            {puedeOperar && seleccionables.length > 0 && (
              <GradientButton type="button" variant="secondary" size="sm" onClick={() => onMarcarTodos(seleccionables.map(llaveDe), true)}>
                Seleccionar los {seleccionables.length}
              </GradientButton>
            )}
          </div>
        )}

        {!listas ? (
          <FlitCard>
            {falloBusqueda
              ? <ErrorVista texto="No pudimos buscar con esos filtros." onReintentar={() => setIntentoBusqueda((n) => n + 1)} />
              : <Cargador texto="Buscando…" />}
          </FlitCard>
        ) : (
          <ListaHoy hoy={datos.hoy} agrupar={agrupar} grupos={grupos} correo={listas.correo} cliente={listas.cliente} soloAlerta={filtros.alerta}
            puedeOperar={puedeOperar} marcados={vivos} ocupados={ocupados} abierto={abierto} onToggle={alternar} onSeleccion={onSeleccion}
            onMarcarTodos={onMarcarTodos} onAccion={onAccionFila} vacio={vacioLista} soloBloques={!!filtros.situacion} />
        )}
      </section>

      {dlgMotivo && (
        <ModalMotivoAccion accion={dlgMotivo.accion} docs={dlgMotivo.docs} ocupado={guardandoMotivo} error={errorMotivo}
          onCerrar={() => setDlgMotivo(null)} onConfirmar={(m) => { void confirmarMotivo(m); }} />
      )}
      {envio && (
        <ModalEnvio key={envio.n} modo={envio.modo} antetitulo={envio.antetitulo} docs={envio.docs}
          marcados={envio.modo === 'enviar' ? vivos : undefined} onCambioMarca={envio.modo === 'enviar' ? onMarcarTodos : undefined}
          catalogo={envio.modo === 'enviar' ? datos?.catalogoDocumentos : undefined}
          inicial={envio.modo === 'cambiar' ? envio.inicial : undefined} puedeDesmarcar={envio.modo === 'enviar' || puedeOperar}
          ocupado={enviando} error={errorEnvio} recarga={recargaMensajeros} restoreFocusRef={refPendientes} onCerrar={cerrarEnvio}
          onConfirmar={(r) => { void (envio.modo === 'enviar' ? confirmarEnvio(r) : confirmarCambio(r)); }} />
      )}
      {vistaPanel && (
        <PanelDocumentosRecogida vista={vistaPanel} puedeOperar={puedeOperar} ocupado={devolviendo.length > 0 || liberando} devolviendo={devolviendo}
          liberar={liberarOt} liberando={liberando} errorLiberar={errorLiberar} onCerrar={cerrarPanel} onDevolver={(d) => { void devolverDoc(d); }}
          onAbrirLiberar={(ot) => { setErrorLiberar(null); setLiberarOt(ot); }} onCerrarLiberar={() => setLiberarOt(null)}
          onConfirmarLiberar={(m) => { void confirmarLiberar(m); }} />
      )}
    </div>
  );
}
