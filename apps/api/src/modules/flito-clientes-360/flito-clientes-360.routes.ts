// FLITO «Cliente 360» — ficha interna de solo lectura de un cliente (Épica #14911, ADR-0061). Montado en
// `/api/flito/clientes-360` SIN `conAlcance`: cerrado a todo enlace. Diseño: docs/diseno/epica-14911-clientes-360-informes.md §2.3.
//
// RN-C360-1 · Toda ruta exige sesión (`authMiddleware`) y su operación (`exigirFuncion`): `clients.clientes_360.ver` (lista y
//   ficha) y `clients.clientes_360.detalle` (detalle de una cifra), del ítem `pagina.flito_clientes_360` (0351, solo `admin`).
// RN-C360-2 · Respuestas `Cache-Control: no-store`; el body no se loguea.
// RN-C360-3 · Ley 1581: en el path solo va el id opaco `clients.id`; ningún filtro con PII viaja en el query. La lista
//   llega entera y el combobox filtra en el navegador (sin búsqueda por texto en el API).
// RN-C360-4 · Las cifras de la ficha salen del MISMO motor y caché que el enlace público (`consultarTableroCliente`,
//   RN-TC-B1): la ficha no tiene SQL propio de cifras. La lista resume las 7 alertas por cliente sin N+1 (§2.5, R1–R6).
// RN-C360-5 · `detalle` proyecta placas: `logPiiAccessOrThrow` con el usuario real ANTES de responder; falla cerrado (503).
// RN-C360-6 · Salud = peor severidad de las 7 alertas (§2.4); `sin_datos` sin trámites/SOAT/impuestos/derechos,
//   `desconocida` con el bloque `alertas` en error. Un bloque en error no tumba los demás (sobre `ok|error`).
//
// Errores: 400 (params o body) · 403 (sin la operación) · 404 `CLIENTE_NO_ENCONTRADO` · 503 `no_disponible`.
// Bloque A0 (contract-first): los handlers validan y responden 501 hasta A1 (servicios).
import { Router, type Request, type Response } from 'express';
import type { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { detalleCliente360BodySchema, fichaCliente360BodySchema, paramsCliente360Schema } from './flito-clientes-360.esquemas.js';

const router = Router();
router.use(authMiddleware);
router.use((_req: Request, res: Response, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/** Valida params (y body si se da); responde 400 y devuelve false si algo no cuadra. */
function validar(req: Request, res: Response, body?: z.ZodTypeAny): boolean {
  if (!paramsCliente360Schema.safeParse(req.params).success) {
    res.status(400).json({ error: 'Identificador de cliente inválido.' });
    return false;
  }
  if (body && !body.safeParse(req.body ?? {}).success) {
    res.status(400).json({ error: 'Datos inválidos.' });
    return false;
  }
  return true;
}

/** A0: el contrato existe, el servicio llega en A1. */
const noImplementado = (res: Response): void => { res.status(501).json({ error: 'NO_IMPLEMENTADO' }); };

/** `ListaClientes360`: clientes activos no borrados + resumen de alertas por cliente. */
router.get('/clientes', exigirFuncion('clients.clientes_360.ver'), (_req: Request, res: Response) => {
  noImplementado(res);
});

/** `ConsultaFicha360Body` → `RespuestaFicha360`. */
router.post('/clientes/:clienteId/ficha', exigirFuncion('clients.clientes_360.ver'), (req: Request, res: Response) => {
  if (!validar(req, res, fichaCliente360BodySchema)) return;
  noImplementado(res);
});

/** `DetalleFicha360Body` → `ResultadoDetalleTorreCliente` (con registro PII antes de responder, A1). */
router.post('/clientes/:clienteId/detalle', exigirFuncion('clients.clientes_360.detalle'), (req: Request, res: Response) => {
  if (!validar(req, res, detalleCliente360BodySchema)) return;
  noImplementado(res);
});

export default router;
