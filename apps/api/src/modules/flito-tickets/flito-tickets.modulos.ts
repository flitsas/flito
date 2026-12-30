// Módulos y submódulos que llegan solos (Épica #15202, §8.2).
//
// RN-TCK-6 · «Liquidación », «LIQUIDACION» y «liquidación» son la misma clave.
// RN-TCK-7 · Registrar un módulo nunca impide crear el ticket: pasado el tope (200 por sistema, 50 submódulos por módulo) el
//   ticket entra sin módulo y conserva el texto recibido.
// RN-TCK-8 · Un texto con «@» o seis dígitos seguidos puede ser un dato personal: ni se registra ni se conserva.
// RN-TCK-9 · Fusionar mueve los tickets, los submódulos y la regla de área al destino. La fila vieja queda como alias, y un
//   alias nunca apunta a otro alias.
import { and, count, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import {
  TICKET_MODULOS_POR_SISTEMA, TICKET_SUBMODULOS_POR_MODULO,
  type EditarModuloTicketBody, type TicketModuloDto, type TicketModuloEstado, type TicketModuloOpcionDto, type TicketModulosPaginaDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoTicketModulos, flitoTicketReglasArea, flitoTickets, flitoTicketSistemas } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import type { Tx } from './flito-tickets.bitacora.js';
import { TicketConflictoError, TicketNoEncontradoError } from './flito-tickets.errors.js';

const log = loggerFor('flito-tickets');

/** Sin tildes, en minúscula y con un solo espacio entre palabras. */
export function plegar(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** RN-TCK-8. Un texto que se pliega a nada tampoco es un módulo. */
export const esNombreDeModulo = (texto: string): boolean => !/@|\d{6}/.test(texto) && plegar(texto) !== '';

const delPadre = (sistemaId: string, padreId: string | null): SQL =>
  and(eq(flitoTicketModulos.sistemaId, sistemaId), padreId ? eq(flitoTicketModulos.padreId, padreId) : isNull(flitoTicketModulos.padreId))!;

/**
 * El módulo padre vigente, bloqueado hasta el final de la transacción: si se fusionó después de resolver su id, el destino. Sin
 * esto, un submódulo nuevo quedaría bajo el alias. KEY SHARE es lo que ya toma la llave foránea al insertar: espera a una fusión
 * del módulo (FOR UPDATE) y la hace esperar, pero no le impide redirigir un alias.
 */
async function bloquearPadre(tx: Tx, padreId: string): Promise<string> {
  for (let id = padreId; ;) {
    const [fila] = await tx.select({ fusionadoEnId: flitoTicketModulos.fusionadoEnId }).from(flitoTicketModulos)
      .where(eq(flitoTicketModulos.id, id)).for('key share');
    if (!fila?.fusionadoEnId) return id;
    id = fila.fusionadoEnId;
  }
}

/**
 * El id del módulo con ese nombre, siguiendo la fusión; lo registra «por revisar» si no existe. NULL si se alcanzó el tope.
 * Lo habitual es una lectura. El bloqueo de la fila del sistema solo ocurre al registrar uno nuevo, para que el tope sea
 * exacto, y es NO KEY: no frena a quien inserta tickets de ese sistema. Orden de bloqueo: sistema → módulo padre → fila nueva. La
 * fusión, crear y clasificar bloquean módulos y tickets, nunca el sistema.
 */
async function registrar(sistemaId: string, padreId: string | null, nombre: string): Promise<string | null> {
  const clave = plegar(nombre);
  const buscar = async (en: Tx | typeof db, padre: string | null) => {
    const [fila] = await en.select({ id: flitoTicketModulos.id, fusionadoEnId: flitoTicketModulos.fusionadoEnId })
      .from(flitoTicketModulos).where(and(delPadre(sistemaId, padre), eq(flitoTicketModulos.clave, clave)));
    return fila ? fila.fusionadoEnId ?? fila.id : null;
  };

  return await buscar(db, padreId) ?? db.transaction(async (tx) => {
    await tx.select({ id: flitoTicketSistemas.id }).from(flitoTicketSistemas).where(eq(flitoTicketSistemas.id, sistemaId)).for('no key update');
    const padre = padreId && await bloquearPadre(tx, padreId);
    const ya = await buscar(tx, padre); // Pudo registrarlo otra petición, o ya estaba en el destino de la fusión.
    if (ya) return ya;
    const [{ n }] = await tx.select({ n: count() }).from(flitoTicketModulos)
      .where(and(delPadre(sistemaId, padre), isNull(flitoTicketModulos.fusionadoEnId))) as [{ n: number }];
    if (n >= (padre ? TICKET_SUBMODULOS_POR_MODULO : TICKET_MODULOS_POR_SISTEMA)) {
      log.warn({ sistemaId, padreId }, 'tope de módulos de tickets alcanzado: el ticket entra sin módulo registrado');
      return null;
    }
    await tx.insert(flitoTicketModulos).values({ sistemaId, padreId: padre, nombre, clave }).onConflictDoNothing();
    return buscar(tx, padre);
  });
}

export interface ModuloRegistrado {
  moduloId: string | null; submoduloId: string | null;
  moduloRecibido: string | null; submoduloRecibido: string | null;
  /** Algún texto parecía un dato personal y se descartó. */
  descartado: boolean;
}

/** Registra lo que llegó, en su propia transacción corta y ANTES de crear el ticket. */
export async function registrarModulos(sistemaId: string, modulo?: string, submodulo?: string): Promise<ModuloRegistrado> {
  const nada: ModuloRegistrado = { moduloId: null, submoduloId: null, moduloRecibido: null, submoduloRecibido: null, descartado: false };
  if (modulo === undefined) return nada;
  if (!esNombreDeModulo(modulo)) return { ...nada, descartado: true };
  const conSub = submodulo !== undefined && esNombreDeModulo(submodulo);
  const moduloId = await registrar(sistemaId, null, modulo);
  return {
    moduloId,
    submoduloId: moduloId && conSub ? await registrar(sistemaId, moduloId, submodulo) : null,
    moduloRecibido: modulo,
    submoduloRecibido: conSub ? submodulo : null,
    descartado: submodulo !== undefined && !conSub,
  };
}

/**
 * Los mismos ids siguiendo una fusión ocurrida entre el registro y la creación. El bloqueo compartido hace que una fusión en
 * curso espere a este ticket y lo mueva.
 */
export async function seguirFusion(tx: Tx, ids: { moduloId: string | null; submoduloId: string | null }) {
  const pedidos = [ids.moduloId, ids.submoduloId].filter((x) => x !== null);
  if (pedidos.length === 0) return ids;
  const filas = await tx.select({ id: flitoTicketModulos.id, fusionadoEnId: flitoTicketModulos.fusionadoEnId })
    .from(flitoTicketModulos).where(inArray(flitoTicketModulos.id, pedidos)).for('share');
  const vigente = (id: string | null) => (id === null ? null : filas.find((f) => f.id === id)?.fusionadoEnId ?? id);
  return { moduloId: vigente(ids.moduloId), submoduloId: vigente(ids.submoduloId) };
}

// ── Consulta y configuración ─────────────────────────────────────────────────────────────────────────────────────────

/** Para elegir en la consola: ni ocultos ni fusionados. Acotado por los topes del registro. */
export async function opcionesDeModulo(sistemaId: string): Promise<TicketModuloOpcionDto[]> {
  return db.select({ id: flitoTicketModulos.id, padreId: flitoTicketModulos.padreId, nombre: flitoTicketModulos.nombre })
    .from(flitoTicketModulos)
    .where(and(eq(flitoTicketModulos.sistemaId, sistemaId), isNull(flitoTicketModulos.fusionadoEnId),
      inArray(flitoTicketModulos.estado, ['por_revisar', 'aprobado'])))
    .orderBy(flitoTicketModulos.nombre, flitoTicketModulos.id);
}

type FilaModulo = typeof flitoTicketModulos.$inferSelect;

async function aDto(filas: FilaModulo[]): Promise<TicketModuloDto[]> {
  if (filas.length === 0) return [];
  const ids = filas.map((f) => f.id);
  const porModulo = await db.select({ id: flitoTickets.moduloId, n: count() }).from(flitoTickets)
    .where(inArray(flitoTickets.moduloId, ids)).groupBy(flitoTickets.moduloId);
  const porSubmodulo = await db.select({ id: flitoTickets.submoduloId, n: count() }).from(flitoTickets)
    .where(inArray(flitoTickets.submoduloId, ids)).groupBy(flitoTickets.submoduloId);
  const tickets = new Map([...porModulo, ...porSubmodulo].map((x) => [x.id, x.n]));
  return filas.map((f) => ({
    id: f.id, sistemaId: f.sistemaId, padreId: f.padreId, nombre: f.nombre, estado: f.estado, tickets: tickets.get(f.id) ?? 0,
  }));
}

export async function listarModulos(
  f: { sistemaId?: string; estado?: TicketModuloEstado; pagina: number; tamano: number },
): Promise<TicketModulosPaginaDto> {
  const donde = and(isNull(flitoTicketModulos.fusionadoEnId),
    f.sistemaId ? eq(flitoTicketModulos.sistemaId, f.sistemaId) : undefined,
    f.estado ? eq(flitoTicketModulos.estado, f.estado) : undefined);
  const [{ n }] = await db.select({ n: count() }).from(flitoTicketModulos).where(donde) as [{ n: number }];
  const filas = await db.select().from(flitoTicketModulos).where(donde)
    .orderBy(flitoTicketModulos.nombre, flitoTicketModulos.id).limit(f.tamano).offset((f.pagina - 1) * f.tamano);
  return { filas: await aDto(filas), total: n, pagina: f.pagina, tamano: f.tamano };
}

/** Corrige el nombre o lo revisa. La clave no cambia: el nombre con el que llega sigue cayendo aquí. */
export async function editarModulo(id: string, cambios: EditarModuloTicketBody): Promise<TicketModuloDto> {
  const [fila] = await db.update(flitoTicketModulos).set(cambios)
    .where(and(eq(flitoTicketModulos.id, id), isNull(flitoTicketModulos.fusionadoEnId))).returning();
  if (!fila) throw new TicketNoEncontradoError('El módulo no existe o ya se unió con otro.');
  return (await aDto([fila]))[0]!;
}

/** Deja `viejo` como alias de `nuevo` y arrastra los alias que tuviera (RN-TCK-9). */
async function dejarComoAlias(tx: Tx, viejo: string, nuevo: string): Promise<void> {
  await tx.update(flitoTicketModulos).set({ fusionadoEnId: nuevo }).where(eq(flitoTicketModulos.fusionadoEnId, viejo));
  await tx.update(flitoTicketModulos).set({ fusionadoEnId: nuevo }).where(eq(flitoTicketModulos.id, viejo));
}

async function moverSubmodulos(tx: Tx, origenId: string, destinoId: string): Promise<void> {
  const hijos = await tx.select().from(flitoTicketModulos)
    .where(inArray(flitoTicketModulos.padreId, [origenId, destinoId])).orderBy(flitoTicketModulos.id).for('update');
  const enDestino = new Map(hijos.filter((h) => h.padreId === destinoId).map((h) => [h.clave, h]));
  for (const h of hijos.filter((x) => x.padreId === origenId)) {
    const igual = enDestino.get(h.clave);
    if (!igual) {
      await tx.update(flitoTicketModulos).set({ padreId: destinoId }).where(eq(flitoTicketModulos.id, h.id));
    } else if (h.fusionadoEnId === null) {
      const final = igual.fusionadoEnId ?? igual.id;
      await tx.update(flitoTickets).set({ submoduloId: final }).where(eq(flitoTickets.submoduloId, h.id));
      await dejarComoAlias(tx, h.id, final);
    } // Un alias con gemelo en el destino no se toca: nadie lo busca ya bajo el módulo viejo.
  }
}

/**
 * Une `origenId` dentro de `destinoId`. Mover el módulo no sube la `version` de los tickets: no es una acción sobre ellos y
 * daría 409 a quien los tenga abiertos.
 */
export async function fusionarModulo(origenId: string, destinoId: string): Promise<TicketModuloDto> {
  const destino = await db.transaction(async (tx) => {
    const filas = await tx.select().from(flitoTicketModulos)
      .where(inArray(flitoTicketModulos.id, [origenId, destinoId])).orderBy(flitoTicketModulos.id).for('update');
    const a = filas.find((f) => f.id === origenId);
    const b = filas.find((f) => f.id === destinoId);
    if (!a) throw new TicketNoEncontradoError('El módulo no existe.');
    if (!b || a.id === b.id || a.sistemaId !== b.sistemaId || a.padreId !== b.padreId || a.fusionadoEnId || b.fusionadoEnId) {
      throw new TicketConflictoError('fusion_no_permitida',
        'Solo se pueden unir dos módulos distintos del mismo sistema y del mismo nivel que no se hayan unido antes.');
    }
    if (a.padreId === null) {
      await moverSubmodulos(tx, a.id, b.id);
      await tx.update(flitoTickets).set({ moduloId: b.id }).where(eq(flitoTickets.moduloId, a.id));
      const [reglaDestino] = await tx.select({ id: flitoTicketReglasArea.id }).from(flitoTicketReglasArea)
        .where(eq(flitoTicketReglasArea.moduloId, b.id));
      if (reglaDestino) await tx.delete(flitoTicketReglasArea).where(eq(flitoTicketReglasArea.moduloId, a.id));
      else await tx.update(flitoTicketReglasArea).set({ moduloId: b.id }).where(eq(flitoTicketReglasArea.moduloId, a.id));
    } else {
      await tx.update(flitoTickets).set({ submoduloId: b.id }).where(eq(flitoTickets.submoduloId, a.id));
    }
    await dejarComoAlias(tx, a.id, b.id);
    return b;
  });
  return (await aDto([destino]))[0]!;
}
