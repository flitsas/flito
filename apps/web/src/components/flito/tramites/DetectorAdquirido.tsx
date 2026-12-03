// FLITO — Gestión Trámites · grupo «Detector RUNT» de la sección «Sincronización» (Épica #14596, bloque 3).
// Spec UX: `docs/ux/interruptor-detector-runt-slim.md`. Diseño: `docs/diseno/epica-14596-b3-interruptor-detector-slim.md`.
// Contrato: `GET /api/flito/sync/detector-adquirido` (configurar | sync.sync.ver_estado),
// `PUT …/detector-adquirido/interruptor` y `PUT …/detector-adquirido/hora` (solo configurar).
//
// Reglas:
//   · el GET es propio: si falla, solo este grupo lo dice (FLIT 1/2 siguen pintando);
//   · no optimista: el valor cambia con la respuesta del PUT; mientras tanto «Guardando…» y el control queda
//     aria-disabled sin perder el foco (calca `CabeceraFuente`);
//   · confirmar al ENCENDER (desata consultas reales al RUNT), no al apagar — al revés que FLIT 1/2, a propósito;
//   · la hora se guarda con el secundario «Guardar hora», que solo existe con un cambio pendiente; fuera de rango
//     se avisa bajo el campo (aria-invalid) sin PUT, y el 400 del servidor se pinta igual;
//   · jamás se pinta el `e.message`, el código ni el status del API: cada caso tiene su frase.

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { HORA_DETECTOR_ADQUIRIDO, type EstadoDetectorAdquirido } from '@operaciones/shared-types';
import { ApiError, api } from '../../../lib/api';
import FlitModal from '../../flit/FlitModal';
import FlitSwitch from '../../flit/FlitSwitch';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { FlitField, flitBtnPrimary, flitBtnSecondary, flitBtnSecondaryStyle, flitInp } from '../../flit/flitPageKit';
import { Reintentar } from './LecturaFlit1';

const RUTA = '/flito/sync/detector-adquirido';
const ID_TOAST = 'detector-runt';
const ID_ESTADO = 'detector-estado-texto';
const ID_AVISO = 'detector-aviso-parcial';
const ID_HORA = 'detector-hora';
const ID_AYUDA_HORA = 'detector-hora-ayuda';

// ── Formato (es-CO, zona de Bogotá) ─────────────────────────────────────────────────────────────

const ZONA = 'America/Bogota';
const fmtDia = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short' });
const fmtClaveDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHhmm = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fmtNum = new Intl.NumberFormat('es-CO');

/** `'00:10'` → `'12:10 a. m.'`; `'19:00'` → `'7:00 p. m.'`. */
export function hora12(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return hhmm;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

/** «a las 12:10 a. m.» / «a la 1:00 p. m.». */
const aLas = (hhmm: string) => `${/^(01|13):/.test(hhmm) ? 'a la' : 'a las'} ${hora12(hhmm)}`;

const hhmmDeIso = (iso: string): string | null => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : fmtHhmm.format(d);
};

/** `'hoy'` si el día es hoy en Bogotá; si no, `'1 dic.'`. */
function textoDia(dia: string): string {
  if (dia === fmtClaveDia.format(new Date())) return 'hoy';
  const d = new Date(`${dia}T12:00:00-05:00`);
  return Number.isNaN(d.getTime()) ? dia : fmtDia.format(d);
}

// La hora en 12 h ya termina en «m.»: no se añade otro punto final.
const RANGO = `Entre ${hora12(HORA_DETECTOR_ADQUIRIDO.min)} y ${hora12(HORA_DETECTOR_ADQUIRIDO.max)}`;
const ERROR_RANGO = `La hora debe estar entre ${hora12(HORA_DETECTOR_ADQUIRIDO.min)} y ${hora12(HORA_DETECTOR_ADQUIRIDO.max)}`;

/** Fuera del rango admitido (o vacío/incompleto). Las cadenas `HH:MM` se comparan bien como texto. */
const fueraDeRango = (h: string) =>
  !/^\d{2}:\d{2}$/.test(h) || h < HORA_DETECTOR_ADQUIRIDO.min || h > HORA_DETECTOR_ADQUIRIDO.max;

// ── Hook ────────────────────────────────────────────────────────────────────────────────────────

export type FaseDetector =
  | { fase: 'oculto' }
  | { fase: 'cargando' }
  | { fase: 'error' }
  | { fase: 'listo'; dato: EstadoDetectorAdquirido };

