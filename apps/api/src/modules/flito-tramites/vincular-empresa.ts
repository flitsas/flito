// Re-enlace de los trámites que quedaron SIN empresa (`flito_tramites.compania_id` nulo) cuando su NIT por fin
// tiene cliente (Bug #14871, Épica #14821; antes vivía dentro de `crearEmpresaDesdeTramite`, Bug #14414).
//
// Por qué hace falta: `compania_id` se asigna UNA vez, al leer el trámite del feed de FLIT 2 (cruce NIT → `clients`).
// Si el cliente no existía entonces, el trámite queda sin compañía («Empresa no existe») y FLIT no lo reenvía
// (mismo syncVersion → «sin cambios»). Nada más lo vuelve a mirar.
//
//   · RN-VINC-1 — Qué dispara el re-enlace: (a) «Crear empresa» desde el trámite (`crearEmpresaDesdeTramite`);
//       (b) crear un cliente por `POST /clients`; (c) editar un cliente por `PATCH /clients/:id` SOLO si el
//       documento cambia de verdad. Editar nombre, correo, sucursal u otros datos NO toca trámites. No hay barrido
//       ni cron: es explícito, en la misma transacción que escribe al cliente (si el arranque falla no queda el
//       cliente a medias).
//   · RN-VINC-2 — Qué trámites: los de `compania_nit` igual al NIT, sin distinguir mayúsculas ni espacios en los
//       extremos, y con `compania_id` nulo. NO hay equivalencia entre NIT con y sin dígito de verificación
//       («900700002-8» ≠ «900700002»). Los que ya tienen compañía no se tocan jamás.
//   · RN-VINC-3 — Cliente de referencia (solo en los caminos de `clients`): un NIT puede tener varios clientes
//       (sucursales). La lectura del feed (`companiaPorNit`) toma UN cliente vigente de ese NIT sin mirar la
//       sucursal; aquí el re-enlace solo ocurre si el cliente creado/editado es el de MENOR id entre los vigentes
//       de ese NIT. Si no lo es, no se reenlaza (sus trámites ya apuntan, o apuntarán, al cliente de referencia).
//       `crearEmpresaDesdeTramite` NO aplica esta regla: ya resuelve por NIT y reutiliza el cliente existente.
//   · RN-VINC-4 — Cada re-enlace queda en `flito_tramite_historial` (campo `compania_id`, origen `usuario`, sin PII)
//       y el trámite arranca SOAT/impuesto con las MISMAS condiciones que al activar una compañía
//       (`arrancarTramiteGuardado`; un cliente inactivo retiene en vez de arrancar, RN-RET-3). Este archivo no
//       añade reglas de arranque.
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { db } from '../../db/client.js';
import { clients, flitoTramiteHistorial, flitoTramites } from '../../db/schema.js';
import { arrancarTramiteGuardado, COLUMNAS_TRAMITE_GUARDADO } from '../flito-sync/arrancar-tramite-guardado.js';
import { clienteVigente } from '../clients/cliente-operable.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface VinculoEmpresa { companiaId: number; nit: string; usuarioId: number }

/** NIT tal como se compara: sin espacios en los extremos y en mayúsculas (igual que se guarda en `clients.document`). */
const normalizar = (nit: string): string => nit.trim().toUpperCase();

/**
 * RN-VINC-2/4: fija `companiaId` en los trámites de ese NIT que no tenían compañía, deja el historial y los arranca.
 * Va DENTRO de la transacción de quien llama; un fallo se propaga y la revierte. Devuelve cuántos re-enlazó.
 */
export async function vincularTramitesSinEmpresa(tx: Tx, { companiaId, nit, usuarioId }: VinculoEmpresa): Promise<number> {
  const doc = normalizar(nit);
  // `for update`: dos vinculaciones simultáneas del mismo NIT no arrancan dos veces el mismo trámite;
  // la segunda espera y, al ver `companiaId` ya puesto, lo descarta.
  const pendientes = await tx.select(COLUMNAS_TRAMITE_GUARDADO).from(flitoTramites)
    .where(and(sql`upper(btrim(${flitoTramites.companiaNit})) = ${doc}`, sql`${flitoTramites.companiaId} is null`))
    .orderBy(asc(flitoTramites.createdAt), asc(flitoTramites.id))
    .for('update');
  if (pendientes.length === 0) return 0;
  const ids = pendientes.map((t) => t.id);
  await tx.update(flitoTramites).set({ companiaId }).where(inArray(flitoTramites.id, ids));
  await tx.insert(flitoTramiteHistorial).values(ids.map((tid) => ({
    tramiteId: tid, campo: 'compania_id', valorAnterior: null, valorNuevo: String(companiaId),
    origen: 'usuario', usuarioId,
  })));
  // `for share`: choca con el `UPDATE … active` de `cambiarEstadoCliente` (mismo criterio que `cliente-operable.ts`).
  const [compania] = await tx.select().from(clients).where(eq(clients.id, companiaId)).limit(1).for('share');
  const contadores = { soatCreados: 0, soatBloqueadosPorVin: 0, impuestosCreados: 0, impuestosBloqueadosPorVehiculo: 0 };
  for (const t of pendientes) await arrancarTramiteGuardado(tx, t, compania, contadores);
  return pendientes.length;
}

/**
 * RN-VINC-3: para los caminos de Clientes y proveedores. Re-enlaza SOLO si `companiaId` es el cliente de referencia de
 * ese NIT (menor id entre los vigentes con ese documento, ya con el alta/edición visible dentro de `tx`).
 * Devuelve 0 sin tocar nada si no lo es.
 */
export async function vincularTramitesDeCliente(tx: Tx, vinculo: VinculoEmpresa): Promise<number> {
  const [referencia] = await tx.select({ id: clients.id }).from(clients)
    .where(and(sql`upper(btrim(${clients.document})) = ${normalizar(vinculo.nit)}`, clienteVigente()))
    .orderBy(asc(clients.id)).limit(1);
  if (referencia?.id !== vinculo.companiaId) return 0;
  return vincularTramitesSinEmpresa(tx, vinculo);
}
