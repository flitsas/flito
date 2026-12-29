// FLITO — Finanzas · Comprobantes (HU #12612, Feature #12605, Épica #12245). La puerta única por la
// que entra cualquier comprobante o soporte de un trámite, y la cola de lo que FLITO leyó.
//
// La página ES la cola (UX §2, disposición A): pills de estado, dos selects, tabla agrupada por
// carga, y dos modales: «Cargar comprobantes» (`CargaComprobantes`) y el detalle (`DetalleComprobante`),
// que en un pendiente es el panel de asociación (HU #12634) y en un aplicado o descartado la ficha en
// solo lectura. Guardas por `hasFuncion`, nunca por rol.
//
// Bug #15217: un pendiente se resuelve en su propia fila (`components/flito/comprobantes/`); el detalle es opcional. Tras
// resolver, la fila sale al momento y la cola se refresca sin esqueleto. Lo escrito vive en memoria (`useBorradores`).
//
// HU #12635: el chip de Estado dice los SEIS estados de asociación (`asociacionDe`, espejo del
// servidor), el selector «Estado de asociación» afina la pill y vive en `?asociacion=` (derivado de
// la URL, calco de `?alerta=` en Trámites), y la celda Trámite salta a Gestión Trámites por placa.
//
// HU #13904: el toast gana el ✕ y se cuelga de <body> por encima del modal (el detalle ya no se
// cierra al desaplicar o reemplazar), y entra el aviso de saldo negativo (AC6): solo con la
// respuesta de aplicar o de reemplazar, cerrable, y se va en la siguiente acción.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import FiltrosPlegables from '../components/flit/FiltrosPlegables';
import {
  CONCEPTO_COSTO_LABEL, CONCEPTOS_COSTO, MOTIVO_PENDIENTE_COMPROBANTE_LABEL, MOTIVOS_PENDIENTE_COMPROBANTE,
  ORIGEN_CARGA_COMPROBANTE, TOPE_COMPROBANTES_MASIVO, type AsociacionComprobante, type BuscarComprobantesBodyDto, type ComprobanteDetalleDto, type ComprobanteListaDto, type ConceptoCosto, type EstadoComprobante,
  type ListaComprobantesDto, type MotivoPendienteComprobante, type OrigenCargaComprobante, type ResultadoCargaComprobantes, type ResultadoMasivoComprobantesDto,
} from '@operaciones/shared-types';
import { ApiError, api, errorMessage } from '../lib/api';
import { comprobantesApi } from '../lib/comprobantesApi';
import { useAuth } from '../lib/auth';
import {
  ASOCIACION_COMPROBANTE_LABEL, OPCIONES_ASOCIACION, PILL_DE_ASOCIACION, RUTA_COMPROBANTES,
  agruparPorCarga, alertasSaldo as alertasDe, esAsociacionComprobante, etiquetaChipCarga, releerComprobante, textoAlertaSaldo, type AlertaSaldoBolsa,
} from '../lib/comprobantes';
import {
  COPY_YA_RESUELTO_COLA, borradorDesdePanel, borradorInicial, inicialDesdeFila, necesitaAyuda, textoErrorReleer, type InicialPanel,
} from '../lib/comprobantesResolucion';
import ModalPortal from '../components/flit/ModalPortal';
import { hasPage } from '../lib/permissions';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import PageContentSkeleton from '../components/flit/PageContentSkeleton';
import Paginacion from '../components/flit/Paginacion';
import StatusChip from '../components/flit/StatusChip';
import { BarraAccion } from '../components/flit/Bloques';
import CargaComprobantes from '../components/flito/CargaComprobantes';
import DetalleComprobante from '../components/flito/DetalleComprobante';
import AccionesMasivasComprobantes from '../components/flito/AccionesMasivasComprobantes';
import ReclasificarComprobantes from '../components/flito/ReclasificarComprobantes';
import DialogoDescartar from '../components/flito/comprobantes/DialogoDescartar';
import type { OperacionesFila } from '../components/flito/comprobantes/FilaComprobante';
import GrupoDeCarga from '../components/flito/comprobantes/GrupoDeCarga';
import { useAplicarFila, type AperturaDetalle } from '../components/flito/comprobantes/useAplicarFila';
import { useBorradores } from '../components/flito/comprobantes/useBorradores';
import { useRevision } from '../components/flito/comprobantes/useRevision';
import { FlitCard, FlitEmpty, FlitPillButton, FlitPillGroup, FlitTable, FlitTh, flitInp } from '../components/flit/flitPageKit';
import GradientButton, { claseBoton } from '../components/flit/GradientButton';
import AvisoOutlookPausado from '../components/flito/outlook/AvisoOutlookPausado';
import { RUTA_OUTLOOK } from '../lib/outlook';
import { Icono } from '../components/flit/kit/Icono';

type Pill = EstadoComprobante | 'todos';
const PILLS: { valor: Pill; rotulo: string }[] = [
  { valor: 'pendiente', rotulo: 'Pendientes' }, { valor: 'aplicado', rotulo: 'Aplicados' },
  { valor: 'descartado', rotulo: 'Descartados' }, { valor: 'todos', rotulo: 'Todos' },
];
const PAGE_SIZE = 50;
/** Lo que se compara para decir si releer cambió algo. */
const LECTURA = ['placaLeida', 'idFlitLeido', 'vinLeido', 'concepto', 'tipoDocumento', 'valor', 'sugerenciaConcepto'] as const;
/** El mismo relleno que las celdas de `FilaComprobante`. */
const TH = '!px-2 xl:!px-3';
const COLUMNAS = 6; // + 1 con la casilla de selección masiva

