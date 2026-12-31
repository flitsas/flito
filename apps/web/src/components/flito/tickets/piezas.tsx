// Piezas comunes de los tickets de soporte (Épica #15202). Todo compone el kit de `components/flit/`.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { TicketEstado, TicketPrioridadDto } from '@operaciones/shared-types';
import { EtiquetaEstado } from '../../flit/Bloques';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { flitInp } from '../../flit/flitPageKit';
import { Icono, type NombreIcono } from '../../flit/kit/Icono';
import { NOMBRE_ESTADO, claveEstado, iconoPrioridad, nombrePrioridad } from './ticketsUi';

export const tenue = 'text-[color:var(--color-text-tertiary)]';
export const areaTexto = `${flitInp} min-h-28 resize-y`;

export const ChipEstado = ({ estado }: { estado: TicketEstado }) => (
  <EtiquetaEstado estado={claveEstado(estado)}>{NOMBRE_ESTADO[estado]}</EtiquetaEstado>
);

export const TextoPrioridad = ({ codigo, prioridades }: { codigo: string; prioridades: readonly TicketPrioridadDto[] }) => (
  <span className={`inline-flex items-center gap-1.5 text-sm ${codigo === 'alta' ? 'font-semibold' : ''}`}>
    <Icono nombre={iconoPrioridad(codigo)} size={14} />{nombrePrioridad(codigo, prioridades)}
  </span>
);

interface PropsControl { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }
/** Rótulo + control con `htmlFor`; la ayuda y el error van enlazados con `aria-describedby`. */
export function Campo({ rotulo, ayuda, error, opcional, children }: {
  rotulo: string; ayuda?: ReactNode; error?: string; opcional?: boolean; children: (p: PropsControl) => ReactNode;
}) {
  const id = useId();
  const pie = error ?? ayuda;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-[0.8125rem] font-semibold">
        {rotulo}{opcional && <span className={`font-normal ${tenue}`}> (opcional)</span>}
      </label>
      {children({ id, 'aria-describedby': pie ? `${id}-a` : undefined, 'aria-invalid': error ? true : undefined })}
      {pie && <p id={`${id}-a`} className={`m-0 mt-1.5 text-[0.8125rem] ${error ? 'text-[color:var(--kit-rojo-texto)]' : tenue}`}>{pie}</p>}
    </div>
  );
}

export interface Opcion { valor: string; texto: string }
/** `vacia`: el texto de la opción sin valor («Elegir…», «Según el módulo»). */
export function Selector({ rotulo, opciones, valor, onCambio, vacia, opcional, ayuda, error, deshabilitado }: {
  rotulo: string; opciones: readonly Opcion[]; valor: string; onCambio: (v: string) => void; vacia?: string; opcional?: boolean;
  ayuda?: ReactNode; error?: string; deshabilitado?: boolean;
}) {
  return (
    <Campo rotulo={rotulo} opcional={opcional} ayuda={ayuda} error={error}>
      {(p) => (
        <select {...p} className={flitInp} value={valor} disabled={deshabilitado} onChange={(e) => onCambio(e.target.value)}>
          {vacia !== undefined && <option value="">{vacia}</option>}
          {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
        </select>
      )}
    </Campo>
  );
}

export function Tarjeta({ titulo, icono, accion, children }: { titulo: string; icono: NombreIcono; accion?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="card !mt-0" aria-labelledby={id}>
      <div className="card__cabeza !mb-3">
        <h2 id={id} className="m-0 flex items-center gap-2 text-base font-semibold">
          <Icono nombre={icono} size={18} className="text-[color:var(--color-action)]" />{titulo}
        </h2>
        {accion}
      </div>
      {children}
    </section>
  );
}

/** Pie de un modal: en teléfono, apilado y con la acción principal arriba. */
export const Pie = ({ children }: { children: ReactNode }) => (
  <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">{children}</div>
);

export function ErrorDeCarga({ titulo, onReintentar }: { titulo: string; onReintentar: () => void }) {
  return (
    <InlineAlert tono="danger" titulo={titulo}
      accion={<GradientButton variant="secondary" size="sm" onClick={onReintentar}>Reintentar</GradientButton>}>
      <p className="m-0">Revisa tu conexión y vuelve a intentarlo.</p>
    </InlineAlert>
  );
}

export function Esqueleto({ etiqueta, filas, alto = 'h-14' }: { etiqueta: string; filas: number; alto?: string }) {
  return (
    <div role="status" aria-label={etiqueta} data-kit="esqueleto" className="flex flex-col gap-2">
      {Array.from({ length: filas }, (_, i) => <div key={i} className={`kit-esqueleto w-full ${alto}`} />)}
    </div>
  );
}

/** Un aviso que aparece arriba mientras la persona está abajo, en el botón: se trae a la vista. */
export function ALaVista({ children }: { children: ReactNode }) {
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => { caja.current?.scrollIntoView({ block: 'center' }); }, []);
  return <div ref={caja}>{children}</div>;
}

/** Otra persona cambió el ticket mientras se editaba (409): los datos ya son los nuevos y lo escrito sigue ahí. */
export function AvisoCambio({ quien, resuelto = false, enPagina = false }: {
  quien: string; resuelto?: boolean;
  /** Fuera de un modal no hay nada a medio escribir que conservar. */
  enPagina?: boolean;
}) {
  return (
    <ALaVista><InlineAlert tono="warn" titulo={`${quien} cambió este ticket mientras lo tenías abierto.`}>
      <p className="m-0">
        {enPagina ? 'Ya ves los datos nuevos. Revísalos antes de seguir.' : resuelto
          ? 'Ahora está resuelto: reábrelo si necesitas seguir. Lo que escribiste sigue aquí, por si quieres copiarlo.'
          : 'Ya ves los datos nuevos. Lo que escribiste sigue aquí: revísalo y vuelve a guardar.'}
      </p>
    </InlineAlert></ALaVista>
  );
}

/** Cerrar un modal con algo escrito pide confirmación, con un modal del kit. `confirmacion` se pinta junto al modal. */
export function useCierreConTexto(hayTexto: boolean, onCerrar: () => void, titulo = '¿Salir sin guardar?'): {
  cerrar: () => void; confirmacion: ReactNode;
} {
  const [pide, setPide] = useState(false);
  return {
    cerrar: () => { if (hayTexto) setPide(true); else onCerrar(); },
    confirmacion: pide && (
      <FlitModal title={titulo} icono="alerta" onClose={() => setPide(false)}>
        <p className="m-0 text-center text-sm">Se pierde lo que escribiste.</p>
        <Pie>
          <GradientButton variant="secondary" onClick={onCerrar}>{titulo.replace(/[¿?]/g, '')}</GradientButton>
          <GradientButton onClick={() => setPide(false)}>Seguir escribiendo</GradientButton>
        </Pie>
      </FlitModal>
    ),
  };
}
