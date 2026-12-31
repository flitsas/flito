// SOLO MAQUETA (Épica #15202): piezas comunes. Todo compone el kit real de `components/flit/`.
import { useId, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import StatusChip, { type ChipTone } from '@/components/flit/StatusChip';
import { EtiquetaEstado } from '@/components/flit/Bloques';
import { registrarEstados } from '@/components/flit/kit/tonos';
import { Icono, type NombreIcono } from '@/components/flit/kit/Icono';
import InlineAlert from '@/components/flit/InlineAlert';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import { FlitEmpty, flitInp } from '@/components/flit/flitPageKit';
import { claseBoton } from '@/components/flit/GradientButton';
import { Link } from 'react-router-dom';
import type { Estado, Prioridad, Ticket, TipoAns } from './datos';

export const R = '/flito/soporte';

registrarEstados({
  nuevo: { tono: 'info', glifo: 'asterisco' }, gestion: { tono: 'tinta', glifo: 'avance' },
  espera: { tono: 'neutro', glifo: 'pausa' }, resuelto: { tono: 'ok', glifo: 'check' },
});
export const NOMBRE_ESTADO: Record<Estado, string> = { nuevo: 'Nuevo', gestion: 'En gestión', espera: 'En espera', resuelto: 'Resuelto' };
export const ChipEstado = ({ e }: { e: Estado }) => <EtiquetaEstado estado={e}>{NOMBRE_ESTADO[e]}</EtiquetaEstado>;

const TONO_ANS: Record<TipoAns, ChipTone> = { vencido: 'danger', por_vencer: 'warning', a_tiempo: 'neutral', pausa: 'draft', cumplido: 'success' };
export const ChipAns = ({ t }: { t: Pick<Ticket, 'ans' | 'ansTexto'> }) => <StatusChip tone={TONO_ANS[t.ans]}>{t.ansTexto}</StatusChip>;

export const TextoPrioridad = ({ p }: { p: Prioridad }) => (
  <span className={`inline-flex items-center gap-1.5 text-sm ${p === 'Alta' ? 'font-semibold' : ''}`}>
    <Icono nombre={p === 'Alta' ? 'arriba' : p === 'Baja' ? 'abajo' : 'menos'} size={14} />{p}
  </span>
);
export const tenue = 'text-[color:var(--color-text-tertiary)]';
export const area = `${flitInp} min-h-28 resize-y`;

/** Rótulo + control con `htmlFor`. `ayuda` va enlazada con `aria-describedby`; `error` usa el rojo del kit. */
export function Campo({ rotulo, ayuda, error, opcional, children }: {
  rotulo: string; ayuda?: ReactNode; error?: string; opcional?: boolean;
  children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[0.8125rem] font-semibold">{rotulo}{opcional && <span className={`font-normal ${tenue}`}> (opcional)</span>}</label>
      {children({ id, 'aria-describedby': ayuda || error ? `${id}-a` : undefined, 'aria-invalid': error ? true : undefined })}
      {(ayuda || error) && <p id={`${id}-a`} className={`m-0 mt-1.5 text-[0.8125rem] ${error ? 'text-[color:var(--kit-rojo-texto)]' : tenue}`}>{error ?? ayuda}</p>}
    </div>
  );
}
export function Selector({ rotulo, opciones, valor, onCambio, opcional, ayuda }: { rotulo: string; opciones: string[]; valor?: string; onCambio?: (v: string) => void; opcional?: boolean; ayuda?: string }) {
  return (
    <Campo rotulo={rotulo} opcional={opcional} ayuda={ayuda}>
      {(p) => <select {...p} className={flitInp} value={valor} defaultValue={valor === undefined ? '' : undefined} onChange={(e) => onCambio?.(e.target.value)}>
        {opciones.map((o) => <option key={o} value={o === 'Elegir…' ? '' : o}>{o}</option>)}
      </select>}
    </Campo>
  );
}
/** Opción de radio en tarjeta: título + qué pasa si la eliges. */
export function OpcionRadio({ nombre, marcada, onElegir, titulo, detalle, extra }: { nombre: string; marcada: boolean; onElegir: () => void; titulo: ReactNode; detalle?: ReactNode; extra?: ReactNode }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-[9px] border px-3.5 py-2.5 transition-colors hover:bg-[var(--kit-hover)] ${marcada ? 'border-[color:var(--kit-azul)] bg-[var(--kit-hover)]' : 'border-[color:var(--color-border)]'}`}>
      <input type="radio" name={nombre} checked={marcada} onChange={onElegir} className="mt-1 h-4 w-4 accent-[var(--kit-azul)]" />
      <span className="min-w-0 flex-1"><strong className="block text-sm font-semibold">{titulo}</strong>{detalle && <span className={`block text-[0.8125rem] ${tenue}`}>{detalle}</span>}</span>
      {extra}
    </label>
  );
}
export function Tarjeta({ titulo, icono, accion, children, id }: { titulo: string; icono?: NombreIcono; accion?: ReactNode; children: ReactNode; id?: string }) {
  const h = useId();
  return (
    <section className="card !mt-0" aria-labelledby={h} id={id}>
      <div className="card__cabeza !mb-3"><h2 id={h} className="m-0 flex items-center gap-2 text-base font-semibold">{icono && <Icono nombre={icono} size={18} className="text-[color:var(--color-action)]" />}{titulo}</h2>{accion}</div>
      {children}
    </section>
  );
}
export const Pie = ({ children }: { children: ReactNode }) => <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">{children}</div>;

export type EstadoVistaM = 'lleno' | 'cargando' | 'error' | 'vacio' | 'vacio-filtro';
export function useVista(): EstadoVistaM { return (useSearchParams()[0].get('estado') as EstadoVistaM) ?? 'lleno'; }
/** Los estados que no son «lleno», con el patrón de la bandeja de Envío de soportes. */
export function Estados({ vista, cosa, vacio, vacioFiltro, children }: { vista: EstadoVistaM; cosa: string; vacio: ReactNode; vacioFiltro?: ReactNode; children: ReactNode }) {
  const navigate = useNavigate(); const { pathname } = useLocation();
  if (vista === 'cargando') return <div role="status" aria-label={`Cargando ${cosa}`} data-kit="esqueleto" className="flex flex-col gap-2">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="kit-esqueleto h-14 w-full" />)}</div>;
  if (vista === 'error') return (
    <InlineAlert tono="danger" titulo={`No pudimos cargar ${cosa}.`} accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => navigate(pathname)}>Reintentar</button>}>
      <p className="m-0">Revisa tu conexión y vuelve a intentarlo.</p>
    </InlineAlert>
  );
  if (vista === 'vacio') return <FlitEmpty>{vacio}</FlitEmpty>;
  if (vista === 'vacio-filtro') return <FlitEmpty>{vacioFiltro ?? vacio}</FlitEmpty>;
  return <>{children}</>;
}

/** Cabecera del módulo con sus cuatro pestañas. */
export function Modulo({ children, onCrear }: { children: ReactNode; onCrear: () => void }) {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
      <PageHeaderCard title="Soporte" icono="log-qx" miga={[]}
        subtitle="Los tickets de todos los sistemas, en un solo lugar. Primero ves los que nadie ha tomado."
        actions={<><Link to={`${R}/configuracion/ans`} className={claseBoton('secondary')}>Configuración</Link><button type="button" className={claseBoton()} onClick={onCrear}>Crear ticket</button></>} />
      <Pestanas etiqueta="Secciones de Soporte" pestanas={[
        { id: 't', etiqueta: 'Tickets', to: R }, { id: 'i', etiqueta: 'Incidentes', to: `${R}/incidentes`, cuenta: 3, nombre: 'Incidentes, 3 abiertos' },
        { id: 'p', etiqueta: 'Personas', to: `${R}/personas` }, { id: 'b', etiqueta: 'Tablero', to: `${R}/tablero` },
      ]} />
      {children}
    </div>
  );
}
