// Maqueta DESCARTABLE v4 de «Cliente 360» (Épica #14911, PR a). No es código de producto.
// Vista interna de Operaciones (rol admin) dentro del shell REAL y con piezas REALES: PageHeaderCard, FlitField,
// FlitComboboxBuscable, FiltroSegmentado, StatusChip, Vacio, y de la torre del cliente BloqueAlertas (las 7
// alertas), PeriodoTorreCliente, Tarjeta/TituloSeccion/ErrorBloque/Esqueleto/VacioBloque/CifraBoton/VerCuales/
// ComoSeCalcula y PanelDetalle. Lo que jiwoon nombrará como componentes de página (SelectorClientes,
// CabeceraCliente, LineaDeVida, ProductosYRitmo, DondeOpera, QuienRadica, SuDia) aquí son funciones locales.
// Fuera (Revisión v4): «Lo que vería el cliente» (épica #14682), Flota, alertas propias de la cuenta, importes.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AlertaTorreCliente, BloqueTorreCliente, RangoFechasTorreCliente } from '@operaciones/shared-types';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import { FlitCard, FlitField } from '@/components/flit/flitPageKit';
import FlitComboboxBuscable, { type OpcionBuscable } from '@/components/flit/FlitComboboxBuscable';
import FiltroSegmentado from '@/components/flit/FiltroSegmentado';
import StatusChip, { type ChipTone } from '@/components/flit/StatusChip';
import { Vacio } from '@/components/flit/Cargador';
import { claseBoton } from '@/components/flit/GradientButton';
import BloqueAlertas from '@/components/torre-cliente/BloqueAlertas';
import PanelDetalle from '@/components/torre-cliente/PanelDetalle';
import { PeriodoTorreCliente, atajosTorre } from '@/components/torre-cliente/PeriodoTorreCliente';
import {
  AbrirDetalleContexto, ChipHoy, CifraBoton, ComoSeCalcula, ErrorBloque, Esqueleto, Tarjeta, TituloSeccion, VacioBloque, VerCuales,
  fmt, horaBogota, rangoLargo, type AperturaDetalle,
} from '@/components/torre-cliente/piezas';
import {
  CLIENTES, ETAPAS, GENERADO_EN, HOY, RANGO_INICIAL, alertasCon, clientePorId, conteoAlertas, diasDe, ordenarPorAlertas,
  periodoDe, resumenAlertas, saludDe, ultimaCifra, type ClienteFicha, type Periodo, type Salud,
} from './mocks';

export type Vista =
  | 'lleno' | 'hija' | 'al-dia' | 'independiente-vacio' | 'combobox' | 'cargando' | 'error-seccion'
  | 'error-lista' | 'sin-clientes' | 'sin-cliente' | 'no-encontrado';

// ── Utilidades ────────────────────────────────────────────────────────────────────────────────────────

/** Ancho real del contenedor (la tira decide cuántas tarjetas caben; los SVG se dibujan a ese ancho). */
function useAncho<T extends HTMLElement>(): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [ancho, setAncho] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setAncho(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setAncho(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, ancho];
}

const COLOR_SALUD: Record<Salud, string> = { ok: 'var(--color-success)', atencion: 'var(--color-warning)', critico: 'var(--color-danger)' };
const TEXTO_SALUD: Record<Salud, string> = { ok: 'Al día', atencion: 'Requiere atención', critico: 'Con alertas críticas' };
const TONO_SALUD: Record<Salud, ChipTone> = { ok: 'success', atencion: 'warning', critico: 'danger' };
const FOCO = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-action)]';

