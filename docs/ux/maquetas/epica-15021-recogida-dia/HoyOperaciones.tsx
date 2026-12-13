// Pestaña «Hoy» de Operaciones (maqueta de la Épica #15021, bloque 1 · v2.1 del 2026-12-12). Descartable: no es producto.
// Estado local con esperas simuladas de 0,7 s para que se vean los estados ocupados sin API.
// Modelo (decisiones de David, 2026-12-12; todo decidido):
//   · Lo aprobado de compañías con logística entra solo a «Pendientes».
//   · Operaciones marca y pulsa «Mandar a recoger»: el modal del mensajero se abre directo (un clic), con UN mensajero
//     para toda la recogida y el mensajero asignado POR OT: una OT del mismo proveedor puede ir con otro como excepción;
//     la de una compañía de otro proveedor pide un mensajero de ese proveedor o se desmarcan sus registros.
//   · Cada envío es una recogida numerada con su hora. Lo enviado SALE de «Pendientes» y queda en su tarjeta, arriba.
//   · Lo que no se envía, o se aprueba después, sigue pendiente para la siguiente recogida, con sus días contados.
//   · Lo de una compañía con la logística encendida y sin proveedor: «Bloqueado · sin proveedor», cuenta con alerta y
//     no se puede mandar a recoger (aviso arriba de «Pendientes» con qué hacer).
//   · Mientras el mensajero no haya empezado, una OT enviada se libera desde «Ver documentos» («Liberar OT», con motivo):
//     sus documentos vuelven a pendientes. Las recogidas de días anteriores con alguna OT sin cerrar salen arriba, con
//     alerta desde el día hábil siguiente.
import { useEffect, useRef, useState } from 'react';
import CampoFiltro from '@/components/flit/CampoFiltro';
import DataTable, { type ColumnaTabla, type SeleccionTabla } from '@/components/flit/DataTable';
import FiltrosPlegables from '@/components/flit/FiltrosPlegables';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import GradientButton from '@/components/flit/GradientButton';
import InlineAlert from '@/components/flit/InlineAlert';
import KpiCard from '@/components/flit/KpiCard';
import MenuFila, { type OpcionMenuFila } from '@/components/flit/MenuFila';
import type { Rango } from '@/components/flit/RangoFechas';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import { FlitCard, flitBtnSecondarySm } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import { AvisoNoActualizado } from '@/components/flito/logistica/consolaLogistica';
import {
  BarraLote, CabeceraRecogida, CeldaOcupada, DrawerRecogida, EsqueletoHoy, ModalGestionCliente, ModalLiberarOt, ModalMensajero,
  TarjetaRecogida, columnasDocumentos, otsDe, porMensajero, type Asignacion, type ResultadoMensajero,
} from './piezas';
import {
  AGRUPAR, COMPANIAS, LT_PENDIENTES, MENSAJEROS, OPERADOR, OPERADOR_DOS, ORGANISMOS, OTS, PUEDE_CLIENTES, RECOGIDAS_DEMO,
  RECOGIDA_ANTERIOR,
  ULTIMO_AYER, UMBRAL, VISTA, accionesDe, claveRecogida, cuandoRecogida, docsIniciales, esBloqueado, etiquetaRecogida,
  horaRecogida, lista, mensajeroEnFrase, nombreCompania, nombreOrganismo,
  nombreOt, nombreProveedor, objetoDoc, ordenDocs, otDe, otId, plural, proveedorDe, sujetoDoc, type Agrupar, type Doc,
  type Recogida, type TipoDoc,
} from './mocks';

type Fase = 'cargando' | 'error' | 'vacio' | 'lista';
interface Filtros { companias: string[]; ots: string[]; creado: Rango; documento: '' | TipoDoc; alerta: boolean }
type Modal = null | { tipo: 'cliente' | 'enviar'; ids: string[] } | { tipo: 'cambiar'; clave: number };
type Accion = 'correo' | 'cliente' | 'volver';
interface Ocupado { clave: string; ids: string[] }

const ESPERA = 700;
const SIN_FILTROS: Filtros = { companias: [], ots: [], creado: { desde: '', hasta: '' }, documento: '', alerta: false };
/** Vistas que arrancan con las recogidas 1 (9:10 a. m.) y 2 (11:40 a. m.) enviadas y dos documentos aprobados después. */
const CON_RECOGIDAS = [
  'enviada', 'siguiente', 'ver-recogida', 'cambiar-mensajero', 'todo-enviado', 'otro-envio', 'solo-lectura', 'ot-abierta', 'liberar-ot',
  'liberar-ot-error',
].includes(VISTA);
/** Vistas con la recogida 2 del viernes, que sigue con sus OT sin cerrar (alerta desde el día hábil siguiente). */
const CON_ANTERIOR = ['ot-abierta', 'liberar-ot', 'liberar-ot-error'].includes(VISTA);
/** Los tres documentos con alerta: todos de compañías de Logística Andina (caso a: el mensajero puede con todo). */
const SELECCION_DEMO = ['ZZB204-licencia', 'ZZB207-licencia', 'ZZA101-licencia'];
/**
 * Caso b: los tres de Logística Andina (2 OT), cuatro de Mensajería del Valle (3 OT: ZZA 107 y ZZA 115 comparten la de
 * Valle Claro, así se ve que una OT tiene un solo mensajero) y dos de Envíos del Norte (2 OT).
 */
const SELECCION_CONFLICTO = [...SELECCION_DEMO, 'ZZD402-licencia', 'ZZA107-licencia', 'ZZA115-licencia', 'ZZC318-licencia', 'ZZF601-licencia', 'ZZF604-licencia'];
/** `conflicto-resuelto`: las OT de Mensajería del Valle con Carla Muestra (para todo el grupo), la de ZZF 601 con Elena Ficticia y ZZF 604 desmarcado. */
const RESUELTO_DEMO: Asignacion = {
  'ZZD402-licencia': 'carla', 'ZZA107-licencia': 'carla', 'ZZA115-licencia': 'carla', 'ZZC318-licencia': 'carla', 'ZZF601-licencia': 'elena',
};
const DESMARCADO_DEMO = ['ZZF604-licencia'];
/** `enviar-excepcion`: caso a con la OT de Puerto Arena (ZZB 204 y ZZB 207) con Bruno Ejemplo como excepción. */
const EXCEPCION_DEMO: Asignacion = { 'ZZB204-licencia': 'bruno', 'ZZB207-licencia': 'bruno' };
/** Cuenta con alerta: lo que lleva `UMBRAL` días hábiles o más y lo bloqueado (sin proveedor), sea cual sea su día. */
const esAlerta = (d: Doc) => esBloqueado(d) || d.dias >= UMBRAL;
/** En celular (< 768 px) los grupos empiezan plegados: se ve la lista de grupos con su resumen. */
const CELULAR = window.matchMedia('(max-width: 767px)').matches;

