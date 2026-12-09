// FLITO — Lote «entregado» para FLIT 2 (Épica #14782, ADR-0057): confirmación de «Generar lote».
//
// Siempre pide `POST /flito/lotes/previsualizar` (no escribe) para mostrar «k de n» y el desglose de descartes por
// motivo con la regla real del servidor: en modo `ids` el universo son las filas marcadas; en modo `filtro`, todo lo
// que coincide con los filtros de la bandeja (viajan en el BODY, nunca en la URL). Cuatro estados: cargando, error con
// reintento, vacío (k = 0: nada que generar) y lleno. Al generar (`POST /flito/lotes`, 201) entrega el detalle y la
// página navega al lote. Los errores de esta modal se quedan DENTRO (`role="alert"`), nunca el error crudo del API.
import { useCallback, useEffect, useState } from 'react';
import {
  MOTIVO_LOTE_LABEL, MOTIVOS_LOTE, VIGENCIA_LOTE_DIAS,
  type LoteDetalle, type MotivoDescarteLote, type PrevisualizacionLote, type SeleccionLote,
} from '@operaciones/shared-types';
import { api, ApiError } from '../../../lib/api';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';

const secundario = 'text-[color:var(--color-text-secondary)]';
const MOTIVOS_DESCARTE = MOTIVOS_LOTE.filter((m): m is MotivoDescarteLote => m !== 'elegible');

/** Copy de un fallo al generar: 422 = ya no entra ninguno; el resto, la frase de la acción (nunca el error crudo). */
function copyFalloGenerar(e: unknown): string {
  if (e instanceof ApiError && e.status === 422) return 'Ya no entra ningún trámite: alguno cambió mientras confirmabas. Revisa el desglose.';
  if (e instanceof ApiError && e.status === 429) return 'Se generaron demasiados lotes seguidos. Espera un momento y vuelve a intentarlo.';
  return 'No se pudo generar el lote. Intenta de nuevo.';
}

export default function ModalGenerarLote({ seleccion, onCerrar, onGenerado }: {
  seleccion: SeleccionLote;
  onCerrar: () => void;
  onGenerado: (lote: LoteDetalle) => void;
}) {
  const [previa, setPrevia] = useState<PrevisualizacionLote | null>(null);
  const [errorPrevia, setErrorPrevia] = useState(false);
  const [intento, setIntento] = useState(0);
  const [generando, setGenerando] = useState(false);
  const [errorGenerar, setErrorGenerar] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setPrevia(null); setErrorPrevia(false);
    api.post<PrevisualizacionLote>('/flito/lotes/previsualizar', { seleccion })
      .then((p) => { if (vivo) setPrevia(p); })
      .catch(() => { if (vivo) setErrorPrevia(true); });
    return () => { vivo = false; };
  }, [seleccion, intento]);

  const generar = useCallback(async () => {
    setGenerando(true); setErrorGenerar(null);
    try {
      onGenerado(await api.post<LoteDetalle>('/flito/lotes', { seleccion }));
    } catch (e) {
      const p = e instanceof ApiError && e.status === 422 ? (e.rawDetails as { previsualizacion?: PrevisualizacionLote } | undefined)?.previsualizacion : undefined;
      if (p) setPrevia(p);
      setErrorGenerar(copyFalloGenerar(e));
    } finally { setGenerando(false); }
  }, [seleccion, onGenerado]);

  const porFiltro = seleccion.tipo === 'filtro';
  const descartes = previa ? MOTIVOS_DESCARTE.filter((m) => (previa.descartes[m] ?? 0) > 0) : [];

  return (
    <FlitModal title="Generar lote para FLIT 2" onClose={onCerrar} cierreBloqueado={generando}>
      <div className="space-y-4" aria-busy={previa === null && !errorPrevia ? true : undefined}>
        {previa === null && !errorPrevia && (
          <div role="status" aria-label="Calculando qué trámites entran al lote" data-kit="esqueleto" className="space-y-2">
            <div className="kit-esqueleto h-6 w-2/3" />
            <div className="kit-esqueleto h-16 w-full" />
          </div>
        )}
        {errorPrevia && (
          <InlineAlert tono="danger" titulo="No pudimos calcular el lote."
            accion={<GradientButton variant="secondary" size="sm" onClick={() => setIntento((n) => n + 1)}>Reintentar</GradientButton>}>
            <p className="m-0">Revisa tu conexión y vuelve a intentarlo.</p>
          </InlineAlert>
        )}
        {previa && (
          <>
            <p className="m-0 text-base" data-testid="lote-k-de-n">
              <strong className="tabular-nums">{previa.k} de {previa.n}</strong>{' '}
              {porFiltro ? 'trámites del filtro actual' : (previa.n === 1 ? 'trámite marcado' : 'trámites marcados')}{' '}
              {previa.k === 1 ? 'entra' : 'entran'} al lote
              {previa.k > 0 && <> ({previa.nCompanias} {previa.nCompanias === 1 ? 'compañía' : 'compañías'})</>}.
            </p>
            {previa.k === 0 ? (
              <InlineAlert tono="info" titulo="Ningún trámite entra al lote.">
                <p className="m-0">Solo entran trámites de FLIT 2 en Asignado, sin otro lote abierto y con al menos un concepto de FLITO (SOAT o impuestos) ya resuelto.</p>
              </InlineAlert>
            ) : (
              <p className={`m-0 text-sm ${secundario}`}>
                FLITO arma el texto y tú lo pegas en FLIT 2, que es quien pasa los trámites a Entregado. El lote vence a los {VIGENCIA_LOTE_DIAS} días.
              </p>
            )}
            {descartes.length > 0 && (
              <div>
                <p className="m-0 mb-1 text-sm font-semibold">Quedan fuera {previa.n - previa.k}:</p>
                <ul className="m-0 list-none space-y-1 p-0" aria-label="Trámites que no entran, por motivo">
                  {descartes.map((m) => (
                    <li key={m} className="flex items-baseline justify-between gap-3 rounded-[9px] border border-[color:var(--color-border)] px-3 py-2 text-sm">
                      <span>{MOTIVO_LOTE_LABEL[m]}</span>
                      <span className="tabular-nums font-semibold">{previa.descartes[m]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {previa.nCompanias > 1 && previa.k > 0 && (
              <p className={`m-0 text-sm ${secundario}`}>
                Mezcla {previa.nCompanias} compañías: en FLIT 2 debe pegarlo un SuperAdmin.
              </p>
            )}
          </>
        )}
        {errorGenerar && <p role="alert" className="m-0 text-sm text-[color:var(--flit-danger-ink)]">{errorGenerar}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton variant="secondary" disabled={generando} onClick={onCerrar}>Cancelar</GradientButton>
          <GradientButton disabled={!previa || previa.k === 0 || generando} onClick={() => void generar()}>
            {generando ? 'Generando…' : previa && previa.k > 0 ? `Generar lote (${previa.k})` : 'Generar lote'}
          </GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
