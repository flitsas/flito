// Épica #15055, B2 (ADR-0064) — los dos diálogos del muro: elegir el trámite cuando la placa tiene varios y confirmar
// «Quitar de la cuenta». Mientras el API responde no se pueden cerrar ni volver a enviar.
import { useId, useState, type ReactNode, type RefObject } from 'react';
import type { FilaMuroCuentaDto } from '@operaciones/shared-types';
import FlitModal from '../../../flit/FlitModal';
import GradientButton from '../../../flit/GradientButton';
import InlineAlert from '../../../flit/InlineAlert';
import { Opcion } from '../piezasTramos';
import { Botonera, TINTA_1, TINTA_2 } from '../hoy/piezasHoy';
import { ESTADO_FLIT, MOTIVO_NO_ENTRA, companiaDe, placaDe, tramiteDe } from './textosMuro';

type Foco = RefObject<HTMLElement | null>;
const ANCHO = 'w-full sm:w-auto';

function ErrorDialogo({ children }: { children: ReactNode }) {
  return <div className="mt-4"><InlineAlert tono="danger"><p className="m-0">{children}</p></InlineAlert></div>;
}

const detalleCandidato = (f: FilaMuroCuentaDto) => [
  ESTADO_FLIT[f.estadoFlit], companiaDe(f), f.enCuenta.entra ? null : MOTIVO_NO_ENTRA[f.enCuenta.motivo],
].filter(Boolean).join(' · ');

export function ModalElegirTramite({ candidatos, enviando, error, foco, onCerrar, onElegir }: {
  candidatos: FilaMuroCuentaDto[];
  enviando: boolean;
  error: string | null;
  /** A dónde va el foco al cerrar: el campo de la placa. */
  foco: Foco;
  onCerrar: () => void;
  onElegir: (tramiteId: string) => void;
}) {
  const id = useId();
  const [elegido, setElegido] = useState<string | null>(null);
  return (
    <FlitModal antetitulo={`Placa ${placaDe(candidatos[0])}`} title="Agregar a la cuenta" wide onClose={onCerrar}
      cierreBloqueado={enviando} restoreFocusRef={foco}>
      <p className={`m-0 text-sm ${TINTA_1}`}>
        La placa tiene {candidatos.length} trámites por fuera de la cuenta. Elija el que entra a la cuenta de logística.
      </p>
      <fieldset className="m-0 mt-3 space-y-1 border-0 p-0">
        <legend className="sr-only">Trámites de la placa {placaDe(candidatos[0])}</legend>
        {candidatos.map((c) => (
          <Opcion key={c.tramiteId} name={`${id}-tramite`} checked={elegido === c.tramiteId} disabled={enviando}
            onElegir={() => setElegido(c.tramiteId)} titulo={`${c.tipoTramite ?? 'Trámite'} · ${c.idFlit}`} detalle={detalleCandidato(c)} />
        ))}
      </fieldset>
      {error && <ErrorDialogo>{error}</ErrorDialogo>}
      <p id={`${id}-pie`} className={`mb-0 mt-4 text-sm ${elegido ? TINTA_2 : `font-semibold ${TINTA_1}`}`}>
        {elegido ? 'Entra 1 trámite a la cuenta.' : 'Elija un trámite.'}
      </p>
      <Botonera>
        <GradientButton type="button" variant="secondary" className={ANCHO} disabled={enviando} onClick={onCerrar}>Cancelar</GradientButton>
        <GradientButton type="button" className={ANCHO} disabled={!elegido} ocupado={enviando} aria-describedby={`${id}-pie`}
          onClick={() => { if (elegido) onElegir(elegido); }}>
          {enviando ? 'Agregando…' : 'Agregar a la cuenta'}
        </GradientButton>
      </Botonera>
    </FlitModal>
  );
}

export function ModalQuitarDeCuenta({ fila, enviando, error, definitivo, foco, onCerrar, onConfirmar }: {
  fila: FilaMuroCuentaDto;
  enviando: boolean;
  error: string | null;
  /** No se puede quitar (ya salió a recogida o tiene viajes adicionales): repetir no cambia nada y solo queda cerrar. */
  definitivo: boolean;
  foco: Foco;
  onCerrar: () => void;
  onConfirmar: () => void;
}) {
  return (
    <FlitModal antetitulo={fila.placa ? `Placa ${placaDe(fila)}` : 'Sin placa'} title="Quitar de la cuenta" onClose={onCerrar}
      cierreBloqueado={enviando} restoreFocusRef={foco}>
      <p className={`m-0 text-sm ${TINTA_1}`}>
        {tramiteDe(fila)} de {companiaDe(fila)} sale de la cuenta de logística: deja de aparecer en «Hoy»{/* Con la logística prendida, la liquidación la cobra igual. El muro no sabe si ya está liquidado: si lo está, lo dice la respuesta. */}
        {fila.logistica === 'apagada' ? ' y, si todavía no está liquidado, su logística no se cobra.' : '.'}
      </p>
      {error && <ErrorDialogo>{error}</ErrorDialogo>}
      <Botonera>
        <GradientButton type="button" variant="secondary" className={ANCHO} disabled={enviando} onClick={onCerrar}>
          {definitivo ? 'Cerrar' : 'Cancelar'}
        </GradientButton>
        {!definitivo && (
          <GradientButton type="button" variant="alerta" className={ANCHO} ocupado={enviando} onClick={onConfirmar}>
            {enviando ? 'Quitando…' : 'Quitar de la cuenta'}
          </GradientButton>
        )}
      </Botonera>
    </FlitModal>
  );
}
