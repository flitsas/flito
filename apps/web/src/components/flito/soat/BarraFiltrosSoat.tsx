// Búsqueda y filtros de la cola SOAT.
//
// Épica #14821: el MISMO acordeón de Gestión de trámites (`AcordeonFiltros`). Encima, las pastillas de
// estado (`EmbudoSoat`); debajo, la fila [› Filtros (n)] [buscador] [Vistas rápidas] [Columnas] y, al
// desplegar, la rejilla de celdas con rótulo encima, la casilla «Solo sin gestión» y el pie «Aplicados»
// con «Limpiar filtros». Las vistas rápidas no se le ofrecen al Cliente: su copy habla de ANS y de
// proveedor, jerga de trastienda (P-1 de `docs/ux/flito-soat-rediseno-experiencia.md`).
//
// El ESTADO de los filtros se queda en la página, porque alimenta la query de la cola y el cuerpo del
// export; esta barra solo lo pinta y lo cambia, en vivo (sin «Aplicar»).

import type { ReactNode, RefObject } from 'react';
import { ESTADO_SOAT_LABEL, EstadoSoat, FILTROS_VIGENCIA_COLA, esFiltroVigenciaCola, type FiltroVigenciaCola } from '@operaciones/shared-types';
import type { Preset } from '../../flit/FiltrosInteligentes';
import { VIGENCIA_FILTRO_LABEL } from '../VigenciaSoat';
import EmbudoSoat from './EmbudoSoat';
import AcordeonFiltros, { type CasillaFiltro, type CeldaFiltro } from '../AcordeonFiltros';
import { PASTILLA_INCOMPLETA_LABEL, type FacetasSoat, type FiltroEstadoSoat } from './tipos';
import { opcionesConcesion } from '../concesionFiltro';
import { PRENDA_FILTRO_OPC, type FiltroPrendaUi } from '../CeldaPrenda';

export type GestionSel = '' | 'operaciones' | 'proveedor';
export type PresetSoat = Preset<{ estado: EstadoSoat | 'todos'; estancado: boolean }>;

export interface BarraFiltrosSoatProps {
  refPills: RefObject<HTMLDivElement>;
  esGestor: boolean; esCliente: boolean;
  estadosDisponibles: EstadoSoat[];
  estado: FiltroEstadoSoat; setEstado: (e: FiltroEstadoSoat) => void;
  /** HU 12997: «Por validar» (primera) y «Descartadas» (última). Solo con `soat.incompletas.buscar`. */
  conIncompletas: boolean;
  texto: string; setTexto: (t: string) => void;
  facetas: FacetasSoat | null;
  companiasSel: string[]; setCompaniasSel: (v: string[]) => void;
  /** Épica 14821: multiselección de concesiones (solo padres) + «Sin concesión». No acota «Compañía». */
  concesionesSel: string[]; setConcesionesSel: (v: string[]) => void;
  organismosSel: string[]; setOrganismosSel: (v: string[]) => void;
  proveedoresSel: string[]; setProveedoresSel: (v: string[]) => void;
  gestionSel: GestionSel; setGestionSel: (v: GestionSel) => void;
  vigenciaSel: '' | FiltroVigenciaCola; setVigenciaSel: (v: '' | FiltroVigenciaCola) => void;
  presets: PresetSoat[]; preset: string | null; onAplicarPreset: (p: PresetSoat) => void;
  creadoDesde: string; creadoHasta: string; setCreado: (desde: string, hasta: string) => void;
  solicitadoDesde: string; solicitadoHasta: string; setSolicitado: (desde: string, hasta: string) => void;
  pagadoDesde: string; pagadoHasta: string; setPagado: (desde: string, hasta: string) => void;
  soloEstancado: boolean; setSoloEstancado: (v: boolean) => void;
  hayFiltros: boolean; limpiarFiltros: () => void;
  prendaSel: FiltroPrendaUi; setPrendaSel: (v: FiltroPrendaUi) => void;
  /** «Columnas» (ADR-0045), al final de la fila de cabecera. */
  herramientas?: ReactNode;
}

const GESTION_OPC = [
  { value: '', label: 'Cualquiera' }, { value: 'operaciones', label: 'Operaciones' }, { value: 'proveedor', label: 'Un proveedor' },
];
const VIGENCIA_OPC = [
  { value: '', label: 'Cualquiera' },
  ...FILTROS_VIGENCIA_COLA.map((v) => ({ value: v as string, label: VIGENCIA_FILTRO_LABEL[v] })),
];

