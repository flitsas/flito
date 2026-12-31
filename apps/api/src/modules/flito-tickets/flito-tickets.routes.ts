// `/api/flito/tickets` — consola de soporte (Épica #15202, ADR-0069). Diseño: docs/diseno/epica-15202-soporte-tickets.md §6.4.
// Montado SIN `conAlcance`: cerrado a todo usuario con enlace.
//
// RN-TCK-A · Toda ruta exige sesión y su función (`exigirFuncion`), salvo «Pedir soporte» (`/solicitudes`), que solo escribe datos de
//   quien la usa. La API de los sistemas (`flito-tickets.sistemas.routes.ts`) y el enlace del asignado (`…public.routes.ts`) van en
//   otros montajes.
// RN-TCK-B · Las lecturas con datos personales quedan en `pii_access_log`; el motivo nunca lleva lo buscado. Las mutaciones van
//   por la bitácora del ticket y por `audit()`, sin textos.
// RN-TCK-C · Los filtros de búsqueda van en el cuerpo: pueden llevar un nombre o una placa.
//
// Errores: 400 `datos_invalidos` / `referencia_invalida` (con `campos`) · 403 · 404 `no_encontrado` · 409 `ticket_cambio` (con
// `estado` y `version` actuales), `transicion_no_permitida`, `ticket_resuelto`, `clave_reutilizada`, `asignable_inactivo`,
// `sin_responsable`, `responsable_con_acceso`.
import { Router, type Request } from 'express';
import { audit } from '../../shared/middleware/audit.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, tieneFuncion } from '../../shared/middleware/exigir-funcion.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { contentDispositionArchivo } from '../../shared/utils/content-disposition.js';
import { registrarAccesoCliente } from '../siigo/siigo.pii.js';
import { abrirAdjunto, conArchivo, guardarAdjunto, ticketDeConsola } from './flito-tickets.adjuntos.js';
import configRoutes from './flito-tickets.config.routes.js';
import credencialesRoutes from './flito-tickets.credenciales.routes.js';
import { leerOpciones } from './flito-tickets.catalogos.js';
import { vistaDelCorreo } from './flito-tickets.correos.consulta.js';
import { opcionesAsignables } from './flito-tickets.directorio.js';
import {
  asignarSchema, buscarCompaniasSchema, buscarTicketsSchema, clasificarSchema, crearTicketSchema, estadoSchema, notaSchema, paramsAdjunto, paramsId, paramsNumero,
  queryEventos, querySistema, reabrirSchema, resolverSchema, responderSchema, vistaCorreoSchema,
} from './flito-tickets.esquemas.js';
import {
  anotarTicket, asignarTicket, cambiarEstadoTicket, clasificarTicket, reabrirTicket, reenviarEnlace, resolverTicket, responderTicket,
  revocarEnlace,
} from './flito-tickets.gestion.js';
import { ruta, usuarioDe, validar } from './flito-tickets.http.js';
import { opcionesDeModulo } from './flito-tickets.modulos.js';
import { buscarCompanias, buscarTickets, crearDesdeConsola, leerBitacora, leerTicket } from './flito-tickets.service.js';
import solicitudesRoutes from './flito-tickets.solicitudes.routes.js';
import type { TicketDetalleDto, TicketMutadoDto } from '@operaciones/shared-types';

const router = Router();

router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authMiddleware);
// Rutas literales: antes que `/:id`.
router.use('/solicitudes', solicitudesRoutes);
router.use(credencialesRoutes);
router.use(configRoutes);

const auditar = (req: Request, accion: string, t: TicketMutadoDto) =>
  audit(req, { action: 'update', resource: 'flito_ticket', resourceId: t.id, detail: `${accion} · ticket ${t.numero}` });

const registrarLectura = (req: Request, t: TicketDetalleDto) => logPiiAccess(req, {
  resourceTipo: 'flito_ticket', resourceId: t.numero, accion: 'read', motivo: 'Detalle del ticket',
  camposAccedidos: ['titulo', 'detalle', 'reportante_nombre', 'reportante_correo', 'reportante_telefono', 'referencias', 'responsable'],
});

// ── Selectores ───────────────────────────────────────────────────────────────────────────────────────────────────────
router.get('/opciones', exigirFuncion('tickets.consola.ver'), ruta(async (_req, res) => {
  res.json(await leerOpciones());
}));

/** `?sistemaId=` → módulos y submódulos vigentes del sistema. */
router.get('/opciones/modulos', exigirFuncion('tickets.consola.ver'), ruta(async (req, res) => {
  res.json(await opcionesDeModulo(validar(querySistema, req.query).sistemaId));
}));

