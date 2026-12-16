// Piezas comunes de la torre de control del cliente (Épica #14682, B2): cifra-botón, tarjeta, estados de bloque,
// barras mínimas y formateo de fechas. Se componen con clases del kit (`card`, `kit-alerta`, `kit-esqueleto`,
// `enlace-btn`) y utilidades Tailwind sobre tokens `--color-*` / `--kit-*` (con su par oscuro), sin HEX sueltos.
import { createContext, useContext, useId, useState, type ReactNode, type Ref } from 'react';
import {
  CATALOGO_ORIGENES_TORRE_CLIENTE,
  type BloqueTorreCliente,
  type CifraTorreCliente,
  type EntidadTorreCliente,
  type PedidoDetalleTorreCliente,
  type RangoFechasTorreCliente,
} from '@operaciones/shared-types';
import InlineAlert from '../flit/InlineAlert';
import { claseBoton } from '../flit/GradientButton';

// ── Formato ──────────────────────────────────────────────────────────────────────────────────────────────

export const fmt = (n: number): string => n.toLocaleString('es-CO');
export const fmtPct = (n: number | null): string => (n === null ? '—' : `${Math.round(n)} %`);

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function partes(iso: string): { a: number; m: number; d: number } {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return { a, m: m - 1, d };
}

/** `2026-12-09` → `9 dic 2026`. */
export function fechaCorta(iso: string): string {
  const { a, m, d } = partes(iso);
  return `${d} ${MESES_CORTOS[m]} ${a}`;
}

/** Rango corto: `1 – 9 dic 2026`, `28 nov – 9 dic 2026` o `1 ene 2025 – 9 dic 2026`. */
export function rangoCorto({ desde, hasta }: RangoFechasTorreCliente): string {
  const a = partes(desde);
  const b = partes(hasta);
  if (a.a !== b.a) return `${fechaCorta(desde)} – ${fechaCorta(hasta)}`;
  if (a.m !== b.m) return `${a.d} ${MESES_CORTOS[a.m]} – ${b.d} ${MESES_CORTOS[b.m]} ${b.a}`;
  return a.d === b.d ? fechaCorta(hasta) : `${a.d} – ${b.d} ${MESES_CORTOS[b.m]} ${b.a}`;
}

/** Rango en prosa: «Del 1 al 9 de diciembre de 2026». */
export function rangoLargo({ desde, hasta }: RangoFechasTorreCliente): string {
  const a = partes(desde);
  const b = partes(hasta);
  if (a.a !== b.a) return `Del ${a.d} de ${MESES[a.m]} de ${a.a} al ${b.d} de ${MESES[b.m]} de ${b.a}`;
  if (a.m !== b.m) return `Del ${a.d} de ${MESES[a.m]} al ${b.d} de ${MESES[b.m]} de ${b.a}`;
  return a.d === b.d ? `El ${b.d} de ${MESES[b.m]} de ${b.a}` : `Del ${a.d} al ${b.d} de ${MESES[b.m]} de ${b.a}`;
}

/** Lunes `YYYY-MM-DD` → `14 – 20 dic` o `28 dic – 3 ene`. */
export function semanaCorta(lunes: string): string {
  const { a, m, d } = partes(lunes);
  const fin = new Date(Date.UTC(a, m, d + 6));
  const mf = fin.getUTCMonth();
  return mf === m ? `${d} – ${fin.getUTCDate()} ${MESES_CORTOS[m]}` : `${d} ${MESES_CORTOS[m]} – ${fin.getUTCDate()} ${MESES_CORTOS[mf]}`;
}

/** Hora de Bogotá de un ISO (`10:42`). */
export function horaBogota(iso: string): string {
  const f = new Date(iso);
  if (Number.isNaN(f.getTime())) return '';
  return new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: false }).format(f);
}

const SUSTANTIVO: Record<EntidadTorreCliente, [string, string]> = {
  tramite: ['trámite', 'trámites'],
  soat: ['SOAT', 'SOAT'],
  impuesto: ['impuesto', 'impuestos'],
  derecho: ['derecho de tránsito', 'derechos de tránsito'],
};

/** «Ver los 12 trámites de Medellín» / «Ver el SOAT de …». */
export function ariaVer(cifra: CifraTorreCliente, contexto: string): string {
  const entidad = cifra.detalle ? CATALOGO_ORIGENES_TORRE_CLIENTE[cifra.detalle.origen].entidad : 'tramite';
  const [uno, varios] = SUSTANTIVO[entidad];
  const lista = cifra.valor === 1 ? `el ${uno}` : `los ${fmt(cifra.valor)} ${varios}`;
  return `Ver ${lista} de ${contexto}`;
}

// ── Apertura del detalle ─────────────────────────────────────────────────────────────────────────────────

