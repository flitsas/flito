// MAQUETA DESCARTABLE (no es producción) — «Mis trámites» en la torre pública del cliente (Épica #14682).
// Spec: docs/ux/epica-14682-mis-tramites.md (L1, Z1, Q1, Q2). Referencia de marcado para PR3.
//
// Sin fetch y sin token: datos ficticios generados aquí. El estado se elige por QUERY (nunca por hash, que en la
// página real es el token): ?estado=lleno|seleccion|modal|preparando|error-422|cargando|error|vacio|vacio-busqueda
// &tema=claro|oscuro. Los bloques analíticos existentes van como tarjetas grises rotuladas (no cambian).
//
// Para PR3: `soportesTorreCliente.ts` = sección «Tipos de soporte»; `ChipSoporte`, `BarraSeleccionZip`,
// `ModalZipSoportes` y `BloqueMisTramites` = las funciones homónimas de abajo, con el cliente real de
// `lib/torreClientePublica.ts` en lugar de los temporizadores de la maqueta.
import React, { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import {
  ESTADOS_FLIT_CERRADOS,
  MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE,
  TAMANOS_PAGINA_TORRE_CLIENTE,
  ZIP_SOPORTES_MAX_REGISTROS,
  type RangoFechasTorreCliente,
  type SoporteTramiteTorreCliente,
  type TamanoPaginaTorreCliente,
  type TipoZipTorreCliente,
  type TramiteTorreCliente,
} from '@operaciones/shared-types';
import '../index.css';
import LayoutPublico from '../components/flit/LayoutPublico';
import InlineAlert from '../components/flit/InlineAlert';
import Paginacion from '../components/flit/Paginacion';
import StatusChip, { type ChipTone } from '../components/flit/StatusChip';
import FlitModal from '../components/flit/FlitModal';
import GradientButton, { claseBoton } from '../components/flit/GradientButton';
import { Icono } from '../components/flit/kit/Icono';
import { toastOk } from '../components/flit/ToastFlito';
import { BotonTemaTorreCliente, type TemaTorreCliente } from '../components/torre-cliente/TemaTorreCliente';
import { PeriodoTorreCliente } from '../components/torre-cliente/PeriodoTorreCliente';
import { BotonExcelTorre } from '../components/torre-cliente/ExcelTorreCliente';
import { TituloSeccion, fechaCorta, fmt, rangoCorto, rangoLargo } from '../components/torre-cliente/piezas';

// ── Estado de la maqueta (query) ──────────────────────────────────────────────────────────────────────────

type EstadoMaqueta = 'lleno' | 'seleccion' | 'modal' | 'preparando' | 'error-422' | 'cargando' | 'error' | 'vacio' | 'vacio-busqueda';
const ESTADOS: EstadoMaqueta[] = ['lleno', 'seleccion', 'modal', 'preparando', 'error-422', 'cargando', 'error', 'vacio', 'vacio-busqueda'];
const q = new URLSearchParams(window.location.search);
const ESTADO_INICIAL: EstadoMaqueta = ESTADOS.includes(q.get('estado') as EstadoMaqueta) ? (q.get('estado') as EstadoMaqueta) : 'lleno';
const TEMA_INICIAL: TemaTorreCliente = q.get('tema') === 'oscuro' ? 'dark' : 'light';

// ── Datos ficticios ───────────────────────────────────────────────────────────────────────────────────────

const CLIENTE = 'Flota Demo S.A.S.';
const CONCESION = ['Flota Demo Norte S.A.S.', 'Flota Demo Sur S.A.S.'];
const RANGO: RangoFechasTorreCliente = { desde: '2026-11-01', hasta: '2026-11-30' };
const RANGO_ANTERIOR: RangoFechasTorreCliente = { desde: '2026-10-01', hasta: '2026-10-31' };
const HOY = '2026-12-11';
const TOTAL = 128;
const TIPOS = ['Traspaso', 'Matrícula inicial', 'Duplicado de placa', 'Levantamiento de prenda'];

let nSop = 0;
const sop = (origen: SoporteTramiteTorreCliente['origen'], tipo: string, heredadoDeIdFlit: string | null = null): SoporteTramiteTorreCliente => {
  nSop += 1;
  return { id: `sop-${nSop}`, origen, tipo, nombreArchivo: `${tipo}.pdf`, subidoEn: '2026-11-20T15:00:00Z', heredadoDeIdFlit };
};
const S = {
  soat: () => sop('soat', 'factura_soat'),
  ventaSoat: () => sop('soat', 'factura_venta'),
  liq: () => sop('impuesto', 'recibo_impuesto_sin_marca_agua'),
  pago: () => sop('impuesto', 'recibo_impuesto'),
  caja: () => sop('impuesto', 'recibo_caja_impuesto'),
  ventaImp: () => sop('impuesto', 'factura_venta'),
  derecho: () => sop('derecho', 'derecho_tramite'),
  acta: () => sop('logistica', 'acta_entrega'),
};

function fechaDe(i: number): string {
  const dia = 30 - Math.floor((i * 30) / TOTAL);
  return `2026-11-${String(dia).padStart(2, '0')}T14:00:00Z`;
}

function fila(i: number, placa: string, tipoTramite: string, estado: string, soportes: SoporteTramiteTorreCliente[], compania: string | null = null): TramiteTorreCliente {
  return { id: `tr-${i}`, placa, idFlit: `FL-${10234 - i}`, tipoTramite, estado, creadoEn: fechaDe(i), compania, soportes };
}

/** Las 8 filas obligatorias de la mezcla, al tope de la página 1. */
const FIJAS: TramiteTorreCliente[] = [
  fila(0, 'ABC123', 'Traspaso', 'aprobado', [S.acta(), S.pago(), S.soat(), S.liq()], CONCESION[0]), // 4 chips (desordenados a propósito)
  fila(1, 'DEF456', 'Matrícula inicial', 'aprobado', [sop('soat', 'factura_soat', 'FL-10198'), S.liq()]), // SOAT heredado
  fila(2, 'GHJ789', 'Duplicado de placa', 'en_tramite', []), // En gestión
  fila(3, 'KLM012', 'Traspaso', 'anulado', []), // Sin soportes
  fila(4, 'NOP34E', 'Levantamiento de prenda', 'radicado', [S.ventaSoat()]), // solo factura de venta: casilla deshabilitada
  fila(5, 'QRS567', 'Matrícula inicial', 'aprobado', [S.ventaImp(), S.soat(), S.ventaSoat(), S.liq(), S.pago()], CONCESION[1]), // dos facturas de venta
  fila(6, 'TUV890', 'Traspaso', 'con_novedad', [S.derecho()]),
  fila(7, 'WXY12F', 'Matrícula inicial', 'borrador', []),
];

const LETRAS = 'BCDFGHJKLMNPRSTVWXYZ';
function placaGenerada(j: number): string {
  const l = (k: number) => LETRAS[(j * 7 + k * 5) % LETRAS.length];
  return `${l(1)}${l(2)}${l(3)}${String((j * 137) % 1000).padStart(3, '0')}`;
}

function generada(i: number): TramiteTorreCliente {
  const j = i - FIJAS.length;
  const tipo = TIPOS[j % TIPOS.length];
  if (j % 5 === 3) return fila(i, placaGenerada(j), tipo, 'en_tramite', []);
  if (j % 9 === 6) return fila(i, placaGenerada(j), tipo, 'rechazado', []);
  if (j % 7 === 5) return fila(i, placaGenerada(j), tipo, 'radicado', [S.soat()]);
  const s = [S.soat(), S.liq(), S.pago()];
  if (j % 3 === 0) s.push(S.acta());
  if (i > 50 && j % 11 === 0) s.push(S.derecho());
  if (j % 8 === 1) s.push(S.caja());
  return fila(i, placaGenerada(j), tipo, 'aprobado', s);
}

const TODAS: TramiteTorreCliente[] = Array.from({ length: TOTAL }, (_, i) => (i < FIJAS.length ? FIJAS[i] : generada(i)));

// ── Tipos de soporte ↔ chip ↔ ZIP (futuro `components/torre-cliente/soportesTorreCliente.ts`, spec §3) ──────

interface DefSoporte { chip: string; larga: string; zip: TipoZipTorreCliente | null; orden: number }
const DEFS: Record<string, DefSoporte> = {
  'soat/factura_soat': { chip: 'SOAT', larga: 'el SOAT', zip: 'factura_soat', orden: 0 },
  'soat/factura_venta': { chip: 'Factura de venta', larga: 'la factura de venta', zip: null, orden: 1 },
  'impuesto/factura_venta': { chip: 'Factura de venta', larga: 'la factura de venta', zip: null, orden: 1.5 },
  'impuesto/recibo_impuesto_sin_marca_agua': { chip: 'Liquidación impuesto', larga: 'la liquidación del impuesto', zip: 'liquidacion_impuesto', orden: 2 },
  'impuesto/recibo_impuesto': { chip: 'Pago impuesto', larga: 'el pago del impuesto', zip: 'pago_impuesto', orden: 3 },
  'impuesto/recibo_caja_impuesto': { chip: 'Recibo de caja', larga: 'el recibo de caja del impuesto', zip: null, orden: 4 },
  'derecho/derecho_tramite': { chip: 'Derecho de tránsito', larga: 'el recibo del derecho de tránsito', zip: 'derecho_transito', orden: 5 },
  'logistica/acta_entrega': { chip: 'Acta de entrega', larga: 'el acta de entrega', zip: 'logistica_entrega', orden: 6 },
};
const DEF_OTRO: DefSoporte = { chip: 'Soporte', larga: 'el soporte', zip: null, orden: 9 };
const defDe = (s: SoporteTramiteTorreCliente) => DEFS[`${s.origen}/${s.tipo}`] ?? DEF_OTRO;

/** Opciones del modal, en el orden de la spec §5. */
const OPCIONES_ZIP: { tipo: TipoZipTorreCliente; etiqueta: string }[] = [
  { tipo: 'factura_soat', etiqueta: 'SOAT' },
  { tipo: 'liquidacion_impuesto', etiqueta: 'Liquidación del impuesto' },
  { tipo: 'pago_impuesto', etiqueta: 'Pago del impuesto' },
  { tipo: 'derecho_transito', etiqueta: 'Derecho de tránsito' },
  { tipo: 'logistica_entrega', etiqueta: 'Acta de entrega' },
];

interface ChipDe { s: SoporteTramiteTorreCliente; def: DefSoporte; rotulo: string }
function chipsDe(f: TramiteTorreCliente): ChipDe[] {
  const lista = f.soportes.map((s) => ({ s, def: defDe(s) })).sort((a, b) => a.def.orden - b.def.orden);
  return lista.map(({ s, def }) => {
    const repetido = lista.some((o) => o.s !== s && o.def.chip === def.chip && o.s.origen !== s.origen);
    return { s, def, rotulo: repetido ? `${def.chip} (${s.origen === 'soat' ? 'SOAT' : 'impuesto'})` : def.chip };
  });
}
const tieneZip = (f: TramiteTorreCliente) => f.soportes.some((s) => defDe(s).zip !== null);
const tieneUnoAUno = (f: TramiteTorreCliente) => f.soportes.some((s) => s.tipo === 'factura_venta' || s.tipo === 'recibo_caja_impuesto');

// ── Presentación de la fila ───────────────────────────────────────────────────────────────────────────────

const CERRADOS: readonly string[] = ESTADOS_FLIT_CERRADOS;
function tonoEstado(e: string): ChipTone {
  if (e === 'aprobado') return 'success';
  if (e === 'rechazado') return 'danger';
  if (e === 'anulado' || e === 'abortado' || e === 'revocado') return 'neutral';
  if (e === 'borrador') return 'draft';
  return 'active';
}
const estadoLegible = (e: string) => { const t = e.replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1); };
const placaDe = (f: TramiteTorreCliente) => f.placa ?? 'Sin placa';
const tramiteDe = (f: TramiteTorreCliente) => f.tipoTramite || 'Sin tipo';
const plural = (n: number, uno: string, varios: string) => (n === 1 ? `1 ${uno}` : `${fmt(n)} ${varios}`);