/** `BuscarCompaniasTicketBody` → `TicketCompaniaOpcionDto[]`, hasta 20. Lo escrito va en el cuerpo: una compañía puede ser una persona. */
router.post('/opciones/companias/buscar', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const companias = await buscarCompanias(validar(buscarCompaniasSchema, req.body).texto);
  await registrarAccesoCliente(req, { accion: 'search', campos: ['name'], filas: companias.length });
  res.json(companias);
}));

/** A quién se le puede asignar. Sin correo. */
router.get('/asignables', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const personas = await opcionesAsignables();
  await logPiiAccess(req, {
    resourceTipo: 'flito_ticket_asignable', resourceId: null, accion: 'read', motivo: `Lista para asignar · ${personas.length} filas`,
    camposAccedidos: ['nombre'],
  });
  res.json(personas);
}));

// ── Crear y consultar ────────────────────────────────────────────────────────────────────────────────────────────────
/** `CrearTicketConsolaBody` → 201 `TicketCreadoDto`; 200 si la clave ya se había usado con el mismo contenido.
 *  Con `asignableId` exige también `tickets.gestion.operar`: asignar es «Gestionar» (§7). */
router.post('/', exigirFuncion('tickets.consola.crear'), ruta(async (req, res) => {
  const cuerpo = validar(crearTicketSchema, req.body);
  if (cuerpo.asignableId !== undefined && !(await tieneFuncion(req, 'tickets.gestion.operar'))) {
    res.status(403).json({
      error: 'Para asignar el ticket al crearlo necesita el permiso de gestionar tickets.', funcion: 'tickets.gestion.operar', motivo: 'sin_funcion',
    });
    return;
  }
  const ticket = await crearDesdeConsola(cuerpo, usuarioDe(req));
  if (!ticket.repetido) {
    await audit(req, { action: 'create', resource: 'flito_ticket', resourceId: ticket.id, detail: `crear · ticket ${ticket.numero}` });
  }
  res.status(ticket.repetido ? 200 : 201).json(ticket);
}));

/** `BuscarTicketsBody` → `TicketsPaginaDto`. */
router.post('/buscar', exigirFuncion('tickets.consola.ver'), ruta(async (req, res) => {
  const pagina = await buscarTickets(validar(buscarTicketsSchema, req.body ?? {}), usuarioDe(req));
  await logPiiAccess(req, {
    resourceTipo: 'flito_ticket', resourceId: null, accion: 'search', motivo: `Bandeja · ${pagina.filas.length} filas`,
    camposAccedidos: ['titulo', 'responsable'],
  });
  res.json(pagina);
}));

router.get('/numero/:numero', exigirFuncion('tickets.consola.ver'), ruta(async (req, res) => {
  const ticket = await leerTicket(validar(paramsNumero, req.params));
  await registrarLectura(req, ticket);
  res.json(ticket);
}));

router.get('/:id', exigirFuncion('tickets.consola.ver'), ruta(async (req, res) => {
  const ticket = await leerTicket(validar(paramsId, req.params));
  await registrarLectura(req, ticket);
  res.json(ticket);
}));

/** `?despues=<orden>&limite=` → `TicketEventosDto`, en orden de escritura. */
router.get('/:id/eventos', exigirFuncion('tickets.consola.ver'), ruta(async (req, res) => {
  const { id } = validar(paramsId, req.params);
  const { despues, limite } = validar(queryEventos, req.query);
  const { numero, ...bitacora } = await leerBitacora(id, despues, limite);
  await logPiiAccess(req, {
    resourceTipo: 'flito_ticket', resourceId: numero, accion: 'read', motivo: `Bitácora · ${bitacora.eventos.length} eventos`,
    camposAccedidos: ['textos', 'actor'],
  });
  res.json(bitacora);
}));

// ── Archivos ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `multipart/form-data` con un archivo en la parte `archivo`. 201 `TicketAdjuntoCreadoDto`; 200 si el ticket ya lo tenía. */
router.post('/:id/adjuntos', exigirFuncion('tickets.consola.crear'), ruta(async (req, res) => {
  const ticket = await ticketDeConsola(validar(paramsId, req.params).id);
  const usuarioId = usuarioDe(req);
  const adjunto = await conArchivo(req, res, `usuario:${usuarioId}`, (archivo) =>
    guardarAdjunto(ticket, archivo, { origen: 'consola', actor: { tipo: 'usuario', usuarioId } }));
  if (!adjunto.repetido) {
    await audit(req, { action: 'upload', resource: 'flito_ticket_adjunto', resourceId: adjunto.id, detail: `adjuntar · ticket ${ticket.numero}` });
  }
  res.status(adjunto.repetido ? 200 : 201).json(adjunto);
}));