/** Punto de salud. Siempre va con texto (visible o para lector): el color no basta (WCAG 1.4.1). */
function Punto({ salud, className = '' }: { salud: Salud; className?: string }) {
  return <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${className}`} style={{ background: COLOR_SALUD[salud] }} />;
}

/** Periodo anterior de igual duración (RN-TOR-K1), para la frase de comparación de `PeriodoTorreCliente`. */
function periodoAnterior(r: RangoFechasTorreCliente): RangoFechasTorreCliente {
  const d = diasDe(r);
  const desde = new Date(`${r.desde}T00:00:00Z`);
  const hasta = new Date(desde.getTime() - 86_400_000);
  const ini = new Date(hasta.getTime() - (d - 1) * 86_400_000);
  return { desde: ini.toISOString().slice(0, 10), hasta: hasta.toISOString().slice(0, 10) };
}

// ── 1. Selector: tira ordenada por alertas + combobox con el resto ────────────────────────────────────

/** Ancho mínimo de una tarjeta: 172 px; bajo 640 px, 150 (caben dos en un móvil de 375). */
const anchoTarjeta = (w: number) => (w < 640 ? 150 : 172);
const HUECO = 10;

function TarjetaCliente({ c, activo, onElegir }: { c: ClienteFicha; activo: boolean; onElegir: () => void }) {
  const salud = saludDe(c);
  return (
    <button type="button" aria-pressed={activo} onClick={onElegir}
      className={[
        'relative flex min-h-11 min-w-0 cursor-pointer flex-col items-start gap-1 rounded-[9px] px-3.5 py-3 text-left transition-colors',
        'bg-[var(--color-surface-elevated)] text-[color:var(--color-text-primary)] hover:bg-[var(--kit-hover)]', FOCO,
        activo
          ? 'border-2 border-[color:var(--kit-azul)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--kit-azul)_22%,transparent)]'
          : 'border border-[color:var(--color-border)]',
      ].join(' ')}>
      <span className="flex w-full min-w-0 items-center gap-1.5 text-sm font-semibold">
        <Punto salud={salud} />
        <span className="truncate" title={c.nombre}>{c.nombre}</span>
        <span className="sr-only">, {TEXTO_SALUD[salud].toLowerCase()}:</span>
      </span>
      <span className="text-sm font-semibold tabular-nums">{resumenAlertas(c)}</span>
      <span className="text-xs text-[color:var(--color-text-secondary)]">
        {c.enCursoHoy ? `${fmt(c.enCursoHoy)} en curso hoy` : 'Sin trámites en curso'}
      </span>
    </button>
  );
}

function SelectorClientes({ elegido, onElegir, estado, alReintentar, comboAbierto }: {
  elegido: string | null; onElegir: (id: string) => void; estado: 'ok' | 'cargando' | 'error' | 'vacio';
  alReintentar: () => void; comboAbierto: boolean;
}) {
  const [ref, W] = useAncho<HTMLDivElement>();
  const [abierto, setAbierto] = useState(comboAbierto);
  const [texto, setTexto] = useState('');
  // Las hijas no ocupan la tira: sus alertas ya cuentan en el padre (concesión). Sí están en el combobox.
  const principales = useMemo(() => ordenarPorAlertas(CLIENTES.filter((c) => !c.padre)), []);
  const todos = useMemo(() => ordenarPorAlertas(CLIENTES), []);
  const caben = W > 0 ? Math.max(1, Math.floor((W + HUECO) / (anchoTarjeta(W) + HUECO))) : 0;
  const visibles = principales.slice(0, caben);
  const resto = todos.filter((c) => !visibles.includes(c));
  const enCombo = resto.find((c) => c.id === elegido) ?? null;
  const t = texto.trim().toLocaleLowerCase('es');
  const opciones: OpcionBuscable[] = resto
    .filter((c) => !t || c.nombre.toLocaleLowerCase('es').includes(t))
    .map((c) => {
      const s = saludDe(c);
      const padre = c.padre ? clientePorId(c.padre) : null;
      return {
        id: c.id, principal: c.nombre, secundario: resumenAlertas(c),
        detalle: padre ? `Hija de ${padre.nombre}` : c.enCursoHoy ? `${fmt(c.enCursoHoy)} en curso hoy` : 'Sin trámites en curso',
        chip: { texto: TEXTO_SALUD[s], tone: TONO_SALUD[s] },
      };
    });

  return (
    <section aria-labelledby="c360-clientes" className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="c360-clientes" className="m-0 text-xs font-semibold uppercase tracking-[.04em] text-[color:var(--color-text-secondary)]">Clientes</h2>
        {estado === 'ok' && <span className="text-xs text-[color:var(--color-text-tertiary)]">Ordenados por sus alertas de hoy · {fmt(todos.length)} clientes</span>}
      </div>
      <div ref={ref} className="min-w-0">
        {estado === 'cargando' ? (
          <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${Math.max(caben, 1)}, minmax(0, 1fr))` }} role="status" aria-busy="true" aria-label="Cargando los clientes">
            {Array.from({ length: Math.max(caben, 1) }, (_, i) => <div key={i} className="kit-esqueleto h-[92px]" />)}
          </div>
        ) : estado === 'error' ? (
          <ErrorBloque motivo="no_disponible" alReintentar={alReintentar} />
        ) : estado === 'vacio' ? (
          <FlitCard className="m-0!">
            <Vacio icono="empresas" texto="Todavía no hay clientes activos."
              detalle="Los clientes aparecen aquí cuando se crean en Clientes y tienen trámites en FLITO." />
          </FlitCard>
        ) : caben > 0 && (
          <div role="group" aria-label="Clientes con más alertas" className="grid gap-2.5"
            style={{ gridTemplateColumns: `repeat(${caben}, minmax(0, 1fr))` }}>
            {visibles.map((c) => <TarjetaCliente key={c.id} c={c} activo={c.id === elegido} onElegir={() => onElegir(c.id)} />)}
          </div>
        )}
      </div>
      {estado === 'ok' && resto.length > 0 && (
        <div className="w-full sm:max-w-md">
          <FlitField label={`Más clientes (${resto.length})`} inputId="c360-mas-clientes">
            <FlitComboboxBuscable
              id="c360-mas-clientes"
              etiquetaSeleccion={enCombo ? `${enCombo.nombre} · ${resumenAlertas(enCombo)}` : null}
              placeholder="Elija otro cliente…"
              seleccionadoId={enCombo?.id ?? null}
              onElegir={(id) => { onElegir(id); setAbierto(false); setTexto(''); }}
              abierto={abierto}
              onAbiertoChange={setAbierto}
              texto={texto}
              onTextoChange={setTexto}
              estado="lista"
              opciones={opciones}
              truncado={false}
              onReintentar={() => undefined}
              placeholderBusqueda="Nombre del cliente"
              ariaLabelBusqueda="Buscar cliente por nombre"
              ariaLabelLista="Clientes ordenados por alertas"
              copy={{
                pista: 'Escriba el nombre del cliente.',
                cargando: 'Buscando clientes…',
                error: 'No pudimos cargar la lista de clientes.',
                truncado: 'Hay más clientes que coinciden. Escriba más del nombre.',
                anuncio: (n) => (n === 1 ? '1 cliente' : `${n} clientes`),
                sinResultados: <p>Ningún cliente coincide con «{texto}». Revise el nombre.</p>,
              }}
            />
          </FlitField>
        </div>
      )}
    </section>
  );
}

