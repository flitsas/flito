// FLITO — resolución de la bolsa de COMPAÑÍA que paga un concepto (HU #13902, Feature #13886, ADR-0029).
//
// Regla 3 del gancho de descuento: `flito_tramites.compania_id` → la bolsa con `alcance='compania'`,
// `activa`, cuyo `_conceptos` contiene el concepto. La bolsa sale BLOQUEADA (`FOR UPDATE`): quien llama
// ya tiene el comprobante y el trámite bloqueados, así que el orden de locks es
// comprobante → trámite → bolsa compañía (→ bolsa tránsito, HU-H). Ver RN-A4 de `flito-bolsas.libro.ts`.
// Bug #14815 (D.4): una compañía puede tener VARIAS bolsas; la que paga es la ACTIVA que cubre el concepto
// (a lo sumo una, `uq_flito_bolsas_unicas_conceptos_activo`). La firma no cambia.
//
// No lanza por negocio: sin bolsa, inactiva o concepto sin marcar devuelve el motivo de omisión (D10, sin alerta).
import { and, desc, eq } from 'drizzle-orm';
import type { MotivoOmisionDescuento } from '@operaciones/shared-types';
import { flitoBolsasUnicas, flitoBolsasUnicasCobertura } from '../../db/schema.js';
import {
  bolsaBloqueadaPorId, bolsaCompaniaPorConceptoBloqueada, type BolsaEnLibro, type ResolucionBolsaCompania, type Tx,
} from './flito-bolsas.libro.js';

/** Sus motivos son un subconjunto de `MotivoOmisionDescuento` (lo comprueba el tipo de abajo). */
export type ResolucionBolsa = ResolucionBolsaCompania;
type _MotivosCompatibles = Extract<ResolucionBolsa, { motivo: string }>['motivo'] extends MotivoOmisionDescuento ? true : never;
export const MOTIVOS_COMPATIBLES: _MotivosCompatibles = true;

/** La bolsa de la compañía que cubre `concepto`, bloqueada; o por qué no hay ninguna. */
export async function bolsaCompaniaPara(tx: Tx, companiaId: number, concepto: string): Promise<ResolucionBolsa> {
  return bolsaCompaniaPorConceptoBloqueada(tx, companiaId, concepto);
}

export type ResolucionBolsaTransito =
  | { bolsa: BolsaEnLibro & { nombre: string }; motivo?: undefined }
  | { bolsa?: undefined; motivo: Extract<MotivoOmisionDescuento, 'sin_bolsa' | 'inactiva'> };

/**
 * HU #13906 (Feature #13887, D3): la bolsa de TRÁNSITO cuya cobertura ACTIVA contiene el par
 * (secretaría, concepto), bloqueada; o por qué no hay ninguna. `uq_flito_bolsas_unicas_cobertura_activa`
 * garantiza como mucho una activa por par; las inactivas pueden repetirlo y solo dan el motivo.
 * La cobertura se lee sin lock y la bolsa se bloquea después y se re-comprueba activa: inactivar toma
 * el mismo `FOR UPDATE` antes de tocar la cobertura, así que tras el lock el estado es el definitivo.
 */
export async function bolsaTransitoPara(tx: Tx, organismoCodigo: string, concepto: string): Promise<ResolucionBolsaTransito> {
  const [par] = await tx.select({ bolsaId: flitoBolsasUnicasCobertura.bolsaId, nombre: flitoBolsasUnicas.nombre })
    .from(flitoBolsasUnicasCobertura)
    .innerJoin(flitoBolsasUnicas, eq(flitoBolsasUnicas.id, flitoBolsasUnicasCobertura.bolsaId))
    .where(and(
      eq(flitoBolsasUnicas.alcance, 'transito'),
      eq(flitoBolsasUnicasCobertura.organismoCodigo, organismoCodigo),
      eq(flitoBolsasUnicasCobertura.concepto, concepto),
    ))
    .orderBy(desc(flitoBolsasUnicasCobertura.activa))
    .limit(1);
  if (!par) return { motivo: 'sin_bolsa' };
  const bolsa = await bolsaBloqueadaPorId(tx, par.bolsaId);
  if (!bolsa) return { motivo: 'sin_bolsa' };
  if (!bolsa.activa) return { motivo: 'inactiva' };
  return { bolsa: { ...bolsa, nombre: par.nombre ?? '' } };
}
