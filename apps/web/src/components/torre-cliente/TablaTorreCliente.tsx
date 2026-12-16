// Desglose de trámites: «Por organismo de tránsito» (matriz con barra dentro de «Creados», % rechazo y días de
// respuesta) y las listas compactas «Por estado», «Por tipo de trámite», «Por gestor» (solo nombre) y «Por compañía
// de la concesión» (solo cabeza). Cada tarjeta lleva una frase que destaca algo del dato (UX, decisión aprobada 3).
import type { ReactNode } from 'react';
import {
  DEFINICIONES_CIFRAS_TORRE_CLIENTE,
  type BloqueTorreCliente,
  type CifraTorreCliente,
  type FilaOrganismoTorreCliente,
  type FilaTablaTorreCliente,
  type TablaTorreCliente,
} from '@operaciones/shared-types';
import { BarraApilada, BarraMini, CifraBoton, ComoSeCalcula, ContenidoBloque, PALETA, Tarjeta, fmt, fmtPct } from './piezas';

interface PropsBloque<F> { bloque: BloqueTorreCliente<TablaTorreCliente<F>> | undefined; cargando: boolean; alReintentar: () => void }

const esVacia = (t: TablaTorreCliente<FilaTablaTorreCliente>) => t.filas.length === 0 && !t.otros;

// ── Por organismo ────────────────────────────────────────────────────────────────────────────────────────

function fraseOrganismo(t: TablaTorreCliente<FilaOrganismoTorreCliente>): string {
  const lento = t.filas.filter((f) => f.medianaDiasRespuesta !== null).sort((a, b) => (b.medianaDiasRespuesta ?? 0) - (a.medianaDiasRespuesta ?? 0))[0];
  const rechazo = t.filas.filter((f) => (f.pctRechazo ?? 0) > 0).sort((a, b) => (b.pctRechazo ?? 0) - (a.pctRechazo ?? 0))[0];
  const partes: string[] = [];
  if (lento) partes.push(`${lento.etiqueta} tiene la respuesta más lenta (${fmt(Math.round(lento.medianaDiasRespuesta ?? 0))} días)`);
  if (rechazo) partes.push(`${partes.length ? `${rechazo.etiqueta}, el` : `${rechazo.etiqueta} tiene el`} mayor rechazo (${fmtPct(rechazo.pctRechazo)})`);
  return partes.length ? `${partes.join('; ')}.` : 'Creados y aprobados en el periodo, y lo creado hoy.';
}

function FilaOrganismo({ f, max, total = false }: { f: FilaOrganismoTorreCliente; max: number; total?: boolean }) {
  const ctx = total ? 'todos los organismos' : f.etiqueta;
  const celda = 'py-1 text-right';
  return (
    <tr className={total ? 'border-t-2 border-[var(--color-border-strong)] font-semibold' : 'border-t border-[var(--color-border)]'}>
      <th scope="row" className="sticky left-0 z-[1] bg-[var(--color-surface-elevated)] py-1 pr-3 text-left font-medium">{f.etiqueta}</th>
      <td className={celda}>
        <span className="inline-flex items-center justify-end gap-1">
          {!total && <BarraMini pct={(f.creados.valor / max) * 100} className="w-12 max-sm:hidden" />}
          <CifraBoton cifra={f.creados} contexto={`Creados · ${ctx}`} className="min-w-0" />
        </span>
      </td>
      <td className={celda}><CifraBoton cifra={f.hoy} contexto={`Creados hoy · ${ctx}`} /></td>
      <td className={celda}><CifraBoton cifra={f.aprobados} contexto={`Aprobados · ${ctx}`} /></td>
      <td className={celda}><CifraBoton cifra={f.rechazados} contexto={`Rechazados · ${ctx}`}>{fmtPct(f.pctRechazo)}</CifraBoton></td>
      <td className={`${celda} pr-2 tabular-nums`}>{f.medianaDiasRespuesta === null ? '—' : fmt(Math.round(f.medianaDiasRespuesta))}</td>
    </tr>
  );
}

