// Épica #15021 (ADR-0062 a.5; diseño §3.6.1, D1 y D2) — Los mensajeros de un proveedor para la modal del envío y el
// cambio de mensajero de una OT `enviada`.
//
// La regla de «quién es mensajero» sigue siendo una sola (R14, `flito-logistica.mensajeros.ts`): aquí solo se acota al
// proveedor de la OT (regla de las 17:40: los mensajeros de FLITO no toman OT de recogida).
//
// Alcance (guardas `soloSinEnlaceOProveedor()`): al usuario de un proveedor, solo lo de su proveedor. Lectura fuera de
// alcance = 404 (igual que lo inexistente); escritura fuera de alcance = 403 antes de validar el negocio, también si
// la OT no existe (no revela cuál).
//
// Épica #15021, bloque 5 (delta §3.1 y §3.2): el cambio avisa `ot_asignada` al mensajero NUEVO, en la misma
// transacción; el anterior no recibe aviso (supuesto 17), y si el mensajero no cambia no hay aviso. La patada al
// despacho del push va después del commit.
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import type { CambiarMensajeroCuerpo, MensajerosProveedorDto, OtRecogidaDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoLogisticaRecogidaItems, flitoLogisticaRecogidaOts, flitoProveedores, flitoProveedoresLogistica } from '../../db/schema.js';
import { encolarAvisoLogistica } from '../flito-avisos/flito-avisos.escritura.js';
import { patearDespachoPush } from '../flito-avisos/flito-avisos-push.despacho.js';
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
 *
 * [§3.1] Si el mensajero cambia, `ot_asignada` para el nuevo con la clave `ot_asignada:<otId>:<mensajeroId>:<version>`,
 * donde `<version>` es la de la OT DESPUÉS del `UPDATE` (≥ 1): de A a B y otra vez a A, A recibe un aviso nuevo.
 */
export async function cambiarMensajero(otId: string, cuerpo: CambiarMensajeroCuerpo, ctx: LogisticaCtx): Promise<OtRecogidaDto> {
  const { alcance } = ctx;
  if (alcance.enlace !== 'ninguno') {
    const [propia] = await db.select({ id: O.id }).from(O)
      .where(and(eq(O.id, otId), condicionPorProveedor(O.proveedorLogisticaId, alcance))).limit(1);
    if (!propia) throw new AlcanceAjenoError();
  }
  const { dto, pushPendientes } = await db.transaction(async (tx) => {
    const [ot] = await tx.select({
      estado: O.estado, version: O.version, proveedorLogisticaId: O.proveedorLogisticaId, mensajeroId: O.mensajeroId,
      organismoCodigo: O.organismoCodigo,
    }).from(O).where(eq(O.id, otId)).for('update');
    if (!ot) throw new OtNoEncontradaError();
    if (ot.estado === 'iniciada') throw new OtIniciadaError();
    if (ot.estado === 'cerrada') throw new OtCerradaError();
    if (ot.estado === 'liberada') throw new OtLiberadaError();
    if (ot.version !== cuerpo.version) throw new VersionOtError();
    await exigirMensajeroDeOt(tx, cuerpo.mensajeroId, alcance, ot.proveedorLogisticaId);

    const ahora = new Date();
    // La `version` sube en el mismo UPDATE (control optimista, `VersionOtError`): la del aviso es la que queda.
    const [nueva] = await tx.update(O).set({
      mensajeroId: cuerpo.mensajeroId, asignadoPorId: ctx.userId, asignadoEn: ahora, version: sql`${O.version} + 1`, updatedAt: ahora,
    }).where(eq(O.id, otId)).returning({ version: O.version });

    // [§3.2] `ot_asignada` solo al mensajero nuevo (RN-AL1, AV1). `cantidad` = los documentos vivos de la OT (ítems
    // `esperado`): lo devuelto a pendientes ya no viaja en ella.
    let pushPendientes = 0;
    if (ot.mensajeroId !== cuerpo.mensajeroId) {
      const [vivos] = await tx.select({ n: count() }).from(flitoLogisticaRecogidaItems)
        .where(and(eq(flitoLogisticaRecogidaItems.recogidaOtId, otId), eq(flitoLogisticaRecogidaItems.estado, 'esperado')));
      const r = await encolarAvisoLogistica(tx, {
        tipo: 'ot_asignada', clave: `ot_asignada:${otId}:${cuerpo.mensajeroId}:${nueva!.version}`,
        proveedorLogisticaId: ot.proveedorLogisticaId, ref: { tipo: 'recogida_ot', id: otId },
        organismoCodigo: ot.organismoCodigo, cantidad: Number(vivos?.n ?? 0), usuarioIds: [cuerpo.mensajeroId],
      });
      pushPendientes = r.pushPendientes;
    }
    const [otDto] = await otsDto(tx, eq(O.id, otId), alcance, ahora);
    return { dto: otDto!, pushPendientes };
  });
  // RN-PD5: la patada, DESPUÉS del commit. Nunca lanza.
  if (pushPendientes > 0) patearDespachoPush();
  return dto;
}
