// Línea de tiempo del trámite (Épica #15021, bloque 5; spec §8.1, D-B5-10). UN solo componente: lo usan los resultados
// de «Historial» y el detalle del trámite (`LineaTiempoDetalle`). Un riel, del más reciente al más antiguo; el más
// reciente arriba y resaltado (`--kit-hover` y la barra azul de 3 px). Cada hito con su chip de documento. Los puntos
// son decorativos y la fecha va en `<time>`.
import { useEffect, useState } from 'react';
import type { HitoLineaTiempoLogistica, LineaTiempoLogistica } from '@operaciones/shared-types';
import { ApiError } from '../../../lib/api';
import { historialLogisticaApi } from '../../../lib/historialLogisticaApi';
import { fechaHito, nombresDocumentosHito, textoHito } from './lineaTiempoTextos';

const TINTA_1 = 'text-[color:var(--color-text-primary)]';
const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
const TINTA_3 = 'text-[color:var(--color-text-tertiary)]';
const FRANJA = { background: 'var(--kit-hover)', boxShadow: 'inset 3px 0 0 var(--kit-azul)' } as const;

function Riel({ reciente, unirArriba, ultimo }: { reciente: boolean; unirArriba: boolean; ultimo: boolean }) {
  return (
    <div className="flex w-3 shrink-0 flex-col items-center" aria-hidden="true">
      <span className="w-px shrink-0" style={{ height: '0.6rem', background: unirArriba ? 'var(--color-border)' : 'transparent' }} />
      <span className={reciente ? 'h-2.5 w-2.5 shrink-0 rounded-full' : 'box-border h-2 w-2 shrink-0 rounded-full border bg-transparent'}
        style={reciente ? { background: 'var(--kit-azul)' } : { borderColor: 'var(--color-text-tertiary)' }} />
      {!ultimo && <span className="mt-1 w-px min-h-3 flex-1" style={{ background: 'var(--color-border)' }} />}
    </div>
  );
}

export default function LineaTiempo({ hitos, fecha = fechaHito }: {
  hitos: readonly HitoLineaTiempoLogistica[];
  /** Cómo se escribe la fecha; por defecto «10 dic., 11:30 a. m.». */
  fecha?: (iso: string | null) => string;
}) {
  return (
    <ol className="m-0 list-none p-0" aria-label="Línea de tiempo, del más reciente al más antiguo">
      {hitos.map((h, i) => {
        const reciente = i === 0;
        const ultimo = i === hitos.length - 1;
        const { titulo, detalle } = textoHito(h);
        const chip = nombresDocumentosHito(h.documentos ?? []);
        return (
          <li key={h.id} className="flex items-stretch gap-3">
            <Riel reciente={reciente} unirArriba={i > 0} ultimo={ultimo} />
            <div className={`min-w-0 flex-1 ${ultimo ? '' : 'pb-3'}`}>
              <div className={reciente ? 'rounded-[9px] px-3 py-2' : undefined} style={reciente ? FRANJA : undefined}>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className={`text-sm ${reciente ? 'font-bold' : ''} ${TINTA_1}`}>{titulo}</span>
                  {chip && <span className={`rounded-full border border-[color:var(--color-border)] px-2 text-[0.6875rem] leading-5 ${TINTA_2}`}>{chip}</span>}
                </div>
                <time dateTime={h.fecha} className={`block text-xs tabular-nums ${TINTA_3}`}>{fecha(h.fecha)}</time>
                {detalle && <p className={`mx-0 mb-0 mt-0.5 text-xs ${TINTA_2}`}>{detalle}</p>}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Esqueleto de la línea (tres hitos). */
export function EsqueletoLinea({ etiqueta }: { etiqueta: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={etiqueta}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="mb-3 flex items-start gap-3 last:mb-0" aria-hidden="true">
          <span className="kit-esqueleto mt-1 h-2.5 w-2.5 shrink-0 !rounded-full" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="kit-esqueleto h-3 w-2/5" />
            <span className="kit-esqueleto h-2 w-1/4" />
          </span>
        </div>
      ))}
    </div>
  );
}

export type FaseLinea = 'cargando' | 'lista' | 'error' | 'prohibido';

function esLinea(v: unknown): v is LineaTiempoLogistica {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as { documentoId?: unknown; hitos?: unknown };
  return (o.documentoId === null || typeof o.documentoId === 'string') && Array.isArray(o.hitos);
}

/** Carga la línea de un trámite cuando `activa` (el acordeón abierto); un 403 la oculta. No recarga al cerrar y abrir. */
export function useLineaTiempo(tramiteId: string, activa = true) {
  const [datos, setDatos] = useState<LineaTiempoLogistica | null>(null);
  const [fase, setFase] = useState<FaseLinea>('cargando');
  const [recarga, setRecarga] = useState(0);
  const [pedida, setPedida] = useState(false);
  useEffect(() => { if (activa) setPedida(true); }, [activa]);

  useEffect(() => {
    if (!pedida) return undefined;
    let vivo = true;
    setFase('cargando');
    setDatos(null);
    historialLogisticaApi.lineaTiempo(tramiteId)
      .then((r: unknown) => {
        if (!vivo) return;
        if (!esLinea(r)) { setFase('error'); return; }
        setDatos(r);
        setFase('lista');
      })
      .catch((e: unknown) => {
        if (!vivo) return;
        setFase(e instanceof ApiError && e.status === 403 ? 'prohibido' : 'error');
      });
    return () => { vivo = false; };
  }, [tramiteId, recarga, pedida]);

  return { datos, fase, pedida, reintentar: () => setRecarga((n) => n + 1) };
}
