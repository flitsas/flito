// FLITO — Lote «entregado» para FLIT 2 (Épica #14782, ADR-0057): tabla «Pendientes de LT-NNNN».
//
// Ítems del lote que FLIT 2 todavía no reporta en Entregado: `POST /flito/lotes/:loteId/items/buscar` con
// `resultado: ['pendiente']` (POST porque la tabla puede proyectar la placa: el filtro y la respuesta no van en la URL).
// Columnas por la vista de columnas de la tabla `flito-lotes-pendientes` (ADR-0045): Trámite (fija), Vehículo,
// Empresa gestora, Concesión, Tránsito, Estado en FLIT 2 y Detectado; por defecto Trámite, Empresa gestora y Estado
// en FLIT 2. Cuatro estados: cargando, error con reintento, vacío y lleno.
import { useEffect, useState, type ReactNode } from 'react';
import type { ListadoItemsLote } from '@operaciones/shared-types';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { claseBoton } from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import StatusChip from '../../flit/StatusChip';
import Placa, { PlacaVacia } from '../../flit/Placa';
import { FlitEmpty, FlitTable, FlitTh, FlitTr } from '../../flit/flitPageKit';
import { useVistasColumnas } from '../vistas-columnas/useVistasColumnas';
import PanelColumnas from '../vistas-columnas/PanelColumnas';
import AvisoVistasColumnas from '../vistas-columnas/AvisoVistasColumnas';
import { fechaHoraCorta } from './formatoLote';

const PAGE_SIZE = 50;
const COLUMNAS: ReadonlyArray<readonly [clave: string, rotulo: string]> = [
  ['tramite', 'Trámite'], ['vehiculo', 'Vehículo'], ['empresa_gestora', 'Empresa gestora'], ['concesion', 'Concesión'],
  ['transito', 'Tránsito'], ['estado_flit2', 'Estado en FLIT 2'], ['detectado', 'Detectado'],
];
const tenue = 'text-[color:var(--color-text-tertiary)]';

export default function TablaPendientesLote({ loteId, codigo, abierto, recarga }: {
  loteId: string;
  codigo: string;
  /** Lote abierto: cambia el copy del vacío (cerrado = ya no le quedan pendientes por definición). */
  abierto: boolean;
  recarga: number;
}) {
  const { hasFuncion } = useAuth();
  const vc = useVistasColumnas('flito-lotes-pendientes');
  const [data, setData] = useState<ListadoItemsLote | null>(null);
  const [error, setError] = useState(false);
  const [page, setPage] = useState(1);
  const [intento, setIntento] = useState(0);

  useEffect(() => { setPage(1); setData(null); }, [loteId]);
  useEffect(() => {
    let vivo = true;
    setError(false);
    api.post<ListadoItemsLote>(`/flito/lotes/${loteId}/items/buscar`, { resultado: ['pendiente'], page, pageSize: PAGE_SIZE })
      .then((r) => { if (vivo) setData(r); })
      .catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
  }, [loteId, page, recarga, intento]);

  const totalPaginas = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const visibles = COLUMNAS.filter(([c]) => vc.ver(c));

  return (
    <section aria-labelledby="titulo-pendientes-lote" className="space-y-3" data-testid="tabla-pendientes-lote">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="titulo-pendientes-lote" className="m-0 text-lg font-semibold text-[color:var(--color-text-primary)]">
            Pendientes de {codigo}{data && data.total > 0 ? ` (${data.total})` : ''}
          </h2>
          <p className="m-0 mt-1 text-sm text-[color:var(--color-text-secondary)]">
            El motivo de cada uno lo ve quien aplicó el lote en FLIT 2. Si se corrige allá, la lectura los marca aquí.
          </p>
        </div>
        <PanelColumnas vc={vc} esAdmin={hasFuncion('tramites.vistas_columnas.administrar')} />
      </div>
      <AvisoVistasColumnas vc={vc} />

      {error ? (
        <InlineAlert tono="danger" titulo="No pudimos cargar los pendientes del lote."
          accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setIntento((n) => n + 1)}>Reintentar</button>}>
          <p className="m-0">Revisa tu conexión y vuelve a intentarlo.</p>
        </InlineAlert>
      ) : data === null ? (
        <div role="status" aria-label="Cargando los pendientes del lote" data-kit="esqueleto" className="space-y-2">
          {[0, 1, 2].map((i) => <div key={i} className="kit-esqueleto h-12 w-full" />)}
        </div>
      ) : data.items.length === 0 ? (
        <FlitEmpty>
          {abierto
            ? 'No quedan pendientes: FLIT 2 ya reportó en Entregado todos los trámites del lote.'
            : 'Este lote ya está cerrado: no le quedan trámites pendientes.'}
        </FlitEmpty>
      ) : (
        <>
          <FlitTable label={`Pendientes de ${codigo}`}>
            <thead>
              <FlitTr>{visibles.map(([c, rotulo]) => <FlitTh key={c}>{rotulo}</FlitTh>)}</FlitTr>
            </thead>
            <tbody>
              {data.items.map((it) => {
                const estado = it.flitEstadoActual;
                const celdas: Record<string, ReactNode> = {
                  tramite: <span className="font-semibold tabular-nums">{it.radicado}</span>,
                  vehiculo: it.placa ? <Placa placa={it.placa} formatear={false} size="md" /> : <PlacaVacia />,
                  empresa_gestora: it.companiaNombre,
                  concesion: it.concesion ?? <span className={tenue}>—</span>,
                  transito: it.transito ?? <span className={tenue}>—</span>,
                  estado_flit2: estado
                    ? <StatusChip tono={estado.toLowerCase() === 'asignado' ? 'info' : 'neutro'}>{estado}</StatusChip>
                    : <span className={tenue}>Sin lectura</span>,
                  detectado: <span className="tabular-nums">{fechaHoraCorta(it.conciliadoEn)}</span>,
                };
                return (
                  <FlitTr key={it.tramiteId}>
                    {visibles.map(([c]) => <td key={c} className="whitespace-nowrap px-3 py-2">{celdas[c]}</td>)}
                  </FlitTr>
                );
              })}
            </tbody>
          </FlitTable>
          {totalPaginas > 1 && (
            <nav className="paginacion-tramites" aria-label="Paginación de pendientes">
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