export default function BarraFiltrosSoat(p: BarraFiltrosSoatProps) {
  const { esGestor, esCliente, estado, setEstado, texto } = p;
  // Compañía para el Cliente solo si su cola tiene más de una (§3): con una sola, filtrar por ella
  // no cambia nada. Para Operaciones y gestor, como siempre.
  const conCompania = !esCliente || (p.facetas?.companias.length ?? 0) > 1;
  // Proveedor y «Gestiona»: al gestor no se le ofrecen (ya está atado a su proveedor y elegir otro solo
  // vaciaría la cola); al cliente tampoco (los nombres de proveedor son justo lo que el backend le quita).
  const conProveedor = !esGestor && !esCliente;
  const presets = esCliente ? [] : p.presets;

  // Las pastillas de estado, en el orden de siempre: Todos · Por validar · estados · Descartadas.
  const opcionesEstado: Array<{ valor: FiltroEstadoSoat; etiqueta: string }> = [
    ...(!esGestor ? [{ valor: 'todos' as FiltroEstadoSoat, etiqueta: 'Todos' }] : []),
    ...(p.conIncompletas ? [{ valor: 'incompleta' as FiltroEstadoSoat, etiqueta: PASTILLA_INCOMPLETA_LABEL.incompleta }] : []),
    ...p.estadosDisponibles.map((e) => ({ valor: e as FiltroEstadoSoat, etiqueta: ESTADO_SOAT_LABEL[e] })),
    ...(p.conIncompletas ? [{ valor: 'descartada' as FiltroEstadoSoat, etiqueta: PASTILLA_INCOMPLETA_LABEL.descartada }] : []),
  ];

  const celdas: CeldaFiltro[] = [
    ...(conCompania ? [{
      tipo: 'multi', rotulo: 'Compañía', opciones: (p.facetas?.companias ?? []).map((c) => ({ value: String(c.id), label: c.nombre })),
      seleccion: p.companiasSel, onCambio: p.setCompaniasSel, todos: 'Todas', nombreGrupo: 'Compañías',
    } satisfies CeldaFiltro] : []),
    // Concesión (Épica 14821): solo si hay concesiones que ofrecer. Filtra las filas; no acota Compañía.
    ...((p.facetas?.concesiones.length ?? 0) > 0 ? [{
      tipo: 'multi', rotulo: 'Concesión', opciones: opcionesConcesion(p.facetas?.concesiones ?? []),
      seleccion: p.concesionesSel, onCambio: p.setConcesionesSel, todos: 'Todas', nombreGrupo: 'Concesiones',
    } satisfies CeldaFiltro] : []),
    {
      tipo: 'multi', rotulo: 'Organismo', opciones: (p.facetas?.organismos ?? []).map((o) => ({ value: o.codigo, label: o.nombre ?? o.codigo })),
      seleccion: p.organismosSel, onCambio: p.setOrganismosSel, todos: 'Todos', nombreGrupo: 'Organismos',
    },
    ...(conProveedor ? [{
      tipo: 'multi', rotulo: 'Proveedor', opciones: (p.facetas?.proveedores ?? []).map((pr) => ({ value: pr.id, label: pr.nombre })),
      seleccion: p.proveedoresSel, onCambio: p.setProveedoresSel, todos: 'Todos', nombreGrupo: 'Proveedores',
    } satisfies CeldaFiltro, {
      tipo: 'unica', rotulo: 'Gestiona', opciones: GESTION_OPC, valor: p.gestionSel,
      onCambio: (v) => p.setGestionSel(v as GestionSel), ariaLabel: (t) => `Filtrar por quién gestiona: ${t}`,
    } satisfies CeldaFiltro] : []),
    // La guarda es `!esCliente` y NO la de «Gestiona»: al gestor este filtro sí le sirve —es su
    // reclamación—, y al Cliente el backend ni siquiera le acepta el parámetro (`filtrosPermitidos`).
    ...(!esCliente ? [{
      tipo: 'unica', rotulo: 'Vigencia del SOAT', opciones: VIGENCIA_OPC, valor: p.vigenciaSel,
      onCambio: (v) => p.setVigenciaSel(esFiltroVigenciaCola(v) ? v : ''), ariaLabel: (t) => `Filtrar por vigencia del SOAT: ${t}`,
    } satisfies CeldaFiltro] : []),
    // Creado → solicitado → pagado: el orden del ciclo.
    {
      tipo: 'unica', rotulo: 'Prenda', opciones: [...PRENDA_FILTRO_OPC], valor: p.prendaSel,
      onCambio: (v) => p.setPrendaSel(v as FiltroPrendaUi), ariaLabel: (t) => `Filtrar por prenda: ${t}`,
    },
    { tipo: 'fechas', rotulo: 'Creado en FLITO', valor: { desde: p.creadoDesde, hasta: p.creadoHasta }, onCambio: (r) => p.setCreado(r.desde, r.hasta) },
    { tipo: 'fechas', rotulo: 'Solicitado', valor: { desde: p.solicitadoDesde, hasta: p.solicitadoHasta }, onCambio: (r) => p.setSolicitado(r.desde, r.hasta) },
    { tipo: 'fechas', rotulo: 'Pagado', valor: { desde: p.pagadoDesde, hasta: p.pagadoHasta }, onCambio: (r) => p.setPagado(r.desde, r.hasta) },
  ];
  const casillas: CasillaFiltro[] = [
    { id: 'estancado', rotulo: 'Solo sin gestión', marcada: p.soloEstancado, onCambio: p.setSoloEstancado },
  ];

  return (
    <>
      <div ref={p.refPills} tabIndex={-1} className="flit-focus max-w-full overflow-x-auto rounded-[9px]">
        <EmbudoSoat ariaLabel="Estado del SOAT" opciones={opcionesEstado} valor={estado} onCambio={setEstado} />
      </div>
      <AcordeonFiltros texto={texto} setTexto={p.setTexto} placeholder="Buscar placa, VIN, comprador…" ariaBuscar="Buscar SOAT"
        celdas={celdas} casillas={casillas} vistas={presets} vista={p.preset} onVista={p.onAplicarPreset}
        hayFiltros={p.hayFiltros || !!texto} limpiarFiltros={p.limpiarFiltros} herramientas={p.herramientas} />
    </>
  );
}
