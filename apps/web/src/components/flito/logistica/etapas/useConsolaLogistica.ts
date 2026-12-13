// Estado compartido de la consola de Logística por etapas (Épica #15021, bloque 5; delta §9.2). MUDADO de
// `FlitoLogistica.tsx`, que queda como cascarón: las facetas, las actas, los trámites, el detalle y los modales.
//
// Cada etapa carga lo suyo al entrar (spec F1): nada se pide al montar la consola. Los trámites, al abrir «Todos los
// trámites aprobados»; las actas, al entrar a «Entregas» o «En camino»; las facetas, en «En camino» y con la tabla.
// Un 403 quita la etapa de la tira y deja el aviso de la regla 2. Los filtros viajan en el cuerpo de `POST /buscar`:
// ni la URL de la página ni la del API llevan placa, VIN o NIT (AC5).
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActaFilaLogistica, BuscarLogisticaCuerpo, CompaniaCerrableLogistica, EtapaLogistica, ListadoTramitesLogistica,
} from '@operaciones/shared-types';
import { api, ApiError } from '../../../../lib/api';
import { useAuth } from '../../../../lib/auth';
import { esRechazoDeAlcance, mensajeEscrituraLogistica, mensajeLecturaLogistica, mensajePdfLogistica } from '../../../../lib/mensajesLogisticaHttp';
import { nuevaKey } from '../../../../lib/viajesCliente';
import { toastError } from '../../../flit/ToastFlito';
import { useLtPendientes } from '../bandeja/useLtPendientes';
import type { ActaDetalle, TramiteDetalle } from '../consolaLogistica';
import { ETAPAS, capacidadesLogistica } from './etapasLogistica';

export interface Facetas {
  estados: string[]; empresas: Array<{ nit: string; nombre: string | null }>;
  organismos: Array<{ codigo: string; nombre: string | null }>;
  companiasCerrables: CompaniaCerrableLogistica[];
}
export type CargaFacetas = 'cargando' | 'ok' | 'error' | 'error403';
/**
 * El aviso de página de la regla 2: el nombre de lo perdido («Entregas», «Motivos de llegada») o `null` («esta
 * sección», una ruta que no es de la consola). `enBarra`: era una etapa de la tira («Se la quitamos de la barra.»).
 */
export interface AvisoAcceso { nombre: string | null; enBarra: boolean }
export interface MotivoPendiente { tipo: 'novedad' | 'devolucion'; id: string; trasladoId?: string; llave?: string }

const DEBOUNCE_BUSCAR_MS = 400;

