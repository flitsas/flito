// Épica #15147 — «Configuración global de la ingesta» (solo con la función `configurar`). Una sola configuración por
// instalación: ID de aplicación y tenant de Entra + interruptor de la ingesta automática. NUNCA se pide ni se pinta un
// secreto, llave o redirect (viven en el ambiente). Un solo PUT al pulsar «Guardar» (sin autoguardado). Los ids no son
// secretos pero tampoco salen de la pantalla: ni toasts, ni consola, ni URL.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConfigGlobalOutlookDto } from '@operaciones/shared-types';
import { ApiError } from '../../../lib/api';
import { outlookApi } from '../../../lib/outlookApi';
import { errorDeClientId, errorDeTenantId, normalizarIdEntra } from '../../../lib/outlook';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import FlitSwitch from '../../flit/FlitSwitch';
import { FlitCard, flitInp } from '../../flit/flitPageKit';
import { toastError, toastOk } from '../../flit/ToastFlito';
import ModalCambiarAplicacionOutlook from './ModalCambiarAplicacionOutlook';

type Fase = { fase: 'cargando' } | { fase: 'error'; sinPermiso: boolean } | { fase: 'lista'; cfg: ConfigGlobalOutlookDto };

const sec = { color: 'var(--color-text-secondary)' } as const;
const err = { color: 'var(--kit-rojo-texto)' } as const;

