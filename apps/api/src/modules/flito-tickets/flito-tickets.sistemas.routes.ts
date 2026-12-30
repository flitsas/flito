// `/api/integracion/tickets/v1` — los productos de FLIT reportan tickets con su credencial de sistema (Épica #15202, ADR-0069).
// Contrato para quien la consume: contracts/openapi/tickets-sistemas.v1.yaml. Un cambio aquí se avisa a esos equipos.
//
// Sin sesión de usuario (excepción aprobada en el diseño, §6; regla 4 de AGENTS.md): autentica `autenticarSistema` y cada ruta declara
// su alcance. Se monta en `app.ts` ANTES del `express.json` global y del `apiLimiter`. Cadena, en este orden:
//   credencial (401; 429 tras 20 fallos por minuto e IP) → alcance (403) → límite por sistema (429) → cuerpo (413, 415) → Zod (400) →
//   servicio.
// El cuerpo se lee después de autenticar, y el tope de 500 por IP del resto de la API no corta un pico legítimo. Nunca llama a `next()`
// hacia fuera: tiene su 404 y su manejador de errores.
//
// Errores: `TicketApiErrorDto`, sin repetir lo recibido. Al log van el código, el `x-request-id` y el sistema; nunca el cuerpo ni la
// credencial.
import { randomUUID } from 'node:crypto';
import express, { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { z } from 'zod';
import {
  type TicketAdjuntoCreadoDto, type TicketApiErrorCodigo, type TicketApiErrorDto, type TicketErrorCodigo, type TicketRecibidoDto,
} from '@operaciones/shared-types';
import { loggerFor } from '../../shared/logger.js';
import { limitePorSistema } from '../../shared/middleware/rateLimiter.js';
import { esUuid } from '../../shared/utils/uuid.js';
import { conArchivo, guardarAdjunto, ticketParaAdjuntar } from './flito-tickets.adjuntos.js';
import {
  TicketArchivoError, TicketError, TicketNoEncontradoError, TicketReferenciaError, TicketSubidasError,
} from './flito-tickets.errors.js';
import { claveIdempotencia, crearTicketSistemaSchema, paramsNumero } from './flito-tickets.esquemas.js';
import { errorSinDatos } from './flito-tickets.http.js';
import { estadoPublico } from './flito-tickets.publico.js';
import { autenticarSistema, exigirAlcance } from './flito-tickets.sistemas.auth.js';
import { consultarTicket, crearDesdeSistema, propioDe } from './flito-tickets.sistemas.service.js';

export const RUTA_TICKETS_SISTEMAS = '/api/integracion/tickets/v1';

const log = loggerFor('flito-tickets-sistemas');

/** Un error que se responde tal cual. */
class ErrorDeApi extends Error {
  constructor(readonly status: number, readonly codigo: TicketApiErrorCodigo, mensaje: string, readonly campo?: string) { super(mensaje); }
}

const campoInvalido = (campo: string, mensaje: string) => new ErrorDeApi(400, 'campo_invalido', mensaje, campo || undefined);

/** Los campos de más no se nombran: los escribió quien llama. */
function validar<T extends z.ZodType>(esquema: T, valor: unknown, campo = ''): z.output<T> {
  const r = esquema.safeParse(valor);
  if (r.success) return r.data;
  const i = r.error.issues[0]!;
  throw campoInvalido(i.path.join('.') || campo, i.code === 'unrecognized_keys' ? 'La solicitud trae campos que no se admiten.' : i.message);
}

/** Un número mal escrito tampoco existe. */
function numeroDe(req: Request): number {
  const r = paramsNumero.safeParse(req.params);
  if (!r.success) throw new TicketNoEncontradoError();
  return r.data.numero;
}

const ruta = (manejar: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req, res, next) => {
  manejar(req, res).catch(next);
};

/** El saneado global de `x-request-id` va después de este montaje. Se devuelve para que quien integra pueda citarlo. */
const conRequestId: RequestHandler = (req, res, next) => {
  const entrante = req.headers['x-request-id'];
  const id = esUuid(entrante) ? entrante : randomUUID();
  req.headers['x-request-id'] = id;
  res.set({ 'X-Request-Id': id, 'Cache-Control': 'no-store' });
  next();
};

const soloJson: RequestHandler = (req, _res, next) => {
  next(req.is('application/json') ? undefined : new ErrorDeApi(415, 'tipo_no_admitido', 'Envíe el cuerpo como application/json.'));
};

const router = Router();
router.use(conRequestId);
router.use(autenticarSistema);

router.post(
  '/tickets',
  exigirAlcance('tickets:crear'),
  limitePorSistema('crear', (s) => s.limitePorMinuto),
  soloJson,
  express.json({ limit: '64kb' }),
  ruta(async (req, res) => {
    const clave = validar(claveIdempotencia, req.headers['idempotency-key'], 'Idempotency-Key');
    const t = await crearDesdeSistema(req.sistemaTickets!, clave, validar(crearTicketSistemaSchema, req.body));
    res.status(t.repetido ? 200 : 201).json({
      numero: t.numero, estado: estadoPublico(t.estado), creadoEn: t.creadoEn, repetido: t.repetido, avisos: t.avisos,
    } satisfies TicketRecibidoDto);
  }),
);

router.post(
  '/tickets/:numero/adjuntos',
  exigirAlcance('adjuntos:subir'),
  limitePorSistema('adjuntos', () => 30),
  ruta(async (req, res) => {
    const { sistemaId, credencialId } = req.sistemaTickets!;
    const ticket = await ticketParaAdjuntar(propioDe(req.sistemaTickets!, numeroDe(req)));
    const adjunto = await conArchivo(req, res, `sistema:${sistemaId}`, (archivo) =>
      guardarAdjunto(ticket, archivo, { origen: 'api', actor: { tipo: 'sistema', credencialId } }));
    res.status(adjunto.repetido ? 200 : 201).json(adjunto satisfies TicketAdjuntoCreadoDto);
  }),
);

router.get(
  '/tickets/:numero',
  exigirAlcance('tickets:consultar'),
  limitePorSistema('consultar', () => 300),
  ruta(async (req, res) => { res.json(await consultarTicket(req.sistemaTickets!, numeroDe(req))); }),
);

router.use((_req, _res, next) => { next(new ErrorDeApi(404, 'no_encontrado', 'La ruta no existe.')); });

/** Los códigos internos que son también del contrato externo. Uno que falte aquí es un 500: no se publica sin decidirlo. */
const CONFLICTO: Partial<Record<TicketErrorCodigo, TicketApiErrorCodigo>> = {
  clave_reutilizada: 'clave_reutilizada', ticket_resuelto: 'ticket_resuelto', adjuntos_completos: 'adjuntos_completos',
};
const ARCHIVO = { 400: 'campo_invalido', 413: 'archivo_muy_grande', 415: 'tipo_no_admitido' } as const;

function traducir(e: unknown): ErrorDeApi | null {
  if (e instanceof ErrorDeApi) return e;
  if (e instanceof TicketNoEncontradoError) return new ErrorDeApi(404, 'no_encontrado', e.message);
  if (e instanceof TicketReferenciaError) return campoInvalido(e.campo, e.message);
  if (e instanceof TicketArchivoError) return new ErrorDeApi(e.status, ARCHIVO[e.status], e.message, e.status === 400 ? 'archivo' : undefined);
  if (e instanceof TicketSubidasError) return new ErrorDeApi(429, 'limite_superado', e.message);
  if (e instanceof TicketError) {
    const codigo = CONFLICTO[e.codigo];
    return codigo ? new ErrorDeApi(409, codigo, e.message) : null;
  }
  // Lo que lanza `express.json`. Su error lleva el cuerpo recibido: no se registra ni se reenvía.
  const { type, status } = (e ?? {}) as { type?: string; status?: number };
  if (type === 'entity.too.large') return new ErrorDeApi(413, 'cuerpo_muy_grande', 'El cuerpo pesa más de 64 KB.');
  if (type === 'charset.unsupported' || type === 'encoding.unsupported') {
    return new ErrorDeApi(415, 'tipo_no_admitido', 'Envíe el cuerpo como application/json en UTF-8.');
  }
  if (type !== undefined && status === 400) return new ErrorDeApi(400, 'campo_invalido', 'El cuerpo no es un JSON válido.');
  return null;
}

router.use((e: unknown, req: Request, res: Response, _next: NextFunction) => {
  const requestId = req.headers['x-request-id'];
  const conocido = traducir(e);
  if (!conocido) log.error({ err: errorSinDatos(e).message, requestId, sistemaId: req.sistemaTickets?.sistemaId }, 'API de tickets: error inesperado');
  if (res.headersSent) { res.destroy(); return; }
  if (!conocido) {
    res.status(500).json({ error: 'No se pudo completar. Intente de nuevo.', codigo: 'error_interno' } satisfies TicketApiErrorDto);
    return;
  }
  if (conocido.status === 429) res.set('Retry-After', '5');
  res.status(conocido.status).json({
    error: conocido.message, codigo: conocido.codigo, ...(conocido.campo ? { campo: conocido.campo } : {}),
  } satisfies TicketApiErrorDto);
});

export default router;
