// La tarjeta de filtros del reporte de costos (rediseño, Épica #13763, spec §3.4; Épica 14821 para
// Empresa, Concesión y el acordeón).
//
// Arriba, las pastillas de etapa (el filtro principal) y la búsqueda; a la derecha, «Filtros» con su
// contador. Al desplegar, el acordeón de Gestión de trámites en rejilla: «Empresa» (multiselección, lista
// todas), «Concesión» (solo compañías padre + «Sin concesión»; filtra las filas), «Periodo», «Estado»,
// «OT», «Creación» y las casillas. Debajo, los chips de lo puesto y «Limpiar filtros». Sin «Aplicar»:
// cada cambio filtra al momento. Ningún valor por defecto: al entrar no hay estado ni periodo elegidos
// (CF-05).

import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import RangoFechas from '../flit/RangoFechas';
import { FlitCard, flitInp, FlitPillGroup, flitPillBtn } from '../flit/flitPageKit';
import FiltroMulti from './FiltroMulti';
import SelectorPeriodo from './SelectorPeriodo';
import { ALTO_CONTROL, ETAPAS, type Facetas, type FiltrosDetalle, type Resumen } from './tiposReporteCostos';
import { AYUDA_CON_DIFERENCIAS, ROTULO_CON_DIFERENCIAS } from '../../lib/diferenciaDocumental';
import { ETIQUETA_SIN_CONCESION, SIN_CONCESION } from '../flito/concesionFiltro';

export const ROTULO_COSTO_SIN_CONFIGURAR = 'Costo de proveedor sin configurar';
const AYUDA_COSTO_SIN_CONFIGURAR = 'Trámites con al menos un costo de proveedor sin configurar. No impide liquidar.';

const SUMMARY = 'flit-focus inline-flex h-10 cursor-pointer list-none items-center gap-2 rounded-[10px] border bg-flit-card px-3 text-sm transition-colors hover:bg-[var(--kit-hover)]';
const SUMMARY_STYLE = { borderColor: 'var(--color-border-control)', color: 'var(--color-text-primary)' } as const;
const PANEL = 'mt-3 rounded-lg border bg-flit-card p-3';
const PANEL_STYLE = { borderColor: 'var(--color-border-control)' } as const;

/** «1 oct – 15 oct 2026»; las fechas son `yyyy-mm-dd` y se leen sin zona horaria. */
function textoRango(desde: string, hasta: string): string {
  const f = (v: string, conAnio: boolean) => new Date(`${v}T12:00:00Z`).toLocaleDateString('es-CO', {
    day: 'numeric', month: 'short', ...(conAnio ? { year: 'numeric' } : {}), timeZone: 'UTC',
  }).replace('.', '');
  if (desde && hasta) return `${f(desde, false)} – ${f(hasta, true)}`;
  if (desde) return `desde ${f(desde, true)}`;
  if (hasta) return `hasta ${f(hasta, true)}`;
  return 'Sin periodo';
}

/** Un valor de faceta puede traer varios NIT separados por coma (`'900111,9001112'`). */
const nitsDe = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);

/** Esc cierra el `<details>` y devuelve el foco a su summary, como `FiltrosInteligentes`. */
function cerrarConEsc(e: KeyboardEvent<HTMLDetailsElement>) {
  const d = e.currentTarget;
  if (e.key !== 'Escape' || !d.open) return;
  e.stopPropagation();
  d.open = false;
  d.querySelector('summary')?.focus();
}

interface Chip { clave: string; texto: string; quitar: Partial<FiltrosDetalle> }

