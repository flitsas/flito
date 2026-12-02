// FLITO jerarquía de compañías de concesión — lectura (SOLO LECTURA). Épica #14821, ADR-0054.
// Diseño: docs/diseno/epica-14821-jerarquia-concesiones.md §5. Reglas RN-JER-n: cabecera de `flito-jerarquia.routes.ts`.
//
// Lee el espejo `flito_compania_flit2` (lo escribe SOLO `flito-sync`, RN-JER-1) y la tabla legacy `clients` sin modificarla.
//   RN-JER-7   La etiqueta «Padre / Hijo» se calcula aquí (`flito-jerarquia.etiqueta.ts`), con desempate por NIT.
//   RN-JER-8   La ficha muestra solo la concesión propia del cliente: su padre (si es hijo) o sus hijos (si es cabeza).
//   RN-JER-11  El DTO proyecta solo id, nombre, nit y tipo: nunca teléfono, correo ni dirección. `nit` va null si
//              `clients.person_type` es 'Person' (podría ser una cédula) o si es un cliente sin dato de persona que
//              el feed no conoce. Sin `logPiiAccess` (AGENTS.md §16: no proyecta columnas personales del titular).
//   RN-JER-13  `listarPendientes`: lo informado por FLIT 2 que aún no existe como cliente vigente y las anomalías.
//   RN-JER-14  El tipo va crudo (`tipoFlit2`); null → null. Sin tabla de traducción ni lista cerrada de tipos. ÚNICO uso del
//              tipo para decidir algo: `TIPOS_CABEZA_RED` (abajo) hace `cabeza` a una compañía sin padre aunque aún no tenga
//              hijos. Un tipo desconocido nunca rompe la lectura (simplemente no es cabeza de red).
// Logs: nunca NIT ni nombres.

import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type {
  CompaniaJerarquiaDto, FichaConcesionDto, MotivoPendienteJerarquia, PendienteJerarquiaDto, PendientesJerarquiaRespuesta,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoCompaniaFlit2 } from '../../db/schema.js';
import { clienteVigente } from '../clients/cliente-operable.js';
import { etiquetaHijo, hayHomonimo, type ParConcesion } from './flito-jerarquia.etiqueta.js';

const m = flitoCompaniaFlit2;

/**
 * Cabezas de red en FLIT 2 (confirmado por FLIT 2 y el PO): `CONCESION` y `MARCA_BLANCA` entran en la jerarquía como
 * `cabeza` aunque todavía no tengan hijos. Es el ÚNICO lugar donde el tipo decide algo (RN-JER-14); el resto de tipos
 * (`RENTING`, `CONCESIONARIO`, `FLIT`, uno nuevo…) se proyecta crudo y no cambia el rol: el rol sale de la estructura
 * (padre informado → `hijo`; hijos informados → `cabeza`; ninguno → `independiente`).
 */
export const TIPOS_CABEZA_RED: readonly string[] = ['CONCESION', 'MARCA_BLANCA'];
const esCabezaDeRed = (tipo: string | null): boolean => tipo !== null && TIPOS_CABEZA_RED.includes(tipo.trim().toUpperCase());

/** 404: el cliente no existe o está eliminado (RN-CLI-9). */
export class ClienteNoEncontradoError extends Error {
  readonly status = 404;
  constructor() {
    super('Cliente no encontrado.');
    this.name = 'ClienteNoEncontradoError';
  }
}

/** Tope de la lista de pendientes: son decenas; el tope solo evita una respuesta sin cota. */
const MAX_PENDIENTES = 500;

interface ClienteFila {
  id: number;
  name: string;
  document: string | null;
  personType: string | null;
}

/**
 * NIT mostrable (RN-JER-11). 'Person' → null (un «NIT» ahí puede ser una cédula). Sin dato de persona solo se muestra
 * si FLIT 2 conoce a la compañía (`enEspejo`): un tenant de FLIT 2 es una compañía con NIT.
 */
