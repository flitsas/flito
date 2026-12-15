// «Registrar viaje adicional» de un trámite (HU #12620; Épica #15055, B3, ADR-0065). Diseño:
// `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §2: el aviso de envío ya cobrado (si lo hay), el motivo del
// catálogo, quién hizo el viaje y el valor que se le cobra al cliente.
//
// Tres decisiones que no son detalle:
//   · Con la tarifa de la compañía el POST no lleva `valor`: la copia el servidor en ese instante. Sin tarifa, o en $ 0,
//     esa opción no se puede elegir y entra «Otro valor».
//   · El botón no se deshabilita por campos pendientes: al pulsarlo, cada campo dice qué falta y el foco va al primero.
//   · Una `Idempotency-Key` por envío (`crearClaveIdempotente`): repetir lo mismo tras un fallo de red usa la misma y no
//     duplica el viaje; si cambia el cuerpo, o el servidor lo rechazó, se abre otra.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { ViajeLogistica, ViajesLogisticaDeTramite } from '@operaciones/shared-types';
import { ApiError, api } from '../../../lib/api';
import { crearClaveIdempotente } from '../../../lib/logisticaTramosApi';
import { pesos } from '../../../lib/pesos';
import { conPunto } from '../../../lib/tramos';
import {
  cuerpoRegistro, erroresDeFormulario, falloDeEscritura, rutaViajesDeTramite,
  type CampoViaje, type FalloEscritura, type FormularioViaje,
} from '../../../lib/viajesLogistica';
import { ErrorVista } from '../../flit/Cargador';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { BAJO_OPCION, CampoMotivo, CampoTercero, SelectProveedor } from './camposViaje';
import { Botonera, ROTULO, TINTA_2 } from './hoy/piezasHoy';
import { Campo, Opcion, useErrorDeCampo, useFocoAlPrimerInvalido } from './piezasTramos';
import { useOpcionesViaje } from './useOpcionesViaje';

/** Lo que el modal necesita del trámite: lo trae el GET de sus viajes. */
export type DatosRegistro = Pick<ViajesLogisticaDeTramite, 'tarifaVigente' | 'proveedorSugerido' | 'envioExterno'>;

const MEDIO = { paqueteria: 'paquetería', correo_externo: 'correo' } as const;

function Esqueleto() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando los datos del viaje…" data-kit="esqueleto" className="space-y-5">
      <div className="space-y-2"><div className="kit-esqueleto h-3 w-24" /><div className="kit-esqueleto h-10 w-full opacity-60" /></div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        {[0, 1].map((i) => <div key={i} className="space-y-2"><div className="kit-esqueleto h-3 w-32" /><div className="kit-esqueleto h-28 w-full opacity-60" /></div>)}
      </div>
    </div>
  );
}

function AvisoEnvio({ envio }: { envio: NonNullable<DatosRegistro['envioExterno']> }) {
  const medio = MEDIO[envio.medio];
  return (
    <InlineAlert tono="warn" titulo="Este trámite ya tiene un envío cobrado">
      <p className="m-0">
        {envio.transportadora ? `${envio.transportadora}, por ${medio}` : `Por ${medio}`}: {pesos(envio.valor)}. Registre este viaje solo si fue otro, aparte de ese envío.
      </p>
    </InlineAlert>
  );
}

