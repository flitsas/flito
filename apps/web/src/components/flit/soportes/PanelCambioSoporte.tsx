// Panel de confirmación EN LÍNEA del visor (Épica #14783): sustituye a la barra del documento activo, sin modal sobre
// modal; el PDF sigue visible debajo. La única primaria es «Sí, confirmar el cambio». Los errores van en línea
// (`role="alert"`), nunca en toast: son de una confirmación que sigue abierta. Copy exacto: `copy-cambio-soporte.ts`.
//
// La contraseña del PDF de SOAT solo vive en el estado de este panel y en el multipart: nunca en URL, `localStorage`
// ni consola, y se borra tras cada intento, al cambiar de archivo y al cerrar (el panel se desmonta).

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MOTIVO_CAMBIO_SOPORTE_MAX, type ContextoCambioSoporte, type EstadoCambioSoportes, type RespuestaCambioSoporte } from '@operaciones/shared-types';
import { errorCambioSoporte, soportesCambioApi } from '../../../lib/api';
import GradientButton, { claseBoton } from '../GradientButton';
import FlitUploadBox from '../FlitUploadBox';
import { flitInp } from '../flitPageKit';
import { Icono } from '../kit/Icono';
import CampoContrasenaPdf from '../../flito/soat/CampoContrasenaPdf';
import type { Soporte } from '../VisorSoportes';
import BloqueIrreversibleFlit from './BloqueIrreversibleFlit';
import {
  COPY_ARCHIVO_INVALIDO, COPY_CONTRASENA_INCORRECTA, COPY_CONTRASENA_VACIA, COPY_SIN_ARCHIVO, FLIT_ELIMINAR,
  errorEnLinea, fraseCompartido, rechazoArchivo, rotuloSoporte, textoEliminar, textoReemplazar, type ErrorPanel,
} from './copy-cambio-soporte';

const BTN = claseBoton('secondary', 'md', 'max-lg:w-full max-lg:min-h-11');
const BTN_SM = claseBoton('secondary', 'sm', 'max-lg:min-h-11');
/** Peligro (calco de `ConfirmarEliminarAdicional`): borde y tinta `--kit-rojo-texto`; deshabilitado se ve como tal. */
const BTN_PELIGRO = claseBoton('secondary', 'md',
  'max-lg:w-full max-lg:min-h-11 !bg-transparent !border !border-[color:var(--kit-rojo-texto)] !text-[color:var(--kit-rojo-texto)] '
  + 'hover:!bg-[var(--kit-hover)] disabled:!opacity-45 disabled:cursor-not-allowed disabled:hover:!bg-transparent');
const MAX_BYTES = 15 * 1024 * 1024;
const MIME_OK = ['application/pdf', 'image/jpeg', 'image/png'];

export type CierrePanel = { recargar: boolean; focoReemplazar?: boolean };

interface PropsComunes {
  soporte: Soporte;
  contexto: ContextoCambioSoporte;
  /** Id del registro (trámite, SOAT o impuesto) del contexto. */
  registroId: string;
  estado: EstadoCambioSoportes | null;
  onCancelar: () => void;
  onCerrar: (c: CierrePanel) => void;
  onExito: (r: RespuestaCambioSoporte) => void;
  onOcupado: (v: boolean) => void;
}

/** Contenedor común: `role="group"` con el título; Esc cancela el panel (no el modal) y no hace nada procesando. */
function Panel({ idTitulo, ocupado, onCancelar, children }: { idTitulo: string; ocupado: boolean; onCancelar: () => void; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={idTitulo} data-panel-cambio=""
      className="flex flex-col gap-3 rounded-[9px] border p-4"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)' }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (!ocupado) onCancelar(); } }}>
      <h3 id={idTitulo} className="m-0 text-[0.9375rem] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
        ¿Seguro que quieres hacer este cambio?
      </h3>
      {children}
    </div>
  );
}

