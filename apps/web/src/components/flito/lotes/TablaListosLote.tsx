// FLITO — «Entregas a FLIT 2» (Épica #14782, PR3; UX `docs/ux/epica-14782-modulo-entregas-flit2.md`): sección
// «Listos para entregar».
//
// `GET /flito/tramites?listosLote=1&orden=antiguos` (50 por página) con los cuatro filtros de `useFiltrosListos`. La
// regla de qué está listo es del servidor: de FLIT 2, en Asignado aquí y allá, con el SOAT y los impuestos que FLITO
// gestiona ya solicitados o pagados (Bug #15143) y sin otro lote abierto. Por eso «Resuelto en FLITO» solo pinta
// conceptos cumplidos (Solicitado / Pagado / No aplica / Autogestión), nunca «Pendiente».
//
// Una sola primaria, en la barra de la sección: sin selección «Generar lote con los N listos» (modo `filtro`, todas las
// páginas); con k marcados «Generar lote con los k marcados» (modo `ids`). Con selección la barra queda fija
// (`.barra-tabla`, el mismo trato que la bandeja) con «Quitar selección». Sin `tramites.lotes.generar` no hay
// primaria ni casillas: la tabla es de consulta. Cambiar de página o de filtro limpia la selección. Filas no clicables.
// Cuatro estados: cargando (esqueleto, primaria deshabilitada), error con Reintentar, vacío (con y sin filtros), lleno.
//
// Columnas: vista de columnas del kit (ADR-0045), tabla `flito-entregas-listos`. El catálogo del API manda: Trámite fija;
// Vehículo, Empresa gestora, En Asignado y Resuelto en FLITO por defecto; Concesión, Tránsito y Asignado desde, a pedido.
// «Columnas» va al final de la barra de filtros; si la carga de vistas falla, `AvisoVistasColumnas` avisa con reintento.
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ESTADO_IMPUESTO_LABEL, ESTADO_SOAT_LABEL, type SeleccionLote } from '@operaciones/shared-types';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import GradientButton, { claseBoton } from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import StatusChip from '../../flit/StatusChip';
import Placa, { PlacaVacia } from '../../flit/Placa';
import AntiguedadPill from '../../flit/AntiguedadPill';
import CampoFiltro from '../../flit/CampoFiltro';
import { FlitEmpty, FlitTable, FlitTh, FlitTr } from '../../flit/flitPageKit';
import { opcionesConcesion } from '../concesionFiltro';
import { AvisoConcesiones, VacioConcesion } from '../concesionAvisos';
import { DIAS_ASIGNADO_OPC, type FacetasTramites } from '../tramites/FiltrosTramites';
import type { TramiteFila } from '../tramites/tiposTramites';
import { useVistasColumnas } from '../vistas-columnas/useVistasColumnas';
import PanelColumnas from '../vistas-columnas/PanelColumnas';
import AvisoVistasColumnas from '../vistas-columnas/AvisoVistasColumnas';
import { PAGINA_LISTOS, useFiltrosListos } from './useFiltrosListos';

interface Paginado { items: TramiteFila[]; total: number; page: number; pageSize: number }

const secundario = 'text-[color:var(--color-text-secondary)]';
const aOpc = (vs: string[]) => vs.map((v) => ({ value: v, label: v }));
const fechaCorta = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '')
  : '—');

/**
 * Cómo está un concepto de un trámite listo (Bug #15143): «Solicitado» y «Pagado» son cumplidos y se pintan igual
 * (verde); «No aplica» queda neutro. Un listo no tiene el concepto «Pendiente»; si llegara uno (otro estado), se
 * muestra con su etiqueta y en neutro, nunca como cumplido.
 */
const cumplido = (estado: string) => estado === 'solicitado' || estado === 'pagado';
function resolucionSoat(f: TramiteFila): { texto: string; resuelto: boolean } {
  if (f.soatAutogestionado) return { texto: 'Autogestión', resuelto: true };
  if (!f.soat) return { texto: 'No aplica', resuelto: false };
  return { texto: ESTADO_SOAT_LABEL[f.soat.estado], resuelto: cumplido(f.soat.estado) };
}
function resolucionImpuesto(f: TramiteFila): { texto: string; resuelto: boolean } {
  if (f.impuestosAutogestionado || f.impuestosAutogestionadoOrganismo) return { texto: 'Autogestión', resuelto: true };
  if (!f.impuesto || (f.impuesto.estado === 'pendiente' && f.impuesto.condicion === 'no_aplica')) return { texto: 'No aplica', resuelto: false };
  return { texto: ESTADO_IMPUESTO_LABEL[f.impuesto.estado], resuelto: cumplido(f.impuesto.estado) };
}
const chipConcepto = (nombre: string, r: { texto: string; resuelto: boolean }) => (
  <StatusChip tone={r.resuelto ? 'success' : 'neutral'}>{nombre}: {r.texto}</StatusChip>
);