// ── 2. Cabecera de la ficha (salud calculada + concesión) ─────────────────────────────────────────────

type Alcance = 'concesion' | 'propia';

function CabeceraCliente({ c, alcance, onAlcance, onElegir }: {
  c: ClienteFicha; alcance: Alcance; onAlcance: (a: Alcance) => void; onElegir: (id: string) => void;
}) {
  const salud = saludDe(c);
  const { criticas, atencion } = conteoAlertas(c);
  const hijas = (c.hijas ?? []).map(clientePorId).filter((x): x is ClienteFicha => !!x);
  const padre = c.padre ? clientePorId(c.padre) : null;
  return (
    <section aria-labelledby="c360-nombre" className="card m-0! flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id="c360-nombre" className="m-0 text-2xl font-semibold text-[color:var(--color-heading)]">{c.nombre}</h2>
            <span title={criticas || atencion ? `Calculado con sus alertas de hoy: ${resumenAlertas(c)}.` : 'Ninguna de sus alertas pasa su límite hoy.'}>
              <StatusChip tone={TONO_SALUD[salud]}>{TEXTO_SALUD[salud]}</StatusChip>
            </span>
          </div>
          <ul aria-label="Modelo de operación" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {c.etiquetas.map((t) => (
              <li key={t} className="rounded-full bg-[var(--color-accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[color:var(--color-text-primary)]">{t}</li>
            ))}
          </ul>
        </div>
        <p className="m-0 max-w-[52ch] text-sm text-[color:var(--color-text-secondary)]">{c.modelo}</p>
      </div>
      {hijas.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[color:var(--color-divider)] pt-3">
          <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
            Concesión · incluye {hijas.length} {hijas.length === 1 ? 'compañía hija' : 'compañías hijas'}:{' '}
            {hijas.map((h, i) => (
              <span key={h.id}>
                {i > 0 && ' · '}
                <button type="button" className="enlace-btn" onClick={() => onElegir(h.id)}>{h.nombre}</button>
              </span>
            ))}
          </p>
          <FiltroSegmentado<Alcance> ariaLabel="Alcance de la ficha" rotulo="Alcance" valor={alcance} onCambio={onAlcance}
            opciones={[{ valor: 'concesion', etiqueta: `Toda la concesión (${hijas.length + 1})` }, { valor: 'propia', etiqueta: `Solo ${c.nombre}` }]} />
        </div>
      )}
      {padre && (
        <p className="m-0 border-t border-[color:var(--color-divider)] pt-3 text-sm text-[color:var(--color-text-secondary)]">
          Pertenece a la concesión de{' '}
          <button type="button" className="enlace-btn" onClick={() => onElegir(padre.id)}>{padre.nombre}</button>.
        </p>
      )}
    </section>
  );
}

