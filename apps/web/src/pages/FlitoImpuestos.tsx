// FLITO — Impuestos (Fase 6). Porta packages/client/src/paginas/impuestos/* al kit flit/ + api.
// Cola con las 2 fronteras (resueltas en el backend: autogestión CA-05, organismo del gestor CA-10).
// Factura de venta como precondición del envío, envío atómico al gestor, carga masiva de recibos
// (→ Pagado) y rechazo/reactivación/reversa. Operaciones ve todo; el gestor solo su organismo y
// nunca los Pendiente; Auditoría es solo lectura.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ESTADO_IMPUESTO_LABEL, ESTADOS_IMPUESTO_CERTIFICABLES, EstadoImpuesto, ResultadoCertificacion, TOPE_LOTE_CERTIFICACION,
  ZIP_SOPORTES_MAX_REGISTROS,
} from '@operaciones/shared-types';
import { useSeleccionFilas } from '../hooks/useSeleccionFilas';
import { ApiError, api, errorMessage, esTramiteNoVigente } from '../lib/api';
import {
  AccionCertificacion, ModalResultadoCertificacion, ModalResultadoLote,
  type CertificacionCola, type ResultadoIntento, type ResultadoLote,
} from '../components/flit/CertificacionRunt';
import { useAuth } from '../lib/auth';
import { conEnlace, vacioConEnlace } from '../lib/copyEnlace';
import GradientButton, { claseBoton } from '../components/flit/GradientButton';
import DataTable from '../components/flit/DataTable';
import Paginacion from '../components/flit/Paginacion';
import InlineAlert from '../components/flit/InlineAlert';
import AvisosUsuario, { copyColaNoVigente } from '../components/flit/AvisosUsuario';
import { toastError, toastOk } from '../components/flit/ToastFlito';
import { BarraAccion } from '../components/flit/Bloques';
import { Icono } from '../components/flit/kit/Icono';
import type { Preset } from '../components/flit/FiltrosInteligentes';
import { columnasImpuestos } from '../components/flito/impuestos/ImpuestosColumnas';
import { COPY_VACIO_PRENDA } from '../components/flito/CeldaPrenda';
import EmbudoEstadoCola from '../components/flito/EmbudoEstadoCola';
import ImpuestosFiltros from '../components/flito/impuestos/ImpuestosFiltros';
import { AccionesCabecera } from '../components/flito/impuestos/AccionesCabecera';
import {
  AvisoExportCola, BotonExportarCola, COLA_IMPUESTOS, useExportCola, type FiltrosExportCola,
} from '../components/flito/ExportarCola';
import {
  AvisoSoportesZip, DescargarSoportesZip, ZIP_IMPUESTOS, useDescargaZip,
} from '../components/flito/DescargarSoportesZip';
import {
  BotonSoporteImpuestoFila, DialogoSoporteImpuesto, useDescargaSoporteImpuesto,
} from '../components/flito/DescargarSoporteImpuesto';
import {
  AvisoCertificadosZip, DescargarCertificadosZip, useDescargaCertificados,
} from '../components/flito/DescargarCertificadosZip';
import DetalleImpuesto from '../components/flito/DetalleImpuesto';
import useSondeoAnalisis from '../components/flito/useSondeoAnalisis';
import CargaRecibosImpuestos from '../components/flito/CargaRecibosImpuestos';
import ModalClasesBajoCilindraje from '../components/flito/impuestos/ModalClasesBajoCilindraje';
import {
  AccionesTramite, AvisoAnalisis, ModalValidacion, PRESET_CON_ALERTAS, ReintentarValidacion, SEMAFOROS_ALERTA, VACIO_CON_ALERTAS,
  type EnvioAnalisis,
} from '../components/flito/ValidacionRunt';
import type { ImpuestoItem } from '../components/flito/ImpuestoCola';
import { opcionesConcesion, parametrosConcesion, parametrosConcesionCuerpo, textoConcesion } from '../components/flito/concesionFiltro';
import { AvisoConcesiones } from '../components/flito/concesionAvisos';
import { fraseFueraDePagina, fraseSeleccionExcedida } from '../components/flito/AvisoSeleccionPersistente';
import { useVistasColumnas } from '../components/flito/vistas-columnas/useVistasColumnas';
import PanelColumnas from '../components/flito/vistas-columnas/PanelColumnas';
import AvisoVistasColumnas from '../components/flito/vistas-columnas/AvisoVistasColumnas';
import useDebounce from '../lib/useDebounce';
import type { ImpuestoExcluido } from '@operaciones/shared-types';

/** Épica #14713 (UX, ajuste del humano): copy del toast cuando el envío deja impuestos fuera por una carrera. */
const copyExcluidosEnvio = (n: number) => (n === 1
  ? '1 impuesto no se envió: sus datos cambiaron en FLIT. Míralo en Gestión de trámites.'
  : `${n} impuestos no se enviaron: sus datos cambiaron en FLIT. Míralos en Gestión de trámites.`);

interface ColaImpuestos { items: ImpuestoItem[]; total: number; page: number; pageSize: number }
interface FacetasImpuestos {
  companias: { id: number; nombre: string }[];
  /** Épica 14821: solo compañías padre; vacío si el alcance no ve concesiones. */
  concesiones: { id: number; nombre: string }[];
  organismos: { codigo: string; nombre: string | null }[];
}

const ESTADOS_OPERACIONES: EstadoImpuesto[] = [
  EstadoImpuesto.PENDIENTE, EstadoImpuesto.SOLICITADO, EstadoImpuesto.CON_NOVEDAD, EstadoImpuesto.PAGADO,
];
const ESTADOS_GESTOR: EstadoImpuesto[] = [EstadoImpuesto.SOLICITADO, EstadoImpuesto.PAGADO];
/** Acciones de cabecera: a ancho completo por debajo de `sm`, la primaria primero (como en SOAT). */
const ACCION_CABECERA = 'w-full justify-center sm:w-auto';
/** Función de módulo (identidad estable) para `useSeleccionFilas`. */
const idImpuesto = (f: ImpuestoItem) => f.id;

