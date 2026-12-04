// Búsqueda y filtros del reporte de costos (rediseño, Épica #13763, spec §3.4; Épica 14821 para
// Empresa, Concesión y el acordeón).
//
// Encima, las pastillas de etapa (el filtro principal). Debajo, el MISMO acordeón de Gestión de trámites
// (`AcordeonFiltros`): fila [› Filtros (n)] [buscador] y, al desplegar, la rejilla «Empresa» (multiselección,
// lista todas), «Concesión» (solo compañías padre + «Sin concesión»; filtra las filas), «Periodo», «Estado»,
// «OT», «Tipo de trámite», «Creación» y las tres casillas; en el pie, los chips de lo puesto y «Limpiar
// filtros». Sin «Aplicar»: cada cambio filtra al momento. Ningún valor por defecto: al entrar no hay
// estado ni periodo elegidos (CF-05).

import RangoFechas from '../flit/RangoFechas';
import { textoRango } from '../flit/CampoFiltro';
import { FlitPillGroup, flitPillBtn } from '../flit/flitPageKit';
import SelectorPeriodo from './SelectorPeriodo';
import { ETAPAS, type Facetas, type FiltrosDetalle, type Resumen } from './tiposReporteCostos';
import { AYUDA_CON_DIFERENCIAS, ROTULO_CON_DIFERENCIAS } from '../../lib/diferenciaDocumental';
import AcordeonFiltros, { type CasillaFiltro, type CeldaFiltro } from '../flito/AcordeonFiltros';
import { opcionesConcesion } from '../flito/concesionFiltro';

export const ROTULO_COSTO_SIN_CONFIGURAR = 'Costo de proveedor sin configurar';
const AYUDA_COSTO_SIN_CONFIGURAR = 'Trámites con al menos un costo de proveedor sin configurar. No impide liquidar.';
const AYUDA_SOPORTES = 'Con soporte cargado de SOAT, impuesto, derecho y logística — saltando los que la compañía autogestiona.';

/** Un valor de faceta puede traer varios NIT separados por coma (`'900111,9001112'`). */
const nitsDe = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);