/** Chip de soporte (spec §2): botón, contorno + tinta azul del kit, nube-bajar 14 px; girador mientras descarga. */
function ChipSoporte({ f, chip }: { f: TramiteTorreCliente; chip: ChipDe }) {
  const [descargando, setDescargando] = useState(false);
  const etiqueta = `Descargar ${chip.def.larga} de ${placaDe(f)}${chip.s.heredadoDeIdFlit ? `, compartido con el radicado ${chip.s.heredadoDeIdFlit}` : ''}`;
  return (
    <button type="button" className="kit-etiqueta kit-etiqueta--icono chip-soporte h-10 cursor-pointer whitespace-nowrap text-[color:var(--flit-blue-text)] transition-colors hover:bg-[var(--flit-bg-hover)] hover:underline hover:underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-action)] disabled:cursor-wait md:h-8"
      data-tono="info" aria-label={etiqueta} title={etiqueta} disabled={descargando} aria-busy={descargando || undefined}
      onClick={() => {
        setDescargando(true);
        window.setTimeout(() => { setDescargando(false); toastOk(`Listo: se descargó ${chip.def.larga} de ${placaDe(f)}.`, { id: 'torre-cliente-soporte' }); }, 1200);
      }}>
      <Icono nombre={descargando ? 'girador' : 'nube-bajar'} size={14} className={descargando ? 'animate-spin' : undefined} />
      {chip.rotulo}
    </button>
  );
}

