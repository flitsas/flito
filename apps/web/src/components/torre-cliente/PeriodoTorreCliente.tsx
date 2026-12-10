// Periodo de la torre pública: Desde/Hasta (`YYYY-MM-DD`) y atajos separados (`gap-2`/`gap-3`, UX decisión 4).
// Valida `desde ≤ hasta` y el tope de 24 meses como error de campo; solo consulta con un rango válido.
import { useEffect, useState } from 'react';
import type { RangoFechasTorreCliente } from '@operaciones/shared-types';
import { rangoCorto } from './piezas';

const MESES_TOPE = 24;
const ERROR_ORDEN = 'La fecha «Desde» es posterior a «Hasta». Corrija una de las dos.';
const ERROR_TOPE = `El periodo no puede pasar de ${MESES_TOPE} meses. Elija un rango más corto.`;

const iso = (d: Date) => d.toISOString().slice(0, 10);
function aFecha(s: string): Date {
  const [a, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

/**
 * Atajos del periodo, alineados a mes y hasta `hoy`. La vista pública usa 4; el Excel del admin (UX §7.7.3, D-E2)
 * suma «Últimos 12 meses» (el mes en curso y los 11 anteriores), que en diciembre coincide con «Este año».
 */
export function atajosTorre(hoy: string, conDoceMeses = false): { t: string; r: RangoFechasTorreCliente }[] {
  const h = aFecha(hoy);
  const a = h.getUTCFullYear();
  const m = h.getUTCMonth();
  return [
    { t: 'Este mes', r: { desde: iso(new Date(Date.UTC(a, m, 1))), hasta: hoy } },
    { t: 'Mes anterior', r: { desde: iso(new Date(Date.UTC(a, m - 1, 1))), hasta: iso(new Date(Date.UTC(a, m, 0))) } },
    { t: 'Últimos 6 meses', r: { desde: iso(new Date(Date.UTC(a, m - 5, 1))), hasta: hoy } },
    ...(conDoceMeses ? [{ t: 'Últimos 12 meses', r: { desde: iso(new Date(Date.UTC(a, m - 11, 1))), hasta: hoy } }] : []),
    { t: 'Este año', r: { desde: `${a}-01-01`, hasta: hoy } },
  ];
}

/** `true` si `hasta` pasa de 24 meses desde `desde` (la regla de `exigirTopesRango` del API). */
export function superaTopeTorre(desde: string, hasta: string): boolean {
  const d = aFecha(desde);
  const tope = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + MESES_TOPE, d.getUTCDate()));
  return aFecha(hasta) > tope;
}

export function validarRango(desde: string, hasta: string): string | null {
  if (!desde || !hasta) return null;
  if (desde > hasta) return ERROR_ORDEN;
  return superaTopeTorre(desde, hasta) ? ERROR_TOPE : null;
}

/** Hoy en Bogotá, `YYYY-MM-DD` (el `max` de las fechas y la base de los atajos). */
export function hoyBogota(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export const CLASE_CAMPO_PERIODO = 'flex min-w-0 flex-col gap-1.5';
export const CLASE_ROTULO_PERIODO = 'text-xs font-semibold text-[color:var(--color-text-secondary)]';
export const CLASE_ATAJO =
  'chip chip--sm h-10 flex-none cursor-pointer whitespace-nowrap px-3.5 transition-colors hover:bg-[var(--kit-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-action)]';

const CLASE_CAMPO = CLASE_CAMPO_PERIODO;
const CLASE_ROTULO = CLASE_ROTULO_PERIODO;

export function PeriodoTorreCliente({ rango, hoy, periodoAnterior, errorRango, setErrorRango, alCambiar }: {
  rango: RangoFechasTorreCliente; hoy: string; periodoAnterior: RangoFechasTorreCliente | null;
  errorRango: string | null; setErrorRango: (e: string | null) => void; alCambiar: (r: RangoFechasTorreCliente) => void;
}) {
  const [desde, setDesde] = useState(rango.desde);
  const [hasta, setHasta] = useState(rango.hasta);
  useEffect(() => { setDesde(rango.desde); setHasta(rango.hasta); }, [rango.desde, rango.hasta]);

  const aplicar = (d: string, h: string) => {
    setDesde(d);
    setHasta(h);
    if (!d || !h) return;
    const error = validarRango(d, h);
    setErrorRango(error);
    if (!error && (d !== rango.desde || h !== rango.hasta)) alCambiar({ desde: d, hasta: h });
  };

  const opciones = atajosTorre(hoy);
  const describe = errorRango ? 'torre-periodo-error' : undefined;
  return (
    <section className="card m-0! flex flex-col gap-3" aria-label="Periodo">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="grid w-full grid-cols-2 gap-3 sm:w-auto">
          <div className={CLASE_CAMPO}>
            <label htmlFor="torre-desde" className={CLASE_ROTULO}>Desde</label>
            <input id="torre-desde" className="control h-10 min-w-0" type="date" value={desde} max={hoy}
              aria-invalid={errorRango ? true : undefined} aria-describedby={describe} onChange={(e) => aplicar(e.target.value, hasta)} />
          </div>
          <div className={CLASE_CAMPO}>
            <label htmlFor="torre-hasta" className={CLASE_ROTULO}>Hasta</label>
            <input id="torre-hasta" className="control h-10 min-w-0" type="date" value={hasta} max={hoy}
              aria-invalid={errorRango ? true : undefined} aria-describedby={describe} onChange={(e) => aplicar(desde, e.target.value)} />
          </div>
        </div>
        <div className={CLASE_CAMPO}>
          <span className={CLASE_ROTULO} id="torre-atajos">Atajos</span>
          <div className="flex flex-wrap gap-x-3 gap-y-2 md:flex-nowrap" role="group" aria-labelledby="torre-atajos">
            {opciones.map((o) => (
              <button key={o.t} type="button" aria-pressed={o.r.desde === rango.desde && o.r.hasta === rango.hasta}
                className={CLASE_ATAJO}
                onClick={() => aplicar(o.r.desde, o.r.hasta)}>
                {o.t}
              </button>
            ))}
          </div>
        </div>
      </div>
      {errorRango ? (
        <p id="torre-periodo-error" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]" role="alert">{errorRango}</p>
      ) : periodoAnterior ? (
        <p className="m-0 text-xs text-[color:var(--color-text-tertiary)]">Se compara con el periodo anterior: {rangoCorto(periodoAnterior)}.</p>
      ) : null}
    </section>
  );
}
