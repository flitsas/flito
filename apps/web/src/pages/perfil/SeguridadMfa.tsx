// Épica #14706 — tarjeta «MFA» de Mi perfil (spec UX §2 P-card, P0-P3; F5-F7).
//
// La tarjeta se ve con los permisos de `/perfil` (`GET /auth/mfa` pide `perfil.datos.ver`) y las
// acciones piden «Gestionar mi MFA» (`perfil.mfa.gestionar`, addendum 2026-12-11 de ADR-0059), como
// el API. Sin ese permiso la tarjeta es de solo lectura: el chip y una nota, sin botones ni modales.
// Voz «usted», como Perfil. Cuatro estados: cargando, error con reintento, y lleno (Inactiva /
// Por vincular / Activa); el «vacío» es Inactiva, que trae su acción si puede gestionarla.
//
// Reautenticación del contrato (ADR-0059 D6): vincular pide la contraseña; volver a vincular y
// desactivar piden contraseña + código. La clave, el QR y los códigos de respaldo viven solo en el
// estado del modal y se descartan al cerrarlo.

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { EstadoMfaPropio, VinculacionMfa as DatosVinculacion } from '@operaciones/shared-types';
import FlitModal from '../../components/flit/FlitModal';
import GradientButton from '../../components/flit/GradientButton';
import StatusChip from '../../components/flit/StatusChip';
import { FlitCard, FlitField, flitInp } from '../../components/flit/flitPageKit';
import { Icono } from '../../components/flit/kit/Icono';
import { toastOk } from '../../components/flit/ToastFlito';
import CampoCodigoMfa, { codigoCompleto, type ModoCodigo, type ResultadoPaso } from '../../components/mfa/CampoCodigoMfa';
import VinculacionMfa from '../../components/mfa/VinculacionMfa';
import CodigosRespaldoMfa from '../../components/mfa/CodigosRespaldoMfa';
import { ApiError } from '../../lib/api';
import { CHIP_MFA, fechaCortaMfa, mfaApi, vistaMfa } from '../../lib/mfaApi';

const COPY = {
  descripcion: 'Además de su contraseña, FLITO le pedirá un código de Google Authenticator o Microsoft Authenticator al iniciar sesión.',
  porVincular: 'Su administrador lo activó. Vincule su app ahora o se le pedirá en su próximo ingreso.',
  porVincularLectura: 'Su administrador lo activó. Se le pedirá vincular su app en su próximo ingreso.',
  ayudaRotar: 'Use «Volver a vincular» si cambió de celular o de app.',
  exigida: 'Su administrador lo exige: puede volver a vincular su app, pero no desactivarlo.',
  soloLectura: 'Su administrador gestiona el MFA de su cuenta.',
  errorCarga: 'No pudimos cargar el estado de su MFA.',
  okActivar: 'El MFA quedó activo.',
  okRotar: 'Su app quedó vinculada de nuevo. Los códigos de respaldo anteriores ya no sirven.',
  okDesactivar: 'El MFA quedó desactivado.',
  vacioPassword: 'Escriba su contraseña.',
  passwordMal: 'La contraseña no es correcta.',
  codigoMal: 'El código no es válido o ya venció. Escriba el código que muestra la app ahora.',
  respaldoMal: 'El código de respaldo no es válido o ya se usó.',
  ambosMal: 'La contraseña o el código no son correctos.',
  demasiados: 'Demasiados intentos. Espere unos minutos y vuelva a intentarlo.',
  noDisponible: 'El MFA no está disponible en este momento. Intente más tarde.',
  exigidaNoDesactivar: 'Su administrador exige el MFA; no puede desactivarlo.',
  desfasada: 'El estado de su MFA cambió. Cierre esta ventana y vuelva a intentarlo.',
  pendienteVencido: 'Pasó demasiado tiempo. Cierre esta ventana y vuelva a empezar.',
  general: 'No pudimos aplicar el cambio. Intente de nuevo.',
  redConfirmar: 'No pudimos confirmar el código. Revise su conexión e intente de nuevo.',
} as const;

const statusDe = (e: unknown): number => (e instanceof ApiError ? e.status : 0);

type Carga = { estado: 'cargando' } | { estado: 'error' } | { estado: 'listo'; mfa: EstadoMfaPropio };
type Accion = 'activar' | 'rotar' | 'desactivar';
type PasoModal =
  | { tipo: 'reautenticar' }
  | { tipo: 'vincular'; datos: DatosVinculacion }
  | { tipo: 'respaldos'; codigos: string[] };

