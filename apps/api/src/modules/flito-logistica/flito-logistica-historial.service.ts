// FLITO Logística — historial por placa (Épica #15021, bloque 5, delta §5.2). Contrato: `flito-logistica-historial.ts`
// de shared-types; ruta: `flito-logistica-historial.routes.ts`.
//
// F0 (contract-first): STUB. `buscarHistorialPlaca` responde 501 hasta la tanda 2, que implementa la búsqueda:
//   · universo: los trámites de la consola (`clients.logistica_autogestionable = false`) aprobados hoy (`aprobadoSql`)
//     o con algún documento de logística, con `condicionTramitesLogistica(alcance)`;
//   · coincidencia por la expresión del buscador de la consola sobre `vehicles.plate`, orden
//     `COALESCE(fecha_aprobacion, created_at) DESC, id DESC` y `LIMIT MAX_TRAMITES_HISTORIAL + 1` → `truncado`;
//   · cinco lecturas sin N+1 (ids, filas de la tabla, documentos, actas y tramos, último movimiento), y el destino y los
//     días de cada documento;
//   · [P-B5-1] sin línea de tiempo: viaja `ultimoMovimientoEn` y la línea se pide al abrir el acordeón;
//   · `actas` en `null` sin `logistica.actas.listar` y `viajes` en `null` sin `logistica.consola.ver` (§5.1).
// El registro en `pii_access_log` lo hace la ruta, no este servicio. Logs: conteos e ids; nunca la placa.
import type { HistorialPlacaRespuesta } from '@operaciones/shared-types';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { LogisticaError } from './flito-logistica.base.js';

/** `resource_tipo` de la búsqueda en `pii_access_log` (§5.2). */
export const RECURSO_HISTORIAL_PLACA = 'flito_logistica_historial_placa';

/** F0: la búsqueda aún no existe. Desaparece en la tanda 2. */
export class HistorialPlacaPendienteError extends LogisticaError {
  constructor() { super('El historial por placa aún no está disponible.', 501); }
}

/**
 * Los trámites de esa placa dentro del alcance del usuario. `placa` llega normalizada y validada por la ruta
 * ([P-B5-2]). F0: stub que responde 501.
 */
export async function buscarHistorialPlaca(_placa: string, _alcance: AlcanceResuelto): Promise<HistorialPlacaRespuesta> {
  throw new HistorialPlacaPendienteError();
}
