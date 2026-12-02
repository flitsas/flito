// Épica #14783 (ADR-0052, decisión 1) — la limpieza que `reversarEnTx` NO hace cuando Eliminar o la reversa retiran el
// comprobante que sostenía el estado del impuesto. Diseño §«Eliminar con cambio de estado» y §«Reversar retira a evidencia».
//
//   · Pago/caja que sostenía `pagado` → `solicitado` vía `reversarEnTx` (historial de estado, audit y la devolución a la
//     bolsa de 14815 con `bolsaAlReversarImpuesto`) + `pagado_en`, `valor_pagado`, `marcado_por_diferencia`. Se conservan
//     `enviado_*` (`solicitado` = en gestión) y la liquidación.
//   · Única liquidación de un `solicitado` (`pierde_liquidacion`): excepción explícita a RN-R4 generalizada. Sigue
//     `solicitado`; `liquidado_en`/`valor_liquidado` a NULL y fila de historial `campo = 'liquidado_en'`.
import { eq } from 'drizzle-orm';
import { EstadoImpuesto } from '@operaciones/shared-types';
import type { db } from '../../db/client.js';
import { flitoImpuestos, flitoTramiteHistorial } from '../../db/schema.js';
import type { ImpuestoCtx } from './flito-factura-venta.service.js';
import { reversarEnTx } from './flito-impuestos.service.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Lo que el impuesto deja de saber de su pago cuando se retira el comprobante que lo sostenía. */
export async function limpiarPagoEnTx(tx: Tx, impuestoId: string): Promise<void> {
  await tx.update(flitoImpuestos).set({ pagadoEn: null, valorPagado: null, marcadoPorDiferencia: false, updatedAt: new Date() })
    .where(eq(flitoImpuestos.id, impuestoId));
}

/** Pago/caja que sostenía `pagado`: vuelve a `solicitado` (con la devolución a la bolsa de 14815) y limpia el pago. */
export async function devolverImpuestoASolicitadoEnTx(
  tx: Tx, imp: Pick<typeof flitoImpuestos.$inferSelect, 'id' | 'estado'>, motivoTexto: string, ctx: ImpuestoCtx,
): Promise<void> {
  await reversarEnTx(tx, imp, EstadoImpuesto.SOLICITADO, motivoTexto, ctx);
  await limpiarPagoEnTx(tx, imp.id);
}

/** Sin liquidación vigente: `liquidado_en`/`valor_liquidado` a NULL y su fila de historial en el trámite dueño. */
export async function limpiarLiquidacionEnTx(tx: Tx, impuestoId: string, actor: { userId: number | null }): Promise<void> {
  const [imp] = await tx.select({ tramiteId: flitoImpuestos.tramiteId, liquidadoEn: flitoImpuestos.liquidadoEn })
    .from(flitoImpuestos).where(eq(flitoImpuestos.id, impuestoId)).limit(1);
  if (!imp || imp.liquidadoEn === null) return;
  await tx.update(flitoImpuestos).set({ liquidadoEn: null, valorLiquidado: null, updatedAt: new Date() })
    .where(eq(flitoImpuestos.id, impuestoId));
  await tx.insert(flitoTramiteHistorial).values({
    tramiteId: imp.tramiteId, campo: 'liquidado_en', valorAnterior: imp.liquidadoEn.toISOString(), valorNuevo: null,
    origen: 'usuario', usuarioId: actor.userId,
  });
}
