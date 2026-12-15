// SOLO MAQUETA (B3, ADR-0065) — «Mes del proveedor», dentro de «Cuenta». Solo consulta. Lo que se vino a ver: cuánto se les
// cobró a los clientes por los viajes adicionales que hizo un proveedor en un mes. Aparte, con su propio total, los que
// hicieron terceros: no dependen del proveedor elegido ni se suman a él.
import { useState } from 'react';
import CampoFiltro from '@/components/flit/CampoFiltro';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import Placa from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import { Dos } from './Dos';
import { TINTA_1, TINTA_2 } from '@/components/flito/logistica/hoy/piezasHoy';
import { plural } from '@/lib/recogidaHoy';
import { pesos } from '@/lib/pesos';
import { LINEAS_PROVEEDOR, LINEAS_TERCEROS, PROV_NORTE, PROV_SUR, VISTA, totalDe, type LineaMes } from './mocks';

const MESES = ['Diciembre de 2026', 'Noviembre de 2026', 'Octubre de 2026', 'Septiembre de 2026'];

const COLUMNAS = (terceros: boolean): ColumnaTabla<LineaMes>[] => [
  { key: 'placa', header: 'Placa', render: (l) => <Placa placa={l.placa} /> },
  { key: 'tramite', header: 'Trámite', render: (l) => l.idFlit },
  { key: 'compania', header: 'Compañía', render: (l) => l.compania },
  { key: 'motivo', header: 'Motivo', render: (l) => (l.detalle ? <Dos arriba={l.motivo} abajo={l.detalle} /> : l.motivo) },
  ...(terceros ? [{ key: 'transportadora', header: 'Transportadora', render: (l: LineaMes) => l.transportadora }] : []),
  { key: 'fecha', header: 'Registrado', render: (l) => l.fecha },
  {
    key: 'valor', header: 'Cobrado al cliente', align: 'right',
    render: (l) => (l.noSeCobra ? (
      <span className="flex flex-col items-end gap-1">
        <StatusChip tone="neutral">No se cobra</StatusChip>
        <span className={`text-right text-xs max-lg:max-w-[18ch] ${TINTA_2}`}>{l.noSeCobra}</span>
      </span>
    ) : <span className={`tabular-nums ${TINTA_1}`}>{pesos(l.valor)}</span>),
  },
];

function Grupo({ id, titulo, linea, lineas, terceros = false, vacio }: {
  id: string; titulo: string; linea: string; lineas: LineaMes[]; terceros?: boolean; vacio: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="card mt-0! space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-[60ch]">
          <h3 id={id} className={`m-0 text-base font-semibold ${TINTA_1}`}>{titulo}</h3>
          <p className={`mx-0 mb-0 mt-1 text-sm ${TINTA_2}`}>{linea}</p>
        </div>
        <div className="sm:text-right">
          <p className={`m-0 text-[0.8125rem] font-semibold ${TINTA_2}`}>Cobrado a clientes</p>
          <p className={`m-0 font-bold leading-tight tabular-nums ${TINTA_1} ${terceros ? 'text-xl' : 'text-[1.75rem]'}`}>{pesos(totalDe(lineas))}</p>
          <p className={`m-0 text-xs ${TINTA_2}`}>{plural(lineas.length, 'viaje registrado', 'viajes registrados')}</p>
        </div>
      </div>
      {lineas.length === 0 ? vacio : <DataTable ariaLabel={titulo} columnas={COLUMNAS(terceros)} filas={lineas} getKey={(l) => l.id} />}
    </section>
  );
}

function Esqueleto() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando el mes…" className="space-y-4">
      {[5, 2].map((filas) => (
        <div key={filas} className="card mt-0! space-y-3">
          <div className="flex items-start justify-between gap-6">
            <div className="flex-1 space-y-2"><div className="kit-esqueleto h-5 w-56 max-w-full" /><div className="kit-esqueleto h-3 w-80 max-w-full opacity-60" /></div>
            <div className="space-y-2"><div className="kit-esqueleto h-3 w-28" /><div className="kit-esqueleto h-7 w-32" /></div>
          </div>
          {Array.from({ length: filas }, (_, i) => <div key={i} className="kit-esqueleto h-11 w-full opacity-60" />)}
        </div>
      ))}
    </div>
  );
}

export default function Mes() {
  const [mes, setMes] = useState(VISTA === 'mes-vacio' ? MESES[1] : '');
  const [proveedor, setProveedor] = useState(VISTA === 'mes-vacio' ? PROV_SUR : PROV_NORTE);
  const nombreMes = mes || MESES[0];
  const enMes = nombreMes.charAt(0).toLowerCase() + nombreMes.slice(1);
  const vacio = VISTA === 'mes-vacio' || !!mes || proveedor !== PROV_NORTE;
  return (
    <div className="space-y-4">
      <div className="card mt-0! flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-[220px]">
          <CampoFiltro tipo="unica" rotulo="Mes" valor={mes} onCambio={setMes} opciones={MESES.map((m, i) => ({ value: i ? m : '', label: m }))} />
        </div>
        <div className="w-full sm:w-[280px]">
          <CampoFiltro tipo="unica" rotulo="Proveedor" valor={proveedor} onCambio={setProveedor} opciones={[PROV_NORTE, PROV_SUR].map((p) => ({ value: p, label: p }))} />
        </div>
        <p className={`m-0 w-full text-xs sm:w-auto sm:pb-3 ${TINTA_2}`}>Cada viaje cuenta en el mes en que se registró.</p>
      </div>

      {VISTA === 'mes-cargando' ? <Esqueleto /> : VISTA === 'mes-error' ? (
        <div className="card mt-0!"><ErrorVista texto="No pudimos cargar el mes. Revise la conexión e intente de nuevo." onReintentar={() => undefined} /></div>
      ) : (
        <>
          <Grupo id="mes-proveedor" titulo={`${proveedor} · ${enMes}`}
            linea="Es lo que se les cobra a las compañías, no lo que se le paga al proveedor. Incluye viajes de trámites sin liquidar."
            lineas={vacio ? [] : LINEAS_PROVEEDOR}
            vacio={<Vacio texto={`${proveedor} no tiene viajes adicionales registrados en ${enMes}.`} detalle="Elija otro mes u otro proveedor." />} />
          <Grupo id="mes-terceros" terceros titulo={`Hechos por terceros · ${enMes}`}
            linea="Viajes de transportadoras que no son proveedores de FLITO. No se suman a ningún proveedor."
            lineas={vacio && VISTA === 'mes-vacio' ? [] : LINEAS_TERCEROS}
            vacio={<p className={`m-0 text-sm ${TINTA_2}`}>Ningún tercero hizo viajes adicionales en {enMes}.</p>} />
          <p className={`mx-0 mb-0 mt-0 text-xs ${TINTA_2}`}>
            Cifras del 15 dic 2026, 10:32 a. m. Cambian si se registra o se quita un viaje. Los viajes sin registrar quién los hizo no salen aquí.
          </p>
        </>
      )}
    </div>
  );
}
