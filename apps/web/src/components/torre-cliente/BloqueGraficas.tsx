// Gráficas del periodo: «Creados vs. aprobados» (BarrasGrupo del kit + matriz «Ver las cifras», cada cifra abre su
// detalle), «Avance de los trámites creados» (Creados → Radicados → Aprobados, sin «Entregados» ni «embudo») y
// «Antigüedad de lo en curso» (barra apilada + filas con barra de color).
import { useId, useState } from 'react';
import {
  DEFINICIONES_CIFRAS_TORRE_CLIENTE,
  type AntiguedadTorreCliente,
  type AvanceTorreCliente,
  type BloqueTorreCliente,
  type PasoAvanceTorreCliente,
  type TendenciaTorreCliente,
} from '@operaciones/shared-types';
import { BarrasGrupo, SERIE_KIT } from '../flit/Graficos';
import { BarraApilada, BarraMini, ChipHoy, CifraBoton, ComoSeCalcula, ContenidoBloque, Tarjeta, fmt, fmtPct } from './piezas';

const POR = { dia: 'por día', semana: 'por semana', mes: 'por mes' } as const;
const CORTE = { dia: 'Día', semana: 'Semana', mes: 'Mes' } as const;

interface PropsBloque<T> { bloque: BloqueTorreCliente<T> | undefined; cargando: boolean; alReintentar: () => void }

