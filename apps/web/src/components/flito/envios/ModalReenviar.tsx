// Épica #14712, bloque 5 — confirmación de «Reenviar soportes». Bug #15151: tipos presentes y Para/CC editables.
import { useEffect, useState } from 'react';
import type { EnviosTramiteEnvioSoportesRespuesta, TipoSoporteEnvio } from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { toastOk } from '../../flit/ToastFlito';
import { envioSoportesApi } from '../../../lib/api';
import FormularioOpcionesEnvio, { validarOpcionesManual } from './FormularioOpcionesEnvio';
import { copyErrorEnvios, destinatariosBodyEnvio, tiposPresentes } from './enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';

export default function ModalReenviar({ tramiteId, idFlit, placa, datos, puedeVerDestinatarios, onClose, onHecho }: {
  tramiteId: string;
  idFlit: string | null;
  placa: string | null;
  datos?: EnviosTramiteEnvioSoportesRespuesta | null;
  puedeVerDestinatarios: boolean;
  onClose: () => void;
  onHecho: () => void;
}) {
  const [registro, setRegistro] = useState<EnviosTramiteEnvioSoportesRespuesta | null>(datos ?? null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorVal, setErrorVal] = useState<string | null>(null);
  const tiposDisp = tiposPresentes(registro?.soportes ?? []);
  const [tiposSel, setTiposSel] = useState<TipoSoporteEnvio[]>(tiposDisp);
  const dest = registro?.destinatariosActuales ?? null;
  const soloPrueba = !!dest?.soloPrueba;
  const [paraTexto, setParaTexto] = useState('');
  const [ccTexto, setCcTexto] = useState('');

  useEffect(() => {
    if (datos || !puedeVerDestinatarios) return;
    let vivo = true;
    envioSoportesApi.enviosTramite(tramiteId).then((r) => { if (vivo) setRegistro(r); }).catch(() => { /* sin destinatarios */ });
    return () => { vivo = false; };
  }, [tramiteId, datos, puedeVerDestinatarios]);

  useEffect(() => {
    const t = tiposPresentes(registro?.soportes ?? []);
    setTiposSel(t);
    const d = registro?.destinatariosActuales;
    if (d && !d.soloPrueba) {
      setParaTexto(d.para.join(', '));
      setCcTexto(d.cc.join(', '));
    }
  }, [registro]);

  const reenviar = async () => {
    const err = validarOpcionesManual({
      tiposSeleccionados: tiposSel,
      paraTexto,
      ccTexto,
      exigeDestinatarios: puedeVerDestinatarios && !soloPrueba,
    });
    if (err) { setErrorVal(err); return; }
    setEnviando(true);
    setError(null);
    setErrorVal(null);
    try {
      await envioSoportesApi.reenviar({
        tramiteId,
        tiposSoporte: tiposSel,
        ...(soloPrueba ? {} : destinatariosBodyEnvio(paraTexto, ccTexto)),
      });
      toastOk(`Reenvío de ${placa ?? idFlit ?? 'el trámite'} en cola.`);
      onHecho();
    } catch (e) {
      setError(copyErrorEnvios(e, 'No se pudo reenviar.'));
      setEnviando(false);
    }
  };

  const nombre = idFlit ?? 'este trámite';

  return (
    <FlitModal title="Reenviar soportes" icono="correo" onClose={onClose} cierreBloqueado={enviando}>
      <div className="space-y-4">
        <p className="m-0 text-base">
          Se envía otra vez el correo de <strong className="tabular-nums">{nombre}</strong>{placa ? ` (${placa})` : ''} con los soportes que elijas
          {soloPrueba ? ' al usuario de prueba' : ' a los destinatarios que indiques'}.
        </p>
        {soloPrueba && dest && (
          <p className={`m-0 text-sm ${secundario}`}>
            En prueba: sale solo a <span className="break-all">{dest.para.join(', ')}</span>, con «[PRUEBA]» en el asunto.
          </p>
        )}
        {tiposDisp.length > 0 ? (
          <FormularioOpcionesEnvio
            tiposDisponibles={tiposDisp}
            tiposSeleccionados={tiposSel}
            onTipos={setTiposSel}
            paraTexto={paraTexto}
            onPara={setParaTexto}
            ccTexto={ccTexto}
            onCc={setCcTexto}
            muestraEmpaquetado={false}
            empaquetado="un_correo_por_tramite"
            onEmpaquetado={() => {}}
            ocultarDestinatarios={!puedeVerDestinatarios || soloPrueba}
          />
        ) : (
          <InlineAlert tono="warn"><p className="m-0">No hay soportes presentes para reenviar.</p></InlineAlert>
        )}
        {!dest && puedeVerDestinatarios && !soloPrueba && (
          <p className={`m-0 text-sm ${secundario}`} role="status">Cargando destinatarios actuales…</p>
        )}
        {!puedeVerDestinatarios && !soloPrueba && (
          <p className={`m-0 text-sm ${secundario}`}>Para y CC salen de la configuración vigente de su compañía.</p>
        )}
        {(error || errorVal) && <InlineAlert tono="danger"><p className="m-0">{error ?? errorVal}</p></InlineAlert>}
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton variant="secondary" onClick={onClose} disabled={enviando}>Cancelar</GradientButton>
          <GradientButton onClick={reenviar} disabled={enviando || tiposDisp.length === 0}>{enviando ? 'Reenviando…' : 'Reenviar'}</GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}