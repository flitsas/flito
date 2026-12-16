// Épica #14783 (ADR-0052, decisión 4 y D5) — impuesto COMPARTIDO entre trámites «hermanos».
//
// Dos trámites son hermanos del impuesto de A cuando comparten vehículo (`vehiculo_id`, P-13), organismo, número de
// documento del comprador principal (`flito_compradores.orden = 0`, P-12; tipo de documento comodín mientras sea NULL,
// P-14) y año gravable (año de `COALESCE(fecha_creacion_flit, created_at)` en hora de Colombia, P-15).
//   · Sin llave no hay hermanos (comprador principal ausente, enmascarado o purgado): vale la regla 1:1; para la regla
//     de vivo falla cerrado (solo su trámite).
//   · La CTE compara el documento DENTRO de SQL y no lo proyecta: no hay lectura PII hacia afuera (AGENTS §16).
//   · Visibilidad (pertenencia, evidencia, historial, `heredadoDe`): solo la MISMA compañía, ambas `compania_id` no NULL.
//     Los hermanos de otra compañía solo cuentan para la regla de vivo del contexto `impuesto` (sin ids hacia afuera).
//   · D5: `impuestoConHermanoNoMuerto` es la guarda de `flito-sync/descarte-impuesto.ts` — el impuesto no se descarta
//     mientras viva un hermano (en curso o completado) de la misma compañía.
// Diseño: docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«Impuesto compartido».
import { sql, type SQL } from 'drizzle-orm';
import type { db } from '../../db/client.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Cualquier ejecutor de lectura: la conexión o una transacción. */
export type Lector = typeof db | Tx;

/**
 * Núcleo de llaves: `tA` = trámite dueño del impuesto `i`, `tB` = candidato. `extra` añade condiciones sobre tA/tB
 * (p. ej. la misma compañía). Devuelve la cláusula `FROM … WHERE` lista para un SELECT.
 */
function nucleoHermanos(extra: SQL): SQL {
  return sql`FROM flito_impuestos i
    JOIN flito_tramites tA    ON tA.id = i.tramite_id
    JOIN flito_tramites tB    ON tB.vehiculo_id = tA.vehiculo_id AND tB.organismo_codigo = tA.organismo_codigo AND tB.id <> tA.id
    JOIN flito_compradores cA ON cA.tramite_id = tA.id AND cA.orden = 0
    JOIN flito_compradores cB ON cB.tramite_id = tB.id AND cB.orden = 0
                             AND regexp_replace(cB.numero_documento, '\\D', '', 'g') = regexp_replace(cA.numero_documento, '\\D', '', 'g')
                             AND regexp_replace(cA.numero_documento, '\\D', '', 'g') <> ''
                             AND (cB.tipo_documento IS NULL OR cA.tipo_documento IS NULL OR cB.tipo_documento = cA.tipo_documento)
   WHERE extract(year FROM COALESCE(tB.fecha_creacion_flit, tB.created_at) AT TIME ZONE 'America/Bogota')
       = extract(year FROM COALESCE(tA.fecha_creacion_flit, tA.created_at) AT TIME ZONE 'America/Bogota')
     AND ${extra}`;
}

const MISMA_COMPANIA = sql`tA.compania_id IS NOT NULL AND tA.compania_id = tB.compania_id`;

const filas = async <T>(lector: Lector, q: SQL): Promise<T[]> => (await lector.execute(q)) as unknown as T[];

/**
 * Todos los trámites hermanos del impuesto (CUALQUIER compañía). Solo para la regla de vivo del contexto `impuesto`
 * (`tramitesTotal` / `tramitesEnCurso`): quien llama no proyecta nada de ellos hacia afuera.
 */
export async function tramitesHermanosDeImpuesto(lector: Lector, impuestoId: string): Promise<string[]> {
  const r = await filas<{ id: string }>(lector, sql`SELECT DISTINCT tB.id ${nucleoHermanos(sql`i.id = ${impuestoId}`)}`);
  return r.map((f) => String(f.id));
}

