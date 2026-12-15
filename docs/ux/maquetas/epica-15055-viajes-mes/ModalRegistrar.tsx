// SOLO MAQUETA (B3, ADR-0065) — «Registrar viaje adicional». El mismo diálogo se abre desde el detalle del trámite (PR 1)
// y desde el muro (PR 2). Orden: aviso de envío cobrado (si lo hay) → motivo → quién lo hizo y valor → botones.
// El botón no se deshabilita: al pulsarlo con algo pendiente, cada campo dice qué falta y el foco va al primero.
import { useEffect, useId, useRef, useState } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import InlineAlert from '@/components/flit/InlineAlert';
import { ErrorVista } from '@/components/flit/Cargador';
import { flitInp } from '@/components/flit/flitPageKit';
import { formatoPlaca } from '@/components/flit/Placa';
import { AYUDA_CAMPO, Campo, ERROR_CAMPO, Opcion, useFocoAlPrimerInvalido } from '@/components/flito/logistica/piezasTramos';
import { Botonera, ROTULO, TINTA_2 } from '@/components/flito/logistica/hoy/piezasHoy';
import { pesos } from '@/lib/pesos';
import { MOTIVOS_VIAJE, PAQUETERIA, PROVEEDORES, TARIFA, TERCERO, TRAMITE, VISTA } from './mocks';

type Quien = 'proveedor' | 'tercero';
const MAX = 300;
const vista = VISTA;

/** Quién hizo el viaje, con su campo debajo de la opción elegida. */
export function CampoTercero({ valor, onCambio, error }: { valor: string; onCambio: (v: string) => void; error?: string }) {
  return <Campo label="Transportadora" obligatorio maxLength={120} valor={valor} onCambio={onCambio} error={error} />;
}

export function SelectProveedor({ valor, onCambio, ayuda, error }: { valor: string; onCambio: (v: string) => void; ayuda?: string; error?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={ROTULO}>Proveedor (obligatorio)</label>
      <select id={id} className={flitInp} value={valor} aria-invalid={error ? true : undefined}
        aria-describedby={[error && `${id}-e`, ayuda && `${id}-a`].filter(Boolean).join(' ') || undefined} onChange={(e) => onCambio(e.target.value)}>
        <option value="">Elija un proveedor…</option>
        {PROVEEDORES.map((p) => <option key={p}>{p}</option>)}
      </select>
      {error && <p id={`${id}-e`} className={ERROR_CAMPO}>{error}</p>}
      {ayuda && <p id={`${id}-a`} className={AYUDA_CAMPO}>{ayuda}</p>}
    </div>
  );
}

export function CampoMotivo({ motivo, detalle, onMotivo, onDetalle, errorMotivo, errorDetalle }: {
  motivo: string; detalle: string; onMotivo: (v: string) => void; onDetalle: (v: string) => void; errorMotivo?: string; errorDetalle?: string;
}) {
  const id = useId();
  const pideTexto = MOTIVOS_VIAJE.find((m) => m.id === motivo)?.exigeDetalle;
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={id} className={ROTULO}>Motivo (obligatorio)</label>
        <select id={id} data-foco-inicial className={flitInp} value={motivo} aria-invalid={errorMotivo ? true : undefined}
          aria-describedby={errorMotivo ? `${id}-e` : undefined} onChange={(e) => onMotivo(e.target.value)}>
          <option value="">Elija un motivo…</option>
          {MOTIVOS_VIAJE.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
        </select>
        {errorMotivo && <p id={`${id}-e`} className={ERROR_CAMPO}>{errorMotivo}</p>}
      </div>
      {pideTexto && (
        <div>
          <label htmlFor={`${id}-d`} className={ROTULO}>¿Cuál fue el motivo? (obligatorio)</label>
          <textarea id={`${id}-d`} className={flitInp} rows={2} maxLength={MAX} value={detalle} aria-invalid={errorDetalle ? true : undefined}
            aria-describedby={`${errorDetalle ? `${id}-de ` : ''}${id}-da`} onChange={(e) => onDetalle(e.target.value)} />
          {errorDetalle && <p id={`${id}-de`} className={ERROR_CAMPO}>{errorDetalle}</p>}
          <p id={`${id}-da`} className={`${AYUDA_CAMPO} flex justify-between gap-3`}>
            <span>No escriba datos personales.</span><span className="tabular-nums">{detalle.length}/{MAX}</span>
          </p>
        </div>
      )}
    </div>
  );
}

