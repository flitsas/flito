// Épica #14911 — Ficha de un cliente en «Cliente 360» (maqueta v4 con «ok» de David; UX §6.3–§6.7). Composición:
// cabecera con la salud calculada y la concesión · Alertas de hoy (`BloqueAlertas` de la torre del cliente) · periodo
// (`PeriodoTorreCliente`) · Línea de vida · Productos y ritmo · Dónde opera · Quién radica.
//
// Cada sección pinta su propio sobre (`{ estado: 'ok' | 'error' }`): un bloque en error no tumba los demás y su
// «Reintentar» vuelve a pedir la ficha. Las cifras clicables abren `PanelDetalle` vía `AbrirDetalleContexto`.
// Al final, «Su día en Operaciones» (PR b, `SuDiaOperaciones`), con su propia carga y sus 4 estados. Sin Flota y sin
// «Lo que vería el cliente» (decisiones de David, 2026-12-11).
import type { ReactNode } from 'react';
import type {
  AlertaTorreCliente, BloqueTorreCliente, CifraTorreCliente, ClienteFicha360, FilaTablaTorreCliente, RangoFechasTorreCliente,
  RespuestaFicha360, TablaTorreCliente, TendenciaTorreCliente,
} from '@operaciones/shared-types';
import { FlitCard } from '../../components/flit/flitPageKit';
import StatusChip from '../../components/flit/StatusChip';
import { Vacio } from '../../components/flit/Cargador';
import InlineAlert from '../../components/flit/InlineAlert';
import { claseBoton } from '../../components/flit/GradientButton';
import BloqueAlertas from '../../components/torre-cliente/BloqueAlertas';
import { PeriodoTorreCliente, atajosTorre } from '../../components/torre-cliente/PeriodoTorreCliente';
import {
  CifraBoton, ComoSeCalcula, ContenidoBloque, ErrorBloque, Esqueleto, Tarjeta, TituloSeccion, VacioBloque, VerCuales, fmt, rangoLargo,
} from '../../components/torre-cliente/piezas';
import { TEXTO_SALUD, TONO_SALUD, useAncho } from './piezas360';
import SuDiaOperaciones from './SuDiaOperaciones';

type FichaActiva = Extract<RespuestaFicha360, { estado: 'activa' }>;
type Bloques = FichaActiva['bloques'];

// ── Cabecera ──────────────────────────────────────────────────────────────────────────────────────────

function tituloSalud(alertas: BloqueTorreCliente<AlertaTorreCliente[]> | null): string | undefined {
  if (!alertas || alertas.estado !== 'ok') return undefined;
  const criticas = alertas.datos.filter((a) => a.severidad === 'critico').length;
  const atencion = alertas.datos.filter((a) => a.severidad === 'atencion').length;
  if (!criticas && !atencion) return 'Ninguna de sus alertas pasa su límite hoy.';
  const partes = [
    criticas ? `${criticas} ${criticas === 1 ? 'alerta crítica' : 'alertas críticas'}` : '',
    atencion ? `${atencion} en atención` : '',
  ].filter(Boolean);
  return `Calculado con sus alertas de hoy: ${partes.join(', ')}.`;
}

function CabeceraCliente({ c, r, onElegir }: { c: ClienteFicha360; r: RespuestaFicha360; onElegir: (id: number) => void }) {
  const salud = r.estado === 'activa' ? r.salud : 'sin_datos';
  const hijas = c.esCabeza ? c.companias.filter((x) => x.id !== c.id) : [];
  return (
    <section aria-labelledby="c360-nombre" className="card m-0! flex min-w-0 flex-col gap-3" data-testid="c360-cabecera">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 id="c360-nombre" className="m-0 text-2xl font-semibold text-[color:var(--color-heading)]">{c.nombre}</h2>
        <span title={r.estado === 'activa' ? tituloSalud(r.bloques.alertas) : undefined}>
          <StatusChip tone={TONO_SALUD[salud]}>{TEXTO_SALUD[salud]}</StatusChip>
        </span>
      </div>
      {!c.activo && (
        <InlineAlert tono="warn" titulo="Cliente inactivo">
          Este cliente está desactivado en Clientes: no aparece en la lista de arriba. Sus cifras se muestran igual.
        </InlineAlert>
      )}
      {hijas.length > 0 && (
        <p className="m-0 border-t border-[color:var(--color-divider)] pt-3 text-sm text-[color:var(--color-text-secondary)]">
          Concesión · incluye {hijas.length} {hijas.length === 1 ? 'compañía hija' : 'compañías hijas'}:{' '}
          {hijas.map((h, i) => (
            <span key={h.id}>
              {i > 0 && ' · '}
              <button type="button" className="enlace-btn" onClick={() => onElegir(h.id)}>{h.nombre}</button>
            </span>
          ))}
          . Las cifras de esta ficha incluyen a toda la concesión ({hijas.length + 1}).
        </p>
      )}
      {c.padre && (
        <p className="m-0 border-t border-[color:var(--color-divider)] pt-3 text-sm text-[color:var(--color-text-secondary)]">
          Pertenece a la concesión de{' '}
          <button type="button" className="enlace-btn" onClick={() => onElegir(c.padre!.id)}>{c.padre.nombre}</button>.
        </p>
      )}
    </section>
  );
}

