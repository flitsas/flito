// Épica #14712, bloque 5 — confirmación de «Reenviar soportes» (UX §4.3). La usan la sección «Envíos» del detalle del
// trámite (con los destinatarios ya cargados) y el ⋮ de la bandeja (los pide aquí si el usuario puede ver el registro:
// los correos son PII y solo salen de `GET …/tramites/:id/envios`, que registra la lectura).
import { useEffect, useState } from 'react';
import type { EnviosTramiteEnvioSoportesRespuesta } from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { toastOk } from '../../flit/ToastFlito';
import { envioSoportesApi } from '../../../lib/api';
import { copyErrorEnvios, etiquetaTipo, listaY } from './enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';
const caja = 'rounded-[9px] border border-[color:var(--color-border)] px-3 py-2 text-sm';

export default function ModalReenviar({ tramiteId, idFlit, placa, datos, puedeVerDestinatarios, onClose, onHecho }: {
  tramiteId: string;
  idFlit: string | null;
  placa: string | null;
  /** Registro ya cargado (detalle). Sin él, se pide si `puedeVerDestinatarios`. */
  datos?: EnviosTramiteEnvioSoportesRespuesta | null;
  puedeVerDestinatarios: boolean;
  onClose: () => void;
  onHecho: () => void;
}) {
  const [registro, setRegistro] = useState<EnviosTramiteEnvioSoportesRespuesta | null>(datos ?? null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (datos || !puedeVerDestinatarios) return;
    let vivo = true;
    envioSoportesApi.enviosTramite(tramiteId).then((r) => { if (vivo) setRegistro(r); }).catch(() => { /* sin destinatarios: copy general */ });
    return () => { vivo = false; };
  }, [tramiteId, datos, puedeVerDestinatarios]);

  const reenviar = async () => {
    setEnviando(true);
    setError(null);
    try {
      await envioSoportesApi.reenviar(tramiteId);
      toastOk(`Reenvío de ${placa ?? idFlit ?? 'el trámite'} en cola.`);
      onHecho();
    } catch (e) {
      setError(copyErrorEnvios(e, 'No se pudo reenviar.'));
      setEnviando(false);
    }
  };

  const dest = registro?.destinatariosActuales ?? null;
  const tipos = registro?.config?.tiposSoporte.map(etiquetaTipo) ?? [];
  const nombre = idFlit ?? 'este trámite';

  return (
    <FlitModal title="Reenviar soportes" icono="correo" onClose={onClose} cierreBloqueado={enviando}>
      <div className="space-y-4">
        <p className="m-0 text-base">
          Se envía otra vez el correo de <strong className="tabular-nums">{nombre}</strong>{placa ? ` (${placa})` : ''} con sus
          soportes vigentes{tipos.length ? ` (${listaY(tipos)})` : ''} a los destinatarios <strong>actuales</strong> de la configuración
          {dest ? ':' : '.'}
        </p>
        {dest && (dest.soloPrueba ? (
          <p className={`m-0 ${caja}`}>
            En prueba: sale solo al usuario de prueba, <span className="break-all">{dest.para.join(', ')}</span>, con «[PRUEBA]» en el asunto.
          </p>
        ) : (
          <ul className="m-0 list-none space-y-2 p-0" aria-label="Destinatarios del reenvío">
            <li className={caja}>Para: <span className="break-all">{dest.para.join(', ') || 'nadie'}</span></li>
            {dest.cc.length > 0 && <li className={caja}>CC: <span className="break-all">{dest.cc.join(', ')}</span></li>}
          </ul>
        ))}
        {!dest && <p className={`m-0 text-sm ${secundario}`}>Para y CC salen de la configuración vigente de su compañía.</p>}
        {error && <InlineAlert tono="danger"><p className="m-0">{error}</p></InlineAlert>}
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton variant="secondary" onClick={onClose} disabled={enviando}>Cancelar</GradientButton>
          <GradientButton onClick={reenviar} disabled={enviando}>{enviando ? 'Reenviando…' : 'Reenviar'}</GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