const esPendiente = (d: Doc) => d.ubicacion === 'ruta' && !d.recogida;
function docsDeVista(): Doc[] {
  let docs = docsIniciales({ enviada: CON_RECOGIDAS });
  // Nada se aprobó después de la recogida 2: no queda nada pendiente.
  if (VISTA === 'todo-enviado') docs = docs.filter((d) => !esPendiente(d));
  // Mientras usted miraba, otra persona envió lo pendiente como recogida 3.
  if (VISTA === 'otro-envio') {
    docs = docs.map((d) => (esPendiente(d) ? { ...d, recogida: 3, mensajero: proveedorDe(d.compania) === 'andina' ? 'bruno' : 'carla' } : d));
  }
  if (VISTA === 'sin-alertas') return docs.map((d): Doc => ({ ...d, dias: Math.min(d.dias, UMBRAL - 1) }));
  if (VISTA !== 'excepciones' && VISTA !== 'seleccion-mixta') return docs;
  return docs.map((d): Doc => {
    // Marcado ayer: se puede deshacer mientras el trámite siga esperando el documento, sin el límite del mismo día.
    if (d.id === 'ZZC314-licencia') {
      return { ...d, ubicacion: 'cliente', motivo: 'El cliente lo recoge con su propio mensajero', marca: { por: OPERADOR, hora: '4:05 p. m.', fecha: '11 dic.' } };
    }
    if (d.id === 'ZZD402-licencia') return { ...d, ubicacion: 'correo', origenCorreo: 'marcado', marca: { por: OPERADOR, hora: '8:20 a. m.' } };
    return d;
  });
}
const DOCS_INICIALES = docsDeVista();
const PENDIENTES_INICIALES = DOCS_INICIALES.filter(esPendiente).map((d) => d.id);

function recogidasDeVista(): Recogida[] {
  if (!CON_RECOGIDAS) return [];
  if (CON_ANTERIOR) return [RECOGIDA_ANTERIOR, ...RECOGIDAS_DEMO];
  return VISTA === 'otro-envio' ? [...RECOGIDAS_DEMO, { numero: 3, hora: horaRecogida(3), por: OPERADOR_DOS, principal: 'bruno' }] : RECOGIDAS_DEMO;
}
function seleccionDeVista(): Set<string> {
  if (['seleccion', 'cliente-lote', 'enviar', 'enviar-excepcion', 'error-envio'].includes(VISTA)) return new Set(SELECCION_DEMO);
  // Tres pendientes y uno bloqueado: «Mandar a recoger (3 de 4)» y la línea que explica por qué.
  if (VISTA === 'sin-proveedor') return new Set([...SELECCION_DEMO, 'ZZH801-licencia']);
  if (VISTA === 'seleccion-mixta') return new Set([...SELECCION_DEMO, 'ZZD402-licencia']);
  if (VISTA === 'conflicto' || VISTA === 'sin-mensajeros') return new Set(SELECCION_CONFLICTO);
  if (VISTA === 'conflicto-resuelto') return new Set(SELECCION_CONFLICTO.filter((k) => !DESMARCADO_DEMO.includes(k)));
  if (VISTA === 'siguiente' || VISTA === 'enviar-todo') return new Set(PENDIENTES_INICIALES);
  return new Set();
}
function filtrosDeVista(): Filtros {
  if (VISTA === 'filtros') return { ...SIN_FILTROS, companias: ['leasing', 'renting'], creado: { desde: '2026-12-01', hasta: '2026-12-10' } };
  if (VISTA === 'alerta' || VISTA === 'sin-alertas') return { ...SIN_FILTROS, alerta: true };
  if (VISTA === 'sin-resultados') return { ...SIN_FILTROS, companias: ['leasing'], ots: [otId('santa-brisa', 'valle')] };
  return SIN_FILTROS;
}
function modalDeVista(): Modal {
  if (VISTA === 'cliente') return { tipo: 'cliente', ids: ['ZZA107-licencia'] };
  if (VISTA === 'cliente-lote') return { tipo: 'cliente', ids: SELECCION_DEMO };
  if (['enviar', 'enviar-excepcion', 'error-envio'].includes(VISTA)) return { tipo: 'enviar', ids: SELECCION_DEMO };
  if (['conflicto', 'conflicto-resuelto', 'sin-mensajeros'].includes(VISTA)) return { tipo: 'enviar', ids: SELECCION_CONFLICTO };
  if (VISTA === 'enviar-todo') return { tipo: 'enviar', ids: PENDIENTES_INICIALES };
  if (VISTA === 'cambiar-mensajero') return { tipo: 'cambiar', clave: 1 };
  return null;
}
/** `sin-mensajeros`: Envíos del Norte no tiene ningún mensajero activo (lo de Mensajería del Valle ya va con Carla Muestra). */
const MENSAJEROS_ACTIVOS = VISTA === 'sin-mensajeros' ? MENSAJEROS.filter((m) => m.proveedor !== 'norte') : MENSAJEROS;
const ASIGNACION_DEMO: Asignacion | undefined = VISTA === 'conflicto-resuelto' ? RESUELTO_DEMO
  : VISTA === 'enviar-excepcion' ? EXCEPCION_DEMO
    : VISTA === 'sin-mensajeros' ? { 'ZZD402-licencia': 'carla', 'ZZA107-licencia': 'carla', 'ZZA115-licencia': 'carla', 'ZZC318-licencia': 'carla' } : undefined;
const ERROR_ENVIO = 'No pudimos mandar la recogida. Revise su conexión e inténtelo de nuevo: no salió nada y lo marcado sigue pendiente.';
const ERROR_LIBERAR = 'No pudimos liberar la OT. Inténtelo de nuevo: sus documentos siguen en la recogida.';
/** `liberar-ot` y `liberar-ot-error`: el diálogo abierto sobre la OT de Loma Verde de la recogida del viernes. */
const LIBERAR_DEMO = ['liberar-ot', 'liberar-ot-error'].includes(VISTA)
  ? { clave: claveRecogida(RECOGIDA_ANTERIOR), ot: otId('loma-verde', 'valle') } : null;

/** Lo bloqueado no tiene OT (sin proveedor no hay par organismo × proveedor): al agrupar por OT va en «Sin OT». */
const claveGrupo = (a: Agrupar, d: Doc) => (a === 'compania' ? `compania:${d.compania}` : esBloqueado(d) ? 'ot:sin' : `ot:${otDe(d)}`);
/** Grupos abiertos en escritorio y plegados en celular; correo y cliente, plegados (abiertos en las vistas que los muestran). */
const defectoAbierto = (k: string) => (k === 'correo' || k === 'cliente' ? VISTA === 'excepciones' || VISTA === 'seleccion-mixta' : !CELULAR);
function invertidosDeVista(): Set<string> {
  if (!CELULAR || VISTA !== 'alerta') return new Set();
  return new Set(DOCS_INICIALES.filter((d) => esPendiente(d) && esAlerta(d)).map((d) => claveGrupo(AGRUPAR, d)));
}
const enRuta = (organismo: string) => ORGANISMOS.find((o) => o.id === organismo)?.enRuta ?? true;

