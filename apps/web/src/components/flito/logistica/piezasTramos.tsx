// Épica #15021, B3U-b — piezas compartidas de «En camino» y «En FLIT» (UX `docs/ux/logistica-tramos-en-flit-15021.md`
// §13 y §16). Solo composición del kit `components/flit/` y de sus tokens: ningún color ni componente nuevo. La tinta,
// el rótulo, las dos líneas y la botonera son las de «Hoy» (`hoy/piezasHoy.tsx`) y se reusan tal cual.
import { useEffect, useId, useState, type ReactNode, type Ref, type RefObject } from 'react';
import type { MensajeroEntregaDto, TipoDocumentoRecogida } from '@operaciones/shared-types';
import Placa from '../../flit/Placa';
import StatusChip from '../../flit/StatusChip';
import { FlitCard, flitInp } from '../../flit/flitPageKit';
import { nombreDocumento } from '../../../lib/documentosRecogida';
import { chipDias } from '../../../lib/tramos';
import { ROTULO, TINTA_1, TINTA_2 } from './hoy/piezasHoy';

export const ERROR_CAMPO = 'mb-0 mt-1.5 text-[0.8125rem] font-semibold text-[color:var(--flit-danger-ink)]';
export const AYUDA_CAMPO = `mb-0 mt-1.5 text-xs ${TINTA_2}`;

/** Cabecera de la etapa: qué hay aquí y qué se hace, en una frase (mismo bloque que «Recogidas del…» de «Hoy»). */
export function CabeceraEtapa({ titulo, linea }: { titulo: string; linea: ReactNode }) {
  return (
    <FlitCard>
      <h2 className={`m-0 text-lg font-semibold ${TINTA_1}`}>{titulo}</h2>
      <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>{linea}</p>
    </FlitCard>
  );
}

/** Esqueleto de ESTA estructura: cabecera de la etapa y dos grupos con filas y su botón. */
export function EsqueletoEtapa({ etiqueta, conCabecera = true }: { etiqueta: string; conCabecera?: boolean }) {
  return (
    <div role="status" aria-busy="true" aria-label={etiqueta} data-kit="esqueleto" className="space-y-4">
      {conCabecera && (
        <div className="card">
          <div className="kit-esqueleto h-6 w-72 max-w-full" />
          <div className="kit-esqueleto mt-3 h-3 w-[34rem] max-w-full opacity-60" />
        </div>
      )}
      {[0, 1].map((i) => (
        <div key={i} className="card space-y-3">
          <div className="flex items-center gap-4">
            <div className="kit-esqueleto h-5 w-5 flex-none rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <div className="kit-esqueleto h-4 w-64 max-w-full" />
              <div className="kit-esqueleto h-3 w-44 max-w-full opacity-60" />
            </div>
          </div>
          {[0, 1, 2].map((j) => <div key={j} className="kit-esqueleto h-11 w-full opacity-60" />)}
          <div className="flex justify-end"><div className="kit-esqueleto h-11 w-64 max-w-full !rounded-full" /></div>
        </div>
      ))}
    </div>
  );
}

/** Días en FLIT, como en «Hoy»: «Día 1» · «Día 2» · «Día 3 · alerta». La palabra va en el texto; la alerta la marca el API. */
export function ChipDias({ dias, alerta }: { dias: number; alerta: boolean }) {
  const c = chipDias(dias, alerta);
  return <StatusChip tone={c.tono}>{c.texto}</StatusChip>;
}

/**
 * El error que el servidor puso bajo un campo (400 `DATOS_INVALIDOS` con `campo`, o un 422 que se pinta bajo uno). Se
 * pinta solo si el diálogo tiene ese campo (`pintado`); si no, va como aviso con el copy genérico, para que nunca se
 * pierda. Y se borra en cuanto el usuario toca ese campo: tras corregirlo, no sigue marcado `aria-invalid`.
 */
export interface ErrorDeCampo { campo: string; texto: string }

export function useErrorDeCampo() {
  const [error, setError] = useState<ErrorDeCampo | null>(null);
  return {
    error,
    /** El texto del servidor para este campo (o para el primero que cumpla el predicado). */
    de: (campo: string | ((c: string) => boolean)) =>
      (error && (typeof campo === 'string' ? error.campo === campo : campo(error.campo)) ? error.texto : undefined),
    poner: setError,
    /** El usuario tocó el campo: su error del servidor se va. */
    quitar: (campo: string | ((c: string) => boolean)) =>
      setError((e) => (e && (typeof campo === 'string' ? e.campo === campo : campo(e.campo)) ? null : e)),
    limpiar: () => setError(null),
  };
}

