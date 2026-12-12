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
// Errores: 400 (params, body o rango: `RANGO_EXCEDIDO`, `desde > hasta`, corte que no aplica) · 403 (sin la operación) ·
// 404 `CLIENTE_NO_ENCONTRADO` · 503 `no_disponible` (lista de clientes ilegible, todos los bloques en error o registro PII
// fallido). La lógica vive en `flito-clientes-360.resumen.service.ts` y `flito-clientes-360.ficha.service.ts`.
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { logPiiAccessOrThrow } from '../../shared/pii-audit.js';
import { hoyColombia } from '../../shared/utils/fecha-rango.js';
import {
  ClienteNoEncontradoError, Clientes360NoDisponibleError, DetalleClienteInvalidoError, FilaRutinaNoEncontradaError,
  PiiAccessLogError, RangoClienteInvalidoError, RangoTorreExcedidoError, RutinaLlenaError, TorreClienteNoDisponibleError,
} from './flito-clientes-360.errors.js';
import {
  detalleCliente360BodySchema, fichaCliente360BodySchema, guardarFilaRutinaBodySchema, paramsCliente360Schema,
  paramsFilaRutinaSchema,
} from './flito-clientes-360.esquemas.js';
import { consultarFicha360, detalleFicha360 } from './flito-clientes-360.ficha.service.js';
import { listarClientes360 } from './flito-clientes-360.resumen.service.js';
import { borrarFilaRutina, guardarFilaRutina, listarRutina } from './flito-clientes-360.rutina.service.js';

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

/** Mapea los errores de dominio; el resto va al manejador global (500 sin el mensaje interno). Nunca se loguea el body. */
function responderError(err: unknown, res: Response, next: NextFunction): void {
  if (res.headersSent) { next(err); return; }
  if (err instanceof ClienteNoEncontradoError) { res.status(404).json({ error: 'CLIENTE_NO_ENCONTRADO' }); return; }
  if (err instanceof RangoTorreExcedidoError) { res.status(400).json({ error: err.message, motivo: 'RANGO_EXCEDIDO' }); return; }
  if (err instanceof RangoClienteInvalidoError || err instanceof DetalleClienteInvalidoError) {
    res.status(400).json({ error: err.message });
    return;
  }
  // RN-C360-5: el registro de `pii_access_log` falla cerrado: sin él no salen filas.
  if (err instanceof TorreClienteNoDisponibleError || err instanceof Clientes360NoDisponibleError || err instanceof PiiAccessLogError) {
    res.status(503).json({ error: 'Cliente 360 no está disponible en este momento. Intente más tarde.', motivo: 'no_disponible' });
    return;
  }
  next(err);
}

const clienteIdDe = (req: Request): number => paramsCliente360Schema.parse(req.params).clienteId;

/** `ListaClientes360`: clientes activos no borrados + resumen de alertas por cliente. */
router.get('/clientes', exigirFuncion('clients.clientes_360.ver'), async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await listarClientes360(hoyColombia()));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `ConsultaFicha360Body` → `RespuestaFicha360`. */
router.post('/clientes/:clienteId/ficha', exigirFuncion('clients.clientes_360.ver'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, fichaCliente360BodySchema)) return;
  try {
    res.json(await consultarFicha360(clienteIdDe(req), fichaCliente360BodySchema.parse(req.body ?? {}), hoyColombia()));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `DetalleFicha360Body` → `ResultadoDetalleTorreCliente`, con el registro PII (usuario real) ANTES de responder. */
router.post('/clientes/:clienteId/detalle', exigirFuncion('clients.clientes_360.detalle'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, detalleCliente360BodySchema)) return;
  try {
    const { resultado, registroPii } = await detalleFicha360(clienteIdDe(req), detalleCliente360BodySchema.parse(req.body), hoyColombia());
    await logPiiAccessOrThrow(req, registroPii);
    res.json(resultado);
  } catch (err) {
    responderError(err, res, next);
  }
});

// ── «Su día en Operaciones» (PR b, §2.8 Opción 2, D-b11) ─────────────────────────────────────────────────────────
// RN-C360-7 · Filas manuales (`flito_cliente_rutina`) que escribe Operaciones: solo de la compañía abierta, responsable
//   siempre «operaciones», tope de `FILAS_RUTINA_MAX` por compañía (422 `RUTINA_LLENA`) y `audit()` en cada mutación;
//   borrado lógico. Las filas «FLITO lo hace» se derivan en lectura de la configuración real (envío de soportes en
//   marcha de la concesión; programaciones de informes desde (c)), en su sobre `ok | error`, y nunca se editan.

/** Errores propios de la rutina; el resto, al traductor común. */
function responderErrorRutina(err: unknown, res: Response, next: NextFunction): void {
  if (!res.headersSent && err instanceof RutinaLlenaError) { res.status(422).json({ error: 'RUTINA_LLENA' }); return; }
  if (!res.headersSent && err instanceof FilaRutinaNoEncontradaError) { res.status(404).json({ error: 'FILA_RUTINA_NO_ENCONTRADA' }); return; }
  responderError(err, res, next);
}

/** `RutinaCliente360`: filas manuales + `automaticas` en su sobre `ok | error`. */
router.get('/clientes/:clienteId/rutina', exigirFuncion('clients.clientes_360.ver'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res)) return;
  try {
    res.json(await listarRutina(clienteIdDe(req)));
  } catch (err) {
    responderErrorRutina(err, res, next);
  }
});

/** `GuardarFilaRutinaBody` → `FilaRutinaCliente360` (crea o edita). 422 `RUTINA_LLENA` al superar el tope. `audit()`. */
router.put('/clientes/:clienteId/rutina', exigirFuncion('clients.clientes_360.rutina_editar'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, guardarFilaRutinaBodySchema)) return;
  try {
    res.json(await guardarFilaRutina(clienteIdDe(req), guardarFilaRutinaBodySchema.parse(req.body), req));
  } catch (err) {
    responderErrorRutina(err, res, next);
  }
});

/** Borrado lógico de una fila manual → 204. `audit()`. */
router.delete('/clientes/:clienteId/rutina/:filaId', exigirFuncion('clients.clientes_360.rutina_editar'), async (req: Request, res: Response, next: NextFunction) => {
  const p = paramsFilaRutinaSchema.safeParse(req.params);
  if (!p.success) {
    res.status(400).json({ error: 'Identificador inválido.' });
    return;
  }
  try {
    await borrarFilaRutina(p.data.clienteId, p.data.filaId, req);
    res.status(204).end();
  } catch (err) {
    responderErrorRutina(err, res, next);
  }
});

export default router;
