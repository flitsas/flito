// Épica #15055, B2 y B3 (ADR-0064 / ADR-0065) — la tabla del muro: una fila por trámite. Columna «Viajes adicionales»
// y, en el ⋮, «Ver viajes adicionales», «Registrar viaje adicional…» (con porqué si está bloqueado) y «Quitar…».
import type { ReactNode } from 'react';
import type { FilaMuroCuentaDto } from '@operaciones/shared-types';
import { pesos } from '../../../../lib/pesos';
import { fechaCorta, plural } from '../../../../lib/recogidaHoy';
import { SIN_REGISTRAR, textoLoHizo } from '../../../../lib/viajesLogistica';
import DataTable, { type ColumnaTabla } from '../../../flit/DataTable';
import { Icono } from '../../../flit/kit/Icono';
import MenuFila, { type OpcionMenuFila } from '../../../flit/MenuFila';
import Placa from '../../../flit/Placa';
import StatusChip from '../../../flit/StatusChip';
import { DosLineas, TINTA_1, TINTA_2 } from '../hoy/piezasHoy';
import {
  ESTADO_FLIT, MOTIVO_NO_ENTRA, POR_QUE_REGISTRAR, companiaDe, logisticaDe, placaDe, tramiteDe,
} from './textosMuro';

const esAgregada = (f: FilaMuroCuentaDto) => f.enCuenta.entra && f.enCuenta.via === 'agregada';
const ANCLA = 'flex min-w-0 flex-col items-end gap-0.5 text-right lg:items-start lg:text-left';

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

function CeldaViajes({ fila }: { fila: FilaMuroCuentaDto }) {
  const v = fila.viajesAdicionales;
  if (v === null) {
    return <><span aria-hidden="true">—</span><span className="sr-only">No aplica</span></>;
  }
  const quien = v.ultimo ? textoLoHizo(v.ultimo) : null;
  return (
    <span className={ANCLA}>
      {v.ultimo ? (
        <>
          <span className={TINTA_1}>
            {plural(v.cantidad, 'viaje', 'viajes')} · <span className="tabular-nums">{pesos(v.total)}</span>
          </span>
          <span className={`text-xs ${TINTA_2}`}>
            {v.cantidad > 1
              ? `Último: ${v.ultimo.motivoNombre}, ${pesos(v.ultimo.valor)}`
              : v.ultimo.motivoNombre}
          </span>
          <span className={`text-xs ${TINTA_2}`}>
            {quien === SIN_REGISTRAR ? 'Sin registrar quién lo hizo' : quien}
          </span>
        </>
      ) : <span className={TINTA_2}>Ninguno</span>}
      {(fila.viajeBloqueado === 'liquidado' || fila.viajeBloqueado === 'facturado') && (
        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${TINTA_1}`}>
          <Icono nombre="candado" size={12} />
          {fila.viajeBloqueado === 'liquidado' ? 'Trámite liquidado' : 'Trámite facturado'}
        </span>
      )}
    </span>
  );
}

export default function TablaMuro({
  filas, reciente, fueraDeVista, puedeOperar, puedeVerViajes, puedeRegistrarViajes, onVerViajes, onRegistrar, onQuitar,
}: {
  filas: FilaMuroCuentaDto[];
  /** El trámite que se acaba de agregar: se señala con texto y con la fila marcada del kit. */
  reciente: string | null;
  /** Lo recién agregado no está en esta página, filtro o ventana: va de primero y lo dice. */
  fueraDeVista: boolean;
  puedeOperar: boolean;
  /** Columna «Viajes adicionales» (`logistica.viajes.ver`). */
  puedeVerViajes: boolean;
  /** «Registrar viaje adicional…» en el ⋮. */
  puedeRegistrarViajes: boolean;
  onVerViajes?: (tramiteId: string) => void;
  onRegistrar: (f: FilaMuroCuentaDto) => void;
  onQuitar: (f: FilaMuroCuentaDto) => void;
}) {
  const nota = (f: FilaMuroCuentaDto) => {
    if (f.tramiteId !== reciente) return null;
    return fueraDeVista ? 'Recién agregada · fuera de esta vista' : 'Recién agregada';
  };
  const opciones = (f: FilaMuroCuentaDto): OpcionMenuFila[] => {
    const ops: OpcionMenuFila[] = [];
    if (onVerViajes) {
      ops.push({ id: 'viajes', texto: 'Ver viajes adicionales', onElegir: () => onVerViajes(f.tramiteId) });
    }
    if (puedeRegistrarViajes && puedeVerViajes) {
      const bloqueo = f.viajeBloqueado;
      ops.push({
        id: 'registrar',
        texto: 'Registrar viaje adicional…',
        deshabilitada: !!bloqueo,
        motivo: bloqueo ? POR_QUE_REGISTRAR[bloqueo] : undefined,
        onElegir: () => onRegistrar(f),
      });
    }
    if (puedeOperar && esAgregada(f)) {
      ops.push({ id: 'quitar', texto: 'Quitar de la cuenta…', onElegir: () => onQuitar(f) });
    }
    return ops;
  };
  const columnas: ColumnaTabla<FilaMuroCuentaDto>[] = [
    { key: 'placa', header: 'Placa', render: (f) => (f.placa ? <Placa placa={f.placa} /> : <span className={TINTA_2}>Sin placa</span>) },
    { key: 'tramite', header: 'Trámite', render: (f) => <DosLineas arriba={f.tipoTramite ?? 'Trámite'} abajo={f.idFlit} /> },
    { key: 'estado', header: 'Estado', render: (f) => ESTADO_FLIT[f.estadoFlit] },
    {
      key: 'compania', header: 'Compañía',
      render: (f) => {
        const log = logisticaDe(f);
        return log ? <DosLineas arriba={companiaDe(f)} abajo={log} /> : companiaDe(f);
      },
    },
    { key: 'cuenta', header: 'En la cuenta', render: (f) => <EnLaCuenta fila={f} nota={nota(f)} /> },
    ...(puedeVerViajes ? [{
      key: 'viajes', header: 'Viajes adicionales',
      render: (f: FilaMuroCuentaDto) => <CeldaViajes fila={f} />,
    }] : []),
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