function nitVisible(c: ClienteFila, enEspejo: boolean): string | null {
  const nit = c.document?.trim() || null;
  if (!nit || c.personType === 'Person') return null;
  if (c.personType === null && !enEspejo) return null;
  return nit;
}

async function clientesPorId(ids: number[]): Promise<Map<number, ClienteFila>> {
  if (ids.length === 0) return new Map();
  const filas = await db.select({ id: clients.id, name: clients.name, document: clients.document, personType: clients.personType })
    .from(clients).where(and(inArray(clients.id, ids), clienteVigente()));
  return new Map(filas.map((c) => [c.id, c]));
}

/** Todos los pares padre/hijo vinculados (decenas): sirve para detectar homónimos entre concesiones distintas. */
async function paresVinculados(): Promise<ParConcesion[]> {
  const hijoC = alias(clients, 'hijo_c');
  const padreC = alias(clients, 'padre_c');
  const filas = await db.select({ clienteId: m.clienteId, hijo: hijoC.name, padre: padreC.name }).from(m)
    .innerJoin(hijoC, eq(hijoC.id, m.clienteId))
    .innerJoin(padreC, eq(padreC.id, m.padreClienteId))
    .where(and(eq(m.estadoVinculo, 'vinculado'), isNull(hijoC.deletedAt), isNull(padreC.deletedAt)));
  return filas.map((f) => ({ clienteId: f.clienteId as number, padreNombre: f.padre, hijoNombre: f.hijo }));
}

/**
 * Ficha de concesión del cliente `clienteId` (RN-JER-8). Sin vínculo en el espejo → `independiente`.
 * Lanza `ClienteNoEncontradoError` si el cliente no existe o está eliminado.
 */
export async function obtenerFicha(clienteId: number): Promise<FichaConcesionDto> {
  const [cliente] = await db.select({ id: clients.id, name: clients.name, document: clients.document, personType: clients.personType })
    .from(clients).where(and(eq(clients.id, clienteId), clienteVigente())).limit(1);
  if (!cliente) throw new ClienteNoEncontradoError();

  const [fila] = await db.select().from(m).where(eq(m.clienteId, clienteId)).limit(1);
  const propia = (etiqueta: string): CompaniaJerarquiaDto => ({
    clienteId, nombre: cliente.name, nit: nitVisible(cliente, fila !== undefined), tipoFlit2: fila?.tipo ?? null, etiqueta,
  });
  const independiente = (): FichaConcesionDto => ({
    rol: 'independiente', compania: propia(cliente.name), etiqueta: cliente.name, padre: null, padrePendiente: null, hijos: [], hijosPendientes: 0,
  });
  if (!fila) return independiente();

  // Hijo: tiene padre informado y el vínculo es válido (padre con cliente, o padre aún sin cliente).
  if (fila.parentTenantId && (fila.estadoVinculo === 'vinculado' || fila.estadoVinculo === 'padre_sin_cliente')) {
    if (fila.estadoVinculo === 'padre_sin_cliente') {
      const [padreFila] = await db.select().from(m).where(eq(m.tenantId, fila.parentTenantId)).limit(1);
      return {
        rol: 'hijo', compania: propia(cliente.name), etiqueta: cliente.name, padre: null, hijos: [], hijosPendientes: 0,
        padrePendiente: { nombre: padreFila?.nombre ?? null, nit: padreFila?.nit ?? fila.parentNit ?? null },
      };
    }
    const padres = await clientesPorId([fila.padreClienteId as number]);
    const padreC = padres.get(fila.padreClienteId as number);
    if (!padreC) return independiente(); // el padre salió de vigentes entre dos lecturas: la próxima corrida lo resuelve
    const [padreFila] = await db.select().from(m).where(eq(m.tenantId, fila.parentTenantId)).limit(1);
    const par: ParConcesion = { clienteId, padreNombre: padreC.name, hijoNombre: cliente.name };
    const etiqueta = etiquetaHijo(par, nitVisible(cliente, true), hayHomonimo(par, await paresVinculados()));
    const padre: CompaniaJerarquiaDto = {
      clienteId: padreC.id, nombre: padreC.name, nit: nitVisible(padreC, true), tipoFlit2: padreFila?.tipo ?? null, etiqueta: padreC.name,
    };
    return { rol: 'hijo', compania: propia(etiqueta), etiqueta, padre, padrePendiente: null, hijos: [], hijosPendientes: 0 };
  }

  // Cabeza: sin padre y (con hijos informados por FLIT 2, vinculados o aún sin cliente, o de tipo cabeza de red).
  // Sin hijos y de otro tipo → independiente.
  if (!fila.parentTenantId) {
    const hijosFilas = await db.select().from(m).where(and(eq(m.parentTenantId, fila.tenantId), inArray(m.estadoVinculo, ['vinculado', 'hijo_sin_cliente'])));
    if (hijosFilas.length === 0) {
      return esCabezaDeRed(fila.tipo)
        ? { rol: 'cabeza', compania: propia(cliente.name), etiqueta: cliente.name, padre: null, padrePendiente: null, hijos: [], hijosPendientes: 0 }
        : independiente();
    }
    const vinculadas = hijosFilas.filter((h) => h.estadoVinculo === 'vinculado' && h.clienteId !== null && h.padreClienteId === clienteId);
    const clientesHijos = await clientesPorId(vinculadas.map((h) => h.clienteId as number));
    const pares = vinculadas.length > 0 ? await paresVinculados() : [];
    const hijos: CompaniaJerarquiaDto[] = [];
    for (const h of vinculadas) {
      const c = clientesHijos.get(h.clienteId as number);
      if (!c) continue;
      const par: ParConcesion = { clienteId: c.id, padreNombre: cliente.name, hijoNombre: c.name };
      const nit = nitVisible(c, true);
      hijos.push({ clienteId: c.id, nombre: c.name, nit, tipoFlit2: h.tipo ?? null, etiqueta: etiquetaHijo(par, nit, hayHomonimo(par, pares)) });
    }
    hijos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.clienteId - b.clienteId);
    return {
      rol: 'cabeza', compania: propia(cliente.name), etiqueta: cliente.name, padre: null, padrePendiente: null, hijos,
      hijosPendientes: hijosFilas.filter((h) => h.estadoVinculo === 'hijo_sin_cliente').length,
    };
  }
  return independiente(); // profundidad_invalida / nit_duplicado: sin vínculo (RN-JER-2)
}

