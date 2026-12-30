// «Pedir soporte» desde cualquier pantalla (Épica #15202, §6.4): `/api/flito/tickets/solicitudes`. La monta `flito-tickets.routes.ts`,
// después de su `authMiddleware`.
//
// Basta la sesión, también con enlace (cliente, proveedor, tránsito): las dos rutas están en `RUTAS_TRANSVERSALES`. No exigen función a
// propósito (§7): solo escriben datos de quien las usa (RN-TCK-37 y 38, en el servicio).
import { Router } from 'express';
import type { CrearSolicitudSoporteBody, SolicitudSoporteCreadaDto } from '@operaciones/shared-types';
import { audit } from '../../shared/middleware/audit.js';
import { ticketsSolicitudesLimiter } from '../../shared/middleware/rateLimiter.js';
import { conArchivo, guardarAdjunto } from './flito-tickets.adjuntos.js';
import { crearSolicitudSchema, paramsId } from './flito-tickets.esquemas.js';
import { ruta, usuarioDe, validar } from './flito-tickets.http.js';
import { crearSolicitud, solicitudPropia } from './flito-tickets.solicitudes.service.js';

const router = Router();

/**
 * `CrearSolicitudSoporteBody` → 201 `SolicitudSoporteCreadaDto`; 200 si la clave ya se había usado con el mismo contenido. El cuerpo se
 * valida antes del limitador: uno mal formado no gasta cupo.
 */
router.post('/', ruta(async (req, _res, next) => {
  req.body = validar(crearSolicitudSchema, req.body);
  next();
}), ticketsSolicitudesLimiter, ruta(async (req, res) => {
  const t = await crearSolicitud(req.body as CrearSolicitudSoporteBody, usuarioDe(req));
  if (!t.repetido) await audit(req, { action: 'create', resource: 'flito_ticket', resourceId: t.id, detail: `pedir soporte · ticket ${t.numero}` });
  res.status(t.repetido ? 200 : 201).json({ id: t.id, numero: t.numero, repetido: t.repetido } satisfies SolicitudSoporteCreadaDto);
}));

/** `multipart/form-data` con un archivo en la parte `archivo`. 201 `TicketAdjuntoCreadoDto`; 200 si ya estaba. */
router.post('/:id/adjuntos', ruta(async (req, res) => {
  const usuarioId = usuarioDe(req);
  const ticket = await solicitudPropia(validar(paramsId, req.params).id, usuarioId);
  const adjunto = await conArchivo(req, res, `usuario:${usuarioId}`, (archivo) =>
    guardarAdjunto(ticket, archivo, { origen: 'flito', actor: { tipo: 'usuario', usuarioId } }));
  if (!adjunto.repetido) {
    await audit(req, { action: 'upload', resource: 'flito_ticket_adjunto', resourceId: adjunto.id, detail: `pedir soporte · ticket ${ticket.numero}` });
  }
  res.status(adjunto.repetido ? 200 : 201).json(adjunto);
}));

export default router;
