// Épica #14783 (ADR-0052, decisión 2) — la reversa manual del SOAT RETIRA a evidencia las facturas que dejan de
// sostener el estado. Diseño: §«Reversar retira a evidencia» y §«Devolución a la bolsa (R5)».
//
// Envoltorio de `reversarEnTx` (no lo copia: la devolución a la bolsa de 14815, `bolsaAlReversarSoat`, sigue ahí).
// La desaplicación de conciliación (HU #13903) NO pasa por aquí: llama a `reversarEnTx` directo y no retira (D-5).
// El SOAT no se envía a FLIT: no hay outbox, ni `confirmarIrreversible`, ni 409 `envio_en_curso`.
//
// ORDEN DE LOCKS (R5, ADR-0053 D3; el mismo del núcleo de cambio de soportes):
//   1. los trámites del SOAT `FOR SHARE`, por `id` (el SOAT no tiene trámite dueño: RN-P4 de 14815);
//   2. desde `pagado` hacia otro estado, las bolsas del ítem (`exigirDescuentoDeItemReversible`): 409 `periodo_cerrado`
//      ANTES de la primera escritura;
//   3. el SOAT `FOR UPDATE`; 4. las facturas a retirar `FOR UPDATE`.
// Después: retiro → `reversarEnTx` → limpieza (`pagado_en`, `valor_pagado`; hacia `pendiente` ya la hace `reversarEnTx`).
import { eq, inArray } from 'drizzle-orm';
import { ConceptoCosto, EstadoSoat } from '@operaciones/shared-types';
import type { db } from '../../db/client.js';
import { flitoSoat, flitoSoportes, flitoTramites } from '../../db/schema.js';
import { retirarSoporteEnTx } from '../../shared/soportes/soporte-retiro.js';
import { papelesQueRetira, retiroAlReversar } from '../../shared/soportes/soportes-cambiabilidad.js';
import { exigirDescuentoDeItemReversible } from '../flito-bolsas/flito-bolsas.descuento-pago.js';
import { tiposConAdaptador } from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';
import { resolverContexto, tramitesDelHistorial } from '../flito-soportes-cambio/flito-soportes-cambio.contexto.js';
import { reversarEnTx } from './flito-soat.service.js';
import { exigirSoatVigente, SoatError } from './flito-soat-vigente.js';
import { limpiarPagoSoatEnTx } from './flito-soat.soporte-retiro.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Soat = typeof flitoSoat.$inferSelect;

/**
 * La reversa con retiro, dentro de la tx de quien llama. `soat0` es la lectura previa (sin bloqueo): el estado real se
 * relee con el SOAT bloqueado. Devuelve la fila final (con la limpieza ya aplicada).
 */
export async function reversarConRetiroEnTx(
  tx: Tx, soat0: Pick<Soat, 'id' | 'estado'>, destino: EstadoSoat, motivo: string | null, ctx: { userId: number; username: string },
): Promise<Soat> {
  const ctxR = await resolverContexto(tx, { contexto: 'soat', id: soat0.id });
  for (const id of [...(ctxR?.tramites ?? [])].sort()) {
    await tx.select({ id: flitoTramites.id }).from(flitoTramites).where(eq(flitoTramites.id, id)).for('share');
  }
  if (soat0.estado === EstadoSoat.PAGADO && destino !== EstadoSoat.PAGADO) {
    await exigirDescuentoDeItemReversible(tx, { concepto: ConceptoCosto.SOAT, registroId: soat0.id, tramiteId: null });
  }
  const [soat] = await tx.select().from(flitoSoat).where(eq(flitoSoat.id, soat0.id)).for('update');
  if (!soat) throw new SoatError(404, 'El SOAT no existe');
  exigirSoatVigente(soat);
  if (soat.estado === destino) throw new SoatError(400, 'El SOAT ya está en ese estado');

  // Qué se retira: la MISMA función del aviso del GET (solo soportes cambiables, con adaptador).
  const plan = (await retiroAlReversar(tx, { tipo: 'soat', id: soat.id, estado: soat.estado }, tiposConAdaptador()))
    .find((r) => r.destino === destino);
  const ids = plan?.soportes.map((s) => s.id) ?? [];
  const soportes = ids.length === 0 ? [] : await tx.select({
    id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo, soatId: flitoSoportes.soatId,
    impuestoId: flitoSoportes.impuestoId, derechoId: flitoSoportes.derechoId,
  }).from(flitoSoportes).where(inArray(flitoSoportes.id, ids)).orderBy(flitoSoportes.id).for('update');

  const actor = { userId: ctx.userId, username: ctx.username };
  for (const s of soportes) {
    await retirarSoporteEnTx(tx, {
      soporte: s, accion: 'eliminado', via: 'reversa', contexto: 'soat', tramiteId: null, vigente: null, yaEnviadoAFlit: false,
      actor, tramitesHistorial: ctxR ? await tramitesDelHistorial(tx, s, ctxR) : [],
    });
  }

  const fin = await reversarEnTx(tx, soat, destino, motivo, ctx);
  // Hacia `pendiente` la limpieza del pago ya la hace `reversarEnTx`; hacia `solicitado`/`con_novedad`, aquí.
  const limpia = destino !== EstadoSoat.PENDIENTE && papelesQueRetira('soat', soat.estado, destino).includes('factura_soat');
  return limpia ? limpiarPagoSoatEnTx(tx, soat.id) : fin;
}
