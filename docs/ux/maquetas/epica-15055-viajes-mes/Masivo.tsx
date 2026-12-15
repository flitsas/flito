// SOLO MAQUETA (B3, ADR-0065) — «Configuración › Viajes adicionales»: registro por placa. Lo nuevo es el motivo del catálogo
// y quién hizo los viajes, comunes a toda la tanda; por defecto, el proveedor de cada compañía. El resultado dice quién quedó
// en cada placa, por qué no entró cada rechazada y cuáles ya tenían un envío cobrado.
import { useState } from 'react';
import InlineAlert from '@/components/flit/InlineAlert';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import DataTable from '@/components/flit/DataTable';
import Placa from '@/components/flit/Placa';
import {
  FlitCard, flitBtnIconoSm, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm, flitInp,
} from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { Opcion } from '@/components/flito/logistica/piezasTramos';
import { ROTULO, TINTA_1, TINTA_2 } from '@/components/flito/logistica/hoy/piezasHoy';
import { pesos } from '@/lib/pesos';
import { PROV_NORTE, PROV_SUR, TERCERO, VISTA } from './mocks';
import { CampoMotivo, CampoTercero, SelectProveedor } from './ModalRegistrar';

const FILAS = [['ZZA101', '45000'], ['ZZB202', '45000'], ['ZZD505', '60000'], ['ZZF808', '45000'], ['ZZH313', '45000'], ['ZZJ414', '45000']];
const CREADOS = [
  { placa: 'ZZA101', idFlit: 'F-20101', numero: 5, quien: PROV_NORTE, valor: 45_000 },
  { placa: 'ZZD505', idFlit: 'F-20152', numero: 3, quien: PROV_SUR, valor: 60_000, envio: true },
  { placa: 'ZZF808', idFlit: 'F-20181', numero: 2, quien: PROV_NORTE, valor: 45_000 },
];
const RECHAZADOS = [
  { placa: 'ZZB202', texto: 'El trámite está liquidado. Para registrar el viaje, reverse la liquidación en «Reporte de costos».' },
  { placa: 'ZZH313', texto: 'La compañía no tiene proveedor de logística. Registre esta placa eligiendo quién hizo el viaje.' },
  { placa: 'ZZJ414', texto: 'La placa tiene varios trámites (F-20160 y F-20171). Registre el viaje desde el detalle del que corresponda.' },
];

function Resultado() {
  const [abierto, setAbierto] = useState(true);
  return (
    <FlitCard>
      <h2 tabIndex={-1} className={`m-0 text-base font-semibold outline-none ${TINTA_1}`}>Resultado del registro</h2>
      <p role="status" className={`mx-0 mb-0 mt-2 text-sm ${TINTA_1}`}>Se registraron <strong>3 viajes</strong> por <strong>{pesos(150_000)}</strong>. No se registraron <strong>3 placas</strong>.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={flitBtnPrimary}>Corregir 1 placa</button>
        <button type="button" className={flitBtnSecondarySm}>Empezar otra tanda</button>
      </div>

      <div className="mt-5">
        <InlineAlert tono="warn" titulo="1 placa ya tenía un envío cobrado por paquetería o correo">
          <p className="m-0">ZZD 505. El viaje quedó registrado. Si era ese mismo envío, quítelo en el detalle del trámite.</p>
        </InlineAlert>
      </div>

      <section className="mt-5" aria-labelledby="no-registradas">
        <h3 id="no-registradas" className={`mx-0 mb-2 mt-0 text-sm font-semibold ${TINTA_1}`}>No se registraron (3)</h3>
        <DataTable ariaLabel="Placas no registradas" filas={RECHAZADOS} getKey={(r) => r.placa} columnas={[
          { key: 'placa', header: 'Placa', render: (r) => <Placa placa={r.placa} /> },
          { key: 'porque', header: 'Por qué', render: (r) => r.texto },
        ]} />
      </section>
      <div className="mt-5">
        <FlitAcordeon titulo="Registrados" cantidad={3} abierto={abierto} onToggle={() => setAbierto((x) => !x)} nivel={3}>
          <div className="mt-3">
            <DataTable ariaLabel="Viajes registrados" filas={CREADOS} getKey={(r) => r.placa} columnas={[
              { key: 'placa', header: 'Placa', render: (r) => <Placa placa={r.placa} /> },
              { key: 'tramite', header: 'Trámite', render: (r) => r.idFlit },
              { key: 'numero', header: 'Viaje', render: (r) => r.numero },
              { key: 'quien', header: 'Quién lo hizo', render: (r) => <span className="block text-right lg:text-left">{r.quien}</span> },
              { key: 'valor', header: 'Valor', align: 'right', render: (r) => <span className="tabular-nums">{pesos(r.valor)}</span> },
            ]} />
          </div>
        </FlitAcordeon>
      </div>
    </FlitCard>
  );
}