export interface UsoDetector {
  estado: FaseDetector;
  /** Qué PUT está en vuelo. */
  guardando: 'interruptor' | 'hora' | null;
  /** Un PUT respondió 403: el grupo pasa a solo lectura. */
  revocado: boolean;
  cambiar: (encendido: boolean) => void;
  /** `'rango'` = el servidor rechazó la hora (400); el campo lo pinta. */
  guardarHora: (hora: string) => Promise<'ok' | 'rango' | 'fallo'>;
  reintentar: () => void;
}

function esEstado(r: unknown): r is EstadoDetectorAdquirido {
  const o = r as Partial<EstadoDetectorAdquirido> | null;
  return !!o && typeof o.encendido === 'boolean' && typeof o.hora === 'string';
}

/** `puede` = tiene `tramites.sincronizacion.configurar` o `sync.sync.ver_estado`. */
export function useDetectorAdquirido(puede: boolean): UsoDetector {
  const [estado, setEstado] = useState<FaseDetector>({ fase: 'cargando' });
  const [guardando, setGuardando] = useState<UsoDetector['guardando']>(null);
  const [revocado, setRevocado] = useState(false);
  const secuencia = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++secuencia.current;
    try {
      const r = await api.get<EstadoDetectorAdquirido>(RUTA);
      if (mia !== secuencia.current) return;
      setEstado(esEstado(r) ? { fase: 'listo', dato: r } : { fase: 'error' });
    } catch {
      if (mia === secuencia.current) setEstado({ fase: 'error' });
    }
  }, []);

  useEffect(() => {
    if (!puede) return undefined;
    void cargar();
    return () => { secuencia.current += 1; };
  }, [puede, cargar]);

  const reintentar = useCallback(() => { setEstado({ fase: 'cargando' }); void cargar(); }, [cargar]);

  const aplicar = useCallback((r: EstadoDetectorAdquirido) => {
    secuencia.current += 1; // una lectura en vuelo no pisa la respuesta del PUT
    if (esEstado(r)) setEstado({ fase: 'listo', dato: r });
  }, []);

  /** Toast de fallo común; devuelve el status para quien necesite distinguir. */
  const fallo = useCallback((e: unknown, reintento: () => void): number => {
    const status = e instanceof ApiError ? e.status : 0;
    if (status === 403) {
      setRevocado(true);
      toastError('Solo un administrador puede cambiar el detector RUNT.', undefined, { id: ID_TOAST });
    } else if (status === 400 || status === 409) {
      toastError('La página quedó desactualizada; al recargar se ve el estado actual.', undefined, { id: ID_TOAST });
    } else {
      toastError('No se pudo guardar el cambio.', reintento, { id: ID_TOAST });
    }
    return status;
  }, []);

  const cambiar = useCallback((encendido: boolean) => {
    const ir = async () => {
      setGuardando('interruptor');
      try {
        const r = await api.put<EstadoDetectorAdquirido>(`${RUTA}/interruptor`, { encendido });
        aplicar(r);
        toastOk(r.encendido ? `Detector RUNT encendido. Corre cada día ${aLas(r.hora)}` : 'Detector RUNT apagado.', { id: ID_TOAST });
      } catch (e) {
        fallo(e, () => { void ir(); });
      } finally {
        setGuardando(null);
      }
    };
    void ir();
  }, [aplicar, fallo]);

  const guardarHora = useCallback(async (hora: string): Promise<'ok' | 'rango' | 'fallo'> => {
    const ir = async (): Promise<'ok' | 'rango' | 'fallo'> => {
      setGuardando('hora');
      try {
        const r = await api.put<EstadoDetectorAdquirido>(`${RUTA}/hora`, { hora });
        aplicar(r);
        toastOk(`Hora del detector: ${hora12(r.hora)} Aplica desde la próxima corrida.`, { id: ID_TOAST });
        return 'ok';
      } catch (e) {
        // 400 `datos_invalidos` en la hora = fuera de rango: lo dice el campo, no un toast.
        if (e instanceof ApiError && e.status === 400) return 'rango';
        fallo(e, () => { void ir(); });
        return 'fallo';
      } finally {
        setGuardando(null);
      }
    };
    return ir();
  }, [aplicar, fallo]);

  return { estado: puede ? estado : { fase: 'oculto' }, guardando, revocado, cambiar, guardarHora, reintentar };
}

// ── Textos del grupo ────────────────────────────────────────────────────────────────────────────

/** «Encendido por Ana Pérez hoy a las 9:02 a. m.»; null si nadie lo ha cambiado. */
function quienCuando(d: EstadoDetectorAdquirido): string | null {
  if (!d.actualizadoEn) return null;
  const hhmm = hhmmDeIso(d.actualizadoEn);
  if (!hhmm) return null;
  const dia = textoDia(fmtClaveDia.format(new Date(d.actualizadoEn)));
  const cuando = dia === 'hoy' ? `hoy ${aLas(hhmm)}` : `el ${dia} ${aLas(hhmm)}`;
  const quien = d.actualizadoPor ? ` por ${d.actualizadoPor}` : '';
  return `${d.encendido ? 'Encendido' : 'Apagado'}${quien} ${cuando}`;
}

