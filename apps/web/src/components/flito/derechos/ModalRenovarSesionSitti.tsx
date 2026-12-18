// Épica #15156 — Renovar acceso OneDrive SITTI (Drive · Medellín).
// SPA solo habla con /api/flito/derechos/drive/sesion/*; el ticket HttpOnly lo setea la API.
// Copy de operador: sin paths, FedAuth, storage_state ni nombres SITTI_*.

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import toast from 'react-hot-toast';
import { api, errorMessage } from '../../../lib/api';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { Cargador } from '../../flit/Cargador';

const RUTA_SESION = '/flito/derechos/drive/sesion';
const POLL_MS = 2_500;

type EstadoSesion = 'idle' | 'starting' | 'awaiting_login' | 'succeeded' | 'failed' | 'cancelled';

interface IniciarSesion {
  jobId: string;
  status: string;
  novncPath: string;
  expiresAt: string;
}

interface EstadoSesionRespuesta {
  status: EstadoSesion;
  jobId?: string;
  message?: string;
}

const MSG_POST_LISTO =
  'La sesión aún no está disponible. Espera un momento e inténtalo de nuevo, o cancela y vuelve a abrir Renovar acceso.';

export default function ModalRenovarSesionSitti({
  onClose,
  onRenovado,
  restoreFocusRef,
}: {
  onClose: () => void;
  onRenovado: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const [fase, setFase] = useState<'abriendo' | 'listo' | 'error'>('abriendo');
  const [jobId, setJobId] = useState<string | null>(null);
  const [novncPath, setNovncPath] = useState<string | null>(null);
  const [iframeRoto, setIframeRoto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const jobIdRef = useRef<string | null>(null);
  const cerradoRef = useRef(false);
  const exitoAnunciadoRef = useRef(false);

  const cerrarTrasExito = useCallback(() => {
    if (exitoAnunciadoRef.current) return;
    exitoAnunciadoRef.current = true;
    toast.success('Acceso renovado. Actualizando el listado…');
    onRenovado();
    onClose();
  }, [onClose, onRenovado]);

  const cancelarEnServidor = useCallback(async (id: string | null) => {
    if (!id) return;
    try {
      await api.post(`${RUTA_SESION}/cancelar`, { jobId: id });
    } catch {
      // Best-effort: el modal ya se cierra; no bloquear al operador.
    }
  }, []);

  useEffect(() => {
    cerradoRef.current = false;
    let cancelado = false;

    (async () => {
      try {
        const r = await api.post<IniciarSesion>(`${RUTA_SESION}/iniciar`, {});
        if (cancelado || cerradoRef.current) {
          await cancelarEnServidor(r.jobId);
          return;
        }
        jobIdRef.current = r.jobId;
        setJobId(r.jobId);
        setNovncPath(r.novncPath);
        setFase('listo');
      } catch (e) {
        if (cancelado || cerradoRef.current) return;
        setAviso(errorMessage(e));
        setFase('error');
      }
    })();

    return () => {
      cancelado = true;
    };
  }, [cancelarEnServidor]);

  // Poll del estado mientras el modal está abierto con un job activo.
  useEffect(() => {
    if (fase !== 'listo' || !jobId) return;
    let vivo = true;

    const tick = async () => {
      try {
        const e = await api.get<EstadoSesionRespuesta>(`${RUTA_SESION}/estado`);
        if (!vivo || cerradoRef.current) return;
        if (e.status === 'succeeded') {
          cerrarTrasExito();
          return;
        }
        if (e.status === 'failed') {
          setAviso(e.message?.trim() || 'No se pudo renovar el acceso. Inténtalo de nuevo.');
        }
      } catch {
        // Silencioso en poll: el operador confirma con «Listo» o cancela.
      }
    };

    void tick();
    const id = window.setInterval(() => { void tick(); }, POLL_MS);
    return () => {
      vivo = false;
      window.clearInterval(id);
    };
  }, [fase, jobId, cerrarTrasExito]);

  const pedirCierre = async () => {
    if (cancelando || confirmando) return;
    setCancelando(true);
    cerradoRef.current = true;
    await cancelarEnServidor(jobIdRef.current);
    onClose();
  };

  const confirmarListo = async () => {
    if (confirmando || cancelando) return;
    setConfirmando(true);
    setAviso(null);
    try {
      const e = await api.get<EstadoSesionRespuesta>(`${RUTA_SESION}/estado`);
      if (e.status === 'succeeded') {
        cerradoRef.current = true;
        cerrarTrasExito();
        return;
      }
      if (e.status === 'failed') {
        setAviso(e.message?.trim() || 'No se pudo renovar el acceso. Inténtalo de nuevo.');
      } else {
        setAviso(MSG_POST_LISTO);
      }
    } catch (err) {
      setAviso(errorMessage(err) || MSG_POST_LISTO);
    } finally {
      setConfirmando(false);
    }
  };

  const abrirPestana = () => {
    if (!novncPath) return;
    window.open(novncPath, '_blank', 'noopener,noreferrer');
  };

  const ocupado = confirmando || cancelando;

  return (
    <FlitModal
      full
      title="Renovar acceso a OneDrive"
      onClose={() => { void pedirCierre(); }}
      cierreBloqueado={ocupado}
      restoreFocusRef={restoreFocusRef}
      icono="nube-alerta"
    >
      <div className="flex h-full min-h-0 flex-col gap-4">
        <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
          Completa el inicio de sesión en la ventana, incluido el segundo factor si te lo pide.
          Usa la cuenta de contabilidad. Cuando hayas entrado, pulsa «Listo, ya inicié sesión».
        </p>

        {fase === 'abriendo' && (
          <div className="flex flex-1 items-center justify-center py-8">
            <Cargador texto="Abriendo la pantalla de inicio de sesión…" />
          </div>
        )}

        {fase === 'error' && (
          <InlineAlert tono="danger" titulo="No se pudo abrir el inicio de sesión">
            <p className="m-0 mt-1">{aviso ?? 'Inténtalo de nuevo en un momento.'}</p>
          </InlineAlert>
        )}

        {fase === 'listo' && novncPath && (
          <>
            {iframeRoto ? (
              <InlineAlert
                tono="warn"
                titulo="No se pudo mostrar la pantalla aquí"
                accion={(
                  <GradientButton type="button" variant="secondary" size="sm" onClick={abrirPestana}>
                    Abrir en pestaña nueva
                  </GradientButton>
                )}
              >
                <p className="m-0 mt-1">
                  Ábrela en una pestaña nueva para iniciar sesión y vuelve aquí cuando termines.
                </p>
              </InlineAlert>
            ) : (
              <div className="relative min-h-[min(60vh,28rem)] flex-1 overflow-hidden rounded-[9px] border border-[color:var(--kit-borde)] bg-[color:var(--kit-hover)]">
                <iframe
                  title="Inicio de sesión de OneDrive"
                  src={novncPath}
                  className="absolute inset-0 h-full w-full border-0"
                  onLoad={() => setIframeRoto(false)}
                  onError={() => setIframeRoto(true)}
                  allow="clipboard-read; clipboard-write"
                />
              </div>
            )}
          </>
        )}

        {aviso && fase === 'listo' && (
          <InlineAlert tono="danger">
            <p className="m-0">{aviso}</p>
          </InlineAlert>
        )}

        <div className="mt-auto flex flex-wrap justify-end gap-2 pt-1">
          <GradientButton
            type="button"
            variant="secondary"
            className="w-full sm:w-auto"
            disabled={ocupado}
            onClick={() => { void pedirCierre(); }}
          >
            Cancelar
          </GradientButton>
          {fase === 'listo' && (
            <GradientButton
              type="button"
              className="w-full sm:w-auto"
              ocupado={confirmando}
              disabled={cancelando}
              onClick={() => { void confirmarListo(); }}
            >
              Listo, ya inicié sesión
            </GradientButton>
          )}
        </div>
      </div>
    </FlitModal>
  );
}
