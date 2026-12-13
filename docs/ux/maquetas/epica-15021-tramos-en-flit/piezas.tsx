// Piezas compartidas de la maqueta «En camino y En FLIT» (Épica #15021, B3U). DESCARTABLE: no es producto.
// Todo es composición del kit `components/flit/` y de sus tokens: ningún color ni componente nuevo. Los campos, la
// botonera y la lista de documentos calcan los de «Hoy» (maqueta v2 del bloque 1, aprobada).
import { useId, type ReactNode } from 'react';
import Placa from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import { FlitCard, flitInp } from '@/components/flit/flitPageKit';
import { UMBRAL_FLIT, nombreDoc, nombreProveedor, type Doc, type Mensajero } from './mocks';

export const TINTA_1 = 'text-[color:var(--color-text-primary)]';
export const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
export const ROTULO = `mb-1.5 block text-[0.8125rem] font-semibold ${TINTA_1}`;
export const ERROR = 'mb-0 mt-1.5 text-[0.8125rem] font-semibold text-[color:var(--flit-danger-ink)]';
export const AYUDA = `mb-0 mt-1.5 text-xs ${TINTA_2}`;

/** Cabecera de la etapa: qué hay aquí y qué se hace, en una frase (mismo bloque que «Recogidas del…» de «Hoy»). */
export function CabeceraEtapa({ titulo, linea }: { titulo: string; linea: ReactNode }) {
  return (
    <FlitCard>
      <h2 className={`m-0 text-lg font-semibold ${TINTA_1}`}>{titulo}</h2>
      <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>{linea}</p>
    </FlitCard>
  );
}

/** Días en FLIT: «Día 1» · «Día 2» · «Día 3 · alerta» (umbral `dias_alerta_en_flit`). La palabra va en el texto. */
export function ChipDias({ dias }: { dias: number }) {
  if (dias <= 1) return <StatusChip tone="neutral">Día 1</StatusChip>;
  if (dias < UMBRAL_FLIT) return <StatusChip tone="warning">Día {dias}</StatusChip>;
  return <StatusChip tone="danger">Día {dias} · alerta</StatusChip>;
}

/** Dos líneas: la principal y una secundaria en tinta 2. */
export function DosLineas({ arriba, abajo }: { arriba: ReactNode; abajo: ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block">{arriba}</span>
      <span className={`block text-xs ${TINTA_2}`}>{abajo}</span>
    </span>
  );
}

