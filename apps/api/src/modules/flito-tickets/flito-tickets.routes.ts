// `/api/flito/tickets` — consola de soporte (Épica #15202, ADR-0069). Diseño: docs/diseno/epica-15202-soporte-tickets.md §6.4.
// Montado SIN `conAlcance`: cerrado a todo usuario con enlace.
//
// RN-TCK-A · Toda ruta exige sesión y su función (`exigirFuncion`). No hay endpoints públicos: la API de los sistemas y los
//   enlaces van en otros montajes (PR 2 y 3).
// RN-TCK-B · Las lecturas con datos personales quedan en `pii_access_log`; el motivo nunca lleva lo buscado. Las mutaciones van
//   por la bitácora del ticket y por `audit()`, sin textos.
// RN-TCK-C · Los filtros de búsqueda van en el cuerpo: pueden llevar un nombre o una placa.
//
// Errores: 400 `datos_invalidos` / `referencia_invalida` (con `campos`) · 403 · 404 `no_encontrado` · 409 `ticket_cambio` (con
// `estado` y `version` actuales), `transicion_no_permitida`, `ticket_resuelto`, `clave_reutilizada`, `asignable_inactivo`.
import { Router, type Request } from 'express';
import { audit } from '../../shared/middleware/audit.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, tieneFuncion } from '../../shared/middleware/exigir-funcion.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import configRoutes from './flito-tickets.config.routes.js';
import { leerOpciones } from './flito-tickets.catalogos.js';
import { opcionesAsignables } from './flito-tickets.directorio.js';
import {
  asignarSchema, buscarTicketsSchema, clasificarSchema, crearTicketSchema, estadoSchema, notaSchema, paramsId, paramsNumero, queryEventos,
  querySistema, reabrirSchema, resolverSchema, responderSchema,
} from './flito-tickets.esquemas.js';
import {
  anotarTicket, asignarTicket, cambiarEstadoTicket, clasificarTicket, reabrirTicket, resolverTicket, responderTicket,
} from './flito-tickets.gestion.js';
import { ruta, usuarioDe, validar } from './flito-tickets.http.js';
import { opcionesDeModulo } from './flito-tickets.modulos.js';
import { buscarTickets, crearDesdeConsola, leerBitacora, leerTicket } from './flito-tickets.service.js';
import type { TicketDetalleDto, TicketMutadoDto } from '@operaciones/shared-types';

const router = Router();

router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authMiddleware);
// Rutas literales de configuración: antes que `/:id`.
router.use(configRoutes);

const auditar = (req: Request, accion: string, t: TicketMutadoDto) =>
  audit(req, { action: 'update', resource: 'flito_ticket', resourceId: t.id, detail: `${accion} · ticket ${t.numero}` });

const registrarLectura = (req: Request, t: TicketDetalleDto) => logPiiAccess(req, {
  resourceTipo: 'flito_ticket', resourceId: t.numero, accion: 'read', motivo: 'Detalle del ticket',
  camposAccedidos: ['titulo', 'detalle', 'reportante_nombre', 'reportante_correo', 'reportante_telefono', 'referencias'],
});

// ── Selectores ───────────────────────────────────────────────────────────────────────────────────────────────────────
router.get('/opciones', exigirFuncion('tickets.consola.ver'), ruta(async (_req, res) => {
  res.json(await leerOpciones());
}));

/** `?sistemaId=` → módulos y submódulos vigentes del sistema. */
router.get('/opciones/modulos', exigirFuncion('tickets.consola.ver'), ruta(async (req, res) => {
  res.json(await opcionesDeModulo(validar(querySistema, req.query).sistemaId));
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

/** Queda como evento público. El correo a quien reportó llega en el PR 3. */
router.post('/:id/respuestas', exigirFuncion('tickets.gestion.operar'), ruta(async (req, res) => {
  const t = await responderTicket(validar(paramsId, req.params).id, validar(responderSchema, req.body), usuarioDe(req));
  await auditar(req, 'responder', t);
  res.status(201).json(t);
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