const COPY_SIN_FUNCION = 'Tu usuario no tiene la función “Ver la cola de comprobantes”. Pídesela a un administrador.';
const COPY_ERROR_COLA = 'No se pudo cargar la cola de comprobantes.';
const COPY_VACIO = 'No hay comprobantes por asociar.';
const COPY_VACIO_FILTRADO = 'Ningún comprobante coincide con los filtros.';
const COPY_VACIO_SIN_DESCUENTO = 'No hay comprobantes aplicados sin descuento en bolsa.';
const COPY_AVISO_SIN_DESCUENTO = 'Aquí también aparecen comprobantes que no descuentan a propósito (organismo o compañía autogestionada, o sin bolsa). Revisa cada caso antes de reclasificar.';
const COPY_MEZCLA = 'No mezcles pendientes con aplicados: con pendientes puedes aplicar o descartar; con aplicados, cambiar el concepto. Quita la selección actual para elegir la otra clase.';
const COPY_VACIO_CORREO = 'No hay comprobantes llegados por correo con estos filtros.';
const ROTULO_ORIGEN: Record<OrigenCargaComprobante, string> = { correo: 'Correo', manual: 'Manual' };
const COPY_VACIO_FILTRADO_PASO = 'Cambia el estado de asociación, el concepto, el motivo, el trámite o la placa, o pulsa Limpiar filtros.';

type ChipCarga = { loteId: string; etiqueta: string };
/** El detalle abierto. Sin `c`: se abrió desde el resultado de una carga y no hay fila detrás. */
interface Abierto extends AperturaDetalle {
  id: string; c?: ComprobanteListaDto; inicial?: InicialPanel | null;
  /** Un paso de «Revisar uno tras otro». `movido`: ya no es el documento con el que se abrió. */
  revision?: { aviso: string; pasando: boolean; movido: boolean };
}
const textoResumen = ({ ayuda, esperan }: { ayuda: number; esperan: number }): string => {
  const piden = ayuda === 0 ? 'Ningún comprobante necesita tu ayuda.' : ayuda === 1 ? '1 comprobante necesita tu ayuda.' : `${ayuda} comprobantes necesitan tu ayuda.`;
  if (esperan === 0) return piden;
  const sujeto = ayuda === 0 ? `${esperan}` : esperan === 1 ? 'Otro' : `Otros ${esperan}`;
  return `${piden} ${sujeto} ${esperan === 1 ? 'espera a que el trámite avance y se reintenta solo' : 'esperan a que el trámite avance y se reintentan solos'}.`;
};