/** Botonera de diálogo: en celular se apila con la primaria arriba (mismo patrón que `MotivoModal`). */
export function Botonera({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

/** Lista compacta de documentos dentro de un diálogo (la de «Lo gestiona el cliente» de «Hoy»). */
export function ListaDocs({ docs, etiqueta, fin }: { docs: Doc[]; etiqueta: string; fin?: (d: Doc) => ReactNode }) {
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
 * Campo de texto del kit (`flitInp`) con su rótulo, ayuda y error enlazados por `aria-describedby`. El error no lleva
 * `role="alert"`: al intentar confirmar, el foco va al primer campo inválido y el lector lee su descripción.
 */
export function Campo({
  label, valor, onCambio, error, ayuda, obligatorio, opcional, placeholder, prefijo, inputMode, disabled, className = '',
}: {
  label: ReactNode; valor: string; onCambio: (v: string) => void; error?: string; ayuda?: ReactNode;
  obligatorio?: boolean; opcional?: boolean; placeholder?: string; prefijo?: string;
  inputMode?: 'text' | 'numeric' | 'tel'; disabled?: boolean; className?: string;
}) {
  const id = useId();
  const describe = [error ? `${id}-error` : '', ayuda ? `${id}-ayuda` : ''].filter(Boolean).join(' ') || undefined;
  const input = (
    <input id={id} type="text" autoComplete="off" inputMode={inputMode} className={`${flitInp}${prefijo ? ' !pl-7' : ''}`}
      value={valor} placeholder={placeholder} disabled={disabled} aria-invalid={error ? true : undefined} aria-describedby={describe}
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

export type ModoDireccion = 'libre' | 'vacia';
export interface CamposDireccion { direccion: string; municipio: string; indicaciones: string; contacto: string; telefono: string }
export const camposDe = (direccion: string | null, municipio: string | null): CamposDireccion =>
  ({ direccion: direccion ?? '', municipio: municipio ?? '', indicaciones: '', contacto: '', telefono: '' });

/**
 * Dirección de entrega hasta el bloque 4: libre o vacía (`{ libre: {…} }` o `null`). Se preselecciona la de la ficha
 * de la compañía (`clients.direccion`); si no tiene, «Sin dirección por ahora». El vacío nunca bloquea (AC6).
 */
export function BloqueDireccion({ modo, onModo, campos, onCampo, intento, deLaFicha, disabled }: {
  modo: ModoDireccion; onModo: (m: ModoDireccion) => void; campos: CamposDireccion;
  onCampo: (k: keyof CamposDireccion, v: string) => void; intento: boolean; deLaFicha: boolean; disabled?: boolean;
}) {
  const id = useId();
  const libre = modo === 'libre';
  return (
    <fieldset className="m-0 mt-4 min-w-0 border-0 p-0">
      <legend className={`${ROTULO} p-0`}>Dirección de entrega</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Opcion name={`${id}-modo`} checked={libre} disabled={disabled} onElegir={() => onModo('libre')} titulo="Escribir la dirección" />
        <Opcion name={`${id}-modo`} checked={!libre} disabled={disabled} onElegir={() => onModo('vacia')} titulo="Sin dirección por ahora" />
      </div>
      {libre ? (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Campo label="Dirección" obligatorio valor={campos.direccion} disabled={disabled} onCambio={(v) => onCampo('direccion', v)}
            error={intento && !campos.direccion.trim() ? 'Escriba la dirección, o elija «Sin dirección por ahora».' : undefined} />
          <Campo label="Municipio" obligatorio valor={campos.municipio} disabled={disabled} onCambio={(v) => onCampo('municipio', v)}
            error={intento && !campos.municipio.trim() ? 'Escriba el municipio.' : undefined} />
          <Campo className="sm:col-span-2" label="Indicaciones" opcional valor={campos.indicaciones} disabled={disabled}
            placeholder="Ej.: recepción del piso 5, preguntar por Contabilidad" onCambio={(v) => onCampo('indicaciones', v)} />
          <Campo label="Contacto" opcional valor={campos.contacto} disabled={disabled} onCambio={(v) => onCampo('contacto', v)} />
          <Campo label="Teléfono del contacto" opcional inputMode="tel" valor={campos.telefono} disabled={disabled} onCambio={(v) => onCampo('telefono', v)} />
          {deLaFicha && (
            <p className={`${AYUDA} !mt-0 sm:col-span-2`}>Tomada de la ficha de la compañía. Si la cambia aquí, vale solo para esta entrega.</p>
          )}
        </div>
      ) : (
        <p className={`mb-0 mt-2 text-sm ${TINTA_2}`}>
          La entrega sale sin dirección: el mensajero confirma con la compañía dónde entregar. No hace falta para seguir.
        </p>
      )}
    </fieldset>
  );
}

/**
 * Mensajero de una entrega desde FLIT: los del proveedor de la compañía y los de FLITO (R13), en `<optgroup>` nativo
 * como en `ModalDespacharActa`. Al coordinador del proveedor, solo los suyos y sin rótulo de pertenencia.
 */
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
            {/* Mismo orden que `ModalDespacharActa` (hoy): primero FLITO, luego el proveedor. */}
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

/** Esqueleto de ESTA estructura: cabecera de la etapa y dos grupos con filas y su botón. */
export function EsqueletoEtapa({ etiqueta }: { etiqueta: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={etiqueta} data-kit="esqueleto" className="space-y-4">
      <div className="card">
        <div className="kit-esqueleto h-6 w-72 max-w-full" />
        <div className="kit-esqueleto mt-3 h-3 w-[34rem] max-w-full opacity-60" />
      </div>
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

/** SOLO EN LA MAQUETA (no se implementa): el recorrido de B3U en tres pasos, para quien aprueba. */
export function QueEstaViendo() {
  return (
    <aside aria-label="Explicación de la maqueta" className="rounded-2xl border-2 border-dashed border-[color:var(--kit-azul)] p-4 sm:p-5">
      <p className="m-0 text-xs font-bold uppercase tracking-wide">Solo en la maqueta · Qué está viendo</p>
      <ol className="mb-0 mt-3 grid list-none gap-3 p-0 md:grid-cols-3">
        <Paso n={1} titulo="Llega a FLIT">
          Lo que un mensajero cerró con destino FLIT aparece en «En camino», por mensajero; lo que llega por correo, aparte. Al tenerlo en la mano, Operaciones confirma con su sesión: nadie dibuja firma.
        </Paso>
        <Paso n={2} titulo="Espera en FLIT">
          Lo recibido pasa a «En FLIT», por compañía, con sus días contados (desde el día 3 hábil, con alerta).
        </Paso>
        <Paso n={3} titulo="Sale hacia el cliente">
          Con un mensajero (tarifa FLIT → cliente; si falta, no bloquea), por paquetería (costo del envío, queda en tránsito) o con un tercero que firma (sin cobro). La dirección puede ir vacía.
        </Paso>
      </ol>
    </aside>
  );
}
