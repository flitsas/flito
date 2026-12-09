// FLITO torre de control por cliente — administración del enlace sin login (Épica #14682, ADR-0058). Montado en
// `/api/flito/torre-cliente` SIN `conAlcance`: cerrado a todo enlace. Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.1.
//
// ESQUELETO contract-first (B1 · CF): fija rutas, guardas y validación; cada handler responde 501 `no_implementado`.
// El servicio (`flito-torre-cliente.enlace.service.ts`: crear/activar/inactivar/regenerar/obtener, con `audit()` en cada
// mutación y sin el token, su hash ni la url en logs) llega en el bloque backend de B1.
//
// Toda ruta exige `clients.torre_cliente.gestionar`, exclusiva del Administrador (absorbida por la acción
// `accion.clientes.torre_cliente`, 0342). Ley 1581: en el path solo va el id opaco `clients.id` (entero).
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';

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

function noImplementado(res: Response): void {
  res.status(501).json({ error: 'no_implementado' });
}

router.get('/companias/:clienteId/enlace', exigirFuncion('clients.torre_cliente.gestionar'), (req: Request, res: Response) => {
  if (!validar(req, res)) return;
  noImplementado(res);
});

router.put('/companias/:clienteId/enlace', exigirFuncion('clients.torre_cliente.gestionar'), (req: Request, res: Response) => {
  if (!validar(req, res, putBodySchema)) return;
  noImplementado(res);
});

router.post('/companias/:clienteId/enlace/regenerar', exigirFuncion('clients.torre_cliente.gestionar'), (req: Request, res: Response) => {
  if (!validar(req, res, regenerarBodySchema)) return;
  noImplementado(res);
});

export default router;