export default function SeguridadMfa({ puedeGestionar }: { puedeGestionar: boolean }) {
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });
  const [intento, setIntento] = useState(0);
  const [accion, setAccion] = useState<Accion | null>(null);
  const recargar = useCallback(() => setIntento((n) => n + 1), []);

  useEffect(() => {
    let vivo = true;
    setCarga({ estado: 'cargando' });
    mfaApi.estado()
      .then((mfa) => { if (vivo) setCarga(mfa && typeof mfa.estado === 'string' ? { estado: 'listo', mfa } : { estado: 'error' }); })
      .catch(() => { if (vivo) setCarga({ estado: 'error' }); });
    return () => { vivo = false; };
  }, [intento]);

  const terminar = (mensaje: string | null): void => {
    setAccion(null);
    if (mensaje) toastOk(mensaje);
    recargar();
  };

  return (
    <FlitCard>
      <section aria-labelledby="perfil-dos-pasos" aria-busy={carga.estado === 'cargando' || undefined}>
        {carga.estado === 'cargando' && <Cargando />}
        {carga.estado === 'error' && (
          <>
            <Cabecera />
            <div role="alert" data-kit="error" className="mb-4">
              <p className="m-0 text-base font-semibold text-[color:var(--color-text-primary)]">{COPY.errorCarga}</p>
              <p className="mt-1 text-sm text-[color:var(--color-text-tertiary)]">Revise su conexión e intente de nuevo.</p>
            </div>
            <GradientButton type="button" variant="secondary" onClick={recargar} className="w-full justify-center sm:w-auto">
              <Icono nombre="reintento" size={16} />
              Reintentar
            </GradientButton>
          </>
        )}
        {carga.estado === 'listo' && (
          <Contenido mfa={carga.mfa} puedeGestionar={puedeGestionar} onAccion={setAccion} />
        )}
      </section>
      {accion && puedeGestionar && carga.estado === 'listo' && (
        <ModalMfaPerfil accion={accion} onCerrar={() => terminar(null)} onTerminar={terminar} />
      )}
    </FlitCard>
  );
}

function Cabecera({ chip }: { chip?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 id="perfil-dos-pasos" className="m-0 text-2xl font-medium text-[color:var(--color-text-primary)]">MFA</h2>
      {chip}
    </div>
  );
}

function Cargando() {
  return (
    <div role="status">
      <span className="sr-only">Cargando su MFA…</span>
      <Cabecera />
      <div aria-hidden="true" className="flex flex-col gap-2">
        <div className="kit-esqueleto h-4" style={{ width: '90%' }} />
        <div className="kit-esqueleto h-4" style={{ width: '60%' }} />
        <div className="kit-esqueleto mt-2 h-10 w-32 rounded-full" />
      </div>
    </div>
  );
}

