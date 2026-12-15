// ADR-0064 (Épica #15055, B2) — ¿Gestiona FLITO la logística de ESTE trámite? La ÚNICA definición del módulo.
//
// Sí, si su compañía la tiene encendida (`logistica_autogestionable = false`) o si el trámite tiene una excepción de
// logística viva en `flito_excepciones_autogestion` («Agregar a la cuenta» en el muro, o el desbloqueo de Trámites). La
// condición de «excepción viva» y la regla en memoria (`gestionaLogistica`) son las de la liquidación: lo que entra a la
// cuenta es lo que se cobra.
//
// Archivo hoja: lo importan `flito-logistica.base.ts` y `flito-logistica.elegibilidad.ts` (que los reexporta), así que no
// importa nada del módulo en tiempo de ejecución.
//
// Uso: estas condiciones van en un WHERE, o proyectadas en un SELECT que tenga algún JOIN. Drizzle quita el nombre de la
// tabla a las columnas proyectadas por un SELECT de una sola tabla, y la subconsulta correlacionada dejaría de serlo.
import { inArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { clients, flitoExcepcionesAutogestion, flitoTramites } from '../../db/schema.js';
import { excepcionLogisticaViva } from '../flito-liquidacion/gestiona-logistica.js';
import type { DbOrTx } from './flito-logistica.base.js';

export { gestionaLogistica } from '../flito-liquidacion/gestiona-logistica.js';

/** El trámite tiene una excepción de logística viva. Exige `flito_tramites` en el FROM. */
export const excepcionLogisticaVivaSql = (): SQL =>
  sql`EXISTS (SELECT 1 FROM ${flitoExcepcionesAutogestion} WHERE ${excepcionLogisticaViva()})`;

/**
 * FLITO gestiona la logística del trámite. `autogestionable`: la columna de su compañía, por defecto la de `clients` en el
 * FROM. Sin compañía vale NULL, también con una excepción viva: en un WHERE queda fuera.
 */
export const tramiteGestionadoSql = (autogestionable: SQL | AnyColumn = clients.logisticaAutogestionable): SQL =>
  sql`(${autogestionable} = false OR (${autogestionable} AND ${excepcionLogisticaVivaSql()}))`;

/** El proveedor VIGENTE del trámite (§Reglas 4): el de su compañía si FLITO lo gestiona; si no, ninguno. */
export const proveedorVigenteTramiteSql = (): SQL<string | null> =>
  sql<string | null>`CASE WHEN ${tramiteGestionadoSql()} THEN ${clients.flitoProveedorLogisticaId} END`;

/**
 * La compañía tiene logística que gestionar: encendida, o apagada con algún trámite agregado a la cuenta. Es el criterio
 * por trámite llevado a lo que solo conoce la compañía (programar una entrega, su libreta de direcciones). No dice que
 * TODOS sus trámites se gestionen: eso lo exige `exigirDocumentosGestionados` sobre los documentos que se mueven.
 */
export const companiaConLogisticaSql = (
  companiaId: SQL | AnyColumn = clients.id, autogestionable: SQL | AnyColumn = clients.logisticaAutogestionable,
): SQL => sql`(${autogestionable} = false OR EXISTS (SELECT 1 FROM ${flitoExcepcionesAutogestion}
  JOIN ${flitoTramites} ON ${excepcionLogisticaViva()} WHERE ${flitoTramites.companiaId} = ${companiaId}))`;

/**
 * De estos trámites, los que tienen una excepción de logística viva. Para decidir en memoria con `gestionaLogistica`,
 * DESPUÉS de bloquear la compañía: revocar la excepción espera ese bloqueo (`revocar`), así que lo leído no cambia.
 */
export async function tramitesConExcepcionLogistica(exec: DbOrTx, tramiteIds: readonly string[]): Promise<Set<string>> {
  const unicos = [...new Set(tramiteIds)];
  if (!unicos.length) return new Set();
  const filas = await exec.select({ id: flitoTramites.id }).from(flitoTramites)
    .innerJoin(flitoExcepcionesAutogestion, excepcionLogisticaViva()).where(inArray(flitoTramites.id, unicos));
  return new Set(filas.map((f) => f.id));
}
