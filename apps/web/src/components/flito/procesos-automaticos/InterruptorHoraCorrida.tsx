// FLITO — Administración › Procesos automáticos · piezas que repiten los dos grupos (Épica #14596, bloque 6, D7).
// Spec de página: `docs/ux/flito-procesos-automaticos.md`. Grupos: `docs/ux/flito-detector-runt-estado-corrida.md`
// (Detector RUNT) y `docs/ux/flito-vigencia-soat-interruptor.md` (Vigencia SOAT).
//
// Lo común a los dos procesos nocturnos contra el RUNT: la tarjeta (`section.card` con `h2`, interruptor y estado
// en la misma fila), la línea quién/cuándo, el error de lectura (con su variante 403, sin Reintentar), el diálogo
// de encendido y el campo de hora con su frase de coincidencia. Cada grupo conserva su hook, sus textos y su
// corrida; aquí no hay datos ni llamadas al API.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HORA_DETECTOR_ADQUIRIDO, type InterruptorDetectorAdquirido } from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import { FlitField, flitBtnPrimary, flitBtnSecondary, flitBtnSecondaryStyle, flitInp } from '../../flit/flitPageKit';
import { Reintentar } from '../tramites/LecturaFlit1';
import { aLas, fmtClaveDia, hhmmDeIso, hora12, textoDia } from './DetectorCorrida';

// La hora en 12 h ya termina en «m.»: no se añade otro punto final.
export const RANGO_HORA = `Entre ${hora12(HORA_DETECTOR_ADQUIRIDO.min)} y ${hora12(HORA_DETECTOR_ADQUIRIDO.max)}`;
const ERROR_RANGO = `La hora debe estar entre ${hora12(HORA_DETECTOR_ADQUIRIDO.min)} y ${hora12(HORA_DETECTOR_ADQUIRIDO.max)}`;

/** Fuera del rango admitido (o vacío/incompleto). Las cadenas `HH:MM` se comparan bien como texto. */
export const fueraDeRango = (h: string) =>
  !/^\d{2}:\d{2}$/.test(h) || h < HORA_DETECTOR_ADQUIRIDO.min || h > HORA_DETECTOR_ADQUIRIDO.max;

const minutos = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : NaN;
};

/** Las dos horas guardadas quedan a menos de 60 min entre sí (el rango 00:00–19:00 no da la vuelta a medianoche). */
export const horasCoinciden = (a: string, b: string) => Math.abs(minutos(a) - minutos(b)) < 60;

/** Lo que un grupo necesita saber del otro para la frase de coincidencia; `null` si su GET no respondió. */
export type OtroProceso = { encendido: boolean; hora: string } | null;

/** La frase sale si el OTRO proceso está encendido y las dos horas guardadas están a menos de una hora. */
export function fraseCoincidencia(propia: string, otro: OtroProceso, frase: string): string | null {
  return otro && otro.encendido && horasCoinciden(propia, otro.hora) ? frase : null;
}

/** «Encendido por Ana Pérez hoy a las 9:02 a. m.» (o «Encendida…»); null si nadie lo ha cambiado. */
export function quienCuandoProceso(d: InterruptorDetectorAdquirido, femenino: boolean): string | null {
  if (!d.actualizadoEn) return null;
  const hhmm = hhmmDeIso(d.actualizadoEn);
  if (!hhmm) return null;
  const dia = textoDia(fmtClaveDia.format(new Date(d.actualizadoEn)));
  const cuando = dia === 'hoy' ? `hoy ${aLas(hhmm)}` : `el ${dia} ${aLas(hhmm)}`;
  const quien = d.actualizadoPor ? ` por ${d.actualizadoPor}` : '';
  const estado = d.encendido ? (femenino ? 'Encendida' : 'Encendido') : (femenino ? 'Apagada' : 'Apagado');
  return `${estado}${quien} ${cuando}`;
}

export const LINEA_MUTED = 'break-words text-[11px] leading-tight';
export const TEXTO = 'break-words text-sm';
export const MUTED = { color: 'var(--color-text-tertiary)' } as const;
export const SECUNDARIO = { color: 'var(--color-text-secondary)' } as const;

// ── Tarjeta ─────────────────────────────────────────────────────────────────────────────────────

export interface PropsTarjeta {
  idTitulo: string;
  titulo: string;
  testId: string;
  /** `aria-busy` de la tarjeta mientras carga su GET (no el de la página). */
  cargando: boolean;
  /** Interruptor o su esqueleto (solo admin); `null` en solo lectura. */
  control: ReactNode;
  /** «Encendido», «Apagada», «Guardando…»; `null` sin datos. */
  textoEstado: string | null;
  idEstado: string;
  testIdEstado: string;
  /** El estado se anuncia (`aria-live`) solo en modo admin; en lectura lleva el prefijo `sr-only`. */
  editable: boolean;
  quienCuando: string | null;
  testIdQuienCuando: string;
  children: ReactNode;
}

