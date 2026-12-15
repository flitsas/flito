// Rótulo de un evento del recorrido de una LT, por TIPO de evento (no por estado).
// Compartido por la línea de tiempo del trámite y la bitácora del acta (sin duplicar el mapeo).

import {
  ESTADO_DOCUMENTO_LOGISTICA_LABEL,
  ESTADO_LOGISTICA_SIMPLE_LABEL,
  ETIQUETA_CIERRE_HISTORICO,
  simplificarEstadoLogistica,
  type EstadoDocumentoLogistica,
} from '@operaciones/shared-types';

// Épica #15021 (ADR-0062, diseño §3.6, §3.7 y §3.10): la recogida del día, la depuración y el traslado del cobro. Estos
// eventos no cambian el estado (o lo dejan igual): rotularlos por el estado los confundiría con el paso anterior. Mismo
// vocabulario que «Hoy».
const ROTULO_RECOGIDA = new Map<string, string>([
  ['enviado_a_ot', 'Mandado a recoger en una OT'],
  ['devuelto_de_ot', 'Salió de la OT y volvió a pendientes'],
  ['exclusion_revertida', 'Volvió a pendientes'],
  ['cierre_historico', ETIQUETA_CIERRE_HISTORICO],
  ['cierre_historico_revertido', 'Se reabrió el cierre de la depuración'],
  ['cobro_trasladado', 'Traslado del cobro'],
]);

function etiquetaDocumento(estado: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(ESTADO_DOCUMENTO_LOGISTICA_LABEL, estado)) return null;
  return ESTADO_DOCUMENTO_LOGISTICA_LABEL[estado as EstadoDocumentoLogistica];
}

/** Nunca la clave cruda (`en_acta`, `recogida`). Llegada y anulación ganan al estado. */
export function rotuloEvento(evento: { tipo: string | null; estadoNuevo: string }): string {
  if (evento.tipo === 'llegada') return 'Llegada a FLIT';
  // Varios eventos escriben el mismo estado sin cambiarlo (acta, destino): rotular por tipo
  // evita líneas idénticas seguidas.
  if (evento.tipo === 'acta_organismo') return 'Acta de organismo firmada';
  if (evento.tipo === 'destino_registrado') return 'Destino registrado';
  if (evento.tipo === 'acta_flit') return 'Acta hacia FLIT';
  if (evento.tipo === 'acta_cliente') return 'Acta a cliente generada';
  // «Lo gestiona el cliente» deja el documento en `gestion_cliente`; «Llega por correo a FLIT» no le cambia el estado.
  if (evento.tipo === 'exclusion_creada') {
    return evento.estadoNuevo === 'gestion_cliente' ? ESTADO_DOCUMENTO_LOGISTICA_LABEL.gestion_cliente : 'Llega por correo a FLIT';
  }
  const deLaRecogida = evento.tipo ? ROTULO_RECOGIDA.get(evento.tipo) : undefined;
  if (deLaRecogida) return deLaRecogida;
  if (evento.estadoNuevo === 'anulado' || evento.tipo === 'anulacion') return 'Anulado';
  return etiquetaDocumento(evento.estadoNuevo)
    ?? ESTADO_LOGISTICA_SIMPLE_LABEL[simplificarEstadoLogistica(evento.estadoNuevo)];
}
