// FLITO logística — predicados de estado del trámite y normalización de placa, compartidos por el escaneo, las listas, el
// pool y el registro masivo de viajes (HU #14127), para que todos digan lo mismo. Fichero propio: flito-logistica.service.ts
// está contra su techo de líneas.
import { sql, type SQL } from 'drizzle-orm';
import { flitoLogisticaCierresHistoricos, flitoTramites } from '../../db/schema.js';

export const normPlaca = (s: string): string => s.toUpperCase().replace(/[\s-]/g, '');
// HU #13946: un trámite retenido (cliente inactivo) puede llegar o pasar a «Aprobado» en FLIT (el sync escribe
// `flit_estado` en cada update), pero no entra a la consola, ni al escaneo/validación de la LT, ni a las facetas.
export const aprobadoSql = sql`lower(${flitoTramites.flitEstado}) = 'aprobado' AND NOT ${flitoTramites.retenido}`;

/**
 * ADR-0064 (Épica #15055, B2): estados con los que un trámite entra al pool de «Hoy» y al muro de la cuenta, Entregado y
 * Aprobado, no retenido; desde B3 (ADR-0065, R15), también al registro masivo de viajes. `aprobadoSql` NO se amplía: el
 * escaneo, los pendientes y las facetas siguen solo con Aprobado.
 */
export const estadoPoolSql = sql`lower(${flitoTramites.flitEstado}) IN ('entregado', 'aprobado') AND NOT ${flitoTramites.retenido}`;

/** El trámite lo cerró la depuración P-B y nadie lo ha reabierto. Exige `flito_tramites` en el FROM. */
export const cierreHistoricoVivoSql = (): SQL => sql`EXISTS (SELECT 1 FROM ${flitoLogisticaCierresHistoricos} h
  WHERE h.tramite_id = ${flitoTramites.id} AND h.revertido_en IS NULL)`;
