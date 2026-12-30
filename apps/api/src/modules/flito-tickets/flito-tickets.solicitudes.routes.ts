// «Pedir soporte» desde cualquier pantalla (Épica #15202, §6.4): `/api/flito/tickets/solicitudes`. La monta `flito-tickets.routes.ts`,
// después de su `authMiddleware`.
//
// RN-TCK-37 · Basta la sesión, también con enlace (cliente, proveedor, tránsito): las dos rutas están en `RUTAS_TRANSVERSALES`. No
//   exigen función a propósito (§7) y solo escriben datos de quien las usa: quién es y de qué compañía salen de la sesión.
// RN-TCK-38 · Solo se adjunta a una solicitud propia. La de otra persona da el mismo 404 que una que no existe.
import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import type { CrearSolicitudSoporteBody, SolicitudSoporteCreadaDto, TicketCreadoDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoTickets, users } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import { ticketsSolicitudesLimiter } from '../../shared/middleware/rateLimiter.js';
import { conArchivo, guardarAdjunto, ticketParaAdjuntar } from './flito-tickets.adjuntos.js';
import { resolverPrioridad } from './flito-tickets.catalogos.js';
import { TicketReferenciaError } from './flito-tickets.errors.js';
import { crearSolicitudSchema, paramsId } from './flito-tickets.esquemas.js';
import { ruta, usuarioDe, validar } from './flito-tickets.http.js';
import { crearTicket, huellaDatos, huellaDe, sistemaFlito } from './flito-tickets.service.js';

const router = Router();

async function crearSolicitud(b: CrearSolicitudSoporteBody, usuarioId: number): Promise<TicketCreadoDto> {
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

/** `CrearSolicitudSoporteBody` → 201 `SolicitudSoporteCreadaDto`; 200 si la clave ya se había usado con el mismo contenido. */
router.post('/', ticketsSolicitudesLimiter, ruta(async (req, res) => {
  const t = await crearSolicitud(validar(crearSolicitudSchema, req.body), usuarioDe(req));
  if (!t.repetido) await audit(req, { action: 'create', resource: 'flito_ticket', resourceId: t.id, detail: `pedir soporte · ticket ${t.numero}` });
  res.status(t.repetido ? 200 : 201).json({ id: t.id, numero: t.numero, repetido: t.repetido } satisfies SolicitudSoporteCreadaDto);
}));

/** `multipart/form-data` con un archivo en la parte `archivo`. 201 `TicketAdjuntoCreadoDto`; 200 si ya estaba. */
router.post('/:id/adjuntos', ruta(async (req, res) => {
  const usuarioId = usuarioDe(req);
  const ticket = await ticketParaAdjuntar(and(
    eq(flitoTickets.id, validar(paramsId, req.params).id), eq(flitoTickets.canal, 'flito'), eq(flitoTickets.creadoPorId, usuarioId))!);
  const adjunto = await conArchivo(req, res, `usuario:${usuarioId}`, (archivo) =>
    guardarAdjunto(ticket, archivo, { origen: 'flito', actor: { tipo: 'usuario', usuarioId } }));
  if (!adjunto.repetido) {
    await audit(req, { action: 'upload', resource: 'flito_ticket_adjunto', resourceId: adjunto.id, detail: `pedir soporte · ticket ${ticket.numero}` });
  }
  res.status(adjunto.repetido ? 200 : 201).json(adjunto);
}));

export default router;
