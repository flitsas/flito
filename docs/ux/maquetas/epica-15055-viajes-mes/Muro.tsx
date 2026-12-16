// SOLO MAQUETA (B3, ADR-0065) — el muro de B2 con lo nuevo: la columna «Viajes adicionales» y la acción «Registrar viaje
// adicional…» en el ⋮. Cuando no se puede, la opción se ve, no se elige y dice por qué. La logística de la compañía pasa a
// segunda línea para hacerle sitio a la columna. Lo demás es el muro real (`logistica/muro/`), calcado.
import { useState } from 'react';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import CampoFiltro from '@/components/flit/CampoFiltro';
import FiltroSegmentado from '@/components/flit/FiltroSegmentado';
import GradientButton from '@/components/flit/GradientButton';
import MenuFila from '@/components/flit/MenuFila';
import Paginacion from '@/components/flit/Paginacion';
import Placa, { formatoPlaca } from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import { FlitCard, flitInp } from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { Dos } from './Dos';
import { ROTULO, TINTA_1, TINTA_2 } from '@/components/flito/logistica/hoy/piezasHoy';
import { plural } from '@/lib/recogidaHoy';
import { pesos } from '@/lib/pesos';
import { FILAS_MURO, type FilaMuro } from './mocks';

const POR_QUE: Record<NonNullable<FilaMuro['bloqueo']>, string> = {
  liquidado: 'El trámite está liquidado. Reverse la liquidación en «Reporte de costos».',
  facturado: 'El trámite está facturado.',
  no_entra: 'El trámite no entra a la cuenta.',
};
const ANCLA = 'flex min-w-0 flex-col items-end gap-0.5 text-right lg:items-start lg:text-left';

function CeldaViajes({ f }: { f: FilaMuro }) {
  if (!f.viajes) return <><span aria-hidden="true">—</span><span className="sr-only">No aplica</span></>;
  const { cantidad, total, ultimo } = f.viajes;
  return (
    <span className={ANCLA}>
      {ultimo ? (
        <>
          <span className={TINTA_1}>{plural(cantidad, 'viaje', 'viajes')} · <span className="tabular-nums">{pesos(total)}</span></span>
          <span className={`text-xs ${TINTA_2}`}>{cantidad > 1 ? `Último: ${ultimo.motivo}, ${pesos(ultimo.valor)}` : ultimo.motivo}</span>
          <span className={`text-xs ${TINTA_2}`}>{ultimo.quien ?? 'Sin registrar quién lo hizo'}</span>
        </>
      ) : <span className={TINTA_2}>Ninguno</span>}
      {(f.bloqueo === 'liquidado' || f.bloqueo === 'facturado') && (
        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${TINTA_1}`}>
          <Icono nombre="candado" size={12} />{f.bloqueo === 'liquidado' ? 'Trámite liquidado' : 'Trámite facturado'}
        </span>
      )}
    </span>
  );
}

export default function Muro({ onRegistrar }: { onRegistrar: () => void }) {
  const [filtro, setFiltro] = useState('todos');
  const columnas: ColumnaTabla<FilaMuro>[] = [
    { key: 'placa', header: 'Placa', render: (f) => <Placa placa={f.placa} /> },
    { key: 'tramite', header: 'Trámite', render: (f) => <Dos arriba={f.tipo} abajo={f.idFlit} /> },
    { key: 'estado', header: 'Estado', render: (f) => f.estado },
    { key: 'compania', header: 'Compañía', render: (f) => <Dos arriba={f.compania} abajo={f.prendida ? 'Logística prendida' : 'Logística apagada'} /> },
    {
      key: 'cuenta', header: 'En la cuenta',
      render: (f) => (
        <span className={`${ANCLA} !gap-1`}>
          {!f.cuenta.entra ? <StatusChip tone="neutral">No entra</StatusChip>
            : f.cuenta.agregada ? <StatusChip tone="active">Ya entra · agregada</StatusChip> : <StatusChip tone="success">Ya entra</StatusChip>}
          {(f.cuenta.entra ? f.cuenta.agregada : f.cuenta.motivo) && <span className={`text-xs ${TINTA_2}`}>{f.cuenta.entra ? f.cuenta.agregada : f.cuenta.motivo}</span>}
        </span>
      ),
    },
    { key: 'viajes', header: 'Viajes adicionales', render: (f) => <CeldaViajes f={f} /> },
    {
      key: 'acciones', header: <span className="sr-only">Acciones</span>, etiqueta: 'Acciones', acciones: true,
      render: (f) => (
        <MenuFila etiqueta={`Acciones de ${formatoPlaca(f.placa)}, ${f.tipo} ${f.idFlit}`} opciones={[
          { id: 'viaje', texto: 'Registrar viaje adicional…', deshabilitada: !!f.bloqueo, motivo: f.bloqueo ? POR_QUE[f.bloqueo] : undefined, onElegir: onRegistrar },
          ...(f.cuenta.entra && f.cuenta.agregada ? [{ id: 'quitar', texto: 'Quitar de la cuenta…', onElegir: () => undefined }] : []),
        ]} />
      ),
    },
  ];
  return (
    <div className="space-y-4">
      <FlitCard>
        <h3 className={`mx-0 mb-3 mt-0 text-base font-semibold ${TINTA_1}`}>Agregar una placa a la cuenta</h3>
        <form noValidate onSubmit={(e) => e.preventDefault()} className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-64">
            <label htmlFor="muro-placa" className={ROTULO}>Placa</label>
            <input id="muro-placa" className={`${flitInp} uppercase tracking-wider`} autoComplete="off" />
          </div>
          <GradientButton type="submit" className="max-sm:w-full">Agregar a la cuenta</GradientButton>
          <p className={`m-0 w-full text-xs ${TINTA_2}`}>Para un trámite entregado o aprobado que no entra a la cuenta, por ejemplo de una compañía con la logística apagada. Los espacios y el guion no importan.</p>
        </form>
      </FlitCard>
      <section aria-label="Muro de la cuenta" className="card mt-0! space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <FiltroSegmentado ariaLabel="Filtrar el muro" valor={filtro} onCambio={setFiltro} opciones={[
            { valor: 'todos', etiqueta: 'Todos (7)' }, { valor: 'entregados', etiqueta: 'Entregados (3)' }, { valor: 'aprobados', etiqueta: 'Aprobados (4)' },
            { valor: 'no', etiqueta: 'No entran (2)' }, { valor: 'si', etiqueta: 'Ya entran (5)' },
          ]} />
          <div className="w-full sm:w-[200px]">
            <CampoFiltro tipo="unica" rotulo="Periodo" valor="" onCambio={() => undefined} opciones={[{ value: '', label: 'Últimos 30 días' }, { value: '60', label: 'Últimos 60 días' }]} />
          </div>
        </div>
        <DataTable ariaLabel="Muro de la cuenta" columnas={columnas} filas={FILAS_MURO} getKey={(f) => f.id} />
        <Paginacion total={7} page={1} totalPaginas={1} sustantivo="trámites" singular="trámite" onPrev={() => undefined} onNext={() => undefined} />
      </section>
    </div>
  );
}