function Soportes({ f }: { f: TramiteTorreCliente }) {
  if (f.soportes.length === 0) {
    const sinSoportes = f.estado !== null && CERRADOS.includes(f.estado) && f.estado !== 'aprobado';
    return sinSoportes
      ? <span className="text-sm text-[color:var(--color-text-tertiary)]">Sin soportes</span>
      : <span className="inline-flex items-center gap-1.5 text-sm text-[color:var(--color-text-tertiary)]"><Icono nombre="reloj" size={14} />En gestión</span>;
  }
  return <div className="flex min-w-0 flex-wrap justify-end gap-2 lg:justify-start">{chipsDe(f).map((c) => <ChipSoporte key={c.s.id} f={f} chip={c} />)}</div>;
}

// ── Cabecera de la torre (réplica de PublicTorreCliente) + bloques existentes rotulados ────────────────────

function Etiqueta({ children }: { children: ReactNode }) {
  return <span className="kit-etiqueta" data-tono="ok"><span className="kit-etiqueta__punto" aria-hidden="true" />{children}</span>;
}

function BloqueExistente({ titulo, detalle, alto }: { titulo: string; detalle?: string; alto: number }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-3">
      <TituloSeccion titulo={titulo} detalle={detalle} />
      <div className="grid place-items-center rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] bg-[var(--color-surface-sunken)] text-sm text-[color:var(--color-text-tertiary)]"
        style={{ height: alto }}>
        {titulo} — bloque existente, sin cambios (altura aproximada)
      </div>
    </section>
  );
}

