// Piezas compartidas de la maqueta «Direcciones de entrega» (Épica #15021, B4). DESCARTABLE: no es producto.
// Calco de las piezas de B3U (`../epica-15021-tramos-en-flit/piezas.tsx`): todo es composición del kit
// `components/flit/` y de sus tokens, ningún color ni componente nuevo. Se agregan `maxLength` al campo y la casilla.
import { useId, type ReactNode, type Ref } from 'react';
import Placa from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import { FlitCard, flitInp } from '@/components/flit/flitPageKit';
import { UMBRAL_FLIT, nombreDoc, nombreProveedor, type DocEnFlit, type Mensajero } from './mocks';

export const TINTA_1 = 'text-[color:var(--color-text-primary)]';
export const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
export const ROTULO = `mb-1.5 block text-[0.8125rem] font-semibold ${TINTA_1}`;
export const ERROR = 'mb-0 mt-1.5 text-[0.8125rem] font-semibold text-[color:var(--flit-danger-ink)]';
export const AYUDA = `mb-0 mt-1.5 text-xs ${TINTA_2}`;

/** Cabecera de la etapa (B3U). */
export function CabeceraEtapa({ titulo, linea }: { titulo: string; linea: ReactNode }) {
  return (
    <FlitCard>
      <h2 className={`m-0 text-lg font-semibold ${TINTA_1}`}>{titulo}</h2>
      <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>{linea}</p>
    </FlitCard>
  );
}

/** Días en FLIT (B3U). */
export function ChipDias({ dias }: { dias: number }) {
  if (dias <= 1) return <StatusChip tone="neutral">Día 1</StatusChip>;
  if (dias < UMBRAL_FLIT) return <StatusChip tone="warning">Día {dias}</StatusChip>;
  return <StatusChip tone="danger">Día {dias} · alerta</StatusChip>;
}

export function DosLineas({ arriba, abajo }: { arriba: ReactNode; abajo: ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block">{arriba}</span>
      <span className={`block text-xs ${TINTA_2}`}>{abajo}</span>
    </span>
  );
}

/** Botonera de diálogo: en celular se apila con la primaria arriba (mismo patrón que `MotivoModal`). */
export function Botonera({ children, className = 'mt-5' }: { children: ReactNode; className?: string }) {
  return <div className={`${className} flex flex-col-reverse gap-2 sm:flex-row sm:justify-end`}>{children}</div>;
}