export default function ModalRegistrarViaje({ tramiteId, antetitulo, datos, onClose, onRegistrado, onFallo, restoreFocusRef }: {
  tramiteId: string;
  /** «Placa ZZA 101 · Trámite F-20101». */
  antetitulo: string;
  datos: DatosRegistro;
  onClose: () => void;
  /** 201: la sección recarga y anuncia; el modal lo cierra ella. */
  onRegistrado: (viaje: ViajeLogistica) => void;
  /** El modal enseña el mensaje y NO cierra; la sección decide si relee o se bloquea. */
  onFallo: (fallo: FalloEscritura) => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const { proveedorSugerido, envioExterno } = datos;
  const { opciones, error: errorCarga, releer } = useOpcionesViaje();
  const [tarifaVigente, setTarifaVigente] = useState(datos.tarifaVigente);
  const conTarifa = tarifaVigente !== null && tarifaVigente > 0;
  const [f, setF] = useState<FormularioViaje>({
    motivoId: '', detalle: '', gestor: 'proveedor', proveedorId: proveedorSugerido?.id ?? '', transportadora: '',
    modo: conTarifa ? 'inicial' : 'manual', valor: '',
  });
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cerrado, setCerrado] = useState<string | null>(null);
  /** Cada intento fallido vuelve a llevar el foco al primer campo con error. */
  const [intento, setIntento] = useState(0);
  const delServidor = useErrorDeCampo();
  const form = useRef<HTMLFormElement>(null);
  const clave = useRef(crearClaveIdempotente());
  const enCurso = useRef(false);
  useFocoAlPrimerInvalido(form, intento);

  // Al quedar listo, el foco va al motivo: lo primero que se decide.
  const listo = opciones !== null;
  useEffect(() => {
    if (!listo) return undefined;
    const t = setTimeout(() => form.current?.querySelector<HTMLElement>('[data-foco-inicial]')?.focus(), 0);
    return () => clearTimeout(t);
  }, [listo]);

  const cambiar = (parte: Partial<FormularioViaje>, campo?: CampoViaje) => {
    setAviso(null);
    if (campo) delServidor.quitar(campo);
    setF((x) => ({ ...x, ...parte }));
  };

  const faltantes = opciones ? erroresDeFormulario(f, opciones) : {};
  const errorDe = (campo: CampoViaje) => delServidor.de(campo) ?? (intento > 0 ? faltantes[campo] : undefined);

  const enviar = async () => {
    if (!opciones || enCurso.current) return;
    delServidor.limpiar();
    setAviso(null);
    if (Object.keys(faltantes).length > 0) { setIntento((n) => n + 1); return; }
    enCurso.current = true;
    setEnviando(true);
    const cuerpo = cuerpoRegistro(f, opciones.causales);
    try {
      const viaje = await api.post<ViajeLogistica>(
        rutaViajesDeTramite(tramiteId), cuerpo, { 'Idempotency-Key': clave.current.para(cuerpo) },
      );
      onRegistrado(viaje);
    } catch (e) {
      const fallo = falloDeEscritura(e, 'registrar');
      if (e instanceof ApiError && e.status < 500) clave.current.olvidar();
      setEnviando(false);
      if (fallo.definitivo) setCerrado(fallo.mensaje);
      else if (fallo.campo) {
        // Lo que ya no vale se suelta: la elección vuelve a quedar por hacer, con el porqué debajo.
        if (fallo.tarifaAhora !== undefined) { setTarifaVigente(fallo.tarifaAhora); cambiar({ modo: 'manual' }); }
        if (fallo.campo === 'motivo') cambiar({ motivoId: '' });
        if (fallo.campo === 'proveedor') cambiar({ proveedorId: '' });
        delServidor.poner({ campo: fallo.campo, texto: fallo.mensaje });
        setIntento((n) => n + 1);
      } else setAviso(fallo.mensaje);
      if (fallo.releerOpciones) releer();
      onFallo(fallo);
    } finally {
      enCurso.current = false;
    }
  };

  const marco = (cuerpo: ReactNode) => (
    <FlitModal antetitulo={antetitulo} title="Registrar viaje adicional" wide onClose={onClose} restoreFocusRef={restoreFocusRef} cierreBloqueado={enviando}>
      {cuerpo}
    </FlitModal>
  );

  if (cerrado) {
    return marco(
      <>
        <InlineAlert tono="danger"><p className="m-0">{cerrado}</p></InlineAlert>
        <Botonera><GradientButton type="button" variant="secondary" className="w-full sm:w-auto" onClick={onClose}>Cerrar</GradientButton></Botonera>
      </>,
    );
  }
  if (errorCarga) return marco(<ErrorVista texto={errorCarga.mensaje} onReintentar={errorCarga.reintentable ? releer : undefined} />);
  if (!opciones) return marco(<Esqueleto />);

  const ayudaProveedor = !proveedorSugerido
    ? 'La compañía no tiene proveedor de logística.'
    : f.proveedorId === proveedorSugerido.id ? 'Es el de la compañía. Puede elegir otro.' : conPunto(`El de la compañía es ${proveedorSugerido.nombre}`);
  const sinCopiar = conTarifa ? undefined
    : tarifaVigente === null ? 'La compañía no tiene tarifa de logística. Escriba el valor.' : `Está en ${pesos(0)} y no se puede copiar. Escriba el valor.`;

  return marco(
    <form ref={form} noValidate onSubmit={(ev) => { ev.preventDefault(); void enviar(); }} className="space-y-4">
      {envioExterno && <AvisoEnvio envio={envioExterno} />}
      <CampoMotivo causales={opciones.causales} motivoId={f.motivoId} detalle={f.detalle} disabled={enviando}
        onMotivo={(motivoId) => cambiar({ motivoId }, 'motivo')} onDetalle={(detalle) => cambiar({ detalle }, 'detalle')}
        errorMotivo={errorDe('motivo')} errorDetalle={errorDe('detalle')} />

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6">
        <fieldset className="m-0 min-w-0 border-0 p-0" disabled={enviando}>
          <legend className={ROTULO}>Quién hizo el viaje</legend>
          <div className="-mx-2 space-y-1">
            <Opcion name="viaje-quien" checked={f.gestor === 'proveedor'} onElegir={() => cambiar({ gestor: 'proveedor' })} titulo="Un proveedor de logística" />
            {f.gestor === 'proveedor' && (
              <div className={BAJO_OPCION}>
                <SelectProveedor proveedores={opciones.proveedores} valor={f.proveedorId} ayuda={ayudaProveedor} error={errorDe('proveedor')}
                  onCambio={(proveedorId) => cambiar({ proveedorId }, 'proveedor')} />
              </div>
            )}
            <Opcion name="viaje-quien" checked={f.gestor === 'tercero'} onElegir={() => cambiar({ gestor: 'tercero' })} titulo="Un tercero"
              detalle="La transportadora que hizo este viaje extra." />
            {f.gestor === 'tercero' && (
              <div className={BAJO_OPCION}>
                <CampoTercero valor={f.transportadora} error={errorDe('transportadora')}
                  onCambio={(transportadora) => cambiar({ transportadora }, 'transportadora')} />
              </div>
            )}
          </div>
        </fieldset>

        <fieldset className="m-0 min-w-0 border-0 p-0" disabled={enviando}>
          <legend className={ROTULO}>Valor que se le cobra al cliente</legend>
          <div className="-mx-2 space-y-1">
            <Opcion name="viaje-valor" checked={f.modo === 'inicial'} disabled={!conTarifa} onElegir={() => cambiar({ modo: 'inicial' })}
              titulo={conTarifa ? `La tarifa de la compañía: ${pesos(tarifaVigente)}` : 'La tarifa de la compañía'} detalle={sinCopiar} />
            <Opcion name="viaje-valor" checked={f.modo === 'manual'} onElegir={() => cambiar({ modo: 'manual' })} titulo="Otro valor" />
            {f.modo === 'manual' && (
              <div className={BAJO_OPCION}>
                <Campo label="Valor en pesos" obligatorio prefijo="$" inputMode="numeric" valor={f.valor} error={errorDe('valor')}
                  onCambio={(valor) => cambiar({ valor }, 'valor')} />
              </div>
            )}
          </div>
          <p className={`mx-0 mb-0 mt-1 text-xs ${TINTA_2}`}>Se suma a lo que se cobra por la logística.</p>
        </fieldset>
      </div>

      {aviso && <InlineAlert tono="danger"><p className="m-0">{aviso}</p></InlineAlert>}
      <Botonera>
        <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" disabled={enviando} onClick={onClose}>Cancelar</GradientButton>
        <GradientButton type="submit" className="w-full sm:w-auto" ocupado={enviando}>{enviando ? 'Registrando…' : 'Registrar viaje'}</GradientButton>
      </Botonera>
    </form>,
  );
}
