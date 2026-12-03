// FLITO — Gestión Trámites · grupo «Detector RUNT» de la sección «Sincronización» (Épica #14596, bloque 3).
// Spec UX: `docs/ux/interruptor-detector-runt-slim.md`. Diseño: `docs/diseno/epica-14596-b3-interruptor-detector-slim.md`.
// Contrato: `GET /api/flito/sync/detector-adquirido` (configurar | sync.sync.ver_estado),
// `PUT …/detector-adquirido/interruptor`, `PUT …/detector-adquirido/hora` y (bloque 5)
// `POST …/detector-adquirido/reintento` (solo configurar).
// Bloque 5 (`docs/ux/flito-detector-runt-estado-corrida.md`): el estado de la corrida vive en `DetectorCorrida.tsx`;
// aquí, el refresco en vivo (cada 10 s solo mientras `ejecutando`, pausa con la pestaña oculta, para al
// desmontar, al terminar o tras 3 fallos seguidos), el refresco puntual y el POST del reintento manual.
//
// Reglas:
//   · el GET es propio: si falla, solo este grupo lo dice (FLIT 1/2 siguen pintando);
//   · no optimista: el valor cambia con la respuesta del PUT; mientras tanto «Guardando…» y el control queda
//     aria-disabled sin perder el foco (calca `CabeceraFuente`);
//   · confirmar al ENCENDER (desata consultas reales al RUNT), no al apagar — al revés que FLIT 1/2, a propósito;
//   · la hora se guarda con el secundario «Guardar hora», que solo existe con un cambio pendiente; fuera de rango
//     se avisa bajo el campo (aria-invalid) sin PUT, y el 400 del servidor se pinta igual;
//   · jamás se pinta el `e.message`, el código ni el status del API: cada caso tiene su frase.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HORA_DETECTOR_ADQUIRIDO, type EstadoDetectorAdquirido, type RespuestaReintentoDetectorNoDisponible,
} from '@operaciones/shared-types';
import { ApiError, api } from '../../../lib/api';
import FlitModal from '../../flit/FlitModal';
import FlitSwitch from '../../flit/FlitSwitch';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { FlitField, flitBtnPrimary, flitBtnSecondary, flitBtnSecondaryStyle, flitInp } from '../../flit/flitPageKit';
import { Reintentar } from './LecturaFlit1';
import DetectorCorrida, { aLas, fmtClaveDia, hhmmDeIso, hora12, instanteHoraDeHoy, textoDia } from './DetectorCorrida';

const RUTA = '/flito/sync/detector-adquirido';
const ID_TOAST = 'detector-runt';
const ID_ESTADO = 'detector-estado-texto';
/** Refresco en vivo mientras hay una corrida en ejecución. */
const INTERVALO_REFRESCO_MS = 10_000;
const FALLOS_PARA_PARAR = 3;
/** Refresco puntual: un minuto después del intento programado (o de la hora de hoy). */
const MARGEN_PUNTUAL_MS = 60_000;
const DIA_MS = 24 * 60 * 60_000;
const ID_HORA = 'detector-hora';
const ID_AYUDA_HORA = 'detector-hora-ayuda';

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
  /** 3 fallos seguidos del refresco en vivo: el grupo conserva los datos y ofrece reanudar. */
  refrescoFallido: boolean;
  reanudarRefresco: () => void;
  /** POST del reintento manual en vuelo. */
  pidiendoReintento: boolean;
  /** `true` si el servidor aceptó el reintento (200). Cada fallo tiene su toast. */
  reintentarCorrida: () => Promise<boolean>;
}

