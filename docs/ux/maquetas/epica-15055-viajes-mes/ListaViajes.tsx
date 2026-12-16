// SOLO MAQUETA (B3, ADR-0065) — la sección «Viajes adicionales» dentro del detalle del trámite. Cada fila dice el motivo,
// quién hizo el viaje y cuánto se cobra. Con el trámite liquidado o facturado, un aviso dice qué hacer y cada fila lleva el
// candado con la causa donde iría «Quitar».
import { useState } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import InlineAlert from '@/components/flit/InlineAlert';
import StatusChip from '@/components/flit/StatusChip';
import { flitBtnDanger, flitBtnPrimary, flitBtnSecondarySm } from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { formatoPlaca } from '@/components/flit/Placa';
import { TINTA_1, TINTA_2 } from '@/components/flito/logistica/hoy/piezasHoy';
import { pesos } from '@/lib/pesos';
import { TRAMITE, VIAJES, VISTA, type Viaje } from './mocks';

const BORDE = 'border-[color:var(--color-divider)]';
const bloqueo = VISTA === 'lista-liquidado' ? 'Liquidado' : VISTA === 'lista-facturado' ? 'Facturado' : null;
const viajes = VISTA === 'lista-vacia' ? [] : VIAJES;

function Dato({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return <div><span className={`text-xs ${TINTA_2}`}>{rotulo}</span><div>{children}</div></div>;
}

function Fila({ v }: { v: Viaje }) {
  const [quitando, setQuitando] = useState(VISTA === 'lista-quitar' && v.numero === 4);
  if (quitando) {
    return (
      <li className={`border-b py-3 last:border-b-0 ${BORDE}`}>
        <div className="rounded-[9px] border border-[color:var(--color-border-control)] p-3">
          <p className={`m-0 text-sm ${TINTA_1}`}>Se quita el viaje {v.numero}, de {pesos(v.valor)}, y deja de cobrarse. Un viaje no se edita: para corregirlo, quítelo y regístrelo de nuevo.</p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button type="button" className={flitBtnSecondarySm} onClick={() => setQuitando(false)}>Cancelar</button>
            <button type="button" className={`${flitBtnDanger} !h-8 !px-4 !text-[0.8125rem]`}>Quitar viaje</button>
          </div>
        </div>
      </li>
    );
  }
  return (
    <li className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-b py-3 text-sm last:border-b-0 ${BORDE}`}>
      <div className="min-w-0">
        <p className={`m-0 font-semibold ${TINTA_1}`}>Viaje {v.numero} · {v.motivo}</p>
        {v.detalle && <p className={`m-0 ${TINTA_1}`}>{v.detalle}</p>}
        <p className={`m-0 mt-0.5 ${TINTA_1}`}>
          <span className={TINTA_2}>Lo hizo: </span>
          {v.quien ? <>{v.quien}{v.tercero && <span className={TINTA_2}> (tercero)</span>}</> : <span className={TINTA_2}>Sin registrar</span>}
        </p>
        <p className={`m-0 mt-0.5 text-xs ${TINTA_2}`}>{v.fijacion} · {v.por}, {v.fecha}</p>
      </div>
      <div className="flex flex-col items-end gap-2">
        <span className={`font-semibold tabular-nums ${TINTA_1}`}>{pesos(v.valor)}</span>
        {bloqueo
          ? <span className={`inline-flex items-center gap-1.5 py-1 text-[0.8125rem] ${TINTA_2}`}><Icono nombre="candado" size={14} />{bloqueo}</span>
          : <button type="button" className={flitBtnSecondarySm} aria-label={`Quitar viaje ${v.numero}`} onClick={() => setQuitando(true)}>Quitar</button>}
      </div>
    </li>
  );
}

export default function DetalleConViajes({ onRegistrar, onCerrar }: { onRegistrar: () => void; onCerrar: () => void }) {
  const total = viajes.reduce((s, v) => s + v.valor, 0);
  return (
    <FlitModal title={`Licencia · ${formatoPlaca(TRAMITE.placa)}`} onClose={onCerrar} wide icono="documento">
      <div className="mb-4 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <Dato rotulo="Trámite FLIT">{TRAMITE.idFlit}</Dato>
        <Dato rotulo="Empresa">{TRAMITE.compania}</Dato>
        <Dato rotulo="Secretaría">Secretaría de Movilidad de Manizales</Dato>
        <Dato rotulo="Estado"><StatusChip tone="active">Recogido</StatusChip></Dato>
      </div>
      <section aria-labelledby="viajes" className="border-t border-[color:var(--color-border)] pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 id="viajes" className={`m-0 text-base font-semibold ${TINTA_1}`}>Viajes adicionales</h3>
          {viajes.length > 0 && (
            <p role="status" className={`m-0 text-sm ${TINTA_1}`}>{viajes.length} viajes · <strong className="tabular-nums">{pesos(total)}</strong></p>
          )}
        </div>
        <p className={`mx-0 mb-3 mt-1 text-xs ${TINTA_2}`}>Se le cobran al cliente aparte del viaje 1, que va en la logística del trámite.</p>

        {bloqueo && (
          <InlineAlert tono="info" titulo={bloqueo === 'Liquidado' ? 'El trámite está liquidado' : 'El trámite está facturado'}>
            <p className="m-0">{bloqueo === 'Liquidado'
              ? 'No se pueden registrar ni quitar viajes. Para cambiarlos, reverse la liquidación en «Reporte de costos».'
              : 'No se pueden registrar ni quitar viajes, y la liquidación ya no se puede reversar.'}</p>
          </InlineAlert>
        )}
        {viajes.length === 0
          ? <p className={`m-0 rounded-[9px] border border-dashed border-[color:var(--color-border)] px-4 py-5 text-center text-sm ${TINTA_2}`}>Este trámite no tiene viajes adicionales. Si hubo otro viaje, regístrelo aquí.</p>
          : <ul className="m-0 list-none p-0">{viajes.map((v) => <Fila key={v.id} v={v} />)}</ul>}
        {!bloqueo && (
          <div className="mt-4 flex justify-end">
            <button type="button" className={`${flitBtnPrimary} max-sm:w-full`} onClick={onRegistrar}>Registrar viaje adicional</button>
          </div>
        )}
      </section>
    </FlitModal>
  );
}