export function BloquePorOrganismo({ bloque, cargando, alReintentar }: PropsBloque<FilaOrganismoTorreCliente>) {
  const frase = bloque?.estado === 'ok' ? fraseOrganismo(bloque.datos) : 'Creados y aprobados en el periodo, y lo creado hoy.';
  return (
    <Tarjeta titulo="Por organismo de tránsito" frase={frase}>
      <ContenidoBloque bloque={bloque} cargando={cargando} alReintentar={alReintentar} esVacio={esVacia} alto={260}>
        {(t) => {
          const max = Math.max(1, ...t.filas.map((f) => f.creados.valor));
          return (
            <>
              <div className="tabla-wrap kit-matriz overflow-x-auto" data-modo="matriz">
                <table className="matriz w-full text-sm" aria-label="Trámites por organismo de tránsito. Cada número abre su lista.">
                  <thead>
                    <tr className="text-xs text-[color:var(--color-text-secondary)]">
                      <th scope="col" className="sticky left-0 z-[1] bg-[var(--color-surface-elevated)] py-1 pr-3 text-left">Organismo</th>
                      <th scope="col" className="px-2 text-right">Creados</th>
                      <th scope="col" className="px-2 text-right" title="Creados hoy, sin importar el periodo">Hoy</th>
                      <th scope="col" className="px-2 text-right">Aprobados</th>
                      <th scope="col" className="px-2 text-right">% rechazo</th>
                      <th scope="col" className="px-2 text-right">Días de respuesta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.filas.map((f) => <FilaOrganismo key={f.clave ?? 'sin'} f={f} max={max} />)}
                    {t.otros && <FilaOrganismo f={t.otros} max={max} />}
                    <FilaOrganismo f={t.total} max={max} total />
                  </tbody>
                </table>
              </div>
              {t.otros && <p className="m-0 text-xs text-[color:var(--color-text-tertiary)]">«{t.otros.etiqueta}» agrupa los organismos que no caben en la lista.</p>}
              <ComoSeCalcula definicion={`«% rechazo»: de los trámites creados en el periodo, los que el organismo rechazó; el número abre los rechazados. «Días de respuesta»: ${DEFINICIONES_CIFRAS_TORRE_CLIENTE.diasRespuesta}`} />
            </>
          );
        }}
      </ContenidoBloque>
    </Tarjeta>
  );
}

// ── Listas compactas ─────────────────────────────────────────────────────────────────────────────────────

type ColumnaLista = 'creados' | 'hoy' | 'aprobados';
const ROTULO: Record<ColumnaLista, string> = { creados: 'Creados', hoy: 'Hoy', aprobados: 'Aprob.' };
const CONTEXTO: Record<ColumnaLista, string> = { creados: 'Creados', hoy: 'Creados hoy', aprobados: 'Aprobados' };
const GRID = 'grid grid-cols-[minmax(0,1.4fr)_minmax(32px,1fr)_3rem_3rem] items-center gap-2';
const GRID_SIN_BARRAS = 'grid grid-cols-[minmax(0,1fr)_3rem_3rem] items-center gap-2';

function colorEstado(etiqueta: string): string {
  if (/aprobad/i.test(etiqueta)) return 'var(--kit-verde)';
  if (/rechaz/i.test(etiqueta)) return 'var(--kit-rojo)';
  if (/anulad/i.test(etiqueta)) return 'var(--kit-gris)';
  return 'var(--kit-azul)';
}

function ListaCompacta({ tabla, columnas, dimension, barras, marca }: {
  tabla: TablaTorreCliente; columnas: [ColumnaLista, ColumnaLista]; dimension: string;
  barras?: (f: FilaTablaTorreCliente, max: number) => ReactNode; marca?: (i: number) => string;
}) {
  const grid = barras ? GRID : GRID_SIN_BARRAS;
  const max = Math.max(1, ...tabla.filas.map((f) => f.creados.valor));
  const fila = (f: FilaTablaTorreCliente, i: number, total = false) => {
    const ctx = total ? `Total por ${dimension.toLowerCase()}` : `${dimension}: ${f.etiqueta}`;
    return (
      <div key={total ? 'total' : `${f.clave ?? 'sin'}-${i}`} role="row"
        className={`${grid} py-1 text-xs ${total ? 'border-t-2 border-[var(--color-border-strong)] font-semibold' : 'border-b border-[var(--color-border)]'}`}>
        <span role="rowheader" className="flex min-w-0 items-center gap-1.5 break-words">
          {marca && !total && <i className="inline-block h-[9px] w-[9px] flex-none rounded-[3px]" style={{ background: marca(i) }} aria-hidden="true" />}
          <span className="min-w-0">{f.etiqueta}</span>
        </span>
        {barras && <span aria-hidden="true">{total ? null : barras(f, max)}</span>}
        {columnas.map((c) => <span key={c} role="cell" className="text-right"><CifraBoton cifra={f[c] as CifraTorreCliente} contexto={`${CONTEXTO[c]} · ${ctx}`} className="min-w-0" /></span>)}
      </div>
    );
  };
  return (
    <div role="table" aria-label={`Trámites por ${dimension.toLowerCase()}. Cada número abre su lista.`} className="grid gap-0.5">
      <div role="row" className={`${grid} text-[0.72rem] text-[color:var(--color-text-tertiary)]`}>
        <span role="columnheader">{dimension}</span>{barras && <span aria-hidden="true" />}
        {columnas.map((c) => <span key={c} role="columnheader" className="text-right">{c === 'creados' && columnas[1] === 'hoy' ? 'Periodo' : ROTULO[c]}</span>)}
      </div>
      {tabla.filas.map((f, i) => fila(f, i))}
      {tabla.otros && fila(tabla.otros, tabla.filas.length)}
      {fila(tabla.total, -1, true)}
    </div>
  );
}

