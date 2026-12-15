// Épica #15055, B2 y B3 (ADR-0064) — la tabla del muro: una fila por trámite. En el menú de la fila, «Ver viajes
// adicionales» sale en todas (a quien los ve) y «Quitar de la cuenta…», solo en lo agregado a mano (`via: 'agregada'`).
// Sin ninguna acción en la página, la columna no se pinta.
import type { ReactNode } from 'react';
import type { FilaMuroCuentaDto } from '@operaciones/shared-types';
import DataTable, { type ColumnaTabla } from '../../../flit/DataTable';
import MenuFila, { type OpcionMenuFila } from '../../../flit/MenuFila';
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

export default function TablaMuro({ filas, reciente, fueraDeVista, puedeOperar, onVerViajes, onQuitar }: {
  filas: FilaMuroCuentaDto[];
  /** El trámite que se acaba de agregar: se señala con texto y con la fila marcada del kit. */
  reciente: string | null;
  /** Lo recién agregado no está en esta página, filtro o ventana: va de primero y lo dice. */
  fueraDeVista: boolean;
  puedeOperar: boolean;
  onVerViajes?: (tramiteId: string) => void;
  onQuitar: (f: FilaMuroCuentaDto) => void;
}) {
  const nota = (f: FilaMuroCuentaDto) => {
    if (f.tramiteId !== reciente) return null;
    return fueraDeVista ? 'Recién agregada · fuera de esta vista' : 'Recién agregada';
  };
  const opciones = (f: FilaMuroCuentaDto): OpcionMenuFila[] => [
    ...(onVerViajes ? [{ id: 'viajes', texto: 'Ver viajes adicionales', onElegir: () => onVerViajes(f.tramiteId) }] : []),
    ...(puedeOperar && esAgregada(f) ? [{ id: 'quitar', texto: 'Quitar de la cuenta…', onElegir: () => onQuitar(f) }] : []),
  ];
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
    ...(filas.some((f) => opciones(f).length > 0) ? [{
      key: 'acciones', header: <span className="sr-only">Acciones</span>, etiqueta: 'Acciones', acciones: true,
      render: (f: FilaMuroCuentaDto) => (opciones(f).length > 0
        ? <MenuFila etiqueta={`Acciones de ${placaDe(f)}, ${tramiteDe(f)}`} opciones={opciones(f)} />
        : null),
    }] : []),
  ];
  return (
    <DataTable ariaLabel="Muro de la cuenta" columnas={columnas} filas={filas} getKey={(f) => f.tramiteId}
      filaMarcada={(f) => f.tramiteId === reciente} />
  );
}
