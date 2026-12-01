// FLITO — Reemplazar o eliminar un soporte vigente y conservar el anterior como evidencia (Épica #14783, ADR-0052).
// Diseño: docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«Contrato de endpoints».
//
// ROUTER FACTORY montado TRES veces en app.ts (antes del router de cada módulo), uno por contexto:
//   /api/flito/tramites (contexto `tramite`) · /api/flito/soat (`soat`) · /api/flito/impuestos (`impuesto`).
// Solo uuids opacos en el path (AGENTS §14). Todas las rutas: `authMiddleware` (en el archivo, por
// `permisos.reconduccion-cierre`), `Cache-Control: no-store` y `soloSinEnlace()` POR RUTA (P-10: los enlaces cliente/
// proveedor quedan fuera; a nivel de router cerraría a los enlaces TODO el prefijo del módulo, que es compartido).
//
// Guardas de función:
//   - Lectura (GET cambio / evidencia / anterior): la MISMA función que `GET {base}/:id/soportes` del contexto
//     (`tramites.tramite.ver_soportes` | `soat.solicitud.ver_soportes` | `impuestos.tramite.ver_soportes`). Depende del
//     montaje, así que no es literal en la ruta (como `guardaTabla` en vistas de columnas): esas 3 rutas van en la lista
//     blanca de `permisos.reconduccion-cierre` y su código ya está catalogado en el `GET /:id/soportes` de cada módulo.
//   - Escritura (POST reemplazar / eliminar): `tramites.soportes.cambiar` (acción `accion.tramites.cambiar_soportes`,
//     solo `admin`), literal → `soportesCambioLimiter` → (reemplazar) `recibir` → `archivoConMimeReal`.
//
// BLOQUE 0 (contract-first): los handlers son STUBS 501; las guardas, el limitador, multer y Zod ya son los reales. La
// lógica (núcleo, adaptadores, evidencia, `audit` de rechazos, `logPiiAccess` de la evidencia) llega en el sub-bloque B1.
// La `contrasena` (PII, solo `factura_soat`) nunca va al logger, al audit, al historial ni a la evidencia.

import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  CONTRASENA_SOPORTE_MAX, CodigoErrorCambioSoporte, MOTIVO_CAMBIO_SOPORTE_MAX, type ContextoCambioSoporte,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';
import { makeStore, userOrIpKey } from '../../shared/middleware/rateLimiter.js';
import { archivoConMimeReal, recibir } from '../flito-impuestos/flito-impuestos.recibo-fase.routes.js';

/**
 * Cada Reemplazar dispara OCR y cada cambio escribe en una tx con bloqueos (AGENTS §18). Cubo propio, por usuario (no
 * por IP: Operaciones sale por una IP corporativa), compartido por los 3 montajes. Va DELANTE de multer.
 */
export const soportesCambioLimiter: RequestHandler = rateLimit({
  windowMs: 15 * 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-soportes-cambio'),
  message: { error: 'Demasiados cambios de soportes seguidos, espera unos minutos' },
  store: makeStore('rl:flito-soportes-cambio:'),
});

const idSchema = z.string().guid();

/** Multipart de Reemplazar: solo `contrasena` (además del archivo). `strict`: NO acepta `usarNombreComoClave`. */
export const cuerpoReemplazarSchema = z.object({
  contrasena: z.string().min(1).max(CONTRASENA_SOPORTE_MAX).optional(),
}).strict();

/** JSON de Eliminar (`CuerpoEliminarSoporte`). */
export const cuerpoEliminarSchema = z.object({
  motivo: z.string().trim().max(MOTIVO_CAMBIO_SOPORTE_MAX).optional(),
  confirmarIrreversible: z.boolean().optional(),
}).strict();

const noStore: RequestHandler = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };

const noEncontrado = (res: Response): void => {
  res.status(404).json({ error: 'El registro o el soporte no existe', codigo: CodigoErrorCambioSoporte.NO_ENCONTRADO });
};
const cuerpoInvalido = (res: Response, error: string): void => {
  res.status(400).json({ error, codigo: CodigoErrorCambioSoporte.ARCHIVO_INVALIDO });
};