export default function FiltrosReporteCostos({ filtros, onCambio, facetas, facetasCargando, resumen, hayFiltros, onLimpiar }: {
  filtros: FiltrosDetalle;
  onCambio: (parche: Partial<FiltrosDetalle>) => void;
  facetas: Facetas | null;
  facetasCargando: boolean;
  /** Los contadores de las etapas. Cuentan con los demás filtros puestos, no sobre todo. */
  resumen: Resumen | null;
  hayFiltros: boolean;
  onLimpiar: () => void;
}) {
  const filtrosRef = useRef<HTMLDetailsElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const aprobacion = { desde: filtros.aprobadoDesde, hasta: filtros.aprobadoHasta };

  // Empresa: la selección es la lista de valores de faceta cuyos NIT están todos en `filtros.empresa`.
  const nitsSel = nitsDe(filtros.empresa);
  const empresasSel = (facetas?.empresas ?? [])
    .filter((o) => nitsDe(o.valor).every((n) => nitsSel.includes(n)))
    .map((o) => o.valor);
  const nombreEmpresa = (v: string) => facetas?.empresas.find((e) => e.valor === v)?.nombre ?? v;
  const nombreOt = (v: string) => facetas?.organismos.find((o) => o.valor === v)?.nombre ?? v;

  const opcionesConcesion = [
    ...(facetas?.concesiones ?? []).map((c) => ({ valor: String(c.id), nombre: c.nombre })),
    { valor: SIN_CONCESION, nombre: ETIQUETA_SIN_CONCESION },
  ];
  const nombreConcesion = (v: string) => opcionesConcesion.find((o) => o.valor === v)?.nombre ?? v;

  // Uno por filtro con valor. La etapa no: ya se lee en sus pastillas. El periodo sí lleva chip.
  const chips: Chip[] = [
    ...(empresasSel.length ? [{ clave: 'empresa', texto: `Empresa: ${empresasSel.map(nombreEmpresa).join(', ')}`, quitar: { empresa: '' } }] : []),
    ...(filtros.concesiones.length ? [{ clave: 'concesion', texto: `Concesión: ${filtros.concesiones.map(nombreConcesion).join(', ')}`, quitar: { concesiones: [] } }] : []),
    ...(filtros.aprobadoDesde || filtros.aprobadoHasta ? [{ clave: 'periodo', texto: `Periodo: ${textoRango(filtros.aprobadoDesde, filtros.aprobadoHasta)}`, quitar: { aprobadoDesde: '', aprobadoHasta: '' } }] : []),
    ...(filtros.estados.length ? [{ clave: 'estado', texto: `Estado: ${filtros.estados.join(', ')}`, quitar: { estados: [] } }] : []),
    ...(filtros.tipo ? [{ clave: 'tipo', texto: `Tipo: ${filtros.tipo}`, quitar: { tipo: '' } }] : []),
    ...(filtros.organismos.length ? [{ clave: 'ot', texto: `OT: ${filtros.organismos.map(nombreOt).join(', ')}`, quitar: { organismos: [] } }] : []),
    ...(filtros.desde || filtros.hasta ? [{ clave: 'creacion', texto: `Creación: ${textoRango(filtros.desde, filtros.hasta)}`, quitar: { desde: '', hasta: '' } }] : []),
    ...(filtros.docCompleta ? [{ clave: 'soportes', texto: 'Solo con soportes completos', quitar: { docCompleta: false } }] : []),
    ...(filtros.conDiferencias ? [{ clave: 'diferencias', texto: ROTULO_CON_DIFERENCIAS, quitar: { conDiferencias: false } }] : []),
    ...(filtros.costoProveedorSinConfigurar ? [{ clave: 'costo', texto: ROTULO_COSTO_SIN_CONFIGURAR, quitar: { costoProveedorSinConfigurar: false } }] : []),
  ];
  const dentro = chips.length;

  const quitar = (i: number, c: Chip) => {
    onCambio(c.quitar);
    // El foco pasa al chip siguiente (que, tras quitar este, ocupa su sitio) o a «Limpiar filtros».
    setTimeout(() => {
      const botones = chipsRef.current?.querySelectorAll<HTMLButtonElement>('button');
      if (!botones?.length) return;
      (botones[Math.min(i, botones.length - 1)] ?? botones[botones.length - 1]).focus();
    }, 0);
  };

  return (
    <>
      {/* Épica 14821: las pastillas de etapa van encima de la tarjeta de filtros. */}
      <FlitPillGroup label="Etapa del cobro" desplazable>
          {ETAPAS.map((e) => (
            <button key={e.v} type="button" title={e.ayuda} onClick={() => onCambio({ etapa: e.v })}
              aria-pressed={filtros.etapa === e.v}
              className="flit-focus inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[999px] px-3 text-xs font-semibold transition-colors hover:bg-[var(--kit-hover)]"
              style={flitPillBtn(filtros.etapa === e.v)}>
              {e.label}
              {resumen && e.cuenta && (
                <span className="rounded-[999px] px-1.5 py-0.5 text-[10px] tabular-nums"
                  style={{ background: 'var(--color-surface)', color: 'var(--color-text-secondary)' }}>
                  {e.cuenta(resumen).toLocaleString('es-CO')}
                </span>
              )}
            </button>
          ))}
        </FlitPillGroup>
      <FlitCard className="relative !p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className={`${flitInp} w-full sm:!w-72 sm:ml-auto`} style={ALTO_CONTROL} placeholder="Placa, VIN o trámite FLIT…"
          aria-label="Buscar" value={filtros.buscar} onChange={(e) => onCambio({ buscar: e.target.value })} />

        <details ref={filtrosRef} className="w-full sm:w-auto" onKeyDown={cerrarConEsc}>
          <summary className={SUMMARY} style={SUMMARY_STYLE}>
            {dentro ? `Filtros · ${dentro}` : 'Filtros'}
          </summary>
          <div className={PANEL} style={PANEL_STYLE}>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <FiltroMulti rotulo="Empresa" ariaLabel="Empresa"
                opciones={facetas?.empresas ?? []}
                seleccion={empresasSel} onCambio={(valores) => onCambio({ empresa: valores.join(',') })}
                cargando={facetasCargando} plural="empresas"
                textoVacio="Sin empresas que ofrecer" textoCualquiera="Todas las empresas" />
              {(facetas?.concesiones.length ?? 0) > 0 && (
                <FiltroMulti rotulo="Concesión" ariaLabel="Concesión"
                  opciones={opcionesConcesion}
                  seleccion={filtros.concesiones} onCambio={(concesiones) => onCambio({ concesiones })}
                  cargando={facetasCargando} plural="concesiones"
                  textoVacio="Sin concesiones que ofrecer" textoCualquiera="Todas las concesiones" />
              )}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>Periodo</span>
                <SelectorPeriodo tipo={filtros.tipoPeriodo} onTipo={(tipoPeriodo) => onCambio({ tipoPeriodo })}
                  valor={aprobacion} onCambio={(r) => onCambio({ aprobadoDesde: r.desde, aprobadoHasta: r.hasta })} />
                <RangoFechas etiqueta="Rango personalizado" valor={aprobacion}
                  onCambio={(r) => onCambio({ aprobadoDesde: r.desde, aprobadoHasta: r.hasta })} />
              </div>
              <FiltroMulti rotulo="Estado" ariaLabel="Estado del trámite"
                opciones={(facetas?.estados ?? []).map((e) => ({ valor: e, nombre: e }))}
                seleccion={filtros.estados} onCambio={(estados) => onCambio({ estados })}
                cargando={facetasCargando} textoVacio="Sin estados que ofrecer" textoCualquiera="Cualquier estado" />
              <FiltroMulti rotulo="OT" ariaLabel="Organismo de tránsito"
                opciones={facetas?.organismos ?? []}
                seleccion={filtros.organismos} onCambio={(organismos) => onCambio({ organismos })}
                cargando={facetasCargando} plural="organismos"
                textoVacio="Sin organismos que ofrecer" textoCualquiera="Cualquier organismo" />
              <select className={flitInp} style={ALTO_CONTROL} aria-label="Tipo de trámite" value={filtros.tipo}
                onChange={(e) => onCambio({ tipo: e.target.value })}>
                <option value="">Todos los tipos</option>
                {facetas?.tipos.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <RangoFechas etiqueta="Creación" valor={{ desde: filtros.desde, hasta: filtros.hasta }}
                onCambio={(r) => onCambio({ desde: r.desde, hasta: r.hasta })} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <Casilla title="Con soporte cargado de SOAT, impuesto, derecho y logística — saltando los que la compañía autogestiona."
                checked={filtros.docCompleta} onChange={(v) => onCambio({ docCompleta: v })}>Solo con soportes completos</Casilla>
              <Casilla title={AYUDA_CON_DIFERENCIAS} checked={filtros.conDiferencias}
                onChange={(v) => onCambio({ conDiferencias: v })}>{ROTULO_CON_DIFERENCIAS}</Casilla>
              <Casilla title={AYUDA_COSTO_SIN_CONFIGURAR} checked={filtros.costoProveedorSinConfigurar}
                onChange={(v) => onCambio({ costoProveedorSinConfigurar: v })}>{ROTULO_COSTO_SIN_CONFIGURAR}</Casilla>
            </div>
          </div>
        </details>
      </div>

      {(chips.length > 0 || hayFiltros) && (
        <div ref={chipsRef} className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold" style={{ color: 'var(--color-text-tertiary)' }}>Filtros:</span>
          {chips.map((c, i) => (
            <button key={c.clave} type="button" aria-label={`Quitar filtro ${c.texto}`} onClick={() => quitar(i, c)}
              className="flit-focus inline-flex items-center gap-1.5 rounded-[999px] border bg-flit-card px-3 py-1 text-xs transition-colors hover:bg-[var(--kit-hover)]"
              style={{ borderColor: 'var(--color-border-control)', color: 'var(--color-text-primary)' }}>
              {c.texto}
              <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>✕</span>
            </button>
          ))}
          {hayFiltros && (
            <button type="button" onClick={onLimpiar}
              className="flit-focus ml-auto rounded px-1 text-xs font-semibold underline transition-colors hover:bg-[var(--kit-hover)]"
              style={{ color: 'var(--color-action)' }}>
              Limpiar filtros
            </button>
          )}
        </div>
      )}
      </FlitCard>
    </>
  );
}

function Casilla({ title, checked, onChange, children }: {
  title: string; checked: boolean; onChange: (v: boolean) => void; children: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm" style={{ color: 'var(--color-text-secondary)' }} title={title}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}