// ── Modal del ZIP (Z1, spec §4) ───────────────────────────────────────────────────────────────────────────

type FaseZip = 'eligiendo' | 'preparando' | 'error-422';

function ModalZipSoportes({ seleccion, faseInicial, alCerrar, alListo, volverA }: {
  seleccion: TramiteTorreCliente[]; faseInicial: FaseZip; alCerrar: () => void; alListo: (n: number) => void;
  volverA: React.RefObject<HTMLElement | null>;
}) {
  const n = seleccion.length;
  const conteos = useMemo(() => Object.fromEntries(OPCIONES_ZIP.map((o) => [o.tipo, seleccion.filter((f) => f.soportes.some((s) => defDe(s).zip === o.tipo)).length])) as Record<TipoZipTorreCliente, number>, [seleccion]);
  const [marcados, setMarcados] = useState<Set<TipoZipTorreCliente>>(() => new Set(OPCIONES_ZIP.filter((o) => conteos[o.tipo] > 0).map((o) => o.tipo)));
  const [fase, setFase] = useState<FaseZip>(faseInicial);
  const [validacion, setValidacion] = useState(false);
  const temporizador = useRef<number | null>(null);
  const nota = seleccion.some(tieneUnoAUno);
  useEffect(() => () => { if (temporizador.current) window.clearTimeout(temporizador.current); }, []);

  const cancelar = () => { if (temporizador.current) window.clearTimeout(temporizador.current); alCerrar(); };
  const descargar = () => {
    if (marcados.size === 0) { setValidacion(true); return; }
    setFase('preparando');
    temporizador.current = window.setTimeout(() => alListo(n), 2500);
  };
  const preparando = fase === 'preparando';

  return (
    <FlitModal title="Descargar soportes en ZIP" antetitulo="Mis trámites" onClose={cancelar} restoreFocusRef={volverA}>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
          <strong className="text-[color:var(--color-text-primary)]">{plural(n, 'trámite seleccionado', 'trámites seleccionados')}.</strong>{' '}
          Recibirá un ZIP con un PDF por trámite, con los soportes que marque.
        </p>
        <fieldset className="m-0 flex flex-col gap-1 rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 pb-3 pt-1" disabled={preparando}
          aria-describedby={validacion ? 'zip-validacion' : undefined}>
          <legend className="px-1 text-xs font-semibold text-[color:var(--color-text-secondary)]">Qué soportes incluir</legend>
          {OPCIONES_ZIP.map((o) => {
            const k = conteos[o.tipo];
            const id = `zip-${o.tipo}`;
            return (
              <div key={o.tipo} className="grid min-h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-1">
                <label htmlFor={id} className={`inline-flex items-center gap-2.5 text-sm ${k === 0 ? 'text-[color:var(--color-text-tertiary)]' : 'cursor-pointer text-[color:var(--color-text-primary)]'}`}>
                  <input id={id} type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)]" disabled={k === 0} checked={marcados.has(o.tipo)}
                    onChange={() => { setValidacion(false); setMarcados((m) => { const s = new Set(m); if (s.has(o.tipo)) s.delete(o.tipo); else s.add(o.tipo); return s; }); }} />
                  {o.etiqueta}
                </label>
                <span className="max-w-[11rem] text-right text-xs text-[color:var(--color-text-tertiary)]">{k === 0 ? 'Ninguno de los seleccionados lo tiene' : `en ${fmt(k)} de los ${fmt(n)}`}</span>
              </div>
            );
          })}
        </fieldset>
        {validacion && <p id="zip-validacion" className="m-0 text-xs text-[color:var(--flit-danger-ink)]">Marque al menos un tipo de soporte.</p>}
        {nota && (
          <InlineAlert tono="info">La factura de venta y el recibo de caja no van en el ZIP. Descárguelos uno por uno desde su trámite.</InlineAlert>
        )}
        {fase === 'error-422' && (
          <InlineAlert tono="danger">Los soportes elegidos pesan demasiado para un solo ZIP. Quite algunos trámites o tipos de soporte e intente de nuevo.</InlineAlert>
        )}
        {preparando && (
          <p className="m-0 text-sm text-[color:var(--color-text-secondary)]" role="status">Puede tardar hasta un minuto si son muchos trámites. No cierre esta página.</p>
        )}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" className={`${claseBoton('secondary')} h-10 w-full sm:w-auto`} onClick={cancelar}>Cancelar</button>
          <GradientButton type="button" className="h-10 w-full sm:w-auto" ocupado={preparando} aria-busy={preparando || undefined} onClick={descargar}>
            {!preparando && <Icono nombre="nube-bajar" size={18} />}
            {preparando ? 'Preparando ZIP…' : 'Descargar ZIP'}
          </GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}

