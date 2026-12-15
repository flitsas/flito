// Épica #15055, B3 (ADR-0065; spec `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §4) — lo común a una tanda del
// registro por placa: el motivo, «Mismo valor para varias» y quién hizo los viajes. En `lg`, dos columnas.
import { useId } from 'react';
import type { OpcionesViajeDto } from '@operaciones/shared-types';
import { errorDeValor, type ErroresViaje } from '../../../lib/viajesLogistica';
import type { ComunMasivo } from '../../../lib/viajesMasivo';
import { flitBtnSecondary, flitInp } from '../../flit/flitPageKit';
import { BAJO_OPCION, CampoMotivo, CampoTercero, SelectProveedor } from './camposViaje';
import { ROTULO } from './hoy/piezasHoy';
import { Opcion } from './piezasTramos';

export default function TandaMasivo({ opciones, comun, onComun, valor, onValor, onAplicar, haySeleccion, errores, disabled }: {
  opciones: OpcionesViajeDto;
  comun: ComunMasivo;
  onComun: (parte: Partial<ComunMasivo>) => void;
  valor: string;
  onValor: (v: string) => void;
  onAplicar: () => void;
  haySeleccion: boolean;
  /** Lo que el servidor dijo de un campo (el motivo o el proveedor ya no están disponibles). */
  errores: ErroresViaje;
  disabled: boolean;
}) {
  const idValor = useId();
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-8">
      <div className="min-w-0 space-y-5">
        <CampoMotivo causales={opciones.causales} motivoId={comun.motivoId} detalle={comun.detalle} disabled={disabled}
          onMotivo={(motivoId) => onComun({ motivoId })} onDetalle={(detalle) => onComun({ detalle })}
          errorMotivo={errores.motivo} errorDetalle={errores.detalle} />
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-40">
            <label htmlFor={idValor} className={ROTULO}>Mismo valor para varias</label>
            <input id={idValor} className={flitInp} inputMode="numeric" autoComplete="off" value={valor} disabled={disabled}
              placeholder="Ej.: 45000" onChange={(e) => onValor(e.target.value)} />
          </div>
          <button type="button" className={`${flitBtnSecondary} max-sm:w-full`} disabled={disabled || !haySeleccion || errorDeValor(valor) !== null} onClick={onAplicar}>
            Aplicar a las seleccionadas
          </button>
        </div>
      </div>

      <fieldset className="m-0 min-w-0 border-0 p-0" disabled={disabled}>
        <legend className={ROTULO}>Quién hizo los viajes</legend>
        <div className="-mx-2 space-y-1">
          <Opcion name="tanda-quien" checked={comun.quien === 'proveedor_de_la_compania'} onElegir={() => onComun({ quien: 'proveedor_de_la_compania' })}
            titulo="El proveedor de cada compañía" detalle="Si la compañía de una placa no tiene proveedor, esa placa no se registra." />
          <Opcion name="tanda-quien" checked={comun.quien === 'proveedor'} onElegir={() => onComun({ quien: 'proveedor' })}
            titulo="Un mismo proveedor para todas" />
          {comun.quien === 'proveedor' && (
            <div className={BAJO_OPCION}>
              <SelectProveedor proveedores={opciones.proveedores} valor={comun.proveedorId} error={errores.proveedor}
                onCambio={(proveedorId) => onComun({ proveedorId })} />
            </div>
          )}
          <Opcion name="tanda-quien" checked={comun.quien === 'tercero'} onElegir={() => onComun({ quien: 'tercero' })}
            titulo="Un tercero para todas" detalle="La transportadora que hizo estos viajes extra." />
          {comun.quien === 'tercero' && (
            <div className={BAJO_OPCION}>
              <CampoTercero valor={comun.transportadora} error={errores.transportadora} onCambio={(transportadora) => onComun({ transportadora })} />
            </div>
          )}
        </div>
      </fieldset>
    </div>
  );
}
