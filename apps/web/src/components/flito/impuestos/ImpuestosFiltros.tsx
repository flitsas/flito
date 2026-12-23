// Búsqueda y filtros de la cola de Impuestos.
// Épica #14821: el MISMO acordeón de Gestión de trámites (`AcordeonFiltros`). Encima, el embudo de fases;
// debajo, la fila [› Filtros (n)] [buscador] [Vistas rápidas] [Columnas] y, al desplegar, la rejilla de
// celdas con rótulo encima, las casillas y el pie «Aplicados» con «Limpiar filtros». El ESTADO sigue en
// la página —alimenta la query de la cola y el cuerpo del export— y se filtra en vivo. Nada de esto va
// a la URL (regla 14: el buscador lleva PII).
import type { ReactNode } from 'react';
import type { Preset } from '../../flit/FiltrosInteligentes';
import AcordeonFiltros, { type CasillaFiltro, type CeldaFiltro } from '../AcordeonFiltros';
import { opcionesConcesion } from '../concesionFiltro';
import { PRENDA_FILTRO_OPC, type FiltroPrendaUi } from '../CeldaPrenda';

export type GestionImpuesto = '' | 'operaciones' | 'organismo';
type Rango = { desde: string; hasta: string };

export interface ImpuestosFiltrosProps<F> {
  /** El embudo de fases (`EmbudoEstadoCola`), primero dentro de la tarjeta. */
  embudo: ReactNode;
  esGestor: boolean;
  texto: string; setTexto: (t: string) => void;
  facetas: { companias: { id: number; nombre: string }[]; concesiones: { id: number; nombre: string }[];
    organismos: { codigo: string; nombre: string | null }[] } | null;
  companiasSel: string[]; setCompaniasSel: (v: string[]) => void;
  /** Épica 14821: concesiones (solo padres) + «Sin concesión». Filtran filas; no acotan Compañía. */
  concesionesSel: string[]; setConcesionesSel: (v: string[]) => void;
  organismosSel: string[]; setOrganismosSel: (v: string[]) => void;
  gestionSel: GestionImpuesto; setGestionSel: (v: GestionImpuesto) => void;
  presets: Array<Preset<F>>; preset: string | null; onAplicarPreset: (p: Preset<F>) => void;
  creado: Rango; setCreado: (r: Rango) => void;
  solicitado: Rango; setSolicitado: (r: Rango) => void;
  pagado: Rango; setPagado: (r: Rango) => void;
  soloEstancado: boolean; setSoloEstancado: (v: boolean) => void;
  liquidadoPendiente: boolean; setLiquidadoPendiente: (v: boolean) => void;
  hayFiltros: boolean; limpiarFiltros: () => void;
  prendaSel: FiltroPrendaUi; setPrendaSel: (v: FiltroPrendaUi) => void;
  /** «Columnas» (ADR-0045), al final de la fila de cabecera. */
  herramientas?: ReactNode;
}

const GESTION_OPC = [
  { value: '', label: 'Cualquiera' }, { value: 'operaciones', label: 'Operaciones' }, { value: 'organismo', label: 'El organismo' },
];

export default function ImpuestosFiltros<F>(p: ImpuestosFiltrosProps<F>) {
  const celdas: CeldaFiltro[] = [
    {
      tipo: 'multi', rotulo: 'Compañía', opciones: (p.facetas?.companias ?? []).map((c) => ({ value: String(c.id), label: c.nombre })),
      seleccion: p.companiasSel, onCambio: p.setCompaniasSel, todos: 'Todas', nombreGrupo: 'Compañías',
    },
    // Épica 14821: solo si hay concesiones que ofrecer (el alcance por enlace las recibe vacías).
    ...((p.facetas?.concesiones.length ?? 0) > 0 ? [{
      tipo: 'multi', rotulo: 'Concesión', opciones: opcionesConcesion(p.facetas?.concesiones ?? []),
      seleccion: p.concesionesSel, onCambio: p.setConcesionesSel, todos: 'Todas', nombreGrupo: 'Concesiones',
    } satisfies CeldaFiltro] : []),
    // Al gestor no se le ofrecen Organismo ni «Gestiona»: ya está atado a su organismo (elegir otro solo
    // vaciaría la cola) y dentro de su frontera todo lo gestiona él.
    ...(!p.esGestor ? [{
      tipo: 'multi', rotulo: 'Organismo', opciones: (p.facetas?.organismos ?? []).map((o) => ({ value: o.codigo, label: o.nombre ?? o.codigo })),
      seleccion: p.organismosSel, onCambio: p.setOrganismosSel, todos: 'Todos', nombreGrupo: 'Organismos',
    } satisfies CeldaFiltro, {
      tipo: 'unica', rotulo: 'Gestiona', opciones: GESTION_OPC, valor: p.gestionSel,
      onCambio: (v) => p.setGestionSel(v as GestionImpuesto), ariaLabel: (t) => `Filtrar por quién gestiona: ${t}`,
    } satisfies CeldaFiltro] : []),
    // Orden del ciclo: creado → solicitado → pagado.
    {
      tipo: 'unica', rotulo: 'Prenda', opciones: [...PRENDA_FILTRO_OPC], valor: p.prendaSel,
      onCambio: (v) => p.setPrendaSel(v as FiltroPrendaUi), ariaLabel: (t) => `Filtrar por prenda: ${t}`,
    },
    { tipo: 'fechas', rotulo: 'Creado en FLITO', valor: p.creado, onCambio: p.setCreado },
    { tipo: 'fechas', rotulo: 'Solicitado', valor: p.solicitado, onCambio: p.setSolicitado },
    { tipo: 'fechas', rotulo: 'Pagado', valor: p.pagado, onCambio: p.setPagado },
  ];
  const casillas: CasillaFiltro[] = [
    { id: 'estancado', rotulo: 'Solo sin gestión', marcada: p.soloEstancado, onCambio: p.setSoloEstancado },
    { id: 'liquidado', rotulo: 'Liquidado, pendiente de pago', marcada: p.liquidadoPendiente, onCambio: p.setLiquidadoPendiente },
  ];

  return (
    <>
      <div className="max-w-full overflow-x-auto rounded-[9px]">{p.embudo}</div>
      <AcordeonFiltros texto={p.texto} setTexto={p.setTexto} placeholder="Buscar placa, VIN, trámite, comprador…"
        celdas={celdas} casillas={casillas} vistas={p.presets} vista={p.preset} onVista={p.onAplicarPreset}
        hayFiltros={p.hayFiltros || !!p.texto} limpiarFiltros={p.limpiarFiltros} herramientas={p.herramientas} />
    </>
  );
}
