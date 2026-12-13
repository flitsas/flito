// Épica #15021, B3U-b — «No llegó» (UX §4 F1 y §12; `[DECIDIDO-EQUIPO P4]`). Motivo obligatorio, de 3 a 300 caracteres.
// Es local hasta que se confirma la recepción del grupo: viaja en `RecibirEnFlitCuerpo.excepciones`. Sin `autoFocus`: el
// kit enfoca el diálogo y, al cerrarlo, devuelve el foco a quien lo abrió.
import { useId, useState } from 'react';
import { LIMITES_TRAMOS_FLIT, type DocumentoEnCaminoDto } from '@operaciones/shared-types';
import FlitModal from '../../../flit/FlitModal';
import { formatoPlaca } from '../../../flit/Placa';
import { flitBtnPrimary, flitBtnSecondary, flitInp } from '../../../flit/flitPageKit';
import { NOMBRE_DOCUMENTO } from '../../../../lib/recogidaHoy';
import { conPunto, motivoNoLlegoValido } from '../../../../lib/tramos';
import { Botonera, ROTULO, TINTA_2 } from '../hoy/piezasHoy';

const { min, max } = LIMITES_TRAMOS_FLIT.motivoNoLlego;

export default function ModalNoLlego({ doc, mensajeroNombre, onCerrar, onConfirmar }: {
  doc: DocumentoEnCaminoDto;
  mensajeroNombre: string;
  onCerrar: () => void;
  onConfirmar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const id = useId();
  const valido = motivoNoLlegoValido(motivo);
  return (
    <FlitModal title="No llegó" antetitulo={`${NOMBRE_DOCUMENTO[doc.tipoDocumento]} · ${formatoPlaca(doc.placa)}`} onClose={onCerrar}>
      <p className={`m-0 text-sm ${TINTA_2}`}>
        {doc.compania.nombre} · Trámite {doc.idFlit}{doc.organismo ? ` · viene de ${doc.organismo.nombre}` : ''} con {conPunto(mensajeroNombre)}
      </p>
      <div className="mt-4">
        <label htmlFor={id} className={ROTULO}>Motivo (obligatorio)</label>
        <textarea id={id} rows={3} maxLength={max} className={flitInp} value={motivo}
          aria-describedby={`${id}-ayuda ${id}-cuenta ${id}-efecto`} placeholder="Ej.: el mensajero dice que se quedó en el organismo"
          onChange={(e) => setMotivo(e.target.value.slice(0, max))} />
        {/* La regla a la vista: con 1 o 2 caracteres la primaria sigue deshabilitada y aquí se lee por qué. */}
        <div className={`mt-1 flex items-start justify-between gap-3 text-xs ${TINTA_2}`}>
          <p id={`${id}-ayuda`} className="m-0">De {min} a {max} caracteres.</p>
          <p id={`${id}-cuenta`} className="m-0 tabular-nums">{motivo.length}/{max}</p>
        </div>
      </div>
      <p id={`${id}-efecto`} className={`mb-0 mt-2 text-sm ${TINTA_2}`}>
        Se guarda cuando confirme la recepción de lo de {mensajeroNombre}. Este documento no entra a FLIT: sigue en camino, con su motivo, para revisarlo con el mensajero.
      </p>
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={!valido} onClick={() => onConfirmar(motivo.trim())}>
          Marcar «No llegó»
        </button>
      </Botonera>
    </FlitModal>
  );
}