export interface AperturaDetalle {
  pedido: PedidoDetalleTorreCliente;
  /** La cifra clicada: el panel la muestra mientras carga y la contrasta con su `total`. */
  valor: number;
  /** Qué fila o corte se tocó («Organismo: Medellín»), para el subtítulo del panel. */
  contexto?: string;
}

export const AbrirDetalleContexto = createContext<(a: AperturaDetalle) => void>(() => undefined);

export const CLASE_CELDA_BTN =
  'inline-flex min-w-[3.5rem] cursor-pointer justify-end rounded-md border-0 bg-transparent px-2 py-1.5 font-semibold tabular-nums '
  + 'text-[color:var(--color-action)] transition-colors hover:bg-[var(--kit-hover)] hover:underline hover:underline-offset-[3px] '
  + 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-action)]';
const CLASE_CELDA_CERO = 'inline-block min-w-[3.5rem] px-2 py-1.5 text-right text-[color:var(--color-text-tertiary)]';

/**
 * Cifra del tablero: `<button>` que abre su detalle cuando `detalle != null`; con 0, un «—» que no es clicable; sin
 * detalle y > 0 («Los demás»), el número como texto.
 */
export function CifraBoton({ cifra, contexto, children, className = '' }: {
  cifra: CifraTorreCliente; contexto: string; children?: ReactNode; className?: string;
}) {
  const abrir = useContext(AbrirDetalleContexto);
  if (cifra.valor === 0) return <span className={`${CLASE_CELDA_CERO} ${className}`} data-cifra-cero=""><span aria-hidden="true">—</span><span className="sr-only">0</span></span>;
  if (!cifra.detalle) return <span className={`${CLASE_CELDA_CERO} text-[color:var(--color-text-secondary)] ${className}`}>{children ?? fmt(cifra.valor)}</span>;
  const pedido = cifra.detalle;
  return (
    <button type="button" className={`${CLASE_CELDA_BTN} ${className}`} aria-label={ariaVer(cifra, contexto)}
      onClick={() => abrir({ pedido, valor: cifra.valor, contexto })}>
      {children ?? fmt(cifra.valor)}
    </button>
  );
}

/** Enlace «Ver cuáles →» de una tarjeta (alerta o KPI). Sin detalle no se pinta. */
export function VerCuales({ cifra, contexto }: { cifra: CifraTorreCliente; contexto: string }) {
  const abrir = useContext(AbrirDetalleContexto);
  if (!cifra.detalle || cifra.valor === 0) return null;
  const pedido = cifra.detalle;
  return (
    <button type="button" className="enlace-btn self-start whitespace-nowrap" aria-label={ariaVer(cifra, contexto)}
      onClick={() => abrir({ pedido, valor: cifra.valor, contexto })}>
      Ver cuáles →
    </button>
  );
}

// ── Contenedores ─────────────────────────────────────────────────────────────────────────────────────────

/** Chip «Hoy»: la cifra no depende del periodo. */
export function ChipHoy() {
  return (
    <span title="Es la situación de hoy: no depende del periodo."
      className="inline-flex items-center whitespace-nowrap rounded-full border border-[var(--color-border)] bg-[var(--color-surface-sunken)] px-2 py-0.5 text-xs font-medium text-[color:var(--color-text-secondary)]">
      Hoy
    </span>
  );
}

/**
 * Título de sección. `id` para `aria-labelledby`; `tituloRef` + `enfocable` para llevar el foco al `h2` desde un atajo
 * (`tabIndex=-1`: enfocable por script, fuera del orden de tabulación).
 */
export function TituloSeccion({ titulo, detalle, id, tituloRef, enfocable = false }: {
  titulo: string; detalle?: string; id?: string; tituloRef?: Ref<HTMLHeadingElement>; enfocable?: boolean;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
      <h2 id={id} ref={tituloRef} tabIndex={enfocable ? -1 : undefined}
        className="m-0 text-xs font-semibold uppercase tracking-[.04em] text-[color:var(--color-text-secondary)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-action)]">{titulo}</h2>
      {detalle && <span className="text-xs text-[color:var(--color-text-tertiary)]">{detalle}</span>}
    </div>
  );
}

/** «¿Cómo se calcula?» plegable, con el patrón `enlace-btn` + `aria-expanded`. */
export function ComoSeCalcula({ definicion }: { definicion: string }) {
  const [abierto, setAbierto] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <button type="button" className="enlace-btn self-start whitespace-nowrap text-left text-xs font-medium text-[color:var(--color-text-secondary)]"
        aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto((v) => !v)}>
        ¿Cómo se calcula? <span aria-hidden="true" className={`transition-transform ${abierto ? 'rotate-180' : ''}`}>▾</span>
      </button>
      <p id={id} hidden={!abierto} className="m-0 text-xs text-[color:var(--color-text-secondary)]">{definicion}</p>
    </div>
  );
}