function LineaError({ error, ocupado, onAccion }: { error: ErrorPanel; ocupado: boolean; onAccion: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="m-0 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{error.texto}</p>
      {error.accion === 'reintentar' && <button type="button" className={BTN_SM} disabled={ocupado} onClick={onAccion}>Reintentar</button>}
      {(error.accion === 'cerrar' || error.accion === 'cerrar-recargar') && (
        <button type="button" className={BTN_SM} onClick={onAccion}>Cerrar</button>
      )}
    </div>
  );
}

function Botones({ children }: { children: ReactNode }) {
  // DOM: Cancelar → confirmar (orden de tabulación); en móvil se invierte el orden VISUAL (confirmar arriba).
  return <div className="flex flex-col-reverse gap-2 lg:flex-row lg:flex-wrap lg:justify-end">{children}</div>;
}

// ── Eliminar ─────────────────────────────────────────────────────────────────

export function PanelEliminar({ soporte, contexto, registroId, estado, onCancelar, onCerrar, onExito, onOcupado }: PropsComunes) {
  const ids = { titulo: useId(), texto: useId(), aviso: useId(), ayuda: useId(), motivo: useId() };
  const c = soporte.cambio;
  const [motivo, setMotivo] = useState('');
  const [marcada, setMarcada] = useState(false);
  const [flitForzado, setFlitForzado] = useState(false);
  const [error, setError] = useState<ErrorPanel | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const cancelarRef = useRef<HTMLButtonElement>(null);
  const casillaRef = useRef<HTMLInputElement>(null);
  const [focoCasilla, setFocoCasilla] = useState(0);

  const conFlit = flitForzado || !!c?.advertenciasEliminar.includes('ya_enviado_a_flit');
  const conMotivo = !!c?.efectoEliminar;
  const compartido = fraseCompartido(estado, contexto);

  // Foco al abrir: «Cancelar» (calco de `ConfirmarEliminarAdicional`), no el motivo ni la casilla.
  useEffect(() => { cancelarRef.current?.focus(); }, []);
  useEffect(() => { if (focoCasilla) casillaRef.current?.focus(); }, [focoCasilla]);

  const enviar = async () => {
    if (ocupado || (conFlit && !marcada)) return;
    setOcupado(true); onOcupado(true); setError(null);
    try {
      const r = await soportesCambioApi.eliminar(contexto, registroId, soporte.id, {
        ...(conMotivo && motivo.trim() ? { motivo: motivo.trim() } : {}),
        ...(conFlit ? { confirmarIrreversible: true } : {}),
      });
      onOcupado(false);
      onExito(r);
      return;
    } catch (e) {
      const cuerpo = errorCambioSoporte(e);
      const en = errorEnLinea(cuerpo, contexto);
      if (en.codigo === 'confirmacion_requerida') {
        // El envío salió entre el GET y el POST: aparece el bloque con la casilla SIN marcar y el foco va a ella.
        setFlitForzado(true); setMarcada(false); setFocoCasilla((n) => n + 1);
      }
      setError(en);
    }
    setOcupado(false); onOcupado(false);
  };

  const accionError = () => {
    if (!error) return;
    if (error.accion === 'reintentar') void enviar();
    else if (error.accion === 'cerrar-recargar') onCerrar({ recargar: true });
    else if (error.accion === 'cerrar') onCerrar({ recargar: false, focoReemplazar: true });
  };

  return (
    <Panel idTitulo={ids.titulo} ocupado={ocupado} onCancelar={onCancelar}>
      <p id={ids.texto} className="m-0 break-words text-sm" style={{ color: 'var(--color-text-primary)' }}>
        {textoEliminar(soporte)}{compartido ? ` ${compartido}` : ''}
      </p>
      {conFlit && (
        <BloqueIrreversibleFlit copy={FLIT_ELIMINAR} idAviso={ids.aviso} marcada={marcada} onCambio={setMarcada}
          disabled={ocupado} casillaRef={casillaRef} />
      )}
      {conMotivo && (
        <div>
          <label htmlFor={ids.motivo} className="mb-1.5 block text-[0.8125rem] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
            Motivo (opcional)
          </label>
          <textarea id={ids.motivo} className={`${flitInp} min-h-[72px] resize-y`} value={motivo} maxLength={MOTIVO_CAMBIO_SOPORTE_MAX}
            disabled={ocupado} aria-describedby={`${ids.texto} ${ids.ayuda}`} onChange={(e) => setMotivo(e.target.value)} />
          {/* El motivo se guarda en la auditoría y el historial (nota de seguridad del PR 1). */}
          <p id={ids.ayuda} className="m-0 mt-1 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>No escribas datos personales.</p>
        </div>
      )}
      {error && <LineaError error={error} ocupado={ocupado} onAccion={accionError} />}
      <Botones>
        <button ref={cancelarRef} type="button" className={BTN} disabled={ocupado} onClick={onCancelar}>Cancelar</button>
        <button type="button" className={BTN_PELIGRO} data-confirmar-cambio=""
          disabled={conFlit && !marcada}
          aria-disabled={ocupado || undefined} aria-busy={ocupado || undefined}
          aria-describedby={conFlit ? `${ids.texto} ${ids.aviso}` : ids.texto}
          onClick={() => { void enviar(); }}>
          {ocupado ? 'Eliminando…' : 'Sí, confirmar el cambio'}
        </button>
      </Botones>
    </Panel>
  );
}

