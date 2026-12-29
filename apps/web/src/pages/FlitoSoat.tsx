// FLITO — Portal SOAT (Fase 6). Porta packages/client/src/paginas/soat/* al kit flit/ + api.
// Cola con las 3 fronteras (resueltas en el backend), envío atómico al gestor, carga de factura
// (única vía a Pagado, RN-03), rechazo/reactivación/reversa/cambio de proveedor y carga masiva.
// La visibilidad la impone el servidor: Operaciones ve todo; el gestor solo su proveedor y nunca
// los Pendiente; Auditoría es solo lectura.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ANS_OPERATIVO, EstadoSoat, ZIP_SOPORTES_MAX_REGISTROS, type FiltroVigenciaCola, type SolicitudIncompletaFila,
} from '@operaciones/shared-types';
import { useSeleccionFilas } from '../hooks/useSeleccionFilas';
import { api, errorMessage, esTramiteNoVigente } from '../lib/api';
import { puedeSolicitarSoat, useAuth } from '../lib/auth';
import { TarjetaCanalDeshabilitado } from '../components/flito/soat-cliente/TarjetaCanal';
import PageContentSkeleton from '../components/flit/PageContentSkeleton';
import { opcionesConcesion, parametrosConcesion, parametrosConcesionCuerpo } from '../components/flito/concesionFiltro';
import { AvisoConcesiones, VacioConcesion } from '../components/flito/concesionAvisos';
import { useVistasColumnas } from '../components/flito/vistas-columnas/useVistasColumnas';
import PanelColumnas from '../components/flito/vistas-columnas/PanelColumnas';
import AvisoVistasColumnas from '../components/flito/vistas-columnas/AvisoVistasColumnas';
import BarraEnvioSoat from '../components/flito/BarraEnvioSoat';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import { useProveedoresSelector } from '../components/clientes/proveedoresDatos';
import {
  AvisoExportCola, BotonExportarCola, COLA_SOAT, useExportCola, type FiltrosExportCola,
} from '../components/flito/ExportarCola';
import { AvisoSoportesZip, ZIP_SOAT, useDescargaZip } from '../components/flito/DescargarSoportesZip';
import { useDescargaComprobante } from '../components/flito/DescargarComprobanteSoat';
import useDebounce from '../lib/useDebounce';
import { conEnlace, vacioConEnlace } from '../lib/copyEnlace';
import { FlitCard, FlitEmpty } from '../components/flit/flitPageKit';
import GradientButton, { claseBoton } from '../components/flit/GradientButton';
import { Icono } from '../components/flit/kit/Icono';
import { toastError, toastOk } from '../components/flit/ToastFlito';
import AvisosUsuario, { copyColaNoVigente } from '../components/flit/AvisosUsuario';
// Las piezas de la cola viven en `components/flito/soat/` desde la HU 12819 (techo de 800 líneas).
import {
  ESTADOS_ADMIN, ESTADOS_CLIENTE, ESTADOS_GESTOR, esPastillaIncompleta,
  type ColaSoat, type FacetasSoat, type FiltroEstadoSoat, type SoatItem,
} from '../components/flito/soat/tipos';
import BarraFiltrosSoat, { type PresetSoat } from '../components/flito/soat/BarraFiltrosSoat';
import TablaColaSoat from '../components/flito/soat/TablaColaSoat';
import { COPY_VACIO_PRENDA } from '../components/flito/CeldaPrenda';
import DetalleSoat, { FUNCION_ACCION_SOAT, type PermisosDetalleSoat } from '../components/flito/soat/DetalleSoat';
import CargaMasiva from '../components/flito/soat/CargaMasivaSoat';
import DetalleIncompletaSoat from '../components/flito/soat/DetalleIncompletaSoat';
import useIncompletasSoat from '../components/flito/soat/useIncompletasSoat';
import useReintentoRunt, { FUNCION_REINTENTAR_RUNT } from '../components/flito/soat/useReintentoRunt';

/** Vacíos literales de las pastillas nuevas (UX §4, HU 12997). */
const VACIO_INCOMPLETAS = {
  incompleta: 'No hay solicitudes por validar. Aquí quedan las que esperan al RUNT, la factura de venta o los datos del propietario.',
  descartada: 'No hay solicitudes descartadas. Aquí quedan, sin borrarse, las que el RUNT no dejó continuar.',
} as const;

/** Acciones de cabecera: a ancho completo por debajo de `sm`, la primaria primero (§14). */
const ACCION_CABECERA = 'w-full justify-center sm:w-auto';
/** Cabecera del módulo (UI Kit 2026): ícono del mapa FLITO y miga del grupo del dock. */
const ICONO_SOAT = 'flito-soat';
const MIGA_SOAT = [{ etiqueta: 'Impuestos y SOAT' }];
/** Función de módulo (identidad estable) para `useSeleccionFilas`. */
const idSoat = (f: SoatItem) => f.id;