function lineaCorrida(d: EstadoDetectorAdquirido): string {
  const c = d.ultimaCorrida;
  if (!c) return d.encendido ? `Aún no ha corrido. La primera es ${aLas(d.hora)}` : 'Aún no ha corrido.';
  const dia = textoDia(c.dia);
  const revisados = `${fmtNum.format(c.verificados)} revisados`;
  if (c.estado === 'en_curso') {
    const deDia = dia === 'hoy' ? 'de hoy' : `del ${dia}`;
    const reintento = c.proximoIntentoEn ? hhmmDeIso(c.proximoIntentoEn) : null;
    return reintento
      ? `Corrida ${deDia} en curso · ${revisados} · ${fmtNum.format(c.sinVerificar)} pendientes; nuevo intento ${aLas(reintento)}`
      : `Corrida ${deDia} en curso · ${revisados} hasta ahora`;
  }
  return `Última corrida: ${dia} · ${revisados} · ${fmtNum.format(c.sinVerificar)} pendientes`;
}

// ── Diálogo de encendido ────────────────────────────────────────────────────────────────────────

function DialogoEncender({ hora, onCancelar, onConfirmar, restoreFocusRef }: {
  hora: string; onCancelar: () => void; onConfirmar: () => void;
  restoreFocusRef: React.RefObject<HTMLElement | null>;
}) {
  const cancelarRef = useRef<HTMLButtonElement>(null);
  // La trampa de foco del modal enfoca el primer control al montar; Cancelar gana un tic después.
  useEffect(() => { const t = setTimeout(() => cancelarRef.current?.focus(), 0); return () => clearTimeout(t); }, []);
  return (
    <FlitModal title="¿Encender el detector RUNT?" onClose={onCancelar} restoreFocusRef={restoreFocusRef}>
      <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
        Cada día {aLas(hora)} consultará el RUNT por los SOAT y derechos sin comprobante. Son consultas reales desde este ambiente.
      </p>
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button ref={cancelarRef} type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} style={flitBtnSecondaryStyle}
          data-variante="secundario" onClick={onCancelar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} onClick={onConfirmar}>Encender</button>
      </div>
    </FlitModal>
  );
}

// ── Campo de hora (solo con `configurar`) ───────────────────────────────────────────────────────

function CampoHora({ uso, guardada }: { uso: UsoDetector; guardada: string }) {
  // null = sin edición: el campo muestra la hora guardada.
  const [edicion, setEdicion] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const valor = edicion ?? guardada;
  const pendiente = valor !== guardada;
  const ocupado = uso.guardando === 'hora';

  const guardar = async () => {
    if (fueraDeRango(valor)) { setError(true); inputRef.current?.focus(); return; }
    const r = await uso.guardarHora(valor);
    if (r === 'ok') { setEdicion(null); setError(false); } else if (r === 'rango') setError(true);
  };

  return (
    <FlitField label="Hora de la corrida" inputId={ID_HORA}>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <input ref={inputRef} id={ID_HORA} type="time" step={60} value={valor}
          min={HORA_DETECTOR_ADQUIRIDO.min} max={HORA_DETECTOR_ADQUIRIDO.max}
          className={`${flitInp} h-10 w-full sm:w-44`} aria-describedby={ID_AYUDA_HORA}
          aria-invalid={error ? true : undefined} data-testid="detector-hora"
          onChange={(ev) => {
            const v = ev.target.value;
            setEdicion(v === guardada ? null : v);
            if (error) setError(v !== guardada && fueraDeRango(v));
          }}
          onBlur={() => { if (pendiente) setError(fueraDeRango(valor)); }} />
        {pendiente && (
          <button type="button" className={`${flitBtnSecondary} h-10 w-full justify-center sm:w-auto`} style={flitBtnSecondaryStyle}
            disabled={ocupado} aria-busy={ocupado || undefined} onClick={() => { void guardar(); }}>
            Guardar hora
          </button>
        )}
      </div>
      <p id={ID_AYUDA_HORA} className="mt-1.5 break-words text-xs" data-testid="detector-hora-ayuda"
        style={{ color: error ? 'var(--kit-rojo-texto)' : 'var(--color-text-tertiary)' }}>
        {error ? ERROR_RANGO : RANGO}
      </p>
    </FlitField>
  );
}

// ── Grupo ───────────────────────────────────────────────────────────────────────────────────────