/** `section.card` de Administración: título `h2`, interruptor + estado a la derecha, quién/cuándo debajo. */
export function TarjetaProceso({
  idTitulo, titulo, testId, cargando, control, textoEstado, idEstado, testIdEstado, editable, quienCuando,
  testIdQuienCuando, children,
}: PropsTarjeta) {
  return (
    <section className="card flex min-w-0 flex-col gap-3" aria-labelledby={idTitulo} data-testid={testId}
      aria-busy={cargando || undefined}>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-x-3">
          <h2 id={idTitulo} className="min-w-0 break-words text-base font-semibold" style={{ color: 'var(--color-text-primary)' }}>
            {titulo}
          </h2>
          <div className="flex shrink-0 items-center gap-x-2">
            {control}
            {textoEstado && (
              <span id={idEstado} className="whitespace-nowrap text-sm font-medium" style={SECUNDARIO}
                data-testid={testIdEstado} aria-live={editable ? 'polite' : undefined}>
                {!editable && <span className="sr-only">{titulo}: </span>}{textoEstado}
              </span>
            )}
          </div>
        </div>
        {quienCuando && <p className={LINEA_MUTED} style={MUTED} data-testid={testIdQuienCuando}>{quienCuando}</p>}
      </div>
      {children}
    </section>
  );
}

/** Copy del GET 403 (los dos grupos): es estado al abrir, no resultado de una acción; sin Reintentar. */
export const TEXTO_SIN_PERMISO =
  'Su rol no puede consultar este proceso. Pídale a un administrador el permiso en Roles y permisos.';

export function ErrorLecturaProceso({ sinPermiso, texto, etiqueta, onReintentar, testId }: {
  sinPermiso: boolean; texto: string; etiqueta: string; onReintentar: () => void; testId: string;
}) {
  if (sinPermiso) {
    return (
      <p role="status" className={TEXTO} style={{ color: 'var(--color-text-primary)' }} data-testid={`${testId}-sin-permiso`}>
        {TEXTO_SIN_PERMISO}
      </p>
    );
  }
  return (
    <p role="alert" className={TEXTO} style={{ color: 'var(--kit-rojo-texto)' }} data-testid={testId}>
      {texto}{' '}
      <Reintentar onClick={onReintentar} etiqueta={etiqueta} />
    </p>
  );
}

// ── Diálogo de encendido ────────────────────────────────────────────────────────────────────────

/** Confirmar al ENCENDER (desata consultas reales al RUNT), no al apagar. Foco inicial en Cancelar. */
export function DialogoEncenderProceso({ titulo, children, onCancelar, onConfirmar, restoreFocusRef }: {
  titulo: string; children: ReactNode; onCancelar: () => void; onConfirmar: () => void;
  restoreFocusRef: React.RefObject<HTMLElement | null>;
}) {
  const cancelarRef = useRef<HTMLButtonElement>(null);
  // La trampa de foco del modal enfoca el primer control al montar; Cancelar gana un tic después.
  useEffect(() => { const t = setTimeout(() => cancelarRef.current?.focus(), 0); return () => clearTimeout(t); }, []);
  return (
    <FlitModal title={titulo} onClose={onCancelar} restoreFocusRef={restoreFocusRef}>
      <p className="text-sm" style={SECUNDARIO}>{children}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button ref={cancelarRef} type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} style={flitBtnSecondaryStyle}
          data-variante="secundario" onClick={onCancelar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} onClick={onConfirmar}>Encender</button>
      </div>
    </FlitModal>
  );
}

// ── Campo de hora (solo con `configurar`) ───────────────────────────────────────────────────────

export function CampoHoraCorrida({ guardada, ocupado, guardarHora, idInput, idAyuda, testId, coincidencia }: {
  guardada: string;
  ocupado: boolean;
  /** `'rango'` = el servidor rechazó la hora (400); el campo lo pinta. */
  guardarHora: (hora: string) => Promise<'ok' | 'rango' | 'fallo'>;
  idInput: string;
  idAyuda: string;
  /** Prefijo de `data-testid`: `<testId>` en el input y `<testId>-ayuda` en la ayuda. */
  testId: string;
  /** Frase de coincidencia con el otro proceso; se suma a la ayuda (no es un aviso). */
  coincidencia: string | null;
}) {
  // null = sin edición: el campo muestra la hora guardada.
  const [edicion, setEdicion] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const valor = edicion ?? guardada;
  const pendiente = valor !== guardada;

  const guardar = async () => {
    if (fueraDeRango(valor)) { setError(true); inputRef.current?.focus(); return; }
    const r = await guardarHora(valor);
    if (r === 'ok') { setEdicion(null); setError(false); } else if (r === 'rango') setError(true);
  };

  return (
    <FlitField label="Hora de la corrida" inputId={idInput}>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <input ref={inputRef} id={idInput} type="time" step={60} value={valor}
          min={HORA_DETECTOR_ADQUIRIDO.min} max={HORA_DETECTOR_ADQUIRIDO.max}
          className={`${flitInp} h-10 w-full sm:w-44`} aria-describedby={idAyuda}
          aria-invalid={error ? true : undefined} data-testid={testId}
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
      <p id={idAyuda} className="mt-1.5 break-words text-xs" data-testid={`${testId}-ayuda`}
        style={{ color: error ? 'var(--kit-rojo-texto)' : 'var(--color-text-tertiary)' }}>
        {error ? ERROR_RANGO : coincidencia ? `${RANGO_HORA} ${coincidencia}` : RANGO_HORA}
      </p>
    </FlitField>
  );
}