export default function ConfigGlobalOutlook({ onActualizada }: { onActualizada: (cfg: ConfigGlobalOutlookDto) => void }) {
  const [estado, setEstado] = useState<Fase>({ fase: 'cargando' });
  const [nonce, setNonce] = useState(0);
  const [clientId, setClientId] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [ingesta, setIngesta] = useState(false);
  const [errClient, setErrClient] = useState<string | null>(null);
  const [errTenant, setErrTenant] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const clientRef = useRef<HTMLInputElement>(null);
  const tenantRef = useRef<HTMLInputElement>(null);
  const botonGuardar = useRef<HTMLButtonElement>(null);

  const aplicar = useCallback((cfg: ConfigGlobalOutlookDto) => {
    setClientId(cfg.clientId ?? ''); setTenantId(cfg.tenantId ?? ''); setIngesta(cfg.ingestaActiva);
    setErrClient(null); setErrTenant(null);
    setEstado({ fase: 'lista', cfg });
  }, []);

  useEffect(() => {
    let vivo = true;
    setEstado({ fase: 'cargando' });
    outlookApi.config().then((cfg) => { if (vivo) aplicar(cfg); })
      .catch((e) => { if (vivo) setEstado({ fase: 'error', sinPermiso: e instanceof ApiError && e.status === 403 }); });
    return () => { vivo = false; };
  }, [nonce, aplicar]);

  if (estado.fase === 'cargando') {
    return (
      <section aria-labelledby="titulo-config-global">
        <FlitCard className="space-y-2">
          <h2 id="titulo-config-global" className="m-0 text-base font-semibold" style={{ color: 'var(--color-text-primary)' }}>Configuración global de la ingesta</h2>
          <p role="status" aria-busy="true" className="m-0 text-sm" style={sec}>Cargando configuración…</p>
        </FlitCard>
      </section>
    );
  }
  if (estado.fase === 'error') {
    return (
      <section aria-labelledby="titulo-config-global">
        <h2 id="titulo-config-global" className="sr-only">Configuración global de la ingesta</h2>
        <InlineAlert tono="danger" titulo={estado.sinPermiso ? 'No tienes permiso para ver la configuración global.' : 'No se pudo cargar la configuración global.'}
          accion={estado.sinPermiso ? undefined : <GradientButton variant="secondary" size="sm" onClick={() => setNonce((n) => n + 1)}>Reintentar</GradientButton>}>
          {!estado.sinPermiso && <p className="m-0">Comprueba la conexión e inténtalo de nuevo.</p>}
        </InlineAlert>
      </section>
    );
  }

  const cfg = estado.cfg;
  const vacia = !cfg.clientId && !cfg.tenantId;
  const idsValidos = errorDeClientId(clientId) === null && errorDeTenantId(tenantId) === null;
  const cambiaApp = normalizarIdEntra(clientId) !== (cfg.clientId ?? '') || normalizarIdEntra(tenantId) !== (cfg.tenantId ?? '');
  const sucio = cambiaApp || ingesta !== cfg.ingestaActiva;
  const invalidaConexiones = !vacia && cambiaApp && cfg.conexionesConAutorizacion > 0;
  const actualizado = cfg.actualizadoEn ? new Date(cfg.actualizadoEn) : null;

  const enviar = async () => {
    setGuardando(true);
    try {
      const nueva = await outlookApi.guardarConfig({ clientId: normalizarIdEntra(clientId), tenantId: normalizarIdEntra(tenantId), ingestaActiva: ingesta });
      aplicar(nueva); onActualizada(nueva); setConfirmar(false);
      toastOk('Configuración guardada. El cambio aplica en el siguiente ciclo (≈1 min), sin reiniciar nada.');
      setAnuncio('Configuración guardada.');
    } catch (e) {
      setConfirmar(false);
      if (e instanceof ApiError && e.status === 403) toastError('No tienes permiso para cambiar esta configuración.');
      else if (e instanceof ApiError && e.status === 400) toastError('Revisa el ID de aplicación y el tenant: alguno no es válido.');
      else toastError('No se pudo guardar la configuración. Inténtalo de nuevo.', () => void enviar());
    } finally { setGuardando(false); }
  };

  const guardar = () => {
    const eC = errorDeClientId(clientId); const eT = errorDeTenantId(tenantId);
    setErrClient(eC); setErrTenant(eT);
    if (eC) { clientRef.current?.focus(); return; }
    if (eT) { tenantRef.current?.focus(); return; }
    if (invalidaConexiones) { setConfirmar(true); return; }
    void enviar();
  };

  return (
    <section aria-labelledby="titulo-config-global">
      <FlitCard className="space-y-5">
        <div className="space-y-1">
          <h2 id="titulo-config-global" className="m-0 text-base font-semibold" style={{ color: 'var(--color-text-primary)' }}>Configuración global de la ingesta</h2>
          <p className="m-0 text-sm" style={sec}>
            Vale para todas las personas de FLITO. {actualizado && !Number.isNaN(actualizado.getTime())
              ? `Actualizado el ${actualizado.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'Aún no se ha guardado.'}
          </p>
        </div>

        {vacia && (
          <InlineAlert tono="info" titulo="Falta registrar la aplicación de Outlook.">
            <p className="m-0">
              El <strong>ID de aplicación</strong> y el <strong>ID de directorio (tenant)</strong> están en el portal de Microsoft Entra,
              en <em>Registros de aplicaciones</em>, dentro de la página «Información general» de la aplicación registrada para FLITO.
            </p>
          </InlineAlert>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="cfg-client-id" className="mb-1 block text-xs font-semibold" style={sec}>ID de aplicación (Client ID)</label>
            <input ref={clientRef} id="cfg-client-id" type="text" autoComplete="off" spellCheck={false} className={flitInp} value={clientId} disabled={guardando}
              onChange={(e) => { setClientId(e.target.value); if (errClient) setErrClient(null); }}
              aria-invalid={errClient ? true : undefined} aria-describedby={errClient ? 'cfg-client-id-error' : undefined} />
            {errClient && <p id="cfg-client-id-error" role="alert" className="m-0 mt-1 text-xs" style={err}>{errClient}</p>}
          </div>
          <div>
            <label htmlFor="cfg-tenant-id" className="mb-1 block text-xs font-semibold" style={sec}>ID de directorio (Tenant ID)</label>
            <input ref={tenantRef} id="cfg-tenant-id" type="text" autoComplete="off" spellCheck={false} className={flitInp} value={tenantId} disabled={guardando}
              onChange={(e) => { setTenantId(e.target.value); if (errTenant) setErrTenant(null); }}
              aria-invalid={errTenant ? true : undefined} aria-describedby={errTenant ? 'cfg-tenant-id-error' : 'cfg-tenant-id-ayuda'} />
            {errTenant
              ? <p id="cfg-tenant-id-error" role="alert" className="m-0 mt-1 text-xs" style={err}>{errTenant}</p>
              : <p id="cfg-tenant-id-ayuda" className="m-0 mt-1 text-xs" style={sec}>También sirve el dominio del tenant (contoso.onmicrosoft.com).</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <FlitSwitch checked={ingesta} etiqueta="Ingesta automática" testId="cfg-ingesta" ocupado={guardando}
              deshabilitado={!idsValidos} describedBy="cfg-ingesta-ayuda" onToggle={setIngesta} />
            <span aria-hidden="true" className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>Ingesta automática</span>
          </div>
          <p id="cfg-ingesta-ayuda" className="m-0 min-w-0 flex-1 basis-64 text-xs" style={sec}>
            {idsValidos
              ? 'Al apagarla, FLITO deja de leer los buzones conectados. El cambio aplica en el siguiente ciclo (≈1 min), sin redeploy.'
              : 'Para activarla primero captura un ID de aplicación y un tenant válidos.'}
          </p>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton ref={botonGuardar} ocupado={guardando} disabled={!sucio} onClick={guardar}>Guardar</GradientButton>
        </div>
        <p role="status" aria-live="polite" className="sr-only">{anuncio}</p>
      </FlitCard>

      {confirmar && (
        <ModalCambiarAplicacionOutlook conexiones={cfg.conexionesConAutorizacion} ocupado={guardando} restoreFocusRef={botonGuardar}
          onClose={() => setConfirmar(false)} onConfirmar={() => void enviar()} />
      )}
    </section>
  );
}