function Contenido({ mfa, puedeGestionar, onAccion }: {
  mfa: EstadoMfaPropio;
  puedeGestionar: boolean;
  onAccion: (a: Accion) => void;
}) {
  const vista = vistaMfa(mfa);
  const chip = <StatusChip tone={CHIP_MFA[vista].tone}>{CHIP_MFA[vista].texto}</StatusChip>;
  const n = mfa.codigosRespaldoRestantes;
  const fecha = fechaCortaMfa(mfa.activadoEn);
  const restantes = n === 1 ? 'Le queda 1 código de respaldo.' : `Le quedan ${n} códigos de respaldo.`;
  const texto = 'text-[0.9375rem] text-[color:var(--color-text-primary)]';

  return (
    <>
      <Cabecera chip={chip} />
      <div className="flex flex-col gap-3">
        {vista === 'inactiva' && <p className={`m-0 ${texto}`}>{COPY.descripcion}</p>}
        {vista === 'por_vincular' && (
          <p className={`m-0 ${texto}`}>{puedeGestionar ? COPY.porVincular : COPY.porVincularLectura}</p>
        )}
        {vista === 'activa' && (
          <>
            <p className={`m-0 ${texto}`}>{[fecha ? `Vinculada el ${fecha}` : 'Vinculada', restantes].join(' · ')}</p>
            {n <= 3 && (
              <div className="kit-alerta" data-tono="warn" role="status">
                <img src="/kit/aviso-alerta.svg" alt="" aria-hidden="true" className="kit-alerta__icono" />
                <p className="m-0 text-sm text-[color:var(--color-text-primary)]">
                  {puedeGestionar ? `${restantes} Vuelva a vincular su app para obtener 10 nuevos.` : `${restantes} Si necesita más, pida a su administrador que resetee su MFA.`}
                </p>
              </div>
            )}
          </>
        )}
        {puedeGestionar && (
          <div className="flex flex-wrap items-center gap-2">
            {vista === 'inactiva' && (
              <GradientButton type="button" variant="secondary" onClick={() => onAccion('activar')}>Activar</GradientButton>
            )}
            {vista === 'por_vincular' && (
              <GradientButton type="button" variant="secondary" onClick={() => onAccion('activar')}>Vincular ahora</GradientButton>
            )}
            {vista === 'activa' && (
              <>
                <GradientButton type="button" variant="secondary" onClick={() => onAccion('rotar')}>Volver a vincular</GradientButton>
                {!mfa.exigido && (
                  <GradientButton type="button" variant="ghost" onClick={() => onAccion('desactivar')}>Desactivar</GradientButton>
                )}
              </>
            )}
          </div>
        )}
        {puedeGestionar && vista === 'activa' && (
          <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">{mfa.exigido ? COPY.exigida : COPY.ayudaRotar}</p>
        )}
        {!puedeGestionar && <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">{COPY.soloLectura}</p>}
      </div>
    </>
  );
}

const TITULO: Record<Accion, string> = {
  activar: 'Activar MFA',
  rotar: 'Volver a vincular su app',
  desactivar: 'Desactivar MFA',
};

function ModalMfaPerfil({ accion, onCerrar, onTerminar }: {
  accion: Accion;
  onCerrar: () => void;
  onTerminar: (mensaje: string) => void;
}) {
  const [paso, setPaso] = useState<PasoModal>({ tipo: 'reautenticar' });

  const confirmar = async (codigo: string): Promise<ResultadoPaso> => {
    try {
      const { codigosRespaldo } = await mfaApi.confirmar(codigo);
      setPaso({ tipo: 'respaldos', codigos: codigosRespaldo });
      return null;
    } catch (e) {
      const s = statusDe(e);
      if (s === 400 || s === 401) return { tipo: 'invalido' };
      if (s === 409) return { tipo: 'mensaje', mensaje: COPY.pendienteVencido };
      if (s === 429) return { tipo: 'mensaje', mensaje: COPY.demasiados };
      return { tipo: 'mensaje', mensaje: COPY.redConfirmar, conservar: true };
    }
  };

  const respaldos = paso.tipo === 'respaldos';
  return (
    // En los respaldos no se cierra (D5): ni la X, ni Esc, ni clic fuera, hasta marcar «Los guardé».
    <FlitModal title={paso.tipo === 'reautenticar' ? TITULO[accion] : 'MFA'} icono="candado"
      onClose={onCerrar} cierreBloqueado={respaldos}>
      {paso.tipo === 'reautenticar' && (
        <FormReautenticar
          accion={accion}
          onCancelar={onCerrar}
          onListo={(datos) => (datos ? setPaso({ tipo: 'vincular', datos }) : onTerminar(COPY.okDesactivar))}
        />
      )}
      {paso.tipo === 'vincular' && (
        <VinculacionMfa
          voz="usted"
          variante="kit"
          cargar={() => Promise.resolve(paso.datos)}
          confirmar={confirmar}
          salida={<GradientButton type="button" variant="secondary" onClick={onCerrar} className="w-full justify-center sm:w-auto">Cancelar</GradientButton>}
        />
      )}
      {respaldos && (
        <CodigosRespaldoMfa
          codigos={paso.codigos}
          voz="usted"
          variante="kit"
          textoPrimaria="Terminar"
          onTerminar={() => onTerminar(accion === 'rotar' ? COPY.okRotar : COPY.okActivar)}
        />
      )}
    </FlitModal>
  );
}

type CampoError = 'password' | 'codigo' | 'general';

/**
 * Reautenticación (ADR-0059 D6). `activar`: solo contraseña (`POST /auth/mfa/vincular`). `rotar`
 * (P0) y `desactivar` (P3): contraseña + código de la app o de respaldo. `onListo(datos)` lleva al
 * paso 1 de vincular; `onListo(null)` es la desactivación hecha.
 */
function FormReautenticar({ accion, onCancelar, onListo }: {
  accion: Accion;
  onCancelar: () => void;
  onListo: (datos: DatosVinculacion | null) => void;
}) {
  const conCodigo = accion !== 'activar';
  const [password, setPassword] = useState('');
  const [modo, setModo] = useState<ModoCodigo>('app');
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<{ campo: CampoError; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const codigoRef = useRef<HTMLInputElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const instruccionesId = useId();

  useEffect(() => { tituloRef.current?.focus(); }, []);

  const fallo = (campo: CampoError, texto: string): void => {
    setError({ campo, texto });
    if (campo === 'codigo') setCodigo('');
    requestAnimationFrame(() => (campo === 'codigo' ? codigoRef : passwordRef).current?.focus());
  };

  const enviar = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (enviando) return;
    setError(null);
    if (!password) return fallo('password', COPY.vacioPassword);
    if (conCodigo && !codigoCompleto(modo, codigo)) return fallo('codigo', modo === 'app' ? COPY.codigoMal : COPY.respaldoMal);
    setEnviando(true);
    try {
      if (accion === 'activar') onListo(await mfaApi.vincular(password));
      else if (accion === 'rotar') onListo(await mfaApi.rotar(password, codigo));
      else { await mfaApi.desactivar(password, codigo); onListo(null); }
    } catch (err) {
      setEnviando(false);
      const s = statusDe(err);
      const msg = err instanceof Error ? err.message : '';
      // 401 de `/auth/mfa/*` con la sesión intacta (excepción 3 de `api.ts`): contraseña o código.
      if (s === 401 || s === 400) {
        if (!conCodigo || /contrase/i.test(msg)) fallo('password', COPY.passwordMal);
        else if (/c[oó]digo/i.test(msg)) fallo('codigo', modo === 'app' ? COPY.codigoMal : COPY.respaldoMal);
        else fallo('general', COPY.ambosMal);
      } else if (s === 409) fallo('general', accion === 'desactivar' ? COPY.exigidaNoDesactivar : COPY.desfasada);
      else if (s === 429) fallo('general', COPY.demasiados);
      else if (s === 503) fallo('general', COPY.noDisponible);
      else fallo('general', COPY.general);
    }
  };

  const err = (campo: CampoError): string | null => (error?.campo === campo ? error.texto : null);
  return (
    <form noValidate onSubmit={enviar} className="flex flex-col gap-4 text-left" aria-labelledby="mfa-reautenticar">
      <h2 id="mfa-reautenticar" ref={tituloRef} tabIndex={-1} className="sr-only">{TITULO[accion]}</h2>
      {accion === 'desactivar' ? (
        <div id={instruccionesId} className="grid gap-2 text-sm text-[color:var(--color-text-primary)]">
          <p className="m-0">Al desactivarla:</p>
          <ul className="m-0 grid list-disc gap-1 pl-5">
            <li>FLITO le pedirá solo usuario y contraseña.</li>
            <li>Sus códigos de respaldo dejarán de servir.</li>
          </ul>
          <p className="m-0">Para confirmar, escriba su contraseña y el código que muestra su app ahora.</p>
        </div>
      ) : (
        <p id={instruccionesId} className="m-0 text-sm text-[color:var(--color-text-primary)]">
          {accion === 'rotar'
            ? 'Confirme que es usted: escriba su contraseña y el código que muestra su app ahora.'
            : 'Para empezar, confirme que es usted con su contraseña.'}
        </p>
      )}
      <div>
        <FlitField label="Contraseña" inputId="mfa-password">
          <input ref={passwordRef} id="mfa-password" name="password" type="password" autoComplete="current-password"
            value={password} onChange={(e) => { setPassword(e.target.value); if (error) setError(null); }} readOnly={enviando}
            aria-invalid={err('password') ? true : undefined}
            aria-describedby={err('password') ? 'mfa-password-error' : undefined}
            className={`${flitInp} h-10`} />
        </FlitField>
        {err('password') && (
          <p id="mfa-password-error" role="alert" className="mt-1 text-xs font-medium text-[color:var(--kit-naranja-texto)]">{err('password')}</p>
        )}
      </div>
      {conCodigo && (
        <div className="grid gap-1">
          <CampoCodigoMfa id={`mfa-codigo-${modo}`} modo={modo} valor={codigo} variante="kit" claseControl={flitInp} inputRef={codigoRef}
            onCambio={(v) => { setCodigo(v); if (error) setError(null); }} error={err('codigo')} readOnly={enviando}
            describedBy={instruccionesId} />
          <div>
            <GradientButton type="button" variant="ghost" size="sm" disabled={enviando}
              onClick={() => { setModo((m) => (m === 'app' ? 'respaldo' : 'app')); setCodigo(''); setError(null); }}>
              {modo === 'app' ? 'Usar un código de respaldo' : 'Usar el código de la app'}
            </GradientButton>
          </div>
        </div>
      )}
      {accion === 'rotar' && (
        <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
          Su app actual y sus códigos de respaldo siguen sirviendo hasta que termine la nueva vinculación.
        </p>
      )}
      {err('general') && <p role="alert" className="m-0 text-sm font-medium text-[color:var(--kit-naranja-texto)]">{err('general')}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <GradientButton type="button" variant="secondary" onClick={onCancelar} disabled={enviando} className="w-full justify-center sm:w-auto">
          Cancelar
        </GradientButton>
        <GradientButton type="submit" variant={accion === 'desactivar' ? 'alerta' : 'primary'} ocupado={enviando}
          className="w-full justify-center sm:w-auto">
          {accion === 'desactivar' ? 'Desactivar' : 'Continuar'}
        </GradientButton>
      </div>
    </form>
  );
}
