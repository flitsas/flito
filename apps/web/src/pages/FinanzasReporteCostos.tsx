// Finanzas — Reporte de costos. Lo que se COBRA al cliente y, aparte, el COSTO DE PROVEEDOR (lo que
// FLITO le paga, ADR-0041 §13), trámite por trámite. Rediseño «Esencial + desglose», Épica #13763:
// spec `docs/ux/flito-reporte-costos-rediseno.md`. Rol `financiera` (+ admin/auditor, este último
// en solo lectura).
//
// Desde la HU #12434 la página es el ORQUESTADOR: guarda el estado, dispara las cargas y reparte
// entre la tarjeta de filtros, la tabla en secciones, la vista consolidada y los diálogos. Lo que
// se pinta vive en `components/finanzas/`.

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { hasPage } from '../lib/permissions';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import GradientButton from '../components/flit/GradientButton';
import VisorSoportes from '../components/flit/VisorSoportes';
import PanelServiciosAdicionales from '../components/finanzas/PanelServiciosAdicionales';
import PanelViajesLogistica from '../components/finanzas/PanelViajesLogistica';
import DialogoAceptarDiferencia from '../components/finanzas/DialogoAceptarDiferencia';
import ContadoresFacturacion from '../components/finanzas/ContadoresFacturacion';
import DetalleFacturacion from '../components/finanzas/DetalleFacturacion';
import TarjetaEnvioFacturacion from '../components/finanzas/TarjetaEnvioFacturacion';
import AccionEnviarFactura from '../components/finanzas/AccionEnviarFactura';
import DialogoEnvioFacturacion, { type TramiteDelEnvio } from '../components/finanzas/DialogoEnvioFacturacion';
import { useElegibilidadFacturacion } from '../components/finanzas/useElegibilidadFacturacion';
import { useTotalesReporteCostos, type EstadoTotales } from '../components/finanzas/useTotalesReporteCostos';
import FiltrosReporteCostos, { ROTULO_COSTO_SIN_CONFIGURAR } from '../components/finanzas/FiltrosReporteCostos';
import TablaReporteCostos from '../components/finanzas/TablaReporteCostos';
import ConsolidadoReporteCostos from '../components/finanzas/ConsolidadoReporteCostos';
import { periodoDe, textoPeriodo } from '../components/finanzas/SelectorPeriodo';
import { opcionesConcesion } from '../components/flito/concesionFiltro';
import { AvisoConcesiones, VacioConcesion } from '../components/flito/concesionAvisos';
import { cuerpoDeExport, paramsDeCriterios, useExportReporteCostos, type VistaExport } from '../components/finanzas/ExportarReporteCostos';
import { AvisoVisible } from '../components/flito/ExportarCola';
import type { FacturacionTramite, ResumenFacturacion } from '../components/finanzas/tiposFacturacion';
import {
  faltantes,
  type ConsolidadoReporte, type Facetas, type Fila, type FiltrosDetalle, type Reporte,
} from '../components/finanzas/tiposReporteCostos';
import {
  type MotivoElegibilidad, type SiigoEnvioTramite, type SiigoEstadoReporte, type SiigoResumenEnvio,
} from '@operaciones/shared-types';
import { VACIO_CON_DIFERENCIAS } from '../lib/diferenciaDocumental';
import {
  FlitCard, FlitEmpty, FlitPillGroup, FlitPillButton,
} from '../components/flit/flitPageKit';

type Vista = 'detalle' | 'consolidado';

/**
 * El punto de partida de la pantalla (CF-05, Épica 14821): sin estado ni periodo elegidos. «Limpiar
 * filtros» vuelve AQUÍ, y `hayFiltros` se mide contra esto.
 */
function filtrosIniciales(): FiltrosDetalle {
  // CF-05: sin estado ni periodo elegidos al entrar. «Limpiar filtros» deja la pantalla aquí.
  return {
    buscar: '', empresa: '', concesiones: [], tipo: '', etapa: '', desde: '', hasta: '',
    aprobadoDesde: '', aprobadoHasta: '',
    estados: [], organismos: [], docCompleta: false, conDiferencias: false,
    costoProveedorSinConfigurar: false, tipoPeriodo: 'mes',
  };
}

const claveDe = (f: FiltrosDetalle) => [
  f.buscar, f.empresa, f.concesiones.join(','), f.tipo, f.etapa, f.desde, f.hasta, f.aprobadoDesde, f.aprobadoHasta,
  f.estados.join(','), f.organismos.join(','), f.docCompleta, f.conDiferencias, f.costoProveedorSinConfigurar, f.tipoPeriodo,
].join('|');