interface Columna { clave: string; rotulo: string; celda: (f: TramiteFila) => ReactNode }
const COLUMNAS: Columna[] = [
  {
    clave: 'tramite', rotulo: 'Trámite', celda: (f) => (
      <>
        <div className="text-sm font-semibold tabular-nums text-[color:var(--color-text-primary)]">{f.idFlit}</div>
        {f.tipoTramite && <div className={`text-xs ${secundario}`}>{f.tipoTramite}</div>}
      </>
    ),
  },
  {
    clave: 'vehiculo', rotulo: 'Vehículo',
    celda: (f) => (f.vehiculo.placa ? <Placa placa={f.vehiculo.placa} formatear={false} size="md" /> : <PlacaVacia />),
  },
  { clave: 'empresa_gestora', rotulo: 'Empresa gestora', celda: (f) => <span className="text-sm">{f.companiaNombre ?? '—'}</span> },
  { clave: 'en_asignado', rotulo: 'En Asignado', celda: (f) => <AntiguedadPill desde={f.asignadoDesde} /> },
  {
    clave: 'resuelto', rotulo: 'Resuelto en FLITO', celda: (f) => (
      <span className="flex flex-wrap gap-1.5">{chipConcepto('SOAT', resolucionSoat(f))}{chipConcepto('Impuestos', resolucionImpuesto(f))}</span>
    ),
  },
  { clave: 'concesion', rotulo: 'Concesión', celda: (f) => <span className="text-sm">{f.concesion ?? '—'}</span> },
  { clave: 'transito', rotulo: 'Tránsito', celda: (f) => <span className="text-sm">{f.transitoNombre ?? '—'}</span> },
  { clave: 'asignado_desde', rotulo: 'Asignado desde', celda: (f) => <span className="text-sm tabular-nums">{fechaCorta(f.asignadoDesde)}</span> },
];

