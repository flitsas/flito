// HU #14104 (Feature #14089, Épica #13758) — Proveedor de logística POR COMPAÑÍA (`clients.flito_proveedor_logistica_id`, 0279).
// Contrato en ADR-0030 §6. Módulo FLITO `flito-parametrizacion` (lo usa el PATCH de compañías y la baja de proveedores).
//
// Reglas:
//   · RN-PLOGC-1 — logística ENCENDIDA (`logistica_autogestionable = false`) EXIGE proveedor → 422
//       (`ProveedorLogisticaRequeridoError`). APAGADA (autogestionable): el proveedor es opcional y se puede asignar o
//       cambiar; el que tuviera se conserva (no se borra en silencio). Atiende SOLO los trámites agregados a la cuenta
//       (ADR-0064, excepción de logística viva), que sí tienen recogida y viajes; los demás no los gestiona FLITO.
//   · RN-PLOGC-2 — el proveedor elegido debe existir y estar ACTIVO (`FOR SHARE` dentro de la transacción del UPDATE,
//       gemelo de `exigirProveedorSoatUsable`) → 422 (`ProveedorLogisticaNoUsableError`).
//   · RN-PLOGC-3 — no se inactiva un proveedor asignado a compañías VIGENTES → 409 (`ProveedorLogisticaAsignadoError`),
//       con los nombres de las compañías (nombre empresarial, sin datos de contacto).
//   · RN-PLOGC-4 — `proveedorDeCompania` es el resolvedor único que consumirá el Feature de viajes a cliente.
//   · Las compañías con la logística encendida al migrar quedan SIN proveedor (no hay proveedor por defecto).
import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { clients, flitoLogisticaDocumentos, flitoProveedores, flitoProveedoresLogistica, flitoTramites } from '../../db/schema.js';
import { clienteVigente } from '../clients/cliente-operable.js';
import { sinActaAbierta, sinOtViva } from '../flito-logistica/flito-logistica.base.js';
import { excepcionLogisticaVivaSql } from '../flito-logistica/flito-logistica.gestion.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** La conexión o una transacción abierta. */
export type EjecutorLogistica = typeof db | Tx;

export const MENSAJE_PROVEEDOR_LOGISTICA_REQUERIDO = 'Una compañía con la logística encendida necesita un proveedor de logística.';

export class ProveedorLogisticaRequeridoError extends Error {
  constructor() { super(MENSAJE_PROVEEDOR_LOGISTICA_REQUERIDO); this.name = 'ProveedorLogisticaRequeridoError'; }
}
/** El proveedor elegido no existe o está inactivo. */
export class ProveedorLogisticaNoUsableError extends Error {
  constructor(message: string, readonly motivo: 'inactivo' | 'no_existe') { super(message); this.name = 'ProveedorLogisticaNoUsableError'; }
}
/** 409: el proveedor está asignado a compañías y no se puede inactivar. */
export class ProveedorLogisticaAsignadoError extends Error {
  constructor(readonly companias: string[]) {
    super(`No se puede inactivar: está asignado a ${companias.length} ${companias.length === 1 ? 'compañía' : 'compañías'} (${nombresResumidos(companias)}). Asigne otro proveedor primero.`);
    this.name = 'ProveedorLogisticaAsignadoError';
  }
}

/** Hasta 3 nombres y «y N más». `companias` conserva la lista completa para quien la necesite. */
const TOPE_NOMBRES_EN_MENSAJE = 3;
function nombresResumidos(nombres: readonly string[]): string {
  const resto = nombres.length - TOPE_NOMBRES_EN_MENSAJE;
  const visibles = nombres.slice(0, TOPE_NOMBRES_EN_MENSAJE).join(', ');
  return resto > 0 ? `${visibles} y ${resto} más` : visibles;
}

/**
 * RESOLVEDOR ÚNICO (ADR-0030 §6): el id del proveedor de logística de la compañía, o `null` si no tiene.
 * Solo lee `clients.flito_proveedor_logistica_id`; NO mira `logistica_autogestionable` (qué trámites gestiona FLITO lo
 * decide `flito-logistica.gestion.ts`) ni `estrategia` (siempre mensajería propia).
 */
export async function proveedorDeCompania(exec: EjecutorLogistica, companiaId: number): Promise<string | null> {
  const [fila] = await exec.select({ proveedorId: clients.flitoProveedorLogisticaId }).from(clients)
    .where(eq(clients.id, companiaId)).limit(1);
  return fila?.proveedorId ?? null;
}

/** RN-PLOGC-1: el estado RESULTANTE (previo + cambios) no puede quedar encendido sin proveedor. */
export function exigirProveedorSiEncendida(logisticaAutogestionable: boolean, proveedorId: string | null): void {
  if (!logisticaAutogestionable && proveedorId == null) throw new ProveedorLogisticaRequeridoError();
}

/**
 * RN-PLOGC-2, R11. Con la transacción que escribe: el `FOR SHARE` dura hasta su commit. Primero el padre y luego el perfil, igual que
 * `exigirProveedorSoatUsable`, el orden de quien inactiva o retira el servicio. Va después del de SOAT cuando la petición asigna ambos.
 */
