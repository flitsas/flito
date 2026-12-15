// Una fila de la sección «Viajes adicionales» del detalle del trámite: motivo, quién hizo el viaje, valor, cómo se fijó,
// quién y cuándo lo registró, y —si se puede— la confirmación EN FILA de «Quitar» con su DELETE (HU #12620; Épica #15055,
// B3, ADR-0065). Diseño: `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §3.
//
// La confirmación no es un diálogo: ya estamos dentro de uno (el detalle) y un segundo FlitModal sería trampa de foco sobre
// trampa de foco. El bloque SUSTITUYE a la fila —no se apila debajo—, así que la lista no salta.

import { useEffect, useRef, useState } from 'react';
import { nombreMotivoViaje, type ViajeLogistica } from '@operaciones/shared-types';
import { api } from '../../../lib/api';
import { pesos } from '../../../lib/pesos';
import {
  SIN_REGISTRAR, TEXTO_BLOQUEO, etiquetaFijacion, falloDeEscritura, quienLoHizo, rutaViajesDeTramite, textoConfirmarQuitar,
  type FalloEscritura,
} from '../../../lib/viajesLogistica';
import { flitBtnDanger, flitBtnSecondarySm } from '../../flit/flitPageKit';
import { Icono } from '../../flit/kit/Icono';
import { TINTA_1, TINTA_2 } from './hoy/piezasHoy';

const FILA = 'border-b border-[color:var(--color-divider)] py-3 last:border-b-0';

function LoHizo({ viaje }: { viaje: ViajeLogistica }) {
  const { nombre, tercero } = quienLoHizo(viaje);
  return (
    <p className={`m-0 mt-0.5 ${TINTA_1}`}>
      <span className={TINTA_2}>Lo hizo: </span>
      {nombre ? <>{nombre}{tercero && <span className={TINTA_2}> (tercero)</span>}</> : <span className={TINTA_2}>{SIN_REGISTRAR}</span>}
    </p>
  );
}

export default function FilaViajeLogistica({
  viaje, tramiteId, puedeQuitar, bloqueo, verQuienLoHizo, abierta, fecha, onAbrir, onCancelar, onQuitado, onFallo,
}: {
  viaje: ViajeLogistica;
  tramiteId: string;
  /** `logistica.viajes.quitar` Y el trámite editable. Sin las dos, el botón NO existe. */
  puedeQuitar: boolean;
  /** Donde iba «Quitar», el candado con la causa. */
  bloqueo: 'liquidado' | 'facturado' | null;
  verQuienLoHizo: boolean;
  /** Solo una confirmación abierta a la vez: el estado vive en la sección. */
  abierta: boolean;
  /** El `fecha()` de la página, para que la fila se lea como la bitácora de al lado. */
  fecha: (iso: string | null) => string;
  onAbrir: () => void;
  onCancelar: () => void;
  /** 204: la fila sale y el total lo trae el GET siguiente. El foco lo recoloca la sección. */
  onQuitado: (viaje: ViajeLogistica) => void;
  onFallo: (fallo: FalloEscritura) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const quitarRef = useRef<HTMLButtonElement>(null);
  const cancelarRef = useRef<HTMLButtonElement>(null);
  // Al abrir la confirmación el botón que la abrió deja de existir: el foco entra en «Cancelar», nunca por defecto sobre lo
  // que no tiene vuelta.
  useEffect(() => { if (abierta) cancelarRef.current?.focus(); }, [abierta]);
  // Al CANCELAR el foco vuelve a su «Quitar». `quitada` separa cancelar de conseguir quitarlo: entre el 204 y el GET la fila
  // sigue montada y sin la guarda robaría el foco para dejarlo en <body>.
  const estuvoAbierta = useRef(false);
  const quitada = useRef(false);
  useEffect(() => {
    if (!abierta && estuvoAbierta.current && !quitada.current) quitarRef.current?.focus();
    estuvoAbierta.current = abierta;
  }, [abierta]);

  const confirmar = async () => {
    setEnviando(true);
    try {
      await api.delete(`${rutaViajesDeTramite(tramiteId)}/${viaje.id}`);
      quitada.current = true;
      onQuitado(viaje);
    } catch (e) {
      onFallo(falloDeEscritura(e, 'quitar'));
      setEnviando(false);
      onCancelar();
    }
  };

  if (abierta) {
    return (
      <li className={FILA} data-id={viaje.id}
        // `useEscape` escucha en `window`: parar la propagación aquí hace que Esc cancele la confirmación y NO cierre el detalle.
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancelar(); } }}>
        <div className="rounded-[9px] border border-[color:var(--color-border-control)] p-3">
          <p className={`m-0 text-sm ${TINTA_1}`}>{textoConfirmarQuitar(viaje)}</p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button type="button" ref={cancelarRef} className={flitBtnSecondarySm} disabled={enviando} onClick={onCancelar}>Cancelar</button>
            <button type="button" className={`${flitBtnDanger} !h-8 !px-4 !text-[0.8125rem]`} disabled={enviando} onClick={() => { void confirmar(); }}>
              {enviando ? 'Quitando…' : 'Quitar viaje'}
            </button>
          </div>
        </div>
      </li>
    );
  }

  const detalle = viaje.motivoDetalle?.trim();
  return (
    <li className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm ${FILA}`} data-id={viaje.id}>
      <div className="min-w-0">
        <p className={`m-0 font-semibold ${TINTA_1}`}>Viaje {viaje.numero} · {nombreMotivoViaje(viaje)}</p>
        {detalle && <p className={`m-0 break-words ${TINTA_1}`}>{detalle}</p>}
        {verQuienLoHizo && <LoHizo viaje={viaje} />}
        <p className={`m-0 mt-0.5 text-xs ${TINTA_2}`}>
          {etiquetaFijacion(viaje)} · {viaje.registradoPorNombre ? `${viaje.registradoPorNombre}, ` : ''}{fecha(viaje.registradoEn)}
        </p>
      </div>
      <div className="flex flex-col items-end gap-2">
        <span className={`font-semibold tabular-nums ${TINTA_1}`}>{pesos(viaje.valor)}</span>
        {bloqueo && (
          <span className={`inline-flex items-center gap-1.5 py-1 text-[0.8125rem] ${TINTA_2}`}>
            <Icono nombre="candado" size={14} />{TEXTO_BLOQUEO[bloqueo].chip}
          </span>
        )}
        {puedeQuitar && (
          <button type="button" ref={quitarRef} className={flitBtnSecondarySm} aria-label={`Quitar viaje ${viaje.numero}`} onClick={onAbrir}>Quitar</button>
        )}
      </div>
    </li>
  );
}
