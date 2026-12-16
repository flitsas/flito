// Épica #15055, B3 (ADR-0065; spec `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §5) — «Nuevo motivo» y «Editar
// motivo»: el nombre y dónde se usa, al menos en un lugar. Un motivo nuevo entra sin casillas marcadas.
import { useRef, useState, type RefObject } from 'react';
import type { MotivoLlegadaDto } from '@operaciones/shared-types';
import { api, ApiError } from '../../../lib/api';
import { codigoDe } from '../../../lib/viajesCliente';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { Botonera, ROTULO } from './hoy/piezasHoy';
import { Campo, Casilla, ERROR_CAMPO, useFocoAlPrimerInvalido } from './piezasTramos';
import { RUTA_MOTIVOS } from './motivosViaje';

const MAX_NOMBRE = 120;
const COPY = {
  vacio: 'Escriba el nombre del motivo.',
  largo: `El nombre admite máximo ${MAX_NOMBRE} caracteres.`,
  repetido: 'Ya existe un motivo de viaje con ese nombre. Cambie el nombre o edite el que ya está en la lista.',
  sinUso: 'Marque al menos un lugar.',
  guardar: 'No pudimos guardar el motivo. Intente de nuevo.',
} as const;

export default function ModalMotivoViaje({ motivo, orden, onCerrar, onGuardado, onFueraDeLista, restoreFocusRef }: {
  /** null = nuevo. */
  motivo: MotivoLlegadaDto | null;
  /** El lugar del nuevo: al final de la lista. */
  orden: number;
  onCerrar: () => void;
  onGuardado: () => void;
  /** 404 o motivo del sistema: la lista estaba desactualizada. La página avisa y relee. `true` = ya lo atendió. */
  onFueraDeLista: (e: unknown) => boolean;
  restoreFocusRef: RefObject<HTMLElement | null>;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [nombre, setNombre] = useState(motivo?.nombre ?? '');
  const [enLlegada, setEnLlegada] = useState(motivo?.usaEnLlegada ?? false);
  const [enAdicional, setEnAdicional] = useState(motivo?.usaEnViajeAdicional ?? false);
  const [errorNombre, setErrorNombre] = useState<string>();
  const [errorUso, setErrorUso] = useState<string>();
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [intento, setIntento] = useState(0);
  useFocoAlPrimerInvalido(form, intento);

  const invalido = (campo: 'nombre' | 'uso', texto: string) => {
    (campo === 'nombre' ? setErrorNombre : setErrorUso)(texto);
    setIntento((n) => n + 1);
  };

  const guardar = async () => {
    if (guardando) return;
    const limpio = nombre.trim();
    const faltaNombre = !limpio ? COPY.vacio : limpio.length > MAX_NOMBRE ? COPY.largo : undefined;
    const faltaUso = enLlegada || enAdicional ? undefined : COPY.sinUso;
    setErrorNombre(faltaNombre);
    setErrorUso(faltaUso);
    setAviso(null);
    if (faltaNombre || faltaUso) { setIntento((n) => n + 1); return; }
    setGuardando(true);
    const cuerpo = { nombre: limpio, usaEnLlegada: enLlegada, usaEnViajeAdicional: enAdicional };
    try {
      if (motivo) await api.patch(`${RUTA_MOTIVOS}/${motivo.id}`, cuerpo);
      else await api.post(RUTA_MOTIVOS, { ...cuerpo, orden });
      onGuardado();
    } catch (e) {
      setGuardando(false);
      if (onFueraDeLista(e)) return;
      const status = e instanceof ApiError ? e.status : 0;
      if (codigoDe(e) === 'MOTIVO_SIN_USO') invalido('uso', COPY.sinUso);
      else if (status === 409) invalido('nombre', COPY.repetido);
      else if (status === 422) invalido('nombre', /m[áa]ximo/i.test((e as ApiError).message) ? COPY.largo : COPY.vacio);
      else setAviso(COPY.guardar);
    }
  };

  return (
    <FlitModal title={motivo ? 'Editar motivo' : 'Nuevo motivo'} onClose={onCerrar} restoreFocusRef={restoreFocusRef} cierreBloqueado={guardando}>
      <form ref={form} noValidate onSubmit={(e) => { e.preventDefault(); void guardar(); }} className="space-y-5">
        <Campo label="Nombre" obligatorio maxLength={MAX_NOMBRE} valor={nombre} error={errorNombre} disabled={guardando}
          onCambio={(v) => { setNombre(v); setErrorNombre(undefined); }} />
        <fieldset className="flit-focus m-0 min-w-0 rounded-[9px] border-0 p-0" tabIndex={-1} disabled={guardando}
          data-invalido={errorUso ? 'true' : undefined} aria-describedby={errorUso ? 'motivo-uso-error' : undefined}>
          <legend className={ROTULO}>Dónde se usa</legend>
          <div className="-mx-2 space-y-1">
            <Casilla checked={enLlegada} onCambio={(v) => { setEnLlegada(v); setErrorUso(undefined); }}
              titulo="Al pasar por FLIT" ayuda="Lo elige el mensajero, o quien registra un viaje hacia FLIT." />
            <Casilla checked={enAdicional} onCambio={(v) => { setEnAdicional(v); setErrorUso(undefined); }}
              titulo="En viajes adicionales" ayuda="Dice por qué se le cobra otro viaje al cliente." />
          </div>
          {errorUso && <p id="motivo-uso-error" className={ERROR_CAMPO}>{errorUso}</p>}
        </fieldset>
        {aviso && <InlineAlert tono="danger"><p className="m-0">{aviso}</p></InlineAlert>}
        <Botonera>
          <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" disabled={guardando} onClick={onCerrar}>Cancelar</GradientButton>
          <GradientButton type="submit" className="w-full sm:w-auto" ocupado={guardando}>
            {guardando ? 'Guardando…' : motivo ? 'Guardar cambios' : 'Crear motivo'}
          </GradientButton>
        </Botonera>
      </form>
    </FlitModal>
  );
}
