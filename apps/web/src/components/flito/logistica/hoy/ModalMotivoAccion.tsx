// Épica #15021 (bloque 1) — diálogo con motivo obligatorio de las acciones por documento (diseño §3.7):
//   · «Lo gestiona el cliente» (in-house): sale de FLITO; sin tramo, cobro ni alerta. Spec UX §7.
//   · «Llega por correo a FLIT»: el contrato exige motivo también aquí (`AccionDocumentosCuerpo.motivo`, 400
//     `MOTIVO_REQUERIDO`), así que la acción pasa por este diálogo en vez de ser inmediata como en la maqueta.
// Un solo motivo para todo el lote: queda en cada documento. Sin `autoFocus` (spec N19): el kit enfoca el diálogo y, al
// cerrarlo, devuelve el foco a quien lo abrió.
import { useId, useState } from 'react';
import { MAX_MOTIVO_RECOGIDA, type DocumentoHoyDto } from '@operaciones/shared-types';
import FlitModal from '../../../flit/FlitModal';
import Placa, { formatoPlaca } from '../../../flit/Placa';
import { flitBtnPrimary, flitBtnSecondary, flitInp } from '../../../flit/flitPageKit';
import { llaveDe, plural } from '../../../../lib/recogidaHoy';
import { Botonera, ROTULO, TINTA_1, TINTA_2 } from './piezasHoy';
import { nombreDocumento } from '../../../../lib/documentosRecogida';

export type AccionConMotivo = 'in_house' | 'por_correo';

const TEXTOS: Record<AccionConMotivo, {
  titulo: string; ejemplo: string; uno: string; varios: string; primaria: string; icono: 'empresas' | 'correo';
}> = {
  in_house: {
    titulo: 'Lo gestiona el cliente',
    ejemplo: 'Ej.: el cliente lo recoge con su propio mensajero',
    uno: 'Este documento sale de FLITO: no va en ninguna recogida, no genera viaje ni cobro y no alerta por días. Puede deshacerlo después en «Los gestiona el cliente», mientras el trámite siga esperando el documento.',
    varios: 'Estos documentos salen de FLITO: no van en ninguna recogida, no generan viaje ni cobro y no alertan por días. El motivo queda en cada uno. Puede deshacerlo después en «Los gestiona el cliente», mientras sus trámites sigan esperando los documentos.',
    primaria: 'Marcar como gestión del cliente',
    icono: 'empresas',
  },
  por_correo: {
    titulo: 'Llega por correo a FLIT',
    ejemplo: 'Ej.: el organismo lo envía por correo certificado',
    uno: 'Este documento no va con el mensajero: se recibe en FLIT. Puede volverlo a pendientes desde «Llegan por correo a FLIT».',
    varios: 'Estos documentos no van con el mensajero: se reciben en FLIT. El motivo queda en cada uno. Puede volverlos a pendientes desde «Llegan por correo a FLIT».',
    primaria: 'Marcar como correo a FLIT',
    icono: 'correo',
  },
};

export default function ModalMotivoAccion({ accion, docs, ocupado, error, onCerrar, onConfirmar }: {
  accion: AccionConMotivo;
  docs: DocumentoHoyDto[];
  ocupado: boolean;
  error: string | null;
  onCerrar: () => void;
  onConfirmar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const id = useId();
  const t = TEXTOS[accion];
  const uno = docs.length === 1 ? docs[0] : null;
  return (
    <FlitModal title={t.titulo}
      antetitulo={uno ? `${nombreDocumento(uno)} · ${uno.placa ? formatoPlaca(uno.placa) : 'sin placa'}` : plural(docs.length, 'documento', 'documentos')}
      icono={t.icono} onClose={onCerrar} cierreBloqueado={ocupado}>
      {uno ? (
        <p className={`m-0 text-sm ${TINTA_2}`}>
          {uno.companiaNombre} · Trámite {uno.idFlit}{uno.organismoNombre ? ` · ${uno.organismoNombre}` : ''}
        </p>
      ) : (
        <ul className="m-0 max-h-[min(30vh,12rem)] list-none overflow-y-auto rounded-[9px] border border-[color:var(--color-border)] p-0"
          aria-label="Documentos que se marcan">
          {docs.map((d) => (
            <li key={llaveDe(d)} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--color-divider)] px-3 py-2 text-sm last:border-b-0">
              {d.placa ? <Placa placa={d.placa} /> : <span className={TINTA_2}>Sin placa</span>}
              <span className="min-w-0 flex-1">
                <span className={`block ${TINTA_1}`}>{nombreDocumento(d)}</span>
                <span className={`block text-xs ${TINTA_2}`}>{d.companiaNombre} · Trámite {d.idFlit}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        <label htmlFor={id} className={ROTULO}>Motivo (obligatorio)</label>
        <textarea id={id} rows={3} maxLength={MAX_MOTIVO_RECOGIDA} className={flitInp} value={motivo} disabled={ocupado}
          placeholder={t.ejemplo} aria-describedby={`${id}-efecto`} onChange={(e) => setMotivo(e.target.value)} />
      </div>
      <p id={`${id}-efecto`} className={`mb-0 mt-3 text-sm ${TINTA_2}`}>{uno ? t.uno : t.varios}</p>
      {error && <p role="alert" className="mb-0 mt-3 text-sm text-[color:var(--flit-danger-ink)]">{error}</p>}
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || !motivo.trim()}
          aria-busy={ocupado || undefined} onClick={() => onConfirmar(motivo.trim())}>
          {ocupado ? 'Guardando…' : uno ? t.primaria : `${t.primaria} (${docs.length})`}
        </button>
      </Botonera>
    </FlitModal>
  );
}