// ── Reemplazar ───────────────────────────────────────────────────────────────

const tamano = (bytes: number) => `${(bytes / (1024 * 1024)).toLocaleString('es-CO', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
const archivoValido = (f: File) =>
  f.size <= MAX_BYTES && (MIME_OK.includes(f.type) || /\.(pdf|jpe?g|png)$/i.test(f.name));

export function PanelReemplazar({ soporte, contexto, registroId, estado, onCancelar, onCerrar, onExito, onOcupado }: PropsComunes) {
  const ids = { titulo: useId(), texto: useId(), error: useId(), protegido: useId() };
  const esSoat = soporte.origen === 'soat';
  const [archivo, setArchivo] = useState<File | null>(null);
  const [errorCampo, setErrorCampo] = useState<string | null>(null);
  const [error, setError] = useState<ErrorPanel | null>(null);
  const [protegido, setProtegido] = useState(false);
  const [contrasena, setContrasena] = useState('');
  const [ayudaClave, setAyudaClave] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const compartido = fraseCompartido(estado, contexto);

  // Foco al abrir: el input «Archivo nuevo» (la caja es alcanzable con el tabulador).
  useEffect(() => { caja.current?.querySelector<HTMLInputElement>('input[type="file"]')?.focus(); }, []);

  const elegir = (f: File) => {
    setError(null);
    setProtegido(false); setContrasena(''); setAyudaClave(null);
    if (!archivoValido(f)) { setArchivo(null); setErrorCampo(COPY_ARCHIVO_INVALIDO); return; }
    setArchivo(f); setErrorCampo(null);
  };

  const enviar = async () => {
    if (ocupado) return;
    if (!archivo) { setErrorCampo(COPY_SIN_ARCHIVO); return; }
    if (protegido && !contrasena) { setAyudaClave(COPY_CONTRASENA_VACIA); setIntento((n) => n + 1); return; }
    const clave = protegido ? contrasena : undefined;
    setContrasena('');
    setOcupado(true); onOcupado(true); setError(null); setErrorCampo(null);
    try {
      const r = await soportesCambioApi.reemplazar(contexto, registroId, soporte.id, archivo, clave);
      onOcupado(false);
      onExito(r);
      return;
    } catch (e) {
      const cuerpo = errorCambioSoporte(e);
      const codigo = cuerpo?.codigo;
      if (esSoat && codigo === 'archivo_protegido') {
        // No es rechazo: el archivo se conserva y aparece el campo de la contraseña, vacío y con el foco.
        setProtegido(true); setAyudaClave(null); setIntento((n) => n + 1);
      } else if (esSoat && codigo === 'contrasena_incorrecta') {
        setProtegido(true); setAyudaClave(COPY_CONTRASENA_INCORRECTA); setIntento((n) => n + 1);
      } else {
        const rechazo = rechazoArchivo(codigo, soporte.tipo, esSoat);
        if (rechazo) {
          setArchivo(null); setProtegido(false); setAyudaClave(null); setErrorCampo(rechazo);
        } else {
          setError(errorEnLinea(cuerpo, contexto));
        }
      }
    }
    setOcupado(false); onOcupado(false);
  };

  const accionError = () => {
    if (!error) return;
    if (error.accion === 'reintentar') void enviar();
    else if (error.accion === 'cerrar-recargar') onCerrar({ recargar: true });
    else if (error.accion === 'cerrar') onCerrar({ recargar: false, focoReemplazar: true });
  };

  return (
    <Panel idTitulo={ids.titulo} ocupado={ocupado} onCancelar={onCancelar}>
      <p id={ids.texto} className="m-0 break-words text-sm" style={{ color: 'var(--color-text-primary)' }}>
        {textoReemplazar(soporte.nombreArchivo)}{compartido ? ` ${compartido}` : ''}
      </p>
      {soporte.cambio?.avisoReemplazo === 'se_reenvia_a_flit' && (
        <p className="m-0 text-sm" style={{ color: 'var(--color-text-primary)' }}>El nuevo comprobante se enviará a FLIT.</p>
      )}
      <div ref={caja} className={ocupado ? 'pointer-events-none' : undefined}>
        <FlitUploadBox label="Archivo nuevo" required alcanzable state={ocupado ? 'uploading' : 'idle'} onFile={elegir}
          hint={`${rotuloSoporte(soporte)} · PDF, JPG o PNG · 15 MB`}
          describedBy={errorCampo ? `${ids.texto} ${ids.error}` : ids.texto} />
      </div>
      {archivo && (
        <p className="m-0 break-all text-sm" style={{ color: 'var(--color-text-secondary)' }}>{archivo.name} · {tamano(archivo.size)}</p>
      )}
      {errorCampo && <p id={ids.error} role="alert" className="m-0 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{errorCampo}</p>}
      {protegido && archivo && (
        <div className="flex flex-col gap-2 rounded-[9px] border p-3" style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)' }}>
          <p id={ids.protegido} className="m-0 flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>
            <Icono nombre="candado" size={16} className="shrink-0" />Este PDF está protegido con contraseña.
          </p>
          {/* `key`: remonta el campo en cada intento para que `autoFocus` devuelva el foco (tras `archivo_protegido` o
              `contrasena_incorrecta`). Sin la casilla «Usar el nombre del archivo» (decisión de arquitectura). */}
          <CampoContrasenaPdf key={intento} label={`Contraseña de ${archivo.name}`} rotulo="Contraseña" valor={contrasena}
            onCambio={(v) => { setContrasena(v); if (ayudaClave === COPY_CONTRASENA_VACIA) setAyudaClave(null); }}
            disabled={ocupado} autoFocus ayuda={ayudaClave} />
        </div>
      )}
      {error && <LineaError error={error} ocupado={ocupado} onAccion={accionError} />}
      <Botones>
        <button type="button" className={BTN} disabled={ocupado} onClick={onCancelar}>Cancelar</button>
        <GradientButton type="button" className="max-lg:w-full max-lg:min-h-11" data-confirmar-cambio=""
          aria-disabled={ocupado || undefined} aria-busy={ocupado || undefined}
          aria-describedby={errorCampo ? `${ids.texto} ${ids.error}` : ids.texto} onClick={() => { void enviar(); }}>
          {ocupado ? 'Verificando el archivo…' : 'Sí, confirmar el cambio'}
        </GradientButton>
      </Botones>
    </Panel>
  );
}