export default function TablaListosLote({ puedeGenerar, onGenerar }: {
  /** `tramites.lotes.generar`: sin ella, ni primaria ni casillas. */
  puedeGenerar: boolean;
  onGenerar: (seleccion: SeleccionLote) => void;
}) {
  const { hasFuncion } = useAuth();
  const vc = useVistasColumnas('flito-entregas-listos');
  const f = useFiltrosListos();
  const [data, setData] = useState<Paginado | null>(null);
  const [error, setError] = useState(false);
  const [intento, setIntento] = useState(0);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [facetas, setFacetas] = useState<FacetasTramites>({ estados: [], ciudades: [], transitos: [], concesiones: [] });
  const [errorFacetas, setErrorFacetas] = useState(false);
  const [reintentoFacetas, setReintentoFacetas] = useState(0);
  const [empresasOpc, setEmpresasOpc] = useState<{ value: string; label: string }[]>([]);

  useEffect(() => {
    let vivo = true;
    setData(null); setError(false); setMarcados(new Set());
    api.get<Paginado>(`/flito/tramites?${f.query(f.page, PAGINA_LISTOS)}`)
      .then((r) => { if (vivo) setData(r); })
      .catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.clave, f.page, intento]);

  // Opciones de Concesión/Tránsito (facetas, con aviso y reintento si fallan) y de Empresa gestora (sin opciones si falla).
  useEffect(() => {
    api.get<FacetasTramites>('/flito/tramites/facetas')
      .then((r) => { setFacetas(r); setErrorFacetas(false); })
      .catch(() => setErrorFacetas(true));
  }, [reintentoFacetas]);
  useEffect(() => {
    api.get<{ nit: string; nombre: string }[]>('/flito/parametrizacion/companias')
      .then((cs) => setEmpresasOpc(cs.map((c) => ({ value: c.nit, label: c.nombre })).sort((a, b) => a.label.localeCompare(b.label))))
      .catch(() => setEmpresasOpc([]));
  }, []);

  const cargando = data === null && !error;
  const filas = data?.items ?? [];
  const n = data?.total ?? 0;
  const k = marcados.size;
  const vacio = data !== null && filas.length === 0;
  const conPrimaria = puedeGenerar && !error && !vacio;
  const seleccionando = puedeGenerar && k > 0;
  const rotulo = cargando ? 'Generar lote'
    : k === 0 ? (n === 1 ? 'Generar lote con el listo' : `Generar lote con los ${n} listos`)
      : k === 1 ? 'Generar lote con el marcado' : `Generar lote con los ${k} marcados`;
  const generar = () => onGenerar(k > 0 ? { tipo: 'ids', tramiteIds: [...marcados] } : { tipo: 'filtro', filtros: f.filtrosLote() });
  const todosPagina = filas.length > 0 && filas.every((x) => marcados.has(x.tramiteId));
  const alternar = (id: string) => setMarcados((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; });
  const visibles = COLUMNAS.filter((c) => c.clave === 'tramite' || vc.ver(c.clave));
  const totalPaginas = Math.max(1, Math.ceil(n / PAGINA_LISTOS));
  const primaria = <GradientButton className="w-full sm:w-auto" disabled={cargando} onClick={generar}>{rotulo}</GradientButton>;

  return (
    <section aria-labelledby="titulo-listos" className="space-y-3" data-testid="seccion-listos">
      {/* Barra de la sección; con selección queda fija (mismo `.barra-tabla` que la bandeja de Gestión Trámites). */}
      <div className={seleccionando ? 'barra-tabla' : undefined} data-modo={seleccionando ? 'seleccion' : undefined}>
        {seleccionando ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 id="titulo-listos" className="m-0 mr-auto text-lg font-semibold text-[color:var(--color-text-primary)]">
              <span className="max-sm:sr-only">Listos para entregar ({n}) · </span>
              <span aria-live="polite">{k} {k === 1 ? 'marcado' : 'marcados'}</span>
            </h2>
            <GradientButton variant="ghost" onClick={() => setMarcados(new Set())}>Quitar selección</GradientButton>
            {primaria}
          </div>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="titulo-listos" className="m-0 text-lg font-semibold text-[color:var(--color-text-primary)]">
                Listos para entregar{data !== null && !error && <> ({n})</>}
              </h2>
              <p className={`m-0 mt-1 text-sm ${secundario}`}>
                De FLIT 2, en Asignado aquí y allá, con el SOAT y los impuestos que gestiona FLITO ya solicitados o pagados, y sin otro lote abierto.
              </p>
            </div>
            {conPrimaria && primaria}
          </div>
        )}
      </div>

      {errorFacetas && <AvisoConcesiones onReintentar={() => setReintentoFacetas((x) => x + 1)} />}
      <div className="flex flex-wrap items-end gap-3" role="group" aria-label="Filtros de los trámites listos">
        <div className="w-full sm:w-auto sm:min-w-[200px]">
          <CampoFiltro tipo="multi" rotulo="Empresa gestora" opciones={empresasOpc} seleccion={f.empresas} onCambio={f.setEmpresas} todos="Todas" nombreGrupo="Empresas gestoras" />
        </div>
        {facetas.concesiones.length > 0 && (
          <div className="w-full sm:w-auto sm:min-w-[180px]">
            <CampoFiltro tipo="multi" rotulo="Concesión" opciones={opcionesConcesion(facetas.concesiones)} seleccion={f.concesiones} onCambio={f.setConcesiones} todos="Todas" nombreGrupo="Concesiones" />
          </div>
        )}
        <div className="w-full sm:w-auto sm:min-w-[180px]">
          <CampoFiltro tipo="multi" rotulo="Tránsito" opciones={aOpc(facetas.transitos)} seleccion={f.transitos} onCambio={f.setTransitos} todos="Todos" nombreGrupo="Tránsitos" />
        </div>
        <div className="w-full sm:w-auto sm:min-w-[200px]">
          <CampoFiltro tipo="unica" rotulo="Antigüedad en Asignado" opciones={DIAS_ASIGNADO_OPC} valor={f.dias} onCambio={f.setDias}
            ariaLabel={(t) => `Filtrar por antigüedad en Asignado: ${t}`} />
        </div>
        <div className="flex w-full items-center justify-between gap-3 sm:ml-auto sm:w-auto">
          {f.hayFiltros && <button type="button" className={claseBoton('ghost', 'sm')} onClick={f.limpiar}>Limpiar</button>}
          <span className="ml-auto"><PanelColumnas vc={vc} esAdmin={hasFuncion('tramites.vistas_columnas.administrar')} /></span>
        </div>
      </div>
      <AvisoVistasColumnas vc={vc} />

      {cargando ? (
        <div role="status" aria-label="Cargando los trámites listos" data-kit="esqueleto" className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="kit-esqueleto h-12 w-full" />)}
        </div>
      ) : error ? (
        <InlineAlert tono="danger" titulo="No pudimos cargar los trámites listos."
          accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setIntento((x) => x + 1)}>Reintentar</button>}>
          <p className="m-0">Revisa tu conexión y vuelve a intentarlo.</p>
        </InlineAlert>
      ) : vacio ? (
        f.concesiones.length > 0
          ? <FlitEmpty><VacioConcesion seleccion={f.concesiones} opciones={opcionesConcesion(facetas.concesiones)} onLimpiar={f.limpiar} /></FlitEmpty>
          : f.hayFiltros
            ? <FlitEmpty>Ningún trámite listo coincide con el filtro. Quita algún filtro o usa «Limpiar».</FlitEmpty>
            : (
              <FlitEmpty>
                <p className="m-0">
                  No hay trámites listos para entregar. Un trámite queda listo cuando está en Asignado en FLITO y en FLIT 2 y
                  tiene ya solicitados o pagados el SOAT y los impuestos que gestiona FLITO: solicítalos en Gestión Trámites. Los que ya van en un lote abierto
                  están abajo, en Lotes enviados.
                </p>
                <Link to="/flito/tramites"
                  className="flit-focus mt-2 inline-block rounded font-semibold text-[color:var(--color-action)] transition-colors hover:underline hover:underline-offset-2">
                  Ir a Gestión Trámites
                </Link>
              </FlitEmpty>
            )
      ) : (
        <>
          <FlitTable label="Trámites listos para entregar">
            <thead>
              <FlitTr>
                {puedeGenerar && (
                  <FlitTh estrecha>
                    <input type="checkbox" className="flit-focus" aria-label="Marcar todos los de esta página" checked={todosPagina}
                      onChange={(e) => setMarcados(e.target.checked ? new Set(filas.map((x) => x.tramiteId)) : new Set())} />
                  </FlitTh>
                )}
                {visibles.map((c) => <FlitTh key={c.clave}>{c.rotulo}</FlitTh>)}
              </FlitTr>
            </thead>
            <tbody>
              {filas.map((x) => (
                <FlitTr key={x.tramiteId} marcada={marcados.has(x.tramiteId)}>
                  {puedeGenerar && (
                    <td className="px-3 py-2 align-top">
                      <input type="checkbox" className="flit-focus" aria-label={`Marcar el trámite ${x.idFlit}`}
                        checked={marcados.has(x.tramiteId)} onChange={() => alternar(x.tramiteId)} />
                    </td>
                  )}
                  {visibles.map((c) => <td key={c.clave} className="px-3 py-2 align-top">{c.celda(x)}</td>)}
                </FlitTr>
              ))}
            </tbody>
          </FlitTable>
          <PieListos total={n} page={f.page} totalPaginas={totalPaginas} setPage={f.setPage} />
        </>
      )}
    </section>
  );
}