export default function ModalRegistrar({ onCerrar }: { onCerrar: () => void }) {
  const conAviso = vista === 'modal-aviso';
  const tarifa = vista === 'modal-sin-tarifa' ? 0 : TARIFA;
  const form = useRef<HTMLFormElement>(null);
  const [motivo, setMotivo] = useState(vista === 'modal-validacion' ? '' : conAviso ? 'm7' : 'm5');
  const [detalle, setDetalle] = useState(conAviso ? 'La sede estaba cerrada y se volvió al día siguiente' : '');
  const [quien, setQuien] = useState<Quien>(conAviso || vista === 'modal-validacion' ? 'tercero' : 'proveedor');
  const [proveedor, setProveedor] = useState(TRAMITE.proveedorSugerido);
  const [tercero, setTercero] = useState(conAviso ? TERCERO : '');
  const [modo, setModo] = useState<'tarifa' | 'mano'>(tarifa > 0 && !conAviso && vista !== 'modal-validacion' ? 'tarifa' : 'mano');
  const [valor, setValor] = useState(conAviso ? '52.000' : vista === 'modal-validacion' ? '0' : '');
  const [intento, setIntento] = useState(vista === 'modal-validacion' ? 1 : 0);
  useFocoAlPrimerInvalido(form, intento);
  useEffect(() => {
    const t = setTimeout(() => { if (!intento) form.current?.querySelector<HTMLElement>('[data-foco-inicial]')?.focus(); }, 0);
    return () => clearTimeout(t);
  }, [intento]);

  const n = Number(valor.replace(/\D/g, ''));
  const e = intento === 0 ? {} as Record<string, string | undefined> : {
    motivo: motivo ? undefined : 'Elija el motivo.',
    detalle: motivo === 'm7' && !detalle.trim() ? 'Escriba el motivo.' : undefined,
    proveedor: quien === 'proveedor' && !proveedor ? 'Elija el proveedor.' : undefined,
    tercero: quien === 'tercero' && !tercero.trim() ? 'Escriba el nombre de la transportadora.' : undefined,
    valor: modo === 'mano' && !(n > 0) ? 'Escriba un valor mayor que $ 0.' : undefined,
  };
  const marco = (cuerpo: React.ReactNode) => (
    <FlitModal antetitulo={`Placa ${formatoPlaca(TRAMITE.placa)} · ${TRAMITE.tipo} ${TRAMITE.idFlit}`} title="Registrar viaje adicional" wide onClose={onCerrar}>{cuerpo}</FlitModal>
  );

  if (vista === 'modal-cargando') {
    return marco(
      <div role="status" aria-busy="true" aria-label="Cargando los datos del viaje…" className="space-y-5">
        <div className="space-y-2"><div className="kit-esqueleto h-3 w-24" /><div className="kit-esqueleto h-10 w-full opacity-60" /></div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {[0, 1].map((i) => <div key={i} className="space-y-2"><div className="kit-esqueleto h-3 w-32" /><div className="kit-esqueleto h-28 w-full opacity-60" /></div>)}
        </div>
      </div>,
    );
  }
  if (vista === 'modal-error-carga') {
    return marco(<ErrorVista texto="No pudimos cargar los datos del viaje. Revise la conexión e intente de nuevo." onReintentar={() => undefined} />);
  }

  return marco(
    <form ref={form} noValidate onSubmit={(ev) => { ev.preventDefault(); setIntento((x) => x + 1); }} className="space-y-4">
      {conAviso && (
        <InlineAlert tono="warn" titulo="Este trámite ya tiene un envío cobrado">
          <p className="m-0">{PAQUETERIA}, por paquetería: {pesos(28_000)}. Registre este viaje solo si fue otro, aparte de ese envío.</p>
        </InlineAlert>
      )}
      <CampoMotivo motivo={motivo} detalle={detalle} onMotivo={setMotivo} onDetalle={setDetalle} errorMotivo={e.motivo} errorDetalle={e.detalle} />

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6">
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className={ROTULO}>Quién hizo el viaje</legend>
          <div className="-mx-2 space-y-1">
            <Opcion name="quien" checked={quien === 'proveedor'} onElegir={() => setQuien('proveedor')} titulo="Un proveedor de logística" />
            {quien === 'proveedor' && (
              <div className="px-2 pb-2 sm:pl-8">
                <SelectProveedor valor={proveedor} onCambio={setProveedor} error={e.proveedor}
                  ayuda={proveedor === TRAMITE.proveedorSugerido ? 'Es el de la compañía. Puede elegir otro.' : `El de la compañía es ${TRAMITE.proveedorSugerido}.`} />
              </div>
            )}
            <Opcion name="quien" checked={quien === 'tercero'} onElegir={() => setQuien('tercero')} titulo="Un tercero"
              detalle="La transportadora que hizo este viaje extra." />
            {quien === 'tercero' && <div className="px-2 pb-2 sm:pl-8"><CampoTercero valor={tercero} onCambio={setTercero} error={e.tercero} /></div>}
          </div>
        </fieldset>

        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className={ROTULO}>Valor que se le cobra al cliente</legend>
          <div className="-mx-2 space-y-1">
            <Opcion name="valor" checked={modo === 'tarifa'} disabled={tarifa === 0} onElegir={() => setModo('tarifa')}
              titulo={tarifa > 0 ? `La tarifa de la compañía: ${pesos(tarifa)}` : 'La tarifa de la compañía'}
              detalle={tarifa === 0 ? `Está en ${pesos(0)} y no se puede copiar. Escriba el valor.` : undefined} />
            <Opcion name="valor" checked={modo === 'mano'} onElegir={() => setModo('mano')} titulo="Otro valor" />
            {modo === 'mano' && (
              <div className="px-2 pb-2 sm:pl-8">
                <Campo label="Valor en pesos" obligatorio prefijo="$" inputMode="numeric" valor={valor} onCambio={setValor} error={e.valor} />
              </div>
            )}
          </div>
          <p className={`mx-0 mb-0 mt-1 text-xs ${TINTA_2}`}>Se suma a lo que se cobra por la logística.</p>
        </fieldset>
      </div>

      {vista === 'modal-conexion' && (
        <InlineAlert tono="danger"><p className="m-0">No pudimos registrar el viaje. Revise la conexión e intente de nuevo: no quedará repetido.</p></InlineAlert>
      )}
      <Botonera>
        <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" onClick={onCerrar}>Cancelar</GradientButton>
        <GradientButton type="submit" className="w-full sm:w-auto">Registrar viaje</GradientButton>
      </Botonera>
    </form>,
  );
}