// ── Barra de selección (spec §2) ──────────────────────────────────────────────────────────────────────────

function BarraSeleccionZip({ n, fuera, alQuitar, alDescargar, botonRef }: {
  n: number; fuera: number; alQuitar: () => void; alDescargar: () => void; botonRef: React.RefObject<HTMLButtonElement>;
}) {
  return (
    <div role="region" aria-label="Selección para descargar"
      className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-[var(--radius-md)] border-t border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-4 py-3 min-[641px]:-mx-6 min-[641px]:-mb-6 min-[641px]:px-6">
      <p className="m-0 w-full text-sm md:w-auto md:flex-1" aria-live="polite">
        <strong>{plural(n, 'trámite seleccionado', 'trámites seleccionados')}</strong>
        {fuera > 0 && <span className="text-[color:var(--color-text-secondary)]"> · {fmt(fuera)} fuera de esta vista</span>}
      </p>
      <button type="button" className="enlace-btn inline-flex h-11 items-center" onClick={alQuitar}>Quitar selección</button>
      {/* GradientButton no reenvía ref: el foco vuelve aquí al cerrar el modal, así que se usa su clase (PR3: forwardRef). */}
      <button ref={botonRef} type="button" className={claseBoton('primary', 'md', 'h-10 flex-1 md:flex-none')} onClick={alDescargar}>
        <Icono nombre="nube-bajar" size={18} />Descargar ZIP
      </button>
    </div>
  );
}

// ── Bloque «Mis trámites» ─────────────────────────────────────────────────────────────────────────────────

const PLACA_RE = /^[A-Z0-9]{3,7}$/;
const CLASE_ROTULO = 'text-xs font-semibold text-[color:var(--color-text-secondary)]';

/** 13 marcables de la página 1 + 5 de la página 2, sin trámites con derecho de tránsito (para ver la opción en 0). */
function seleccionDemo(): Map<string, TramiteTorreCliente> {
  const elegibles = (desde: number, hasta: number) => TODAS.slice(desde, hasta).filter((f) => tieneZip(f) && !f.soportes.some((s) => s.tipo === 'derecho_tramite'));
  return new Map([...elegibles(0, 25).slice(0, 13), ...elegibles(25, 50).slice(0, 5)].map((f) => [f.id, f]));
}

