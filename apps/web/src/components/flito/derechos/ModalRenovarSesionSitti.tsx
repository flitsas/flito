// Épica #15156 — Renovar acceso OneDrive SITTI (Drive · Medellín).
// SPA solo habla con /api/flito/derechos/drive/sesion/*; el ticket HttpOnly lo setea la API.
// Copy de operador: sin paths, FedAuth, storage_state ni nombres SITTI_*.

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import toast from 'react-hot-toast';
import { api, ApiError, codigoDeError, errorMessage } from '../../../lib/api';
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
const MSG_NADA_QUE_DESCARTAR =
  'No había ninguna sesión que descartar. Intenta abrir el inicio de sesión de nuevo.';

export default function ModalRenovarSesionSitti({
  onClose,
  onRenovado,
  restoreFocusRef,
}: {
  onClose: () => void;
  onRenovado: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const [fase, setFase] = useState<'abriendo' | 'listo' | 'ocupada' | 'reintentar' | 'error'>('abriendo');
  const [descartando, setDescartando] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [novncPath, setNovncPath] = useState<string | null>(null);
  const [iframeRoto, setIframeRoto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const jobIdRef = useRef<string | null>(null);
  const cerradoRef = useRef(false);
  const exitoAnunciadoRef = useRef(false);
  const montadoRef = useRef(true);
  const cancelarBtnRef = useRef<HTMLButtonElement>(null);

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

  const iniciar = useCallback(async (vigente: () => boolean) => {
    setFase('abriendo');
    setAviso(null);
    try {
      const r = await api.post<IniciarSesion>(`${RUTA_SESION}/iniciar`, {});
      if (!vigente() || cerradoRef.current) {
        await cancelarEnServidor(r.jobId);
        return;
      }
      jobIdRef.current = r.jobId;
      setJobId(r.jobId);
      setNovncPath(r.novncPath);
      setFase('listo');
    } catch (e) {
      if (!vigente() || cerradoRef.current) return;
      if (codigoDeError(e) === 'SittiSesionBusy') {
        setFase('ocupada');
        return;
      }
      setAviso(errorMessage(e));
      setFase('error');
    }
  }, [cancelarEnServidor]);

  useEffect(() => {
    cerradoRef.current = false;
    montadoRef.current = true;
    let vigente = true;
    void iniciar(() => vigente);
    return () => {
      vigente = false;
      montadoRef.current = false;
    };
  }, [iniciar]);

  // El botón pulsado desaparece al volver a «abriendo»: el foco no debe quedar fuera del diálogo.
  useEffect(() => {
    if (fase === 'abriendo' && document.activeElement === document.body) cancelarBtnRef.current?.focus();
  }, [fase]);

  const reintentar = () => { void iniciar(() => montadoRef.current); };

  // Sin `jobId`: la sesión anterior no es de este modal; el servidor cancela la que tenga activa.
  const descartarYAbrir = async () => {
    if (descartando) return;
    setDescartando(true);
    setAviso(null);
    try {
      await api.post(`${RUTA_SESION}/cancelar`, {});
    } catch (e) {
      if (!montadoRef.current) return;
      if (e instanceof ApiError && e.status === 404) {
        setAviso(MSG_NADA_QUE_DESCARTAR);
        setFase('reintentar');
      } else {
        setAviso(`No se pudo descartar la sesión anterior. ${errorMessage(e)}`);
      }
      setDescartando(false);
      return;
    }
    if (!montadoRef.current) return;
    setDescartando(false);
    reintentar();
  };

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
    if (cancelando || confirmando || descartando) return;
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

  const ocupado = confirmando || cancelando || descartando;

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
        {(fase === 'abriendo' || fase === 'listo') && (
          <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
            Completa el inicio de sesión en la ventana, incluido el segundo factor si te lo pide.
            Usa la cuenta de contabilidad. Cuando hayas entrado, pulsa «Listo, ya inicié sesión».
          </p>
        )}

        {fase === 'abriendo' && (
          <div className="flex flex-1 items-center justify-center py-8">
            <Cargador texto="Abriendo la pantalla de inicio de sesión…" />
          </div>
        )}

        {fase === 'ocupada' && (
          <InlineAlert tono="warn" titulo="Ya hay una renovación de acceso en curso">
            <p className="m-0 mt-1">
              Puedes descartarla y abrir una nueva. Si otra persona la está usando, se le cerrará
              y perderá lo que lleve del inicio de sesión.
            </p>
          </InlineAlert>
        )}

        {fase === 'reintentar' && (
          <InlineAlert tono="info">
            <p className="m-0">{aviso}</p>
          </InlineAlert>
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

        {aviso && (fase === 'listo' || fase === 'ocupada') && (
          <InlineAlert tono="danger">
            <p className="m-0">{aviso}</p>
          </InlineAlert>
        )}

        <div className="mt-auto flex flex-wrap justify-end gap-2 pt-1">
          <GradientButton
            ref={cancelarBtnRef}
            type="button"
            variant="secondary"
            className="w-full sm:w-auto"
            disabled={ocupado}
            onClick={() => { void pedirCierre(); }}
          >
            Cancelar
          </GradientButton>
          {fase === 'ocupada' && (
            <GradientButton
              type="button"
              className="w-full sm:w-auto"
              ocupado={descartando}
              disabled={cancelando}
              onClick={() => { void descartarYAbrir(); }}
            >
              Descartar y abrir una nueva
            </GradientButton>
          )}
          {fase === 'reintentar' && (
            <GradientButton type="button" className="w-full sm:w-auto" disabled={cancelando} onClick={reintentar}>
              Reintentar
            </GradientButton>
          )}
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
