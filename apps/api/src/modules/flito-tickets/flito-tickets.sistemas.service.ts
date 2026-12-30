// Los tickets que llegan por la API de sistemas (Épica #15202, §6.3 y §8.1).
//
// RN-TCK-35 · El origen sale siempre de la credencial. Solo un canal dice de qué sistema es la falla, y de su lista autorizada.
// RN-TCK-36 · Un sistema solo ve lo suyo: se busca por número Y origen. Uno ajeno y uno inexistente dan el mismo 404.
import { and, eq, isNull, type SQL } from 'drizzle-orm';
import type { CrearTicketSistema, TicketConsultaDto, TicketCreadoDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoTicketSistemaDestinos, flitoTickets, flitoTicketSistemas, flitoTicketTipos } from '../../db/schema.js';
import type { Tx } from './flito-tickets.bitacora.js';
import { ticketParaAdjuntar, type TicketParaAdjuntar } from './flito-tickets.adjuntos.js';
import { resolverPrioridad } from './flito-tickets.catalogos.js';
import { TicketNoEncontradoError, TicketReferenciaError } from './flito-tickets.errors.js';
import { estadoPublico } from './flito-tickets.publico.js';
import { crearTicket, huellaDatos, huellaDe } from './flito-tickets.service.js';
import type { SistemaAutenticado } from './flito-tickets.sistemas.auth.js';

/** RN-TCK-36: la única forma de llegar a un ticket desde esta API. */
const propioDe = (origen: SistemaAutenticado, numero: number): SQL =>
  and(eq(flitoTickets.numero, numero), eq(flitoTickets.origenId, origen.sistemaId))!;

export const ticketPropio = (origen: SistemaAutenticado, numero: number): Promise<TicketParaAdjuntar> =>
  ticketParaAdjuntar(propioDe(origen, numero));

async function sistemaAfectado(origen: SistemaAutenticado, codigo?: string): Promise<string> {
  if (!origen.esCanal) {
    if (codigo !== undefined) throw new TicketReferenciaError('sistema', 'Solo un canal indica el sistema: el suyo es el de la credencial.');
    return origen.sistemaId;
  }
  if (codigo === undefined) throw new TicketReferenciaError('sistema', 'Indique en qué sistema ocurrió.');
  const [destino] = await db.select({ id: flitoTicketSistemas.id }).from(flitoTicketSistemaDestinos)
    .innerJoin(flitoTicketSistemas, eq(flitoTicketSistemas.id, flitoTicketSistemaDestinos.sistemaId))
    .where(and(eq(flitoTicketSistemaDestinos.canalId, origen.sistemaId), eq(flitoTicketSistemas.codigo, codigo), eq(flitoTicketSistemas.activo, true)));
  if (!destino) throw new TicketReferenciaError('sistema', 'Ese sistema no está entre los autorizados para esta credencial.');
  return destino.id;
}

async function tipoPorCodigo(tx: Tx, codigo: string): Promise<string | undefined> {
  const t = flitoTicketTipos;
  const [tipo] = await tx.select({ id: t.id }).from(t).where(and(eq(t.codigo, codigo.toLowerCase()), eq(t.activo, true)));
  return tipo?.id;
}

/** El mismo criterio con el que la sincronización enlaza trámites: NIT exacto de un cliente vigente. */
async function companiaPorNit(tx: Tx, nit: string): Promise<number | undefined> {
  const [compania] = await tx.select({ id: clients.id }).from(clients)
    .where(and(eq(clients.document, nit.replace(/[.\s]/g, '')), isNull(clients.deletedAt))).limit(1);
  return compania?.id;
}

export async function crearDesdeSistema(origen: SistemaAutenticado, clave: string, b: CrearTicketSistema): Promise<TicketCreadoDto> {
  return crearTicket({
    origenId: origen.sistemaId,
    sistemaId: await sistemaAfectado(origen, b.sistema),
    actor: { tipo: 'sistema', credencialId: origen.credencialId },
    canal: 'api',
    clave: `api:${clave}`,
    huella: huellaDe([b.sistema, ...huellaDatos(b), b.tipo, b.clienteNit]),
    datos: b,
  }, async (tx) => {
    const tipoId = b.tipo ? await tipoPorCodigo(tx, b.tipo) : undefined;
    return {
      prioridad: await resolverPrioridad(tx),
      tipoId,
      companiaId: b.clienteNit ? await companiaPorNit(tx, b.clienteNit) : undefined,
      avisos: b.tipo && !tipoId ? ['tipo_desconocido'] : [],
    };
  });
}

/** Cuatro campos escritos uno a uno (§9.1): nada interno puede colarse. */
export async function consultarTicket(origen: SistemaAutenticado, numero: number): Promise<TicketConsultaDto> {
  const [t] = await db.select({
    numero: flitoTickets.numero, estado: flitoTickets.estado, creadoEn: flitoTickets.creadoEn, resueltoEn: flitoTickets.resueltoEn,
  }).from(flitoTickets).where(propioDe(origen, numero));
  if (!t) throw new TicketNoEncontradoError();
  return {
    numero: t.numero, estado: estadoPublico(t.estado), creadoEn: t.creadoEn.toISOString(), resueltoEn: t.resueltoEn?.toISOString() ?? null,
  };
}
