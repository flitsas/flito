// Tarjeta «Ajustes del motor de envío» (Épica #14712): interruptor global y remitente único (soportes e informes a clientes). La monta quien tiene la función
// `envio_soportes.ajustes.gestionar` (el padre decide); el API responde 403 al resto. Apagado = el cron no envía; encolar/reenviar a mano sigue.
import { useCallback, useEffect, useState } from 'react';
import type { AjustesMotorEnvioSoportes } from '@operaciones/shared-types';
import GradientButton from '../../components/flit/GradientButton';
import { FlitCard, flitInp } from '../../components/flit/flitPageKit';
import { toastError, toastOk } from '../../components/flit/ToastFlito';
import { ajustesEnvioApi } from '../../lib/ajustesEnvioApi';
import { conPunto, copyErrorEnvios, erroresDeCampo } from '../../components/flito/envios/enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';
const rojo = 'text-[color:var(--kit-rojo-texto)]';
const fmt = (iso: string) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });

export default function AjustesMotorEnvios() {
  const [ajustes, setAjustes] = useState<AjustesMotorEnvioSoportes | null>(null);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [habilitado, setHabilitado] = useState(false);
  const [remitente, setRemitente] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errRemitente, setErrRemitente] = useState('');

  const aplicar = useCallback((a: AjustesMotorEnvioSoportes) => {
    setAjustes(a);
    setHabilitado(a.habilitado);
    setRemitente(a.remitente ?? '');
  }, []);

  useEffect(() => {
    let vivo = true;
    setError(false);
    ajustesEnvioApi.obtener().then((a) => { if (vivo) aplicar(a); }).catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
  }, [nonce, aplicar]);

  if (error) {
    return (
      <FlitCard className="space-y-3">
        <p role="alert" className={`m-0 text-sm font-semibold ${rojo}`}>No se pudieron cargar los ajustes del motor de envío.</p>
        <GradientButton variant="secondary" onClick={() => setNonce((n) => n + 1)}>Reintentar</GradientButton>
      </FlitCard>
    );
  }
  if (!ajustes) {
    return (
      <FlitCard>
        <div role="status" aria-busy="true" aria-label="Cargando los ajustes del motor de envío" className="space-y-3">
          {['w-1/3', 'w-2/3', 'w-full'].map((w, i) => <div key={i} className={`kit-esqueleto h-5 ${w}`} />)}
        </div>
      </FlitCard>
    );
  }

  const remitenteNuevo = remitente.trim();
  const sucio = habilitado !== ajustes.habilitado || remitenteNuevo !== (ajustes.remitente ?? '');

  const alternar = (v: boolean) => {
    if (v && !ajustes.habilitado) { setConfirmar(true); return; }
    setConfirmar(false);
    setHabilitado(v);
  };

  const guardar = async () => {
    setGuardando(true);
    setErrRemitente('');
    try {
      aplicar(await ajustesEnvioApi.guardar({ habilitado, remitente: remitenteNuevo === '' ? null : remitenteNuevo }));
      setConfirmar(false);
      toastOk('Ajustes del motor de envío guardados.');
    } catch (e) {
      const campos = erroresDeCampo(e, ['remitente']);
      if (campos?.length) {
        const m = campos[0].mensaje;
        setErrRemitente(conPunto(m.charAt(0).toUpperCase() + m.slice(1)));
      } else toastError(copyErrorEnvios(e, 'No se pudieron guardar los ajustes.'));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <FlitCard className="space-y-4">
      <div>
        <h2 className="text-sm font-bold text-[color:var(--color-action)]">Ajustes del motor de envío</h2>
        <p className={`m-0 mt-1 text-sm ${secundario}`}>
          {ajustes.origen === 'sistema' ? 'Configurado en el sistema' : 'Aún sin guardar en el sistema'}
          {ajustes.actualizadoPor && ajustes.actualizadoEn && ` · Última modificación: ${ajustes.actualizadoPor} · ${fmt(ajustes.actualizadoEn)}`}
        </p>
      </div>

      <div className="space-y-1">
        <label className="flex cursor-pointer items-center gap-2 text-base font-semibold text-[color:var(--color-text-primary)]">
          <input type="checkbox" className="flit-focus h-4 w-4" checked={habilitado} disabled={guardando}
            aria-describedby="ayuda-motor-habilitado" onChange={(e) => alternar(e.target.checked)} />
          Envío automático de soportes habilitado
        </label>
        <p id="ayuda-motor-habilitado" className={`m-0 text-sm ${secundario}`}>
          Apagado, el envío automático no manda nada. Encolar y reenviar a mano sigue funcionando.
        </p>
        {confirmar && (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[color:var(--color-border)] p-3 text-sm">
            <span className="min-w-0 flex-1">Al encender, FLITO empezará a enviar correos reales según las configuraciones activas de los clientes.</span>
            <GradientButton variant="secondary" onClick={() => setConfirmar(false)}>Cancelar</GradientButton>
            <GradientButton onClick={() => { setHabilitado(true); setConfirmar(false); }}>Encender</GradientButton>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <label htmlFor="motor-remitente" className="block text-base font-semibold text-[color:var(--color-text-primary)]">Remitente</label>
        <input id="motor-remitente" type="email" className={flitInp} value={remitente} disabled={guardando}
          placeholder="correo@empresa.com" aria-invalid={errRemitente ? true : undefined}
          aria-describedby={`ayuda-motor-remitente${errRemitente ? ' error-motor-remitente' : ''}`}
          onChange={(e) => { setRemitente(e.target.value); setErrRemitente(''); }} />
        <p id="ayuda-motor-remitente" className={`m-0 text-sm ${secundario}`}>
          Desde esta dirección salen los soportes y los informes a clientes. Debe ser el buzón de la cuenta SMTP o uno con permiso «Enviar como» en Office 365; si no, el envío falla.
        </p>
        {errRemitente && <p id="error-motor-remitente" role="alert" className={`m-0 text-sm font-semibold ${rojo}`}>{errRemitente}</p>}
      </div>

      {ajustes.remitente ? (
        <p className={`m-0 text-sm ${secundario}`}>Se envía desde: <strong>{ajustes.remitente}</strong></p>
      ) : (
        <p role="alert" className={`m-0 text-sm font-semibold ${rojo}`}>Sin remitente no salen soportes ni informes.</p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <GradientButton onClick={guardar} disabled={!sucio || guardando}>{guardando ? 'Guardando…' : 'Guardar'}</GradientButton>
      </div>
    </FlitCard>
  );
}