export default function FlitoSoat() {
  const { user, hasFuncion, funciones, tipoEnlace } = useAuth();
  // HU 12170: modos de UI derivados de funciones del catálogo, no de `role ===`.
  const esOperaciones = hasFuncion('soat.solicitud.enviar');
  const esGestor = hasFuncion('soat.comprobante.cargar') && !esOperaciones;
  const soloLectura = hasFuncion('soat.cola.ver') && !hasFuncion('soat.comprobante.cargar') && !esOperaciones;
  // Canal cliente: tiene radicar y no envía a gestor (admin tiene ambas → operaciones).
  const esCliente = hasFuncion('soat.solicitud.crear') && !esOperaciones;
  // La capacidad de radicar (HU 11914). Sale de `/auth/me`, así que resuelve ANTES que la cola y el
  // botón no parpadea de «puedo» a «no puedo». No es la frontera: los dos endpoints del canal la
  // vuelven a comprobar y responden 403.
  const puedeSolicitar = puedeSolicitarSoat(user);
  const { state: estadoNavegacion } = useLocation();
  // AC4 / CF-21 (se pinta abajo, tras los hooks).
  const sinFuncionesPantalla = funciones !== null
    && !hasFuncion('soat.cola.ver') && !hasFuncion('soat.solicitud.crear');

  // HU 12997: las solicitudes aparcadas porque el RUNT no respondió. Al gestor NUNCA, aunque su rol
  // traiga la función: las incompletas no le llegan y su cola no cambia (UX §3.2) — ni pastillas ni
  // una sola petición a `buscar`.
  const conIncompletas = hasFuncion('soat.incompletas.buscar') && !esGestor;
  const puedeVerIncompleta = hasFuncion('soat.incompleta.ver');
  // HU 12998: sin la función el botón no se pinta (ni en la fila ni en el detalle).
  const puedeReintentar = hasFuncion(FUNCION_REINTENTAR_RUNT);
  // HU 14137: completar una pendiente de la carga masiva (factura, propietario, crear) = la función del alta.
  const puedeCompletar = hasFuncion('soat.solicitud.crear');
  // HU 12872 (AC4): cada acción del detalle por la función de su endpoint, una por una.
  // HU 13452: el catálogo de proveedores vive en parametrización, cerrada a todo enlace (12875).
  // Enviar, cambiar o devolver al proveedor eligen de ese catálogo y son operación interna: con
  // enlace no se pintan y el catálogo no se pide. `null` = «aún no se sabe»: tampoco se pide.
  const sinEnlace = tipoEnlace === 'ninguno';
  const puedeEnviarProveedor = esOperaciones && sinEnlace;
  const puedeDetalle = Object.fromEntries(
    Object.entries(FUNCION_ACCION_SOAT).map(([accion, codigo]) => [accion, hasFuncion(codigo)]),
  ) as unknown as PermisosDetalleSoat;
  if (!sinEnlace) { puedeDetalle.cambiarProveedor = false; puedeDetalle.devolver = false; }
  // HU 14342: los tres selectores ofrecen solo activos que prestan SOAT.
  const proveedores = useProveedoresSelector('soat', puedeEnviarProveedor || puedeDetalle.cambiarProveedor || puedeDetalle.devolver);
  // Con las pastillas nuevas el orden es el del Cliente también para Operaciones (UX §3.2).
  const estadosDisponibles = esGestor ? ESTADOS_GESTOR : esCliente || conIncompletas ? ESTADOS_CLIENTE : ESTADOS_ADMIN;
  // AC9: «Ir a mis SOAT» de la tarjeta de la solicitud guardada abre «Por validar». Llega por el
  // ESTADO del router, nunca por la URL (ni la pastilla ni, mucho menos, el VIN).
  const [estado, setEstado] = useState<FiltroEstadoSoat>(() => (
    esGestor ? EstadoSoat.SOLICITADO
      : (estadoNavegacion as { pastilla?: string } | null)?.pastilla === 'incompleta' ? 'incompleta' : 'todos'));
  const vistaIncompletas = esPastillaIncompleta(estado);
  const [texto, setTexto] = useState('');
  // Antes se consultaba en cada tecla; con la cola paginada eso es una consulta con COUNT por
  // pulsación. Se espera a que el usuario deje de escribir.
  const buscar = useDebounce(texto, 300);
  const [data, setData] = useState<ColaSoat | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bug #15126: la selección guarda FILAS y sobrevive a paginar, buscar y filtrar. Solo se vacía al
  // terminar una acción con éxito o con «Quitar selección». Tope = el del ZIP del servidor (300): no hay
  // «seleccionar todas las páginas».
  const seleccion = useSeleccionFilas<SoatItem>({ idDe: idSoat, limite: ZIP_SOPORTES_MAX_REGISTROS });
  const [detalleId, setDetalleId] = useState<string | null>(null);
  const [cargaMasiva, setCargaMasiva] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [detalleIncompleta, setDetalleIncompleta] = useState<SolicitudIncompletaFila | null>(null);

  const [facetas, setFacetas] = useState<FacetasSoat | null>(null);
  const [errorFacetas, setErrorFacetas] = useState(false);
  const [reintentoFacetas, setReintentoFacetas] = useState(0);
  // Columnas de la cola (ADR-0045). Antes de cargar, `ver` deja todas; la bandera de Propietario solo
  // cuenta con la vista cargada (si no, la primera consulta llevaría `propietario=1` sin verla).
  // Es solo de VISUALIZACIÓN (query del listado): el export no manda nada derivado de la vista.
  const vc = useVistasColumnas('flito-soat');
  const propietarioVisible = vc.datos !== null && vc.ver('propietario');
  const [companiasSel, setCompaniasSel] = useState<string[]>([]);
  // Épica 14821: concesiones (cabezas de grupo) + token «Sin concesión». Filtran filas; no acotan Compañía.
  const [concesionesSel, setConcesionesSel] = useState<string[]>([]);
  const [organismosSel, setOrganismosSel] = useState<string[]>([]);
  const [prendaSel, setPrendaSel] = useState<'' | 'si' | 'no'>('');
  const [proveedoresSel, setProveedoresSel] = useState<string[]>([]);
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
  // Al gestor no se le ofrece: su frontera ya excluye lo de Operaciones, así que «operaciones» le
  // daría siempre vacío y «proveedor» sería redundante.
  const [gestionSel, setGestionSel] = useState<'' | 'operaciones' | 'proveedor'>('');
  // Vigencia frente al RUNT (HU 12097). Excluyentes por construcción —un `select`, no tres
  // casillas—, que es lo que hace verdadero el «cada uno devuelve exactamente su conjunto» del AC2:
  // «vencido Y sin registro» no lo define ningún AC. `vigente` no se ofrece: nadie barre la cola
  // buscando lo que está bien.
  const [vigenciaSel, setVigenciaSel] = useState<'' | FiltroVigenciaCola>('');
  const [preset, setPreset] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  // Respaldo de foco del detalle (HU 11915). Validar o rechazar cierra el modal y refresca la cola,
  // y la fila SALE de la vista cuando el admin está filtrando justo por «Pendiente de revisión»: el
  // botón «Ver» que abrió el modal deja de existir y `useFocusTrap` no tiene a dónde devolver el
  // foco. Apunta al grupo de pastillas, que es donde ese trabajo continúa.
  const refPills = useRef<HTMLDivElement>(null);

  // Los multiselect se serializan a una clave para las dependencias de los efectos.
  const compKey = companiasSel.join(','); const orgKey = organismosSel.join(','); const provKey = proveedoresSel.join(',');
  const conKey = concesionesSel.join(',');

  // El filtro nuevo entra aquí, y no es un detalle: `hayFiltros` es lo que decide si el vacío dice
  // «Ningún SOAT coincide con los filtros» o «No hay SOAT en esta vista. Sincroniza desde el
  // Tablero…» —una afirmación falsa cuando lo que pasa es que el rango deja fuera todo— y también si
  // aparece «Limpiar filtros», que es la única salida de ese vacío.
  const hayFiltros = companiasSel.length > 0 || concesionesSel.length > 0 || organismosSel.length > 0 || proveedoresSel.length > 0
    || !!solicitadoDesde || !!solicitadoHasta || !!pagadoDesde || !!pagadoHasta
    || !!creadoDesde || !!creadoHasta || soloEstancado || !!gestionSel || !!vigenciaSel || prendaSel !== '';

  // Las incompletas solo se filtran por texto (VIN o documento, en el cuerpo). Con un filtro del
  // panel puesto —compañía, fechas, proveedor, vigencia…— no se sabe contestarlo por ellas, así que
  // no se anteponen en «Todos» y su pastilla dice «Ningún SOAT coincide con los filtros».
  const incActivo = conIncompletas && !hayFiltros && (vistaIncompletas || (estado === 'todos' && page === 1));
  const incompletas = useIncompletasSoat({
    activo: incActivo,
    estados: vistaIncompletas ? [estado] : ['incompleta'],
    texto: buscar.trim(),
    pagina: vistaIncompletas ? page : 1,
    // En «Todos» es la cabeza de la primera página: todas las abiertas del alcance (tope del API).
    porPagina: vistaIncompletas ? 25 : 100,
    recarga,
  });
  const incFilas = incompletas.resp?.items ?? [];

  const limpiarFiltros = () => {
    setCompaniasSel([]); setConcesionesSel([]); setOrganismosSel([]); setProveedoresSel([]);
    setSolicitadoDesde(''); setSolicitadoHasta(''); setPagadoDesde(''); setPagadoHasta('');
    setCreadoDesde(''); setCreadoHasta('');
    setSoloEstancado(false); setGestionSel(''); setVigenciaSel(''); setPrendaSel(''); setTexto(''); setPreset(null);
    setEstado(esGestor ? EstadoSoat.SOLICITADO : 'todos');
  };

  /**
   * Las dos vistas con las que se trabaja la cola. Son combinaciones, no filtros sueltos: «listos
   * para enviar» son dos condiciones y ponerlas a mano cada vez invita a olvidar una.
   *
   * Un gestor no ve «listos para enviar»: los Pendiente están fuera de su frontera (CA-09), así que
   * el preset le devolvería siempre una lista vacía y parecería que no hay trabajo.
   */
  const PRESETS: PresetSoat[] = [
    ...(esGestor ? [] : [{
      nombre: 'Listos para enviar',
      descripcion: 'Pendientes que ya tienen proveedor asignado.',
      filtros: { estado: EstadoSoat.PENDIENTE as EstadoSoat | 'todos', estancado: false },
    }]),
    {
      nombre: 'Sin gestión',
      descripcion: `Solicitados que superaron el ANS de ${ANS_OPERATIVO.SIN_GESTION_HORAS} horas.`,
      filtros: { estado: EstadoSoat.SOLICITADO, estancado: true },
    },
  ];

  const aplicarPreset = (p: PresetSoat) => {
    limpiarFiltros();
    setEstado(p.filtros.estado);
    setSoloEstancado(p.filtros.estancado);
    setPreset(p.nombre);
  };

  /**
   * HU 12997, retrabajo: la vista rápida es una COMBINACIÓN de filtros, no un estado propio. Elegir
   * otra pastilla la apaga (antes «Listos para enviar» seguía resaltada en «Por validar»,
   * «Solicitado» o «Descartadas»), y solo se pinta puesta mientras la combinación siga vigente
   * —si se desmarca «Solo sin gestión», «Sin gestión» deja de estarlo—. Así el resaltado sale del
   * mismo estado que filtra la lista.
   */
  const elegirPastilla = (e: FiltroEstadoSoat) => { setPreset(null); setEstado(e); };
  const presetVigente = PRESETS.some((pr) => pr.nombre === preset
    && pr.filtros.estado === estado && pr.filtros.estancado === soloEstancado) ? preset : null;

  // Cualquier cambio de filtro vuelve a la página 1: si no, se queda en una página que ya no existe.
  useEffect(() => { setPage(1); }, [estado, buscar, compKey, conKey, orgKey, provKey, solicitadoDesde, solicitadoHasta, pagadoDesde, pagadoHasta, creadoDesde, creadoHasta, soloEstancado, gestionSel, vigenciaSel, prendaSel]);

  useEffect(() => {
    setError(null);
    // En «Por validar» / «Descartadas» la cola de SOAT no pinta nada: no se pide.
    if (vistaIncompletas) return;
    const q = new URLSearchParams();
    if (estado !== 'todos') q.set('estado', estado);
    if (buscar.trim()) q.set('buscar', buscar.trim());
    if (companiasSel.length) q.set('companias', companiasSel.join(','));
    const concesion = parametrosConcesion(concesionesSel);
    if (concesion.concesiones) q.set('concesiones', concesion.concesiones);
    if (concesion.sinConcesion) q.set('sinConcesion', concesion.sinConcesion);
    // Propietario (Ley 1581): la cola solo registra la lectura PII si la query lleva `propietario=1`.
    // La UI lo manda SOLO con la columna Propietario visible en la vista (opt-in).
    if (propietarioVisible) q.set('propietario', '1');
    if (organismosSel.length) q.set('organismos', organismosSel.join(','));
    if (proveedoresSel.length) q.set('proveedores', proveedoresSel.join(','));
    if (solicitadoDesde) q.set('solicitadoDesde', solicitadoDesde);
    if (solicitadoHasta) q.set('solicitadoHasta', solicitadoHasta);
    if (pagadoDesde) q.set('pagadoDesde', pagadoDesde);
    if (pagadoHasta) q.set('pagadoHasta', pagadoHasta);
    if (creadoDesde) q.set('creadoDesde', creadoDesde);
    if (creadoHasta) q.set('creadoHasta', creadoHasta);
    if (soloEstancado) q.set('estancado', 'si');
    if (gestionSel) q.set('gestion', gestionSel);
    // Valor MÁQUINA (`vencido|sin_registro|no_verificado`) y no el rótulo visible: es lo que valida
    // el servidor, y además es lo único que puede viajar en una URL — ni placa, ni VIN, ni
    // documento (AC2). El servidor ignora lo que no reconozca.
    if (vigenciaSel) q.set('vigencia', vigenciaSel);
    if (prendaSel) q.set('prenda', prendaSel);
    q.set('page', String(page));
    api.get<ColaSoat>(`/flito/soat?${q}`).then(setData).catch((e) => setError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, buscar, compKey, conKey, orgKey, provKey, solicitadoDesde, solicitadoHasta, pagadoDesde, pagadoHasta, creadoDesde, creadoHasta, soloEstancado, gestionSel, vigenciaSel, prendaSel, page, recarga, propietarioVisible]);

  useEffect(() => {
    if (vistaIncompletas && funciones !== null && !conIncompletas) setEstado('todos');
  }, [vistaIncompletas, funciones, conIncompletas]);

  useEffect(() => {
    api.get<FacetasSoat>('/flito/soat/facetas')
      .then((f) => { setFacetas(f); setErrorFacetas(false); })
      .catch(() => { setFacetas(null); setErrorFacetas(true); });
  }, [reintentoFacetas]);

  // Llegada desde el modal del AC4 con «Ver la solicitud» (HU 11914). El uuid viaja en el ESTADO de
  // navegación y NO en la URL: el detalle de esta cola es un modal y no tiene dirección propia, y
  // meter identificadores en el query sería el primer paso para meter también la placa. Si esa fila
  // no está en la página cargada no se abre nada y el Cliente aterriza en su cola, que es un destino
  // correcto; lo que no puede pasar es que se pierda el intento en silencio con un error.
  useEffect(() => {
    const pedido = (estadoNavegacion as { verSoatId?: string } | null)?.verSoatId;
    if (pedido) setDetalleId(pedido);
  }, [estadoNavegacion]);

  /**
   * Lo que el export tiene que entregar: **los mismos filtros que la consulta de arriba, sin la
   * página**. Se arma del mismo estado, así que no hay forma de que la tabla y el archivo se
   * separen; lo único que aquí no aparece —y no puede aparecer— es `page`.
   *
   * Todo va en el CUERPO del POST, incluido `buscar`: el placeholder de esta cola ofrece buscar por
   * comprador, así que ese campo lleva nombre y documento de una persona (AGENTS.md §14). En la
   * query acabaría en el historial del navegador, en el `Referer` y en el access log del proxy.
   */
  /**
   * `companias` va como NÚMEROS y no como el texto del multiselect, y no es cosmética: el esquema
   * del endpoint es `z.array(z.number())` y además `.strict()`, así que `["1"]` es un 400 —no un
   * filtro ignorado—. El control guarda `String(c.id)` porque un `<input>` no tiene enteros; la
   * conversión se hace aquí, en el único sitio donde se sabe qué espera el otro lado. En la QUERY de
   * la cola no hace falta: allí todo es texto.
   */
  // Bug 12642: la casilla del Excel ampliado. Estado de la PÁGINA y no del hook, porque es parte
  // del cuerpo que se manda, igual que cualquier otro filtro. La función es aparte de la del
  // export: quien puede descargar el archivo del gestor no necesariamente puede ver el pago.
  const puedeExportarPago = hasFuncion('soat.excel.exportar_pago');
  // HU 13452: «Incluir datos de pago y trazabilidad» es de uso interno («Solo para Operaciones»): con
  // enlace no se ofrece aunque el rol tenga la función marcada.
  const ofrecerExportarPago = puedeExportarPago && sinEnlace;
  const [incluirPago, setIncluirPago] = useState(false);
  const filtrosExport: FiltrosExportCola = {
    ...(estado !== 'todos' && !vistaIncompletas ? { estados: [estado] } : {}),
    ...(buscar.trim() ? { buscar: buscar.trim() } : {}),
    ...(companiasSel.length ? { companias: companiasSel.map(Number) } : {}),
    // Épica 14821: mismos filtros de concesión que la cola, en el cuerpo del POST (ids y booleano).
    ...parametrosConcesionCuerpo(concesionesSel),
    // Sin `propietario`: la vista de columnas (ADR-0045) solo decide qué muestra la tabla; el Excel
    // lleva siempre los datos del titular y el servidor registra esa lectura PII por su cuenta.
    ...(organismosSel.length ? { organismos: organismosSel } : {}),
    ...(proveedoresSel.length ? { proveedores: proveedoresSel } : {}),
    ...(gestionSel ? { gestion: gestionSel } : {}),
    ...(solicitadoDesde ? { solicitadoDesde } : {}),
    ...(solicitadoHasta ? { solicitadoHasta } : {}),
    ...(pagadoDesde ? { pagadoDesde } : {}),
    ...(pagadoHasta ? { pagadoHasta } : {}),
    ...(creadoDesde ? { creadoDesde } : {}),
    ...(creadoHasta ? { creadoHasta } : {}),
    ...(soloEstancado ? { estancado: true } : {}),
    // El `.xlsx` no gana columnas en esta HU, pero SÍ tiene que traer las mismas filas: el archivo
    // es «lo que estoy viendo», que es el contrato escrito de esta función.
    ...(vigenciaSel ? { vigencia: vigenciaSel } : {}),
    ...(prendaSel ? { prenda: prendaSel } : {}),
    // Bug 12642: la clave viaja SOLO marcada —y solo si se tiene la función, que es lo que pinta la
    // casilla—: ausente, el cuerpo es el mismo de siempre. Sin la función no hay forma de marcarla.
    ...(ofrecerExportarPago && incluirPago ? { incluirPago: true } : {}),
  };
  // El hook se llama SIEMPRE (regla de los hooks); quien decide si la acción existe es el render.
  const exportacion = useExportCola(COLA_SOAT, filtrosExport);
  // Quién puede exportar: la MISMA guarda de la carga masiva, sin predicado nuevo. Deja fuera al
  // auditor (AC6) y al cliente, que además tendría otro archivo —el backend le recorta de cada fila
  // el proveedor, quién despachó y lo que FLITO pagó—: eso sería otra HU, no una condición más.
  // En «Por validar»/«Descartadas» no se pinta: el Excel es de SOAT y no cambia (HU 12997), así
  // que ahí no sería «lo que estoy viendo».
  // HU 12872 (AC3): cada botón por la función de SU endpoint (`POST /export` exige
  // `soat.excel.exportar`; `POST /facturas`, `soat.masiva.cargar`), no por el «modo» de la pantalla.
  const puedeExportar = hasFuncion('soat.excel.exportar') && !vistaIncompletas;
  const puedeCargaMasiva = hasFuncion('soat.masiva.cargar');
  // Quién DESCARGA SOPORTES: la función que exige el POST del ZIP (HU 12815), no el rol. La casilla
  // sirve también para «Enviar al gestor»: sin ninguna de las dos, no hay columna (AC7).
  const puedeDescargar = hasFuncion('soat.soportes.descargar');
  const conCasillas = puedeDescargar || esOperaciones;
  // Descarga INDIVIDUAL (HU 12816): un solo hook para la fila y el detalle, mismo candado y toast.
  const descargaComprobante = useDescargaComprobante();
  // El hook se llama SIEMPRE (regla de los hooks); quien decide si la acción existe es el render.
  const descargaZip = useDescargaZip(ZIP_SOAT);

  const filas = useMemo(() => (vistaIncompletas ? [] : data?.items ?? []), [data, vistaIncompletas]);
  // Lo que pinta la tabla: la página de la cola o, en las pastillas nuevas, la de las incompletas.
  const pagina = vistaIncompletas
    ? { total: incompletas.resp?.total ?? 0, page, pageSize: 25 }
    : data;
  const totalPaginas = pagina ? Math.max(1, Math.ceil(pagina.total / pagina.pageSize)) : 1;
  // Los cuatro estados de la vista (AC8). La cola y la cabeza de incompletas cuentan juntas en
  // «Todos»: el esqueleto se va cuando llegaron las dos, y cualquiera que falle da la tarjeta.
  const errorVista = vistaIncompletas ? incompletas.error : !!error || incompletas.error;
  const lista = (vistaIncompletas || !!data) && (!incActivo || !!incompletas.resp);
  const hayFilas = filas.length + incFilas.length > 0;
  // Qué filas se pueden MARCAR: **todas las visibles** (HU 11910, AC1). Antes eran solo las Pendiente,
  // porque la casilla existía para una sola acción; ahora existe también para llevarse los soportes, y
  // un Pagado es justo la fila que tiene la evidencia que alguien va a buscar.
  //
  // Bug #15126: tras recargar la cola, las filas marcadas que reaparecen se refrescan (un SOAT marcado
  // como Pendiente pudo pasar a Solicitado) para que la barra decida con el estado vigente.
  const { reconciliar } = seleccion;
  useEffect(() => { reconciliar(filas); }, [filas, reconciliar]);
  /**
   * Qué filas del marcado se pueden ENVIAR. **Es lo que viaja en el cuerpo del POST**, y por eso se
   * deriva aquí y no dentro de la barra: abrir la casilla sin acotar el envío convertiría «marqué 40
   * y pulsé enviar» en «el servidor envió 6 y no dijo nada de las otras 34». El servidor ya filtra
   * por estado dentro del `SELECT … FOR UPDATE` —no hay agujero de autorización—; lo que se evita
   * aquí es el descarte SILENCIOSO disfrazado de éxito.
   *
   * Bug #15126: sale de la SELECCIÓN (`seleccion.filas`, con las de otras páginas), no de la página
   * visible: marcar en la página 1 y pasar a la 2 no puede dejar la barra ciega a lo marcado antes.
   */
  const enviables = useMemo(
    () => seleccion.filas.filter((f) => f.estado === EstadoSoat.PENDIENTE),
    [seleccion.filas],
  );
  /** Las marcadas PAGADAS: las únicas con comprobante (RN-03), y lo único que viaja en el ZIP. */
  const descargables = useMemo(
    () => seleccion.filas.filter((f) => f.estado === EstadoSoat.PAGADO).map((f) => f.id),
    [seleccion.filas],
  );
  const detalle = filas.find((f) => f.id === detalleId) ?? null;
  const refrescar = () => setRecarga((n) => n + 1);

  // Reintento de la consulta al RUNT (HU 12998, UX §3.3). Al terminar desde la fila, el foco vuelve
  // a «Ver» de esa fila cuando la cola ya se releyó, o a las pastillas si la fila salió de la vista.
  const { enVuelo, reintentar } = useReintentoRunt({ esCliente, onResuelto: refrescar });
  const focoTrasReintento = useRef<{ id: string; previo: unknown } | null>(null);
  const [focoTick, setFocoTick] = useState(0);
  const reintentarDesdeFila = async (f: SolicitudIncompletaFila) => {
    const previo = incompletas.resp;
    const r = await reintentar(f, 'fila');
    // Sin cambios (fallo) no hay relectura que esperar: `previo = null` enfoca ya.
    focoTrasReintento.current = { id: f.id, previo: r.resultado === 'fallo' ? null : previo };
    setFocoTick((n) => n + 1);
  };
  useEffect(() => {
    const f = focoTrasReintento.current;
    if (!f) return;
    const resp = incompletas.resp;
    if (incActivo && (!resp || resp === f.previo)) return;
    focoTrasReintento.current = null;
    requestAnimationFrame(() => {
      const ver = document.querySelector<HTMLElement>(`[data-ver-incompleta="${CSS.escape(f.id)}"]`);
      (ver ?? refPills.current)?.focus();
    });
  }, [incompletas.resp, focoTick, incActivo]);
  const consultandoDesdeFila = Object.values(enVuelo).includes('fila') && !detalleIncompleta;

  // Acciones de la cabecera: la carga masiva (primaria del día) y, solo cliente, «Solicitar SOAT».
  const primariaCabecera = (
    <>
      {/* HU 12872 (AC3): la carga masiva por la función de SU endpoint (POST /facturas). */}
      {puedeCargaMasiva && (
        <GradientButton className={ACCION_CABECERA} onClick={() => setCargaMasiva(true)}>
          <Icono nombre="nube-subir" size={16} className="shrink-0" />
          Cargar comprobantes de SOAT (masivo)
        </GradientButton>
      )}
      {/* La ÚNICA acción primaria que el Cliente tiene en todo el producto (HU 11914): un `<Link>` con
          aspecto de botón (puede abrirse en otra pestaña) y no se pinta si la compañía no tiene el canal. */}
      {esCliente && puedeSolicitar && (
        <Link to="/flito/soat/solicitud" className={claseBoton('primary', 'md', ACCION_CABECERA)}>
          <Icono nombre="mas" size={16} className="shrink-0" />
          Solicitar SOAT
        </Link>
      )}
    </>
  );

  return (
    <div className="space-y-4">
      {sinFuncionesPantalla ? (
        <>
          <PageHeaderCard title="SOAT" icono={ICONO_SOAT} miga={MIGA_SOAT} />
          <FlitCard>
            <p className="flex items-start gap-2 text-sm text-[color:var(--color-text-primary)]">
              <Icono nombre="candado" size={18} className="mt-0.5 shrink-0 text-[color:var(--color-text-tertiary)]" />
              Su usuario no tiene ninguna función habilitada en esta pantalla. Si cree que debería operar aquí, pida a un administrador que revise el cuadro de su rol.
            </p>
          </FlitCard>
        </>
      ) : (
      <>
      <PageHeaderCard
        title="SOAT"
        icono={ICONO_SOAT}
        miga={MIGA_SOAT}
        // El subtítulo de siempre es vocabulario de Operaciones y le habla al Cliente de un proceso que
        // él no ejecuta: se ramifica para él. El de Operaciones perdió en la HU 12819 la regla de
        // negocio (RN-01/RN-03), que no es un título: dice qué es la cola, no cómo se valida.
        subtitle={esCliente
          ? 'Sus solicitudes de SOAT y las pólizas de su compañía.'
          : 'Cola de adquisición del SOAT: de Pendiente a Pagado.'}
        actions={(
          // Primaria y secundaria en UNA fila alineada a la derecha (sm+); la nota y la casilla del export van
          // debajo de su botón. Bajo sm, todo apilado a ancho completo.
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-start sm:justify-end">
            {puedeExportar ? (
              <BotonExportarCola
                antes={primariaCabecera}
                ocupado={exportacion.ocupado}
                onExportar={exportacion.exportar}
                incluirPago={ofrecerExportarPago ? { marcado: incluirPago, onCambio: setIncluirPago } : undefined}
              />
            ) : primariaCabecera}
          </div>
        )}
      />

      {/* Épica #14707 (UX §5): retiros de SOAT que este usuario solicitó; el Cliente lo lee en usted. */}
      <AvisosUsuario concepto="soat" usted={esCliente} recarga={recarga} />

      {/* La banda se monta solo donde se monta el botón: un `role="alert"` colgado en la pantalla
          del auditor no puede dispararse, pero sí sale en el árbol de accesibilidad. */}
      {puedeExportar && (
        <AvisoExportCola
          cola={COLA_SOAT}
          ocupado={exportacion.ocupado}
          aviso={exportacion.aviso}
          onReintentar={exportacion.exportar}
          onDescartar={exportacion.descartar}
        />
      )}

      {/* AC5 — tarjeta NEUTRA, no una banda de error: que la compañía no tenga el canal no es un
          fallo del usuario ni del sistema, es una opción comercial de su empresa. La cola de abajo
          sigue funcionando igual. */}
      {esCliente && !puedeSolicitar && <TarjetaCanalDeshabilitado />}

      {errorFacetas && <AvisoConcesiones onReintentar={() => setReintentoFacetas((n) => n + 1)} />}
      <AvisoVistasColumnas vc={vc} />
      <BarraFiltrosSoat refPills={refPills} esGestor={esGestor} esCliente={esCliente}
        herramientas={<PanelColumnas vc={vc} esAdmin={hasFuncion('soat.vistas_columnas.administrar')} />}
        estadosDisponibles={estadosDisponibles} estado={estado} setEstado={elegirPastilla} conIncompletas={conIncompletas}
        texto={texto} setTexto={setTexto} facetas={facetas}
        companiasSel={companiasSel} setCompaniasSel={setCompaniasSel}
        concesionesSel={concesionesSel} setConcesionesSel={setConcesionesSel}
        organismosSel={organismosSel} setOrganismosSel={setOrganismosSel}
        proveedoresSel={proveedoresSel} setProveedoresSel={setProveedoresSel}
        gestionSel={gestionSel} setGestionSel={setGestionSel}
        vigenciaSel={vigenciaSel} setVigenciaSel={setVigenciaSel}
        presets={PRESETS} preset={presetVigente} onAplicarPreset={aplicarPreset}
        creadoDesde={creadoDesde} creadoHasta={creadoHasta}
        setCreado={(d, h) => { setCreadoDesde(d); setCreadoHasta(h); }}
        solicitadoDesde={solicitadoDesde} solicitadoHasta={solicitadoHasta}
        setSolicitado={(d, h) => { setSolicitadoDesde(d); setSolicitadoHasta(h); }}
        pagadoDesde={pagadoDesde} pagadoHasta={pagadoHasta}
        setPagado={(d, h) => { setPagadoDesde(d); setPagadoHasta(h); }}
        soloEstancado={soloEstancado} setSoloEstancado={setSoloEstancado}
        hayFiltros={hayFiltros} limpiarFiltros={limpiarFiltros}
        prendaSel={prendaSel} setPrendaSel={setPrendaSel} />

      {/* Estado 2 de los cuatro. Hasta la HU 11914 la banda no traía salida: el único camino era
          recargar la página, y para un rol EXTERNO eso es un callejón. El botón reusa el `refrescar`
          que ya existía y no inventa nada. */}
      {/* HU 12819: solo errores de CARGA de la cola (el envío ya no llega aquí: es un toast) y con
          copy propio — nunca el mensaje crudo del API. */}
      {errorVista && (
        // Aviso de página del kit (`.kit-alerta`, tono danger). El `role="alert"` sigue solo en el texto:
        // el botón de reintento no es parte de lo que se anuncia.
        <div className="kit-alerta" data-tono="danger" data-kit="alerta">
          <img src="/kit/aviso-error.svg" alt="" aria-hidden="true" className="kit-alerta__icono" />
            <div className="min-w-0 flex-1 space-y-3">
              <div role="alert" className="space-y-1 text-sm">
                <p className="text-[color:var(--kit-rojo-texto)]">
                  {esCliente ? 'No pudimos cargar sus solicitudes.' : 'No se pudo cargar la cola de SOAT. Revisa tu conexión e intenta de nuevo.'}
                </p>
                {esCliente && <p className="text-[color:var(--color-text-secondary)]">Intente de nuevo en un momento.</p>}
              </div>
              <GradientButton variant="secondary" size="sm" onClick={refrescar}>
                <Icono nombre="reintento" size={16} className="shrink-0" />
                Reintentar
              </GradientButton>
            </div>
        </div>
      )}

      {/* Estado 1 — cargando. Antes la pantalla se veía vacía un instante y el vacío decía «no hay
          SOAT», que es una afirmación distinta de «todavía no sé». El esqueleto ya trae
          `role="status"` y `aria-busy`. */}
      {!lista && !errorVista && <PageContentSkeleton />}

      {/* Fuera de la barra a propósito: la descarga NO limpia la selección, pero si el usuario la
          limpia el aviso tiene que seguir en pantalla. Se monta donde se monta el botón. */}
      {puedeDescargar && (
        <AvisoSoportesZip
          ocupado={descargaZip.ocupado}
          marcadas={descargaZip.marcadas}
          aviso={descargaZip.aviso}
          onReintentar={descargaZip.reintentar}
          onDescartar={descargaZip.descartar}
        />
      )}

      {/* La barra de la selección va JUSTO encima de la tabla y pegada arriba mientras se marcan
          filas (HU 12819, §6): antes quedaba sobre el aviso ZIP, lejos de las casillas, y en una
          tabla larga sus acciones se iban de la vista. El `top` salta la barra superior del shell,
          que también es pegajosa: con `top-2` quedaría debajo de ella. */}
      {conCasillas && seleccion.size > 0 && (
        <div className="sticky top-[calc(var(--kit-alto-barra)+0.5rem)] z-20">
          <BarraEnvioSoat marcadas={seleccion.size} enviables={enviables.map((f) => f.id)} descargables={descargables}
            puedeEnviar={puedeEnviarProveedor} puedeDescargar={puedeDescargar} proveedores={proveedores} zip={descargaZip}
            fueraDePagina={seleccion.fueraDePagina(filas)} excedido={seleccion.excedido} limite={seleccion.limite}
            onQuitar={seleccion.limpiar}
            onEnviado={(n, aOperaciones) => {
              toastOk(`${n} SOAT enviados ${aOperaciones ? 'a Operaciones' : 'al gestor'}.`);
              seleccion.limpiar(); refrescar();
            }}
            // El error NO toca el estado de la página: la selección se conserva para reintentar.
            // Épica #14707 §6: 409 de trámite no vigente → copy propio y la cola se refresca (sin reintento).
            onError={(texto, e) => {
              if (!esTramiteNoVigente(e)) { toastError(texto); return; }
              toastError(copyColaNoVigente('soat', enviables.length)); seleccion.limpiar(); refrescar();
            }} />
        </div>
      )}

      {lista && !errorVista && !hayFilas && (
          <FlitEmpty>
            {concesionesSel.length > 0
              ? <VacioConcesion seleccion={concesionesSel} opciones={opcionesConcesion(facetas?.concesiones ?? [])} onLimpiar={limpiarFiltros} />
              : hayFiltros || texto.trim()
              ? (prendaSel ? COPY_VACIO_PRENDA : 'Ningún SOAT coincide con los filtros.')
              : vistaIncompletas ? VACIO_INCOMPLETAS[estado]
              // El vacío sin filtros se ramifica por rol (HU 11914). El texto de Operaciones manda
              // a «Sincroniza desde el Tablero», un sitio al que la HU 11913 le quitó el acceso al
              // Cliente a propósito: era la PRIMERA frase que leía el primer usuario del rol nuevo y
              // le mandaba a una pantalla que para él no existe. El de Operaciones no se toca.
              : esCliente
                ? (
                  <>
                    <p>Todavía no hay ningún SOAT de su compañía en FLITO.</p>
                    {puedeSolicitar && (
                      <p className="mt-2">
                        Solicite el primero con el VIN del vehículo, o con la placa si es una renovación.
                        {/* Secundario desde la HU 12819: la primaria ya está en la cabecera. */}
                        <span className="mt-3 block">
                          <Link to="/flito/soat/solicitud" className={claseBoton('secondary')}>
                            <Icono nombre="mas" size={16} className="shrink-0" />
                            Solicitar SOAT
                          </Link>
                        </span>
                      </p>
                    )}
                  </>
                )
                // HU 12819: el gestor no sincroniza el Tablero (no es suyo) y el auditor no trae nada.
                // HU 13452: con enlace el vacío dice de quién son los SOAT, sin mandar a sincronizar.
                : vacioConEnlace('SOAT', tipoEnlace) ?? (esGestor
                  ? 'No tienes SOAT en esta vista. Aparecerán aquí cuando Operaciones te los envíe.'
                  : soloLectura
                    ? 'No hay SOAT en esta vista. Prueba con otro estado en las pastillas de arriba.'
                    : 'No hay SOAT en esta vista. Sincroniza desde el Tablero para traer trámites nuevos.')}
            {(hayFiltros || texto.trim()) && (
              <p className="mt-1">{esCliente || conEnlace(tipoEnlace) ? 'Quite algún filtro o use «Limpiar filtros».' : 'Quita algún filtro o usa «Limpiar filtros».'}</p>
            )}
          </FlitEmpty>
      )}

      {lista && !errorVista && pagina && hayFilas && (
        <TablaColaSoat data={pagina} filas={filas} totalPaginas={totalPaginas}
          onPrev={() => setPage((p) => Math.max(1, p - 1))} onNext={() => setPage((p) => p + 1)}
          conCasillas={conCasillas && !vistaIncompletas} seleccion={seleccion} esCliente={esCliente}
          conCompania={!esCliente || (facetas?.companias.length ?? 0) > 1}
          ver={vc.ver}
          puedeDescargar={puedeDescargar} descargaComprobante={descargaComprobante} onVer={setDetalleId}
          sustantivo={vistaIncompletas ? 'solicitudes' : 'SOAT'} sustantivoSingular={vistaIncompletas ? 'solicitud' : 'SOAT'}
          incompletas={incFilas} puedeVerIncompleta={puedeVerIncompleta} onVerIncompleta={setDetalleIncompleta}
          puedeReintentarIncompleta={puedeReintentar} puedeCompletarIncompleta={puedeCompletar} incompletasEnVuelo={enVuelo}
          onReintentarIncompleta={(f) => { void reintentarDesdeFila(f); }} />
      )}

      {/* Un único anuncio de la consulta en vuelo desde la fila (AC8); el detalle tiene el suyo. */}
      {conIncompletas && <p role="status" className="sr-only">{consultandoDesdeFila ? 'Consultando el RUNT…' : ''}</p>}

      {detalleIncompleta && (
        <DetalleIncompletaSoat fila={detalleIncompleta} restoreFocusRef={refPills} onClose={() => setDetalleIncompleta(null)}
          puedeReintentar={puedeReintentar} puedeCompletar={puedeCompletar} onCompletada={() => { setDetalleIncompleta(null); refrescar(); }} consultando={detalleIncompleta.id in enVuelo}
          onReintentar={(f) => reintentar(f, 'detalle')} />
      )}

      {detalle && (
        <DetalleSoat soat={detalle} puede={puedeDetalle} soloLectura={soloLectura && !Object.values(puedeDetalle).some(Boolean)}
          esCliente={esCliente} restoreFocusRef={refPills}
          descarga={puedeDescargar ? descargaComprobante : null}
          proveedores={proveedores} onClose={() => setDetalleId(null)}
          onCambio={() => { setDetalleId(null); refrescar(); }} onRefrescar={refrescar} />
      )}

      {cargaMasiva && (
        <CargaMasiva onClose={() => setCargaMasiva(false)} onListo={() => { setCargaMasiva(false); refrescar(); }} />
      )}
      </>
      )}
    </div>
  );
}
