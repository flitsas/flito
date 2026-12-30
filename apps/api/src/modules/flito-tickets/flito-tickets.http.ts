// Lo común a los dos ficheros de rutas de `/api/flito/tickets`: validar la entrada y traducir los errores de dominio.
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { TicketCambioError, TicketError, TicketNoEncontradoError, TicketReferenciaError } from './flito-tickets.errors.js';

class EntradaInvalidaError extends Error {
  constructor(readonly campos: { campo: string; mensaje: string }[]) { super('Hay datos que corregir.'); }
}

export function validar<T extends z.ZodType>(esquema: T, valor: unknown): z.output<T> {
  const r = esquema.safeParse(valor);
  if (r.success) return r.data;
  throw new EntradaInvalidaError(r.error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })));
}

export const usuarioDe = (req: Request): number => Number(req.user!.sub);

function responderError(e: unknown, res: Response, next: NextFunction): void {
  if (e instanceof EntradaInvalidaError) res.status(400).json({ error: e.message, codigo: 'datos_invalidos', campos: e.campos });
  else if (e instanceof TicketNoEncontradoError) res.status(404).json({ error: e.message, codigo: e.codigo });
  else if (e instanceof TicketReferenciaError) {
    res.status(400).json({ error: e.message, codigo: e.codigo, campos: [{ campo: e.campo, mensaje: e.message }] });
  } else if (e instanceof TicketCambioError) {
    res.status(409).json({ error: e.message, codigo: e.codigo, estado: e.estado, version: e.version });
  } else if (e instanceof TicketError) res.status(409).json({ error: e.message, codigo: e.codigo });
  else next(e); // El manejador global responde 500 sin el mensaje interno.
}

/** El manejador async, con sus errores traducidos. */
export const ruta = (manejar: (req: Request, res: Response) => Promise<unknown>): RequestHandler => async (req, res, next) => {
  try {
    await manejar(req, res);
  } catch (e) {
    if (res.headersSent) next(e);
    else responderError(e, res, next);
  }
};