function BloqueMisTramites({ tituloRef, cambiosPeriodo }: { tituloRef: React.RefObject<HTMLHeadingElement>; cambiosPeriodo: number }) {
  const est = ESTADO_INICIAL;
  const [pagina, setPagina] = useState(1);
  const [tamano, setTamano] = useState<TamanoPaginaTorreCliente>(25);
  const [placaEscrita, setPlacaEscrita] = useState(est === 'vacio-busqueda' ? 'ZZX' : '');
  const [placa, setPlaca] = useState(est === 'vacio-busqueda' ? 'ZZX' : '');
  const [avisoPlaca, setAvisoPlaca] = useState<string | null>(null);
  const [sel, setSel] = useState<Map<string, TramiteTorreCliente>>(() => (['seleccion', 'modal', 'preparando', 'error-422'].includes(est) ? seleccionDemo() : new Map()));
  const [modal, setModal] = useState<FaseZip | null>(est === 'modal' ? 'eligiendo' : est === 'preparando' ? 'preparando' : est === 'error-422' ? 'error-422' : null);
  const [avisoSel, setAvisoSel] = useState<string | null>(null);
  const botonZip = useRef<HTMLButtonElement>(null);
  const cabecera = useRef<HTMLInputElement | null>(null);

  useEffect(() => { if (cambiosPeriodo > 0) { setSel(new Map()); setAvisoSel('Se quitó la selección porque cambió el periodo.'); setPagina(1); } }, [cambiosPeriodo]);

  const base = est === 'vacio' ? [] : TODAS;
  const filtradas = placa ? base.filter((f) => (f.placa ?? '').startsWith(placa)) : base;
  const total = filtradas.length;
  const totalPaginas = Math.max(1, Math.ceil(total / tamano));
  const filas = filtradas.slice((pagina - 1) * tamano, pagina * tamano);
  const marcables = filas.filter(tieneZip);
  const marcadasPagina = marcables.filter((f) => sel.has(f.id)).length;
  const todas = marcables.length > 0 && marcadasPagina === marcables.length;
  const algunas = marcadasPagina > 0 && !todas;
  const tope = sel.size >= ZIP_SOPORTES_MAX_REGISTROS;
  const fuera = [...sel.keys()].filter((id) => !filas.some((f) => f.id === id)).length;
  useEffect(() => { if (cabecera.current) cabecera.current.indeterminate = algunas; });
  useEffect(() => { setAvisoSel(tope ? `Llegó al máximo de ${ZIP_SOPORTES_MAX_REGISTROS} trámites por ZIP. Quite algunos para marcar otros.` : null); }, [tope]);

  const alternar = (f: TramiteTorreCliente) => setSel((m) => { const s = new Map(m); if (s.has(f.id)) s.delete(f.id); else if (s.size < ZIP_SOPORTES_MAX_REGISTROS) s.set(f.id, f); return s; });
  const alternarPagina = () => setSel((m) => {
    const s = new Map(m);
    if (todas) marcables.forEach((f) => s.delete(f.id));
    else marcables.forEach((f) => { if (s.size < ZIP_SOPORTES_MAX_REGISTROS) s.set(f.id, f); });
    return s;
  });
  const quitar = () => { setSel(new Map()); cabecera.current?.focus(); };
  const aplicarPlaca = (v: string) => {
    if (v === '' || PLACA_RE.test(v)) { setAvisoPlaca(null); setPagina(1); setPlaca(v); }
    else setAvisoPlaca('Escriba al menos 3 caracteres de la placa (letras y números).');
  };
  const alBuscar = (e: FormEvent) => { e.preventDefault(); aplicarPlaca(placaEscrita); };
  const borrarBusqueda = () => { setPlacaEscrita(''); aplicarPlaca(''); };
  const cambiarPeriodo = () => document.querySelector<HTMLInputElement>('input[type="date"]')?.focus();

  const cargando = est === 'cargando';
  const error = est === 'error';
  const vacioPeriodo = !cargando && !error && base.length === 0;
  const detalle = cargando
    ? `Creados · ${rangoCorto(RANGO)} · todos los estados`
    : `${plural(base.length, 'trámite creado', 'trámites creados')} · ${rangoCorto(RANGO)} · todos los estados`;

  return (
    <section aria-labelledby="mis-tramites-titulo" className="flex flex-col gap-3" data-testid="mis-tramites">
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="mis-tramites-titulo" ref={tituloRef} tabIndex={-1} className="m-0 text-xs font-semibold uppercase tracking-[.04em] text-[color:var(--color-text-secondary)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-action)]">Mis trámites</h2>
        <span className="text-xs text-[color:var(--color-text-tertiary)]">{detalle}</span>
      </div>
      <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">Toque un soporte para descargarlo, o marque varios trámites para descargar sus soportes en un ZIP.</p>

      <div className="card m-0! flex flex-col gap-4 overflow-visible">
        {cargando && (
          <div className="flex flex-col gap-2" role="status" aria-busy="true" aria-label="Cargando sus trámites">
            <div className="flex flex-wrap gap-3"><div className="kit-esqueleto h-10 w-56 max-w-full" /><div className="kit-esqueleto h-10 w-32" /></div>
            {Array.from({ length: 8 }, (_, i) => <div key={i} className="kit-esqueleto h-11" />)}
          </div>
        )}

        {error && (
          <InlineAlert tono="danger" accion={<button type="button" className={claseBoton('secondary', 'sm')}>Reintentar</button>}>
            No pudimos cargar sus trámites. {MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE}
          </InlineAlert>
        )}

        {vacioPeriodo && (
          <div className="kit-vacio" data-kit="vacio" role="status">
            <p className="text-[color:var(--color-text-primary)]"><strong>No hay trámites creados en este periodo.</strong></p>
            <small>La lista muestra los trámites según la fecha en que se crearon. Elija un periodo más amplio para ver los anteriores.</small>
            <button type="button" className={claseBoton('secondary', 'sm')} onClick={cambiarPeriodo}>Cambiar periodo</button>
          </div>
        )}

        {!cargando && !error && !vacioPeriodo && (
          <>
            <form className="flex flex-wrap items-end gap-3" role="search" onSubmit={alBuscar}>
              <div className="flex min-w-[min(220px,100%)] flex-1 flex-col gap-1.5 sm:flex-none">
                <label htmlFor="mis-tramites-placa" className={CLASE_ROTULO}>Placa</label>
                <input id="mis-tramites-placa" className="control h-10" type="search" autoComplete="off" placeholder="Buscar placa" maxLength={7}
                  value={placaEscrita} aria-invalid={avisoPlaca ? true : undefined} aria-describedby={avisoPlaca ? 'mis-tramites-placa-aviso' : undefined}
                  onChange={(e) => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7); setPlacaEscrita(v); if (v === '' && placa !== '') aplicarPlaca(''); }} />
              </div>
              <button type="submit" className={`${claseBoton('secondary')} h-10`}>Buscar</button>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="mis-tramites-tamano" className={CLASE_ROTULO}>Filas por página</label>
                <select id="mis-tramites-tamano" className="control h-10" value={tamano}
                  onChange={(e) => { setTamano(Number(e.target.value) as TamanoPaginaTorreCliente); setPagina(1); }}>
                  {TAMANOS_PAGINA_TORRE_CLIENTE.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </form>
            {avisoPlaca && <p id="mis-tramites-placa-aviso" className="m-0 -mt-2 text-xs text-[color:var(--flit-danger-ink)]">{avisoPlaca}</p>}
            {avisoSel && <InlineAlert tono="info">{avisoSel}</InlineAlert>}
            <p className="sr-only" aria-live="polite">{avisoSel ?? ''}</p>

            {filas.length === 0 ? (
              <div className="kit-vacio" data-kit="vacio" role="status">
                <p className="text-[color:var(--color-text-primary)]"><strong>Ninguna placa de este periodo empieza por «{placa}».</strong></p>
                <small>Revise la placa o borre la búsqueda. La búsqueda solo mira los trámites creados en el periodo.</small>
                <button type="button" className={claseBoton('secondary', 'sm')} onClick={borrarBusqueda}>Borrar búsqueda</button>
              </div>
            ) : (
              <>
                <label className="inline-flex h-10 items-center gap-2.5 self-start text-sm lg:hidden">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)]" checked={todas} disabled={marcables.length === 0}
                    ref={(el) => { if (el) el.indeterminate = algunas; }} onChange={alternarPagina} />
                  Seleccionar esta página
                </label>
                <div className="tabla-wrap" data-kit="tabla" data-modo="tarjetas">
                  <table className="w-full text-sm" aria-label={`Mis trámites, ${rangoCorto(RANGO)}`}>
                    <thead>
                      <tr>
                        <th scope="col" className="w-10">
                          <input ref={cabecera} type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)]" aria-label="Seleccionar los trámites de esta página"
                            checked={todas} disabled={marcables.length === 0} onChange={alternarPagina} />
                        </th>
                        <th scope="col" className="text-left">Placa</th>
                        <th scope="col" className="text-left">Trámite</th>
                        <th scope="col" className="text-left">Estado</th>
                        <th scope="col" className="text-left">Soportes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filas.map((f) => {
                        const marcable = tieneZip(f);
                        const marcada = sel.has(f.id);
                        const deshabilitada = !marcable || (tope && !marcada);
                        const motivo = !marcable
                          ? (f.soportes.length === 0 ? `${placaDe(f)}: todavía no tiene soportes para el ZIP` : `${placaDe(f)}: sus soportes se descargan uno por uno`)
                          : undefined;
                        const casilla = (
                          <input type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)] disabled:cursor-not-allowed disabled:opacity-40" checked={marcada} disabled={deshabilitada}
                            aria-label={motivo ?? `Seleccionar ${placaDe(f)}, ${tramiteDe(f)}`} title={motivo} onChange={() => alternar(f)} />
                        );
                        const fondo = marcada ? { background: 'var(--flit-bg-hover)' } : undefined;
                        return (
                          <tr key={f.id} aria-selected={marcada} style={fondo}>
                            <td className="solo-escritorio w-10 align-top" style={fondo}>{casilla}</td>
                            <td data-etiqueta="Placa" className="align-top" style={fondo}>
                              <div className="flex items-start gap-2.5">
                                <span className="lg:hidden">{casilla}</span>
                                <div className="flex flex-col text-right lg:text-left">
                                  <strong className="whitespace-nowrap">{placaDe(f)}</strong>
                                  {f.compania && <span className="text-xs text-[color:var(--color-text-tertiary)]">{f.compania}</span>}
                                </div>
                              </div>
                            </td>
                            <td data-etiqueta="Trámite" className="align-top" style={fondo}>
                              <div className="flex flex-col text-right lg:text-left">
                                <span>{tramiteDe(f)}</span>
                                <span className="text-xs text-[color:var(--color-text-tertiary)] lg:whitespace-nowrap">Radicado {f.idFlit} · creado el {fechaCorta(f.creadoEn)}</span>
                              </div>
                            </td>
                            <td data-etiqueta="Estado" className="whitespace-nowrap align-top" style={fondo}>
                              {f.estado ? <StatusChip tone={tonoEstado(f.estado)}>{estadoLegible(f.estado)}</StatusChip> : <span className="text-[color:var(--color-text-tertiary)]">Sin estado</span>}
                            </td>
                            <td data-etiqueta="Soportes" className="align-top" style={fondo}><Soportes f={f} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Paginacion total={total} page={pagina} totalPaginas={totalPaginas} sustantivo="trámites" singular="trámite"
                  onPrev={() => setPagina((p) => Math.max(1, p - 1))} onNext={() => setPagina((p) => Math.min(totalPaginas, p + 1))} />
              </>
            )}
            <p className="nota m-0 text-[color:var(--color-text-tertiary)]">Sin cédulas, propietarios ni valores. La placa nunca viaja en la dirección de la página.</p>
            {sel.size > 0 && (
              <BarraSeleccionZip n={sel.size} fuera={fuera} botonRef={botonZip} alQuitar={quitar} alDescargar={() => setModal('eligiendo')} />
            )}
          </>
        )}
      </div>

      {modal && (
        <ModalZipSoportes seleccion={[...sel.values()]} faseInicial={modal} volverA={botonZip} alCerrar={() => setModal(null)}
          alListo={(n) => { setModal(null); toastOk(`Listo: se descargó el ZIP con los soportes de ${fmt(n)} trámites.`, { id: 'torre-cliente-zip' }); }} />
      )}
    </section>
  );
}

