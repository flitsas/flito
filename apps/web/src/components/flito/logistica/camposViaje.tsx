// Épica #15055, B3 (ADR-0065; spec `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §2 y §4) — los campos de un
// viaje adicional que comparten el diálogo de un trámite y el registro por placa: el motivo del catálogo, el proveedor y
// la transportadora. Solo composición del kit: cada error va enlazado con su campo por `aria-describedby`.
import { useId } from 'react';
import type { CausalViajeDto } from '@operaciones/shared-types';
import { MAX_DETALLE, MAX_TRANSPORTADORA, SIN_MOTIVOS, SIN_PROVEEDORES, exigeDetalle } from '../../../lib/viajesLogistica';
import { flitInp } from '../../flit/flitPageKit';
import { ROTULO } from './hoy/piezasHoy';
import { AYUDA_CAMPO, Campo, ERROR_CAMPO } from './piezasTramos';

const describe = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;

/** El motivo y, si el elegido lo pide («Otro»), el texto de cuál fue. */
export function CampoMotivo({ causales, motivoId, detalle, onMotivo, onDetalle, errorMotivo, errorDetalle, disabled }: {
  causales: readonly CausalViajeDto[]; motivoId: string; detalle: string;
  onMotivo: (v: string) => void; onDetalle: (v: string) => void;
  errorMotivo?: string; errorDetalle?: string; disabled?: boolean;
}) {
  const id = useId();
  const vacio = causales.length === 0;
  // Sin motivos activos el selector no sirve: lo que hay que hacer va debajo, una sola vez.
  const ayuda = vacio && !errorMotivo ? SIN_MOTIVOS : undefined;
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={id} className={ROTULO}>Motivo (obligatorio)</label>
        <select id={id} data-foco-inicial className={flitInp} value={motivoId} disabled={disabled || vacio} aria-required
          aria-invalid={errorMotivo ? true : undefined} aria-describedby={describe(errorMotivo && `${id}-e`, ayuda && `${id}-a`)}
          onChange={(e) => onMotivo(e.target.value)}>
          <option value="">Elija un motivo…</option>
          {causales.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
        </select>
        {errorMotivo && <p id={`${id}-e`} className={ERROR_CAMPO}>{errorMotivo}</p>}
        {ayuda && <p id={`${id}-a`} className={AYUDA_CAMPO}>{ayuda}</p>}
      </div>
      {exigeDetalle(motivoId, causales) && (
        <div>
          <label htmlFor={`${id}-d`} className={ROTULO}>¿Cuál fue el motivo? (obligatorio)</label>
          <textarea id={`${id}-d`} className={flitInp} rows={2} maxLength={MAX_DETALLE} value={detalle} disabled={disabled} aria-required
            aria-invalid={errorDetalle ? true : undefined} aria-describedby={describe(errorDetalle && `${id}-de`, `${id}-da`)}
            onChange={(e) => onDetalle(e.target.value)} />
          {errorDetalle && <p id={`${id}-de`} className={ERROR_CAMPO}>{errorDetalle}</p>}
          <p className={`${AYUDA_CAMPO} flex justify-between gap-3`}>
            <span id={`${id}-da`}>No escriba datos personales.</span>
            <span className="tabular-nums" aria-hidden="true">{detalle.length}/{MAX_DETALLE}</span>
          </p>
        </div>
      )}
    </div>
  );
}

export function SelectProveedor({ proveedores, valor, onCambio, ayuda, error, disabled }: {
  proveedores: readonly { id: string; nombre: string }[]; valor: string; onCambio: (v: string) => void;
  ayuda?: string; error?: string; disabled?: boolean;
}) {
  const id = useId();
  const vacio = proveedores.length === 0;
  const pie = vacio ? (error ? undefined : SIN_PROVEEDORES) : ayuda;
  return (
    <div>
      <label htmlFor={id} className={ROTULO}>Proveedor (obligatorio)</label>
      <select id={id} className={flitInp} value={valor} disabled={disabled || vacio} aria-required aria-invalid={error ? true : undefined}
        aria-describedby={describe(error && `${id}-e`, pie && `${id}-a`)} onChange={(e) => onCambio(e.target.value)}>
        <option value="">Elija un proveedor…</option>
        {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
      </select>
      {error && <p id={`${id}-e`} className={ERROR_CAMPO}>{error}</p>}
      {pie && <p id={`${id}-a`} className={AYUDA_CAMPO}>{pie}</p>}
    </div>
  );
}

/** La transportadora de un tercero. */
export function CampoTercero({ valor, onCambio, error, disabled }: {
  valor: string; onCambio: (v: string) => void; error?: string; disabled?: boolean;
}) {
  return <Campo label="Transportadora" obligatorio maxLength={MAX_TRANSPORTADORA} valor={valor} onCambio={onCambio} error={error} disabled={disabled} />;
}

/** El campo de la opción elegida, debajo de ella y con su sangría. */
export const BAJO_OPCION = 'px-2 pb-2 sm:pl-8';