/** Lo que sale de una recogida o de pendientes pierde la recogida y el mensajero. «Volver» lo deja pendiente otra vez. */
function mover(d: Doc, accion: Accion, hora: string, motivo?: string): Doc {
  const marca = { por: OPERADOR, hora };
  const base: Doc = { ...d, recogida: undefined, mensajero: undefined, motivo: undefined, marca: undefined, origenCorreo: undefined };
  if (accion === 'correo') return { ...base, ubicacion: 'correo', origenCorreo: 'marcado', marca };
  if (accion === 'cliente') return { ...base, ubicacion: 'cliente', motivo, marca };
  // Volver: a pendientes; lo de un organismo fuera de ruta vuelve a «Llegan por correo a FLIT».
  return enRuta(d.organismo) ? { ...base, ubicacion: 'ruta' } : { ...base, ubicacion: 'correo', origenCorreo: 'fuera-de-ruta' };
}
function mensaje(accion: Accion, ds: Doc[], recogida?: string, anulada = false): string {
  const uno = ds.length === 1 ? ds[0] : null;
  const fin = anulada ? ` La recogida ${recogida} quedó sin documentos y se anuló.` : '';
  if (uno && recogida) {
    const que = accion === 'volver' ? 'y volvió a pendientes.' : accion === 'cliente' ? ': ahora la gestiona el cliente.' : ': pasó a «Llegan por correo a FLIT».';
    return `${sujetoDoc(uno)} salió de la recogida ${recogida}${accion === 'volver' ? ' ' : ''}${que}${fin}`;
  }
  const n = ds.length;
  if (accion === 'correo') return uno ? `${sujetoDoc(uno)}: pasó a «Llegan por correo a FLIT».` : `${n} documentos pasaron a «Llegan por correo a FLIT».`;
  if (accion === 'cliente') return uno ? `${sujetoDoc(uno)}: ahora la gestiona el cliente.` : `${n} documentos: ahora los gestiona el cliente.`;
  return uno ? `${sujetoDoc(uno)} volvió a pendientes.` : `${n} documentos volvieron a pendientes.`;
}