export default function FiltrosReporteCostos({ filtros, onCambio, facetas, resumen, hayFiltros, onLimpiar }: {
  filtros: FiltrosDetalle;
  onCambio: (parche: Partial<FiltrosDetalle>) => void;
  facetas: Facetas | null;
  /** Se conserva en el contrato de la página; el acordeón pinta «Sin opciones» mientras llegan. */
  facetasCargando?: boolean;
  /** Los contadores de las etapas. Cuentan con los demás filtros puestos, no sobre todo. */
  resumen: Resumen | null;
  hayFiltros: boolean;
  onLimpiar: () => void;
}) {
  const aprobacion = { desde: filtros.aprobadoDesde, hasta: filtros.aprobadoHasta };

  // Empresa: la selección es la lista de valores de faceta cuyos NIT están todos en `filtros.empresa`.
  const nitsSel = nitsDe(filtros.empresa);
  const empresasSel = (facetas?.empresas ?? [])
    .filter((o) => nitsDe(o.valor).every((n) => nitsSel.includes(n)))
    .map((o) => o.valor);

  const celdas: CeldaFiltro[] = [
    {
      tipo: 'multi', rotulo: 'Empresa', opciones: (facetas?.empresas ?? []).map((e) => ({ value: e.valor, label: e.nombre })),
      seleccion: empresasSel, onCambio: (valores) => onCambio({ empresa: valores.join(',') }), todos: 'Todas', nombreGrupo: 'Empresas',
    },
    ...((facetas?.concesiones.length ?? 0) > 0 ? [{
      tipo: 'multi', rotulo: 'Concesión', opciones: opcionesConcesion(facetas?.concesiones ?? []),
      seleccion: filtros.concesiones, onCambio: (concesiones) => onCambio({ concesiones }), todos: 'Todas', nombreGrupo: 'Concesiones',
    } satisfies CeldaFiltro] : []),
    // Periodo: el selector de mes/trimestre es un atajo para rellenar el rango de aprobación; el rango a
    // mano sigue mandando. No cabe en `CampoFiltro` (dos controles sobre un mismo valor): celda libre.
    {
      tipo: 'libre', rotulo: 'Periodo', texto: textoRango(aprobacion), puesto: !!(aprobacion.desde || aprobacion.hasta),
      quitar: () => onCambio({ aprobadoDesde: '', aprobadoHasta: '' }),
      contenido: (
        <>
          <SelectorPeriodo tipo={filtros.tipoPeriodo} onTipo={(tipoPeriodo) => onCambio({ tipoPeriodo })}
            valor={aprobacion} onCambio={(r) => onCambio({ aprobadoDesde: r.desde, aprobadoHasta: r.hasta })} />
          <RangoFechas etiqueta="Rango personalizado" valor={aprobacion}
            onCambio={(r) => onCambio({ aprobadoDesde: r.desde, aprobadoHasta: r.hasta })} />
        </>
      ),
    },
    {
      tipo: 'multi', rotulo: 'Estado', opciones: (facetas?.estados ?? []).map((e) => ({ value: e, label: e })),
      seleccion: filtros.estados, onCambio: (estados) => onCambio({ estados }), todos: 'Todos', nombreGrupo: 'Estados del trámite',
    },
    {
      tipo: 'multi', rotulo: 'OT', opciones: (facetas?.organismos ?? []).map((o) => ({ value: o.valor, label: o.nombre })),
      seleccion: filtros.organismos, onCambio: (organismos) => onCambio({ organismos }), todos: 'Todos', nombreGrupo: 'Organismos de tránsito',
    },
    {
      tipo: 'unica', rotulo: 'Tipo de trámite', opciones: [{ value: '', label: 'Todos' }, ...(facetas?.tipos ?? []).map((t) => ({ value: t, label: t }))],
      valor: filtros.tipo, onCambio: (tipo) => onCambio({ tipo }), ariaLabel: (t) => `Filtrar por tipo de trámite: ${t}`,
    },
    { tipo: 'fechas', rotulo: 'Creación', valor: { desde: filtros.desde, hasta: filtros.hasta }, onCambio: (r) => onCambio({ desde: r.desde, hasta: r.hasta }) },
  ];
  const casillas: CasillaFiltro[] = [
    { id: 'soportes', rotulo: 'Solo con soportes completos', ayuda: AYUDA_SOPORTES, marcada: filtros.docCompleta, onCambio: (v) => onCambio({ docCompleta: v }) },
    { id: 'diferencias', rotulo: ROTULO_CON_DIFERENCIAS, ayuda: AYUDA_CON_DIFERENCIAS, marcada: filtros.conDiferencias, onCambio: (v) => onCambio({ conDiferencias: v }) },
    { id: 'costo', rotulo: ROTULO_COSTO_SIN_CONFIGURAR, ayuda: AYUDA_COSTO_SIN_CONFIGURAR, marcada: filtros.costoProveedorSinConfigurar, onCambio: (v) => onCambio({ costoProveedorSinConfigurar: v }) },
  ];

  return (
    <>
      {/* Épica 14821: las pastillas de etapa van encima de la tarjeta de filtros. */}
      <div className="mb-3">
      <FlitPillGroup label="Etapa del cobro" desplazable>
          {ETAPAS.map((e) => (
            <button key={e.v} type="button" title={e.ayuda} onClick={() => onCambio({ etapa: e.v })}
              aria-pressed={filtros.etapa === e.v}
              className="flit-focus inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[999px] px-3 text-xs font-semibold transition-colors hover:bg-[var(--kit-hover)]"
              style={flitPillBtn(filtros.etapa === e.v)}>
              {e.label}
              {resumen && e.cuenta && (
                <span className="rounded-[999px] px-1.5 py-0.5 text-[10px] tabular-nums"
                  style={{ background: 'var(--color-surface)', color: 'var(--color-text-secondary)' }}>
                  {e.cuenta(resumen).toLocaleString('es-CO')}
                </span>
              )}
            </button>
          ))}
        </FlitPillGroup>
      </div>
      <AcordeonFiltros texto={filtros.buscar} setTexto={(buscar) => onCambio({ buscar })}
        placeholder="Placa, VIN o trámite FLIT…" ariaBuscar="Buscar"
        celdas={celdas} casillas={casillas} hayFiltros={hayFiltros} limpiarFiltros={onLimpiar} />
    </>
  );
}