export default function Masivo() {
  const tercero = VISTA === 'masivo-tercero';
  const [motivo, setMotivo] = useState('m5');
  const [detalle, setDetalle] = useState('');
  const [quien, setQuien] = useState<'compania' | 'proveedor' | 'tercero'>(tercero ? 'tercero' : 'compania');
  const [proveedor, setProveedor] = useState('');
  const [nombre, setNombre] = useState(tercero ? TERCERO : '');
  if (VISTA === 'masivo-resultado') return <Resultado />;
  return (
    <div className="space-y-4">
      <FlitCard>
        <div className="mb-1.5 flex items-baseline justify-between gap-3">
          <label htmlFor="placas" className={`${ROTULO} !mb-0`}>Placas</label>
          <span className={`text-xs tabular-nums ${TINTA_2}`}>6 / 200</span>
        </div>
        <textarea id="placas" className={flitInp} rows={2} placeholder="Pegue una placa por línea. Si copia desde Excel, puede incluir el valor en la segunda columna." />
        <div className="mt-3"><button type="button" className={flitBtnSecondary} disabled>Agregar a la lista</button></div>
      </FlitCard>

      <FlitCard>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-8">
          <div className="min-w-0 space-y-5">
            <CampoMotivo motivo={motivo} detalle={detalle} onMotivo={setMotivo} onDetalle={setDetalle} />
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 basis-40">
                <label htmlFor="comun" className={ROTULO}>Mismo valor para varias</label>
                <input id="comun" className={flitInp} inputMode="numeric" placeholder="Ej.: 45000" />
              </div>
              <button type="button" className={flitBtnSecondary} disabled>Aplicar a las seleccionadas</button>
            </div>
          </div>
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className={ROTULO}>Quién hizo los viajes</legend>
            <div className="-mx-2 space-y-1">
              <Opcion name="q" checked={quien === 'compania'} onElegir={() => setQuien('compania')} titulo="El proveedor de cada compañía" detalle="Si la compañía de una placa no tiene proveedor, esa placa no se registra." />
              <Opcion name="q" checked={quien === 'proveedor'} onElegir={() => setQuien('proveedor')} titulo="Un mismo proveedor para todas" />
              {quien === 'proveedor' && <div className="px-2 pb-2 sm:pl-8"><SelectProveedor valor={proveedor} onCambio={setProveedor} /></div>}
              <Opcion name="q" checked={quien === 'tercero'} onElegir={() => setQuien('tercero')} titulo="Un tercero para todas" detalle="La transportadora que hizo estos viajes extra." />
              {quien === 'tercero' && <div className="px-2 pb-2 sm:pl-8"><CampoTercero valor={nombre} onCambio={setNombre} /></div>}
            </div>
          </fieldset>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--color-border)] pb-2 text-xs font-semibold">
          <label className="inline-flex items-center gap-2"><input type="checkbox" className="flit-focus size-4 accent-[var(--kit-azul)]" defaultChecked />Seleccionar todas</label>
          <span className={`font-normal tabular-nums ${TINTA_2}`}>6 de 6 seleccionadas</span>
        </div>
        <ul className="m-0 list-none space-y-2 p-0 pt-2 sm:space-y-0">
          {FILAS.map(([placa, valor]) => (
            <li key={placa} className="flex items-center gap-3 rounded-[9px] px-2 py-1.5 transition-colors hover:bg-[var(--kit-hover)]">
              <label className="flex w-32 flex-none items-center gap-2.5"><input type="checkbox" className="flit-focus size-4 accent-[var(--kit-azul)]" defaultChecked aria-label={`Seleccionar ${placa}`} /><Placa placa={placa} /></label>
              <input className={`${flitInp} min-w-0 flex-1 sm:max-w-xs`} inputMode="numeric" defaultValue={valor} aria-label={`Valor en pesos de ${placa}`} />
              <button type="button" className={`${flitBtnIconoSm} ml-auto`} aria-label={`Quitar ${placa}`}><Icono nombre="cerrar" size={14} /></button>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end"><button type="button" className={`${flitBtnPrimary} max-sm:w-full`}>Registrar 6 viajes</button></div>
      </FlitCard>
    </div>
  );
}