/** Hermanos de la MISMA compañía (historial de soporte de un impuesto compartido, P-3b). */
export async function tramitesHermanosMismaCompania(lector: Lector, impuestoId: string): Promise<string[]> {
  const r = await filas<{ id: string }>(lector,
    sql`SELECT DISTINCT tB.id ${nucleoHermanos(sql`i.id = ${impuestoId} AND ${MISMA_COMPANIA}`)}`);
  return r.map((f) => String(f.id));
}

/**
 * Impuestos «compartidos» con el trámite B: el de un trámite A hermano de B, de la MISMA compañía que B (ambas no
 * NULL) y mismo año gravable; el impuesto no `descartado`. Lo usan la pertenencia, la evidencia y el historial del
 * contexto `tramite`, y `soportesDeTramite(…, { conHermanos: true })`. `idFlitDueno` = radicado del dueño (no es PII).
 */
export async function impuestosCompartidosConTramite(
  lector: Lector, tramiteId: string,
): Promise<{ impuestoId: string; tramiteDuenoId: string; idFlitDueno: string | null }[]> {
  const r = await filas<{ impuesto_id: string; tramite_id: string; id_flit: string | null }>(lector,
    sql`SELECT DISTINCT i.id AS impuesto_id, tA.id AS tramite_id, tA.id_flit
        ${nucleoHermanos(sql`tB.id = ${tramiteId} AND ${MISMA_COMPANIA} AND i.estado <> 'descartado'`)}`);
  return r.map((f) => ({ impuestoId: String(f.impuesto_id), tramiteDuenoId: String(f.tramite_id), idFlitDueno: f.id_flit }));
}

/**
 * Épica #14682 (§13.3) — {@link impuestosCompartidosConTramite} por LOTE: los mismos hermanos (`nucleoHermanos` +
 * `MISMA_COMPANIA`, impuesto no `descartado`) para N trámites en UNA consulta. `tramiteId` = el trámite B que los
 * hereda. Aditiva: la versión de un trámite no cambia.
 */
export async function impuestosCompartidosConTramites(
  lector: Lector, tramiteIds: readonly string[],
): Promise<{ tramiteId: string; impuestoId: string; tramiteDuenoId: string; idFlitDueno: string | null }[]> {
  if (tramiteIds.length === 0) return [];
  const ids = sql.join(tramiteIds.map((id) => sql`${id}`), sql`, `);
  const r = await filas<{ tramite_b_id: string; impuesto_id: string; tramite_id: string; id_flit: string | null }>(lector,
    sql`SELECT DISTINCT tB.id AS tramite_b_id, i.id AS impuesto_id, tA.id AS tramite_id, tA.id_flit
        ${nucleoHermanos(sql`tB.id IN (${ids}) AND ${MISMA_COMPANIA} AND i.estado <> 'descartado'`)}`);
  return r.map((f) => ({
    tramiteId: String(f.tramite_b_id), impuestoId: String(f.impuesto_id),
    tramiteDuenoId: String(f.tramite_id), idFlitDueno: f.id_flit,
  }));
}

/**
 * D5: ¿el impuesto tiene un hermano NO muerto (`estado IS DISTINCT FROM 'anulado'`: en curso o completado) de la misma
 * compañía? Si sí, `descarte-impuesto.ts` no lo descarta; cuando muere el último hermano, la siguiente pasada sí.
 */
export async function impuestoConHermanoNoMuerto(lector: Lector, impuestoId: string): Promise<boolean> {
  const r = await filas<{ existe: boolean }>(lector, sql`SELECT EXISTS (SELECT 1
    ${nucleoHermanos(sql`i.id = ${impuestoId} AND ${MISMA_COMPANIA} AND tB.estado IS DISTINCT FROM 'anulado'`)}) AS existe`);
  return r[0]?.existe === true;
}