export default function FlitoComprobantes() {
  const { user, hasFuncion, funciones } = useAuth();
  const puedeVerCola = hasFuncion('comprobantes.cola.ver');
  const puedeCargar = hasFuncion('comprobantes.lote.cargar');
  const puedeVer = hasFuncion('comprobantes.comprobante.ver');
  const puedeVerTramites = hasPage(user, 'flito_tramites');
  const puedeOutlook = hasPage(user, 'flito_comprobantes_outlook');
  // Bug #15068 (ítem 6): masivo con las MISMAS funciones del individual (PanelAsociacion).
  const puedeAplicar = hasFuncion('comprobantes.comprobante.aplicar');
  const puedeDescartar = hasFuncion('comprobantes.comprobante.descartar');
  const puedeMasivo = puedeAplicar || puedeDescartar;
  const puedeReclasificar = hasFuncion('comprobantes.comprobante.reclasificar');
  const puedeSeleccionar = puedeMasivo || puedeReclasificar;
  const puedeReleer = hasFuncion('comprobantes.comprobante.releer');
  const puedeBuscar = hasFuncion('comprobantes.tramites.buscar');

  // `?asociacion=` DERIVADO de la URL (slim D-4): un valor que no está en el enum cuenta como ausente
  // y NO se reescribe al entrar; desaparece en el primer cambio de filtro.
  const [searchParams, setSearchParams] = useSearchParams();
  const asociacionParam = searchParams.get('asociacion');
  const asociacion: AsociacionComprobante | '' = esAsociacionComprobante(asociacionParam) ? asociacionParam : '';

  // La pill arranca en la que implica la asociación de la URL (Aplicados con `aplicado_manual`).
  const [pill, setPill] = useState<Pill>(() => (asociacion ? PILL_DE_ASOCIACION[asociacion] : 'pendiente'));
  const [concepto, setConcepto] = useState<ConceptoCosto | ''>('');
  const [motivo, setMotivo] = useState<MotivoPendienteComprobante | ''>('');
  // Épica #15147: origen de la carga (correo de Outlook o a mano). No es PII: va como query en el GET.
  const [origen, setOrigen] = useState<OrigenCargaComprobante | ''>('');
  const [chipCarga, setChipCarga] = useState<ChipCarga | null>(null);
  // Bug #15068: filtros por body (la placa es PII: nunca en la URL de la página ni en la query del API).
  const [idFlitTxt, setIdFlitTxt] = useState('');
  const [placaTxt, setPlacaTxt] = useState('');
  const [idFlitQ, setIdFlitQ] = useState('');
  const [placaQ, setPlacaQ] = useState('');
  const [sinDescuento, setSinDescuento] = useState(false);
  const [page, setPage] = useState(1);
  const [nonce, setNonce] = useState(0);

  const [data, setData] = useState<ListaComprobantesDto | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<{ texto: string; sinFuncion: boolean } | null>(null);
  const [totalPendientes, setTotalPendientes] = useState<number | null>(null);
  const [anuncio, setAnuncio] = useState('');
  const anunciarAlRefrescar = useRef(false);
  // Toast de éxito (AC4/AC5): comparte la ÚNICA región `status` de la página con el anuncio sr-only.
  const [toast, setToast] = useState('');
  const [alertasSaldo, setAlertasSaldo] = useState<AlertaSaldoBolsa[]>([]);

  const [modalCarga, setModalCarga] = useState(false);
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  const [descartando, setDescartando] = useState<ComprobanteListaDto | null>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  // Selección masiva: solo pendientes, hasta TOPE_COMPROBANTES_MASIVO. La regla de negocio es del servidor.
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [buscandoTodos, setBuscandoTodos] = useState(false);
  const [avisoTope, setAvisoTope] = useState('');
  const [errorTodos, setErrorTodos] = useState('');
  const nombres = useRef<Map<string, string>>(new Map());
  const estados = useRef<Map<string, EstadoComprobante>>(new Map());
  const [reclasificar, setReclasificar] = useState<{ conceptoInicial: ConceptoCosto | '' } | null>(null);

  // Un filtro de texto solo consulta con el largo mínimo; debajo se muestra ayuda y no se consulta.
  const idFlitOk = idFlitQ.length >= 2 ? idFlitQ : '';
  const placaOk = placaQ.length >= 3 ? placaQ : '';
  const usaBuscar = idFlitOk !== '' || placaOk !== '' || sinDescuento;

  const hayFiltros = pill !== 'pendiente' || asociacion !== '' || concepto !== '' || motivo !== '' || origen !== '' || chipCarga !== null
    || idFlitTxt !== '' || placaTxt !== '' || sinDescuento;

  const escribirAsociacion = (v: AsociacionComprobante | '') => {
    const next = new URLSearchParams(searchParams);
    if (v) next.set('asociacion', v); else next.delete('asociacion');
    setSearchParams(next, { replace: true });
  };
  // Cambiar un filtro vuelve a la página 1; la paginación es la única que mueve `page` por su cuenta.
  // Regla pill ↔ selector (slim D-1): la pill es el estado grueso y el selector el fino; nunca se
  // contradicen. Una pill que deja fuera la opción elegida la vacía; una opción mueve la pill.
  // Un `?asociacion=` que no está en el enum se ignora al entrar y se retira al primer cambio de filtro.
  const retirarAsociacionInvalida = () => { if (asociacionParam !== null && !asociacion) escribirAsociacion(''); };
  const cambiarPill = (p: Pill) => {
    setPill(p); if (p !== 'pendiente') setMotivo(''); if (p !== 'aplicado') setSinDescuento(false); setPage(1);
    if (asociacion && p !== 'todos' && PILL_DE_ASOCIACION[asociacion] !== p) escribirAsociacion(''); else retirarAsociacionInvalida();
  };
  const cambiarAsociacion = (v: AsociacionComprobante | '') => {
    escribirAsociacion(v);
    const p = v ? PILL_DE_ASOCIACION[v] : pill;
    setPill(p); if (p !== 'pendiente') setMotivo(''); if (p !== 'aplicado') setSinDescuento(false); setPage(1);
  };
  const cambiarSinDescuento = () => {
    const v = !sinDescuento;
    setSinDescuento(v); setPage(1);
    if (v) {
      setPill('aplicado'); setMotivo('');
      if (asociacion && PILL_DE_ASOCIACION[asociacion] !== 'aplicado') escribirAsociacion(''); else retirarAsociacionInvalida();
    } else retirarAsociacionInvalida();
  };
  useEffect(() => {
    const t = setTimeout(() => {
      if (idFlitTxt === idFlitQ && placaTxt === placaQ) return;
      setIdFlitQ(idFlitTxt); setPlacaQ(placaTxt); setPage(1);
    }, 400);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idFlitTxt, placaTxt]);

  const cambiarConcepto = (c: ConceptoCosto | '') => { setConcepto(c); setPage(1); retirarAsociacionInvalida(); };
  const cambiarMotivo = (m: MotivoPendienteComprobante | '') => { setMotivo(m); setPage(1); retirarAsociacionInvalida(); };
  const cambiarOrigen = (o: OrigenCargaComprobante | '') => { setOrigen(o); setPage(1); retirarAsociacionInvalida(); };
  const ponerChipCarga = (loteId: string, iso: string) => { setChipCarga({ loteId, etiqueta: etiquetaChipCarga(iso) }); setPage(1); retirarAsociacionInvalida(); };
  const quitarChipCarga = () => { setChipCarga(null); setPage(1); retirarAsociacionInvalida(); };

  const limpiarFiltros = () => {
    setPill('pendiente'); setConcepto(''); setMotivo(''); setOrigen(''); setChipCarga(null); escribirAsociacion(''); setPage(1);
    setIdFlitTxt(''); setPlacaTxt(''); setIdFlitQ(''); setPlacaQ(''); setSinDescuento(false);
  };
  const refrescar = useCallback(() => setNonce((n) => n + 1), []);
  /** Refresco tras resolver algo en la tabla: sin esqueleto, para no perder ni el sitio ni lo que se está escribiendo. */
  const enSilencio = useRef(false);
  const refrescarYAnunciar = useCallback(() => { anunciarAlRefrescar.current = true; enSilencio.current = true; setNonce((n) => n + 1); }, []);
  const refrescarEnSilencio = useCallback(() => { enSilencio.current = true; setNonce((n) => n + 1); }, []);

  /** Listado con el filtro vigente: GET sin filtros nuevos; POST `…/buscar` (body) con idFlit, placa o «sin descuento». */
  const listar = (pg: number, size: number, estado?: string) => {
    if (usaBuscar) {
      const body: BuscarComprobantesBodyDto = { page: pg, pageSize: size };
      if (estado) body.estado = estado;
      if (asociacion) body.asociacion = asociacion;
      if (concepto) body.concepto = concepto;
      if (origen) body.origenCarga = origen;
      if (motivo && (estado === 'pendiente')) body.motivo = motivo;
      if (chipCarga) body.loteId = chipCarga.loteId;
      if (idFlitOk) body.idFlit = idFlitOk;
      if (placaOk) body.placa = placaOk;
      if (sinDescuento) body.sinDescuentoBolsa = true;
      return comprobantesApi.buscar(body);
    }
    const q = new URLSearchParams({ page: String(pg), pageSize: String(size) });
    if (estado) q.set('estado', estado);
    if (asociacion) q.set('asociacion', asociacion);
    if (concepto) q.set('concepto', concepto);
    if (origen) q.set('origenCarga', origen);
    if (motivo && estado === 'pendiente') q.set('motivo', motivo);
    if (chipCarga) q.set('loteId', chipCarga.loteId);
    return api.get<ListaComprobantesDto>(`${RUTA_COMPROBANTES}?${q.toString()}`);
  };

  useEffect(() => {
    // `funciones` null = `/mios` aún no llegó: fail-closed, sin pedir nada todavía.
    if (funciones === null) return undefined;
    if (!puedeVerCola) { setCargando(false); setError({ texto: COPY_SIN_FUNCION, sinFuncion: true }); return undefined; }
    let vivo = true;
    if (!enSilencio.current) setCargando(true);
    enSilencio.current = false;
    setError(null);
    listar(page, PAGE_SIZE, pill !== 'todos' ? pill : undefined)
      .then((d) => {
        if (!vivo) return;
        // Al resolver la última fila de la última página, esa página deja de existir.
        if (d.items.length === 0 && d.total > 0 && page > 1) { setPage(Math.max(1, Math.min(page - 1, Math.ceil(d.total / d.pageSize)))); return; }
        setData(d);
        for (const it of d.items) { nombres.current.set(it.id, it.archivo.nombre); estados.current.set(it.id, it.estado); }
        // El contador de la pill es el total de `estado=pendiente` sin más filtros; con filtros se conserva el último.
        if (pill === 'pendiente' && !asociacion && !concepto && !origen && !motivo && !chipCarga && !usaBuscar) setTotalPendientes(d.total);
        if (anunciarAlRefrescar.current) {
          anunciarAlRefrescar.current = false;
          setAnuncio(`Cola actualizada: ${pill === 'pendiente' ? d.total : (totalPendientes ?? d.total)} pendientes`);
        }
      })
      .catch((e) => {
        if (!vivo) return;
        const sinFuncion = e instanceof ApiError && e.status === 403;
        setError({ texto: sinFuncion ? COPY_SIN_FUNCION : errorMessage(e), sinFuncion });
      })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  // `totalPendientes` solo se lee para el anuncio; no debe relanzar la consulta.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [funciones, puedeVerCola, pill, asociacion, concepto, origen, motivo, chipCarga, idFlitOk, placaOk, sinDescuento, page, nonce]);

  useEffect(() => { setSeleccion(new Set()); setAvisoTope(''); setErrorTodos(''); }, [pill, asociacion, concepto, origen, motivo, chipCarga, idFlitOk, placaOk, sinDescuento]);

  // ── Bug #15217: resolver en la fila ──
  const borradores = useBorradores();
  const refsFila = useRef(new Map<string, HTMLElement>());
  const registrar = useCallback((id: string, el: HTMLElement | null) => { if (el) refsFila.current.set(id, el); else refsFila.current.delete(id); }, []);
  const grupos = useMemo(() => (data ? agruparPorCarga(data.items) : []), [data]);
  const orden = useMemo(() => grupos.flatMap((g) => g.filas), [grupos]);

  /** El foco pasa a la fila siguiente; si la persona ya está en otra parte, no se le quita. */
  const enfocarSiguiente = (c: ComprobanteListaDto, forzar: boolean) => {
    const activo = document.activeElement;
    if (!forzar && activo && activo !== document.body && !refsFila.current.get(c.id)?.closest('tr')?.contains(activo)) return;
    const i = orden.findIndex((x) => x.id === c.id);
    const vecino = orden[i + 1] ?? orden[i - 1];
    setTimeout(() => ((vecino && refsFila.current.get(vecino.id)) || tituloRef.current)?.focus(), 0);
  };
  /** Un pendiente que dejó de serlo: sale de la vista al momento y la cola se refresca por detrás. */
  const retirar = (c: ComprobanteListaDto, r?: ComprobanteListaDto) => {
    revision.resuelto(c.id);
    borradores.quitar(c.id);
    setSeleccion((s) => { if (!s.has(c.id)) return s; const n = new Set(s); n.delete(c.id); return n; });
    if (r) estados.current.set(c.id, r.estado);
    setData((d) => {
      if (!d || !d.items.some((x) => x.id === c.id)) return d;
      if (pill !== 'pendiente') return r ? { ...d, items: d.items.map((x) => (x.id === c.id ? r : x)) } : d;
      const { resumen } = d;
      return {
        ...d, total: d.total - 1, items: d.items.filter((x) => x.id !== c.id),
        resumen: resumen && (necesitaAyuda(c) ? { ...resumen, ayuda: Math.max(0, resumen.ayuda - 1) } : { ...resumen, esperan: Math.max(0, resumen.esperan - 1) }),
      };
    });
    if (c.estado === 'pendiente') setTotalPendientes((n) => (n === null ? n : Math.max(0, n - 1)));
    refrescarEnSilencio();
  };
  const resuelto = (c: ComprobanteListaDto | undefined, texto: string, alertas: AlertaSaldoBolsa[] = [], r?: ComprobanteListaDto) => {
    setToast(texto); setAlertasSaldo(alertas);
    if (c) retirar(c, r); else refrescar();
  };
  const yaResuelto = (c: ComprobanteListaDto) => { enfocarSiguiente(c, false); resuelto(c, COPY_YA_RESUELTO_COLA); };

  // ── «Revisar uno tras otro»: el mismo modal cambia de documento ──
  const quedan = data?.resumen?.ayuda ?? 0;
  const filtro = [pill, asociacion, concepto, origen, motivo, chipCarga?.loteId, idFlitOk, placaOk, sinDescuento].join('|');
  const revision = useRevision({ orden, quedan, filtro, pagina: page, listar: (pg) => listar(pg, PAGE_SIZE, 'pendiente'), onPagina: setPage });
  const ultimoPaso = useRef(0);

  const abrir = (c: ComprobanteListaDto, apertura: AperturaDetalle & { aviso?: string; movido?: boolean } = {}) => {
    ultimoPaso.current += 1;
    const inicial = inicialDesdeFila(c, borradores.tiene(c.id) ? borradores.de(c) : undefined);
    const { aviso = '', movido = false, ...resto } = apertura;
    // Con lo pendiente a la vista, abrir uno ya es revisar: al resolverlo se pasa al siguiente.
    const enRevision = pill === 'pendiente' && !!data?.resumen && necesitaAyuda(c);
    setAbierto({ id: c.id, c, inicial, ...resto, ...(enRevision && { revision: { aviso, pasando: false, movido } }) });
  };
  const terminarRevision = (texto: string) => { setAbierto(null); setToast(texto); setTimeout(() => tituloRef.current?.focus(), 0); };
  /** Abre el siguiente a `actual`. `restantes`: cuántos necesitan ayuda sin contar el que se acaba de resolver. */
  const pasar = async (actual: ComprobanteListaDto | null, restantes: number, aviso: string) => {
    ultimoPaso.current += 1;
    const paso = ultimoPaso.current;
    if (actual) setAbierto((a) => a && { ...a, revision: { aviso, pasando: true, movido: true } });
    try {
      const c = actual ? await revision.siguiente(actual.id, restantes) : await revision.primero();
      if (paso !== ultimoPaso.current) return; // Cerró el detalle, o abrió otro, mientras se buscaba.
      if (c) abrir(c, { aviso, movido: !!actual });
      else terminarRevision([aviso, restantes === 0 ? 'No quedan comprobantes por revisar.' : `${restantes === 1 ? 'Dejaste 1' : `Dejaste ${restantes}`} por revisar.`].filter(Boolean).join(' '));
    } catch {
      if (paso === ultimoPaso.current) terminarRevision([aviso, 'No se pudo cargar el siguiente comprobante.'].filter(Boolean).join(' '));
    }
  };
  const { aplicar, aplicando } = useAplicarFila({
    de: borradores.de, poner: borradores.poner, onAbrir: abrir, onYaResuelto: yaResuelto,
    onAplicado: (c, r, texto) => { enfocarSiguiente(c, false); resuelto(c, texto, alertasDe(r), r); },
  });
  const releerFila = async (c: ComprobanteListaDto): Promise<string> => {
    const antes = borradores.de(c);
    try {
      const d = await releerComprobante(c.id);
      if (d.estado !== 'pendiente') {
        enfocarSiguiente(c, false);
        resuelto(c, d.estado === 'aplicado' ? `Con la nueva lectura, FLITO lo aplicó${d.tramite ? ` a ${d.tramite.idFlit}` : ''}.` : COPY_YA_RESUELTO_COLA, [], d);
        return '';
      }
      const cambio = LECTURA.some((k) => d[k] !== c[k]) || d.resolucion?.falta !== c.resolucion?.falta;
      setData((x) => x && { ...x, items: x.items.map((y) => (y.id === d.id ? { ...y, ...d } : y)) });
      // Lo que la persona escribió mientras se leía manda sobre la lectura nueva.
      if (cambio) borradores.poner(d, (b) => (b.q === antes.q && b.concepto === antes.concepto && b.tramiteId === antes.tramiteId ? borradorInicial(d) : {}));
      refrescarEnSilencio();
      return cambio ? 'Lectura actualizada.' : 'La lectura no cambió.';
    } catch (e) { return textoErrorReleer(e); }
  };

  const cerrarDetalle = () => {
    ultimoPaso.current += 1;
    // El modal devuelve el foco a donde se abrió; si ya se avanzó, va a la fila del documento que se estaba viendo.
    if (abierto?.revision?.movido) setTimeout(() => (refsFila.current.get(abierto.id) ?? tituloRef.current)?.focus(), 0);
    setAbierto(null);
  };
  const alResuelto = (texto: string, alertas: AlertaSaldoBolsa[] = []) => {
    const c = abierto?.c;
    if (c && abierto?.revision) {
      setToast(''); setAlertasSaldo(alertas);
      retirar(c);
      void pasar(c, Math.max(0, quedan - 1), texto);
      return;
    }
    setAbierto(null);
    if (c) enfocarSiguiente(c, true);
    resuelto(c, texto, alertas);
  };
  /** HU #13904: desaplicado o reemplazado. El detalle sigue abierto (se repinta solo); la cola se refresca. */
  const alCorregido = (texto: string, alertas: AlertaSaldoBolsa[]) => {
    if (abierto) revision.olvidar(abierto.id);
    setToast(texto);
    setAlertasSaldo(alertas);
    refrescarEnSilencio();
  };
  const alReleido = (d?: ComprobanteDetalleDto) => {
    if (d) borradores.quitar(d.id);
    refrescarYAnunciar();
  };
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  const alListo = (loteId: string, r: ResultadoCargaComprobantes) => {
    setModalCarga(false);
    // A la pestaña donde quedó lo de esta carga. Con solo duplicados o fallidos no hay a dónde ir.
    if (r.pendientes.length > 0) cambiarPill('pendiente'); else if (r.aplicados.length > 0) cambiarPill('aplicado');
    ponerChipCarga(loteId, new Date().toISOString());
    anunciarAlRefrescar.current = true;
    setNonce((n) => n + 1);
  };

  const totalPaginas = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  // La selección es de UNA clase a la vez: pendientes (aplicar/descartar) o aplicados (cambiar concepto).
  const primeraSel = seleccion.values().next().value as string | undefined;
  const estadoSel = primeraSel ? estados.current.get(primeraSel) : undefined;
  const claseSel: 'pendiente' | 'aplicado' | null = estadoSel === 'pendiente' || estadoSel === 'aplicado' ? estadoSel : null;
  const permitida = (k: 'pendiente' | 'aplicado') => (k === 'pendiente' ? puedeMasivo : puedeReclasificar);
  const claseCandidata = claseSel ?? (pill === 'aplicado' ? 'aplicado' : puedeMasivo ? 'pendiente' : 'aplicado');
  const claseObjetivo = permitida(claseCandidata) ? claseCandidata : null;
  const idsClasePagina = useMemo(
    () => (data && claseObjetivo ? data.items.filter((c) => c.estado === claseObjetivo).map((c) => c.id) : []), [data, claseObjetivo]);
  const marcadasPagina = idsClasePagina.filter((id) => seleccion.has(id)).length;
  const todasPagina = idsClasePagina.length > 0 && marcadasPagina === idsClasePagina.length;
  const columnas = puedeSeleccionar ? COLUMNAS + 1 : COLUMNAS;
  const claseLink: 'pendiente' | 'aplicado' | null = pill === 'aplicado' ? (puedeReclasificar ? 'aplicado' : null)
    : (pill === 'pendiente' || pill === 'todos') && puedeMasivo ? 'pendiente' : null;
  const hayClaseLink = claseLink !== null && !!data && data.items.some((c) => c.estado === claseLink);
  const rotuloClase = claseLink === 'aplicado' ? 'aplicados' : 'pendientes';

  const alternarFila = (id: string) => setSeleccion((s) => {
    const n = new Set(s);
    if (n.has(id)) { n.delete(id); return n; }
    const primero = s.values().next().value as string | undefined;
    if (primero && estados.current.get(primero) !== estados.current.get(id)) { setAvisoTope(COPY_MEZCLA); return s; }
    if (n.size < TOPE_COMPROBANTES_MASIVO) n.add(id);
    else setAvisoTope(`Solo puedes seleccionar ${TOPE_COMPROBANTES_MASIVO} por operación. Procesa estos y repite con el resto.`);
    return n;
  });
  const alternarPagina = () => setSeleccion((s) => {
    const n = new Set(s);
    if (todasPagina) { for (const id of idsClasePagina) n.delete(id); return n; }
    for (const id of idsClasePagina) { if (n.size >= TOPE_COMPROBANTES_MASIVO) break; n.add(id); }
    return n;
  });

  /** Recorre el listado con el filtro vigente (solo la clase pedida) hasta juntar el tope de ids. */
  const seleccionarTodosDelFiltro = async (clase: 'pendiente' | 'aplicado') => {
    setBuscandoTodos(true); setErrorTodos(''); setAvisoTope('');
    try {
      const ids: string[] = [];
      let total = 0;
      for (let pg = 1; ids.length < TOPE_COMPROBANTES_MASIVO; pg += 1) {
        const d = await listar(pg, PAGE_SIZE, clase);
        total = d.total;
        for (const it of d.items) {
          if (it.estado !== clase) continue;
          nombres.current.set(it.id, it.archivo.nombre); estados.current.set(it.id, it.estado);
          if (ids.length < TOPE_COMPROBANTES_MASIVO) ids.push(it.id);
        }
        if (d.items.length === 0 || pg * d.pageSize >= d.total) break;
      }
      setSeleccion(new Set(ids));
      if (total > ids.length) setAvisoTope(`Se seleccionaron ${ids.length} de ${total}; repite la operación para el resto.`);
    } catch {
      setErrorTodos(`No se pudieron seleccionar los ${clase === 'aplicado' ? 'aplicados' : 'pendientes'} del filtro. Inténtalo de nuevo.`);
    } finally { setBuscandoTodos(false); }
  };

  const alResultadoMasivo = (r: ResultadoMasivoComprobantesDto) => {
    // Los omitidos y fallidos quedan seleccionados para reintentar o revisar; el resto sale de la selección.
    const siguen = new Set(r.filas.filter((f) => f.resultado === 'omitido' || f.resultado === 'fallido').map((f) => f.id));
    for (const f of r.filas) if (!siguen.has(f.id)) revision.resuelto(f.id);
    setSeleccion(siguen);
    setAvisoTope('');
    refrescar();
  };

  const alReclasificado = (idsPendientes: string[]) => {
    setSeleccion(new Set(idsPendientes)); setAvisoTope('');
    refrescar();
  };
  /** Clic en «Parece: X» de un aplicado: pre-selecciona la fila y abre el diálogo con ese concepto. */
  const sugerir = (id: string, c: ConceptoCosto) => { setSeleccion(new Set([id])); setAvisoTope(''); setReclasificar({ conceptoInicial: c }); };

  const operaciones: OperacionesFila = {
    vistaPendientes: pill === 'pendiente', puedeVer, puedeVerTramites, puedeBuscar, puedeReclasificar,
    borradorDe: borradores.de, poner: borradores.poner, aplicar, aplicando, releer: puedeReleer ? releerFila : null,
    descartar: puedeDescartar ? setDescartando : null, onVer: abrir, onSugerir: sugerir, registrar,
  };

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-5 lg:gap-6">
      <PageHeaderCard
        title="Finanzas — Comprobantes"
        icono="flito-comprobantes"
        miga={[{ etiqueta: 'Finanzas' }]}
        subtitle="Sube cualquier comprobante o soporte de un trámite; FLITO lo lee y lo aplica solo cuando cruza con un único trámite. Lo que no, lo asocias desde aquí."
        titleRef={tituloRef}
        actions={(puedeCargar || puedeOutlook) && (
          <>
            {puedeOutlook && <Link to={RUTA_OUTLOOK} className={claseBoton('secondary')}>Desde Outlook</Link>}
            {puedeCargar && <GradientButton onClick={() => setModalCarga(true)}>Cargar comprobantes</GradientButton>}
          </>
        )}
      />
      <div className="space-y-2 empty:hidden"><AvisoOutlookPausado /></div>
      {/* UNA región `status` (toast + anuncio sr-only), colgada de <body> para quedar ENCIMA del modal
          (z-[70] > z-[60] de FlitModal): dentro de <main> ningún z-index pasa por encima (ModalPortal).
          En móvil deja libre el ✕ del modal (`right-16`); desde `sm` va centrado. */}
      <ModalPortal>
        <div className={toast ? 'kit-aviso fixed left-4 right-16 top-4 z-[70] w-auto sm:left-1/2 sm:right-auto sm:w-full sm:max-w-md sm:-translate-x-1/2' : undefined}
          data-kit={toast ? 'aviso' : undefined} data-tono={toast ? 'ok' : undefined}>
          {toast && <img src="/kit/aviso-ok.svg" alt="" aria-hidden="true" className="kit-aviso__icono" />}
          <p role="status" aria-live="polite" className={toast ? 'kit-aviso__texto m-0' : 'sr-only'}>{toast || anuncio}</p>
          {toast && (
            <button type="button" aria-label="Cerrar aviso" onClick={() => setToast('')} className="kit-aviso__cerrar">
              <Icono nombre="cerrar" size={16} />
            </button>
          )}
        </div>
      </ModalPortal>
      {alertasSaldo.length > 0 && (
        <div className="kit-alerta text-sm" data-kit="alerta" data-tono="warn">
          <div role="status" className="min-w-0 flex-1 space-y-1 py-1">
            {alertasSaldo.map((a) => <p key={a.bolsaId}>{textoAlertaSaldo(a)}</p>)}
          </div>
          <button type="button" aria-label="Cerrar el aviso de saldo" onClick={() => setAlertasSaldo([])} className="kit-aviso__cerrar">
            <Icono nombre="cerrar" size={16} />
          </button>
        </div>
      )}

      <FlitCard className="flex flex-wrap items-center gap-3">
        <FlitPillGroup>
          {PILLS.map((p) => (
            <FlitPillButton key={p.valor} active={pill === p.valor} pressed={pill === p.valor} onClick={() => cambiarPill(p.valor)}>
              {p.rotulo}{p.valor === 'pendiente' && totalPendientes !== null && <span className="ml-1 font-normal">{totalPendientes}</span>}
            </FlitPillButton>
          ))}
        </FlitPillGroup>
        {/* Épica #14560 (b): en teléfono los desplegables se pliegan tras «Filtros (n)»; solo presentación. */}
        <FiltrosPlegables modo="linea"
          activos={[asociacion !== '', concepto !== '', origen !== '', pill === 'pendiente' && motivo !== '', idFlitTxt !== '', placaTxt !== '', sinDescuento].filter(Boolean).length}>
        <label className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          <span className="sr-only">Estado de asociación</span>
          <select className={`${flitInp} w-auto py-1.5`} value={asociacion} onChange={(e) => cambiarAsociacion(e.target.value as AsociacionComprobante | '')}>
            <option value="">Todos los estados de asociación</option>
            {OPCIONES_ASOCIACION.map((a) => <option key={a} value={a}>{ASOCIACION_COMPROBANTE_LABEL[a]}</option>)}
          </select>
        </label>
        <label className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          <span className="sr-only">Concepto</span>
          <select className={`${flitInp} w-auto py-1.5`} value={concepto} onChange={(e) => cambiarConcepto(e.target.value as ConceptoCosto | '')}>
            <option value="">Todos los conceptos</option>
            {CONCEPTOS_COSTO.map((c) => <option key={c} value={c}>{CONCEPTO_COSTO_LABEL[c]}</option>)}
          </select>
        </label>
        <label className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          <span className="sr-only">Origen de carga</span>
          <select className={`${flitInp} w-auto py-1.5`} value={origen} onChange={(e) => cambiarOrigen(e.target.value as OrigenCargaComprobante | '')}>
            <option value="">Todos los orígenes</option>
            {ORIGEN_CARGA_COMPROBANTE.map((o) => <option key={o} value={o}>{ROTULO_ORIGEN[o]}</option>)}
          </select>
        </label>
        {pill === 'pendiente' && (
          <label className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            <span className="sr-only">Motivo</span>
            <select className={`${flitInp} w-auto py-1.5`} value={motivo} onChange={(e) => cambiarMotivo(e.target.value as MotivoPendienteComprobante | '')}>
              <option value="">Todos los motivos</option>
              {MOTIVOS_PENDIENTE_COMPROBANTE.map((m) => <option key={m} value={m}>{MOTIVO_PENDIENTE_COMPROBANTE_LABEL[m]}</option>)}
            </select>
          </label>
        )}
        <label className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          <span className="sr-only">Trámite (ID FLIT)</span>
          <input type="text" className={`${flitInp} w-40 py-1.5`} placeholder="Trámite (ID FLIT)" maxLength={30} autoComplete="off"
            value={idFlitTxt} onChange={(e) => setIdFlitTxt(e.target.value.toUpperCase().replace(/\s/g, ''))}
            aria-describedby={idFlitTxt.length === 1 ? 'ayuda-idflit' : undefined} />
          {idFlitTxt.length === 1 && <span id="ayuda-idflit" className="block">Escribe al menos 2 caracteres</span>}
        </label>
        <label className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          <span className="sr-only">Placa</span>
          <input type="text" className={`${flitInp} w-32 py-1.5`} placeholder="Placa" maxLength={12} autoComplete="off"
            value={placaTxt} onChange={(e) => setPlacaTxt(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            aria-describedby={placaTxt.length > 0 && placaTxt.length < 3 ? 'ayuda-placa' : undefined} />
          {placaTxt.length > 0 && placaTxt.length < 3 && <span id="ayuda-placa" className="block">Escribe al menos 3 caracteres</span>}
        </label>
        <FlitPillButton active={sinDescuento} pressed={sinDescuento} onClick={cambiarSinDescuento}>Aplicados sin descuento en bolsa</FlitPillButton>
        </FiltrosPlegables>
        {chipCarga && (
          <span className="inline-flex items-center gap-1">
            <StatusChip tone="active">{chipCarga.etiqueta}{data && ` · ${data.total} documentos`}</StatusChip>
            <button type="button" className="flit-focus rounded px-1 text-sm" style={{ color: 'var(--color-text-secondary)' }}
              aria-label="Quitar el filtro de carga" onClick={quitarChipCarga}>✕</button>
          </span>
        )}
        {hayFiltros && (
          <GradientButton variant="secondary" className="ml-auto" onClick={limpiarFiltros}>Limpiar filtros</GradientButton>
        )}
      </FlitCard>

      {sinDescuento && (
        <p role="note" className="m-0 rounded-lg border px-4 py-3 text-sm" style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)', color: 'var(--color-text-secondary)' }}>
          {COPY_AVISO_SIN_DESCUENTO}
        </p>
      )}

      {puedeSeleccionar && (
        <AccionesMasivasComprobantes ids={[...seleccion]} puedeAplicar={puedeAplicar} puedeDescartar={puedeDescartar}
          clase={claseSel} puedeReclasificar={puedeReclasificar} onCambiarConcepto={() => setReclasificar({ conceptoInicial: '' })}
          nombreDe={(id) => nombres.current.get(id) ?? 'Comprobante'} onLimpiar={() => { setSeleccion(new Set()); setAvisoTope(''); }}
          onResultado={alResultadoMasivo} />
      )}

      {puedeReclasificar && (
        <ReclasificarComprobantes peticion={reclasificar} ids={[...seleccion]} nombreDe={(id) => nombres.current.get(id) ?? 'Comprobante'}
          onCerrar={() => setReclasificar(null)} onResultado={alReclasificado} />
      )}

      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm" style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)' }}>
          <span className="text-[color:var(--kit-rojo-texto)]">{error.sinFuncion ? error.texto : `${COPY_ERROR_COLA} ${error.texto}`}</span>
          {!error.sinFuncion && <GradientButton variant="secondary" onClick={refrescar}>Reintentar</GradientButton>}
        </div>
      ) : cargando || !data || (data.items.length === 0 && data.total > 0) ? (
        <div aria-busy="true"><PageContentSkeleton /></div>
      ) : data.items.length === 0 ? (
        <FlitEmpty>
          {sinDescuento ? (
            <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{COPY_VACIO_SIN_DESCUENTO}</p>
          ) : hayFiltros ? (
            <>
              <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{origen === 'correo' ? COPY_VACIO_CORREO : COPY_VACIO_FILTRADO}</p>
              <p className="mt-1">{COPY_VACIO_FILTRADO_PASO}</p>
            </>
          ) : (
            <>
              <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{COPY_VACIO}</p>
              <p className="mt-1">Cuando cargues documentos, los que FLITO no pueda aplicar solo aparecen aquí. Empieza con Cargar comprobantes, arriba.</p>
            </>
          )}
        </FlitEmpty>
      ) : (
        <>
          {data.resumen && data.resumen.ayuda + data.resumen.esperan > 0 && <div className="[&>*]:!mb-0">
              <BarraAccion accion={data.resumen.ayuda > 0 && puedeVer && <GradientButton size="sm" onClick={() => void pasar(null, quedan, '')}>Revisar uno tras otro</GradientButton>}>{textoResumen(data.resumen)}</BarraAccion>
            </div>}
          <Paginacion total={data.total} page={data.page} totalPaginas={totalPaginas} sustantivo={pill === 'pendiente' ? 'pendientes' : 'comprobantes'}
            onPrev={() => setPage((p) => Math.max(1, p - 1))} onNext={() => setPage((p) => Math.min(totalPaginas, p + 1))} />
          {hayClaseLink && claseLink && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <button type="button" className="flit-focus rounded font-medium underline disabled:opacity-60" style={{ color: 'var(--color-action)' }}
                disabled={buscandoTodos} aria-busy={buscandoTodos || undefined} onClick={() => void seleccionarTodosDelFiltro(claseLink)}>
                {buscandoTodos ? 'Seleccionando…' : `Seleccionar todos los ${rotuloClase} del filtro (hasta ${TOPE_COMPROBANTES_MASIVO})`}
              </button>
              {errorTodos && <span role="alert" className="text-[color:var(--kit-rojo-texto)]">{errorTodos}</span>}
            </div>
          )}
          {avisoTope && <p role="status" className="m-0 text-sm" style={{ color: 'var(--color-text-secondary)' }}>{avisoTope}</p>}
          <FlitTable label="Cola de comprobantes">
            <thead>
              <tr>
                {puedeSeleccionar && (
                  <FlitTh className={TH}>
                    <input type="checkbox" className="flit-focus size-4" aria-label={`Seleccionar los ${claseObjetivo === 'aplicado' ? 'aplicados' : 'pendientes'} de esta página`}
                      checked={todasPagina} disabled={idsClasePagina.length === 0}
                      ref={(el) => { if (el) el.indeterminate = marcadasPagina > 0 && !todasPagina; }} onChange={alternarPagina} />
                  </FlitTh>
                )}
                <FlitTh className={TH}>Documento</FlitTh><FlitTh className={TH}>{pill === 'pendiente' ? 'Qué falta' : 'Estado'}</FlitTh><FlitTh className={TH}>Placa y trámite</FlitTh>
                <FlitTh className={TH}>Concepto</FlitTh><FlitTh className={`${TH} !text-right`}>Valor</FlitTh><FlitTh className={`${TH} !text-right`}>Acciones</FlitTh>
              </tr>
            </thead>
            {grupos.map((g, i) => (
              // La clave no lleva el id de la primera fila: al resolverla se remontaría el grupo y se perdería el foco.
              <GrupoDeCarga key={`${g.loteId}-${grupos.slice(0, i).filter((x) => x.loteId === g.loteId).length}`} grupo={g} op={operaciones} columnas={columnas} conCasilla={puedeSeleccionar}
                seleccionable={(estado) => (puedeMasivo && estado === 'pendiente') || (puedeReclasificar && estado === 'aplicado')}
                seleccion={seleccion} onMarcar={alternarFila} onSoloEstaCarga={() => ponerChipCarga(g.loteId, g.cabecera.createdAt)} />
            ))}
          </FlitTable>
          <Paginacion total={data.total} page={data.page} totalPaginas={totalPaginas} sustantivo={pill === 'pendiente' ? 'pendientes' : 'comprobantes'}
            onPrev={() => setPage((p) => Math.max(1, p - 1))} onNext={() => setPage((p) => Math.min(totalPaginas, p + 1))} />
        </>
      )}

      {modalCarga && (
        <CargaComprobantes onClose={() => setModalCarga(false)} onListo={alListo} onVerOriginal={(id) => setAbierto({ id })} />
      )}
      {abierto && (
        <DetalleComprobante id={abierto.id} inicial={abierto.inicial} apertura={abierto} onBorrador={(d) => { if (abierto.c) borradores.poner(abierto.c, borradorDesdePanel(d)); }}
          revision={abierto.revision && abierto.c ? {
            quedan: revision.porRevisar(abierto.id), puedeSaltar: quedan > 1, aviso: abierto.revision.aviso, pasando: abierto.revision.pasando,
            onSaltar: () => { if (abierto.c) { revision.saltar(abierto.id); void pasar(abierto.c, quedan, ''); } },
            onYaResuelto: () => alResuelto('Alguien ya había resuelto el anterior.'),
          } : null}
          onClose={cerrarDetalle} onColaActualizada={alReleido} onResuelto={alResuelto} onCorregido={alCorregido} restoreFocusRef={tituloRef} />
      )}
      {descartando && (
        <DialogoDescartar c={descartando} onCerrar={() => setDescartando(null)}
          onDescartado={() => { setDescartando(null); enfocarSiguiente(descartando, true); resuelto(descartando, 'Comprobante descartado.'); }}
          onYaResuelto={() => { setDescartando(null); enfocarSiguiente(descartando, true); resuelto(descartando, COPY_YA_RESUELTO_COLA); }} />
      )}
    </div>
  );
}