/** Valida `:id` (y `:soporteId` / `:evidenciaId` si los hay) como uuid; si no, 404 `no_encontrado` (sin eco). */
function paramsUuid(...nombres: string[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    for (const n of nombres) {
      if (!idSchema.safeParse(req.params[n]).success) { noEncontrado(res); return; }
    }
    next();
  };
}

/** Stub del bloque 0. B1 lo sustituye por el handler real. */
function pendiente(res: Response, accion: string): void {
  res.status(501).json({ error: `Cambio de soportes (${accion}): pendiente de implementar (Épica #14783, B1)` });
}

/** La función de lectura de cada contexto: la misma que exige `GET {base}/:id/soportes` en su módulo. */
export const FUNCION_LECTURA_SOPORTES: Readonly<Record<ContextoCambioSoporte, string>> = {
  tramite: 'tramites.tramite.ver_soportes',
  soat: 'soat.solicitud.ver_soportes',
  impuesto: 'impuestos.tramite.ver_soportes',
};

export function flitoSoportesCambioRouter(contexto: ContextoCambioSoporte): Router {
  const router = Router();
  router.use(authMiddleware);
  const lectura = exigirFuncion(FUNCION_LECTURA_SOPORTES[contexto]);

  /** GET {base}/:id/soportes/cambio → `EstadoCambioSoportes`. */
  router.get('/:id/soportes/cambio', noStore, soloSinEnlace(), lectura, paramsUuid('id'),
    (_req: Request, res: Response) => pendiente(res, `estado ${contexto}`));

  /** GET {base}/:id/soportes/evidencia → `EvidenciaSoporte[]` (desc, tope 200). B1: `logPiiAccess` (falla abierto). */
  router.get('/:id/soportes/evidencia', noStore, soloSinEnlace(), lectura, paramsUuid('id'),
    (_req: Request, res: Response) => pendiente(res, `evidencia ${contexto}`));

  /** GET {base}/:id/soportes/evidencia/:evidenciaId/anterior → `DocumentoAnterior`. B1: `logPiiAccess`. */
  router.get('/:id/soportes/evidencia/:evidenciaId/anterior', noStore, soloSinEnlace(), lectura,
    paramsUuid('id', 'evidenciaId'), (_req: Request, res: Response) => pendiente(res, `ver anterior ${contexto}`));

  /**
   * POST {base}/:id/soportes/:soporteId/reemplazar — multipart `archivo` (uno; PDF/JPG/PNG; ≤ 15 MB) + `contrasena?`.
   *   400 archivo_invalido · 403 sin función · 404 no_encontrado · 409/422/503 de negocio (B1) · 429 limitador.
   */
  router.post('/:id/soportes/:soporteId/reemplazar', noStore, soloSinEnlace(), exigirFuncion('tramites.soportes.cambiar'),
    soportesCambioLimiter, recibir, (req: Request, res: Response, next: NextFunction) => {
      const archivo = archivoConMimeReal(req, res);
      if (!archivo) return;
      if (!cuerpoReemplazarSchema.safeParse(req.body ?? {}).success) {
        cuerpoInvalido(res, 'La carga trae campos no admitidos o una contraseña inválida');
        return;
      }
      next();
    }, paramsUuid('id', 'soporteId'), (_req: Request, res: Response) => pendiente(res, `reemplazar ${contexto}`));

  /**
   * POST {base}/:id/soportes/:soporteId/eliminar — JSON `{ motivo?, confirmarIrreversible? }`.
   *   400 archivo_invalido (body) · 403 · 404 · 409/422 de negocio (B1) · 429.
   */
  router.post('/:id/soportes/:soporteId/eliminar', noStore, soloSinEnlace(), exigirFuncion('tramites.soportes.cambiar'),
    soportesCambioLimiter, (req: Request, res: Response, next: NextFunction) => {
      if (!cuerpoEliminarSchema.safeParse(req.body ?? {}).success) {
        cuerpoInvalido(res, 'El cuerpo de la petición no es válido');
        return;
      }
      next();
    }, paramsUuid('id', 'soporteId'), (_req: Request, res: Response) => pendiente(res, `eliminar ${contexto}`));

  return router;
}
