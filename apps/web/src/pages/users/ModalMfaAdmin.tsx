// Épica #14706 — modal del administrador «Verificación en dos pasos de {nombre}» (spec UX §2 A1/A2, F8).
//
// Acciones según el estado de la fila (contrato ADR-0059 D7 + F1, sin función nueva):
//   Inactiva      → «Activar»: exige vincular en el próximo ingreso (`PUT …/mfa/exigencia` true).
//   Por vincular  → «Cancelar activación» (`PUT …/mfa/exigencia` false).
//   Activa        → «Desactivar…» (`POST …/mfa/desactivar`: borra el factor y la exigencia y NO
//                   cierra sesiones) y «Resetear…» (`POST …/mfa/restablecer`: borra la vinculación
//                   y los respaldos, conserva la exigencia y SÍ cierra sus sesiones).
// Las destructivas confirman en el mismo modal (A2, foco inicial en «Volver»). La fila propia ve el
// estado con las acciones deshabilitadas y el motivo (D7 de la UX). El admin nunca ve QR ni clave.
// Errores dentro del modal (`role="alert"`), nunca el texto crudo del API; el éxito es toast.

import { useEffect, useRef, useState } from 'react';
import FlitModal from '../../components/flit/FlitModal';
import GradientButton from '../../components/flit/GradientButton';
import StatusChip from '../../components/flit/StatusChip';
import { toastOk } from '../../components/flit/ToastFlito';
import { ApiError } from '../../lib/api';
import { CHIP_MFA, mfaApi, vistaMfa } from '../../lib/mfaApi';
import type { User } from './types';

type Operacion = 'activar' | 'cancelar' | 'resetear' | 'desactivar';
type Confirmacion = 'resetear' | 'desactivar';

const MOTIVO_PROPIO = 'Gestione su propia verificación desde Mi perfil.';

function mensajeError(e: unknown): string {
  const s = e instanceof ApiError ? e.status : 0;
  if (s === 403) return 'No tiene permiso para gestionar la verificación en dos pasos de otros usuarios.';
  if (s === 404) return 'Este usuario ya no está disponible. Cierre y actualice la lista.';
  return 'No pudimos aplicar el cambio. Intente de nuevo.';
}