export interface DocDeLista {
  key: string;
  placa: string;
  tipoDocumento: TipoDocumentoRecogida;
  /** Del catálogo (B1a); null en un DTO sin nombre: se ve la clave. */
  nombreDocumento: string | null;
  tipoTramite: string;
  idFlit: string;
}

/** Lista compacta de documentos dentro de un diálogo (la de «Lo gestiona el cliente» de «Hoy»). */
export function ListaDocs<T extends DocDeLista>({ docs, etiqueta, fin }: { docs: T[]; etiqueta: string; fin?: (d: T) => ReactNode }) {
  return (
    <ul aria-label={etiqueta}
      className="m-0 max-h-[min(30vh,13rem)] list-none overflow-y-auto rounded-[9px] border border-[color:var(--color-border)] p-0">
      {docs.map((d) => (
        <li key={d.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--color-divider)] px-3 py-2 text-sm last:border-b-0">
          <Placa placa={d.placa} />
          {/* min-w: en 375 px el chip baja de línea en lugar de estrujar el texto en una columna. */}
          <span className="min-w-[9rem] flex-1">
            <span className={`block ${TINTA_1}`}>{nombreDocumento(d)}</span>
            <span className={`block text-xs ${TINTA_2}`}>{d.tipoTramite} · Trámite {d.idFlit}</span>
          </span>
          {fin?.(d)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Campo de texto del kit (`flitInp`) con su rótulo, ayuda y error enlazados por `aria-describedby`. El error no lleva
 * `role="alert"`: al intentar confirmar, el foco va al primer campo inválido y el lector lee su descripción. Única
 * fuente del campo de los diálogos de Logística (tramos y libreta de direcciones, Épica #15021 B4-UI): `inputMode="tel"`
 * pinta `type="tel"`, y `autoComplete` es `off` por defecto (datos de terceros, nunca del usuario).
 */
export function Campo({
  label, valor, onCambio, error, ayuda, obligatorio, opcional, placeholder, prefijo, inputMode, disabled, maxLength,
  autoComplete = 'off', className = '', inputRef,
}: {
  label: ReactNode; valor: string; onCambio: (v: string) => void; error?: string; ayuda?: ReactNode;
  obligatorio?: boolean; opcional?: boolean; placeholder?: string; prefijo?: string;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel'; disabled?: boolean; maxLength?: number; autoComplete?: string;
  className?: string; inputRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const describe = [error ? `${id}-error` : '', ayuda ? `${id}-ayuda` : ''].filter(Boolean).join(' ') || undefined;
  const input = (
    <input ref={inputRef} id={id} type={inputMode === 'tel' ? 'tel' : 'text'} autoComplete={autoComplete} inputMode={inputMode}
      maxLength={maxLength} className={`${flitInp}${prefijo ? ' !pl-7' : ''}`} value={valor} placeholder={placeholder}
      disabled={disabled} aria-required={obligatorio || undefined} aria-invalid={error ? true : undefined}
      aria-describedby={describe} onChange={(e) => onCambio(e.target.value)} />
  );
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className={ROTULO}>
        {label}{obligatorio ? ' (obligatorio)' : opcional ? ' (opcional)' : ''}
      </label>
      {prefijo ? (
        <div className="relative">
          <span aria-hidden="true" className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm ${TINTA_2}`}>{prefijo}</span>
          {input}
        </div>
      ) : input}
      {error && <p id={`${id}-error`} className={ERROR_CAMPO}>{error}</p>}
      {ayuda && <p id={`${id}-ayuda`} className={AYUDA_CAMPO}>{ayuda}</p>}
    </div>
  );
}

/** Opción de radio con título y detalle (HTML nativo con tokens: hover sutil y foco del kit). */
export function Opcion({ name, checked, onElegir, titulo, detalle, disabled }: {
  name: string; checked: boolean; onElegir: () => void; titulo: string; detalle?: string; disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id}
      className="flex cursor-pointer items-start gap-2.5 rounded-[9px] border border-transparent px-2 py-1.5 text-sm transition-colors hover:bg-[var(--kit-hover)] has-[:checked]:border-[color:var(--color-border)]">
      <input id={id} type="radio" name={name} checked={checked} disabled={disabled} onChange={onElegir}
        className="flit-focus mt-0.5 h-4 w-4 shrink-0 accent-[var(--kit-azul)]" />
      <span className="min-w-0">
        <span className={`block font-semibold ${TINTA_1}`}>{titulo}</span>
        {detalle && <span className={`block text-xs ${TINTA_2}`}>{detalle}</span>}
      </span>
    </label>
  );
}

/**
 * Casilla nativa con rótulo y ayuda: hover sutil y foco del kit. `error` la marca `aria-invalid` (el foco del diálogo
 * llega a ella) y se lee junto con la ayuda.
 */
export function Casilla({ checked, onCambio, titulo, ayuda, error, disabled }: {
  checked: boolean; onCambio: (v: boolean) => void; titulo: string; ayuda?: ReactNode; error?: string; disabled?: boolean;
}) {
  const id = useId();
  const describe = [error ? `${id}-error` : '', ayuda ? `${id}-ayuda` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="min-w-0">
      <label htmlFor={id}
        className={`flex items-start gap-2.5 rounded-[9px] px-2 py-1.5 text-sm transition-colors ${disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-[var(--kit-hover)]'}`}>
        <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onCambio(e.target.checked)}
          aria-invalid={error ? true : undefined} aria-describedby={describe}
          className="flit-focus mt-0.5 h-4 w-4 shrink-0 accent-[var(--kit-azul)]" />
        <span className="min-w-0">
          <span className={`block font-semibold ${TINTA_1} ${disabled ? 'opacity-60' : ''}`}>{titulo}</span>
          {ayuda && <span id={`${id}-ayuda`} className={`block text-xs ${TINTA_2}`}>{ayuda}</span>}
        </span>
      </label>
      {error && <p id={`${id}-error`} className={`${ERROR_CAMPO} px-2`}>{error}</p>}
    </div>
  );
}

/**
 * Mensajero de una entrega desde FLIT: los de FLITO y los del proveedor de la compañía (R13), en `<optgroup>` nativo y
 * en el orden del servidor, como `ModalDespacharActa`. Al coordinador del proveedor, solo los suyos y sin rótulo.
 */
export function SelectMensajero({ valor, onCambio, mensajeros, agrupar, error, ayuda, disabled, cargando, label = 'Mensajero' }: {
  valor: string; onCambio: (v: string) => void; mensajeros: MensajeroEntregaDto[]; agrupar: boolean;
  error?: string; ayuda?: ReactNode; disabled?: boolean; cargando?: boolean; label?: string;
}) {
  const id = useId();
  const describe = [error ? `${id}-error` : '', ayuda ? `${id}-ayuda` : ''].filter(Boolean).join(' ') || undefined;
  const opcion = (m: MensajeroEntregaDto) => <option key={m.id} value={m.id}>{m.nombre}</option>;
  const proveedores = [...new Map(mensajeros.filter((m) => m.proveedor).map((m) => [m.proveedor?.id, m.proveedor?.nombre])).entries()];
  return (
    <div>
      <label htmlFor={id} className={ROTULO}>{label} (obligatorio)</label>
      <select id={id} className={flitInp} value={cargando ? '' : valor} disabled={disabled || cargando}
        aria-invalid={error ? true : undefined} aria-describedby={describe} onChange={(e) => onCambio(e.target.value)}>
        {cargando ? <option value="">Cargando mensajeros…</option> : <option value="">Elija un mensajero…</option>}
        {!cargando && (agrupar ? (
          <>
            {mensajeros.some((m) => !m.proveedor) && (
              <optgroup label="Mensajeros de FLITO">{mensajeros.filter((m) => !m.proveedor).map(opcion)}</optgroup>
            )}
            {proveedores.map(([pid, nombre]) => (
              <optgroup key={pid} label={`Mensajeros de ${nombre ?? 'el proveedor'}`}>
                {mensajeros.filter((m) => m.proveedor?.id === pid).map(opcion)}
              </optgroup>
            ))}
          </>
        ) : mensajeros.map(opcion))}
      </select>
      {error && <p id={`${id}-error`} className={ERROR_CAMPO}>{error}</p>}
      {ayuda && <p id={`${id}-ayuda`} className={AYUDA_CAMPO}>{ayuda}</p>}
    </div>
  );
}

/**
 * Tras un intento fallido de confirmar, el foco va al primer campo inválido del diálogo (`aria-invalid="true"`, o el
 * contenedor de la firma marcado con `data-invalido`). `intento` es un contador: cada intento vuelve a enfocar.
 */
export function useFocoAlPrimerInvalido(contenedor: RefObject<HTMLElement | null>, intento: number): void {
  useEffect(() => {
    if (!intento) return;
    const el = contenedor.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalido="true"]');
    el?.focus();
  }, [intento, contenedor]);
}
