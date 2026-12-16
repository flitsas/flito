// SOLO MAQUETA (B3, ADR-0065) — catálogo único «Motivos de viaje» (antes «Motivos de llegada»). Lo nuevo: cada motivo marca
// dónde se usa (al menos un lugar). Los del sistema siguen protegidos.
import { useState } from 'react';
import DataTable from '@/components/flit/DataTable';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import { MenuFila } from '@/components/flit/MenuFila';
import StatusChip from '@/components/flit/StatusChip';
import { flitBtnIconoSm, flitBtnPrimary, flitBtnSecondarySm } from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { ChipEstado, FiltroEstadoPills, PieConteo, filtrarPorEstado, type FiltroEstado } from '@/components/clientes/EstadoRegistro';
import { Campo, Casilla, ERROR_CAMPO } from '@/components/flito/logistica/piezasTramos';
import { Botonera, ROTULO, TINTA_1, TINTA_2 } from '@/components/flito/logistica/hoy/piezasHoy';
import { MOTIVOS, VISTA, type Motivo } from './mocks';

const seUsa = (m: Motivo) => (m.llegada && m.adicional ? 'En los dos' : m.llegada ? 'Al pasar por FLIT' : 'En viajes adicionales');

function ModalMotivo({ m, onCerrar }: { m: Motivo | null; onCerrar: () => void }) {
  const invalido = VISTA === 'motivos-validacion';
  const [nombre, setNombre] = useState(m?.nombre ?? 'Entrega reprogramada');
  const [llegada, setLlegada] = useState(m?.llegada ?? false);
  const [adicional, setAdicional] = useState(!invalido && (m?.adicional ?? true));
  return (
    <FlitModal title={m ? 'Editar motivo' : 'Nuevo motivo'} onClose={onCerrar}>
      <form noValidate onSubmit={(e) => e.preventDefault()} className="space-y-5">
        <Campo label="Nombre" obligatorio maxLength={120} valor={nombre} onCambio={setNombre} />
        <fieldset className="m-0 border-0 p-0" aria-describedby={invalido ? 'uso-error' : undefined}>
          <legend className={ROTULO}>Dónde se usa</legend>
          <div className="-mx-2 space-y-1">
            <Casilla checked={llegada} onCambio={setLlegada} titulo="Al pasar por FLIT" ayuda="Lo elige el mensajero, o quien registra un viaje hacia FLIT." />
            <Casilla checked={adicional} onCambio={setAdicional} titulo="En viajes adicionales" ayuda="Dice por qué se le cobra otro viaje al cliente." />
          </div>
          {!llegada && !adicional && <p id="uso-error" className={ERROR_CAMPO}>Marque al menos un lugar.</p>}
        </fieldset>
        <Botonera>
          <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" onClick={onCerrar}>Cancelar</GradientButton>
          <GradientButton type="submit" className="w-full sm:w-auto">{m ? 'Guardar cambios' : 'Crear motivo'}</GradientButton>
        </Botonera>
      </form>
    </FlitModal>
  );
}

export default function Motivos() {
  const [filtro, setFiltro] = useState<FiltroEstado>('todos');
  const [modal, setModal] = useState<Motivo | 'nuevo' | null>(VISTA === 'motivos-editar' ? MOTIVOS[2] : VISTA === 'motivos-validacion' ? 'nuevo' : null);
  const ordenables = MOTIVOS.filter((m) => !m.sistema);
  const filas = filtrarPorEstado(MOTIVOS, filtro, (m) => m.activo);
  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FiltroEstadoPills valor={filtro} onCambio={setFiltro} />
        <button type="button" className={`${flitBtnPrimary} max-sm:w-full`} onClick={() => setModal('nuevo')}>Nuevo motivo</button>
      </div>
      <DataTable ariaLabel="Motivos de viaje" filas={filas} getKey={(m) => m.id} columnas={[
        {
          key: 'motivo', header: 'Motivo',
          render: (m) => (
            <span className="block min-w-0 text-right lg:text-left">
              <span className={`inline-flex flex-wrap items-center justify-end gap-2 lg:justify-start ${TINTA_1}`}>
                {m.nombre}
                {m.sistema && <StatusChip tone="neutral" icono={<Icono nombre="candado" size={14} />}>Del sistema</StatusChip>}
              </span>
              {m.sistema && <span className={`block text-xs font-normal ${TINTA_2}`}>FLITO lo pone solo cuando una compañía va a FLIT al cerrar la OT.</span>}
              {m.exigeDetalle && <span className={`block text-xs font-normal ${TINTA_2}`}>En viajes adicionales pide escribir cuál fue.</span>}
            </span>
          ),
        },
        { key: 'uso', header: 'Se usa', render: seUsa },
        { key: 'estado', header: 'Estado', render: (m) => <ChipEstado activo={m.activo} /> },
        {
          key: 'acciones', header: <span className="sr-only">Acciones</span>, etiqueta: 'Acciones', acciones: true,
          render: (m) => (m.sistema
            ? <span className={`inline-flex items-center gap-1.5 px-2 py-1.5 text-[0.8125rem] ${TINTA_2}`}><Icono nombre="candado" size={14} />Protegido</span>
            : (
              <span className="inline-flex items-center justify-end gap-1">
                <button type="button" className={flitBtnIconoSm} aria-label={`Subir ${m.nombre}`} disabled={m === ordenables[0]}><Icono nombre="arriba" size={14} /></button>
                <button type="button" className={flitBtnIconoSm} aria-label={`Bajar ${m.nombre}`} disabled={m === ordenables[ordenables.length - 1]}><Icono nombre="abajo" size={14} /></button>
                <button type="button" className={flitBtnSecondarySm} aria-label={`Editar ${m.nombre}`} onClick={() => setModal(m)}>Editar</button>
                <MenuFila etiqueta={`Acciones de ${m.nombre}`} opciones={[{ id: 'e', texto: m.activo ? 'Desactivar' : 'Activar', tono: m.activo ? 'peligro' : 'normal', onElegir: () => undefined }]} />
              </span>
            )),
        },
      ]} />
      <PieConteo visibles={filas.length} total={MOTIVOS.length} />
      {modal && <ModalMotivo m={modal === 'nuevo' ? null : modal} onCerrar={() => setModal(null)} />}
    </div>
  );
}