/**
 * Pendientes y anomalías del espejo (RN-JER-13). `hijo_sin_cliente` y `padre_sin_cliente` son los tenants a los que
 * les falta el cliente (el cliente aún no existe); `profundidad_invalida` y `nit_duplicado` son anomalías que se
 * corrigen en FLIT 2. El NIT se omite si algún cliente vigente con ese NIT es persona natural (RN-JER-11).
 */
export async function listarPendientes(): Promise<PendientesJerarquiaRespuesta> {
  const filas = await db.select().from(m)
    .where(or(
      and(isNull(m.clienteId), inArray(m.estadoVinculo, ['hijo_sin_cliente', 'padre_sin_cliente'])),
      inArray(m.estadoVinculo, ['profundidad_invalida', 'nit_duplicado']),
    ))
    .orderBy(sql`${m.nombre} ASC NULLS LAST`, asc(m.tenantId))
    .limit(MAX_PENDIENTES);
  if (filas.length === 0) return { items: [] };

  const nits = [...new Set(filas.map((f) => f.nit).filter((n): n is string => n !== null))];
  const naturales = nits.length === 0 ? [] : await db.select({ document: clients.document }).from(clients)
    .where(and(inArray(clients.document, nits), eq(clients.personType, 'Person'), clienteVigente()));
  const ocultos = new Set(naturales.map((c) => c.document));
  const items: PendienteJerarquiaDto[] = filas.map((f) => ({
    tenantId: f.tenantId,
    nombre: f.nombre,
    nit: f.nit !== null && !ocultos.has(f.nit) ? f.nit : null,
    tipo: f.tipo,
    motivo: f.estadoVinculo as MotivoPendienteJerarquia,
  }));
  return { items };
}
