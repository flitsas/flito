// Épica #14783 (ADR-0052, decisión 5; corrige la Épica #14707 / ADR-0049; R4 del 1-dic-2026) — los soportes vigentes
// de un SOAT o impuesto que pasa a `descartado` por trámite muerto pasan a `flito_soportes.descartado = true`: el hash
// queda libre en el dedup (`facturaDuplicada`, `hashReciboYaCargado`, `duplicadoPorHash`), salen de los listados y el
// archivo se conserva (no va a borrados pendientes). NO va a la evidencia: no es un retiro, el documento ya no vale.
//
//   · Alcance (R4): solo si la vigencia del trámite muerto LIBERA PAGOS (`vigenciaLiberaPagos`: anulado | abortado). Un
//     revocado conserva sus soportes vigentes igual que conserva lo cobrado (D11/D8): la guarda vive AQUÍ, un solo sitio.
//   · Excluidos: los documentos de conciliación (`NO_ES_DE_CONCILIACION`, el mismo predicado que el saneo histórico
//     0325 — su test lo fija cláusula a cláusula) y los retirados (`soporteVigenteEn`: son evidencia).
//   · Lo llaman `descarte-soat.ts` (`marcarDescartado`) y `descarte-impuesto.ts` (tras la guarda D5). El orquestador solo
//     lleva el conteo a su traza (`soportesDescartados`, sin PII).
import { sql, type SQL } from 'drizzle-orm';
import { vigenciaLiberaPagos, type MotivoDescarte } from '@operaciones/shared-types';
import { soporteVigenteEn } from '../../shared/soportes/soporte-vigente.js';
import type { Tx } from './descarte-comun.js';

/**
 * Cláusulas que hacen que un soporte (alias `sp`) NO sea del flujo de conciliación, en el texto LITERAL de la 0325:
 * `conciliacion_boleta_id` nulo (el `origen: 'conciliacion'` de `SoporteVista`) y sin referencias desde
 * `flito_comprobantes` (cualquier estado: el `origen: 'comprobante'`), `flito_organismo_pagos` ni
 * `flito_bolsas_unicas_movimientos` (las FKs RESTRICT hacia `flito_soportes`). `flito_soportes.origen` no existe.
 */
export const CLAUSULAS_NO_CONCILIACION: readonly string[] = [
  'sp.conciliacion_boleta_id IS NULL',
  'NOT EXISTS (SELECT 1 FROM flito_comprobantes c WHERE c.soporte_id = sp.id OR c.soporte_aplicado_id = sp.id)',
  'NOT EXISTS (SELECT 1 FROM flito_organismo_pagos op WHERE op.soporte_id = sp.id)',
  'NOT EXISTS (SELECT 1 FROM flito_bolsas_unicas_movimientos bm WHERE bm.soporte_id = sp.id)',
];

/** Predicado (alias `sp`): el soporte NO es de conciliación. Texto fijo del código, sin datos de usuario. */
export const NO_ES_DE_CONCILIACION = (): SQL => sql.raw(`(${CLAUSULAS_NO_CONCILIACION.join(' AND ')})`);

/** Su negación: el soporte SÍ es del flujo de conciliación (lo gobierna D11). */
export const SOPORTE_DE_CONCILIACION = (): SQL => sql`NOT ${NO_ES_DE_CONCILIACION()}`;

/**
 * Descarta los soportes vigentes de un SOAT o impuesto descartado por un trámite muerto que libera pagos (anulado |
 * abortado). Revocado → 0, sin tocar nada. Devuelve cuántos.
 */
export async function descartarSoportesDelRegistroEnTx(
  tx: Tx,
  padre: { soatId: string } | { impuestoId: string },
  motivo: MotivoDescarte,
): Promise<number> {
  if (!vigenciaLiberaPagos(motivo)) return 0;
  const delPadre = 'soatId' in padre ? sql`sp.soat_id = ${padre.soatId}` : sql`sp.impuesto_id = ${padre.impuestoId}`;
  const filas = await tx.execute(sql`UPDATE flito_soportes sp SET descartado = true
    WHERE ${delPadre} AND ${soporteVigenteEn('sp')} AND ${NO_ES_DE_CONCILIACION()}
    RETURNING sp.id`);
  return (filas as unknown as unknown[]).length;
}
