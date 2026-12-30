// Autenticación de los productos de FLIT en la API de tickets (Épica #15202, §6.1 y §6.2): `Authorization: Bearer flk_…`.
//
// RN-TCK-32 · Credencial y sistema se leen en cada petición, sin caché: revocar tiene efecto inmediato.
// RN-TCK-33 · El 401 no dice por qué: inexistente, vencida, revocada y de un sistema suspendido responden igual.
// RN-TCK-34 · El secreto no sale de aquí: se busca por su hash, y ni él ni la cabecera van al log.
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { TicketAlcance, TicketApiErrorDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoTicketCredenciales, flitoTicketSistemas } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { ticketsFallidosLimiter } from '../../shared/middleware/rateLimiter.js';
import { estadoCredencial, hashSecreto } from './flito-tickets.credenciales.js';

const log = loggerFor('flito-tickets-sistemas');
const c = flitoTicketCredenciales;
const s = flitoTicketSistemas;

export interface SistemaAutenticado {
  credencialId: string; sistemaId: string; esCanal: boolean; limitePorMinuto: number; alcances: readonly string[];
}

declare module 'express-serve-static-core' {
  interface Request {
    /** Lo pone `autenticarSistema`. */
    sistemaTickets?: SistemaAutenticado;
  }
}

const FORMATO = /^Bearer (flk_(?:dev|qa|pdn)_[A-Za-z0-9_-]{43})$/;

async function resolver(cabecera: string | undefined): Promise<SistemaAutenticado | null> {
  const secreto = cabecera && FORMATO.exec(cabecera)?.[1];
  if (!secreto) return null;
  const [k] = await db.select({
    credencialId: c.id, sistemaId: c.sistemaId, alcances: c.alcances, venceEn: c.venceEn, revocadaEn: c.revocadaEn, ultimoUsoEn: c.ultimoUsoEn,
    esCanal: s.esCanal, limitePorMinuto: s.limitePorMinuto, activo: s.activo,
  }).from(c).innerJoin(s, eq(s.id, c.sistemaId)).where(eq(c.secretoHash, hashSecreto(secreto)));
  if (!k || !k.activo || estadoCredencial(k) !== 'vigente') return null;
  await anotarUso(k.credencialId, k.ultimoUsoEn);
  return { credencialId: k.credencialId, sistemaId: k.sistemaId, esCanal: k.esCanal, limitePorMinuto: k.limitePorMinuto, alcances: k.alcances };
}

/** Como mucho una escritura por hora. Si falla, la petición sigue. */
async function anotarUso(id: string, ultimo: Date | null): Promise<void> {
  if (ultimo && ultimo.getTime() > Date.now() - 3_600_000) return;
  try {
    await db.update(c).set({ ultimoUsoEn: sql`now()` })
      .where(and(eq(c.id, id), or(isNull(c.ultimoUsoEn), lt(c.ultimoUsoEn, sql`now() - interval '1 hour'`))));
  } catch {
    log.warn({ credencialId: id }, 'no se pudo anotar el último uso de una credencial de tickets');
  }
}

/** 401, o 429 si esa IP ya falló demasiado. Solo aquí se cuenta el fallo. */
const rechazar = (req: Request, res: Response, next: NextFunction): void => {
  void ticketsFallidosLimiter(req, res, (e?: unknown) => {
    if (e) { next(e); return; }
    log.warn({ ip: req.ip ?? null, requestId: req.headers['x-request-id'] }, 'credencial de tickets rechazada');
    res.status(401).set('WWW-Authenticate', 'Bearer')
      .json({ error: 'La credencial no es válida.', codigo: 'credencial_invalida' } satisfies TicketApiErrorDto);
  });
};

export const autenticarSistema: RequestHandler = (req, res, next) => {
  resolver(req.headers.authorization).then((sistema) => {
    if (!sistema) { rechazar(req, res, next); return; }
    req.sistemaTickets = sistema;
    next();
  }).catch(next);
};

export const exigirAlcance = (alcance: TicketAlcance): RequestHandler => (req, res, next) => {
  if (req.sistemaTickets!.alcances.includes(alcance)) { next(); return; }
  res.status(403).json({ error: 'La credencial no permite esta operación.', codigo: 'alcance_insuficiente' } satisfies TicketApiErrorDto);
};