/**
 * Traduce el fallo de un intento de certificación al desenlace que se le muestra al gestor.
 *
 * Se lee el `code` del cuerpo, NO el texto del mensaje ni el código HTTP a secas: tres de los cinco
 * desenlaces comparten el 409, y distinguirlos por el texto ataría la interfaz a unas cadenas que
 * cambian sin avisar. Si el `code` no viene —un 500 inesperado, un proxy que se interpone— se cae a
 * `error_servicio`, que es el desenlace cuya recomendación (reintentar más tarde) no hace daño en
 * ningún caso.
 */
function aResultadoIntento(e: unknown): ResultadoIntento {
  const cuerpo = e instanceof ApiError ? (e.rawDetails as Record<string, unknown> | null) : null;
  const code = typeof cuerpo?.code === 'string' ? cuerpo.code as ResultadoCertificacion : null;
  return {
    code: code ?? ResultadoCertificacion.ERROR_SERVICIO,
    mensaje: errorMessage(e),
    campos: Array.isArray(cuerpo?.campos) ? cuerpo.campos as ResultadoIntento['campos'] : undefined,
  };
}

export default function FlitoImpuestos() {
  const { hasFuncion, tipoEnlace } = useAuth();
  // HU #12170: modos por función efectiva, no por rol literal.
  const esOperaciones = hasFuncion('impuestos.tramite.enviar');
  const esGestor = hasFuncion('impuestos.recibos.cargar') && !esOperaciones;
  const soloLectura = hasFuncion('impuestos.cola.ver') && !hasFuncion('impuestos.recibos.cargar') && !esOperaciones;

  const estadosDisponibles = esGestor ? ESTADOS_GESTOR : ESTADOS_OPERACIONES;
  const [estado, setEstado] = useState<EstadoImpuesto | 'todos'>(esGestor ? EstadoImpuesto.SOLICITADO : 'todos');
  const [texto, setTexto] = useState('');
  // Antes se consultaba en cada tecla; con la cola paginada eso es una consulta con COUNT por
  // pulsación. Se espera a que el usuario deje de escribir.
  const buscar = useDebounce(texto, 300);
  const [data, setData] = useState<ColaImpuestos | null>(null);
  const urlCola = useRef('');
  const [error, setError] = useState<string | null>(null);
  // Bug #15126: la selección guarda FILAS y sobrevive a paginar, buscar y filtrar. Solo se vacía al
  // terminar una acción con éxito o con «Quitar selección». Tope = el del ZIP del servidor (300): no hay
  // «seleccionar todas las páginas».
  const seleccion = useSeleccionFilas<ImpuestoItem>({ idDe: idImpuesto, limite: ZIP_SOPORTES_MAX_REGISTROS });
  const [detalleId, setDetalleId] = useState<string | null>(null);
  const [validacionId, setValidacionId] = useState<string | null>(null); // HU #12831: modal del semáforo
  const [cargaRecibos, setCargaRecibos] = useState(false);
  // Épica #14713: editor de la lista blanca de clases de bajo cilindraje (solo quien tiene la función; hoy admin).
  const [clasesAbierto, setClasesAbierto] = useState(false);
  const puedeEditarClases = hasFuncion('impuestos.clases_bajo_cilindraje.editar');
  const [recarga, setRecarga] = useState(0);

  const [facetas, setFacetas] = useState<FacetasImpuestos | null>(null);
  const [errorFacetas, setErrorFacetas] = useState(false);
  const [reintentoFacetas, setReintentoFacetas] = useState(0);
  // Columnas de la cola (ADR-0045). Impuestos no tiene columna Propietario: solo se gobierna «Concesión».
  const vc = useVistasColumnas('flito-impuestos');
  const [companiasSel, setCompaniasSel] = useState<string[]>([]);
  // Épica 14821: concesiones (cabezas de grupo) + token «Sin concesión». Filtran filas; no acotan Compañía.
  const [concesionesSel, setConcesionesSel] = useState<string[]>([]);
  const [organismosSel, setOrganismosSel] = useState<string[]>([]);
  const [prendaSel, setPrendaSel] = useState<'' | 'si' | 'no'>('');
  const [solicitadoDesde, setSolicitadoDesde] = useState('');
  const [solicitadoHasta, setSolicitadoHasta] = useState('');
  const [pagadoDesde, setPagadoDesde] = useState('');
  const [pagadoHasta, setPagadoHasta] = useState('');
  // «Creado en FLITO» — la fecha de REGISTRO en FLITO (`created_at`), que NO es la que pinta la
  // columna «Creado» de la tabla: aquella es la del trámite en FLIT (`fechaCreacion`). Son dos
  // fechas distintas y por eso el filtro lleva otro rótulo; la columna es de `columnasComunes.tsx`,
  // la comparten cuatro pantallas y esta HU no la toca.
  const [creadoDesde, setCreadoDesde] = useState('');
  const [creadoHasta, setCreadoHasta] = useState('');
  const [soloEstancado, setSoloEstancado] = useState(false);
  // «Liquidado, pendiente de pago» (HU #12592): el servidor lo restringe a `solicitado AND
  // liquidado_en IS NOT NULL`, así que combinado con la píldora «Pagado» devuelve vacío. Es correcto
  // y el vacío lo explica.
  const [liquidadoPendiente, setLiquidadoPendiente] = useState(false);
  const [gestionSel, setGestionSel] = useState<'' | 'operaciones' | 'organismo'>('');
  const [preset, setPreset] = useState<string | null>(null);
  // Preset «Con alertas» (HU #12830): filtro de servidor `semaforo=naranja,rojo`. No es PII.
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [envioAnalisis, setEnvioAnalisis] = useState<EnvioAnalisis | null>(null);
  const [page, setPage] = useState(1);

  const compKey = companiasSel.join(','); const conKey = concesionesSel.join(','); const orgKey = organismosSel.join(',');

  // El filtro nuevo entra aquí, y no es un detalle: `hayFiltros` es lo que decide si el vacío dice
  // «Ningún impuesto coincide con los filtros» o el texto sin filtros, y también si aparece
  // «Limpiar filtros», que es la única salida de ese vacío.
  const hayFiltros = companiasSel.length > 0 || concesionesSel.length > 0 || organismosSel.length > 0
    || !!solicitadoDesde || !!solicitadoHasta || !!pagadoDesde || !!pagadoHasta
    || !!creadoDesde || !!creadoHasta || soloEstancado || liquidadoPendiente || !!gestionSel || soloAlertas || prendaSel !== '';

  const limpiarFiltros = () => {
    setCompaniasSel([]); setConcesionesSel([]); setOrganismosSel([]);
    setSolicitadoDesde(''); setSolicitadoHasta(''); setPagadoDesde(''); setPagadoHasta('');
    setCreadoDesde(''); setCreadoHasta('');
    setSoloEstancado(false); setLiquidadoPendiente(false); setGestionSel(''); setPrendaSel(''); setTexto(''); setPreset(null); setSoloAlertas(false);
    setEstado(esGestor ? EstadoImpuesto.SOLICITADO : 'todos');
  };

  /**
   * Las dos vistas de la cola. Igual que en SOAT: el gestor no ve «listos para enviar» porque los
   * Pendiente quedan fuera de su frontera (CA-10) y le devolvería siempre una lista vacía.
   *
   * «Listos para enviar» filtra por estado; la precondición de la factura de venta se ve en la
   * propia fila, que ya la marca. Filtrarla en servidor exigiría un campo que la cola no expone
   * como filtro, y prometer más precisión de la que hay es peor que no filtrar.
   */
  const PRESETS: Array<Preset<FiltrosPreset>> = [
    ...(esGestor ? [] : [{
      nombre: 'Listos para enviar',
      descripcion: 'Pendientes; la fila marca si les falta la factura de venta.',
      filtros: { estado: EstadoImpuesto.PENDIENTE as EstadoImpuesto | 'todos', estancado: false },
    }]),
    {
      nombre: 'Sin gestión',
      descripcion: 'Solicitados que superaron el ANS de su organismo.',
      filtros: { estado: EstadoImpuesto.SOLICITADO, estancado: true },
    },
    { ...PRESET_CON_ALERTAS, filtros: { estado: esGestor ? EstadoImpuesto.SOLICITADO : 'todos', estancado: false, alertas: true } },
  ];

  const aplicarPreset = (p: Preset<FiltrosPreset>) => {
    limpiarFiltros();
    setEstado(p.filtros.estado);
    setSoloEstancado(p.filtros.estancado);
    setSoloAlertas(!!p.filtros.alertas);
    setPreset(p.nombre);
  };

  // Cualquier cambio de filtro vuelve a la página 1: si no, se queda en una página que ya no existe.
  useEffect(() => { setPage(1); }, [estado, buscar, compKey, conKey, orgKey, solicitadoDesde, solicitadoHasta, pagadoDesde, pagadoHasta, creadoDesde, creadoHasta, soloEstancado, liquidadoPendiente, gestionSel, soloAlertas, prendaSel]);

  useEffect(() => {
    setError(null);
    const q = new URLSearchParams();
    if (estado !== 'todos') q.set('estado', estado);
    if (buscar.trim()) q.set('buscar', buscar.trim());
    if (companiasSel.length) q.set('companias', companiasSel.join(','));
    const concesion = parametrosConcesion(concesionesSel);
    if (concesion.concesiones) q.set('concesiones', concesion.concesiones);
    if (concesion.sinConcesion) q.set('sinConcesion', concesion.sinConcesion);
    if (organismosSel.length) q.set('organismos', organismosSel.join(','));
    if (solicitadoDesde) q.set('solicitadoDesde', solicitadoDesde);
    if (solicitadoHasta) q.set('solicitadoHasta', solicitadoHasta);
    if (pagadoDesde) q.set('pagadoDesde', pagadoDesde);
    if (pagadoHasta) q.set('pagadoHasta', pagadoHasta);
    if (creadoDesde) q.set('creadoDesde', creadoDesde);
    if (creadoHasta) q.set('creadoHasta', creadoHasta);
    if (soloEstancado) q.set('estancado', 'si');
    if (liquidadoPendiente) q.set('liquidadoPendientePago', 'true');
    if (gestionSel) q.set('gestion', gestionSel);
    if (soloAlertas) q.set('semaforo', SEMAFOROS_ALERTA.join(','));
    if (prendaSel) q.set('prenda', prendaSel);
    q.set('page', String(page));
    urlCola.current = `/flito/impuestos?${q}`;
    api.get<ColaImpuestos>(urlCola.current).then(setData).catch((e) => setError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, buscar, compKey, conKey, orgKey, solicitadoDesde, solicitadoHasta, pagadoDesde, pagadoHasta, creadoDesde, creadoHasta, soloEstancado, liquidadoPendiente, gestionSel, soloAlertas, prendaSel, page, recarga]);

  // HU #12827: las filas «Analizando» se actualizan solas al terminar el análisis (sin recargar la cola).
  useSondeoAnalisis(data, setData, () => api.get<ColaImpuestos>(urlCola.current));

  useEffect(() => {
    api.get<FacetasImpuestos>('/flito/impuestos/facetas')
      .then((f) => { setFacetas(f); setErrorFacetas(false); })
      .catch(() => { setFacetas(null); setErrorFacetas(true); });
  }, [reintentoFacetas]);

  /**
   * Si una recarga deja fuera el impuesto que se estaba viendo —un traspaso que lo saca de la vista
   * filtrada, un cambio de filtros—, el detalle se cierra de verdad. Sin esto `detalleId` sobrevive
   * apuntando a una fila ausente, y el modal resucita solo en cuanto esa fila vuelve a entrar en la
   * vista, mucho después de que el usuario lo diera por cerrado.
   */
  useEffect(() => {
    if (!data || detalleId === null) return;
    if (!data.items.some((i) => i.id === detalleId)) setDetalleId(null);
  }, [data, detalleId]);

  /**
   * Lo que el export tiene que entregar: **los mismos filtros que la consulta de arriba, sin la
   * página**. Se arma del mismo estado, así que no hay forma de que la tabla y el archivo se
   * separen; lo único que aquí no aparece —y no puede aparecer— es `page`.
   *
   * Todo va en el CUERPO del POST, incluido `buscar`: el placeholder de esta cola ofrece buscar por
   * comprador, así que ese campo lleva nombre y documento de una persona (AGENTS.md §14). En la
   * query acabaría en el historial del navegador, en el `Referer` y en el access log del proxy.
   *
   * Sin `proveedores`: esta cola se reparte por organismo, no por proveedor.
   */
  /**
   * `companias` va como NÚMEROS y no como el texto del multiselect, y no es cosmética: el esquema
   * del endpoint es `z.array(z.number())` y además `.strict()`, así que `["1"]` es un 400 —no un
   * filtro ignorado—. El control guarda `String(c.id)` porque un `<input>` no tiene enteros; la
   * conversión se hace aquí, en el único sitio donde se sabe qué espera el otro lado. En la QUERY de
   * la cola no hace falta: allí todo es texto.
   */
  // Bug #12642: la casilla del Excel ampliado. Estado de la PÁGINA y no del hook, porque es parte
  // del cuerpo que se manda, igual que cualquier otro filtro. La función es aparte de la del
  // export: quien puede descargar el archivo del gestor no necesariamente puede ver el pago.
  const puedeExportarPago = hasFuncion('impuestos.excel.exportar_pago');
  // HU #13452: «Incluir datos de pago y trazabilidad» es de uso interno («Solo para Operaciones»): con
  // enlace no se ofrece aunque el rol tenga la función marcada.
  const ofrecerExportarPago = puedeExportarPago && tipoEnlace === 'ninguno';
  const [incluirPago, setIncluirPago] = useState(false);
  const filtrosExport: FiltrosExportCola = {
    ...(estado !== 'todos' ? { estados: [estado] } : {}),
    ...(buscar.trim() ? { buscar: buscar.trim() } : {}),
    ...(companiasSel.length ? { companias: companiasSel.map(Number) } : {}),
    // Épica 14821: mismos filtros de concesión que la cola, en el cuerpo del POST (ids y booleano).
    ...parametrosConcesionCuerpo(concesionesSel),
    ...(organismosSel.length ? { organismos: organismosSel } : {}),
    ...(gestionSel ? { gestion: gestionSel } : {}),
    ...(solicitadoDesde ? { solicitadoDesde } : {}),
    ...(solicitadoHasta ? { solicitadoHasta } : {}),
    ...(pagadoDesde ? { pagadoDesde } : {}),
    ...(pagadoHasta ? { pagadoHasta } : {}),
    ...(creadoDesde ? { creadoDesde } : {}),
    ...(creadoHasta ? { creadoHasta } : {}),
    ...(soloEstancado ? { estancado: true } : {}),
    ...(liquidadoPendiente ? { liquidadoPendientePago: true } : {}),
    ...(soloAlertas ? { semaforo: [...SEMAFOROS_ALERTA] } : {}),
    ...(prendaSel ? { prenda: prendaSel } : {}),
    // Bug #12642: la clave viaja SOLO marcada —y solo si se tiene la función, que es lo que pinta la
    // casilla—: ausente, el cuerpo es el mismo de siempre. Sin la función no hay forma de marcarla.
    ...(ofrecerExportarPago && incluirPago ? { incluirPago: true } : {}),
  };
  // El hook se llama SIEMPRE (regla de los hooks); quien decide si la acción existe es el render.
  const exportacion = useExportCola(COLA_IMPUESTOS, filtrosExport);
  // Quién puede exportar: la MISMA guarda de la carga masiva de recibos, sin predicado nuevo. Deja
  // fuera al auditor (AC6), que sí conserva todos los filtros: filtrar es leer.
  const puedeExportar = esOperaciones || esGestor;

  const filas = data?.items ?? [];
  // Bug #15126: las marcadas que reaparecen tras recargar o parchear la cola (certificar, análisis) se
  // refrescan para que la barra decida con el estado vigente. Depende de `data`, no de `filas` (un `[]`
  // nuevo en cada render mientras no hay datos).
  const { reconciliar } = seleccion;
  useEffect(() => { reconciliar(data?.items ?? []); }, [data, reconciliar]);
  const totalPaginas = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  // DESCARGAR el certificado (fila y ZIP) cuelga de su función (HU #13206, AC4); CERTIFICAR sigue
  // con su guarda de rol y depende además del estado. Van separadas para que quitar la descarga no
  // quite certificar: un impuesto ya pagado no se certifica, pero su certificado sigue siendo la
  // evidencia que hay que poder enseñar.
  const puedeDescargarCertificados = hasFuncion('impuestos.certificado.descargar');
  const puedeCertificar = esOperaciones || esGestor;
  const puedeCertificarFila = (f: ImpuestoItem) =>
    puedeCertificar && ESTADOS_IMPUESTO_CERTIFICABLES.includes(f.estado);

  /**
   * Qué filas puede marcar ESTE usuario, para cualquiera de las dos acciones masivas.
   *
   * Antes eran solo los Pendientes de Operaciones. Certificar aplica a los Solicitados y también al
   * gestor del organismo, así que la casilla tiene que aparecer en las dos clases de fila (HU
   * #11169). Qué acción se ofrece lo decide después la barra, mirando lo seleccionado.
   */
  const puedeEnviarFila = (f: ImpuestoItem) => esOperaciones && f.estado === EstadoImpuesto.PENDIENTE;
  /**
   * Quién puede DESCARGAR SOPORTES y, con ello, quién ve la columna de casillas (HU #11910, AC7).
   *
   * Hasta esta HU la columna colgaba de `seleccionables.length > 0`, un cálculo que para el auditor
   * daba vacío **por casualidad** —porque ninguna de sus filas admite enviar ni certificar—. Con la
   * casilla abierta a cualquier fila (AC1) esa casualidad se acaba, así que pasa a colgar del
   * permiso, que es la afirmación que se quiere sostener.
   */
  const puedeDescargarSoportes = esOperaciones || esGestor;
  // El hook se llama SIEMPRE (regla de los hooks); quien decide si la acción existe es el render.
  const descargaZip = useDescargaZip(ZIP_IMPUESTOS);
  // Descarga individual por fila (Bug #14532): misma guarda que la masiva.
  const descargaFila = useDescargaSoporteImpuesto();
  const descargaCert = useDescargaCertificados();
  // Casillas y barra existen si hay al menos una de las dos descargas (HU #13206).
  const puedeSeleccionar = puedeDescargarSoportes || puedeDescargarCertificados;
  const detalle = filas.find((f) => f.id === detalleId) ?? null;
  const validacion = filas.find((f) => f.id === validacionId) ?? null;
  const refrescar = () => setRecarga((n) => n + 1);

  /**
   * Certificación contra el RUNT (HU #11168).
   *
   * `certificandoId` bloquea SOLO la fila en curso y no la tabla entera: la consulta puede tardar
   * decenas de segundos (90 s de timeout en backend) y dejar la pantalla inservible todo ese rato
   * sería peor que el problema que resuelve. Como el botón de esa fila queda deshabilitado, la misma
   * certificación no se puede lanzar dos veces (AC7).
   */
  const [certificandoId, setCertificandoId] = useState<string | null>(null);
  const [resultadoCert, setResultadoCert] = useState<{ resultado: ResultadoIntento; placa: string | null } | null>(null);

  const certificar = async (f: ImpuestoItem) => {
    setCertificandoId(f.id);
    try {
      const r = await api.post<{ code: string; certificacion: CertificacionCola }>(`/flito/impuestos/${f.id}/certificar`);
      // Se parchea la fila con lo que devolvió el backend en vez de recargar la cola: AC2 pide que el
      // estado se vea sin recargar, y una recarga completa reordenaría o repaginaría la tabla bajo el
      // cursor de alguien que lleva un minuto esperando.
      setData((d) => d && ({
        ...d,
        items: d.items.map((i) => i.id === f.id ? { ...i, certificacion: r.certificacion } : i),
      }));
    } catch (e) {
      setResultadoCert({ resultado: aResultadoIntento(e), placa: f.placa });
    } finally {
      setCertificandoId(null);
    }
  };

  // «Reintentar validación» (HU #12832): vive en el modal rojo (primaria) y en el detalle (secundaria),
  // nunca en la fila. Al encolar se parchea la fila a «Analizando» sin recargar, como `certificar()`.
  const puedeReintentar = hasFuncion('impuestos.tramite.certificar');
  const marcarAnalizando = (id: string) => setData((d) => d && ({
    ...d, items: d.items.map((i) => i.id === id ? { ...i, analisisEstado: 'en_curso' as const } : i),
  }));
  const reintento = (f: ImpuestoItem, enModal: boolean) => puedeReintentar ? (
    <ReintentarValidacion fila={f} principal={enModal} onYaCertificado={refrescar}
      onEncolado={(encolado) => { marcarAnalizando(f.id); if (encolado && enModal) setValidacionId(null); }} />
  ) : undefined;

  const descargarCertificado = async (f: ImpuestoItem) => {
    try {
      await api.download(`/flito/impuestos/${f.id}/certificado`, `certificado-runt-${f.placa ?? f.idFlit}.pdf`);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const columnas = columnasImpuestos({
    ver: vc.ver,
    // Cuelga del PERMISO, no de «hay filas accionables» (AC7).
    seleccion: puedeSeleccionar ? {
      // «Todas» actúa sobre la PÁGINA visible: marcar o quitarla no toca lo marcado en otras páginas.
      todas: seleccion.todasEnPagina(filas),
      onTodas: (marcar) => (marcar ? seleccion.marcarPagina(filas) : seleccion.quitarPagina(filas)),
      marcada: (f) => seleccion.tiene(f.id),
      onFila: (f) => seleccion.alternar(f),
    } : null,
    accionCertificacion: (f) => (
      <AccionesTramite fila={f} onAbrir={() => setValidacionId(f.id)}>
        <AccionCertificacion
          certificacion={f.certificacion}
          puedeDescargar={puedeDescargarCertificados}
          puedeCertificar={puedeCertificarFila(f)}
          cargando={certificandoId === f.id}
          onCertificar={() => certificar(f)}
          onDescargar={() => descargarCertificado(f)}
        />
      </AccionesTramite>
    ),
    // Misma composición que la cola SOAT (TablaColaSoat): icono de descarga y «Ver» compactos en la
    // última columna (Bug #14532).
    acciones: (f) => (
      <div className="flex items-center gap-2 whitespace-nowrap">
        {puedeDescargarSoportes && <BotonSoporteImpuestoFila fila={f} descarga={descargaFila} />}
        <button type="button" className={claseBoton('secondary', 'sm')} data-variante="secundario" onClick={() => setDetalleId(f.id)}>
          Ver
          <Icono nombre="derecha" size={16} />
        </button>
      </div>
    ),
  });

  // HU #13452: con enlace, sin instrucciones internas (cargar masivo, sincronizar).
  const vacio = liquidadoPendiente
    ? conEnlace(tipoEnlace)
      ? 'No hay impuestos liquidados pendientes de pago con estos filtros.'
      : 'No hay impuestos liquidados pendientes de pago con estos filtros. Quita el filtro o carga liquidaciones desde «Cargar recibos (masivo)».'
    : soloAlertas ? VACIO_CON_ALERTAS : hayFiltros || texto.trim()
      ? (prendaSel ? COPY_VACIO_PRENDA : 'Ningún impuesto coincide con los filtros.')
      : vacioConEnlace('impuestos', tipoEnlace)
        ?? 'No hay impuestos en esta vista. Sincroniza desde el Tablero para traer trámites nuevos.';

  // Carga masiva de recibos: la acción primaria del día de esta cola (solo operaciones y gestor).
  const cargaRecibosBoton = (esOperaciones || esGestor) ? (
    <GradientButton className={ACCION_CABECERA} onClick={() => setCargaRecibos(true)}>
      <Icono nombre="nube-subir" size={16} className="shrink-0" />
      Cargar recibos (masivo)
    </GradientButton>
  ) : null;

  return (
    <div className="space-y-4">
      {/* La cabecera del módulo es del shell (decisión D1). Sus acciones dependen del estado de esta
          cola (modal de carga, export con sus filtros), así que se pintan aquí pero DENTRO de la
          cabecera, en el hueco que deja el shell (Épica #14560): misma composición que la del SOAT. */}
      {(esOperaciones || esGestor || puedeExportar || puedeEditarClases) && (
        <AccionesCabecera>
          {/* Carga masiva (primaria) y «Exportar a Excel» en UNA fila alineada a la derecha (sm+); la nota
              del export queda debajo. Bajo sm, todo apilado a ancho completo. */}
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-start sm:justify-end">
            {puedeEditarClases && (
              <GradientButton variant="ghost" className={ACCION_CABECERA} onClick={() => setClasesAbierto(true)}>
                Clases de bajo cilindraje
              </GradientButton>
            )}
            {puedeExportar ? (
              <BotonExportarCola
                antes={cargaRecibosBoton}
                ocupado={exportacion.ocupado}
                onExportar={exportacion.exportar}
                incluirPago={ofrecerExportarPago ? { marcado: incluirPago, onCambio: setIncluirPago } : undefined}
              />
            ) : cargaRecibosBoton}
          </div>
        </AccionesCabecera>
      )}

      {/* La banda se monta solo donde se monta el botón: un `role="alert"` colgado en la pantalla
          del auditor no puede dispararse, pero sí sale en el árbol de accesibilidad. */}
      {/* Épica #14707 (UX §5): retiros de impuestos que este usuario solicitó. Sin retiros, nada. */}
      <AvisosUsuario concepto="impuesto" recarga={recarga} />
      <AvisoAnalisis envio={envioAnalisis} onActualizar={refrescar} onCerrar={() => setEnvioAnalisis(null)} />

      {puedeExportar && (
        <AvisoExportCola
          cola={COLA_IMPUESTOS}
          ocupado={exportacion.ocupado}
          aviso={exportacion.aviso}
          onReintentar={exportacion.exportar}
          onDescartar={exportacion.descartar}
        />
      )}

      {errorFacetas && <AvisoConcesiones onReintentar={() => setReintentoFacetas((n) => n + 1)} />}
      <AvisoVistasColumnas vc={vc} />
      <ImpuestosFiltros<FiltrosPreset>
        embudo={(
          <EmbudoEstadoCola modulo="impuesto" ariaLabel="Fases del impuesto" valor={estado} onCambio={setEstado}
            opciones={[
              ...(!esGestor ? [{ valor: 'todos' as const, etiqueta: 'Todos' }] : []),
              ...estadosDisponibles.map((e) => ({ valor: e, etiqueta: ESTADO_IMPUESTO_LABEL[e] })),
            ]} />
        )}
        esGestor={esGestor}
        texto={texto} setTexto={setTexto}
        facetas={facetas}
        companiasSel={companiasSel} setCompaniasSel={setCompaniasSel}
        concesionesSel={concesionesSel} setConcesionesSel={setConcesionesSel}
        herramientas={<PanelColumnas vc={vc} esAdmin={hasFuncion('impuestos.vistas_columnas.administrar')} />}
        organismosSel={organismosSel} setOrganismosSel={setOrganismosSel}
        gestionSel={gestionSel} setGestionSel={setGestionSel}
        presets={PRESETS} preset={preset} onAplicarPreset={aplicarPreset}
        creado={{ desde: creadoDesde, hasta: creadoHasta }}
        setCreado={(r) => { setCreadoDesde(r.desde); setCreadoHasta(r.hasta); }}
        solicitado={{ desde: solicitadoDesde, hasta: solicitadoHasta }}
        setSolicitado={(r) => { setSolicitadoDesde(r.desde); setSolicitadoHasta(r.hasta); }}
        pagado={{ desde: pagadoDesde, hasta: pagadoHasta }}
        setPagado={(r) => { setPagadoDesde(r.desde); setPagadoHasta(r.hasta); }}
        soloEstancado={soloEstancado} setSoloEstancado={setSoloEstancado}
        liquidadoPendiente={liquidadoPendiente} setLiquidadoPendiente={setLiquidadoPendiente}
        hayFiltros={hayFiltros} limpiarFiltros={limpiarFiltros}
        prendaSel={prendaSel} setPrendaSel={setPrendaSel}
      />

      {/* Con la cola ya pintada, un fallo (una acción, una descarga) va en aviso sobre ella; sin
          cola, el error es el estado de la propia tabla, con su reintento. */}
      {error && data && <InlineAlert tono="danger">{error}</InlineAlert>}

      {/* Ya no es exclusiva de Operaciones: el gestor certifica en bloque su organismo (HU #11169).
          Qué acción se ofrece lo decide la propia barra según lo seleccionado. */}
      {puedeSeleccionar && seleccion.size > 0 && (
        <BarraSeleccion
          filasSeleccionadas={seleccion.filas}
          fueraDePagina={seleccion.fueraDePagina(filas)}
          excedido={seleccion.excedido}
          limite={seleccion.limite}
          puedeEnviarFila={puedeEnviarFila}
          puedeCertificarFila={puedeCertificarFila}
          onListo={() => { seleccion.limpiar(); refrescar(); }}
          onQuitar={seleccion.limpiar}
          onEnviados={setEnvioAnalisis}
          // Épica #14707 §6: un 409 de trámite no vigente es un toast cerrable sin el error crudo y la cola se refresca.
          onError={(m, e) => {
            if (!esTramiteNoVigente(e)) { setError(m); return; }
            toastError(copyColaNoVigente('impuesto', seleccion.size)); seleccion.limpiar(); refrescar();
          }}
          descargas={puedeDescargarSoportes && puedeDescargarCertificados
            ? 'Descargar soportes y certificados usan'
            : puedeDescargarSoportes ? 'Descargar soportes usa' : 'Descargar certificados usa'}
          descarga={(
            <>
              {puedeDescargarSoportes && (
                <DescargarSoportesZip
                  superficie={ZIP_IMPUESTOS}
                  ids={seleccion.ids}
                  ocupado={descargaZip.ocupado}
                  onDescargar={descargaZip.descargar}
                  llenaEnMovil
                />
              )}
              {puedeDescargarCertificados && (
                <DescargarCertificadosZip
                  ids={seleccion.ids}
                  ocupado={descargaCert.ocupado}
                  onDescargar={(ids) => descargaCert.descargar(
                    ids, (id) => seleccion.filas.find((f) => f.id === id)?.placa ?? null)}
                  llenaEnMovil
                />
              )}
            </>
          )}
        />
      )}

      {/* Fuera de la barra a propósito: la descarga NO limpia la selección, pero si el usuario la
          limpia el aviso tiene que seguir en pantalla. Se monta donde se monta el botón. */}
      {puedeDescargarSoportes && (
        <AvisoSoportesZip
          ocupado={descargaZip.ocupado}
          marcadas={descargaZip.marcadas}
          aviso={descargaZip.aviso}
          onReintentar={descargaZip.reintentar}
          onDescartar={descargaZip.descartar}
        />
      )}
      {puedeDescargarCertificados && (
        <AvisoCertificadosZip
          ocupado={descargaCert.ocupado}
          marcadas={descargaCert.marcadas}
          aviso={descargaCert.aviso}
          onReintentar={descargaCert.reintentar}
          onDescartar={descargaCert.descartar}
        />
      )}

      {/* «N impuestos · página X de Y» con su paginador también ARRIBA de la tabla, como el SOAT. */}
      {data && filas.length > 0 && (
        <Paginacion total={data.total} page={data.page} totalPaginas={totalPaginas} sustantivo="impuestos"
          onPrev={() => setPage((p) => Math.max(1, p - 1))} onNext={() => setPage((p) => p + 1)} />
      )}
      <DataTable
        ariaLabel="Cola de impuestos"
        columnas={columnas}
        filas={filas}
        getKey={(f) => f.id}
        status={data ? 'ready' : error ? 'error' : 'loading'}
        errorMessage={error ?? undefined}
        onRetry={refrescar}
        emptyMessage={concesionesSel.length > 0
          ? `Ninguna fila coincide con «Concesión: ${textoConcesion(concesionesSel, opcionesConcesion(facetas?.concesiones ?? []))}»`
          : vacio}
        emptyCta={concesionesSel.length > 0 ? (
          <button type="button" className={claseBoton('secondary', 'sm')} onClick={limpiarFiltros}>Limpiar filtros</button>
        ) : undefined}
        paginacion={data ? {
          total: data.total, page: data.page, totalPaginas, sustantivo: 'impuestos',
          onPrev: () => setPage((p) => Math.max(1, p - 1)), onNext: () => setPage((p) => p + 1),
        } : undefined}
      />

      {puedeDescargarSoportes && <DialogoSoporteImpuesto descarga={descargaFila} />}

      {resultadoCert && (
        <ModalResultadoCertificacion resultado={resultadoCert.resultado} placa={resultadoCert.placa}
          onClose={() => setResultadoCert(null)} />
      )}

      {validacion && (
        <ModalValidacion imp={validacion} onClose={() => setValidacionId(null)}
          onVerDetalle={() => { setValidacionId(null); setDetalleId(validacion.id); }}
          accionReintento={reintento(validacion, true)} sinPermiso={!puedeReintentar} />
      )}

      {detalle && (
        <DetalleImpuesto imp={detalle} esOperaciones={esOperaciones} esGestor={esGestor} soloLectura={soloLectura}
          puedeCargarCaja={hasFuncion('impuestos.recibos.cargar_caja')}
          puedeCargarComprobante={hasFuncion('impuestos.recibos.cargar')}
          puedeReemplazarComprobante={hasFuncion('impuestos.recibos.reemplazar')}
          puedeCorregirDireccion={hasFuncion('impuestos.tramite.corregir_direccion')}
          // HU #14664: mismo permiso que «Reintentar validación» (`puedeReintentar`, línea arriba) —
          // no se duplica la constante.
          puedeCorregirFactura={puedeReintentar}
          onClose={() => setDetalleId(null)} onCambio={() => { setDetalleId(null); refrescar(); }}
          onTraspaso={refrescar} accionReintento={reintento(detalle, false)} sinPermisoReintento={!puedeReintentar} />
      )}

      {cargaRecibos && (
        <CargaRecibosImpuestos onClose={() => setCargaRecibos(false)} onListo={() => { setCargaRecibos(false); refrescar(); }} />
      )}
      {clasesAbierto && <ModalClasesBajoCilindraje onClose={() => setClasesAbierto(false)} onCambio={refrescar} />}
    </div>
  );
}

/**
 * Acciones masivas sobre la selección (HU #11169).
 *
 * Una sola mecánica de selección para dos acciones que no aplican a los mismos registros: enviar
 * (Pendientes) y certificar (Solicitados). La barra decide cuál ofrecer mirando lo marcado. La
 * alternativa —apagar las casillas de otros estados en cuanto se marca la primera— habría hecho que
 * la interfaz se moviera sola bajo el cursor.
 *
 * **Una acción se ofrece si aplica a ALGUNA marcada, y el rótulo dice a cuántas** (HU #11910). Hasta
 * esta HU se exigía que aplicara a TODA la selección; con la casilla abierta a cualquier fila (AC1)
 * esa regla se vuelve un candado: marcar una sola Pagada para meter su comprobante en el ZIP haría
 * desaparecer «Enviar al gestor», que es la acción del día.
 *
 * El miedo que aquella regla tenía sigue siendo legítimo —«pulsaría creyendo que actúa sobre los 4
 * que marcó y actuaría sobre 2»— y por eso el desajuste va **dentro del nombre accesible**:
 * `Enviar al gestor (3 de 8)`, `Certificar (5 de 8)`. El rótulo es lo que se lee en el instante de
 * decidir; una línea auxiliar se pierde al envolver la barra en pantalla estrecha. Y **la petición
 * manda solo los ids aplicables**: marcar más filas no amplía nunca el alcance de `enviar` ni de
 * `certificar`.
 *
 * El envío conserva sus DOS destinos (HU #11158). A diferencia de SOAT aquí no hay selector: el
 * gestor lo determina el organismo del trámite, así que «al gestor» no admite elección y los dos
 * destinos van como botones explícitos que dicen a dónde va cada uno.
 */
function BarraSeleccion({
  filasSeleccionadas, fueraDePagina, excedido, limite, puedeEnviarFila, puedeCertificarFila, onListo, onQuitar, onEnviados,
  onError, descarga, descargas,
}: {
  /** TODA la selección, también la de otras páginas (Bug #15126): es lo que viaja en cada acción. */
  filasSeleccionadas: ImpuestoItem[];
  /** Cuántas de las marcadas no están en la página visible, y si una selección no cupo en `limite`. */
  fueraDePagina: number;
  excedido: boolean;
  limite: number;
  onQuitar: () => void;
  puedeEnviarFila: (f: ImpuestoItem) => boolean;
  puedeCertificarFila: (f: ImpuestoItem) => boolean;
  onListo: () => void;
  onEnviados: (e: EnvioAnalisis) => void;
  onError: (m: string, e?: unknown) => void;
  descarga: ReactNode;
  /** Cómo se nombran las descargas visibles en la línea de desajuste («Descargar soportes usa»). */
  descargas: string;
}) {
  const [enviando, setEnviando] = useState<'gestor' | 'operaciones' | null>(null);
  const [certificando, setCertificando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoLote | null>(null);

  const marcadas = filasSeleccionadas.length;
  // Los DOS subconjuntos, cada uno con su propia lista de ids. Es lo que viaja en cada petición.
  const enviables = filasSeleccionadas.filter(puedeEnviarFila).map((f) => f.id);
  const certificables = filasSeleccionadas.filter(puedeCertificarFila).map((f) => f.id);
  const cuenta = (aplicables: number) =>
    aplicables < marcadas ? `${aplicables} de ${marcadas}` : `${aplicables}`;
  // El tope se lee de la constante que el backend usa para rechazar. Repetir el 10 aquí garantiza
  // que un día los dos números digan cosas distintas.
  //
  // **Mide los CERTIFICABLES, no la selección entera** (HU #11910): con 14 marcadas de las que 3 se
  // certifican, un tope de 10 no tiene nada que bloquear, y bloquearlo dejaba al usuario sin la
  // acción por filas que ni siquiera iban en la petición.
  const sobreElTope = certificables.length > TOPE_LOTE_CERTIFICACION;
  const ocupado = enviando !== null || certificando;

  const enviar = async (aOperaciones: boolean) => {
    setEnviando(aOperaciones ? 'operaciones' : 'gestor');
    try {
      const r = await api.post<{ enviados?: string[]; excluidos?: ImpuestoExcluido[] }>('/flito/impuestos/enviar',
        aOperaciones ? { ids: enviables, gestionOperaciones: true } : { ids: enviables });
      // HU #12830 (AC3): el conteo del aviso sale de la respuesta; sin ella, de lo que se pidió.
      onEnviados({ n: r?.enviados?.length ?? enviables.length, aOperaciones });
      // Épica #14713: única huella de la condición en la cola. Si el dato cambió en FLIT entre la lectura y el envío,
      // el servidor los deja fuera; se dice en un toast cerrable y `onListo` refresca (ya no aparecen en la cola).
      const excluidos = r?.excluidos?.length ?? 0;
      if (excluidos > 0) toastOk(copyExcluidosEnvio(excluidos), { duracionMs: 8_000 });
      onListo();
    }
    catch (e) { onError(errorMessage(e), e); }
    finally { setEnviando(null); }
  };

  const certificarLote = async () => {
    setCertificando(true);
    try { setResultado(await api.post<ResultadoLote>('/flito/impuestos/certificar', { ids: certificables })); }
    catch (e) { onError(errorMessage(e), e); }
    finally { setCertificando(false); }
  };

  const placaDe = (id: string) => filasSeleccionadas.find((f) => f.id === id)?.placa ?? null;

  // Solo cuando hay desajuste. Sustituye al «La selección mezcla estados con acciones distintas» de
  // antes, que era la cara visible de la regla «toda la selección»: aquel mensaje aparecía **en vez**
  // de las acciones; este aparece **junto a** ellas.
  const desajuste = (enviables.length > 0 || certificables.length > 0)
    && (enviables.length < marcadas || certificables.length < marcadas);

  return (
    <>
      <BarraAccion accion={(
        <div className="flex flex-wrap items-center gap-2">
          {enviables.length > 0 && (
            <>
              <GradientButton disabled={ocupado} onClick={() => enviar(false)}>
                {enviando === 'gestor' ? 'Enviando…' : `Enviar al gestor (${cuenta(enviables.length)})`}
              </GradientButton>
              <GradientButton variant="secondary" disabled={ocupado} onClick={() => enviar(true)}>
                {enviando === 'operaciones' ? 'Enviando…' : `Gestionar en Operaciones (${cuenta(enviables.length)})`}
              </GradientButton>
            </>
          )}

          {certificables.length > 0 && (
            <GradientButton
              disabled={ocupado || sobreElTope} onClick={certificarLote}
              // Con concurrencia 2 y 90 s de timeout por consulta, un lote lleno puede tardar
              // minutos. Sin este aviso la pantalla parece colgada (AC3).
              title={certificando ? 'Consultando el RUNT registro a registro. Puede tardar varios minutos.' : undefined}>
              {certificando
                ? `Certificando ${certificables.length}… consultando RUNT`
                : `Certificar (${cuenta(certificables.length)})`}
            </GradientButton>
          )}

          {descarga}

          {/* Con la selección persistente (Bug #15126) quitarla es una acción de primera: ya no se vacía sola
              al paginar. `ghost` y de la misma altura que el resto de la barra. */}
          <GradientButton variant="ghost" disabled={ocupado} onClick={onQuitar}>
            <Icono nombre="cerrar" size={16} className="shrink-0" />
            Quitar selección
          </GradientButton>
        </div>
      )}>
        <strong>{marcadas} seleccionado(s)</strong>
        {fueraDePagina > 0 && <span className="block">{fraseFueraDePagina(fueraDePagina)}</span>}
        {excedido && <span className="block">{fraseSeleccionExcedida(limite)}</span>}
        {sobreElTope && (
          <span className="block">
            Máximo {TOPE_LOTE_CERTIFICACION} por lote. De las {marcadas} marcadas, {certificables.length} se certifican.
          </span>
        )}
        {desajuste && (
          <span className="block">
            De las {marcadas} filas marcadas
            {enviables.length > 0 && enviables.length < marcadas
              && `, ${enviables.length} están Pendientes y son las únicas que se envían`}
            {certificables.length > 0 && certificables.length < marcadas
              && `, ${certificables.length} admiten certificación y son las únicas que se certifican`}
            . {descargas} las {marcadas}.
          </span>
        )}
      </BarraAccion>

      {resultado && (
        <ModalResultadoLote resultado={resultado} placaDe={placaDe}
          onClose={() => { setResultado(null); onListo(); }} />
      )}
    </>
  );
}

type FiltrosPreset = { estado: EstadoImpuesto | 'todos'; estancado: boolean; alertas?: boolean };
