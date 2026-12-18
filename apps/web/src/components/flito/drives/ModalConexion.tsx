// Épica #15149 (UX §2.11) — Alta y edición de una conexión. Sin OAuth: carpeta + modo de acceso. Los formularios de
// credenciales propias son DISTINTOS por proveedor (OneDrive: tenant + client_id + secreto; Google: JSON de la cuenta de
// servicio) y no se mezclan. Nunca se pide ni se muestra de vuelta un secreto guardado: «Credencial configurada» + Reemplazar.
// Sin selector de conceptos (ADR D10): el OCR clasifica cada PDF.
import { useId, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { DRIVE_ETIQUETA_MAX, type DriveConexionDto, type DriveModoAcceso, type DriveProveedor } from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import FlitOrganismoCombobox from '../../flit/FlitOrganismoCombobox';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { FlitField, flitInp } from '../../flit/flitPageKit';
import { drivesSecretariasApi } from '../../../lib/drivesSecretariasApi';
import {
  ETIQUETA_MODO_ACCESO, ETIQUETA_PROVEEDOR, cuerpoAlta, cuerpoEdicion, esNoDisponible, formDesdeConexion, formVacio, mensajesDeCampos,
  motivoDe, validarForm, type ErroresForm, type FormConexion,
} from '../../../lib/drivesSecretarias';

const secundario = { color: 'var(--color-text-secondary)' } as const;
const textoError = { color: 'var(--kit-rojo-texto)' } as const;

function Radios<T extends string>({ leyenda, valor, opciones, onCambio, deshabilitado }: {
  leyenda: string; valor: T; opciones: ReadonlyArray<{ id: T; etiqueta: string }>; onCambio: (v: T) => void; deshabilitado?: boolean;
}) {
  const nombre = useId();
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0" disabled={deshabilitado}>
      <legend className="mb-1.5 p-0 text-[0.8125rem] font-semibold" style={{ color: 'var(--color-text-primary)' }}>{leyenda}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {opciones.map((o) => (
          <label key={o.id} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm" style={{ color: 'var(--color-text-primary)' }}>
            <input type="radio" name={nombre} value={o.id} checked={valor === o.id} onChange={() => onCambio(o.id)} className="size-4 flit-focus accent-[var(--kit-azul)]" />
            {o.etiqueta}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Campo({ id, etiqueta, error, ayuda, children }: { id: string; etiqueta: string; error?: string; ayuda?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <FlitField label={etiqueta} inputId={id}>{children}</FlitField>
      {error
        ? <p id={`${id}-error`} role="alert" className="m-0 mt-1 text-xs" style={textoError}>{error}</p>
        : ayuda && <p id={`${id}-ayuda`} className="m-0 mt-1 text-xs" style={secundario}>{ayuda}</p>}
    </div>
  );
}

export default function ModalConexion({ conexion, onClose, onGuardada, onNoDisponible, restoreFocusRef }: {
  /** Sin conexión = alta. */
  conexion: DriveConexionDto | null; onClose: () => void; onGuardada: (c: DriveConexionDto, alta: boolean) => void;
  onNoDisponible: (proveedor: DriveProveedor) => void; restoreFocusRef: RefObject<HTMLElement | null>;
}) {
  const edicion = conexion !== null;
  const base = useId();
  const [f, setF] = useState<FormConexion>(() => (conexion ? formDesdeConexion(conexion) : formVacio()));
  const [errores, setErrores] = useState<ErroresForm>({});
  const [guardando, setGuardando] = useState(false);
  const [errorServidor, setErrorServidor] = useState<{ titulo: string; detalles: string[] } | null>(null);
  const [resolviendo, setResolviendo] = useState(false);
  const [errorEnlace, setErrorEnlace] = useState<string | null>(null);
  const [carpetaHallada, setCarpetaHallada] = useState<string | null>(null);
  const [verIds, setVerIds] = useState(edicion);
  const set = <K extends keyof FormConexion>(k: K, v: FormConexion[K]) => setF((x) => ({ ...x, [k]: v }));

  const cambiarProveedor = (proveedor: DriveProveedor) => {
    // Se intercambia el bloque: nada del proveedor anterior (ni secretos) se arrastra.
    setF((x) => ({ ...formVacio(), organismoCodigo: x.organismoCodigo, etiqueta: x.etiqueta, modoAcceso: x.modoAcceso, proveedor }));
    setErrores({}); setErrorEnlace(null); setCarpetaHallada(null); setVerIds(false);
  };
  const cambiarModo = (modoAcceso: DriveModoAcceso) => {
    setF((x) => ({ ...x, modoAcceso, tenantId: '', clientId: '', clientSecret: '', credencialesJson: '' }));
    setErrores((e) => ({ ...e, tenantId: undefined, clientId: undefined, clientSecret: undefined, credencialesJson: undefined }));
  };

  const propiasAlta = !edicion && f.modoAcceso === 'credenciales_propias';

  /** Devuelve los IDs resueltos (ya aplicados al formulario) o `null` si no se pudo. */
  const resolverEnlace = async (): Promise<Partial<FormConexion> | null> => {
    if (f.enlace.trim() === '') { setErrorEnlace('Pega el enlace de la carpeta de OneDrive.'); return null; }
    // Alta propias: el backend necesita tenant/client/secret en el cuerpo (nunca en URL).
    if (propiasAlta) {
      const faltaTenant = f.tenantId.trim() === '';
      const faltaClient = f.clientId.trim() === '';
      const faltaSecret = f.clientSecret.trim() === '';
      if (faltaTenant || faltaClient || faltaSecret) {
        setErrorEnlace('Completa el inquilino, la aplicación y el secreto de la secretaría antes de resolver el enlace.');
        setErrores((e) => ({
          ...e,
          tenantId: faltaTenant ? 'Indica el identificador del inquilino.' : e.tenantId,
          clientId: faltaClient ? 'Indica el identificador de la aplicación.' : e.clientId,
          clientSecret: faltaSecret ? 'Indica el secreto de cliente.' : e.clientSecret,
        }));
        return null;
      }
    }
    setResolviendo(true); setErrorEnlace(null); setCarpetaHallada(null);
    try {
      const url = f.enlace.trim();
      const r = conexion
        ? await drivesSecretariasApi.resolverEnlaceDe(conexion.id, url)
        : await drivesSecretariasApi.resolverEnlace(
          url,
          propiasAlta
            ? { tenantId: f.tenantId.trim(), clientId: f.clientId.trim(), clientSecret: f.clientSecret }
            : undefined,
        );
      const ids = { siteId: r.siteId ?? '', driveId: r.driveId, itemId: r.itemId, webUrl: r.webUrl };
      setF((x) => ({ ...x, ...ids }));
      setErrores((e) => ({ ...e, driveId: undefined, itemId: undefined }));
      setCarpetaHallada(r.nombre ?? 'Carpeta encontrada');
      return ids;
    } catch (e) {
      if (esNoDisponible(e)) onNoDisponible('onedrive');
      setErrorEnlace('No se pudo resolver el enlace. Revisa que sea el de una carpeta compartida o indica los IDs a mano.');
      setVerIds(true);
      return null;
    } finally { setResolviendo(false); }
  };

  const guardar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (guardando) return;
    setErrorServidor(null);
    // OneDrive con enlace pegado y sin IDs: se resuelve antes de validar (también en alta propias, con credenciales en el cuerpo).
    let actual = f;
    if (f.proveedor === 'onedrive' && f.enlace.trim() !== '' && f.driveId.trim() === '') {
      const ids = await resolverEnlace();
      if (!ids) return;
      actual = { ...f, ...ids };
    }
    const err = validarForm(actual, edicion);
    setErrores(err);
    const primero = Object.keys(err)[0];
    if (primero) {
      if (err.driveId || err.itemId) setVerIds(true);
      requestAnimationFrame(() => document.getElementById(`${base}-${primero}`)?.focus());
      return;
    }
    setGuardando(true);
    try {
      const guardada = conexion
        ? await drivesSecretariasApi.editar(conexion.id, cuerpoEdicion(actual, conexion))
        : await drivesSecretariasApi.crear(cuerpoAlta(actual));
      setF(formVacio()); // el secreto no sobrevive al envío
      onGuardada(guardada, !conexion);
    } catch (e) {
      setGuardando(false);
      if (esNoDisponible(e)) { onNoDisponible(f.proveedor); setErrorServidor({ titulo: `${ETIQUETA_PROVEEDOR[f.proveedor]} no está disponible en este ambiente. Avisa a quien administra FLITO.`, detalles: [] }); return; }
      if (motivoDe(e) === 'CONEXION_DUPLICADA') { setErrorServidor({ titulo: 'Ya existe una conexión con esa carpeta para este organismo.', detalles: [] }); return; }
      setErrorServidor({ titulo: 'No se pudo guardar la conexión. Revisa los datos e inténtalo de nuevo.', detalles: mensajesDeCampos(e) });
    }
  };

  const idc = (k: string) => `${base}-${k}`;
  const propias = f.modoAcceso === 'credenciales_propias';
  const pideCredenciales = propias && (!edicion || f.reemplazarCredenciales);

  return (
    <FlitModal title={edicion ? 'Editar conexión' : 'Nueva conexión'} onClose={onClose} cierreBloqueado={guardando} restoreFocusRef={restoreFocusRef}>
      <form onSubmit={(e) => void guardar(e)} noValidate className="flex flex-col gap-4 text-sm" data-testid="form-conexion">
        <Campo id={idc('organismo')} etiqueta="Organismo" error={errores.organismo}>
          <FlitOrganismoCombobox id={idc('organismo')} aria-label="Organismo" value={f.organismoCodigo} required disabled={guardando}
            onChange={(codigo) => { set('organismoCodigo', codigo); setErrores((e) => ({ ...e, organismo: undefined })); }} />
        </Campo>

        {edicion ? (
          <p className="m-0" style={secundario}>
            {ETIQUETA_PROVEEDOR[f.proveedor]} · {ETIQUETA_MODO_ACCESO[f.modoAcceso]}. El proveedor y la forma de acceso no se cambian: crea otra conexión si los necesitas distintos.
          </p>
        ) : (
          <>
            <Radios<DriveProveedor> leyenda="Proveedor" valor={f.proveedor} onCambio={cambiarProveedor} deshabilitado={guardando}
              opciones={[{ id: 'google', etiqueta: 'Google Drive' }, { id: 'onedrive', etiqueta: 'OneDrive' }]} />
            <Radios<DriveModoAcceso> leyenda="Cómo accede FLITO" valor={f.modoAcceso} onCambio={cambiarModo} deshabilitado={guardando}
              opciones={[{ id: 'identidad_flito', etiqueta: 'Identidad de FLITO' }, { id: 'credenciales_propias', etiqueta: 'Credenciales que entrega la secretaría' }]} />
          </>
        )}

        {!propias && (
          <InlineAlert tono="info">
            La secretaría debe compartir la carpeta con la identidad de FLITO para {ETIQUETA_PROVEEDOR[f.proveedor]} antes de guardar.
          </InlineAlert>
        )}

        <Campo id={idc('etiqueta')} etiqueta="Etiqueta (opcional)" error={errores.etiqueta} ayuda="Un nombre corto para reconocerla, por ejemplo «Soportes Palmira».">
          <input id={idc('etiqueta')} className={flitInp} value={f.etiqueta} maxLength={DRIVE_ETIQUETA_MAX} disabled={guardando}
            onChange={(e) => set('etiqueta', e.target.value)} aria-invalid={errores.etiqueta ? true : undefined} />
        </Campo>

        {f.proveedor === 'google' ? (
          <Campo id={idc('carpeta')} etiqueta="Carpeta de Google Drive" error={errores.carpeta}
            ayuda="Basta pegar el enlace de la carpeta o su ID; FLITO lo reconoce solo. Debe estar compartida con la cuenta que usará FLITO.">
            <input id={idc('carpeta')} className={flitInp} value={f.carpetaGoogle} disabled={guardando} autoComplete="off" spellCheck={false}
              onChange={(e) => { set('carpetaGoogle', e.target.value); setErrores((x) => ({ ...x, carpeta: undefined })); }}
              aria-invalid={errores.carpeta ? true : undefined} aria-describedby={errores.carpeta ? idc('carpeta-error') : idc('carpeta-ayuda')} />
          </Campo>
        ) : (
          <div className="flex flex-col gap-3">
            {propiasAlta && (
              <InlineAlert tono="info">
                Pega el enlace de la carpeta y resuélvelo con las credenciales de la secretaría (inquilino, aplicación y secreto). También puedes indicar los IDs a mano.
              </InlineAlert>
            )}
            <Campo id={idc('enlace')} etiqueta="Enlace de la carpeta de OneDrive" error={errorEnlace ?? undefined}
              ayuda={carpetaHallada ? `Carpeta encontrada: ${carpetaHallada}.` : 'Pega el enlace de la carpeta compartida y resuélvelo; también puedes indicar los IDs a mano.'}>
              <div className="flex flex-wrap gap-2">
                <input id={idc('enlace')} type="url" inputMode="url" className={`${flitInp} min-w-[14rem] flex-1`} value={f.enlace} disabled={guardando || resolviendo}
                  autoComplete="off" spellCheck={false} onChange={(e) => { set('enlace', e.target.value); setErrorEnlace(null); }} />
                <GradientButton type="button" variant="secondary" ocupado={resolviendo} disabled={guardando} onClick={() => void resolverEnlace()}>Resolver enlace</GradientButton>
              </div>
            </Campo>
            <div>
              <button type="button" className="text-[0.8125rem] font-semibold underline" style={{ color: 'var(--color-action)' }} aria-expanded={verIds} onClick={() => setVerIds((v) => !v)}>
                {verIds ? 'Ocultar IDs' : 'Indicar los IDs a mano'}
              </button>
            </div>
            {verIds && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Campo id={idc('driveId')} etiqueta="ID del drive" error={errores.driveId}>
                  <input id={idc('driveId')} className={flitInp} value={f.driveId} disabled={guardando} autoComplete="off" spellCheck={false}
                    onChange={(e) => set('driveId', e.target.value)} aria-invalid={errores.driveId ? true : undefined} />
                </Campo>
                <Campo id={idc('itemId')} etiqueta="ID de la carpeta" error={errores.itemId}>
                  <input id={idc('itemId')} className={flitInp} value={f.itemId} disabled={guardando} autoComplete="off" spellCheck={false}
                    onChange={(e) => set('itemId', e.target.value)} aria-invalid={errores.itemId ? true : undefined} />
                </Campo>
                <Campo id={idc('siteId')} etiqueta="ID del sitio (opcional)">
                  <input id={idc('siteId')} className={flitInp} value={f.siteId} disabled={guardando} autoComplete="off" spellCheck={false} onChange={(e) => set('siteId', e.target.value)} />
                </Campo>
              </div>
            )}
          </div>
        )}

        {propias && (
          <section aria-label="Credenciales de la secretaría" className="flex flex-col gap-3 rounded-[9px] border p-3" style={{ borderColor: 'var(--color-border)' }}>
            <InlineAlert tono="warn">
              Estas credenciales se guardan cifradas en FLITO y no se vuelven a mostrar. Quien las entrega puede revocarlas cuando quiera.
            </InlineAlert>
            {edicion && !f.reemplazarCredenciales && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="m-0 font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                  {conexion?.tieneCredenciales ? 'Credencial configurada' : 'Sin credencial guardada'}
                </p>
                <GradientButton type="button" variant="secondary" size="sm" disabled={guardando} onClick={() => set('reemplazarCredenciales', true)}>Reemplazar credencial</GradientButton>
              </div>
            )}
            {pideCredenciales && f.proveedor === 'onedrive' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Campo id={idc('tenantId')} etiqueta="Id. de inquilino (tenant)" error={errores.tenantId}>
                  <input id={idc('tenantId')} className={flitInp} value={f.tenantId} disabled={guardando} autoComplete="off" spellCheck={false}
                    onChange={(e) => set('tenantId', e.target.value)} aria-invalid={errores.tenantId ? true : undefined} />
                </Campo>
                <Campo id={idc('clientId')} etiqueta="Id. de aplicación (client id)" error={errores.clientId}>
                  <input id={idc('clientId')} className={flitInp} value={f.clientId} disabled={guardando} autoComplete="off" spellCheck={false}
                    onChange={(e) => set('clientId', e.target.value)} aria-invalid={errores.clientId ? true : undefined} />
                </Campo>
                <div className="sm:col-span-2">
                  <Campo id={idc('clientSecret')} etiqueta="Secreto de cliente" error={errores.clientSecret} ayuda="Se guarda cifrado; no se vuelve a mostrar.">
                    <input id={idc('clientSecret')} type="password" className={flitInp} value={f.clientSecret} disabled={guardando} autoComplete="new-password" spellCheck={false}
                      onChange={(e) => set('clientSecret', e.target.value)} aria-invalid={errores.clientSecret ? true : undefined} aria-describedby={errores.clientSecret ? idc('clientSecret-error') : idc('clientSecret-ayuda')} />
                  </Campo>
                </div>
              </div>
            )}
            {pideCredenciales && f.proveedor === 'google' && (
              <Campo id={idc('credencialesJson')} etiqueta="JSON de la cuenta de servicio" error={errores.credencialesJson}
                ayuda="Pega el archivo completo que descargó la secretaría. FLITO usa solo la dirección y la llave de la cuenta.">
                <textarea id={idc('credencialesJson')} rows={6} className={`${flitInp} font-mono text-xs`} value={f.credencialesJson} disabled={guardando}
                  autoComplete="off" spellCheck={false} onChange={(e) => set('credencialesJson', e.target.value)}
                  aria-invalid={errores.credencialesJson ? true : undefined} aria-describedby={errores.credencialesJson ? idc('credencialesJson-error') : idc('credencialesJson-ayuda')} />
              </Campo>
            )}
            {edicion && f.reemplazarCredenciales && (
              <div className="flex justify-end">
                <GradientButton type="button" variant="ghost" size="sm" disabled={guardando}
                  onClick={() => setF((x) => ({ ...x, reemplazarCredenciales: false, tenantId: '', clientId: '', clientSecret: '', credencialesJson: '' }))}>Conservar la actual</GradientButton>
              </div>
            )}
          </section>
        )}

        {edicion && (
          <label className="flex min-h-9 cursor-pointer items-center gap-2" style={{ color: 'var(--color-text-primary)' }}>
            <input type="checkbox" className="size-4 flit-focus accent-[var(--kit-azul)]" checked={f.pausada} disabled={guardando} onChange={(e) => set('pausada', e.target.checked)} />
            Pausar esta conexión (no se procesa nada mientras esté pausada)
          </label>
        )}

        {errorServidor && (
          <InlineAlert tono="danger" titulo={errorServidor.titulo}>
            {errorServidor.detalles.length > 0 && <ul className="m-0 list-disc pl-5">{errorServidor.detalles.map((d) => <li key={d}>{d}</li>)}</ul>}
          </InlineAlert>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <GradientButton type="button" variant="secondary" disabled={guardando} onClick={onClose}>Cancelar</GradientButton>
          <GradientButton type="submit" ocupado={guardando}>Guardar conexión</GradientButton>
        </div>
      </form>
    </FlitModal>
  );
}
