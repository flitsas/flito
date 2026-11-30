// Épica #14548, bloque C1 — Tabla de llamadas del visor de consumo de IA (spec UX, Pantalla 1). Ocho columnas,
// cuatro estados y «Cargar más» por cursor, sin total. Por debajo de 900 px el `DataTable` del kit pasa a tarjetas.
import type { ReactNode } from 'react';
import type { IaRegistroLista } from '@operaciones/shared-types';
import DataTable, { type ColumnaTabla } from '../flit/DataTable';
import StatusChip from '../flit/StatusChip';
import InlineAlert from '../flit/InlineAlert';
import { flitBtnSecondarySm } from '../flit/flitPageKit';
import {
  RESULTADO, costo, duracion, fechaHora, miles, modeloCorto, usuarioVisible, type ErrorTraducido,
} from '../../lib/ia-consumo';

export function ChipResultado({ resultado }: { resultado: string }) {
  const r = RESULTADO[resultado] ?? { texto: resultado, tono: 'neutral' as const };
  return <StatusChip tone={r.tono}>{r.texto}</StatusChip>;
}

const MONO = 'font-mono text-[0.8125rem]';
const TERCIARIA = { color: 'var(--color-text-tertiary)' };

function columnas(conAnio: boolean, onAbrir: (r: IaRegistroLista) => void): ColumnaTabla<IaRegistroLista>[] {
  return [
    {
      key: 'fecha', header: 'Fecha y hora', etiqueta: 'Fecha y hora',
      render: (r) => (
        <button type="button" className="flit-focus rounded-[6px] text-left font-normal underline-offset-2 transition-colors hover:underline"
          aria-label={`Ver detalle de la llamada del ${fechaHora(r.fechaInicio, true).replace(' · ', ', ')}`}
          onClick={(e) => { e.stopPropagation(); onAbrir(r); }}>
          {fechaHora(r.fechaInicio, conAnio)}
        </button>
      ),
    },
    {
      key: 'proceso', header: 'Proceso',
      render: (r) => (
        <span className="grid">
          <span className={MONO}>{r.proceso}</span>
          <span className={MONO} style={TERCIARIA}>{r.modulo}</span>
        </span>
      ),
    },
    {
      key: 'usuario', header: 'Usuario',
      render: (r) => {
        const u = usuarioVisible(r.usuarioLogin, r.origen);
        return <span className="break-all" style={u.esLogin ? undefined : TERCIARIA}>{u.texto}</span>;
      },
    },
    { key: 'modelo', header: 'Modelo', render: (r) => <span className={MONO}>{modeloCorto(r.modeloRespondido ?? r.modeloSolicitado)}</span> },
    { key: 'resultado', header: 'Resultado', render: (r) => <ChipResultado resultado={r.resultado} /> },
    {
      key: 'tokens', header: 'Tokens', soloEscritorio: true,
      render: (r) => <span className="whitespace-nowrap font-semibold tabular-nums">{miles(r.tokensEntrada)} / {miles(r.tokensSalida)}</span>,
    },
    {
      key: 'costo', header: 'Costo (USD)', etiqueta: 'Costo',
      render: (r) => {
        const c = costo(r.costoUsdEstimado, 4);
        return c === null
          ? <span><span aria-hidden="true">—</span><span className="sr-only">sin costo calculado</span></span>
          : <span className="font-semibold tabular-nums">{c}</span>;
      },
    },
    {
      key: 'duracion', header: 'Duración', soloEscritorio: true,
      render: (r) => <span className="whitespace-nowrap font-semibold tabular-nums">{duracion(r.latenciaMs)}</span>,
    },
  ];
}

export type EstadoMas = { tipo: 'quieto' } | { tipo: 'cargando' } | { tipo: 'error'; cursorInvalido: boolean };

export default function TablaRegistros({
  status, filas, error, onReintentar, conAnio, hayFiltros, onLimpiarFiltros, onAbrir, abierto,
  siguienteCursor, estadoMas, onCargarMas, onBuscarDeNuevo,
}: {
  status: 'loading' | 'error' | 'ready';
  filas: IaRegistroLista[];
  error: ErrorTraducido | null;
  onReintentar: () => void;
  conAnio: boolean;
  hayFiltros: boolean;
  onLimpiarFiltros: () => void;
  onAbrir: (r: IaRegistroLista) => void;
  abierto: string | null;
  siguienteCursor: string | null;
  estadoMas: EstadoMas;
  onCargarMas: () => void;
  onBuscarDeNuevo: () => void;
}) {
  const lleno = status === 'ready' && filas.length > 0;
  let pie: ReactNode = null;
  if (lleno) {
    const cargandoMas = estadoMas.tipo === 'cargando';
    pie = (
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between" data-ia="pie">
        <p className="nota m-0">
          {siguienteCursor
            ? `Se muestran ${miles(filas.length)} llamadas, de la más reciente a la más antigua.`
            : 'No hay más llamadas en este rango.'}
        </p>
        {siguienteCursor && (
          <button type="button" className={`${flitBtnSecondarySm} flit-focus w-full justify-center disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto`}
            onClick={onCargarMas} disabled={cargandoMas} aria-busy={cargandoMas || undefined}>
            {cargandoMas ? 'Cargando…' : 'Cargar más'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <DataTable<IaRegistroLista>
        ariaLabel="Llamadas a IA"
        columnas={columnas(conAnio, onAbrir)}
        filas={status === 'ready' ? filas : []}
        getKey={(r) => r.id}
        status={status === 'ready' ? undefined : status}
        errorMessage={error?.texto}
        onRetry={error?.reintentar ? onReintentar : undefined}
        emptyMessage="No hay registros en este rango"
        emptyDetalle="Amplía el rango de fechas (hasta 31 días) o quita algún filtro."
        emptyCta={hayFiltros
          ? <button type="button" className={`${flitBtnSecondarySm} flit-focus`} onClick={onLimpiarFiltros}>Limpiar filtros</button>
          : undefined}
        onFilaClick={onAbrir}
        filaMarcada={(r) => r.id === abierto}
      />
      {pie}
      {lleno && estadoMas.tipo === 'error' && (
        <InlineAlert tono="danger"
          accion={(
            <button type="button" className={`${flitBtnSecondarySm} flit-focus`}
              onClick={estadoMas.cursorInvalido ? onBuscarDeNuevo : onCargarMas}>
              {estadoMas.cursorInvalido ? 'Buscar de nuevo' : 'Reintentar'}
            </button>
          )}>
          {estadoMas.cursorInvalido
            ? 'La página ya no es válida. Vuelve a buscar desde el principio.'
            : 'No pudimos traer más llamadas. Vuelve a intentarlo.'}
        </InlineAlert>
      )}
    </div>
  );
}