export default function ModalMfaAdmin({ user, esPropio, onClose, onCambio }: {
  user: User;
  esPropio: boolean;
  onClose: () => void;
  /** Tras un cambio: recarga la lista para que el chip de la fila quede al día. */
  onCambio: () => void;
}) {
  const nombre = user.name || user.username;
  const [confirmar, setConfirmar] = useState<Confirmacion | null>(null);
  const [enCurso, setEnCurso] = useState<Operacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const confirmacionRef = useRef<HTMLDivElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  // A2: el foco va a «Volver», no a la acción destructiva; de vuelta en A1, al título del paso.
  useEffect(() => {
    if (confirmar) confirmacionRef.current?.querySelector<HTMLButtonElement>('[data-volver]')?.focus();
    else tituloRef.current?.focus();
  }, [confirmar]);

  const ejecutar = async (op: Operacion): Promise<void> => {
    if (enCurso) return;
    setEnCurso(op);
    setError(null);
    try {
      if (op === 'resetear') await mfaApi.restablecer(user.id);
      else if (op === 'desactivar') await mfaApi.desactivarDe(user.id);
      else await mfaApi.exigencia(user.id, op === 'activar');
      const ok: Record<Operacion, string> = {
        activar: `Verificación en dos pasos activada. ${nombre} la vinculará en su próximo ingreso.`,
        cancelar: 'Activación cancelada.',
        resetear: 'Verificación en dos pasos reseteada.',
        desactivar: 'Verificación en dos pasos desactivada.',
      };
      toastOk(ok[op]);
      onCambio();
      onClose();
    } catch (e) {
      setEnCurso(null);
      setError(mensajeError(e));
    }
  };

  const ocupado = enCurso !== null;
  const vista = user.mfa ? vistaMfa(user.mfa) : null;
  const pie = 'mt-5 flex flex-col-reverse gap-2 border-t border-[color:var(--color-border)] pt-4 sm:flex-row sm:flex-wrap sm:justify-end';
  const boton = 'w-full justify-center sm:w-auto';
  const avisoError = error && (
    <p role="alert" className="m-0 text-sm font-medium text-[color:var(--kit-naranja-texto)]">{error}</p>
  );

  return (
    <FlitModal title={`Verificación en dos pasos de ${nombre}`} icono="candado" onClose={onClose} cierreBloqueado={ocupado}>
      {confirmar ? (
        <div ref={confirmacionRef} className="flex flex-col gap-3 text-left text-[0.9375rem] text-[color:var(--color-text-primary)]">
          <h3 className="m-0 text-base font-semibold">
            {confirmar === 'resetear'
              ? `¿Resetear la verificación en dos pasos de ${nombre}?`
              : `¿Desactivar la verificación en dos pasos de ${nombre}?`}
          </h3>
          <ul className="m-0 grid list-disc gap-1 pl-5">
            {confirmar === 'resetear' ? (
              <>
                <li>Se borra la vinculación con su app.</li>
                <li>Sus códigos de respaldo dejan de servir.</li>
                <li>Se cierran todas sus sesiones abiertas.</li>
                <li>En su próximo ingreso tendrá que vincular su app de nuevo.</li>
              </>
            ) : (
              <>
                <li>Entrará solo con usuario y contraseña.</li>
                <li>Su vinculación y sus códigos de respaldo dejan de servir.</li>
              </>
            )}
          </ul>
          {avisoError}
          <div className={pie}>
            <GradientButton data-volver="" type="button" variant="secondary" onClick={() => { setConfirmar(null); setError(null); }}
              disabled={ocupado} className={boton}>
              Volver
            </GradientButton>
            <GradientButton type="button" variant="alerta" ocupado={ocupado} onClick={() => void ejecutar(confirmar)} className={boton}>
              {confirmar === 'resetear' ? 'Resetear verificación' : 'Desactivar verificación'}
            </GradientButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-left text-[0.9375rem] text-[color:var(--color-text-primary)]">
          <h3 ref={tituloRef} tabIndex={-1} className="sr-only">Estado de la verificación en dos pasos</h3>
          {vista === null ? (
            // Sin `mfa` en la fila (API anterior o fila incompleta): se dice, no se supone «Inactiva».
            <div role="alert" data-kit="error">
              <p className="m-0 font-semibold">No pudimos leer el estado de la verificación de {nombre}.</p>
              <p className="mt-1 text-sm text-[color:var(--color-text-tertiary)]">Cierre y actualice la lista para intentarlo de nuevo.</p>
            </div>
          ) : (
            <>
              <div><StatusChip tone={CHIP_MFA[vista].tone}>{CHIP_MFA[vista].texto}</StatusChip></div>
              {vista === 'activa' && (
                <p className="m-0">Si {nombre} perdió el celular o cambió de app, resetee su verificación.</p>
              )}
              {vista === 'inactiva' && (
                <p className="m-0">
                  Al activarla, {nombre} tendrá que vincular su app de autenticación la próxima vez que inicie sesión.
                  Usted no verá su código QR.
                </p>
              )}
              {vista === 'por_vincular' && <p className="m-0">{nombre} vinculará su app en su próximo ingreso.</p>}
            </>
          )}
          {esPropio && vista !== null && (
            <p id="mfa-admin-motivo" className="m-0 text-xs text-[color:var(--color-text-tertiary)]">{MOTIVO_PROPIO}</p>
          )}
          {avisoError}
          <div className={pie}>
            <GradientButton type="button" variant="secondary" onClick={onClose} disabled={ocupado} className={boton}>Cerrar</GradientButton>
            {vista !== null && (() => {
              const deshabilitada = esPropio || ocupado;
              const describe = esPropio ? 'mfa-admin-motivo' : undefined;
              if (vista === 'inactiva') {
                return (
                  <GradientButton type="button" ocupado={enCurso === 'activar'} disabled={deshabilitada} aria-describedby={describe}
                    onClick={() => void ejecutar('activar')} className={boton}>
                    Activar
                  </GradientButton>
                );
              }
              if (vista === 'por_vincular') {
                return (
                  <GradientButton type="button" variant="secondary" ocupado={enCurso === 'cancelar'} disabled={deshabilitada}
                    aria-describedby={describe} onClick={() => void ejecutar('cancelar')} className={boton}>
                    Cancelar activación
                  </GradientButton>
                );
              }
              return (
                <>
                  <GradientButton type="button" variant="secondary" disabled={deshabilitada} aria-describedby={describe}
                    onClick={() => setConfirmar('desactivar')} className={boton}>
                    Desactivar…
                  </GradientButton>
                  <GradientButton type="button" variant="alerta" disabled={deshabilitada} aria-describedby={describe}
                    onClick={() => setConfirmar('resetear')} className={boton}>
                    Resetear…
                  </GradientButton>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </FlitModal>
  );
}
