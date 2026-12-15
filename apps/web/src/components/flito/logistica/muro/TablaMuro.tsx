// Épica #15055, B2 (ADR-0064) — la tabla del muro: una fila por trámite. La única acción de fila es «Quitar de la
// cuenta», y solo en lo agregado a mano (`via: 'agregada'`): la columna no se pinta si en la página no hay ninguno.
import type { ReactNode } from 'react';
import type { FilaMuroCuentaDto } from '@operaciones/shared-types';
import DataTable, { type ColumnaTabla } from '../../../flit/DataTable';
import MenuFila from '../../../flit/MenuFila';
import Placa from '../../../flit/Placa';
import StatusChip from '../../../flit/StatusChip';
import { fechaCorta } from '../../../../lib/recogidaHoy';
import { DosLineas, TINTA_2 } from '../hoy/piezasHoy';
import { ESTADO_FLIT, MOTIVO_NO_ENTRA, companiaDe, placaDe, tramiteDe } from './textosMuro';

const esAgregada = (f: FilaMuroCuentaDto) => f.enCuenta.entra && f.enCuenta.via === 'agregada';

function EnLaCuenta({ fila, nota }: { fila: FilaMuroCuentaDto; nota: string | null }) {
  const c = fila.enCuenta;
  let chip: ReactNode;
  let detalle: string | null = null;
  if (!c.entra) {
    chip = <StatusChip tone="neutral">No entra</StatusChip>;
    detalle = MOTIVO_NO_ENTRA[c.motivo];
  } else if (c.via === 'agregada') {
    chip = <StatusChip tone="active">Ya entra · agregada</StatusChip>;
    detalle = `Agregada por ${c.agregadaPorNombre} el ${fechaCorta(c.agregadaEn)}`;
  } else {
    chip = <StatusChip tone="success">Ya entra</StatusChip>;
  }
  return (
    <span className="flex min-w-0 flex-col items-end gap-1 text-right lg:items-start lg:text-left">
      {chip}
      {detalle && <span className={`text-xs ${TINTA_2}`}>{detalle}</span>}
      {nota && <span className="text-xs font-semibold text-[color:var(--color-text-primary)]">{nota}</span>}
    </span>
  );
}

export default function TablaMuro({ filas, reciente, fueraDeVista, puedeOperar, onQuitar }: {
  filas: FilaMuroCuentaDto[];
  /** El trámite que se acaba de agregar: se señala con texto y con la fila marcada del kit. */
  reciente: string | null;
  /** Lo recién agregado no está en esta página, filtro o ventana: va de primero y lo dice. */
  fueraDeVista: boolean;
  puedeOperar: boolean;
  onQuitar: (f: FilaMuroCuentaDto) => void;
}) {
  const nota = (f: FilaMuroCuentaDto) => {
    if (f.tramiteId !== reciente) return null;
    return fueraDeVista ? 'Recién agregada · fuera de esta vista' : 'Recién agregada';
  };
  const columnas: ColumnaTabla<FilaMuroCuentaDto>[] = [
    { key: 'placa', header: 'Placa', render: (f) => (f.placa ? <Placa placa={f.placa} /> : <span className={TINTA_2}>Sin placa</span>) },
    { key: 'tramite', header: 'Trámite', render: (f) => <DosLineas arriba={f.tipoTramite ?? 'Trámite'} abajo={f.idFlit} /> },
    { key: 'estado', header: 'Estado', render: (f) => ESTADO_FLIT[f.estadoFlit] },
    { key: 'compania', header: 'Compañía', render: companiaDe },
    {
      key: 'logistica', header: 'Logística',
      render: (f) => (f.logistica ? (f.logistica === 'prendida' ? 'Prendida' : 'Apagada') : <><span aria-hidden="true">—</span><span className="sr-only">Sin compañía</span></>),
    },
    { key: 'cuenta', header: 'En la cuenta', render: (f) => <EnLaCuenta fila={f} nota={nota(f)} /> },
    ...(puedeOperar && filas.some(esAgregada) ? [{
      key: 'acciones', header: <span className="sr-only">Acciones</span>, etiqueta: 'Acciones', acciones: true,
      render: (f: FilaMuroCuentaDto) => (esAgregada(f) ? (
        <MenuFila etiqueta={`Acciones de ${placaDe(f)}, ${tramiteDe(f)}`}
          opciones={[{ id: 'quitar', texto: 'Quitar de la cuenta…', onElegir: () => onQuitar(f) }]} />
      ) : null),
    }] : []),
  ];
  return (
    <DataTable ariaLabel="Muro de la cuenta" columnas={columnas} filas={filas} getKey={(f) => f.tramiteId}
      filaMarcada={(f) => f.tramiteId === reciente} />
  );
}