export default function HoyOperaciones({ onVerLtPendientes }: { onVerLtPendientes?: () => void }) {
  const [fase, setFase] = useState<Fase>(() => (['cargando', 'error', 'vacio'].includes(VISTA) ? VISTA as Fase : 'lista'));
  const [docs, setDocs] = useState<Doc[]>(DOCS_INICIALES);
  const [recogidas, setRecogidas] = useState<Recogida[]>(recogidasDeVista);
  /** El último «Mensajero para toda la recogida»: viene preseleccionado en el siguiente envío. */
  const [ultimo, setUltimo] = useState(CON_RECOGIDAS ? 'bruno' : ULTIMO_AYER);
  const [filtros, setFiltros] = useState<Filtros>(filtrosDeVista);
  const [agrupar, setAgrupar] = useState<Agrupar>(AGRUPAR);
  const [marcados, setMarcados] = useState<Set<string>>(seleccionDeVista);
  const [invertidos, setInvertidos] = useState<Set<string>>(invertidosDeVista);
  const [modal, setModal] = useState<Modal>(modalDeVista);
  const [errorModal, setErrorModal] = useState<string | null>(VISTA === 'error-envio' ? ERROR_ENVIO : null);
  const [drawer, setDrawer] = useState<number | null>(VISTA === 'ver-recogida' ? 1 : LIBERAR_DEMO?.clave ?? null);
  /** Diálogo «Liberar OT» abierto: recogida (clave) y OT. */
  const [liberar, setLiberar] = useState<{ clave: number; ot: string } | null>(LIBERAR_DEMO);
  const [errorLiberar, setErrorLiberar] = useState<string | null>(VISTA === 'liberar-ot-error' ? ERROR_LIBERAR : null);
  const [ocupado, setOcupado] = useState<Ocupado | null>(null);
  const [desactualizada, setDesactualizada] = useState(VISTA === 'desactualizada');
  const [enfocar, setEnfocar] = useState<string | null>(null);
  const minuto = useRef(21);
  const soloLectura = VISTA === 'solo-lectura';

  // Foco tras sacar filas, enviar o cerrar (nunca a <body>): lo pide la acción y se aplica cuando el DOM ya cambió.
  useEffect(() => {
    if (!enfocar) return;
    (document.querySelector<HTMLElement>(enfocar) ?? document.querySelector<HTMLElement>('[data-foco="pendientes"]'))?.focus();
    setEnfocar(null);
  }, [enfocar]);

  const hora = () => `${CON_RECOGIDAS ? 12 : 8}:${String(minuto.current++).padStart(2, '0')} ${CON_RECOGIDAS ? 'p. m.' : 'a. m.'}`;
  const porId = new Map(docs.map((d) => [d.id, d]));
  const docsDe = (ids: string[]) => ids.map((k) => porId.get(k)).filter((d): d is Doc => !!d);

  // ── Pendientes (la lista de trabajo) y lo enviado (en las tarjetas) ────────────────────────────────────
  const pendientes = docs.filter(esPendiente);
  const enviadosDe = (n: number) => docs.filter((d) => d.ubicacion === 'ruta' && d.recogida === n).sort(ordenDocs);

  // ── Filtros (sobre pendientes y los bloques de correo y cliente) ────────────────────────────────────────
  const pasaBase = (d: Doc) =>
    (!filtros.companias.length || filtros.companias.includes(d.compania))
    && (!filtros.ots.length || filtros.ots.includes(otDe(d)))
    && (!filtros.creado.desde || d.creado >= filtros.creado.desde)
    && (!filtros.creado.hasta || d.creado <= filtros.creado.hasta)
    && (!filtros.documento || d.tipo === filtros.documento);
  const visibles = pendientes.filter((d) => pasaBase(d) && (!filtros.alerta || esAlerta(d))).sort(ordenDocs);
  const correo = filtros.alerta ? [] : docs.filter((d) => d.ubicacion === 'correo' && pasaBase(d)).sort(ordenDocs);
  const cliente = filtros.alerta ? [] : docs.filter((d) => d.ubicacion === 'cliente' && pasaBase(d)).sort(ordenDocs);
  const nActivos = [
    filtros.companias.length > 0, filtros.ots.length > 0, !!(filtros.creado.desde || filtros.creado.hasta), !!filtros.documento, filtros.alerta,
  ].filter(Boolean).length;

  // ── Cifras (de todo lo pendiente, no de lo filtrado) ────────────────────────────────────────────────────
  const bloqueados = pendientes.filter(esBloqueado);
  const porDias = pendientes.filter((d) => !esBloqueado(d) && d.dias >= UMBRAL).length;
  const conAlerta = porDias + bloqueados.length;
  const hintAlerta = conAlerta === 0 ? `nada llega a ${UMBRAL} días hábiles`
    : !bloqueados.length ? `llevan ${UMBRAL} días hábiles o más esperando`
      : !porDias ? `${bloqueados.length === 1 ? 'bloqueado' : 'bloqueados'}: sin proveedor de logística`
        : `${porDias} por días hábiles · ${bloqueados.length} sin proveedor`;
  /** Compañías con la logística encendida y sin proveedor que tienen algo pendiente (para el aviso). */
  const companiasBloqueadas = COMPANIAS.filter((c) => bloqueados.some((d) => d.compania === c.id));
  const deAntes = pendientes.filter((d) => d.dias >= 2).length;
  const otsPend = OTS.filter((o) => pendientes.some((d) => otDe(d) === o.id));
  const nLicencias = pendientes.filter((d) => d.tipo === 'licencia').length;
  const nPlacas = pendientes.length - nLicencias;

  // ── Grupos de la lista ─────────────────────────────────────────────────────────────────────────────────
  const resumenDe = (ds: Doc[]) => {
    const nBloq = ds.filter(esBloqueado).length;
    if (nBloq && nBloq === ds.length) return `Sin proveedor de logística · ${plural(nBloq, 'bloqueado', 'bloqueados')}`;
    if (filtros.alerta) return `${ds.length} con alerta`;
    const previos = ds.filter((d) => d.dias >= 2).length;
    const alerta = ds.filter((d) => d.dias >= UMBRAL).length;
    const partes = [previos ? `${previos} de días anteriores` : '', alerta ? `${alerta} con alerta` : ''].filter(Boolean);
    return partes.length ? partes.join(' · ') : 'Todo está en su primer día';
  };
  const grupos = (agrupar === 'compania'
    ? COMPANIAS.map((c) => {
      const ds = visibles.filter((d) => d.compania === c.id);
      return { key: `compania:${c.id}`, titulo: c.nombre, docs: ds, resumen: c.proveedor ? `${nombreProveedor(c.proveedor)} · ${resumenDe(ds)}` : resumenDe(ds) };
    })
    : agrupar === 'ot'
      ? [...otsPend.map((o) => {
        const ds = visibles.filter((d) => otDe(d) === o.id);
        return { key: `ot:${o.id}`, titulo: nombreOt(o.id), docs: ds, resumen: resumenDe(ds) };
      }), { key: 'ot:sin', titulo: 'Sin OT', docs: visibles.filter(esBloqueado), resumen: resumenDe(visibles.filter(esBloqueado)) }]
      : []).filter((g) => g.docs.length > 0);

  const abierto = (k: string) => defectoAbierto(k) !== invertidos.has(k);
  const alternar = (k: string) => setInvertidos((prev) => {
    const s = new Set(prev);
    if (s.has(k)) s.delete(k); else s.add(k);
    return s;
  });
  const abrir = (claves: string[]) => setInvertidos((prev) => {
    const s = new Set(prev);
    for (const k of new Set(claves)) if (defectoAbierto(k) === s.has(k)) { if (s.has(k)) s.delete(k); else s.add(k); }
    return s;
  });

  // ── Selección (pendientes, correo y cliente) ───────────────────────────────────────────────────────────
  const marcadosDocs = docsDe([...marcados]);
  const mPend = marcadosDocs.filter(esPendiente);
  /** Lo que se puede mandar a recoger: pendiente y con proveedor. Lo bloqueado solo va al cliente o al correo. */
  const mEnviables = mPend.filter((d) => !esBloqueado(d));
  const mCorreo = marcadosDocs.filter((d) => d.ubicacion === 'correo');
  const mCliente = marcadosDocs.filter((d) => d.ubicacion === 'cliente');
  const mVolver = [...mCliente, ...mCorreo.filter((d) => d.origenCorreo === 'marcado')];
  /** Selección de UNA tabla sobre el conjunto global: su «todas» solo toca sus filas. */
  const seleccionDe = (keys: string[]): SeleccionTabla => ({
    seleccionados: new Set(keys.filter((k) => marcados.has(k))),
    onCambio: (sig) => setMarcados((prev) => {
      const s = new Set([...prev].filter((k) => !keys.includes(k)));
      sig.forEach((k) => s.add(k));
      return s;
    }),
    etiquetaFila: (k) => { const d = porId.get(k); return d ? `Seleccionar ${objetoDoc(d)}` : 'Seleccionar fila'; },
  });
  const marcarTodos = (keys: string[], si: boolean) => setMarcados((prev) => {
    const s = new Set(prev);
    keys.forEach((k) => (si ? s.add(k) : s.delete(k)));
    return s;
  });
  /** Cambiar un filtro vacía la selección: así nunca se actúa sobre filas que ya no se ven. */
  const cambiarFiltros = (cambio: Partial<Filtros>) => { setFiltros((f) => ({ ...f, ...cambio })); setMarcados(new Set()); };
  const elegirAlerta = (si: boolean) => {
    cambiarFiltros({ alerta: si });
    if (si) abrir(pendientes.filter(esAlerta).map((d) => claveGrupo(agrupar, d)));
  };
  const verAlertas = () => { elegirAlerta(true); setEnfocar('[data-foco="lista"]'); };
  const limpiar = () => { setFiltros(SIN_FILTROS); setMarcados(new Set()); setEnfocar('[data-foco="lista"]'); };

  // ── Acciones por documento (no optimistas: la fila queda ocupada hasta que responde el API) ─────────────
  /** Foco tras sacar una fila: ⋮ (o botón) de la fila siguiente o la anterior; si no queda ninguna, la línea de la lista. */
  const focoTras = (ids: string[]): string => {
    const d = ids.length === 1 ? porId.get(ids[0]) : undefined;
    if (!d) return '[data-foco="lista"]';
    // En el panel, el orden en que se ven: por mensajero y, dentro, OT por OT.
    const filas = d.recogida ? porMensajero(enviadosDe(d.recogida)).flatMap((g) => otsDe(g.docs).flatMap((o) => g.docs.filter((x) => otDe(x) === o)))
      : d.ubicacion === 'correo' ? correo : d.ubicacion === 'cliente' ? cliente
        : agrupar === 'ninguno' ? visibles : grupos.find((g) => g.docs.some((x) => x.id === d.id))?.docs ?? [];
    const idx = filas.findIndex((x) => x.id === d.id);
    const quedan = filas.filter((x) => x.id !== d.id);
    const vecino = quedan[idx] ?? quedan[quedan.length - 1];
    if (!vecino) return '[data-foco="lista"]';
    // En el panel de una recogida el foco se queda DENTRO del diálogo: botón «Devolver a pendientes» de la fila vecina.
    if (d.recogida) return `button[aria-label="Devolver a pendientes ${objetoDoc(vecino)}"]`;
    return d.ubicacion === 'cliente' ? `button[aria-label="Volver a pendientes: ${objetoDoc(vecino)}"]` : `button[aria-label="${accionesDe(vecino)}"]`;
  };
  const ejecutar = (accion: Accion, ds: Doc[], opciones: { antes?: () => void; motivo?: string } = {}) => {
    const ids = ds.map((d) => d.id);
    const deRecogida = ds.length === 1 ? ds[0].recogida : undefined;
    const rec = recogidas.find((r) => claveRecogida(r) === deRecogida);
    const anulada = !!deRecogida && enviadosDe(deRecogida).every((d) => ids.includes(d.id));
    // Anulada una de un día anterior, sale de su sección (ya no tiene nada sin cerrar): el foco va a «Pendientes».
    const foco = !anulada ? focoTras(ids) : rec?.dia ? '[data-foco="pendientes"]' : `[data-recogida="${deRecogida}"]`;
    setOcupado({ clave: accion === 'cliente' ? 'modal' : accion, ids });
    window.setTimeout(() => {
      const h = hora();
      setOcupado(null);
      opciones.antes?.();
      if (anulada) setDrawer(null);
      if (anulada && rec?.dia) setRecogidas((prev) => prev.filter((r) => claveRecogida(r) !== deRecogida));
      setDocs((prev) => prev.map((d) => (ids.includes(d.id) ? mover(d, accion, h, opciones.motivo) : d)));
      setMarcados((prev) => new Set([...prev].filter((k) => !ids.includes(k))));
      toastOk(mensaje(accion, ds, rec && etiquetaRecogida(rec), anulada), { id: 'recogida-accion', duracionMs: 5_000 });
      setEnfocar(foco);
    }, ESPERA);
  };
  const abrirCliente = (ds: Doc[]) => { setErrorModal(null); setModal({ tipo: 'cliente', ids: ds.map((d) => d.id) }); };
  const docsModalCliente = modal?.tipo === 'cliente' ? docsDe(modal.ids) : [];
  const confirmarCliente = (motivo: string) => ejecutar('cliente', docsModalCliente, { antes: () => setModal(null), motivo });

  // ── Mandar a recoger: un clic abre el modal del mensajero; al confirmar sale una recogida nueva ─────────
  const abrirEnviar = (ds: Doc[]) => { setErrorModal(null); setModal({ tipo: 'enviar', ids: ds.map((d) => d.id) }); };
  const docsModalEnviar = modal?.tipo === 'enviar' ? docsDe(modal.ids) : [];
  /** El número es del día: las recogidas de días anteriores no cuentan. */
  const siguienteNumero = recogidas.filter((r) => !r.dia).length + 1;
  /** Sale SOLO lo marcado en el modal; lo desmarcado ya salió de la selección y sigue pendiente, sin más. */
  const confirmarEnvio = (r: ResultadoMensajero) => {
    const salen = docsModalEnviar.filter((d) => r.asignacion[d.id] && !r.desmarcados.includes(d.id));
    const ids = salen.map((d) => d.id);
    setOcupado({ clave: 'modal', ids });
    window.setTimeout(() => {
      const numero = siguienteNumero;
      const enviados = salen.map((d): Doc => ({ ...d, recogida: numero, mensajero: r.asignacion[d.id] }));
      setOcupado(null);
      setDocs((prev) => prev.map((d) => enviados.find((e) => e.id === d.id) ?? d));
      setRecogidas((prev) => [...prev, { numero, hora: horaRecogida(numero), por: OPERADOR, principal: r.principal }]);
      setUltimo(r.principal);
      setMarcados((prev) => new Set([...prev].filter((k) => !ids.includes(k))));
      setModal(null);
      setErrorModal(null);
      const grupos = porMensajero(enviados);
      const con = grupos.length === 1 ? `con ${mensajeroEnFrase(grupos[0].mensajero?.id)}` : `con ${plural(grupos.length, 'mensajero', 'mensajeros')}`;
      toastOk(`Recogida ${numero} enviada: ${plural(enviados.length, 'documento', 'documentos')} ${con}.`, { id: 'recogida-envio' });
      setEnfocar(`[data-recogida="${numero}"]`);
    }, ESPERA);
  };

  // ── Cambiar mensajero de una recogida enviada (D2: mientras el mensajero no haya empezado) ──────────────
  const claveCambiar = modal?.tipo === 'cambiar' ? modal.clave : null;
  const docsCambiar = claveCambiar ? enviadosDe(claveCambiar) : [];
  const confirmarCambio = (r: ResultadoMensajero) => {
    const numero = claveCambiar!;
    const foco = `[data-recogida="${numero}"]`;
    const rec = recogidas.find((x) => claveRecogida(x) === numero);
    const anterior = rec?.principal;
    const devueltos = docsCambiar.filter((d) => r.desmarcados.includes(d.id));
    const cambian = docsCambiar.filter((d) => !r.desmarcados.includes(d.id) && r.asignacion[d.id] !== d.mensajero);
    if (!devueltos.length && !cambian.length && r.principal === anterior) { setModal(null); setEnfocar(foco); return; }
    setOcupado({ clave: 'modal', ids: docsCambiar.map((d) => d.id) });
    window.setTimeout(() => {
      const h = hora();
      const idsDevueltos = devueltos.map((d) => d.id);
      setOcupado(null);
      setDocs((prev) => prev.map((d) => (d.recogida !== numero || d.ubicacion !== 'ruta' ? d
        : idsDevueltos.includes(d.id) ? mover(d, 'volver', h) : { ...d, mensajero: r.asignacion[d.id] })));
      setRecogidas((prev) => prev.map((x) => (claveRecogida(x) === numero ? { ...x, principal: r.principal } : x)));
      setUltimo(r.principal);
      setModal(null);
      const resto = devueltos.length ? ` ${devueltos.length === 1 ? '1 documento volvió' : `${devueltos.length} documentos volvieron`} a pendientes.` : '';
      toastOk(`Recogida ${rec ? etiquetaRecogida(rec) : numero}: cambios guardados.${resto}`, { id: 'recogida-cambio' });
      setEnfocar(foco);
    }, ESPERA);
  };

  // ── Liberar OT ([OT-ABIERTA], D2): todos los documentos de una OT enviada vuelven a pendientes, con motivo ─────
  const recogidaLiberar = liberar ? recogidas.find((r) => claveRecogida(r) === liberar.clave) : undefined;
  const docsLiberar = liberar ? enviadosDe(liberar.clave).filter((d) => otDe(d) === liberar.ot) : [];
  /** OT del panel en el orden en que se ven (por mensajero y, dentro, en orden de ruta). */
  const otsDelPanel = (clave: number) => porMensajero(enviadosDe(clave)).flatMap((g) => otsDe(g.docs));
  const abrirLiberar = (ot: string) => { if (drawer !== null) { setErrorLiberar(null); setLiberar({ clave: drawer, ot }); } };
  const confirmarLiberar = () => {
    if (!liberar || !recogidaLiberar) return;
    const { clave, ot } = liberar;
    const ids = docsLiberar.map((d) => d.id);
    const ots = otsDelPanel(clave);
    const anulada = ots.length === 1;
    const i = ots.indexOf(ot);
    const resto = ots.filter((o) => o !== ot);
    const vecina = resto[i] ?? resto[resto.length - 1];
    // Foco: «Liberar OT» de la OT siguiente del panel (o la anterior). Anulada: su tarjeta; si era de un día anterior,
    // sale de su sección y el foco va a «Pendientes», donde quedaron sus documentos.
    const foco = !anulada && vecina
      ? `button[aria-label="Liberar la OT ${nombreOt(vecina)} de la recogida ${etiquetaRecogida(recogidaLiberar)}"]`
      : recogidaLiberar.dia ? '[data-foco="pendientes"]' : `[data-recogida="${clave}"]`;
    const n = ids.length;
    const texto = `OT ${nombreOt(ot)} liberada: ${n === 1 ? '1 documento volvió' : `${n} documentos volvieron`} a pendientes.${
      anulada ? ` La recogida ${etiquetaRecogida(recogidaLiberar)} quedó sin documentos y se anuló.` : ''}`;
    setOcupado({ clave: 'liberar', ids });
    window.setTimeout(() => {
      const h = hora();
      setOcupado(null);
      setLiberar(null);
      setErrorLiberar(null);
      if (anulada) setDrawer(null);
      if (anulada && recogidaLiberar.dia) setRecogidas((prev) => prev.filter((r) => claveRecogida(r) !== clave));
      setDocs((prev) => prev.map((d) => (ids.includes(d.id) ? mover(d, 'volver', h) : d)));
      toastOk(texto, { id: 'recogida-liberar', duracionMs: 5_000 });
      setEnfocar(foco);
    }, ESPERA);
  };
  const reintentar = () => { setFase('cargando'); window.setTimeout(() => setFase('lista'), ESPERA); };

  // ── Estados de la vista ──────────────────────────────────────────────────────────────────────────────
  if (fase === 'cargando') return <EsqueletoHoy />;
  if (fase === 'error') return <FlitCard><ErrorVista texto="No pudimos cargar las recogidas." onReintentar={reintentar} /></FlitCard>;
  if (fase === 'vacio') {
    return (
      <FlitCard>
        <Vacio icono="check" texto="No hay documentos pendientes."
          detalle="Cuando se apruebe un trámite de una compañía con logística activa, aparece aquí al momento." />
      </FlitCard>
    );
  }

  // ── Tablas ───────────────────────────────────────────────────────────────────────────────────────────
  const atenuado = (d: Doc) => !!ocupado?.ids.includes(d.id);
  const menuPendiente = (d: Doc) => (atenuado(d) ? <CeldaOcupada /> : (
    <MenuFila etiqueta={accionesDe(d)} opciones={[
      { id: 'cliente', texto: 'Lo gestiona el cliente…', onElegir: () => abrirCliente([d]) },
      { id: 'correo', texto: 'Llega por correo a FLIT', onElegir: () => ejecutar('correo', [d]) },
    ]} />
  ));
  const menuCorreo = (d: Doc) => {
    if (atenuado(d)) return <CeldaOcupada />;
    const opciones: OpcionMenuFila[] = [
      ...(d.origenCorreo === 'marcado' ? [{ id: 'volver', texto: 'Volver a pendientes', onElegir: () => ejecutar('volver', [d]) }] : []),
      { id: 'cliente', texto: 'Lo gestiona el cliente…', onElegir: () => abrirCliente([d]) },
    ];
    return <MenuFila etiqueta={accionesDe(d)} opciones={opciones} />;
  };
  const botonVolver = (d: Doc) => (
    <button type="button" className={flitBtnSecondarySm} disabled={atenuado(d)} aria-busy={atenuado(d) || undefined}
      aria-label={`Volver a pendientes: ${objetoDoc(d)}`} onClick={() => ejecutar('volver', [d])}>
      {atenuado(d) ? 'Volviendo…' : 'Volver a pendientes'}
    </button>
  );
  const colOrganismo: ColumnaTabla<Doc> = { key: 'organismo', header: 'Organismo', render: (d) => nombreOrganismo(d.organismo) };
  /** «8:20 a. m.» si fue hoy; «11 dic., 4:05 p. m.» si fue otro día. */
  const cuando = (d: Doc) => (d.marca?.fecha ? `${d.marca.fecha}, ${d.marca.hora}` : d.marca?.hora ?? '');
  const colsLista = columnasDocumentos({
    con: agrupar === 'compania' ? ['ot'] : agrupar === 'ot' ? ['compania'] : ['compania', 'ot'],
    acciones: soloLectura ? undefined : menuPendiente, atenuado,
  });
  const colsCorreo = columnasDocumentos({
    con: ['compania'], dias: false, atenuado, acciones: soloLectura ? undefined : menuCorreo,
    extra: [colOrganismo, {
      key: 'porque', header: 'Por qué',
      render: (d) => (d.origenCorreo === 'marcado' ? `Marcado por ${d.marca?.por}, ${cuando(d)}` : 'Organismo fuera de ruta'),
    }],
  });
  const colsCliente = columnasDocumentos({
    con: ['compania'], dias: false, atenuado, acciones: soloLectura ? undefined : botonVolver,
    extra: [colOrganismo, {
      key: 'motivo', header: 'Motivo',
      render: (d) => (
        <span className="block min-w-0">
          <span className="block">«{d.motivo}»</span>
          <span className="block text-xs text-[color:var(--color-text-secondary)]">{d.marca?.por}, {cuando(d)}</span>
        </span>
      ),
    }],
  });
  const tabla = (filas: Doc[], aria: string, columnas: ColumnaTabla<Doc>[] = colsLista) => (
    <DataTable ariaLabel={aria} columnas={columnas} filas={filas} getKey={(d) => d.id}
      seleccion={soloLectura ? undefined : seleccionDe(filas.map((d) => d.id))} filaMarcada={(d) => marcados.has(d.id)} />
  );
  /** «Seleccionar todo» del grupo en el encabezado: solo < lg, donde la tabla pasa a tarjetas y su cabecera no se ve. */
  const casillaGrupo = (ds: Doc[], titulo: string) => {
    if (soloLectura) return undefined;
    const keys = ds.map((d) => d.id);
    const todos = keys.every((k) => marcados.has(k));
    return (
      <span className="inline-flex h-8 w-8 items-center justify-center lg:hidden">
        <input type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)]" checked={todos}
          aria-label={`Seleccionar los ${ds.length} documentos de ${titulo}`} onChange={() => marcarTodos(keys, !todos)} />
      </span>
    );
  };

  const opcCompania = COMPANIAS.map((c) => ({ value: c.id, label: `${c.nombre} (${pendientes.filter((d) => d.compania === c.id).length})` }));
  const opcOt = otsPend.map((o) => ({ value: o.id, label: `${nombreOt(o.id)} (${pendientes.filter((d) => otDe(d) === o.id).length})` }));
  /** «Documento» solo cuando hay de los dos tipos (dec. 4: hoy todo es licencia) o si ya está filtrando por él. */
  const conDocumento = (nLicencias > 0 && nPlacas > 0) || !!filtros.documento;
  const opcDocumento = [
    { value: '', label: 'Todos' }, { value: 'licencia', label: `Licencia de tránsito (${nLicencias})` }, { value: 'placa', label: `Placa (${nPlacas})` },
  ];
  const opcAlerta = [{ value: '', label: 'Todos' }, { value: 'alerta', label: `Con alerta (${conAlerta})` }];
  const opcAgrupar = [{ value: '', label: 'Compañía' }, { value: 'ot', label: 'OT' }, { value: 'ninguno', label: 'Ninguno' }];
  const celda = 'w-full sm:w-auto sm:min-w-[200px]';
  const faltanVisibles = visibles.filter((d) => !marcados.has(d.id)).length;

  const vacioLista = nActivos === 0 ? (
    <Vacio icono="check" texto="No queda nada pendiente."
      detalle={recogidas.length ? 'Lo que se apruebe desde ahora aparece aquí para la siguiente recogida.'
        : 'Lo que hay llega por correo a FLIT o lo gestiona el cliente. Lo que se apruebe aparece aquí al momento.'} />
  ) : nActivos === 1 && filtros.alerta ? (
    <Vacio icono="check" texto={`Ningún documento pendiente lleva ${UMBRAL} días hábiles o más esperando.`}
      accion={<button type="button" className={flitBtnSecondarySm} onClick={limpiar}>Ver todos</button>} />
  ) : (
    <Vacio icono="check" texto="Ningún documento coincide con los filtros."
      accion={<button type="button" className={flitBtnSecondarySm} onClick={limpiar}>Limpiar filtros</button>} />
  );
  const textoLista = nActivos
    ? `Se ven ${visibles.length} de ${plural(pendientes.length, 'documento pendiente', 'documentos pendientes')}.`
    : `${plural(pendientes.length, 'documento pendiente', 'documentos pendientes')}, en ${plural(otsPend.length, 'OT', 'OT')}${bloqueados.length ? ` y ${bloqueados.length} sin proveedor` : ''}.${soloLectura ? '' : ' Marque los que se recogen.'}`;
  const linea = soloLectura
    ? 'Puede consultar las recogidas; mandar a recoger o cambiar el mensajero requiere el permiso de Operaciones.'
    : 'Lo aprobado entra solo a «Pendientes». Marque lo que se recoge y pulse «Mandar a recoger»: cada envío es una recogida, con su mensajero. Puede mandar varias en el día.';
  // Aviso de lo bloqueado: qué pasa y qué hacer. En la app, «Ir a Clientes y proveedores» navega a /clients (página
  // `clients`, donde se asigna el proveedor de logística de la compañía); sin esa página (`hasPage('clients')`; en la
  // maqueta, `clientes=0`) no hay botón y el texto pide que lo haga quien la administra. El botón va DEBAJO del texto y no en `accion`: el kit no envuelve la acción y, a
  // 375 px, un botón de 203 px dejaba el texto en una columna de 52 px.
  const unaBloq = companiasBloqueadas.length === 1;
  const avisoBloqueados = bloqueados.length > 0 && (
    <InlineAlert tono="warn"
      titulo={`${plural(bloqueados.length, 'documento bloqueado', 'documentos bloqueados')}: ${unaBloq ? 'su compañía no tiene' : 'sus compañías no tienen'} proveedor de logística`}>
      <p className="m-0">
        {lista(companiasBloqueadas.map((c) => nombreCompania(c.id)))} {unaBloq ? 'tiene' : 'tienen'} la logística encendida, pero no {unaBloq ? 'tiene' : 'tienen'} proveedor
        de logística: ningún mensajero puede recoger sus documentos. {!PUEDE_CLIENTES
          ? `Pídale a quien administra «Clientes y proveedores» que ${unaBloq ? 'le' : 'les'} asigne uno.`
          : `Asígne${unaBloq ? 'le' : 'les'} uno en «Clientes y proveedores» y podrá mandar${bloqueados.length === 1 ? 'lo' : 'los'} a recoger, con sus días contados.`}
      </p>
      {PUEDE_CLIENTES && (
        <div className="mt-3">
          <button type="button" className={flitBtnSecondarySm}
            onClick={() => toastOk('Maqueta: en la app, este botón abre «Clientes y proveedores».', { id: 'maqueta-navegacion' })}>
            Ir a Clientes y proveedores
          </button>
        </div>
      )}
    </InlineAlert>
  );
  const recogidaDrawer = recogidas.find((r) => claveRecogida(r) === drawer);
  const recogidaCambiar = recogidas.find((r) => claveRecogida(r) === claveCambiar);
  const anteriores = recogidas.filter((r) => r.dia);
  const deHoy = recogidas.filter((r) => !r.dia);
  const tarjeta = (r: Recogida) => (
    <TarjetaRecogida key={claveRecogida(r)} recogida={r} docs={enviadosDe(claveRecogida(r))} soloLectura={soloLectura} ocupado={!!ocupado}
      onVer={() => setDrawer(claveRecogida(r))} onCambiar={() => { setErrorModal(null); setModal({ tipo: 'cambiar', clave: claveRecogida(r) }); }} />
  );
  const H2 = 'm-0 text-base font-semibold text-[color:var(--color-text-primary)] outline-none';

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <CabeceraRecogida linea={linea} />
        {VISTA === 'otro-envio' && (
          <InlineAlert tono="info">
            <p className="m-0">{OPERADOR_DOS} envió la recogida 3 a las {horaRecogida(3)} con los 2 documentos que usted tenía marcados. Le mostramos cómo quedó.</p>
          </InlineAlert>
        )}
        {desactualizada && <AvisoNoActualizado onReintentar={() => { setOcupado({ clave: 'refresco', ids: [] }); window.setTimeout(() => { setOcupado(null); setDesactualizada(false); }, ESPERA); }} />}
      </div>

      {anteriores.length > 0 && (
        <section aria-labelledby="titulo-anteriores" className="space-y-3" data-testid="recogidas-anteriores">
          <h2 id="titulo-anteriores" className={H2}>
            Recogidas de días anteriores sin cerrar<span className="font-normal text-[color:var(--color-text-secondary)]"> · {anteriores.length}</span>
          </h2>
          <p className="m-0 max-w-[80ch] text-sm text-[color:var(--color-text-secondary)]">
            {soloLectura ? 'Tienen alguna OT que el mensajero no ha cerrado.'
              : 'Tienen alguna OT que el mensajero no ha cerrado. Si nadie la va a trabajar, libérela desde «Ver documentos»: sus documentos vuelven a pendientes.'}
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{anteriores.map(tarjeta)}</div>
        </section>
      )}

      <section aria-labelledby="titulo-enviadas" className="space-y-3" data-testid="recogidas-enviadas">
        <h2 id="titulo-enviadas" className={H2}>
          Recogidas enviadas hoy{deHoy.length > 0 && <span className="font-normal text-[color:var(--color-text-secondary)]"> · {deHoy.length}</span>}
        </h2>
        {deHoy.length === 0 ? (
          <FlitCard>
            <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
              Todavía no ha enviado ninguna. Cada envío aparece aquí como una recogida, con su hora, su mensajero y sus documentos.
            </p>
          </FlitCard>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{deHoy.map(tarjeta)}</div>
        )}
      </section>

      <section aria-labelledby="titulo-pendientes" className="space-y-4">
        <h2 id="titulo-pendientes" data-foco="pendientes" tabIndex={-1} className={H2}>Pendientes</h2>
        {avisoBloqueados}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <KpiCard label="Pendientes" value={pendientes.length}
            hint={pendientes.length ? `en ${plural(otsPend.length, 'OT', 'OT')}${bloqueados.length ? ` y ${bloqueados.length} sin proveedor` : ''} · ${deAntes} ${deAntes === 1 ? 'viene' : 'vienen'} de días anteriores` : 'nada por enviar'} />
          <KpiCard label="Con alerta" value={conAlerta} pendiente={conAlerta > 0} hint={hintAlerta}>
            {conAlerta > 0 && !filtros.alerta && <button type="button" className={flitBtnSecondarySm} onClick={verAlertas}>Ver cuáles</button>}
          </KpiCard>
          <KpiCard label="LT pendientes de trámite" value={LT_PENDIENTES} hint={onVerLtPendientes ? undefined : 'por asignar trámite'}>
            {onVerLtPendientes && <button type="button" className={flitBtnSecondarySm} onClick={onVerLtPendientes}>Ver LT pendientes</button>}
          </KpiCard>
        </div>

        <div className="flex flex-wrap items-end gap-3" role="group" aria-label="Filtros de pendientes">
          <FiltrosPlegables activos={nActivos} modo="linea">
            <div className={celda}>
              <CampoFiltro tipo="multi" rotulo="Compañía" todos="Todas" nombreGrupo="Compañías" opciones={opcCompania}
                seleccion={filtros.companias} onCambio={(v) => cambiarFiltros({ companias: v })} />
            </div>
            <div className={celda}>
              <CampoFiltro tipo="multi" rotulo="OT" todos="Todas" nombreGrupo="OT: organismo y proveedor" opciones={opcOt}
                seleccion={filtros.ots} onCambio={(v) => cambiarFiltros({ ots: v })} />
            </div>
            <div className={celda}>
              <CampoFiltro tipo="fechas" rotulo="Creación del trámite" valor={filtros.creado} onCambio={(r) => cambiarFiltros({ creado: r })} />
            </div>
            {conDocumento && (
              <div className={celda}>
                <CampoFiltro tipo="unica" rotulo="Documento" opciones={opcDocumento} valor={filtros.documento}
                  onCambio={(v) => cambiarFiltros({ documento: v === 'licencia' || v === 'placa' ? v : '' })} />
              </div>
            )}
            <div className={celda}>
              <CampoFiltro tipo="unica" rotulo="Alerta" opciones={opcAlerta} valor={filtros.alerta ? 'alerta' : ''}
                onCambio={(v) => elegirAlerta(v === 'alerta')} />
            </div>
            <div className={celda}>
              <CampoFiltro tipo="unica" rotulo="Agrupar por" opciones={opcAgrupar} valor={agrupar === 'compania' ? '' : agrupar}
                ariaLabel={(t) => `Agrupar por: ${t}`} onCambio={(v) => setAgrupar(v === 'ot' || v === 'ninguno' ? v : 'compania')} />
            </div>
            {nActivos > 0 && <GradientButton type="button" variant="ghost" onClick={limpiar}>Limpiar filtros</GradientButton>}
          </FiltrosPlegables>
        </div>

        {marcados.size > 0 && !soloLectura ? (
          <BarraLote n={marcados.size} nEnviables={mEnviables.length} nBloqueados={mPend.length - mEnviables.length} nCorreo={mCorreo.length}
            nCliente={mCliente.length} nVolver={mVolver.length} nVisibles={{ total: visibles.length, faltan: faltanVisibles }} ocupado={!!ocupado}
            onEnviar={() => abrirEnviar(mEnviables)} onCliente={() => abrirCliente([...mPend, ...mCorreo])}
            onCorreo={() => ejecutar('correo', mPend)} onVolver={() => ejecutar('volver', mVolver)}
            onSeleccionarVisibles={() => marcarTodos(visibles.map((d) => d.id), true)}
            onLimpiar={() => { setMarcados(new Set()); setEnfocar('[data-foco="lista"]'); }} />
        ) : (pendientes.length > 0 || nActivos > 0) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p role="status" data-foco="lista" tabIndex={-1} className="m-0 mr-auto text-sm text-[color:var(--color-text-secondary)] outline-none">
              {textoLista}
            </p>
            {!soloLectura && visibles.length > 0 && (
              <GradientButton type="button" variant="secondary" size="sm" onClick={() => marcarTodos(visibles.map((d) => d.id), true)}>
                Seleccionar los {visibles.length}
              </GradientButton>
            )}
          </div>
        )}

        {visibles.length === 0 ? <FlitCard>{vacioLista}</FlitCard>
          : agrupar === 'ninguno' ? tabla(visibles, 'Documentos pendientes') : (
            <div className="space-y-3">
              {grupos.map((g) => (
                <FlitAcordeon key={g.key} nivel={3} testId={`grupo-${g.key}`} titulo={g.titulo} cantidad={g.docs.length}
                  abierto={abierto(g.key)} onToggle={() => alternar(g.key)} resumen={g.resumen} accion={casillaGrupo(g.docs, g.titulo)}>
                  {tabla(g.docs, `Pendientes de ${g.titulo}`)}
                </FlitAcordeon>
              ))}
            </div>
          )}
      </section>

      {(correo.length > 0 || cliente.length > 0) && (
        <div className="space-y-3">
          {correo.length > 0 && (
            <FlitAcordeon nivel={2} testId="bloque-correo" titulo="Llegan por correo a FLIT" cantidad={correo.length}
              abierto={abierto('correo')} onToggle={() => alternar('correo')} accion={casillaGrupo(correo, 'Llegan por correo a FLIT')}
              resumen="No van con el mensajero: se reciben en FLIT. Organismos fuera de ruta y lo que usted marque.">
              {tabla(correo, 'Documentos que llegan por correo a FLIT', colsCorreo)}
            </FlitAcordeon>
          )}
          {cliente.length > 0 && (
            <FlitAcordeon nivel={2} testId="bloque-cliente" titulo="Los gestiona el cliente" cantidad={cliente.length}
              abierto={abierto('cliente')} onToggle={() => alternar('cliente')} accion={casillaGrupo(cliente, 'Los gestiona el cliente')}
              resumen="Salen de FLITO: no van en ninguna recogida ni generan viaje o cobro. Puede volverlos a pendientes mientras el trámite siga esperando el documento.">
              {tabla(cliente, 'Documentos que gestiona el cliente', colsCliente)}
            </FlitAcordeon>
          )}
        </div>
      )}

      {recogidaDrawer && (
        <DrawerRecogida recogida={recogidaDrawer} docs={enviadosDe(claveRecogida(recogidaDrawer))} soloLectura={soloLectura}
          ocupado={!!ocupado} ocupados={ocupado?.clave === 'volver' ? ocupado.ids : []} onDevolver={(d) => ejecutar('volver', [d])}
          onLiberar={abrirLiberar}
          onCerrar={() => { setDrawer(null); setEnfocar(`[data-recogida="${claveRecogida(recogidaDrawer)}"]`); }} />
      )}
      {recogidaLiberar && liberar && docsLiberar.length > 0 && (
        <ModalLiberarOt recogida={recogidaLiberar} ot={liberar.ot} docs={docsLiberar} ultima={otsDelPanel(liberar.clave).length === 1}
          motivoInicial={VISTA === 'liberar-ot-error' ? 'Nadie pudo ir al organismo el viernes' : ''}
          ocupado={ocupado?.clave === 'liberar'} error={errorLiberar}
          onCerrar={() => setLiberar(null)} onConfirmar={confirmarLiberar} />
      )}
      {docsModalCliente.length > 0 && (
        <ModalGestionCliente docs={docsModalCliente} ocupado={ocupado?.clave === 'modal'} error={errorModal}
          onCerrar={() => setModal(null)} onConfirmar={confirmarCliente} />
      )}
      {docsModalEnviar.length > 0 && (
        <ModalMensajero modo="enviar" numero={siguienteNumero} docs={docsModalEnviar} principalInicial={ultimo} mensajeros={MENSAJEROS_ACTIVOS}
          asignacionInicial={ASIGNACION_DEMO} desmarcadosIniciales={VISTA === 'conflicto-resuelto' ? DESMARCADO_DEMO : undefined}
          excepcionesAbiertas={VISTA === 'enviar-excepcion'} error={errorModal} ocupado={ocupado?.clave === 'modal'} onCambioMarca={marcarTodos}
          onCerrar={() => setModal(null)} onConfirmar={confirmarEnvio} />
      )}
      {recogidaCambiar && docsCambiar.length > 0 && (
        <ModalMensajero modo="cambiar" numero={recogidaCambiar.numero} hora={cuandoRecogida(recogidaCambiar)} docs={docsCambiar}
          principalInicial={recogidaCambiar.principal} asignacionInicial={Object.fromEntries(docsCambiar.map((d) => [d.id, d.mensajero ?? '']))}
          mensajeros={MENSAJEROS} error={errorModal} ocupado={ocupado?.clave === 'modal'}
          onCerrar={() => { setModal(null); setEnfocar(`[data-recogida="${claveRecogida(recogidaCambiar)}"]`); }} onConfirmar={confirmarCambio} />
      )}
    </div>
  );
}