const TOAST_409: Record<RespuestaReintentoDetectorNoDisponible['codigo'], string> = {
  ya_en_ejecucion: 'Ya hay una corrida en ejecución; el panel muestra su avance.',
  apagado: 'El estado del detector cambió; el panel ya muestra el actual.',
  sin_corrida_hoy: 'El estado del detector cambió; el panel ya muestra el actual.',
  fallo_interno: 'El estado del detector cambió; el panel ya muestra el actual.',
  sin_pendientes: 'El estado del detector cambió; el panel ya muestra el actual.',
};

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

  // ── Refresco silencioso (sin «cargando», sin mover el foco; los datos previos se conservan si falla) ──
  const [refrescoFallido, setRefrescoFallido] = useState(false);
  const fallosSeguidos = useRef(0);
  const enVuelo = useRef(false);

  const leerSilencioso = useCallback(async () => {
    if (enVuelo.current) return;
    enVuelo.current = true;
    const mia = ++secuencia.current;
    let r: EstadoDetectorAdquirido | null;
    try {
      const x = await api.get<EstadoDetectorAdquirido>(RUTA);
      r = esEstado(x) ? x : null;
    } catch {
      r = null;
    } finally {
      enVuelo.current = false;
    }
    if (mia !== secuencia.current) return;
    if (r) {
      fallosSeguidos.current = 0;
      setRefrescoFallido(false);
      setEstado({ fase: 'listo', dato: r });
    } else {
      fallosSeguidos.current += 1;
      if (fallosSeguidos.current >= FALLOS_PARA_PARAR) setRefrescoFallido(true);
    }
  }, []);

  const reanudarRefresco = useCallback(() => {
    fallosSeguidos.current = 0;
    setRefrescoFallido(false);
    void leerSilencioso();
  }, [leerSilencioso]);

  const dato = estado.fase === 'listo' ? estado.dato : null;
  const ejecutando = !!dato?.ultimaCorrida?.ejecutando;

  // Cada 10 s solo mientras corre; pausa con la pestaña oculta y, al volver, una lectura inmediata.
  useEffect(() => {
    if (!puede || !ejecutando || refrescoFallido) return undefined;
    let t: ReturnType<typeof setInterval> | undefined;
    const arrancar = () => { clearInterval(t); t = setInterval(() => { void leerSilencioso(); }, INTERVALO_REFRESCO_MS); };
    const alCambiarVisibilidad = () => {
      if (document.visibilityState === 'hidden') { clearInterval(t); return; }
      void leerSilencioso();
      arrancar();
    };
    if (document.visibilityState !== 'hidden') arrancar();
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alCambiarVisibilidad); };
  }, [puede, ejecutando, refrescoFallido, leerSilencioso]);

  // Refresco puntual (uno, no intervalo): un minuto después del próximo intento o de la hora de hoy, para no
  // quedarse anunciando «Nuevo intento a las 10:31 a. m.» a las 10:45 sin saber que ya arrancó.
  const encendido = !!dato?.encendido;
  const hora = dato?.hora ?? null;
  const proximo = dato?.ultimaCorrida?.proximoIntentoEn ?? null;
  useEffect(() => {
    if (!puede || !encendido || ejecutando || !hora) return undefined;
    const ahora = Date.now();
    const objetivos = [proximo ? Date.parse(proximo) : NaN, instanteHoraDeHoy(hora)]
      .map((x) => x + MARGEN_PUNTUAL_MS)
      .filter((x) => Number.isFinite(x) && x > ahora && x - ahora < DIA_MS);
    if (objetivos.length === 0) return undefined;
    const t = setTimeout(() => { void leerSilencioso(); }, Math.min(...objetivos) - ahora);
    return () => clearTimeout(t);
  }, [puede, encendido, ejecutando, hora, proximo, leerSilencioso]);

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

  const [pidiendoReintento, setPidiendoReintento] = useState(false);
  const reintentarCorrida = useCallback(async (): Promise<boolean> => {
    const previos = dato?.ultimaCorrida?.conteos?.sinRespuesta ?? dato?.ultimaCorrida?.sinVerificar ?? 0;
    const ir = async (): Promise<boolean> => {
      setPidiendoReintento(true);
      try {
        const r = await api.post<EstadoDetectorAdquirido>(`${RUTA}/reintento`, {});
        aplicar(r);
        const n = r.ultimaCorrida?.conteos?.sinRespuesta ?? previos;
        toastOk(`Reintento en marcha para ${n === 1 ? '1 vehículo' : `${n.toLocaleString('es-CO')} vehículos`}.`, { id: ID_TOAST });
        return true;
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0;
        if (status === 409) {
          const cuerpo = (e as ApiError).rawDetails as Partial<RespuestaReintentoDetectorNoDisponible> | undefined;
          if (cuerpo?.estado && esEstado(cuerpo.estado)) aplicar(cuerpo.estado); else void leerSilencioso();
          const texto = cuerpo?.codigo ? TOAST_409[cuerpo.codigo] : undefined;
          toastError(texto ?? 'El estado del detector cambió; el panel ya muestra el actual.', undefined, { id: ID_TOAST });
        } else if (status === 429) {
          toastError('Hay que esperar un momento antes de pedir otro reintento.', undefined, { id: ID_TOAST });
        } else if (status === 403) {
          setRevocado(true);
          toastError('Solo un administrador puede cambiar el detector RUNT.', undefined, { id: ID_TOAST });
        } else {
          toastError('No se pudo iniciar el reintento.', () => { void ir(); }, { id: ID_TOAST });
        }
        return false;
      } finally {
        setPidiendoReintento(false);
      }
    };
    return ir();
  }, [dato, aplicar, leerSilencioso]);

  return {
    estado: puede ? estado : { fase: 'oculto' }, guardando, revocado, cambiar, guardarHora, reintentar,
    refrescoFallido, reanudarRefresco, pidiendoReintento, reintentarCorrida,
  };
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

  let control: React.ReactNode = null;
  let textoEstado: string | null = null;
  if (editable && cargando) {
    control = <span aria-hidden="true" data-kit="esqueleto" className="kit-esqueleto inline-block h-9 w-[68px]" data-testid="esqueleto-switch-detector" />;
  } else if (dato) {
    textoEstado = editable && ocupado ? 'Guardando…' : dato.encendido ? 'Encendido' : 'Apagado';
    if (editable) {
      control = (
        <FlitSwitch ref={switchRef} checked={dato.encendido} ocupado={ocupado} etiqueta="Detector RUNT de adquirido"
          describedBy={ID_ESTADO} testId="switch-detector"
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
        <div className="space-y-3" data-testid="esqueleto-corrida-detector">
          <span aria-hidden="true" className="kit-esqueleto block h-3 w-64 max-w-full" />
          <div aria-hidden="true" className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            {[0, 1, 2, 3].map((k) => <span key={k} className="kit-esqueleto block h-8" />)}
          </div>
          {editable && <span aria-hidden="true" className="kit-esqueleto block h-10 w-44 max-w-full" />}
        </div>
      )}

      {dato && (
        <>
          {/* Estado arriba, configuración abajo: la corrida es lo que se viene a mirar cada día. */}
          <DetectorCorrida dato={dato} editable={editable} refrescoFallido={uso.refrescoFallido}
            reanudarRefresco={uso.reanudarRefresco} pidiendoReintento={uso.pidiendoReintento}
            reintentarCorrida={uso.reintentarCorrida} />
          {editable
            ? <CampoHora uso={uso} guardada={dato.hora} />
            : <p className={TEXTO} style={secundario} data-testid="detector-hora-texto">Hora de la corrida: {hora12(dato.hora)}</p>}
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
