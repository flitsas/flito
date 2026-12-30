// `/api/public/tickets/asignado` — el asignado sin acceso a la consola, con el enlace de su correo (Épica #15202, §6.5 y §9.2).
// PÚBLICO a propósito: no hay sesión. Lo autoriza el token del enlace, que se comprueba en cada petición y alcanza a un solo ticket.
//
// RN-TCK-62 · El token va en el cuerpo; al subir un archivo, en la cabecera `x-ticket-token`. Nunca en la URL ni en el log.
// RN-TCK-63 · Toda lectura queda en `pii_access_log` ANTES de responder. Si no se puede registrar, 503 sin datos: es el único rastro.
// RN-TCK-64 · Lo mal formado se rechaza antes del límite por IP; lo demás lo cuenta, sirva o no el token.
//
// Errores (`TicketEnlaceErrorDto`): 400 `datos_invalidos` · 404 `enlace_no_valido`, idéntico para inexistente, revocado y ajeno · 409
// `enlace_vigente`, `respuesta_con_archivo`, `adjuntos_completos` · 410 `enlace_vencido` · 413 · 415 · 429 · 503 `no_disponible`.
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { TICKET_ENLACE_CABECERA, type TicketEnlaceErrorCodigo, type TicketEnlaceErrorDto } from '@operaciones/shared-types';
import {
  ticketsEnlaceAdjuntarLimiter, ticketsEnlaceConsultarLimiter, ticketsEnlaceDescargarLimiter, ticketsEnlaceRenovarLimiter,
  ticketsEnlaceResponderLimiter,
} from '../../shared/middleware/rateLimiter.js';
import { logPiiAccessOrThrow, PiiAccessLogError } from '../../shared/pii-audit.js';
import { contentDispositionArchivo } from '../../shared/utils/content-disposition.js';
import { conArchivo } from './flito-tickets.adjuntos.js';
import {
  abrirEnlace, adjuntarConEnlace, consultarEnlace, descargarConEnlace, exigirRespuestaPropia, renovarEnlace, responderConEnlace,
  type EnlaceAbierto,
} from './flito-tickets.asignado.js';
import { FORMATO_TOKEN } from './flito-tickets.enlaces.js';
import {
  EnlaceError, enlaceNoValido, TicketArchivoError, TicketConflictoError, TicketNoEncontradoError, TicketSubidasError,
} from './flito-tickets.errors.js';
import { adjuntoEnlaceSchema, enlaceSchema, queryRespuesta, responderEnlaceSchema } from './flito-tickets.esquemas.js';
import { EntradaInvalidaError, errorSinDatos, validar } from './flito-tickets.http.js';

const router = Router();

router.use((_req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
  next();
});

function responderError(e: unknown, res: Response, next: NextFunction): void {
  const decir = (status: number, codigo: TicketEnlaceErrorCodigo, error: string, campos?: TicketEnlaceErrorDto['campos']) => {
    res.status(status).json({ error, codigo, campos } satisfies TicketEnlaceErrorDto);
  };
  if (res.headersSent) next(errorSinDatos(e));
  else if (e instanceof EnlaceError) decir(e.status, e.codigo, e.message);
  else if (e instanceof EntradaInvalidaError) decir(400, 'datos_invalidos', e.message, e.campos);
  else if (e instanceof TicketArchivoError) decir(e.status, e.codigo as TicketEnlaceErrorCodigo, e.message);
  else if (e instanceof TicketSubidasError) { res.set('Retry-After', '5'); decir(429, 'subidas_en_curso', e.message); }
  else if (e instanceof TicketConflictoError && e.codigo === 'adjuntos_completos') decir(409, 'adjuntos_completos', e.message);
  // Un archivo que no es suyo, o un ticket resuelto mientras tanto: el mismo 404 que un enlace que no existe.
  else if (e instanceof TicketNoEncontradoError || e instanceof TicketConflictoError) responderError(enlaceNoValido(), res, next);
  else if (e instanceof PiiAccessLogError) decir(503, 'no_disponible', 'No pudimos abrir el ticket. Intente de nuevo en unos minutos.');
  else next(errorSinDatos(e));
}

const ruta = (manejar: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req, res, next) => {
  manejar(req, res).catch((e: unknown) => { responderError(e, res, next); });
};

