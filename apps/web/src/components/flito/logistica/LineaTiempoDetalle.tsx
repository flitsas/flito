// Sección «Línea de tiempo» del detalle de un trámite (HU #14126). Reemplaza la bitácora
// del DetalleModal. Contrato de lectura: docs/diseno/hu-14124-linea-tiempo.md.
// Sin ruta ni PageSlug. El padre no la monta sin `logistica.documento.ver`; un 403 la oculta.

import LineaTiempo, { EsqueletoLinea, useLineaTiempo } from './LineaTiempo';
import { flitBtnSecondary, flitBtnSecondaryStyle } from '../../flit/flitPageKit';

// Épica #15021, bloque 5 (delta §9.2): la carga y los hitos son los de `LineaTiempo` (un solo componente con
// «Historial»). Este detalle conserva su sección, sus vacíos y su error.
const SECUNDARIO = { color: 'var(--color-text-secondary)' } as const;
const MUTED = { color: 'var(--color-text-tertiary)' } as const;
const PELIGRO = { color: 'var(--kit-rojo-texto)' } as const;

const VACIO_SIN_DOCUMENTO = 'Aún no hay recorrido de esta licencia. Lo verá usted aquí cuando el mensajero la recoja en el organismo.';
const VACIO_SIN_HITOS = 'Esta licencia no tiene hitos registrados. Lo verá usted aquí cuando se registre un movimiento.';
const ERROR_CARGA = 'No se pudo cargar el recorrido. Inténtelo de nuevo.';

export default function LineaTiempoDetalle({ tramiteId, fecha }: {
  tramiteId: string;
  /** El `fecha()` del modal: `toLocaleString` es-CO, dateStyle y timeStyle short. */
  fecha: (iso: string | null) => string;
}) {
  const { datos, fase, reintentar } = useLineaTiempo(tramiteId);
  if (fase === 'prohibido') return null;
  const hitos = datos?.hitos ?? [];

  return (
    <section aria-labelledby="linea-tiempo-detalle-titulo" className="mt-4">
      <h3 id="linea-tiempo-detalle-titulo" className="mb-2 text-xs font-bold uppercase tracking-wide" style={SECUNDARIO}>
        Línea de tiempo
      </h3>

      {fase === 'cargando' && <EsqueletoLinea etiqueta="Cargando la línea de tiempo." />}

      {fase === 'error' && (
        <div>
          <p role="alert" className="text-sm" style={PELIGRO}>{ERROR_CARGA}</p>
          <button type="button" className={`${flitBtnSecondary} mt-2`} style={flitBtnSecondaryStyle} onClick={reintentar}>
            Reintentar
          </button>
        </div>
      )}

      {fase === 'lista' && hitos.length === 0 && (
        <p className="text-sm" style={MUTED}>
          {datos?.documentoId === null ? VACIO_SIN_DOCUMENTO : VACIO_SIN_HITOS}
        </p>
      )}

      {fase === 'lista' && hitos.length > 0 && <LineaTiempo hitos={hitos} fecha={fecha} />}
    </section>
  );
}