// ── Línea de vida (creados del periodo según su estado de hoy: bloque `porEstado`) ────────────────────────

const filasCon = <F extends FilaTablaTorreCliente>(t: TablaTorreCliente<F>): F[] =>
  t.otros && t.otros.creados.valor > 0 ? [...t.filas, t.otros] : t.filas;

function LineaDeVida({ bloque, rechazados, rango, cargando, alReintentar, onVerAnio }: {
  bloque: Bloques['porEstado'] | undefined; rechazados: CifraTorreCliente | null; rango: RangoFechasTorreCliente;
  cargando: boolean; alReintentar: () => void; onVerAnio: (() => void) | null;
}) {
  const datos = !cargando && bloque?.estado === 'ok' ? bloque.datos : null;
  const creados = datos?.total.creados ?? null;
  const filas = datos ? filasCon(datos).filter((f) => f.creados.valor > 0) : [];
  const m = Math.max(1, ...filas.map((f) => f.creados.valor));
  let cuerpo: ReactNode;
  if (cargando || !bloque) cuerpo = <Esqueleto alto={190} etiqueta="Cargando la línea de vida" />;
  else if (bloque.estado === 'error') cuerpo = <ErrorBloque motivo={bloque.motivo} alReintentar={alReintentar} />;
  else if (!creados || creados.valor === 0 || filas.length === 0) {
    cuerpo = (
      <div className="flex flex-col items-start gap-2">
        <VacioBloque texto={creados?.valor
          ? 'Ninguno de los trámites creados en el periodo sigue en el flujo ni está aprobado.'
          : 'Este cliente no tiene trámites creados en el periodo.'} />
        {onVerAnio && <button type="button" className={claseBoton('secondary', 'sm')} onClick={onVerAnio}>Ver este año</button>}
      </div>
    );
  } else {
    cuerpo = (
      <>
        <div className="overflow-x-auto" data-kit="scroll">
          <ol aria-label="Trámites creados en el periodo según su estado de hoy" className="m-0 grid list-none gap-1.5 p-0 sm:gap-3"
            style={{ gridTemplateColumns: `repeat(${filas.length}, minmax(4.5rem, 1fr))` }}>
            {filas.map((f) => (
              <li key={f.clave ?? 'sin'} className="flex min-w-0 flex-col items-center gap-1.5">
                <span className="text-lg font-bold tabular-nums sm:text-xl"><CifraBoton cifra={f.creados} contexto={`Estado: ${f.etiqueta}`} /></span>
                <span aria-hidden="true" className="flex h-[120px] w-full items-center">
                  <span className="block w-full rounded-lg" style={{
                    height: Math.max(6, (f.creados.valor / m) * 120),
                    background: 'color-mix(in srgb, var(--kit-azul) 42%, var(--color-surface-elevated))',
                  }} />
                </span>
                <span className="text-center text-xs text-[color:var(--color-text-secondary)]">{f.etiqueta}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
          {rechazados
            ? <span>Rechazados por el organismo: <strong className="font-semibold text-[color:var(--color-text-primary)]"><CifraBoton cifra={rechazados} contexto="Trámites rechazados" /></strong></span>
            : <span />}
          <span>Toque una cifra para ver cuáles.</span>
        </div>
      </>
    );
  }
  return (
    <Tarjeta titulo="Línea de vida del trámite"
      frase={creados?.valor ? <>De los <CifraBoton cifra={creados} contexto="Trámites creados en el periodo" /> trámites creados en el periodo, dónde están hoy.</> : rangoLargo(rango)}>
      {cuerpo}
    </Tarjeta>
  );
}

// ── Productos y ritmo (`indicadores` + `soat` + `impuestos` + serie de `tendencia`) ───────────────────────

const UNIDAD = { dia: 'día', semana: 'semana', mes: 'mes' } as const;

function GraficoSerie({ t }: { t: TendenciaTorreCliente }) {
  const [ref, W] = useAncho<HTMLDivElement>();
  const e = t.puntos.map((p) => ({ etiqueta: p.etiqueta, valor: p.aprobados.valor, parcial: p.parcial }));
  const H = 190, izq = 30, pie = 24, techo = 16;
  const m = Math.max(1, ...e.map((x) => x.valor));
  const prom = e.reduce((s, x) => s + x.valor, 0) / Math.max(1, e.length);
  const bw = W > 0 ? (W - izq) / Math.max(1, e.length) : 0;
  const alto = H - pie - techo;
  const yProm = H - pie - (prom / m) * alto;
  const cada = Math.max(1, Math.ceil(e.length / Math.max(1, Math.floor((W - izq) / 56))));
  const unidad = UNIDAD[t.agrupacion];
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
                <g key={`${x.etiqueta}-${i}`}>
                  <rect x={izq + i * bw + 1} y={H - pie - hh} width={Math.max(2, bw - 3)} height={hh} rx={2} fill="var(--kit-azul)"
                    fillOpacity={x.parcial ? 0.55 : 1}>
                    <title>{`${x.etiqueta}: ${x.valor}${x.parcial ? ' (en curso)' : ''}`}</title>
                  </rect>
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

/** KPI de una cifra de otro bloque: si ese bloque falló, «—» con su motivo (no tumba la tarjeta). */
function KpiCifra({ cifra, etiqueta, contexto }: { cifra: CifraTorreCliente | null | undefined; etiqueta: string; contexto: string }) {
  if (cifra === undefined) return <Kpi valor="—" etiqueta={etiqueta} pie="No disponible ahora" />;
  const c = cifra ?? { valor: 0, detalle: null };
  return <Kpi valor={fmt(c.valor)} etiqueta={etiqueta}><VerCuales cifra={c} contexto={contexto} /></Kpi>;
}

function ProductosYRitmo({ b, cargando, alReintentar }: { b: Bloques | null; cargando: boolean; alReintentar: () => void }) {
  let cuerpo: ReactNode;
  if (cargando || !b) {
    cuerpo = <div className="flex flex-col gap-3"><Esqueleto alto={96} etiqueta="Cargando productos y ritmo" /><Esqueleto alto={190} etiqueta="Cargando aprobaciones" /></div>;
  } else if (b.indicadores.estado === 'error') {
    cuerpo = <ErrorBloque motivo={b.indicadores.motivo} alReintentar={alReintentar} />;
  } else {
    const i = b.indicadores.datos;
    // `undefined` = el bloque del servicio falló; `null` = no hay cifra (cuenta 0).
    const soat = b.soat.estado === 'ok' ? b.soat.datos.pagados : undefined;
    const impuestos = b.impuestos.estado === 'ok' ? (b.impuestos.datos.porEstado.find((e) => e.estado === 'pagado')?.n ?? null) : undefined;
    const vacio = i.creados.valor === 0 && i.aprobados.valor === 0 && !soat?.valor && !impuestos?.valor;
    const t = i.tiempoAprobacion;
    cuerpo = vacio ? <VacioBloque texto="Sin trámites en el periodo: no hay aprobaciones ni pagos que mostrar." /> : (
      <>
        <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 min-[420px]:grid-cols-2 xl:grid-cols-4">
          <Kpi valor={fmt(i.aprobados.valor)} etiqueta="aprobados en el periodo"><VerCuales cifra={i.aprobados} contexto="Aprobados en el periodo" /></Kpi>
          <Kpi valor={t.medianaDias === null ? '—' : `${t.medianaDias.toLocaleString('es-CO')} días`} etiqueta="mediana de creación a aprobación"
            pie={t.p90Dias === null ? 'Sin aprobados en el periodo' : `9 de cada 10 en ${t.p90Dias.toLocaleString('es-CO')} días o menos`} />
          <KpiCifra cifra={soat} etiqueta="SOAT pagados" contexto="SOAT pagados" />
          <KpiCifra cifra={impuestos} etiqueta="impuestos vehiculares pagados" contexto="Impuestos pagados" />
        </ul>
        <ContenidoBloque bloque={b.tendencia} cargando={false} alReintentar={alReintentar} alto={190}
          esVacio={(d) => d.puntos.every((p) => p.aprobados.valor === 0)} vacio="Sin aprobaciones en el periodo.">
          {(d) => <GraficoSerie t={d} />}
        </ContenidoBloque>
      </>
    );
  }
  return <Tarjeta titulo="Productos y ritmo" frase="Aprobaciones, tiempos y pagos del periodo">{cuerpo}</Tarjeta>;
}

// ── Dónde opera (`porOrganismo`) · Quién radica (`porGestor`) ─────────────────────────────────────────────

function Barras<F extends FilaTablaTorreCliente>({ tabla, vacio, contexto, sinClave }: {
  tabla: TablaTorreCliente<F>; vacio: string; contexto: string; sinClave?: string;
}) {
  const filas = filasCon(tabla).filter((f) => f.creados.valor > 0).sort((a, b) => b.creados.valor - a.creados.valor);
  if (!filas.length) return <VacioBloque texto={vacio} />;
  const m = Math.max(1, ...filas.map((f) => f.creados.valor));
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {filas.map((f) => {
        const tenue = f.clave === null && f !== tabla.otros;
        const etiqueta = tenue && sinClave ? sinClave : f.etiqueta;
        return (
          <li key={`${f.clave ?? 'sin'}-${f.etiqueta}`} className="grid grid-cols-[minmax(0,8em)_1fr_4em] items-center gap-2 text-sm sm:grid-cols-[minmax(0,10em)_1fr_4em]">
            <span className={`truncate ${tenue ? 'text-[color:var(--color-text-secondary)]' : ''}`} title={etiqueta}>{etiqueta}</span>
            <span aria-hidden="true" className="h-3.5 overflow-hidden rounded-full bg-[var(--color-surface-sunken)]">
              <span className="block h-full rounded-full" style={{ width: `${(f.creados.valor / m) * 100}%`, background: tenue ? 'var(--kit-gris)' : 'var(--kit-azul)' }} />
            </span>
            <span className="flex justify-end font-semibold tabular-nums"><CifraBoton cifra={f.creados} contexto={`${contexto}: ${etiqueta}`} /></span>
          </li>
        );
      })}
    </ul>
  );
}

// ── Ficha ─────────────────────────────────────────────────────────────────────────────────────────────

export default function Ficha360({ r, recargando, errorRango, setErrorRango, alCambiarRango, alReintentar, onElegir }: {
  r: RespuestaFicha360; recargando: boolean;
  errorRango: string | null; setErrorRango: (e: string | null) => void;
  alCambiarRango: (rango: RangoFechasTorreCliente) => void; alReintentar: () => void; onElegir: (id: number) => void;
}) {
  if (r.estado === 'sin_datos') {
    return (
      <>
        <CabeceraCliente c={r.cliente} r={r} onElegir={onElegir} />
        <FlitCard className="m-0!">
          <Vacio icono="empresas" texto="Este cliente todavía no tiene operación en FLITO."
            detalle="No tiene trámites, SOAT, impuestos ni derechos de tránsito. Cuando los tenga, aquí verá sus alertas y su operación." />
        </FlitCard>
        <SuDiaOperaciones clienteId={r.cliente.id} clienteNombre={r.cliente.nombre} />
      </>
    );
  }
  const b = r.bloques;
  const esteAnio = atajosTorre(r.hoy).find((x) => x.t === 'Este año')?.r ?? null;
  const enEsteAnio = esteAnio !== null && r.rango.desde === esteAnio.desde && r.rango.hasta === esteAnio.hasta;
  const rechazados = b.porOrganismo.estado === 'ok' ? b.porOrganismo.datos.total.rechazados : null;
  return (
    <>
      <CabeceraCliente c={r.cliente} r={r} onElegir={onElegir} />
      <BloqueAlertas bloque={b.alertas} cargando={false} alReintentar={alReintentar} />

      <div className="flex flex-col gap-3">
        <TituloSeccion titulo="Operación del periodo" detalle="Línea de vida, productos, dónde opera y quién radica" />
        <PeriodoTorreCliente rango={r.rango} hoy={r.hoy} periodoAnterior={r.periodoAnterior}
          errorRango={errorRango} setErrorRango={setErrorRango} alCambiar={alCambiarRango} />
      </div>
      <LineaDeVida bloque={b.porEstado} rechazados={rechazados} rango={r.rango} cargando={recargando} alReintentar={alReintentar}
        onVerAnio={!esteAnio || enEsteAnio ? null : () => alCambiarRango(esteAnio)} />
      <ProductosYRitmo b={b} cargando={recargando} alReintentar={alReintentar} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Tarjeta titulo="Dónde opera" frase="Trámites creados en el periodo por organismo de tránsito">
          <ContenidoBloque bloque={b.porOrganismo} cargando={recargando} alReintentar={alReintentar} alto={180} esVacio={() => false}>
            {(d) => <Barras tabla={d} contexto="Organismo" vacio="Sin trámites por organismo en el periodo." />}
          </ContenidoBloque>
        </Tarjeta>
        <Tarjeta titulo="Quién radica" frase="Trámites creados en el periodo por gestor">
          <ContenidoBloque bloque={b.porGestor} cargando={recargando} alReintentar={alReintentar} alto={180} esVacio={() => false}>
            {(d) => (
              <>
                <Barras tabla={d} contexto="Gestor" vacio="Sin trámites con gestor en el periodo." sinClave="Sin gestor" />
                <ComoSeCalcula definicion="Trámites creados en el periodo según la persona de FLIT que los gestiona. «Sin gestor» = el trámite no tiene uno registrado." />
              </>
            )}
          </ContenidoBloque>
        </Tarjeta>
      </div>
      <SuDiaOperaciones clienteId={r.cliente.id} clienteNombre={r.cliente.nombre} />
    </>
  );
}