// ── 3. Operación del periodo ──────────────────────────────────────────────────────────────────────────

function LineaDeVida({ p, rango, onVerAnio }: { p: Periodo; rango: RangoFechasTorreCliente; onVerAnio: (() => void) | null }) {
  const m = Math.max(1, ...p.etapas.map((e) => e.valor));
  const sinFlujo = p.etapas.every((e) => e.valor === 0);
  return (
    <Tarjeta titulo="Línea de vida del trámite"
      frase={p.creados.valor ? <>De los <CifraBoton cifra={p.creados} contexto="Trámites creados en el periodo" /> trámites creados en el periodo, dónde están hoy.</> : rangoLargo(rango)}>
      {sinFlujo ? (
        <div className="flex flex-col items-start gap-2">
          <VacioBloque texto={p.creados.valor
            ? 'Ninguno de los trámites creados en el periodo sigue en el flujo ni está aprobado.'
            : 'Este cliente no tiene trámites creados en el periodo.'} />
          {onVerAnio && <button type="button" className={claseBoton('secondary', 'sm')} onClick={onVerAnio}>Ver este año</button>}
        </div>
      ) : (
        <>
          <ol aria-label="Trámites creados en el periodo según su estado de hoy" className="m-0 grid list-none grid-cols-5 gap-1.5 p-0 sm:gap-3">
            {p.etapas.map((e, i) => {
              const ultima = i === ETAPAS.length - 1;
              return (
                <li key={ETAPAS[i][0]} className="flex min-w-0 flex-col items-center gap-1.5">
                  <span className="text-lg font-bold tabular-nums sm:text-xl"><CifraBoton cifra={e} contexto={`Estado: ${ETAPAS[i][1]}`} /></span>
                  <span aria-hidden="true" className="flex h-[120px] w-full items-center">
                    <span className="block w-full rounded-lg" style={{
                      height: Math.max(6, (e.valor / m) * 120),
                      background: ultima ? 'var(--kit-azul-relleno)' : 'color-mix(in srgb, var(--kit-azul) 42%, var(--color-surface-elevated))',
                    }} />
                  </span>
                  <span className="text-center text-xs text-[color:var(--color-text-secondary)]">{ETAPAS[i][1]}</span>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
            <span>Rechazados por el organismo: <strong className="font-semibold text-[color:var(--color-text-primary)]"><CifraBoton cifra={p.rechazados} contexto="Trámites rechazados" /></strong></span>
            <span>Los anulados y abortados no se muestran. Toque una cifra para ver cuáles.</span>
          </div>
        </>
      )}
    </Tarjeta>
  );
}

function GraficoSerie({ p }: { p: Periodo }) {
  const [ref, W] = useAncho<HTMLDivElement>();
  const e = p.serie;
  const H = 190, izq = 30, pie = 24, techo = 16;
  const m = Math.max(1, ...e.map((x) => x.valor));
  const prom = e.reduce((s, x) => s + x.valor, 0) / Math.max(1, e.length);
  const bw = W > 0 ? (W - izq) / e.length : 0;
  const alto = H - pie - techo;
  const yProm = H - pie - (prom / m) * alto;
  const cada = Math.max(1, Math.ceil(e.length / Math.max(1, Math.floor((W - izq) / 56))));
  const unidad = { dia: 'día', semana: 'semana', mes: 'mes' }[p.agrupacion];
  const picos = e.filter((x) => x.valor === m).map((x) => x.etiqueta);
  const descripcion = `Aprobaciones por ${unidad}: promedio ${Math.round(prom)}, máximo ${m} (${picos.join(' y ')}).`;
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="m-0 text-sm font-semibold text-[color:var(--color-heading)]">Aprobaciones por {unidad}</h3>
      <div ref={ref} className="relative h-[190px] w-full">
        {W > 0 && (
          <svg role="img" aria-label={descripcion} viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="absolute inset-0 block">
            <text x={izq - 6} y={techo + 4} textAnchor="end" fontSize={11} fill="var(--color-text-secondary)">{m}</text>
            <line x1={izq} x2={W} y1={H - pie} y2={H - pie} stroke="var(--color-border)" />
            {e.map((x, i) => {
              const hh = (x.valor / m) * alto;
              const xc = izq + i * bw + bw / 2;
              const alBorde = xc + 24 > W;
              return (
                <g key={x.etiqueta}>
                  <rect x={izq + i * bw + 1} y={H - pie - hh} width={Math.max(2, bw - 3)} height={hh} rx={2} fill="var(--kit-azul)"><title>{`${x.etiqueta}: ${x.valor}`}</title></rect>
                  {i % cada === 0 && <text x={alBorde ? W - 1 : xc} y={H - 6} textAnchor={alBorde ? 'end' : 'middle'} fontSize={11} fill="var(--color-text-secondary)">{x.etiqueta}</text>}
                </g>
              );
            })}
            <line x1={izq} x2={W} y1={yProm} y2={yProm} stroke="var(--color-warning)" strokeWidth={1.5} strokeDasharray="4 4" />
            <text x={W - 4} y={yProm - 6} textAnchor="end" fontSize={12} fontWeight={600} fill="var(--kit-naranja-texto)"
              style={{ paintOrder: 'stroke', stroke: 'var(--color-surface-elevated)', strokeWidth: 4 }}>promedio {Math.round(prom)}/{unidad}</text>
          </svg>
        )}
      </div>
      <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">{descripcion}</p>
    </div>
  );
}

function Kpi({ valor, etiqueta, pie, children }: { valor: ReactNode; etiqueta: string; pie?: string; children?: ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-0.5 rounded-[9px] bg-[var(--color-surface-sunken)] px-3 py-2.5">
      <span className="text-[22px] leading-tight font-semibold whitespace-nowrap tabular-nums text-[color:var(--color-text-primary)]">{valor}</span>
      <span className="text-xs text-[color:var(--color-text-secondary)]">{etiqueta}</span>
      {pie && <span className="text-xs text-[color:var(--color-text-tertiary)]">{pie}</span>}
      {children}
    </li>
  );
}

type EstadoBloque = 'ok' | 'cargando' | 'error';

function ProductosYRitmo({ p, estado, alReintentar }: { p: Periodo; estado: EstadoBloque; alReintentar: () => void }) {
  let cuerpo: ReactNode;
  if (estado === 'cargando') {
    cuerpo = <div className="flex flex-col gap-3"><Esqueleto alto={96} etiqueta="Cargando productos y ritmo" /><Esqueleto alto={190} etiqueta="Cargando aprobaciones" /></div>;
  } else if (estado === 'error') {
    cuerpo = <ErrorBloque motivo="no_disponible" alReintentar={alReintentar} />;
  } else if (p.creados.valor === 0) {
    cuerpo = <VacioBloque texto="Sin trámites en el periodo: no hay aprobaciones ni pagos que mostrar." />;
  } else {
    cuerpo = (
      <>
        <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 xl:grid-cols-4">
          <Kpi valor={fmt(p.aprobados.valor)} etiqueta="aprobados en el periodo"><VerCuales cifra={p.aprobados} contexto="Aprobados en el periodo" /></Kpi>
          <Kpi valor={p.medianaDias === null ? '—' : `${p.medianaDias.toLocaleString('es-CO')} días`} etiqueta="mediana de creación a aprobación"
            pie={p.p90Dias === null ? 'Sin aprobados en el periodo' : `9 de cada 10 en ${p.p90Dias} días o menos`} />
          <Kpi valor={fmt(p.soat.valor)} etiqueta="SOAT pagados"><VerCuales cifra={p.soat} contexto="SOAT pagados" /></Kpi>
          <Kpi valor={fmt(p.impuestos.valor)} etiqueta="impuestos vehiculares pagados"><VerCuales cifra={p.impuestos} contexto="Impuestos pagados" /></Kpi>
        </ul>
        {p.serie.length ? <GraficoSerie p={p} /> : <VacioBloque texto="Sin aprobaciones en el periodo." />}
      </>
    );
  }
  return <Tarjeta titulo="Productos y ritmo" frase="Aprobaciones, tiempos y pagos del periodo">{cuerpo}</Tarjeta>;
}

function Barras({ filas, vacio, contexto }: { filas: { etiqueta: string; n: Periodo['aprobados']; tenue?: boolean }[]; vacio: string; contexto: string }) {
  if (!filas.length) return <VacioBloque texto={vacio} />;
  const m = Math.max(1, ...filas.map((f) => f.n.valor));
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {filas.map((f) => (
        <li key={f.etiqueta} className="grid grid-cols-[minmax(0,8em)_1fr_4em] items-center gap-2 text-sm sm:grid-cols-[minmax(0,10em)_1fr_4em]">
          <span className={`truncate ${f.tenue ? 'text-[color:var(--color-text-secondary)]' : ''}`} title={f.etiqueta}>{f.etiqueta}</span>
          <span aria-hidden="true" className="h-3.5 overflow-hidden rounded-full bg-[var(--color-surface-sunken)]">
            <span className="block h-full rounded-full" style={{ width: `${(f.n.valor / m) * 100}%`, background: f.tenue ? 'var(--kit-gris)' : 'var(--kit-azul)' }} />
          </span>
          <span className="flex justify-end font-semibold tabular-nums"><CifraBoton cifra={f.n} contexto={`${contexto}: ${f.etiqueta}`} /></span>
        </li>
      ))}
    </ul>
  );
}

function DondeOpera({ p, estado }: { p: Periodo; estado: EstadoBloque }) {
  return (
    <Tarjeta titulo="Dónde opera" frase="Trámites creados en el periodo por organismo de tránsito">
      {estado === 'cargando' ? <Esqueleto alto={180} etiqueta="Cargando dónde opera" /> : (
        <Barras contexto="Organismo" vacio="Sin trámites por organismo en el periodo."
          filas={p.organismos.map((o) => ({ etiqueta: o.nombre, n: o.n }))} />
      )}
    </Tarjeta>
  );
}

function QuienRadica({ p, estado }: { p: Periodo; estado: EstadoBloque }) {
  return (
    <Tarjeta titulo="Quién radica" frase="Trámites creados en el periodo por gestor">
      {estado === 'cargando' ? <Esqueleto alto={180} etiqueta="Cargando quién radica" /> : (
        <>
          <Barras contexto="Gestor" vacio="Sin trámites con gestor en el periodo."
            filas={p.gestores.map((g) => ({ etiqueta: g.nombre, n: g.n, tenue: g.sinGestor }))} />
          <ComoSeCalcula definicion="Trámites creados en el periodo según la persona de FLIT que los gestiona. «Sin gestor» = el trámite no tiene uno registrado." />
        </>
      )}
    </Tarjeta>
  );
}

// ── 4. Su día en Operaciones (sirve a rutina derivada o a lista editable: ver pregunta abierta) ─────────

function SuDia({ c, estado, alReintentar }: { c: ClienteFicha; estado: EstadoBloque; alReintentar: () => void }) {
  const flito = c.rutina.filter((r) => r.flitoLoHace).length;
  let cuerpo: ReactNode;
  if (estado === 'cargando') cuerpo = <Esqueleto alto={200} etiqueta="Cargando la rutina" />;
  else if (estado === 'error') cuerpo = <ErrorBloque motivo="no_disponible" alReintentar={alReintentar} />;
  else if (c.rutina.length === 0) cuerpo = <VacioBloque texto="Todavía no hay una rutina registrada para este cliente." />;
  else {
    cuerpo = (
      <ol className="m-0 flex list-none flex-col p-0">
        {c.rutina.map((r) => (
          <li key={r.cuando + r.tarea} className="grid grid-cols-[4em_1fr] items-start gap-2.5 border-b border-[color:var(--color-divider)] py-2 text-sm last:border-b-0 sm:grid-cols-[4.5em_1fr]">
            <span className="font-bold tabular-nums text-[color:var(--color-text-primary)]">{r.cuando}</span>
            <span className="flex min-w-0 flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span>{r.tarea}</span>
              <StatusChip tone={r.flitoLoHace ? 'success' : 'neutral'}>{r.flitoLoHace ? 'FLITO lo hace' : 'Operaciones'}</StatusChip>
            </span>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <Tarjeta titulo="Su día en Operaciones" extremo={<ChipHoy />}
      frase={estado === 'ok' && c.rutina.length ? `${flito} de ${c.rutina.length} ${c.rutina.length === 1 ? 'tarea la hace' : 'tareas las hace'} FLITO solo.` : 'Las tareas de cada día con este cliente.'}>
      {cuerpo}
    </Tarjeta>
  );
}

// ── Página ────────────────────────────────────────────────────────────────────────────────────────────

const ENVOLTURA = 'mx-auto flex w-full max-w-[1600px] flex-col gap-4 lg:gap-5';
const CLIENTE_DE_VISTA: Partial<Record<Vista, string>> = {
  lleno: '301', cargando: '301', 'error-seccion': '301', 'error-lista': '301', hija: '302', 'al-dia': '320',
  'independiente-vacio': '322', combobox: '316', 'no-encontrado': '999',
};
const RUTA = '/flito/clientes-360';

export default function FichaCliente360({ vista }: { vista: Vista }) {
  const navegar = useNavigate();
  const pedido = new URLSearchParams(location.search).get('cliente');
  const [elegido, setElegido] = useState<string | null>(() => pedido ?? CLIENTE_DE_VISTA[vista] ?? null);
  const [alcance, setAlcance] = useState<Alcance>('concesion');
  const [rango, setRango] = useState<RangoFechasTorreCliente>(RANGO_INICIAL);
  const [errorRango, setErrorRango] = useState<string | null>(null);
  const [recargaPeriodo, setRecargaPeriodo] = useState(false);
  const [recargaTodo, setRecargaTodo] = useState(false);
  const [errores, setErrores] = useState(() => ({ productos: vista === 'error-seccion', dia: vista === 'error-seccion', lista: vista === 'error-lista' }));
  const [apertura, setApertura] = useState<AperturaDetalle | null>(null);
  const cargando = vista === 'cargando';
  const c = elegido ? clientePorId(elegido) : null;
  const factor = c?.hijas && alcance === 'propia' ? 0.45 : 1;
  const p = useMemo(() => (c ? periodoDe(c, rango, factor) : null), [c, rango, factor]);
  const alertasHoy: BloqueTorreCliente<AlertaTorreCliente[]> | undefined = c ? { estado: 'ok', datos: alertasCon(c, factor) } : undefined;

  const pausa = (fijar: (v: boolean) => void, despues?: () => void) => { fijar(true); setTimeout(() => { fijar(false); despues?.(); }, 650); };
  const elegir = (id: string) => {
    setElegido(id);
    setAlcance('concesion');
    navegar(`${RUTA}/${id}`, { replace: true });
    pausa(setRecargaTodo);
  };
  const cambiarRango = (r: RangoFechasTorreCliente) => { setRango(r); pausa(setRecargaPeriodo); };
  const reintentar = (k: keyof typeof errores) => pausa(k === 'productos' ? setRecargaPeriodo : setRecargaTodo, () => setErrores((e) => ({ ...e, [k]: false })));
  const abrir = (a: AperturaDetalle) => {
    ultimaCifra.valor = a.valor;
    ultimaCifra.compania = c?.nombre ?? '';
    ultimaCifra.organismos = p?.organismos.map((o) => o.nombre) ?? [];
    setApertura(a);
  };
  const esteAnio = atajosTorre(HOY).find((x) => x.t === 'Este año')!.r;

  const todo: EstadoBloque = cargando || recargaTodo ? 'cargando' : 'ok';
  const periodo: EstadoBloque = todo === 'cargando' || recargaPeriodo ? 'cargando' : 'ok';
  const estadoLista = cargando || (recargaTodo && errores.lista) ? 'cargando' : vista === 'sin-clientes' ? 'vacio' : errores.lista ? 'error' : 'ok';

  return (
    <AbrirDetalleContexto.Provider value={abrir}>
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Cliente 360" icono="flito-clientes"
          subtitle={`Cómo va cada cliente: sus alertas, su operación del periodo y su día en Operaciones · actualizado hoy a las ${horaBogota(GENERADO_EN)}`} />
        <SelectorClientes elegido={elegido} onElegir={elegir} estado={estadoLista} alReintentar={() => reintentar('lista')} comboAbierto={vista === 'combobox'} />
        <p className="sr-only" aria-live="polite">{c && todo === 'ok' ? `Ficha de ${c.nombre}` : ''}</p>

        {!c || !p ? (
          vista === 'sin-clientes' ? null : (
            <FlitCard className="m-0!">
              {elegido ? (
                <Vacio icono="empresas" texto="No encontramos este cliente."
                  detalle="Puede que se haya eliminado o que el enlace esté incompleto. Elija otro en la lista de arriba." />
              ) : (
                <Vacio icono="empresas" texto="Todavía no ha elegido un cliente."
                  detalle="Toque un cliente de la lista de arriba para ver sus alertas, su operación y su día en Operaciones." />
              )}
            </FlitCard>
          )
        ) : (
          <>
            {todo === 'cargando' ? (
              <div className="card m-0! flex flex-col gap-3" role="status" aria-busy="true" aria-label="Cargando la ficha del cliente">
                <div className="kit-esqueleto h-[1.8em] w-56 max-w-full" />
                <div className="kit-esqueleto h-[1.2em] w-96 max-w-full" />
              </div>
            ) : (
              <CabeceraCliente c={c} alcance={alcance} onElegir={elegir} onAlcance={(a) => { setAlcance(a); pausa(setRecargaTodo); }} />
            )}

            <BloqueAlertas bloque={alertasHoy} cargando={todo === 'cargando'} alReintentar={() => undefined} />

            <div className="flex flex-col gap-3">
              <TituloSeccion titulo="Operación del periodo" detalle="Línea de vida, productos, dónde opera y quién radica" />
              <PeriodoTorreCliente rango={rango} hoy={HOY} periodoAnterior={periodoAnterior(rango)}
                errorRango={errorRango} setErrorRango={setErrorRango} alCambiar={cambiarRango} />
            </div>
            {periodo === 'cargando' ? (
              <Tarjeta titulo="Línea de vida del trámite"><Esqueleto alto={190} etiqueta="Cargando la línea de vida" /></Tarjeta>
            ) : (
              <LineaDeVida p={p} rango={rango}
                onVerAnio={rango.desde === esteAnio.desde && rango.hasta === esteAnio.hasta ? null : () => cambiarRango(esteAnio)} />
            )}
            <ProductosYRitmo p={p} estado={periodo === 'cargando' ? 'cargando' : errores.productos ? 'error' : 'ok'} alReintentar={() => reintentar('productos')} />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <DondeOpera p={p} estado={periodo} />
              <QuienRadica p={p} estado={periodo} />
            </div>

            <SuDia c={c} estado={todo === 'cargando' ? 'cargando' : errores.dia ? 'error' : 'ok'} alReintentar={() => reintentar('dia')} />
          </>
        )}
      </div>
      {apertura && <PanelDetalle token="maqueta" rango={rango} apertura={apertura} onClose={() => setApertura(null)} />}
    </AbrirDetalleContexto.Provider>
  );
}
