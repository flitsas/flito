// FLITO — Lote «entregado» para FLIT 2 (Épica #14782, ADR-0057): tabla «Lotes enviados».
//
// `GET /flito/lotes` (el servidor concilia antes de listar), paginada. Columnas por la vista de columnas de la tabla
// `flito-lotes` (ADR-0045, `PanelColumnas`): Lote (fija), Creado, Creado por, Trámites, Compañías, Avance, Vence y
// Estado; por defecto Lote, Creado, Avance y Estado. El código del lote enlaza a su detalle (`loteId` es un uuid
// opaco). Cuatro estados: cargando, error con reintento, vacío (con el siguiente paso) y lleno.
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ListadoLotes } from '@operaciones/shared-types';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { claseBoton } from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import StatusChip from '../../flit/StatusChip';
import { FlitEmpty, FlitTable, FlitTh, FlitTr } from '../../flit/flitPageKit';
import { useVistasColumnas } from '../vistas-columnas/useVistasColumnas';
import PanelColumnas from '../vistas-columnas/PanelColumnas';
import AvisoVistasColumnas from '../vistas-columnas/AvisoVistasColumnas';
import { avanceLote, chipEstadoLote, fechaHoraCorta, textoVence } from './formatoLote';

const PAGE_SIZE = 20;
const COLUMNAS: ReadonlyArray<readonly [clave: string, rotulo: string]> = [
  ['lote', 'Lote'], ['creado', 'Creado'], ['creado_por', 'Creado por'], ['tramites', 'Trámites'], ['companias', 'Compañías'],
  ['avance', 'Avance'], ['vence', 'Vence'], ['estado', 'Estado'],
];

export default function TablaLotesEnviados({ loteActivoId, recarga }: {
  /** Lote abierto en la página: su fila se marca. */
  loteActivoId: string | null;
  /** Cambia tras anular un lote: la tabla se vuelve a pedir. */
  recarga: number;
}) {
  const { hasFuncion } = useAuth();
  const vc = useVistasColumnas('flito-lotes');
  const [data, setData] = useState<ListadoLotes | null>(null);
  const [error, setError] = useState(false);
  const [page, setPage] = useState(1);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let vivo = true;
    setError(false);
    api.get<ListadoLotes>(`/flito/lotes?page=${page}&pageSize=${PAGE_SIZE}`)
      .then((r) => { if (vivo) setData(r); })
      .catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
  }, [page, recarga, intento]);

  const totalPaginas = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const visibles = COLUMNAS.filter(([c]) => vc.ver(c));

  return (
    <section aria-labelledby="titulo-lotes-enviados" className="space-y-3" data-testid="tabla-lotes-enviados">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="titulo-lotes-enviados" className="m-0 text-lg font-semibold text-[color:var(--color-text-primary)]">Lotes enviados</h2>
          <p className="m-0 mt-1 text-sm text-[color:var(--color-text-secondary)]">
            El avance sale de la lectura de FLIT 2: un trámite cuenta cuando FLIT 2 lo reporta en Entregado.
          </p>
        </div>
        <PanelColumnas vc={vc} esAdmin={hasFuncion('tramites.vistas_columnas.administrar')} />
      </div>
      <AvisoVistasColumnas vc={vc} />

      {error ? (
        <InlineAlert tono="danger" titulo="No pudimos cargar los lotes."
          accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setIntento((n) => n + 1)}>Reintentar</button>}>
          <p className="m-0">Revisa tu conexión y vuelve a intentarlo.</p>
        </InlineAlert>
      ) : data === null ? (
        <div role="status" aria-label="Cargando lotes" data-kit="esqueleto" className="space-y-2">
          {[0, 1, 2].map((i) => <div key={i} className="kit-esqueleto h-12 w-full" />)}
        </div>
      ) : data.items.length === 0 ? (
        <FlitEmpty>
          Todavía no hay lotes. Se generan en Gestión Trámites: marca los trámites listos y usa «Generar lote para FLIT 2».
        </FlitEmpty>
      ) : (
        <>
          <FlitTable label="Lotes enviados">
            <thead>
              <FlitTr>{visibles.map(([c, rotulo]) => <FlitTh key={c}>{rotulo}</FlitTh>)}</FlitTr>
            </thead>
            <tbody>
              {data.items.map((l) => {
                const chip = chipEstadoLote(l);
                const celdas: Record<string, ReactNode> = {
                  lote: (
                    <Link to={`/flito/tramites/lotes/${l.id}`} aria-current={l.id === loteActivoId ? 'page' : undefined}
                      className="flit-focus rounded font-semibold tabular-nums text-[color:var(--color-action)] transition-colors hover:underline hover:underline-offset-2">
                      {l.codigo}
                    </Link>
                  ),
                  creado: <span className="tabular-nums">{fechaHoraCorta(l.creadoEn)}</span>,
                  creado_por: l.creadoPor,
                  tramites: <span className="tabular-nums">{l.nItems}</span>,
                  companias: <span className="tabular-nums">{l.nCompanias}</span>,
                  avance: <span className="tabular-nums">{avanceLote(l)}</span>,
                  vence: <span className="tabular-nums">{textoVence(l)}</span>,
                  estado: <StatusChip tono={chip.tono}>{chip.texto}</StatusChip>,
                };
                return (
                  <FlitTr key={l.id} marcada={l.id === loteActivoId}>
                    {visibles.map(([c]) => <td key={c} className="whitespace-nowrap px-3 py-2">{celdas[c]}</td>)}
                  </FlitTr>
                );
              })}
            </tbody>
          </FlitTable>
          {totalPaginas > 1 && (
            <nav className="paginacion-tramites" aria-label="Paginación de lotes">
              <button type="button" className={claseBoton('secondary', 'sm')} disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>‹ Anterior</button>
              <span>Página {page} de {totalPaginas}</span>
              <button type="button" className={claseBoton('secondary', 'sm')} disabled={page >= totalPaginas} onClick={() => setPage((p) => Math.min(totalPaginas, p + 1))}>Siguiente ›</button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
