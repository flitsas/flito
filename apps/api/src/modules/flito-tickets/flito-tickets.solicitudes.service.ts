// «Pedir soporte» (Épica #15202, §6.4): el ticket que crea una persona con su sesión.
//
// RN-TCK-37 · Quién es y de qué compañía salen de su cuenta, nunca del cuerpo.
// RN-TCK-38 · Solo se adjunta a una solicitud propia. La de otra persona da el mismo 404 que una que no existe.
import { and, eq } from 'drizzle-orm';
import type { CrearSolicitudSoporteBody, TicketCreadoDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoTickets, users } from '../../db/schema.js';
import { ticketParaAdjuntar, type TicketParaAdjuntar } from './flito-tickets.adjuntos.js';
import { resolverPrioridad } from './flito-tickets.catalogos.js';
import { TicketReferenciaError } from './flito-tickets.errors.js';
import { crearTicket, huellaDatos, huellaDe, sistemaFlito } from './flito-tickets.service.js';

export async function crearSolicitud(b: CrearSolicitudSoporteBody, usuarioId: number): Promise<TicketCreadoDto> {
  const [yo] = await db.select({ nombre: users.name, correo: users.email, companiaId: users.companiaId }).from(users).where(eq(users.id, usuarioId));
  const correo = b.correo ?? yo!.correo;
  if (!correo) throw new TicketReferenciaError('correo', 'Escriba el correo donde quiere recibir la respuesta.');
  const { titulo, detalle, modulo, submodulo, telefono } = b;
  const datos = { titulo, detalle, modulo, submodulo, reportante: { nombre: yo!.nombre, correo, telefono } };
  const origenId = await sistemaFlito();
  return crearTicket({
    origenId,
    sistemaId: origenId,
    actor: { tipo: 'usuario', usuarioId },
    canal: 'flito',
    clave: `solicitud:${usuarioId}:${b.claveIdempotencia}`,
    huella: huellaDe(huellaDatos(datos)),
    datos,
  }, async (tx) => ({ prioridad: await resolverPrioridad(tx), companiaId: yo!.companiaId }));
}

/** RN-TCK-38. */
export const solicitudPropia = (id: string, usuarioId: number): Promise<TicketParaAdjuntar> =>
  ticketParaAdjuntar(and(eq(flitoTickets.id, id), eq(flitoTickets.canal, 'flito'), eq(flitoTickets.creadoPorId, usuarioId))!);