// ── Página ────────────────────────────────────────────────────────────────────────────────────────────────

function MisTramitesMaqueta() {
  const [tema, setTema] = useState<TemaTorreCliente>(TEMA_INICIAL);
  const [concesionAbierta, setConcesionAbierta] = useState(false);
  const [cambiosPeriodo, setCambiosPeriodo] = useState(0);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { document.documentElement.setAttribute('data-theme', tema); document.title = 'MAQUETA · Mis trámites · FLITO'; }, [tema]);

  const irAMisTramites = () => {
    tituloRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    tituloRef.current?.focus({ preventScroll: true });
  };

  return (
    <LayoutPublico producto="Torre de control" ancho={1240}
      acciones={<BotonTemaTorreCliente tema={tema} alternar={() => setTema((t) => (t === 'dark' ? 'light' : 'dark'))} />}>
      <div className="flex flex-col gap-4">
        <div className="page-header kit-header--sin-ilus">
          <div className="page-header__texto min-w-0">
            <h1>{CLIENTE}</h1>
            <p className="m-0">
              {rangoLargo(RANGO)}: <strong>180 trámites aprobados y 420 creados</strong>. La mitad se aprobó en 6 días o menos.
              <br />Toque cualquier cifra para ver qué trámites la forman.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Etiqueta>Torre activa</Etiqueta>
              <button type="button" className="enlace-btn" aria-expanded={concesionAbierta} aria-controls="torre-concesion" onClick={() => setConcesionAbierta((v) => !v)}>
                Concesión: 3 compañías <span aria-hidden="true" className={`transition-transform ${concesionAbierta ? 'rotate-180' : ''}`}>▾</span>
              </button>
              <button type="button" className="enlace-btn" onClick={irAMisTramites} data-testid="atajo-mis-tramites">
                Ver mis trámites y soportes <span aria-hidden="true">↓</span>
              </button>
              <span className="nota text-[color:var(--color-text-secondary)]">Actualizado hoy a las 09:42</span>
            </div>
            <p id="torre-concesion" hidden={!concesionAbierta} className="m-0 mt-2 text-sm text-[color:var(--color-text-secondary)]">
              {CLIENTE} (cabeza) · {CONCESION.join(' · ')}
            </p>
          </div>
          <div className="page-header__acciones">
            <BotonExcelTorre testId="torre-excel" preparando={false} className="w-full lg:w-auto" onClick={() => undefined} />
          </div>
        </div>

        <PeriodoTorreCliente rango={RANGO} hoy={HOY} periodoAnterior={RANGO_ANTERIOR} errorRango={null} setErrorRango={() => undefined}
          alCambiar={() => setCambiosPeriodo((n) => n + 1)} />

        <BloqueExistente titulo="Alertas de hoy" alto={170} />
        <BloqueExistente titulo="Cómo va el periodo" detalle={`${rangoCorto(RANGO)} · comparado con ${rangoCorto(RANGO_ANTERIOR)}`} alto={1180} />
        <BloqueExistente titulo="SOAT, impuestos y derechos de tránsito" detalle="Lo que FLITO gestiona para su flota" alto={430} />
        <BloqueMisTramites tituloRef={tituloRef} cambiosPeriodo={cambiosPeriodo} />

        <footer className="flex flex-wrap gap-x-6 gap-y-2 border-t border-[var(--color-border)] pt-3 text-xs text-[color:var(--color-text-tertiary)]">
          <span>Solo trámites de {CLIENTE} y su concesión: {CONCESION.join(', ')}.</span>
          <span>Cada detalle sale de la misma consulta que su cifra.</span>
        </footer>
      </div>
    </LayoutPublico>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MisTramitesMaqueta />
    <Toaster position="top-right" containerStyle={{ top: 84, right: 16 }}
      toastOptions={{ style: { background: 'color-mix(in srgb, var(--kit-azul) 10%, var(--color-surface-elevated))', color: 'var(--color-text-primary)', border: '1px solid var(--kit-azul)', borderRadius: '9px', boxShadow: 'var(--kit-sombra)' } }} />
  </React.StrictMode>,
);