/** Siempre como descarga y con el tipo que dijeron los bytes al recibirlo. El nombre del archivo no va al registro de acceso. */
router.get('/:id/adjuntos/:adjuntoId', exigirFuncion('tickets.consola.ver'), ruta(async (req, res) => {
  const { id, adjuntoId } = validar(paramsAdjunto, req.params);
  const a = await abrirAdjunto(id, adjuntoId);
  a.stream.once('error', () => { res.destroy(); });
  await logPiiAccess(req, {
    resourceTipo: 'flito_ticket', resourceId: a.numero, accion: 'export', motivo: `Descarga del adjunto ${adjuntoId}`, camposAccedidos: ['adjunto'],
  });
  if (res.destroyed) { a.stream.destroy(); return; } // Se cortó mientras tanto: 'close' ya pasó.
  res.set({
    'Content-Type': a.mime, 'Content-Length': String(a.bytes), 'Content-Disposition': contentDispositionArchivo(a.nombre),
    'X-Content-Type-Options': 'nosniff',
  });
  res.once('close', () => { a.stream.destroy(); });
  a.stream.pipe(res);
}));

// ── Gestionar: todas devuelven `TicketMutadoDto` ─────────────────────────────────────────────────────────────────────
router.post('/:id/estado', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const t = await cambiarEstadoTicket(validar(paramsId, req.params).id, validar(estadoSchema, req.body), usuarioDe(req));
  await auditar(req, 'cambiar estado', t);
  res.json(t);
}));

router.post('/:id/clasificacion', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const t = await clasificarTicket(validar(paramsId, req.params).id, validar(clasificarSchema, req.body), usuarioDe(req));
  await auditar(req, 'clasificar', t);
  res.json(t);
}));

/** Asignar a alguien del directorio, o tomarlo con `{ aMi: true }`. */
router.post('/:id/asignar', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const t = await asignarTicket(validar(paramsId, req.params).id, validar(asignarSchema, req.body), usuarioDe(req));
  await auditar(req, 'asignar', t);
  res.json(t);
}));

/** Sin `version`: solo agrega. */
router.post('/:id/notas', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const t = await anotarTicket(validar(paramsId, req.params).id, validar(notaSchema, req.body), usuarioDe(req));
  await auditar(req, 'anotar', t);
  res.status(201).json(t);
}));

/** Queda como evento público. Con `avisarCliente`, también le llega por correo a quien reportó. */
router.post('/:id/respuestas', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const t = await responderTicket(validar(paramsId, req.params).id, validar(responderSchema, req.body), usuarioDe(req));
  await auditar(req, 'responder', t);
  res.status(201).json(t);
}));

/** `VistaCorreoTicketBody` → `TicketCorreoVistaDto`: cómo le llegaría a quien reportó. No guarda ni envía nada. Lleva su correo, así que queda
 *  registrada como lectura del ticket (§9.3). */
router.post('/:id/respuestas/vista', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const { numero, ...vista } = await vistaDelCorreo(validar(paramsId, req.params).id, validar(vistaCorreoSchema, req.body));
  await logPiiAccess(req, {
    resourceTipo: 'flito_ticket', resourceId: numero, accion: 'read', motivo: 'Vista previa del correo', camposAccedidos: ['titulo', 'reportante_correo'],
  });
  res.json(vista);
}));

/** Un enlace nuevo por correo para el responsable que no entra a la consola; el anterior deja de servir. 202: sale con la cola. */
router.post('/:id/enlace/reenviar', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const t = await reenviarEnlace(validar(paramsId, req.params).id);
  await auditar(req, 'reenviar enlace', t);
  res.status(202).json(t);
}));

/** El enlace vigente deja de servir en el momento. */
router.post('/:id/enlace/revocar', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const t = await revocarEnlace(validar(paramsId, req.params).id);
  await auditar(req, 'revocar enlace', t);
  res.json(t);
}));

router.post('/:id/resolver', exigirFuncion('tickets.gestion.resolver'), ruta(async (req, res) => {
  const t = await resolverTicket(validar(paramsId, req.params).id, validar(resolverSchema, req.body), usuarioDe(req));
  await auditar(req, 'resolver', t);
  res.json(t);
}));

router.post('/:id/reabrir', exigirFuncion('tickets.gestion.resolver'), ruta(async (req, res) => {
  const t = await reabrirTicket(validar(paramsId, req.params).id, validar(reabrirSchema, req.body), usuarioDe(req));
  await auditar(req, 'reabrir', t);
  res.json(t);
}));

export default router;