const GRUPO = 'flex min-w-0 flex-col gap-3 rounded-lg border p-4 lg:col-span-2';
const ESTILO_GRUPO = { borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)' } as const;
const AVISO = 'kit-alerta flex-col gap-1 break-words text-sm';
const ESTILO_AVISO = { '--c': 'var(--kit-azul)' } as CSSProperties;
const LINEA_MUTED = 'break-words text-[11px] leading-tight';
const TEXTO = 'break-words text-sm';

export default function DetectorAdquirido({ uso, editable }: { uso: UsoDetector; editable: boolean }) {
  const [confirmar, setConfirmar] = useState(false);
  const switchRef = useRef<HTMLButtonElement>(null);
  const e = uso.estado;
  if (e.fase === 'oculto') return null;
  const dato = e.fase === 'listo' ? e.dato : null;
  const cargando = e.fase === 'cargando';
  const ocupado = uso.guardando === 'interruptor';
  const parcial = !!dato && dato.encendido && dato.ultimaCorrida?.estado === 'parcial';

  let control: React.ReactNode = null;
  let textoEstado: string | null = null;
  if (editable && cargando) {
    control = <span aria-hidden="true" data-kit="esqueleto" className="kit-esqueleto inline-block h-9 w-[68px]" data-testid="esqueleto-switch-detector" />;
  } else if (dato) {
    textoEstado = editable && ocupado ? 'Guardando…' : dato.encendido ? 'Encendido' : 'Apagado';
    if (editable) {
      control = (
        <FlitSwitch ref={switchRef} checked={dato.encendido} ocupado={ocupado} etiqueta="Detector RUNT de adquirido"
          describedBy={[ID_ESTADO, parcial ? ID_AVISO : null].filter(Boolean).join(' ')} testId="switch-detector"
          onToggle={(siguiente) => { if (siguiente) setConfirmar(true); else uso.cambiar(false); }} />
      );
    }
  }
  const qc = editable && dato ? quienCuando(dato) : null;
  const muted = { color: 'var(--color-text-tertiary)' };
  const secundario = { color: 'var(--color-text-secondary)' };

  return (
    <div className={GRUPO} style={ESTILO_GRUPO} data-testid="grupo-detector-runt" aria-busy={cargando || undefined}>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-x-3">
          <h3 className="min-w-0 break-words text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>Detector RUNT</h3>
          <div className="flex shrink-0 items-center gap-x-2">
            {control}
            {textoEstado && (
              <span id={ID_ESTADO} className="whitespace-nowrap text-sm font-medium" style={secundario}
                data-testid="estado-detector" aria-live={editable ? 'polite' : undefined}>
                {!editable && <span className="sr-only">Detector RUNT: </span>}{textoEstado}
              </span>
            )}
          </div>
        </div>
        {qc && <p className={LINEA_MUTED} style={muted} data-testid="quien-cuando-detector">{qc}</p>}
      </div>

      <p className={TEXTO} style={secundario}>
        Consulta al RUNT para verificar los SOAT y derechos que ya aparecen en el RUNT y cuyo comprobante no ha sido cargado.
      </p>

      {e.fase === 'error' && (
        <p role="alert" className={TEXTO} style={{ color: 'var(--kit-rojo-texto)' }} data-testid="error-detector">
          No se pudo consultar el detector.{' '}
          <Reintentar onClick={uso.reintentar} etiqueta="Reintentar la consulta del detector RUNT" />
        </p>
      )}

      {cargando && (
        <>
          {editable && <span aria-hidden="true" className="kit-esqueleto block h-10 w-44 max-w-full" />}
          <span aria-hidden="true" className="kit-esqueleto block h-3 w-64 max-w-full" />
        </>
      )}

      {dato && (
        <>
          {editable
            ? <CampoHora uso={uso} guardada={dato.hora} />
            : <p className={TEXTO} style={secundario} data-testid="detector-hora-texto">Hora de la corrida: {hora12(dato.hora)}</p>}
          <p className={TEXTO} style={secundario} data-testid="detector-corrida">{lineaCorrida(dato)}</p>
          {parcial && dato.ultimaCorrida && (
            <div id={ID_AVISO} role="status" className={AVISO} style={ESTILO_AVISO} data-testid="detector-aviso-parcial">
              {fmtNum.format(dato.ultimaCorrida.sinVerificar)} quedaron sin respuesta del RUNT; se revisan de nuevo en la próxima corrida.
            </div>
          )}
          {!editable && <p className={LINEA_MUTED} style={muted}>Solo un administrador puede cambiarlo.</p>}
        </>
      )}

      {confirmar && dato && (
        <DialogoEncender hora={dato.hora} restoreFocusRef={switchRef}
          onCancelar={() => setConfirmar(false)}
          onConfirmar={() => { setConfirmar(false); uso.cambiar(true); }} />
      )}
    </div>
  );
}