/** Lista compacta de documentos dentro de un diálogo (B3U). */
export function ListaDocs({ docs, etiqueta, fin }: { docs: DocEnFlit[]; etiqueta: string; fin?: (d: DocEnFlit) => ReactNode }) {
  return (
    <ul aria-label={etiqueta}
      className="m-0 max-h-[min(30vh,13rem)] list-none overflow-y-auto rounded-[9px] border border-[color:var(--color-border)] p-0">
      {docs.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--color-divider)] px-3 py-2 text-sm last:border-b-0">
          <Placa placa={d.placa} />
          <span className="min-w-0 flex-1">
            <span className={`block ${TINTA_1}`}>{nombreDoc(d.tipo)}</span>
            <span className={`block text-xs ${TINTA_2}`}>{d.tipoTramite} · Trámite {d.tramite}</span>
          </span>
          {fin?.(d)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Campo de texto del kit (`flitInp`) con rótulo, ayuda y error enlazados por `aria-describedby` (B3U). Al intentar
 * guardar, el foco va al primer campo inválido y el lector lee su descripción. `maxLength` = el largo de la columna.
 */
export function Campo({
  label, valor, onCambio, error, ayuda, obligatorio, opcional, placeholder, prefijo, inputMode, disabled, maxLength, className = '', inputRef,
}: {
  label: ReactNode; valor: string; onCambio: (v: string) => void; error?: string; ayuda?: ReactNode;
  obligatorio?: boolean; opcional?: boolean; placeholder?: string; prefijo?: string; inputMode?: 'text' | 'numeric' | 'tel';
  disabled?: boolean; maxLength?: number; className?: string; inputRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const describe = [error ? `${id}-error` : '', ayuda ? `${id}-ayuda` : ''].filter(Boolean).join(' ') || undefined;
  const input = (
    <input ref={inputRef} id={id} type={inputMode === 'tel' ? 'tel' : 'text'} autoComplete="off" inputMode={inputMode}
      className={`${flitInp}${prefijo ? ' !pl-7' : ''}`} value={valor} placeholder={placeholder} disabled={disabled} maxLength={maxLength}
      aria-required={obligatorio || undefined} aria-invalid={error ? true : undefined} aria-describedby={describe}
      onChange={(e) => onCambio(e.target.value)} />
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
      {error && <p id={`${id}-error`} className={ERROR}>{error}</p>}
      {ayuda && <p id={`${id}-ayuda`} className={AYUDA}>{ayuda}</p>}
    </div>
  );
}

/** Opción de radio con título y detalle (HTML nativo con tokens: hover sutil y foco del kit). Calco de B3U. */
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

/** Casilla nativa con rótulo y ayuda, mismo hover y foco que `Opcion`. */
export function Casilla({ checked, onCambio, titulo, ayuda, disabled }: {
  checked: boolean; onCambio: (v: boolean) => void; titulo: string; ayuda?: ReactNode; disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id}
      className={`flex items-start gap-2.5 rounded-[9px] px-2 py-1.5 text-sm transition-colors ${disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-[var(--kit-hover)]'}`}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onCambio(e.target.checked)}
        aria-describedby={ayuda ? `${id}-ayuda` : undefined} className="flit-focus mt-0.5 h-4 w-4 shrink-0 accent-[var(--kit-azul)]" />
      <span className="min-w-0">
        <span className={`block font-semibold ${TINTA_1} ${disabled ? 'opacity-60' : ''}`}>{titulo}</span>
        {ayuda && <span id={`${id}-ayuda`} className={`block text-xs ${TINTA_2}`}>{ayuda}</span>}
      </span>
    </label>
  );
}

/** Mensajero de una entrega desde FLIT (B3U): del proveedor de la compañía y de FLITO, en `<optgroup>` nativo. */
export function SelectMensajero({ valor, onCambio, mensajeros, agrupar, error, ayuda, disabled, label = 'Mensajero' }: {
  valor: string; onCambio: (v: string) => void; mensajeros: Mensajero[]; agrupar: boolean;
  error?: string; ayuda?: ReactNode; disabled?: boolean; label?: string;
}) {
  const id = useId();
  const describe = [error ? `${id}-error` : '', ayuda ? `${id}-ayuda` : ''].filter(Boolean).join(' ') || undefined;
  const opcion = (m: Mensajero) => <option key={m.id} value={m.id}>{m.nombre}</option>;
  const proveedores = [...new Set(mensajeros.filter((m) => m.proveedor).map((m) => m.proveedor as string))];
  return (
    <div>
      <label htmlFor={id} className={ROTULO}>{label} (obligatorio)</label>
      <select id={id} className={flitInp} value={valor} disabled={disabled} aria-invalid={error ? true : undefined}
        aria-describedby={describe} onChange={(e) => onCambio(e.target.value)}>
        <option value="">Elija un mensajero…</option>
        {agrupar ? (
          <>
            {mensajeros.some((m) => !m.proveedor) && (
              <optgroup label="Mensajeros de FLITO">{mensajeros.filter((m) => !m.proveedor).map(opcion)}</optgroup>
            )}
            {proveedores.map((p) => (
              <optgroup key={p} label={`Mensajeros de ${nombreProveedor(p)}`}>{mensajeros.filter((m) => m.proveedor === p).map(opcion)}</optgroup>
            ))}
          </>
        ) : mensajeros.map(opcion)}
      </select>
      {error && <p id={`${id}-error`} className={ERROR}>{error}</p>}
      {ayuda && <p id={`${id}-ayuda`} className={AYUDA}>{ayuda}</p>}
    </div>
  );
}

function Paso({ n, titulo, children }: { n: number; titulo: string; children: string }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-dashed border-[color:var(--kit-azul)] text-sm font-bold">
        {n}
      </span>
      <span className="min-w-0">
        <span className="block font-semibold">{titulo}</span>
        <span className={`block text-sm ${TINTA_2}`}>{children}</span>
      </span>
    </li>
  );
}

/** SOLO EN LA MAQUETA (no se implementa): B4 en tres pasos, para quien aprueba. */
export function QueEstaViendo() {
  return (
    <aside aria-label="Explicación de la maqueta" className="rounded-2xl border-2 border-dashed border-[color:var(--kit-azul)] p-4 sm:p-5">
      <p className="m-0 text-xs font-bold uppercase tracking-wide">Solo en la maqueta · Qué está viendo</p>
      <ol className="mb-0 mt-3 grid list-none gap-3 p-0 md:grid-cols-3">
        <Paso n={1} titulo="Se guardan en la compañía">
          Cada compañía tiene sus direcciones de entrega, con un alias que no se repite y una predeterminada. Máximo 50. No se borran: se desactivan.
        </Paso>
        <Paso n={2} titulo="Se eligen al programar">
          En «Programar entrega» y en la paquetería viene elegida la predeterminada. Se puede escribir otra (y guardarla) o seguir sin dirección: nunca bloquea.
        </Paso>
        <Paso n={3} titulo="Viajan copiadas al acta">
          El mensajero ve la dirección completa, con indicaciones, «Abrir en mapas» y el contacto. Editar la libreta no cambia lo que ya salió.
        </Paso>
      </ol>
    </aside>
  );
}