/** Tarjeta de bloque (`card` del kit) con cabecera: título, frase destacada y un extremo opcional. */
export function Tarjeta({ titulo, frase, extremo, children, className = '' }: {
  titulo: string; frase?: ReactNode; extremo?: ReactNode; children: ReactNode; className?: string;
}) {
  const id = useId();
  return (
    <section className={`card m-0! flex min-w-0 flex-col gap-3 ${className}`} aria-labelledby={id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={id} className="m-0 text-base font-semibold text-[color:var(--color-heading)]">{titulo}</h2>
          {frase && <p className="m-0 mt-0.5 text-xs text-[color:var(--color-text-secondary)]">{frase}</p>}
        </div>
        {extremo}
      </div>
      {children}
    </section>
  );
}

// ── Estados por bloque (RN-11: un bloque con error no tumba los demás) ─────────────────────────────────────

export function ErrorBloque({ motivo, alReintentar }: { motivo: 'tiempo_agotado' | 'no_disponible'; alReintentar: () => void }) {
  return (
    <InlineAlert tono="danger" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={alReintentar}>Reintentar</button>}>
      {motivo === 'tiempo_agotado' ? 'Este bloque tardó demasiado en cargar. Intente de nuevo.' : 'No pudimos cargar este bloque. Intente de nuevo.'}
    </InlineAlert>
  );
}

export function Esqueleto({ alto = 160, etiqueta = 'Cargando' }: { alto?: number; etiqueta?: string }) {
  return <div className="kit-esqueleto w-full" style={{ height: alto }} role="status" aria-busy="true" aria-label={etiqueta} />;
}

export function VacioBloque({ texto = 'Sin datos en el periodo' }: { texto?: string }) {
  return <p className="grafico-vacio m-0">{texto}</p>;
}

/** Pinta un bloque según su sobre: cargando, error con reintento, vacío o lleno. */
export function ContenidoBloque<T>({ bloque, cargando, alReintentar, esVacio, alto, vacio, children }: {
  bloque: BloqueTorreCliente<T> | null | undefined;
  cargando: boolean;
  alReintentar: () => void;
  esVacio: (d: T) => boolean;
  alto?: number;
  vacio?: string;
  children: (d: T) => ReactNode;
}) {
  if (cargando || !bloque) return <Esqueleto alto={alto} />;
  if (bloque.estado === 'error') return <ErrorBloque motivo={bloque.motivo} alReintentar={alReintentar} />;
  if (esVacio(bloque.datos)) return <VacioBloque texto={vacio} />;
  return <>{children(bloque.datos)}</>;
}

// ── Barras mínimas ───────────────────────────────────────────────────────────────────────────────────────

/** Paleta de series del kit, en el orden de la maqueta. */
export const PALETA = ['var(--kit-azul)', 'var(--kit-turquesa)', 'var(--kit-amarillo)', 'var(--kit-naranja)', 'var(--kit-gris)', 'var(--kit-verde)', 'var(--kit-rojo)'];

export function BarraMini({ pct, color = 'var(--kit-azul)', className = '' }: { pct: number; color?: string; className?: string }) {
  return (
    <span className={`block h-1.5 min-w-10 overflow-clip rounded-full bg-[var(--color-surface-sunken)] ${className}`} aria-hidden="true">
      <span className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} />
    </span>
  );
}

export function BarraApilada({ partes: ps, etiqueta }: { partes: { v: number; c: string; t: string }[]; etiqueta?: string }) {
  const total = ps.reduce((a, p) => a + p.v, 0);
  if (total === 0) return null;
  return (
    <div className="flex h-2.5 gap-0.5 overflow-clip rounded-full bg-[var(--color-surface-sunken)]"
      {...(etiqueta ? { role: 'img', 'aria-label': `${etiqueta}: ${ps.map((p) => `${p.t} ${fmt(p.v)}`).join(', ')}` } : { 'aria-hidden': true })}>
      {ps.filter((p) => p.v > 0).map((p) => <span key={p.t} className="block h-full" style={{ width: `${(p.v / total) * 100}%`, background: p.c }} />)}
    </div>
  );
}

export function Leyenda({ items }: { items: { t: string; c: string; cifra?: CifraTorreCliente; contexto?: string }[] }) {
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-x-3 gap-y-1 p-0 text-xs text-[color:var(--color-text-secondary)]">
      {items.map((it) => (
        <li key={it.t} className="inline-flex items-center">
          <i className="mr-1.5 inline-block h-[9px] w-[9px] rounded-[3px]" style={{ background: it.c }} aria-hidden="true" />
          {it.t}
          {it.cifra && <CifraBoton cifra={it.cifra} contexto={it.contexto ?? it.t} className="min-w-0" />}
        </li>
      ))}
    </ul>
  );
}
