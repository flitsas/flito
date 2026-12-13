// Épica #15021 (ADR-0062 a.5; diseño §3.6.1, D1 y D2) — Los mensajeros de un proveedor para la modal del envío y el
// cambio de mensajero de una OT `enviada`.
//
// La regla de «quién es mensajero» sigue siendo una sola (R14, `flito-logistica.mensajeros.ts`): aquí solo se acota al
// proveedor de la OT (regla de las 17:40: los mensajeros de FLITO no toman OT de recogida).
//
// Alcance (guardas `soloSinEnlaceOProveedor()`): al usuario de un proveedor, solo lo de su proveedor. Lectura fuera de
// alcance = 404 (igual que lo inexistente); escritura fuera de alcance = 403 antes de validar el negocio, también si
// la OT no existe (no revela cuál).
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { CambiarMensajeroCuerpo, MensajerosProveedorDto, OtRecogidaDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoLogisticaRecogidaOts, flitoProveedores, flitoProveedoresLogistica } from '../../db/schema.js';
import { AlcanceAjenoError, condicionPorProveedor } from '../../shared/alcance-filas.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import type { LogisticaCtx } from './flito-logistica.base.js';
import { exigirMensajeroDeOt, mensajerosParaOt } from './flito-logistica.mensajeros.js';
import {
  OtCerradaError, OtIniciadaError, OtLiberadaError, OtNoEncontradaError, ProveedorNoEncontradoError, VersionOtError,
} from './flito-logistica-recogida.errors.js';
import { otsDto } from './flito-logistica-recogida.ots.js';

const O = flitoLogisticaRecogidaOts;

/**
 * `GET /recogida/proveedores/:proveedorId/mensajeros` (D1). `ultimo` = el mensajero de la OT de ese proveedor con el
 * `asignado_en` más reciente (cuenta los cambios D2), solo si sigue en la lista.
 */
export async function mensajerosDeProveedor(proveedorId: string, alcance: AlcanceResuelto): Promise<MensajerosProveedorDto> {
  if (alcance.enlace !== 'ninguno' && (alcance.enlace !== 'proveedor' || alcance.proveedorId !== proveedorId)) {
    throw new ProveedorNoEncontradoError();
  }
  const PL = flitoProveedoresLogistica;
  const [proveedor] = await db.select({ id: PL.id, nombre: flitoProveedores.nombre }).from(PL)
    .innerJoin(flitoProveedores, eq(flitoProveedores.id, PL.id))
    .where(and(eq(PL.id, proveedorId), isNull(PL.deletedAt), isNull(flitoProveedores.deletedAt))).limit(1);
  if (!proveedor) throw new ProveedorNoEncontradoError();

  const mensajeros = (await mensajerosParaOt(alcance, proveedorId)).map(({ id, nombre }) => ({ id, nombre }));
  const [reciente] = await db.select({ mensajeroId: O.mensajeroId, asignadoEn: O.asignadoEn }).from(O)
    .where(eq(O.proveedorLogisticaId, proveedorId)).orderBy(desc(O.asignadoEn)).limit(1);
  const ultimo = reciente && mensajeros.some((m) => m.id === reciente.mensajeroId)
    ? { id: reciente.mensajeroId, usadoEn: reciente.asignadoEn.toISOString() } : null;
  return { proveedor, mensajeros, ultimo };
}

/**
 * `PUT /recogida/ots/:otId/mensajero` (D2). Bloquea la OT (`FOR UPDATE`) SIN el candado del pool (§3.12), exige la OT
 * `enviada` y la `version` vigente, valida R14 + mismo proveedor (`exigirMensajeroDeOt`), registra quién y cuándo, y
 * sube la `version`. El `audit()` lo deja la ruta.
 */
export async function cambiarMensajero(otId: string, cuerpo: CambiarMensajeroCuerpo, ctx: LogisticaCtx): Promise<OtRecogidaDto> {
  const { alcance } = ctx;
  if (alcance.enlace !== 'ninguno') {
    const [propia] = await db.select({ id: O.id }).from(O)
      .where(and(eq(O.id, otId), condicionPorProveedor(O.proveedorLogisticaId, alcance))).limit(1);
    if (!propia) throw new AlcanceAjenoError();
  }
  return db.transaction(async (tx) => {
    const [ot] = await tx.select({ estado: O.estado, version: O.version, proveedorLogisticaId: O.proveedorLogisticaId })
      .from(O).where(eq(O.id, otId)).for('update');
    if (!ot) throw new OtNoEncontradaError();
    if (ot.estado === 'iniciada') throw new OtIniciadaError();
    if (ot.estado === 'cerrada') throw new OtCerradaError();
    if (ot.estado === 'liberada') throw new OtLiberadaError();
    if (ot.version !== cuerpo.version) throw new VersionOtError();
    await exigirMensajeroDeOt(tx, cuerpo.mensajeroId, alcance, ot.proveedorLogisticaId);

    const ahora = new Date();
    await tx.update(O).set({
      mensajeroId: cuerpo.mensajeroId, asignadoPorId: ctx.userId, asignadoEn: ahora, version: sql`${O.version} + 1`, updatedAt: ahora,
    }).where(eq(O.id, otId));
    const [dto] = await otsDto(tx, eq(O.id, otId), alcance, ahora);
    return dto!;
  });
}