export function BloqueTendencia({ bloque, cargando, alReintentar }: PropsBloque<TendenciaTorreCliente>) {
  const [verCifras, setVerCifras] = useState(false);
  const id = useId();
  const agrupacion = bloque?.estado === 'ok' ? bloque.datos.agrupacion : 'dia';
  const parcial = bloque?.estado === 'ok' ? bloque.datos.puntos.find((p) => p.parcial) : undefined;
  return (
    <Tarjeta titulo={`Creados vs. aprobados ${POR[agrupacion]}`}
      frase={`Toque «Ver las cifras» para abrir los trámites de cada ${CORTE[agrupacion].toLowerCase()}.${parcial ? ` ${parcial.etiqueta} va hasta hoy.` : ''}`}>
      <ContenidoBloque bloque={bloque} cargando={cargando} alReintentar={alReintentar} alto={300}
        esVacio={(d) => d.puntos.every((p) => p.creados.valor === 0 && p.aprobados.valor === 0)}>
        {(d) => (
          <>
            <BarrasGrupo fluido titulo={`Trámites creados y aprobados ${POR[d.agrupacion]}`}
              etiquetas={d.puntos.map((p) => (p.parcial ? `${p.etiqueta}*` : p.etiqueta))}
              titulosTip={d.puntos.map((p) => p.etiqueta)}
              series={[
                { t: 'Creados', c: SERIE_KIT.azul, v: d.puntos.map((p) => p.creados.valor) },
                { t: 'Aprobados', c: SERIE_KIT.turquesa, v: d.puntos.map((p) => p.aprobados.valor) },
              ]} />
            <button type="button" className="enlace-btn self-start text-xs font-medium text-[color:var(--color-text-secondary)]"
              aria-expanded={verCifras} aria-controls={id} onClick={() => setVerCifras((v) => !v)}>
              Ver las cifras <span aria-hidden="true" className={`transition-transform ${verCifras ? 'rotate-180' : ''}`}>▾</span>
            </button>
            <div id={id} hidden={!verCifras} className="tabla-wrap kit-matriz overflow-x-auto">
              <table className="matriz w-full text-sm" aria-label="Cifras de la gráfica. Cada número abre su lista.">
                <thead>
                  <tr>
                    <th scope="col" className="sticky left-0 bg-[var(--color-surface-elevated)] text-left">{CORTE[d.agrupacion]}</th>
                    {d.puntos.map((p) => <th key={p.clave} scope="col" className="text-right whitespace-nowrap">{p.etiqueta}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {(['creados', 'aprobados'] as const).map((serie) => (
                    <tr key={serie}>
                      <th scope="row" className="sticky left-0 bg-[var(--color-surface-elevated)] text-left">{serie === 'creados' ? 'Creados' : 'Aprobados'}</th>
                      {d.puntos.map((p) => (
                        <td key={p.clave} className="text-right">
                          <CifraBoton cifra={p[serie]} contexto={`${serie === 'creados' ? 'Creados' : 'Aprobados'} · ${p.etiqueta}`} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </ContenidoBloque>
    </Tarjeta>
  );
}

const PASO: Record<PasoAvanceTorreCliente, { t: string; c: string }> = {
  creado: { t: 'Creados', c: 'var(--kit-azul)' },
  radicado: { t: 'Radicados', c: 'var(--kit-turquesa)' },
  aprobado: { t: 'Aprobados', c: 'var(--kit-verde)' },
};

function notaEntrePasos(anterior: PasoAvanceTorreCliente, pctSobreCreados: number | null, pctEntrePasos: number | null): string | null {
  if (anterior === 'creado' && pctSobreCreados !== null) return `${Math.round(pctSobreCreados)} % ya se radicó ante el organismo`;
  if (anterior === 'radicado' && pctEntrePasos !== null) return `${Math.round(pctEntrePasos)} % de los radicados ya está aprobado`;
  return null;
}

export function BloqueAvance({ bloque, cargando, alReintentar }: PropsBloque<AvanceTorreCliente>) {
  return (
    <Tarjeta titulo="Avance de los trámites creados" frase="De los creados en el periodo, cuántos llegan a cada paso.">
      <ContenidoBloque bloque={bloque} cargando={cargando} alReintentar={alReintentar} alto={260}
        esVacio={(d) => (d.pasos.find((p) => p.paso === 'creado')?.n.valor ?? 0) === 0}>
        {(d) => {
          const rad = d.pasos.find((p) => p.paso === 'radicado');
          const apr = d.pasos.find((p) => p.paso === 'aprobado');
          return (
            <div className="flex flex-col gap-1.5">
              {d.pasos.map((p, i) => {
                const prev = i > 0 ? d.pasos[i - 1] : null;
                const entre = prev && prev.n.valor > 0 ? (p.n.valor / prev.n.valor) * 100 : null;
                const nota = prev ? notaEntrePasos(prev.paso, p.pct, entre) : null;
                return (
                  <div key={p.paso} className="flex flex-col gap-1.5">
                    {nota && <p className="m-0 ml-2.5 border-l-2 border-dashed border-[var(--color-border-strong)] py-1 pl-2.5 text-xs text-[color:var(--color-text-tertiary)]">{nota}</p>}
                    <div className="flex items-baseline justify-between text-xs">
                      <span>{PASO[p.paso].t}</span>
                      <CifraBoton cifra={p.n} contexto={`Avance: ${PASO[p.paso].t.toLowerCase()}`} />
                    </div>
                    <div className="h-[22px] rounded-md" style={{ width: `${Math.max(2, p.pct ?? 0)}%`, background: PASO[p.paso].c }} aria-hidden="true" />
                  </div>
                );
              })}
              {rad?.pct != null && apr?.pct != null && (
                <p className="m-0 mt-1 text-xs text-[color:var(--color-text-tertiary)]">
                  De cada 100 creados, {Math.round(rad.pct)} ya se radicaron y {Math.round(apr.pct)} ya están aprobados.
                </p>
              )}
              <ComoSeCalcula definicion={DEFINICIONES_CIFRAS_TORRE_CLIENTE.avance} />
            </div>
          );
        }}
      </ContenidoBloque>
    </Tarjeta>
  );
}

const COLOR_TRAMO = ['var(--kit-verde)', 'var(--kit-turquesa)', 'var(--kit-amarillo)', 'var(--kit-naranja)', 'var(--kit-rojo)'];

export function BloqueAntiguedad({ bloque, cargando, alReintentar }: PropsBloque<AntiguedadTorreCliente>) {
  const datos = bloque?.estado === 'ok' ? bloque.datos : null;
  const ultimo = datos?.tramos[datos.tramos.length - 1];
  const frase = datos && ultimo && datos.total.valor > 0
    ? `${fmt(ultimo.n.valor)} de los ${fmt(datos.total.valor)} en curso llevan ${ultimo.etiqueta.toLowerCase()}${/días$/.test(ultimo.etiqueta) ? '' : ' días'} en su estado.`
    : 'Días que llevan en su estado actual los trámites en curso.';
  return (
    <Tarjeta titulo="Antigüedad de lo en curso" frase={frase} extremo={<ChipHoy />}>
      <ContenidoBloque bloque={bloque} cargando={cargando} alReintentar={alReintentar} alto={260}
        esVacio={(d) => d.total.valor === 0} vacio="Ningún trámite en curso hoy.">
        {(d) => {
          const max = Math.max(1, ...d.tramos.map((t) => t.n.valor));
          return (
            <div className="flex flex-col gap-3">
              <BarraApilada partes={d.tramos.map((t, i) => ({ t: t.etiqueta, v: t.n.valor, c: COLOR_TRAMO[i % COLOR_TRAMO.length] }))} />
              <div className="grid gap-0.5">
                {d.tramos.map((t, i) => (
                  <div key={t.tramo} className="grid grid-cols-[minmax(0,6.5rem)_minmax(48px,1fr)_auto_2.6rem] items-center gap-2.5 border-b border-[var(--color-border)] py-1 text-xs last:border-b-0">
                    <span>{t.etiqueta}</span>
                    <BarraMini pct={(t.n.valor / max) * 100} color={COLOR_TRAMO[i % COLOR_TRAMO.length]} />
                    <CifraBoton cifra={t.n} contexto={`Antigüedad en su estado: ${t.etiqueta}`} />
                    <span className="text-right text-[color:var(--color-text-secondary)]">{fmtPct(t.pct)}</span>
                  </div>
                ))}
              </div>
              <ComoSeCalcula definicion={DEFINICIONES_CIFRAS_TORRE_CLIENTE.antiguedad} />
            </div>
          );
        }}
      </ContenidoBloque>
    </Tarjeta>
  );
}