export default function FinanzasReporteCostos() {
  const { user, hasFuncion } = useAuth();
  // HU #12170: botones por función del catálogo (`/permisos/mios`), no por rol literal.
  const puedeLiquidar = hasFuncion('liquidacion.liquidacion.liquidar');
  const puedeReversar = hasFuncion('liquidacion.liquidacion.reversar');
  // Emisión FE: Feature #12072 no absorbe Siigo; el proxy en el catálogo FLITO es facturar.
  const puedeEmitir = hasFuncion('liquidacion.liquidacion.facturar');
  const puedeReactivar = hasFuncion('liquidacion.liquidacion.facturar');
  // Servicios adicionales del trámite (HU #12548, Feature #12544). Las TRES funciones las sembró la
  // 0193: `…ver` a admin, financiera Y auditor —que mira el panel en solo lectura—; `…asignar` y
  // `…quitar` solo a admin y financiera. Nunca por nombre de rol: los permisos no viajan en el JWT.
  const puedeVerServicios = hasFuncion('finanzas.servicios_adicionales.ver');
  const puedeAsignarServicios = hasFuncion('finanzas.servicios_adicionales.asignar');
  const puedeQuitarServicios = hasFuncion('finanzas.servicios_adicionales.quitar');
  // «Aceptar diferencia» (HU #12655): la 0202 la sembró a admin y financiera. Sin ella el chip de la
  // celda queda informativo y el botón de la fila no se pinta.
  const puedeAceptarDiferencia = hasFuncion('comprobantes.diferencia.aceptar');

  const [data, setData] = useState<Reporte | null>(null);
  const [facetas, setFacetas] = useState<Facetas | null>(null);
  const [errorFacetas, setErrorFacetas] = useState(false);
  const [reintentoFacetas, setReintentoFacetas] = useState(0);
  const [facetasCargando, setFacetasCargando] = useState(true);
  /** Error de una ACCIÓN (liquidar, facturar, reversar): aviso de página con la tinta de atención del kit, sin rojo (Épica #13763). */
  const [error, setError] = useState<string | null>(null);
  /** Error de la CARGA del reporte: aviso sin rojo en la tarjeta de la tabla, con Reintentar. */
  const [errorCarga, setErrorCarga] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [enProceso, setEnProceso] = useState(false);
  const [soportesDe, setSoportesDe] = useState<Fila | null>(null);
  /** La fila cuyo panel de servicios adicionales está abierto (HU #12548). Gemelo de `soportesDe`. */
  const [serviciosDe, setServiciosDe] = useState<Fila | null>(null);
  /** El panel de viajes de logística (HU #12628), gemelo de `serviciosDe`. */
  const [viajesDe, setViajesDe] = useState<Fila | null>(null);
  /** La fila cuyo modal «Aceptar diferencia» está abierto (HU #12655). */
  const [diferenciaDe, setDiferenciaDe] = useState<Fila | null>(null);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());

  // Facturación electrónica (HU #11337). Se carga aparte del reporte a propósito: si un fallo del
  // módulo de Siigo tumbara la carga del reporte, quien viene a conciliar costos se quedaría sin la
  // pantalla entera por algo que no necesitaba para conciliar.
  const [resumenFe, setResumenFe] = useState<ResumenFacturacion | null>(null);
  const [feCargando, setFeCargando] = useState(true);
  const [feError, setFeError] = useState<string | null>(null);
  const [fichasFe, setFichasFe] = useState<Map<string, FacturacionTramite>>(new Map());
  const [estadoFe, setEstadoFe] = useState<SiigoEstadoReporte | null>(null);
  /** La fila cuyo detalle está abierto (HU #11331). La ficha la pide él. */
  const [detalleDe, setDetalleDe] = useState<Fila | null>(null);

  // Envío a facturación electrónica (HU #11329).
  const [envio, setEnvio] = useState<{
    tramites: TramiteDelEnvio[]; excluidos: (TramiteDelEnvio & { motivos: MotivoElegibilidad[] })[];
  } | null>(null);
  /**
   * El parche local del AC5: en cuanto llega el 202, las filas encoladas se pintan «En cola» sin
   * recargar. Se vacía cuando llegan datos nuevos, que son los que mandan.
   */
  const [parcheFe, setParcheFe] = useState<Map<string, SiigoEstadoReporte>>(new Map());
  /** Lo que salva a quien cerró el diálogo sin leerlo; también anuncia el cambio de vista. */
  const [anuncio, setAnuncio] = useState('');
  const tarjetaEnvioRef = useRef<HTMLHeadingElement>(null);
  /**
   * Respaldo de foco del panel de servicios: `useFocusTrap` devuelve el foco al botón «Servicios»
   * de la fila, pero si un refresco sacó esa fila de la página `.focus()` sobre un nodo desmontado
   * es un no-op y el foco se queda en `<body>`. El encabezado de la pantalla es el rescate.
   */
  const tituloRef = useRef<HTMLHeadingElement>(null);

  // La vista va en la URL (`?vista=consolidado`) para que un enlace del cierre de mes abra donde
  // toca. Sin página ni permiso nuevos: es la misma pantalla plegada. «Con diferencias» también
  // (`?conDiferencias=si`, HU #12655 AC4): un enlace a «lo que queda por aceptar» abre con la
  // casilla puesta. Es un booleano: ningún id en la URL.
  const [searchParams, setSearchParams] = useSearchParams();
  const [filtros, setFiltros] = useState<FiltrosDetalle>(() => ({
    ...filtrosIniciales(), conDiferencias: searchParams.get('conDiferencias') === 'si',
  }));
  const [page, setPage] = useState(1);
  const claveFiltros = claveDe(filtros);
  const cambiarFiltros = (parche: Partial<FiltrosDetalle>) => setFiltros((f) => ({ ...f, ...parche }));
  useEffect(() => {
    if ((searchParams.get('conDiferencias') === 'si') === filtros.conDiferencias) return;
    setSearchParams((p) => {
      const n = new URLSearchParams(p);
      if (filtros.conDiferencias) n.set('conDiferencias', 'si'); else n.delete('conDiferencias');
      return n;
    }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtros.conDiferencias]);
  const vista: Vista = searchParams.get('vista') === 'consolidado' ? 'consolidado' : 'detalle';
  const cambiarVista = (v: Vista) => {
    if (v === vista) return;
    setSearchParams((p) => {
      const n = new URLSearchParams(p);
      if (v === 'consolidado') n.set('vista', 'consolidado'); else n.delete('vista');
      return n;
    }, { replace: true });
    setAnuncio(v === 'consolidado' ? 'Vista consolidada' : 'Vista de detalle');
  };

  // Consolidado (HU #12433). Se carga SOLO al conmutar a él, con los mismos params del detalle.
  const [consolidado, setConsolidado] = useState<ConsolidadoReporte | null>(null);
  const [consolidadoCargando, setConsolidadoCargando] = useState(false);
  const [consolidadoError, setConsolidadoError] = useState<string | null>(null);
  const [recargaConsolidado, setRecargaConsolidado] = useState(0);

  // Un solo constructor de criterios (HU #12532, D-04): el objeto es lo que viaja en el cuerpo del
  // export y `params()` es ese mismo objeto vertido a la query de los GET. Que la tabla y el archivo
  // digan lo mismo depende de que no haya un segundo sitio donde se decida qué filtro viaja.
  const criterios = (vista: VistaExport = 'detalle') => ({
    ...cuerpoDeExport(filtros, estadoFe),
    // El eje del consolidado. Solo él lo manda: el esquema del export del detalle es `.strict()`.
    ...(vista === 'consolidado' ? { periodo: filtros.tipoPeriodo } : {}),
  });
  const params = () => paramsDeCriterios(criterios());

  const limpiarFiltros = () => {
    setFiltros(filtrosIniciales());
    setEstadoFe(null);
  };

  const hayFiltros = estadoFe !== null || claveFiltros !== claveDe(filtrosIniciales());

  useEffect(() => { setPage(1); setSeleccion(new Set()); }, [claveFiltros, estadoFe]);

  useEffect(() => {
    setErrorCarga(false);
    setCargando(true);
    const p = params();
    p.set('page', String(page));
    // Los agregados van aparte (`useTotalesReporteCostos`): la página no espera por ellos.
    p.set('sinTotales', '1');
    let vigente = true;
    api.get<Reporte>(`/finanzas/reporte-costos?${p.toString()}`)
      // El parche local se descarta con los datos nuevos: mandan los del servidor.
      .then((r) => { if (vigente) { setData(r); setParcheFe(new Map()); } })
      // Nunca el error crudo del API: la tarjeta dice qué pasó y ofrece reintentar.
      .catch(() => { if (vigente) setErrorCarga(true); })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveFiltros, estadoFe, page, recarga]);

  // Los contadores. Mismo filtro que la tabla salvo el propio estado, que lo excluye el servidor.
  useEffect(() => {
    setFeCargando(true);
    setFeError(null);
    api.get<ResumenFacturacion>(`/finanzas/reporte-costos/facturacion-electronica?${params().toString()}`)
      .then(setResumenFe)
      .catch((e) => { setResumenFe(null); setFeError(errorMessage(e)); })
      .finally(() => setFeCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveFiltros, estadoFe, recarga]);

  // El consolidado: los MISMOS `params()` del detalle más el tipo de periodo. Nada de construir una
  // query propia, que es como dos vistas de lo mismo empiezan a decir cosas distintas.
  useEffect(() => {
    if (vista !== 'consolidado') return;
    setConsolidadoCargando(true);
    setConsolidadoError(null);
    api.get<ConsolidadoReporte>(`/finanzas/reporte-costos/consolidado?${paramsDeCriterios(criterios('consolidado')).toString()}`)
      .then(setConsolidado)
      .catch((e) => { setConsolidado(null); setConsolidadoError(errorMessage(e)); })
      .finally(() => setConsolidadoCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista, claveFiltros, estadoFe, recarga, recargaConsolidado]);

  // La ficha de los trámites de ESTA página. Por lote y no una petición por fila.
  useEffect(() => {
    const ids = (data?.items ?? []).map((f) => f.tramiteId);
    if (ids.length === 0) { setFichasFe(new Map()); return; }
    api.get<{ items: FacturacionTramite[] }>(
      `/siigo/facturacion/tramites?${new URLSearchParams({ ids: ids.join(',') }).toString()}`)
      .then((r) => setFichasFe(new Map(r.items.map((i) => [i.tramiteId, i]))))
      // Un fallo aquí NO rompe el reporte y tampoco miente: la columna sigue pintando el estado
      // que trae cada fila; lo único que se pierde es el enriquecido.
      .catch(() => setFichasFe(new Map()));
  }, [data]);

  useEffect(() => {
    setFacetasCargando(true);
    api.get<Facetas>('/finanzas/reporte-costos/facetas')
      .then((f) => { setFacetas(f); setErrorFacetas(false); })
      .catch(() => { setFacetas(null); setErrorFacetas(true); })
      .finally(() => setFacetasCargando(false));
  }, [reintentoFacetas]);

  const filas = data?.items ?? [];
  const refrescar = () => setRecarga((n) => n + 1);

  // El pie de totales: sin `page`, así que paginar no lo repide; cambiar un filtro o recargar sí.
  const pie = useTotalesReporteCostos(params().toString(), recarga);
  // Si el listado ya trajo los agregados (un API que no separa), mandan esos: son de la misma consulta.
  const estadoTotales: EstadoTotales = data?.totales && data.totalesCostosProveedor
    ? { fase: 'lleno', datos: { totales: data.totales, totalesCostosProveedor: data.totalesCostosProveedor } }
    : pie.estado;
  const filasIncompletas = estadoTotales.fase === 'lleno' ? estadoTotales.datos.totales.filasIncompletas : 0;

  /** Solo se puede liquidar lo que no está liquidado y tiene todos sus conceptos resueltos. */
  // Es la misma condición que exige el backend al sellar: si aquí faltara una, el botón se
  // ofrecería activo para fallar al pulsarlo.
  const liquidable = (f: Fila) => !f.sellada && faltantes(f).length === 0;

  // ── Envío a facturación electrónica (HU #11329) ───────────────────────────

  const estadoFeDe = (f: Fila) => parcheFe.get(f.tramiteId) ?? f.estadoFacturacion;
  /**
   * Sobre quién tiene sentido PREGUNTAR. No decide elegibilidad —eso solo lo dice el servidor—:
   * decide el universo al que la acción aplica. `encolado` se descuenta aparte: es el único estado
   * con trabajo en marcha, y ofrecer el botón invitaría a pulsar sobre algo ya en curso (AC6).
   */
  const esCandidato = (f: Fila) => f.estadoLiquidacion === 'facturado' && estadoFeDe(f) !== 'encolado';
  const candidatos = filas.filter(esCandidato);

  // La MISMA clave de invalidación que el reporte: cambiar de filtro, de página o recargar vacía
  // los veredictos guardados.
  const claveVista = [claveFiltros, estadoFe, page, recarga].join('|');
  const elegibilidad = useElegibilidadFacturacion(
    candidatos.map((f) => f.tramiteId), puedeEmitir, claveVista);

  const esElegible = (f: Fila) => elegibilidad.veredictos.get(f.tramiteId)?.elegible === true;
  /** Lo accionable de la página: lo liquidable y lo que puede irse a facturación. */
  const accionable = (f: Fila) => liquidable(f) || (puedeEmitir && esCandidato(f));
  const seleccionados = filas.filter((f) => seleccion.has(f.tramiteId));
  /**
   * Los dos conjuntos son **disjuntos por construcción**: `liquidable` exige `!sellada` y ser
   * candidato exige `estadoLiquidacion === 'facturado'`, que implica `sellada`.
   */
  const liquidablesSel = seleccionados.filter(liquidable);
  const enviablesSel = seleccionados.filter((f) => esCandidato(f) && esElegible(f));
  const enviablesPagina = candidatos.filter(esElegible);
  const conSeleccion = puedeEmitir && enviablesSel.length > 0;
  const soloEnviables = conSeleccion && liquidablesSel.length === 0;

  // A4 — el diálogo agrupa por empresa para preguntar la emisión una vez por cliente.
  const deEnvio = (f: Fila): TramiteDelEnvio => ({
    tramiteId: f.tramiteId,
    idFlit: f.idFlit,
    clienteId: elegibilidad.veredictos.get(f.tramiteId)?.companiaId ?? null,
    empresa: f.empresa,
  });

  /** Abre el diálogo con los elegibles del conjunto y, plegado, el porqué de los que se quedan. */
  const abrirEnvio = (conjunto: Fila[]) => setEnvio({
    tramites: conjunto.filter(esElegible).map(deEnvio),
    excluidos: conjunto.filter((f) => !esElegible(f)).map((f) => ({
      ...deEnvio(f), motivos: elegibilidad.veredictos.get(f.tramiteId)?.motivos ?? [],
    })),
  });

  const marcarEncolados = (items: SiigoEnvioTramite[]) => setParcheFe((m) => {
    const n = new Map(m);
    // `ya_en_cola` también: lo estaban ya, y la fila lo estaba pintando mal.
    for (const i of items) {
      if (i.resultado === 'encolado' || i.resultado === 'reactivado' || i.resultado === 'ya_en_cola') {
        n.set(i.tramiteId, 'encolado');
      }
    }
    return n;
  });

  const cerrarEnvio = (resumen: SiigoResumenEnvio | null) => {
    const enviados = envio?.tramites.map((t) => t.tramiteId) ?? [];
    setEnvio(null);
    if (resumen) {
      setAnuncio(`${resumen.encolados} trámite(s) quedaron en cola. ${resumen.rechazados} no se pudieron enviar.`);
      setSeleccion((s) => new Set([...s].filter((id) => !enviados.includes(id))));
      // «Sin recargar» es sin `window.location.reload`: la tabla se repinta con datos nuevos.
      refrescar();
    }
    // `useFocusTrap` devuelve el foco al disparador; si esa fila ya no existe, `focus()` sobre un
    // nodo desmontado deja el foco en `<body>`. Se rescata al encabezado de la tarjeta de envío.
    setTimeout(() => {
      if (document.activeElement === document.body) tarjetaEnvioRef.current?.focus();
    }, 0);
  };

  const ejecutar = async (fn: () => Promise<string>) => {
    setEnProceso(true); setError(null); setAviso(null);
    try { setAviso(await fn()); refrescar(); setSeleccion(new Set()); }
    catch (e) { setError(errorMessage(e)); }
    finally { setEnProceso(false); }
  };

  const liquidarUno = (f: Fila) => ejecutar(async () => {
    await api.post(`/flito/liquidacion/${f.tramiteId}/liquidar`, {});
    return `${f.idFlit} liquidado.`;
  });

  // Solo los LIQUIDABLES de la selección: mandar la selección completa enviaría a liquidar cosas
  // ya selladas — que el backend rechaza, y con razón.
  const liquidarLote = () => ejecutar(async () => {
    const r = await api.post<{ liquidados: string[]; fallidos: { motivo: string }[] }>(
      '/flito/liquidacion/lote/liquidar', { tramiteIds: liquidablesSel.map((f) => f.tramiteId) });
    return `${r.liquidados.length} liquidados, ${r.fallidos.length} sin liquidar.`;
  });

  const facturarUno = (f: Fila) => ejecutar(async () => {
    await api.post(`/flito/liquidacion/${f.tramiteId}/facturar`, {});
    return `${f.idFlit} marcado como facturado.`;
  });

  const reversarUno = (f: Fila, motivo: string) => ejecutar(async () => {
    await api.post(`/flito/liquidacion/${f.tramiteId}/reversar`, { motivo });
    return `Liquidación de ${f.idFlit} reversada.`;
  });

  // La exportación cubre TODO el filtro, no la página, y sale con la sesión del usuario: un POST
  // con el criterio en el cuerpo (HU #12532), no una pestaña nueva. El orden de las columnas lo
  // decide el API; la pantalla no lo transforma (CF-17). Estado propio, compartido por los dos
  // botones e independiente de `enProceso`: exportar no bloquea Liquidar (D-05).
  const exportacion = useExportReporteCostos(criterios, setAnuncio);

  const enConsolidado = vista === 'consolidado';

  /** La fila del panel, releída de los datos vivos: `sellada` cambia bajo él al reversar (AC5). */
  const panelServicios = serviciosDe
    ? (filas.find((f) => f.tramiteId === serviciosDe.tramiteId) ?? serviciosDe)
    : null;

  return (
    <div className="space-y-4">
      <PageHeaderCard title="Reporte de costos" titleRef={tituloRef} icono="flito-reporte-costos" miga={[{ etiqueta: 'Finanzas' }]}
        subtitle="Lo que se cobra al cliente y lo que se paga al proveedor, trámite por trámite."
        actions={(
          <div className="flex flex-wrap items-center gap-3">
            {/* El conmutador de vista: el consolidado es la misma pantalla plegada por cliente y
                periodo, con los mismos filtros. Cambia el botón de exportar y su peso: en el
                consolidado exportar es la única acción y para eso se entra. */}
            <FlitPillGroup role="tablist" label="Vista del reporte">
              <FlitPillButton active={!enConsolidado} pressed={!enConsolidado} onClick={() => cambiarVista('detalle')}>Detalle</FlitPillButton>
              <FlitPillButton active={enConsolidado} pressed={enConsolidado} onClick={() => cambiarVista('consolidado')}>Consolidado</FlitPillButton>
            </FlitPillGroup>
            {/* `aria-busy` además del rótulo: quien navega con lector no ve que el texto cambió.
                El candado real del doble clic es la `ref` del hook; `disabled` es lo visible. */}
            {enConsolidado
              ? (
                <GradientButton type="button"
                  onClick={() => exportacion.exportar('consolidado')} ocupado={exportacion.ocupado}>
                  {exportacion.ocupado ? 'Generando…' : 'Exportar consolidado'}
                </GradientButton>
              )
              : (
                // En la cabecera, junto a Detalle/Consolidado (retoque 2 del humano), y secundario:
                // la cabecera no lleva primaria en el detalle. Lo que no se deduce del botón —que el
                // archivo es todo el filtro con todas sus columnas— va en su `title` y en la ficha.
                <GradientButton type="button" variant="secondary" id="exportar-excel"
                  title="Todo el filtro con todas sus columnas, no solo esta página."
                  onClick={() => exportacion.exportar('detalle')} ocupado={exportacion.ocupado}>
                  {exportacion.ocupado ? 'Generando…' : 'Exportar a Excel'}
                </GradientButton>
              )}
          </div>
        )} />

      {/* El resultado del export, en las dos vistas y aparte del `aviso`/`error` de `ejecutar`, que
          solo se monta en Detalle y no distingue un 429 del export de un fallo de carga (D-06). El
          error se anuncia por el `role="alert"` de la tarjeta; el éxito, por la región de estado. */}
      {!exportacion.ocupado && exportacion.aviso && (
        <AvisoVisible aviso={exportacion.aviso} onReintentar={exportacion.reintentar} onDescartar={exportacion.descartar} />
      )}

      {errorFacetas && <AvisoConcesiones onReintentar={() => setReintentoFacetas((n) => n + 1)} />}
      <FiltrosReporteCostos filtros={filtros} onCambio={cambiarFiltros} facetas={facetas} facetasCargando={facetasCargando}
        resumen={data?.resumen ?? null} hayFiltros={hayFiltros} onLimpiar={limpiarFiltros} />

      {/* Lo que salva a quien cerró el diálogo sin leerlo, y el anuncio del cambio de vista. */}
      <p className="sr-only" role="status" aria-live="polite">{anuncio}</p>

      {enConsolidado && (
        <FlitCard>
          <ConsolidadoReporteCostos data={consolidado} cargando={consolidadoCargando} error={consolidadoError}
            onReintentar={() => setRecargaConsolidado((n) => n + 1)} onLimpiarFiltros={limpiarFiltros} />
        </FlitCard>
      )}

      {!enConsolidado && (
        <>
          {/* HU #11337 — los contadores van DEBAJO de los filtros y ENCIMA de la tabla: cuentan
              sobre lo que los filtros dejan y describen lo que se ve abajo. */}
          <ContadoresFacturacion
            resumen={resumenFe}
            cargando={feCargando}
            error={feError}
            seleccionado={estadoFe}
            onSeleccionar={setEstadoFe}
            onReintentar={refrescar}
          />

          {/* El error de una ACCIÓN, con la tinta de peligro del kit (D-6), no un rojo suelto de Tailwind. */}
          {error && <div className="kit-alerta" data-tono="warn" data-kit="alerta"><img src="/kit/aviso-alerta.svg" alt="" aria-hidden="true" className="kit-alerta__icono" /><p role="alert" className="min-w-0 flex-1 text-sm">{error}</p></div>}
          {aviso && <div className="kit-alerta" data-tono="info" data-kit="alerta"><img src="/kit/aviso-info.svg" alt="" aria-hidden="true" className="kit-alerta__icono" /><p className="min-w-0 flex-1 text-sm">{aviso}</p></div>}

          {/* Un total al que le faltan conceptos no puede pasar por completo. Va en una línea y con
              la salida puesta. */}
          {data && filasIncompletas > 0 && (
            <div className="kit-alerta" data-tono="info" data-kit="alerta">
              <img src="/kit/aviso-info.svg" alt="" aria-hidden="true" className="kit-alerta__icono" />
              <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span>
                  El total está incompleto:{' '}
                  <strong>{filasIncompletas.toLocaleString('es-CO')}</strong> de{' '}
                  <strong>{data.total.toLocaleString('es-CO')}</strong> trámites tienen un concepto
                  sin resolver.
                </span>
                {filtros.etapa !== 'incompleto' && (
                  <button type="button" className="flit-focus rounded text-sm font-semibold underline transition-colors hover:bg-[var(--kit-hover)]"
                    style={{ color: 'var(--color-action)' }} onClick={() => cambiarFiltros({ etapa: 'incompleto' })}>
                    Ver cuáles
                  </button>
                )}
              </p>
            </div>
          )}

          {/* La barra dice cuántos de los seleccionados sirven para cada acción ANTES de pulsar
              nada (AC3). */}
          {puedeLiquidar && seleccion.size > 0 && (
            <div className="barra-accion" data-kit="barra-accion">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-semibold">
                  {seleccion.size} seleccionado(s) · {liquidablesSel.length} se pueden liquidar
                  {puedeEmitir && ` · ${enviablesSel.length} se pueden enviar a facturación electrónica`}
                </span>
                {/* UNA primaria (spec §2): «Liquidar n», o «Enviar n» si la selección solo tiene
                    enviables. La otra pasa a secundaria. */}
                <GradientButton size="sm" variant={soloEnviables ? 'secondary' : 'primary'}
                  disabled={enProceso || liquidablesSel.length === 0} onClick={liquidarLote}>
                  {enProceso ? 'Liquidando…' : `Liquidar ${liquidablesSel.length}`}
                </GradientButton>
                {conSeleccion && (
                  <GradientButton size="sm" variant={soloEnviables ? 'primary' : 'secondary'}
                    onClick={() => abrirEnvio(seleccionados.filter(esCandidato))}>
                    Enviar {enviablesSel.length} a facturación electrónica
                  </GradientButton>
                )}
                <GradientButton size="sm" variant="ghost" onClick={() => setSeleccion(new Set())}>Quitar selección</GradientButton>
              </div>
            </div>
          )}

          {/* La tarjeta de envío NO se monta para quien no puede emitir: al `auditor` el estado ya
              se lo dan los contadores, la columna y la ficha; esto es el envoltorio de la acción. */}
          {/* Con selección la tarjeta se oculta: la barra de lote ya lleva su acción (una primaria). */}
          {puedeEmitir && filas.length > 0 && seleccion.size === 0 && (
            <TarjetaEnvioFacturacion
              cargando={elegibilidad.cargando}
              error={elegibilidad.error}
              onReintentar={elegibilidad.reintentar}
              filas={filas.length}
              candidatos={candidatos.length}
              resumen={elegibilidad.resumen}
              elegibles={conSeleccion ? enviablesSel.length : enviablesPagina.length}
              universo={conSeleccion ? seleccion.size : candidatos.length}
              deLaSeleccion={conSeleccion}
              onEnviar={() => abrirEnvio(conSeleccion ? seleccionados.filter(esCandidato) : candidatos)}
              onVerPorFacturar={() => cambiarFiltros({ etapa: 'por_facturar' })}
              puedeVerConfiguracion={hasPage(user, 'siigo_parametrizacion')}
              tituloRef={tarjetaEnvioRef}
            />
          )}

          {/* Error de carga: sin rojo, en la tarjeta de la tabla; los filtros siguen usables. */}
          {errorCarga && !cargando && (
            <div role="alert" className="kit-alerta" data-tono="warn" data-kit="alerta">
              <img src="/kit/aviso-alerta.svg" alt="" aria-hidden="true" className="kit-alerta__icono" />
              <span className="min-w-0 flex-1 text-sm">No se pudo cargar el reporte. Revisa tu conexión y vuelve a intentarlo.</span>
              <GradientButton type="button" size="sm" variant="secondary" onClick={refrescar}>Reintentar</GradientButton>
            </div>
          )}

          {/* Vacío: con «Con diferencias» o «Costo de proveedor sin configurar» dice qué desmarcar. */}
          {!errorCarga && !cargando && data && filas.length === 0 && (
            <FlitCard><FlitEmpty><VacioReporte filtros={filtros} onLimpiar={limpiarFiltros} opcionesDeConcesion={opcionesConcesion(facetas?.concesiones ?? [])} /></FlitEmpty></FlitCard>
          )}

          {!errorCarga && (cargando || (data && filas.length > 0)) && (
            <FlitCard>
              <TablaReporteCostos data={data} cargando={cargando} puedeLiquidar={puedeLiquidar} puedeReversar={puedeReversar} enProceso={enProceso}
                puedeVerServicios={puedeVerServicios} puedeAceptarDiferencia={puedeAceptarDiferencia}
                seleccion={seleccion} onSeleccion={setSeleccion} accionable={accionable}
                fichasFe={fichasFe} estadoFeDe={estadoFeDe} onAbrirDetalle={setDetalleDe}
                onLiquidar={liquidarUno} onFacturar={facturarUno} onReversar={reversarUno} onSoportes={setSoportesDe}
                onServicios={setServiciosDe}
                onViajes={setViajesDe}
                onAceptarDiferencia={setDiferenciaDe}
                anunciar={setAnuncio}
                totales={estadoTotales} onReintentarTotales={pie.reintentar}
                // Va al final de la celda: el orden de foco es Soporte → Enviar → ¿Por qué no?, la
                // acción antes que su explicación.
                accionEnvio={(f) => puedeEmitir && esCandidato(f) && (
                  <AccionEnviarFactura tramiteId={f.tramiteId} idFlit={f.idFlit}
                    veredicto={elegibilidad.veredictos.get(f.tramiteId)}
                    cargando={elegibilidad.cargando} error={elegibilidad.error !== null}
                    onReintentar={elegibilidad.reintentar} onEnviar={() => abrirEnvio([f])} />
                )}
                onPrev={() => setPage((p) => Math.max(1, p - 1))} onNext={() => setPage((p) => p + 1)} />
            </FlitCard>
          )}
        </>
      )}

      {detalleDe && (
        <DetalleFacturacion
          tramiteId={detalleDe.tramiteId}
          idFlit={detalleDe.idFlit}
          estadoFila={estadoFeDe(detalleDe)}
          requiereRevision={detalleDe.facturaRequiereRevision}
          // HU #12170: proxy FE en catálogo = facturar (Siigo no absorbido aún).
          puedeOperar={puedeEmitir}
          onClose={() => setDetalleDe(null)}
          onCambio={refrescar}
        />
      )}

      {soportesDe && (
        <VisorSoportes ruta={`/finanzas/tramites/${soportesDe.tramiteId}/soportes`} titulo={soportesDe.idFlit}
          onClose={() => setSoportesDe(null)} />
      )}

      {/* El panel se lleva `sellada` de la fila VIVA, no del objeto que se guardó al abrirlo:
          reversar desde la fila cambia el estado y la instantánea de entonces seguiría diciendo que
          está liquidada. De todos modos manda el `liquidado` del GET, que el panel repide cuando
          `recarga` cambia. NO recibe `ejecutar()`: su error se pinta en línea, dentro del panel. */}
      {panelServicios && (
        <PanelServiciosAdicionales
          tramiteId={panelServicios.tramiteId}
          idFlit={panelServicios.idFlit}
          placa={panelServicios.placa}
          sellada={panelServicios.sellada}
          puedeAsignar={puedeAsignarServicios}
          puedeQuitar={puedeQuitarServicios}
          recargaPagina={recarga}
          onClose={() => setServiciosDe(null)}
          onCambio={refrescar}
          restoreFocusRef={tituloRef}
        />
      )}

      {/* Solo lectura salvo «Aplicar tarifa» (Épica #15021, D7): tras aplicar, `onActualizar` refresca la fila
          (su «Logística» cambia), igual que el 404 («Actualizar el reporte»). Al cerrar, el kit devuelve el foco
          al botón «Viajes» que lo abrió; el título es el respaldo si esa fila ya no está. */}
      {viajesDe && (
        <PanelViajesLogistica
          tramiteId={viajesDe.tramiteId}
          idFlit={viajesDe.idFlit}
          placa={viajesDe.placa}
          empresa={viajesDe.empresa}
          onClose={() => setViajesDe(null)}
          onActualizar={refrescar}
          restoreFocusRef={tituloRef}
        />
      )}

      {/* Aceptar es constancia, no dinero: al 200 se avisa y se REFRESCA (no `ejecutar()`: la
          selección de liquidación sigue). El botón de la fila desaparece con los datos nuevos, así
          que el foco vuelve al título por `restoreFocusRef`. */}
      {diferenciaDe && (
        <DialogoAceptarDiferencia
          fila={diferenciaDe}
          onCerrar={() => setDiferenciaDe(null)}
          onHecho={(texto) => { setDiferenciaDe(null); setError(null); setAviso(texto); refrescar(); }}
          onDesactualizado={refrescar}
          restoreFocusRef={tituloRef}
        />
      )}

      {envio && envio.tramites.length > 0 && (
        <DialogoEnvioFacturacion
          tramites={envio.tramites}
          excluidos={envio.excluidos}
          puedeReactivar={puedeReactivar}
          idFlitDe={(id) => filas.find((f) => f.tramiteId === id)?.idFlit ?? id}
          onEncolados={marcarEncolados}
          onCerrar={cerrarEnvio}
        />
      )}
    </div>
  );
}

/** El vacío de la tabla, con su siguiente paso (spec §3.7). */
function VacioReporte({ filtros, onLimpiar, opcionesDeConcesion }: {
  filtros: FiltrosDetalle; onLimpiar: () => void; opcionesDeConcesion: { value: string; label: string }[];
}) {
  // Épica 14821: con concesiones puestas, el vacío dice cuál y ofrece «Limpiar filtros».
  if (filtros.concesiones.length > 0) {
    return <VacioConcesion seleccion={filtros.concesiones} opciones={opcionesDeConcesion} onLimpiar={onLimpiar} />;
  }
  if (filtros.costoProveedorSinConfigurar) {
    return (
      <>
        <p style={{ color: 'var(--color-text-primary)' }}>Todos los trámites de este filtro tienen su costo de proveedor configurado.</p>
        <p className="mt-1">Desmarca «{ROTULO_COSTO_SIN_CONFIGURAR}» para verlos todos.</p>
      </>
    );
  }
  if (filtros.conDiferencias) return <>{VACIO_CON_DIFERENCIAS}</>;
  const periodo = periodoDe(filtros.tipoPeriodo, { desde: filtros.aprobadoDesde, hasta: filtros.aprobadoHasta });
  const enPeriodo = periodo ? ` en ${textoPeriodo(filtros.tipoPeriodo, { desde: filtros.aprobadoDesde, hasta: filtros.aprobadoHasta }).toLowerCase()}` : '';
  return (
    <>
      <p style={{ color: 'var(--color-text-primary)' }}>No hay trámites que coincidan con los filtros{enPeriodo}.</p>
      <p className="mt-1">Prueba otro periodo o quita un filtro.</p>
      <GradientButton type="button" variant="secondary" className="mt-4" onClick={onLimpiar}>Limpiar filtros</GradientButton>
    </>
  );
}
