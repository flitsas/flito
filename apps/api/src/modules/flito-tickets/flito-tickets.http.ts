// Lo común a los ficheros de rutas de `/api/flito/tickets`: validar la entrada y traducir los errores de dominio.
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import {
  TicketArchivoError, TicketCambioError, TicketError, TicketNoEncontradoError, TicketReferenciaError, TicketSubidasError,
} from './flito-tickets.errors.js';

export class EntradaInvalidaError extends Error {
  constructor(readonly campos: { campo: string; mensaje: string }[]) { super('Hay datos que corregir.'); }
}

export function validar<T extends z.ZodType>(esquema: T, valor: unknown): z.output<T> {
  const r = esquema.safeParse(valor);
  if (r.success) return r.data;
  throw new EntradaInvalidaError(r.error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })));
}

export const usuarioDe = (req: Request): number => Number(req.user!.sub);

/**
 * Lo único que sale del módulo de un error inesperado (Ley 1581): clase y SQLSTATE. El mensaje y el stack de `DrizzleQueryError`
 * llevan los parámetros de la consulta —nombre, correo, teléfono y textos de quien reporta— y el manejador global los registra.
 * Conserva el estado HTTP que ya trajera.
 */
export function errorSinDatos(e: unknown): Error {
  const x = (e ?? {}) as { code?: unknown; cause?: { code?: unknown } | null; status?: unknown; statusCode?: unknown };
  const clase = e instanceof Error ? e.constructor.name : 'Error';
  const codigo = [x.cause?.code, x.code].find((c) => typeof c === 'string' && /^[A-Z0-9_]{1,40}$/.test(c));
  const status = [x.status, x.statusCode].find((s) => Number.isInteger(s) && (s as number) >= 400 && (s as number) <= 599);
  const limpio = new Error(`fallo interno en tickets: ${clase}${codigo ? ` (${codigo as string})` : ''}`);
  return status === undefined ? limpio : Object.assign(limpio, { status });
}

function responderError(e: unknown, res: Response, next: NextFunction): void {
  if (e instanceof EntradaInvalidaError) res.status(400).json({ error: e.message, codigo: 'datos_invalidos', campos: e.campos });
  else if (e instanceof TicketNoEncontradoError) res.status(404).json({ error: e.message, codigo: e.codigo });
  else if (e instanceof TicketReferenciaError) {
    res.status(400).json({ error: e.message, codigo: e.codigo, campos: [{ campo: e.campo, mensaje: e.message }] });
  } else if (e instanceof TicketCambioError) {
    res.status(409).json({ error: e.message, codigo: e.codigo, estado: e.estado, version: e.version });
  } else if (e instanceof TicketArchivoError) res.status(e.status).json({ error: e.message, codigo: e.codigo });
  else if (e instanceof TicketSubidasError) res.status(429).set('Retry-After', '5').json({ error: e.message, codigo: e.codigo });
  else if (e instanceof TicketError) res.status(409).json({ error: e.message, codigo: e.codigo });
  else next(errorSinDatos(e)); // El manejador global lo registra y responde 500.
}

/** El manejador async, con sus errores traducidos. */
export const ruta = (manejar: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler => async (req, res, next) => {
  try {
    await manejar(req, res, next);
  } catch (e) {
    if (res.headersSent) next(errorSinDatos(e));
    else responderError(e, res, next);
  }
};
