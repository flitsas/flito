// «Cómo va el periodo»: 5 KPI con minigráfica de la serie del periodo (UX, decisión aprobada 1). «En curso hoy» no
// tiene serie: barra apilada por estado, y cada estado es una cifra clicable.
import type { ReactNode } from 'react';
import {
  CATALOGO_ORIGENES_TORRE_CLIENTE,
  DEFINICIONES_CIFRAS_TORRE_CLIENTE,
  type BloqueTorreCliente,
  type CifraTorreCliente,
  type IndicadoresTorreCliente,
  type PuntoSerieTorreCliente,
} from '@operaciones/shared-types';
import { BarraApilada, ChipHoy, ComoSeCalcula, ErrorBloque, Leyenda, PALETA, VerCuales, fmt } from './piezas';

const NOTA_PUNTEADA = ' La línea punteada es el tramo de hoy, que aún no termina.';

/** Minigráfica de la serie: tramo parcial punteado; `null` corta la línea. */
function Minigrafica({ serie, color }: { serie: PuntoSerieTorreCliente[]; color: string }) {
  const valores = serie.map((p) => p.valor).filter((v): v is number => v !== null);
  if (serie.length < 2 || valores.length === 0) return <span className="block h-11" aria-hidden="true" />;
  const max = Math.max(...valores);
  const min = Math.min(...valores);
  const rango = max - min || 1;
  const W = 200, H = 44;
  const pts = serie.map((p, i) => (p.valor === null ? null : [(i / (serie.length - 1)) * W, H - 4 - ((p.valor - min) / rango) * (H - 8)] as const));
  const tramos: { d: string; parcial: boolean }[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (!a || !b) continue;
    tramos.push({ d: `M${a[0].toFixed(1)},${a[1].toFixed(1)} L${b[0].toFixed(1)},${b[1].toFixed(1)}`, parcial: serie[i].parcial });
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-auto h-11 w-full" aria-hidden="true">
      {tramos.map((t, i) => (
        <path key={i} d={t.d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeDasharray={t.parcial ? '4 4' : undefined} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

function Variacion({ children }: { children: ReactNode }) {
  return <span className="text-xs text-[color:var(--color-text-secondary)]">{children}</span>;
}

function flecha(d: number): string { return d > 0 ? '▲' : d < 0 ? '▼' : '='; }

function TarjetaKpi({ titulo, cifra, abre, contexto, variacion, serie, color, definicion, extra, hoy = false }: {
  titulo: string; cifra: ReactNode; abre: CifraTorreCliente; contexto: string; variacion?: ReactNode;
  serie?: PuntoSerieTorreCliente[]; color: string; definicion?: string; extra?: ReactNode; hoy?: boolean;
}) {
  return (
    <div className="card m-0! flex min-w-0 flex-col gap-1.5 p-4!">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">{titulo}{hoy && <ChipHoy />}</span>
        <VerCuales cifra={abre} contexto={contexto} />
      </div>
      <span className="text-[2.1rem] font-bold leading-[1.05] tabular-nums text-[color:var(--color-text-primary)]">{cifra}</span>
      {variacion}
      {extra}
      {serie && <Minigrafica serie={serie} color={color} />}
      {definicion && <ComoSeCalcula definicion={definicion + (serie?.some((p) => p.parcial) ? NOTA_PUNTEADA : '')} />}
    </div>
  );
}

const Pequeno = ({ children }: { children: ReactNode }) => <small className="text-xs font-medium text-[color:var(--color-text-secondary)]">{children}</small>;

function variacionConteo(pct: number | null, anterior: number | null): ReactNode {
  if (pct === null || anterior === null) return <Variacion>Sin periodo anterior para comparar.</Variacion>;
  return <Variacion>{flecha(pct)} {fmt(Math.abs(Math.round(pct)))} % frente al periodo anterior ({fmt(anterior)})</Variacion>;
}

export default function BloqueIndicadores({ bloque, cargando, alReintentar }: {
  bloque: BloqueTorreCliente<IndicadoresTorreCliente> | undefined; cargando: boolean; alReintentar: () => void;
}) {
  const rejilla = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5';
  if (cargando || !bloque) {
    return (
      <div className={rejilla} role="status" aria-busy="true" aria-label="Cargando los indicadores">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="kit-esqueleto h-[190px]" />)}
      </div>
    );
  }
  if (bloque.estado === 'error') return <ErrorBloque motivo={bloque.motivo} alReintentar={alReintentar} />;
  const d = bloque.datos;
  const t = d.tasaAprobacion;
  const ta = d.tiempoAprobacion;
  const difTasa = t.pct !== null && t.anteriorPct !== null ? Math.round(t.pct - t.anteriorPct) : null;
  const difDias = ta.medianaDias !== null && ta.anteriorMedianaDias !== null ? Math.round(ta.medianaDias - ta.anteriorMedianaDias) : null;
  const partesCurso = d.enCurso.porEstado.map((e, i) => ({ t: e.etiqueta, v: e.n.valor, c: PALETA[i % PALETA.length], cifra: e.n }));

  return (
    <div className={rejilla}>
      <TarjetaKpi titulo="Trámites creados" cifra={fmt(d.creados.valor)} abre={d.creados} contexto="Trámites creados"
        variacion={variacionConteo(d.creados.variacionPct, d.creados.anterior)} serie={d.creados.serie} color="var(--kit-azul)"
        definicion={CATALOGO_ORIGENES_TORRE_CLIENTE.creados.definicion} />
      <TarjetaKpi titulo="Trámites aprobados" cifra={fmt(d.aprobados.valor)} abre={d.aprobados} contexto="Trámites aprobados"
        variacion={variacionConteo(d.aprobados.variacionPct, d.aprobados.anterior)} serie={d.aprobados.serie} color="var(--kit-turquesa)"
        definicion={CATALOGO_ORIGENES_TORRE_CLIENTE.aprobados.definicion} />
      <TarjetaKpi titulo="Tasa de aprobación" cifra={t.pct === null ? '—' : <>{Math.round(t.pct)} <Pequeno>%</Pequeno></>}
        abre={t.numerador} contexto="Creados en el periodo que ya están aprobados"
        variacion={difTasa === null
          ? <Variacion>Sin periodo anterior para comparar.</Variacion>
          : <Variacion>{flecha(difTasa)} {Math.abs(difTasa)} {Math.abs(difTasa) === 1 ? 'punto' : 'puntos'} frente al periodo anterior ({Math.round(t.anteriorPct ?? 0)} %)</Variacion>}
        serie={t.serie} color="var(--kit-verde)" definicion={DEFINICIONES_CIFRAS_TORRE_CLIENTE.tasaAprobacion} />
      <TarjetaKpi titulo="Tiempo a aprobación"
        cifra={ta.medianaDias === null ? '—' : <>{fmt(Math.round(ta.medianaDias))} <Pequeno>{Math.round(ta.medianaDias) === 1 ? 'día' : 'días'}{ta.p90Dias !== null ? ` · 9 de cada 10 en ${fmt(Math.round(ta.p90Dias))}` : ''}</Pequeno></>}
        abre={ta.base} contexto="Trámites aprobados en el periodo"
        variacion={difDias === null
          ? <Variacion>Sin periodo anterior para comparar.</Variacion>
          : <Variacion>{flecha(difDias)} {Math.abs(difDias)} {Math.abs(difDias) === 1 ? 'día' : 'días'} frente al periodo anterior ({fmt(Math.round(ta.anteriorMedianaDias ?? 0))})</Variacion>}
        serie={ta.serie} color="var(--kit-amarillo)" definicion={DEFINICIONES_CIFRAS_TORRE_CLIENTE.tiempoAprobacion} />
      <TarjetaKpi titulo="En curso hoy" hoy cifra={fmt(d.enCurso.total.valor)} abre={d.enCurso.total} contexto="Trámites en curso hoy"
        color="var(--kit-azul)" definicion={CATALOGO_ORIGENES_TORRE_CLIENTE.en_curso.definicion}
        extra={d.enCurso.total.valor === 0 ? <Variacion>Ningún trámite en curso hoy.</Variacion> : (
          <div className="flex flex-col gap-2">
            <BarraApilada partes={partesCurso} etiqueta="Trámites en curso por estado" />
            <Leyenda items={partesCurso.map((p) => ({ t: p.t, c: p.c, cifra: p.cifra, contexto: `En curso hoy: ${p.t}` }))} />
          </div>
        )} />
    </div>
  );
}