/** RN-TCK-64: lo que no tiene forma de pedido no gasta el cupo de quien comparte esa IP. */
const conForma = (comprobar: (req: Request) => void): RequestHandler => (req, res, next) => {
  try { comprobar(req); } catch (e) { responderError(e, res, next); return; }
  next();
};
const conToken = (token: string): string => {
  if (!FORMATO_TOKEN.test(token)) throw enlaceNoValido();
  return token;
};
const tokenDeCabecera = (req: Request): string => conToken(req.get(TICKET_ENLACE_CABECERA) ?? '');

const registrar = (req: Request, x: EnlaceAbierto, accion: 'read' | 'export', que: string, campos: string[]) => logPiiAccessOrThrow(req, {
  resourceTipo: 'flito_ticket', resourceId: x.numero, accion, motivo: `Enlace del asignado ${x.asignableId} · ${que}`, camposAccedidos: campos,
});

/** `TicketEnlaceBody` → `TicketEnlaceDto`. */
router.post('/asignado/consultar', conForma((req) => conToken(validar(enlaceSchema, req.body).token)), ticketsEnlaceConsultarLimiter,
  ruta(async (req, res) => {
    const x = await abrirEnlace(validar(enlaceSchema, req.body).token);
    const ticket = await consultarEnlace(x);
    await registrar(req, x, 'read', 'consulta', ['titulo', 'detalle', 'respuestas', 'adjuntos']);
    res.json(ticket);
  }));

/** `ResponderEnlaceBody` → 201 `TicketRespuestaEnlaceDto`. Queda como nota interna: al cliente no le llega. */
router.post('/asignado/responder', conForma((req) => conToken(validar(responderEnlaceSchema, req.body).token)), ticketsEnlaceResponderLimiter,
  ruta(async (req, res) => {
    const { token, mensaje } = validar(responderEnlaceSchema, req.body);
    res.status(201).json(await responderConEnlace(await abrirEnlace(token), mensaje));
  }));

/** `DescargarAdjuntoEnlaceBody` → el archivo, siempre como descarga. */
router.post('/asignado/adjunto', conForma((req) => conToken(validar(adjuntoEnlaceSchema, req.body).token)), ticketsEnlaceDescargarLimiter,
  ruta(async (req, res) => {
    const { token, adjuntoId } = validar(adjuntoEnlaceSchema, req.body);
    const x = await abrirEnlace(token);
    const f = await descargarConEnlace(x, adjuntoId);
    f.stream.once('error', () => { res.destroy(); });
    try {
      await registrar(req, x, 'export', `descarga del adjunto ${adjuntoId}`, ['adjunto']);
    } catch (e) {
      f.stream.destroy();
      throw e;
    }
    if (res.destroyed) { f.stream.destroy(); return; } // Se cortó mientras tanto: 'close' ya pasó.
    res.set({
      'Content-Type': f.mime, 'Content-Length': String(f.bytes), 'Content-Disposition': contentDispositionArchivo(f.nombre),
      'X-Content-Type-Options': 'nosniff',
    });
    res.once('close', () => { f.stream.destroy(); });
    f.stream.pipe(res);
  }));

/** `?respuestaId=` y `multipart/form-data` con un archivo en la parte `archivo` → 201 `TicketAdjuntoEnlaceDto`; 200 si ya estaba. El token se
 *  comprueba antes de leer el archivo. */
router.post('/asignado/adjuntar', conForma((req) => { tokenDeCabecera(req); validar(queryRespuesta, req.query); }), ticketsEnlaceAdjuntarLimiter,
  ruta(async (req, res) => {
    const x = await abrirEnlace(tokenDeCabecera(req));
    const { respuestaId } = validar(queryRespuesta, req.query);
    await exigirRespuestaPropia(x, respuestaId);
    const adjunto = await conArchivo(req, res, `enlace:${x.id}`, (archivo) => adjuntarConEnlace(x, respuestaId, archivo));
    res.status(adjunto.repetido ? 200 : 201).json(adjunto);
  }));

/** `TicketEnlaceBody` → 202 sin decir a qué correo. Solo con un enlace vencido por tiempo. */
router.post('/asignado/renovar', conForma((req) => conToken(validar(enlaceSchema, req.body).token)), ticketsEnlaceRenovarLimiter,
  ruta(async (req, res) => {
    await renovarEnlace(validar(enlaceSchema, req.body).token);
    res.status(202).json({ ok: true });
  }));

export default router;
