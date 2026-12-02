// Épica #14783 (ADR-0052, decisión 2) — la reversa manual del impuesto RETIRA a evidencia el comprobante que deja de
// sostener el estado. Diseño: §«Reversar retira a evidencia» y §«Devolución a la bolsa (R5)».
//
// Envoltorio de `reversarEnTx` (no lo copia: la devolución a la bolsa de 14815, `bolsaAlReversarImpuesto`, sigue ahí).
// La desaplicación de conciliación (HU #13903) NO pasa por aquí: llama a `reversarEnTx` directo y no retira (D-5).
//
// ORDEN DE LOCKS (R5, ADR-0053 D3; el mismo del núcleo de cambio de soportes y de los embudos de 14815):
//   1. el trámite dueño `FOR UPDATE` (`bloquearTramite`, directo: nunca SHARE para subirlo después);
//   2. desde `pagado` hacia otro estado, las bolsas del ítem (`exigirDescuentoDeItemReversible`): 409 `periodo_cerrado`
//      ANTES de la primera escritura;
//   3. el impuesto `FOR UPDATE`; 4. los soportes a retirar `FOR UPDATE`; 5. la fila del outbox `FOR UPDATE`.
// Después, sin escribir aún: en vuelo → 409 `envio_en_curso`; ya salió sin `confirmarIrreversible` → 409
// `confirmacion_requerida` (`advertencias: ['ya_enviado_a_flit']`). Luego retiro → cancelación del envío pendiente →
// `reversarEnTx` → limpieza adicional (P-18: hacia `pendiente` también la liquidación).
import { eq, inArray } from 'drizzle-orm';
import { CodigoErrorCambioSoporte, ConceptoCosto, EstadoImpuesto } from '@operaciones/shared-types';
import type { db } from '../../db/client.js';
import { flitoImpuestos, flitoSoportes } from '../../db/schema.js';
import { retirarSoporteEnTx } from '../../shared/soportes/soporte-retiro.js';
import { papelDe, papelesQueRetira, retiroAlReversar } from '../../shared/soportes/soportes-cambiabilidad.js';
import { exigirImpuestoVigente } from '../../shared/tramite-vigente.js';
import { exigirDescuentoDeItemReversible } from '../flito-bolsas/flito-bolsas.descuento-pago.js';
import { bloquearTramite } from '../finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js';
import { CambioSoporteError, tiposConAdaptador } from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';
import { resolverContexto, tramitesDelHistorial } from '../flito-soportes-cambio/flito-soportes-cambio.contexto.js';
import { ImpuestoError, type ImpuestoCtx } from './flito-factura-venta.service.js';
import { bloquearEnvioEnTx, cancelarEnvioPendienteEnTx } from './flito-impuestos.envio-cancelacion.js';
import { reversarEnTx } from './flito-impuestos.service.js';
import { limpiarLiquidacionEnTx, limpiarPagoEnTx } from './flito-impuestos.soporte-retiro.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Impuesto = typeof flitoImpuestos.$inferSelect;

export interface OpcionesReversa { confirmarIrreversible?: boolean }

/** Pasos 1 y 2 del orden de locks: trámite dueño y, si la reversa mueve dinero, las bolsas del ítem. */
async function prefijoDeLocks(tx: Tx, imp: Pick<Impuesto, 'id' | 'estado' | 'tramiteId'>, destino: EstadoImpuesto): Promise<void> {
  await bloquearTramite(tx, imp.tramiteId);
  if (imp.estado === EstadoImpuesto.PAGADO && destino !== EstadoImpuesto.PAGADO) {
    await exigirDescuentoDeItemReversible(tx, { concepto: ConceptoCosto.IMPUESTO, registroId: imp.id, tramiteId: imp.tramiteId });
  }
}

/**
 * La reversa con retiro, dentro de la tx de quien llama. `imp0` es la lectura previa (sin bloqueo): el estado real se
 * relee con el impuesto bloqueado. Devuelve la fila final (con la limpieza ya aplicada).
 */
export async function reversarConRetiroEnTx(
  tx: Tx, imp0: Pick<Impuesto, 'id' | 'estado' | 'tramiteId'>, destino: EstadoImpuesto, motivo: string | null, ctx: ImpuestoCtx,
  o: OpcionesReversa = {},
): Promise<Impuesto> {
  await prefijoDeLocks(tx, imp0, destino);
  const [imp] = await tx.select().from(flitoImpuestos).where(eq(flitoImpuestos.id, imp0.id)).for('update');
  if (!imp) throw new ImpuestoError(404, 'El impuesto no existe');
  exigirImpuestoVigente(imp);
  if (imp.estado === destino) throw new ImpuestoError(400, 'El impuesto ya está en ese estado');

  // Qué se retira: la MISMA función del aviso del GET (solo soportes cambiables, con adaptador).
  const plan = (await retiroAlReversar(tx, { tipo: 'impuesto', id: imp.id, estado: imp.estado }, tiposConAdaptador()))
    .find((r) => r.destino === destino);
  const ids = plan?.soportes.map((s) => s.id) ?? [];
  const soportes = ids.length === 0 ? [] : await tx.select({
    id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo, soatId: flitoSoportes.soatId,
    impuestoId: flitoSoportes.impuestoId, derechoId: flitoSoportes.derechoId,
  }).from(flitoSoportes).where(inArray(flitoSoportes.id, ids)).orderBy(flitoSoportes.id).for('update');
  const retiraPago = soportes.some((s) => papelDe(s.tipo) === 'pago');

  let yaEnviadoAFlit = false;
  if (retiraPago) {
    yaEnviadoAFlit = (await bloquearEnvioEnTx(tx, imp.id))?.salio ?? false; // 409 envio_en_curso si está en vuelo
    if (yaEnviadoAFlit && o.confirmarIrreversible !== true) {
      throw new CambioSoporteError(409, CodigoErrorCambioSoporte.CONFIRMACION_REQUERIDA,
        'El comprobante ya se envió a FLIT: confirma que FLIT conserva lo recibido', { advertencias: ['ya_enviado_a_flit'] });
    }
  }

  if (soportes.length > 0) {
    const ctxR = await resolverContexto(tx, { contexto: 'impuesto', id: imp.id });
    const actor = { userId: ctx.userId, username: ctx.username };
    for (const s of soportes) {
      await retirarSoporteEnTx(tx, {
        soporte: s, accion: 'eliminado', via: 'reversa', contexto: 'impuesto', tramiteId: imp.tramiteId, vigente: null,
        yaEnviadoAFlit: yaEnviadoAFlit && papelDe(s.tipo) === 'pago', actor,
        tramitesHistorial: ctxR ? await tramitesDelHistorial(tx, s, ctxR) : [imp.tramiteId],
      });
    }
    if (retiraPago) await cancelarEnvioPendienteEnTx(tx, imp.id, ctx); // ya salió → no-op (D2)
  }

  await reversarEnTx(tx, imp, destino, motivo, ctx);
  const papeles = papelesQueRetira('impuesto', imp.estado, destino);
  if (papeles.includes('pago')) await limpiarPagoEnTx(tx, imp.id);
  if (papeles.includes('liquidacion')) await limpiarLiquidacionEnTx(tx, imp.id, ctx); // P-18
  const [fin] = await tx.select().from(flitoImpuestos).where(eq(flitoImpuestos.id, imp.id));
  return fin!;
}