export async function exigirProveedorLogisticaUsable(tx: Tx, id: string): Promise<void> {
  const [padre] = await tx.select({ nombre: flitoProveedores.nombre, activo: flitoProveedores.activo })
    .from(flitoProveedores).where(and(eq(flitoProveedores.id, id), isNull(flitoProveedores.deletedAt))).for('share').limit(1);
  const NO_EXISTE = 'El proveedor de logística seleccionado no existe.';
  if (!padre) throw new ProveedorLogisticaNoUsableError(NO_EXISTE, 'no_existe');
  const [perfil] = await tx.select({ id: flitoProveedoresLogistica.id })
    .from(flitoProveedoresLogistica).where(and(eq(flitoProveedoresLogistica.id, id), isNull(flitoProveedoresLogistica.deletedAt))).for('share').limit(1);
  if (!perfil) throw new ProveedorLogisticaNoUsableError(NO_EXISTE, 'no_existe');
  if (!padre.activo) throw new ProveedorLogisticaNoUsableError(`El proveedor de logística ${padre.nombre} está inactivo: elige otro.`, 'inactivo');
}

/**
 * HU #14346 (ADR-0039 §6.3, R16). En la transacción del PATCH, antes del UPDATE de `clients`: toma la compañía
 * `FOR UPDATE` y pasa al proveedor recibido sus documentos pendientes. Devuelve cuántos pasó.
 *
 * Qué pasa (David, 2026-12-15, Épica #15055): los documentos de CUALQUIER tipo, no solo la licencia de tránsito, que estén
 * sin entregar, sin acta abierta y fuera de una OT viva. Una OT viva cuenta como un acta abierta (`sinOtViva`): el mensajero
 * del proveedor anterior los tiene en la ruta y a él se le cierran. Eso vale también para la licencia, que antes sí pasaba.
 * Lo que espera llega al proveedor nuevo solo, con `pasarAlProveedorVigente`: al cerrarse el acta, lo no entregado; al
 * devolver el documento o liberar la OT; y al cerrar la OT, lo que no estaba.
 *
 * El UPDATE toca todo dueño distinto del recibido, no solo el anterior o NULL (§6.3): con A → sin proveedor → B, el
 * anterior es NULL y el documento de A quedaría con A para siempre, sin poder entrar a ningún viaje. También corre al
 * reenviar el mismo proveedor: es el procedimiento de reavance tras una reversa de imagen (§5.5). Con datos consistentes
 * pasa 0.
 *
 * `soloAgregados` (ADR-0064): la compañía QUEDA con la logística apagada, así que pasan solo los documentos de los trámites
 * agregados a la cuenta. Se mira la excepción viva y no `tramiteGestionadoSql`, que lee `clients.logistica_autogestionable`:
 * esto va antes del UPDATE de `clients`, y si el mismo PATCH la apaga, la fila aún dice encendida y pasarían todos. La
 * excepción no cambia mientras tanto: agregar y revocar esperan el bloqueo de la compañía.
 *
 * Bloqueos: cliente → documentos por id. «Mandar a recoger» toma el mismo cliente `FOR SHARE` antes que los documentos: o
 * espera y ve el proveedor nuevo, o ya dejó los documentos en su OT y aquí se ven en ella. Quien marca un documento o agrega
 * un extra con la OT en curso no toma el cliente, solo el documento: por eso se bloquean primero, y el UPDATE, otra consulta,
 * vuelve a mirar las condiciones. El padre y el perfil del proveedor (`exigirProveedorLogisticaUsable`, si cambia) se toman
 * `FOR SHARE` con el cliente ya bloqueado, igual que en el viaje adicional (ADR-0065); no cierra ciclo porque quien los toma
 * `FOR UPDATE` (inactivar, retirar el servicio, eliminar) lee `clients` sin bloqueo.
 */
export async function reasignarDocumentosDeCompania(
  tx: Tx, companiaId: number, nuevoId: string, o: { soloAgregados?: boolean } = {},
): Promise<number> {
  const [c] = await tx.select({ id: clients.id }).from(clients)
    .where(and(eq(clients.id, companiaId), clienteVigente())).for('update');
  if (!c) return 0;
  const D = flitoLogisticaDocumentos;
  const deOtroDueno = and(
    eq(D.companiaId, companiaId), ne(D.estado, 'entregado'), or(isNull(D.proveedorLogisticaId), ne(D.proveedorLogisticaId, nuevoId)),
  );
  await tx.select({ id: D.id }).from(D).where(deOtroDueno).orderBy(D.id).for('update');
  const pasados = await tx.update(D).set({ proveedorLogisticaId: nuevoId, updatedAt: new Date() }).where(and(
    deOtroDueno, sinActaAbierta, sinOtViva,
    o.soloAgregados
      ? sql`EXISTS (SELECT 1 FROM ${flitoTramites} WHERE ${flitoTramites.id} = ${D.tramiteId} AND ${excepcionLogisticaVivaSql()})`
      : undefined,
  )).returning({ id: D.id });
  return pasados.length;
}

/** RN-PLOGC-3. Nombres de las compañías VIGENTES que tienen a este proveedor asignado (vacío = se puede inactivar). */
export async function companiasConProveedorLogistica(exec: EjecutorLogistica, proveedorId: string): Promise<string[]> {
  const filas = await exec.select({ name: clients.name }).from(clients)
    .where(and(eq(clients.flitoProveedorLogisticaId, proveedorId), clienteVigente())).orderBy(asc(clients.name));
  return filas.map((f) => f.name);
}
