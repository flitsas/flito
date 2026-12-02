// Épica #14783 (ADR-0052, decisión 1) — la limpieza que `reversarEnTx` NO hace cuando Eliminar retira la factura que
// sostenía el `pagado` de un SOAT. Diseño §«Eliminar con cambio de estado». Vive aquí y no en `flito-soat.service.ts`
// porque el servicio tiene techo congelado de líneas.
//
//   · `reversarEnTx` deja el historial de estado («Reversa: Comprobante eliminado: …»), la guarda
//     `hayOtroAbiertoAlReabrir` y la devolución a la bolsa de 14815 (`bolsaAlReversarSoat`).
//   · Aquí, además: `pagado_en` y `valor_pagado` a NULL. NO se tocan `numero_poliza`, `poliza_runt` ni las vigencias
//     (igual que la reversa a Pendiente de hoy; R-10).
import { eq } from 'drizzle-orm';
import { EstadoSoat } from '@operaciones/shared-types';
import type { db } from '../../db/client.js';
import { flitoSoat } from '../../db/schema.js';
import { reversarEnTx } from './flito-soat.service.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Lo que el SOAT deja de saber de su pago cuando se retira la factura que lo sostenía. Devuelve la fila final. */
export async function limpiarPagoSoatEnTx(tx: Tx, soatId: string): Promise<typeof flitoSoat.$inferSelect> {
  const [fila] = await tx.update(flitoSoat).set({ pagadoEn: null, valorPagado: null, updatedAt: new Date() })
    .where(eq(flitoSoat.id, soatId)).returning();
  return fila!;
}

/** Factura que sostenía `pagado`: vuelve a `solicitado` (con la devolución a la bolsa de 14815) y limpia el pago. */
export async function devolverSoatASolicitadoEnTx(
  tx: Tx, soat: Pick<typeof flitoSoat.$inferSelect, 'id' | 'estado'>, motivoTexto: string,
  ctx: { userId: number; username: string },
): Promise<void> {
  await reversarEnTx(tx, soat, EstadoSoat.SOLICITADO, motivoTexto, ctx);
  await limpiarPagoSoatEnTx(tx, soat.id);
}
