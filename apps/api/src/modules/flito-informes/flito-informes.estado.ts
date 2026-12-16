// Épica #14911 (ADR-0061, PR b) — estado con el que nace un informe (diseño §3.3, RN-INF-2). Función pura.
//
//   manual + modelo sin `requiere_revision` → `generado` (envío habilitado en (c))
//   manual + modelo con `requiere_revision` → `por_revisar` (solo `confirmar` lo pasa a `generado`)
//   programado (cualquier modelo)            → `por_revisar`
import type { EstadoInforme, OrigenInforme } from '@operaciones/shared-types';

export function estadoAlGenerar(e: { origen: OrigenInforme; requiereRevision: boolean }): EstadoInforme {
  if (e.origen === 'programado') return 'por_revisar';
  return e.requiereRevision ? 'por_revisar' : 'generado';
}
