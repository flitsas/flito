// FLITO torre de control por cliente — administración del enlace sin login (Épica #14682, ADR-0058). Montado en
// `/api/flito/torre-cliente` SIN `conAlcance`: cerrado a todo enlace. Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.1.
//
// La lógica vive en `flito-torre-cliente.enlace.service.ts` (RN-1, RN-2, RN-12). Cada mutación con fila escrita se audita
// (`torre_cliente.enlace.crear | activar | inactivar | regenerar`, solo `{ clienteId, enlaceId }`); el GET no audita.
// Ni el token, ni su hash, ni la url van a logs ni a `audit()`: la url viaja solo en la respuesta (`no-store`).
// Errores: 404 `CLIENTE_NO_ENCONTRADO` (no existe o está borrado) · 409 `ENLACE_INEXISTENTE` (regenerar sin enlace).
//
// Toda ruta exige `clients.torre_cliente.gestionar`, exclusiva del Administrador (absorbida por la acción
// `accion.clientes.torre_cliente`, 0342). Ley 1581: en el path solo va el id opaco `clients.id` (entero).
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import {
  ClienteNoEncontradoError, EnlaceInexistenteError, cambiarEstadoEnlace, eventoAuditoria, obtenerEnlace, regenerarEnlace,
  type ResultadoMutacion,
} from './flito-torre-cliente.enlace.service.js';

const router = Router();
router.use(authMiddleware);
router.use((_req: Request, res: Response, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const paramsSchema = z.object({ clienteId: z.coerce.number().int().positive() });
const putBodySchema = z.object({ activa: z.boolean() }).strict();
const regenerarBodySchema = z.object({}).strict();

/** Valida params (y body si se da); responde 400 y devuelve false si algo no cuadra. */
function validar(req: Request, res: Response, body?: z.ZodTypeAny): boolean {
  if (!paramsSchema.safeParse(req.params).success) {
    res.status(400).json({ error: 'Identificador de cliente inválido.' });
    return false;
  }
  if (body && !body.safeParse(req.body ?? {}).success) {
    res.status(400).json({ error: 'Datos inválidos.' });
    return false;
  }
  return true;
}

/** Mapea los errores de dominio; el resto va al manejador global (500 sin el mensaje interno). */
function responderError(err: unknown, res: Response, next: NextFunction): void {
  if (err instanceof ClienteNoEncontradoError) {
    res.status(404).json({ error: 'CLIENTE_NO_ENCONTRADO' });
    return;
  }
  if (err instanceof EnlaceInexistenteError) {
    res.status(409).json({ error: err.codigo });
    return;
  }
  next(err);
}

/** Audita la mutación con solo ids (nunca el token, su hash ni la url) y responde el DTO. */
async function responderMutacion(req: Request, res: Response, clienteId: number, r: ResultadoMutacion): Promise<void> {
  if (r.evento) await audit(req, eventoAuditoria(clienteId, r.evento));
  res.json(r.dto);
}

router.get('/companias/:clienteId/enlace', exigirFuncion('clients.torre_cliente.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res)) return;
  try {
    res.json(await obtenerEnlace(paramsSchema.parse(req.params).clienteId));
  } catch (err) {
    responderError(err, res, next);
  }
});

router.put('/companias/:clienteId/enlace', exigirFuncion('clients.torre_cliente.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, putBodySchema)) return;
  const { clienteId } = paramsSchema.parse(req.params);
  try {
    const r = await cambiarEstadoEnlace(clienteId, putBodySchema.parse(req.body).activa, req.user!.sub);
    await responderMutacion(req, res, clienteId, r);
  } catch (err) {
    responderError(err, res, next);
  }
});

router.post('/companias/:clienteId/enlace/regenerar', exigirFuncion('clients.torre_cliente.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, regenerarBodySchema)) return;
  const { clienteId } = paramsSchema.parse(req.params);
  try {
    await responderMutacion(req, res, clienteId, await regenerarEnlace(clienteId, req.user!.sub));
  } catch (err) {
    responderError(err, res, next);
  }
});

export default router;