/** «‹ Anterior · 37 trámites · Página 1 de 2 · Siguiente ›»; con una sola página, solo el conteo (patrón de la bandeja). */
function PieListos({ total, page, totalPaginas, setPage }: {
  total: number; page: number; totalPaginas: number; setPage: (fn: (p: number) => number) => void;
}) {
  const varias = totalPaginas > 1;
  const Contenedor = varias ? 'nav' : 'div';
  const sep = <span className="paginacion-tramites__sep" aria-hidden="true">·</span>;
  return (
    <Contenedor className="paginacion-tramites" data-testid="pie-listos" aria-label={varias ? 'Paginación de los trámites listos' : undefined}>
      {varias && <button type="button" className={claseBoton('secondary', 'sm')} disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>‹ Anterior</button>}
      {varias && sep}
      <span className="paginacion-tramites__cuenta" role="status">{total.toLocaleString('es-CO')} {total === 1 ? 'trámite' : 'trámites'}</span>
      {varias && sep}
      {varias && <span>Página {page} de {totalPaginas}</span>}
      {varias && sep}
      {varias && <button type="button" className={claseBoton('secondary', 'sm')} disabled={page >= totalPaginas} onClick={() => setPage((p) => Math.min(totalPaginas, p + 1))}>Siguiente ›</button>}
    </Contenedor>
  );
}