const pctDe = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

export function BloquePorEstado(p: PropsBloque<FilaTablaTorreCliente>) {
  return (
    <Tarjeta titulo="Por estado" frase="Dónde están hoy los creados en el periodo.">
      <ContenidoBloque {...p} esVacio={esVacia}>
        {(t) => <ListaCompacta tabla={t} columnas={['creados', 'hoy']} dimension="Estado"
          barras={(f, max) => <BarraMini pct={(f.creados.valor / max) * 100} color={colorEstado(f.etiqueta)} />} />}
      </ContenidoBloque>
    </Tarjeta>
  );
}

export function BloquePorTipo(p: PropsBloque<FilaTablaTorreCliente>) {
  const t = p.bloque?.estado === 'ok' ? p.bloque.datos : null;
  const top = t?.filas[0];
  const frase = t && top && t.total.creados.valor > 0
    ? `${top.etiqueta} es el ${pctDe(top.creados.valor, t.total.creados.valor)} % de lo creado.`
    : 'Creados en el periodo y hoy, por tipo de trámite.';
  return (
    <Tarjeta titulo="Por tipo de trámite" frase={frase}>
      <ContenidoBloque {...p} esVacio={esVacia}>
        {(d) => <ListaCompacta tabla={d} columnas={['creados', 'hoy']} dimension="Tipo"
          barras={(f, max) => <BarraMini pct={(f.creados.valor / max) * 100} />} />}
      </ContenidoBloque>
    </Tarjeta>
  );
}

export function BloquePorGestor(p: PropsBloque<FilaTablaTorreCliente>) {
  return (
    <Tarjeta titulo="Por gestor" frase="Creados y aprobados por cada gestor de FLITO.">
      <ContenidoBloque {...p} esVacio={esVacia}>
        {(d) => (
          <>
            <ListaCompacta tabla={d} columnas={['creados', 'aprobados']} dimension="Gestor"
              barras={(f, max) => (
                <span className="flex flex-col gap-[3px]">
                  <BarraMini pct={(f.creados.valor / max) * 100} />
                  <BarraMini pct={(f.aprobados.valor / max) * 100} color="var(--kit-turquesa)" />
                </span>
              )} />
            <ComoSeCalcula definicion={DEFINICIONES_CIFRAS_TORRE_CLIENTE.gestor} />
          </>
        )}
      </ContenidoBloque>
    </Tarjeta>
  );
}

export function BloquePorCompania(p: PropsBloque<FilaTablaTorreCliente>) {
  const t = p.bloque?.estado === 'ok' ? p.bloque.datos : null;
  const top = t?.filas[0];
  const frase = t && top && t.total.creados.valor > 0
    ? `${top.etiqueta} aporta el ${pctDe(top.creados.valor, t.total.creados.valor)} % de lo creado.`
    : 'Creados y aprobados por cada compañía de la concesión.';
  return (
    <Tarjeta titulo="Por compañía de la concesión" frase={frase}>
      <ContenidoBloque {...p} esVacio={esVacia}>
        {(d) => (
          <>
            <BarraApilada partes={d.filas.map((f, i) => ({ t: f.etiqueta, v: f.creados.valor, c: PALETA[i % PALETA.length] }))} />
            <ListaCompacta tabla={d} columnas={['creados', 'aprobados']} dimension="Compañía" marca={(i) => PALETA[i % PALETA.length]} />
          </>
        )}
      </ContenidoBloque>
    </Tarjeta>
  );
}
