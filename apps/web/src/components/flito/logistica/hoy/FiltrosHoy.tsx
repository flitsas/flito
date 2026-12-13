// Épica #15021 (bloque 1) — barra de filtros de «Pendientes» (spec UX §4.3, diseño §3.8). Una sola altura (h-10),
// `flex-wrap`, y en celular el botón «Filtros» del kit. Los filtros viven en el estado de la página: nada viaja en la URL
// (regla 14). Cambiar un filtro vacía la selección (D-UX-5): lo hace la página. «Agrupar por» no cuenta como filtro.
// «Situación: Los gestiona el cliente» (N18, resuelto por el hilo) trae también lo marcado hace más de 30 días.
import CampoFiltro, { type OpcionFiltro } from '../../../flit/CampoFiltro';
import FiltrosPlegables from '../../../flit/FiltrosPlegables';
import GradientButton from '../../../flit/GradientButton';
import { cuantosFiltros, type Agrupar, type FiltrosHoy as Filtros } from '../../../../lib/recogidaHoy';

const CELDA = 'w-full sm:w-auto sm:min-w-[200px]';
const OPCIONES_AGRUPAR: OpcionFiltro[] = [{ value: '', label: 'Compañía' }, { value: 'ot', label: 'OT' }, { value: 'ninguno', label: 'Ninguno' }];
const OPCIONES_SITUACION: OpcionFiltro[] = [{ value: '', label: 'Todas' }, { value: 'in_house', label: 'Los gestiona el cliente' }];

export default function FiltrosHoy({ filtros, agrupar, companias, pares, licencias, placas, conAlerta, onCambiar, onAlerta, onAgrupar, onLimpiar }: {
  filtros: Filtros;
  agrupar: Agrupar;
  /** Opciones con su conteo de pendientes: «Flota Demo S.A.S. (5)». */
  companias: OpcionFiltro[];
  /** «Tránsito de Loma Verde · Logística Andina (5)»: solo las OT con pendientes. */
  pares: OpcionFiltro[];
  licencias: number;
  placas: number;
  conAlerta: number;
  onCambiar: (cambio: Partial<Filtros>) => void;
  onAlerta: (si: boolean) => void;
  onAgrupar: (a: Agrupar) => void;
  onLimpiar: () => void;
}) {
  const activos = cuantosFiltros(filtros);
  /** «Documento» solo si hay pendientes de los dos tipos o si ya se está filtrando por él (dec. 4). */
  const conDocumento = (licencias > 0 && placas > 0) || !!filtros.documento;
  return (
    <div className="flex flex-wrap items-end gap-3" role="group" aria-label="Filtros de pendientes">
      <FiltrosPlegables activos={activos} modo="linea">
        <div className={CELDA}>
          <CampoFiltro tipo="multi" rotulo="Compañía" todos="Todas" nombreGrupo="Compañías" opciones={companias}
            seleccion={filtros.companias.map(String)} onCambio={(v) => onCambiar({ companias: v.map(Number) })} />
        </div>
        <div className={CELDA}>
          <CampoFiltro tipo="multi" rotulo="OT" todos="Todas" nombreGrupo="OT: organismo y proveedor" opciones={pares}
            seleccion={filtros.pares} onCambio={(v) => onCambiar({ pares: v })} />
        </div>
        <div className={CELDA}>
          <CampoFiltro tipo="fechas" rotulo="Creación del trámite" valor={filtros.creado} onCambio={(r) => onCambiar({ creado: r })} />
        </div>
        {conDocumento && (
          <div className={CELDA}>
            <CampoFiltro tipo="unica" rotulo="Documento" valor={filtros.documento}
              opciones={[
                { value: '', label: 'Todos' },
                { value: 'licencia_transito', label: `Licencia de tránsito (${licencias})` },
                { value: 'placa', label: `Placa (${placas})` },
              ]}
              onCambio={(v) => onCambiar({ documento: v === 'licencia_transito' || v === 'placa' ? v : '' })} />
          </div>
        )}
        <div className={CELDA}>
          <CampoFiltro tipo="unica" rotulo="Alerta" valor={filtros.alerta ? 'alerta' : ''}
            opciones={[{ value: '', label: 'Todos' }, { value: 'alerta', label: `Con alerta (${conAlerta})` }]}
            onCambio={(v) => onAlerta(v === 'alerta')} />
        </div>
        <div className={CELDA}>
          <CampoFiltro tipo="unica" rotulo="Situación" valor={filtros.situacion} opciones={OPCIONES_SITUACION}
            onCambio={(v) => onCambiar({ situacion: v === 'in_house' ? 'in_house' : '' })} />
        </div>
        <div className={CELDA}>
          <CampoFiltro tipo="unica" rotulo="Agrupar por" opciones={OPCIONES_AGRUPAR} valor={agrupar === 'compania' ? '' : agrupar}
            ariaLabel={(t) => `Agrupar por: ${t}`} onCambio={(v) => onAgrupar(v === 'ot' || v === 'ninguno' ? v : 'compania')} />
        </div>
        {activos > 0 && <GradientButton type="button" variant="ghost" onClick={onLimpiar}>Limpiar filtros</GradientButton>}
      </FiltrosPlegables>
    </div>
  );
}
