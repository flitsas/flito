// Épica #15021, B3U-b — «La transportadora entregó» (P7, G8; `POST …/flit/traslados/:id/entregado-transportadora`).
// Acción de fila en «Actas» sobre el envío por paquetería en tránsito. Solo Operaciones y con sesión: queda registrado
// con el usuario y la hora (el PDF dice «Confirmado en FLITO por <usuario>»); no hay firma. Confirmación de un paso,
// con la `Idempotency-Key` estable entre reintentos.
import { useEffect, useRef, useState } from 'react';
import type { ActaFilaLogistica } from '@operaciones/shared-types';
import { confirmarEntregaTransportadora, crearClaveIdempotente, errorFlit } from '../../../lib/logisticaTramosApi';
import { plural } from '../../../lib/recogidaHoy';
import { conPunto, textoDireccionEntrega } from '../../../lib/tramos';
import FlitModal from '../../flit/FlitModal';
import InlineAlert from '../../flit/InlineAlert';
import { toastOk } from '../../flit/ToastFlito';
import { flitBtnPrimary, flitBtnSecondary } from '../../flit/flitPageKit';
import { Botonera, TINTA_1, TINTA_2 } from './hoy/piezasHoy';

export default function ModalTransportadoraEntrego({ acta, onCerrar, onConfirmada, onListaVieja }: {
  acta: ActaFilaLogistica;
  onCerrar: () => void;
  onConfirmada: () => void;
  /** Lo que se ve quedó viejo (409, 403, 404): la consola recarga sus listas. */
  onListaVieja: () => void;
}) {
  const tramo = acta.tramo ?? null;
  const cia = acta.companiaNombre ?? 'la compañía';
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ titulo: string; texto: string } | null>(null);
  const clave = useRef(crearClaveIdempotente());
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const confirmar = async () => {
    if (ocupado || !acta.trasladoId) return;
    const k = clave.current.para({ trasladoId: acta.trasladoId });
    setOcupado(true);
    setAviso(null);
    try {
      const r = await confirmarEntregaTransportadora(acta.trasladoId, k);
      clave.current.olvidar();
      toastOk(conPunto(`Entrega confirmada: ${plural(r.documentos, 'documento', 'documentos')} de ${cia}${tramo?.transportadora ? `, por ${tramo.transportadora}` : ''}`));
      onConfirmada();
    } catch (e) {
      const er = errorFlit(e, 'transportadora');
      if (!er.reintentable) clave.current.olvidar();
      if (!vivo.current) return;
      setAviso({ titulo: er.titulo, texto: er.texto });
      if (er.recargar) onListaVieja();
    } finally {
      if (vivo.current) setOcupado(false);
    }
  };

  return (
    <FlitModal title="La transportadora entregó" antetitulo={cia} onClose={onCerrar} cierreBloqueado={ocupado}>
      {aviso && (
        <div className="mb-4">
          <InlineAlert tono="danger" titulo={aviso.titulo || undefined}><p className="m-0">{aviso.texto}</p></InlineAlert>
        </div>
      )}
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className={TINTA_2}>Lleva</dt>
        <dd className={`m-0 ${TINTA_1}`}>{plural(acta.documentos, 'documento', 'documentos')}</dd>
        {tramo?.transportadora && <><dt className={TINTA_2}>Transportadora</dt><dd className={`m-0 ${TINTA_1}`}>{tramo.transportadora}</dd></>}
        {tramo?.guia && <><dt className={TINTA_2}>Guía</dt><dd className={`m-0 tabular-nums ${TINTA_1}`}>{tramo.guia}</dd></>}
        <dt className={TINTA_2}>Entrega en</dt>
        <dd className={`m-0 break-words ${TINTA_1}`}>{textoDireccionEntrega(tramo)}</dd>
      </dl>
      <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>
        Los documentos quedan entregados a {conPunto(cia)} Queda registrado con su usuario y la hora: no hace falta firma.
      </p>
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado} aria-busy={ocupado || undefined}
          onClick={() => void confirmar()}>
          {ocupado ? 'Confirmando…' : 'Confirmar entrega'}
        </button>
      </Botonera>
    </FlitModal>
  );
}