export function useConsolaLogistica() {
  const { hasFuncion, tipoEnlace } = useAuth();
  const c = capacidadesLogistica(hasFuncion, tipoEnlace);
  const { puedeVerTramites, puedeListarActas, puedeFiltrar, puedeRegistrarViaje, puedeVerFlit, esProveedor } = c;
  const ltPend = useLtPendientes(c.puedeResolverLt);

  // ── Regla 2: una etapa que responde 403 con la página abierta sale de la tira y deja el aviso de página ──
  const [perdidas, setPerdidas] = useState<ReadonlySet<EtapaLogistica>>(() => new Set());
  const [avisoAcceso, setAvisoAcceso] = useState<AvisoAcceso | null>(null);
  const perder = useCallback((etapa: EtapaLogistica) => {
    setPerdidas((prev) => (prev.has(etapa) ? prev : new Set([...prev, etapa])));
    setAvisoAcceso({ nombre: ETAPAS[etapa].etiqueta, enBarra: true });
  }, []);

  // ── Trámites («Historial › Todos los trámites aprobados»): solo al abrirla ──
  const [tramitesActivos, setTramitesActivos] = useState(false);
  const [data, setData] = useState<ListadoTramitesLogistica | null>(null);
  const [falloTramites, setFalloTramites] = useState(false);
  const [refrescando, setRefrescando] = useState(false);
  const [tramitesDesactualizados, setTramitesDesactualizados] = useState(false);
  const [buscar, setBuscar] = useState('');
  const [buscarDebounced, setBuscarDebounced] = useState('');
  const [estadosSel, setEstadosSel] = useState<string[]>([]);
  const [empresaSel, setEmpresaSel] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => setBuscarDebounced(buscar), DEBOUNCE_BUSCAR_MS);
    return () => window.clearTimeout(t);
  }, [buscar]);

  // El último pedido manda: una respuesta vieja no pisa la lista de los filtros de ahora.
  const pedidoTramites = useRef(0);
  const hayTramites = useRef(false);
  const cargarTramites = useCallback(() => {
    if (!puedeVerTramites) return;
    const id = ++pedidoTramites.current;
    setRefrescando(true);
    setFalloTramites(false);
    const cuerpo: BuscarLogisticaCuerpo = {};
    if (buscarDebounced.trim()) cuerpo.buscar = buscarDebounced.trim();
    if (estadosSel.length) cuerpo.estados = estadosSel;
    if (empresaSel) cuerpo.empresas = [empresaSel];
    api.post<ListadoTramitesLogistica>('/flito/logistica/buscar', cuerpo)
      .then((r) => {
        if (id !== pedidoTramites.current) return;
        hayTramites.current = true;
        setData(r); setTramitesDesactualizados(false); setRefrescando(false);
      })
      .catch((e: unknown) => {
        if (id !== pedidoTramites.current) return;
        setRefrescando(false);
        if (e instanceof ApiError && e.status === 403) { perder('historial'); return; }
        if (hayTramites.current) setTramitesDesactualizados(true);
        else setFalloTramites(true);
      });
  }, [puedeVerTramites, buscarDebounced, estadosSel, empresaSel, perder]);
  useEffect(() => { if (tramitesActivos) cargarTramites(); }, [tramitesActivos, cargarTramites]);
  /**
   * Al abrir la tabla: la primera vez carga; las siguientes, refresco silencioso (no se borra lo ya visto). Identidad
   * estable: quien la llama al abrir no la vuelve a llamar porque cambió un filtro (eso ya lo recarga el efecto de arriba).
   */
  const alAbrir = useRef({ tramitesActivos, cargarTramites });
  useEffect(() => { alAbrir.current = { tramitesActivos, cargarTramites }; }, [tramitesActivos, cargarTramites]);
  const abrirTramites = useCallback(() => {
    if (alAbrir.current.tramitesActivos) alAbrir.current.cargarTramites();
    else setTramitesActivos(true);
  }, []);

  // ── Actas («Entregas»; la recepción en FLIT es de «En camino», `SeccionEnCamino` de B3U-b) ──
  const [actas, setActas] = useState<ActaFilaLogistica[] | null>(null);
  const [falloActas, setFalloActas] = useState(false);
  const [actasDesactualizadas, setActasDesactualizadas] = useState(false);
  const actasPedidas = useRef(false);
  const hayActas = useRef(false);
  const cargarActas = useCallback(() => {
    if (!puedeListarActas) return;
    actasPedidas.current = true;
    setFalloActas(false);
    api.get<ActaFilaLogistica[]>('/flito/logistica/actas')
      .then((r) => { hayActas.current = true; setActas(r); setActasDesactualizadas(false); })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 403) { perder('entregas'); return; }
        if (hayActas.current) setActasDesactualizadas(true);
        else setFalloActas(true);
      });
  }, [puedeListarActas, perder]);

  // ── Facetas («En camino › Recogido, sin viaje» y los filtros de la tabla de trámites) ──
  const [facetas, setFacetas] = useState<Facetas | null>(null);
  const [facetasCarga, setFacetasCarga] = useState<CargaFacetas>('cargando');
  const [viajesDesactualizados, setViajesDesactualizados] = useState(false);
  const hayFacetas = useRef(false);
  const facetasPedidas = useRef(false);
  const pideFacetas = puedeFiltrar || puedeRegistrarViaje;
  const recargarFacetas = useCallback((silencioso = false) => {
    facetasPedidas.current = true;
    if (!pideFacetas) { setFacetas(null); setFacetasCarga('ok'); return Promise.resolve(); }
    if (!silencioso) setFacetasCarga('cargando');
    return api.get<Facetas>('/flito/logistica/facetas')
      .then((f) => { hayFacetas.current = true; setFacetas(f); setFacetasCarga('ok'); setViajesDesactualizados(false); })
      .catch((e) => {
        const prohibido = e instanceof ApiError && e.status === 403;
        // Regla 2, como la pestaña Viajes de antes: sin las facetas no hay «Recogido, sin viaje». Si era todo lo de «En
        // camino» (sin `consola.ver`), la etapa sale de la tira; si no, queda el aviso con el nombre de la sección.
        if (prohibido && puedeRegistrarViaje) {
          if (puedeVerFlit) setAvisoAcceso({ nombre: 'Recogido, sin viaje', enBarra: false });
          else perder('en-camino');
        }
        // Refresco silencioso fallido: lo que se ve no se borra; aviso en la sección.
        if (silencioso && hayFacetas.current && !prohibido) { setViajesDesactualizados(true); return; }
        hayFacetas.current = false;
        setFacetas(null);
        setFacetasCarga(prohibido ? 'error403' : 'error');
      });
  }, [pideFacetas, puedeRegistrarViaje, puedeVerFlit, perder]);

  /** Al entrar a una etapa que las usa: la primera vez con esqueleto, después en silencio. */
  const asegurarFacetas = useCallback(() => { void recargarFacetas(hayFacetas.current); }, [recargarFacetas]);
  const asegurarActas = useCallback(() => { cargarActas(); }, [cargarActas]);

  /** Tras una acción: se refresca solo lo que ya se pidió. */
  const cargar = useCallback(() => {
    if (tramitesActivos) cargarTramites();
    if (actasPedidas.current) cargarActas();
  }, [tramitesActivos, cargarTramites, cargarActas]);
  const refrescarTodo = useCallback(() => {
    cargar();
    if (facetasPedidas.current) void recargarFacetas(true);
  }, [cargar, recargarFacetas]);

  // ── Modales compartidos ──
  const [busy, setBusy] = useState(false);
  const [detalle, setDetalle] = useState<TramiteDetalle | null>(null);
  const [motivoModal, setMotivoModal] = useState<MotivoPendiente | null>(null);
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);
  const [despacharActa, setDespacharActa] = useState<ActaFilaLogistica | null>(null);
  const [transportadoraActa, setTransportadoraActa] = useState<ActaFilaLogistica | null>(null);
  const [anularActa, setAnularActa] = useState<ActaFilaLogistica | null>(null);
  const [actaDetalle, setActaDetalle] = useState<ActaDetalle | null>(null);

  const confirmarMotivo = async (motivo: string) => {
    if (!motivoModal) return;
    setBusy(true); setErrorMotivo(null);
    try {
      if (motivoModal.tipo === 'novedad') await api.post(`/flito/logistica/documentos/${motivoModal.id}/novedad`, { motivo });
      else if (motivoModal.trasladoId) await api.post(`/flito/logistica/traslados/${motivoModal.trasladoId}/devolucion`, { motivo }, { 'Idempotency-Key': motivoModal.llave ?? nuevaKey() });
      else await api.post(`/flito/logistica/actas/${motivoModal.id}/devolucion`, { motivo });
      setMotivoModal(null);
      refrescarTodo();
    } catch (e) {
      setErrorMotivo(mensajeEscrituraLogistica(e));
      if (esRechazoDeAlcance(e)) cargar();
    } finally { setBusy(false); }
  };

  const toggleEstado = (e: string) => setEstadosSel((prev) => (prev.includes(e) ? prev.filter((x) => x !== e) : [...prev, e]));
  const limpiarFiltros = () => { setBuscar(''); setBuscarDebounced(''); setEstadosSel([]); setEmpresaSel(''); };

  // Ajeno e inexistente se ven idénticos: el helper solo mira el estado HTTP. Id estable: un toast por acción.
  const avisarLectura = (m: { texto: string; reintentar: boolean; recargar: boolean }, reintento: () => void, idToast: string) => {
    toastError(m.texto, m.reintentar ? reintento : undefined, { id: idToast });
    if (m.recargar) cargar();
  };
  const verDetalle = (id: string) => {
    api.get<TramiteDetalle>(`/flito/logistica/${id}`).then(setDetalle)
      .catch((e: unknown) => avisarLectura(mensajeLecturaLogistica(e, 'tramite'), () => verDetalle(id), 'logistica-detalle'));
  };
  const verActa = (id: string) => {
    api.get<ActaDetalle>(`/flito/logistica/actas/${id}`).then(setActaDetalle)
      .catch((e: unknown) => avisarLectura(mensajeLecturaLogistica(e, 'acta'), () => verActa(id), 'logistica-detalle'));
  };
  const descargarPdf = (id: string) => {
    api.get<{ url: string }>(`/flito/logistica/actas/${id}/pdf`).then(({ url }) => { window.open(url, '_blank'); })
      .catch((e: unknown) => avisarLectura(mensajePdfLogistica(e), () => descargarPdf(id), 'logistica-pdf'));
  };
  const pedirNovedad = (docId: string) => { setErrorMotivo(null); setMotivoModal({ tipo: 'novedad', id: docId }); };
  const pedirDevolucion = (a: ActaFilaLogistica) => {
    setErrorMotivo(null);
    // El proveedor devuelve el viaje a FLIT por su traslado: `/actas/:id/devolucion` se lo rechaza.
    const porTraslado = esProveedor && a.punto === 'flit' && a.trasladoId;
    setMotivoModal({ tipo: 'devolucion', id: a.id, ...(porTraslado ? { trasladoId: a.trasladoId as string, llave: nuevaKey() } : {}) });
  };

  const conFiltro = buscarDebounced.trim() !== '' || estadosSel.length > 0 || empresaSel !== '';

  return {
    c, ltPend,
    perdidas, perder, avisoAcceso, setAvisoAcceso,
    tramites: {
      data, falloTramites, refrescando, tramitesDesactualizados, cargarTramites, abrirTramites,
      buscar, setBuscar, estadosSel, toggleEstado, empresaSel, setEmpresaSel, limpiarFiltros, conFiltro,
    },
    actas: { actas, falloActas, actasDesactualizadas, cargarActas, asegurarActas },
    facetas: { facetas, facetasCarga, viajesDesactualizados, recargarFacetas, asegurarFacetas },
    cargar, refrescarTodo,
    modales: {
      busy, detalle, setDetalle, motivoModal, setMotivoModal, errorMotivo, confirmarMotivo,
      despacharActa, setDespacharActa, transportadoraActa, setTransportadoraActa, anularActa, setAnularActa,
      actaDetalle, setActaDetalle,
    },
    verDetalle, verActa, descargarPdf, pedirNovedad, pedirDevolucion,
  };
}

export type ConsolaLogistica = ReturnType<typeof useConsolaLogistica>;
