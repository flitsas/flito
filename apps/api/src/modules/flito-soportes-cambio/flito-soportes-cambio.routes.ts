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
// Trazabilidad (Decisión 8): los cambios confirmados dejan su `audit_logs` en la tx del núcleo; los RECHAZOS de negocio
// (404 sobre el soporte, 409, 422, 503) los registra esta ruta con `audit()` — código y contexto, nunca el nombre del
// archivo, la URL, la placa leída ni la `contrasena` (no se serializa `req.body`). Cancelar en la UI no llama al API: no
// deja registro. La evidencia y «Ver anterior» registran `logPiiAccess` (falla abierto, regla 16: documentos).
// La `contrasena` (PII, solo `factura_soat`) nunca va al logger, al audit, al historial ni a la evidencia.
// Adaptadores por tipo (B2-B4): cada uno se registra al cargarse; se importan aquí por su efecto.
// R5 (Bug #14815): `PeriodoCerradoError` (Eliminar que devuelve a «Solicitado», Reemplazar el pago de un `pagado`) → 409
// `periodo_cerrado` con el cuerpo de 14815 (`cuerpoPeriodoCerrado`); también se audita como rechazo.
import '../flito-impuestos/flito-recibos.cambio.js';
import '../flito-soat/flito-soat.soporte-cambio.js';
import '../flito-derechos/flito-derechos.soporte-cambio.js';

import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  CONTRASENA_SOPORTE_MAX, CodigoErrorCambioSoporte, MOTIVO_CAMBIO_SOPORTE_MAX, type ContextoCambioSoporte,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';
import { makeStore, userOrIpKey } from '../../shared/middleware/rateLimiter.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { archivoConMimeReal, recibir } from '../flito-impuestos/flito-impuestos.recibo-fase.routes.js';
import { CambioSoporteError, type ArchivoCambio } from './flito-soportes-cambio.adaptadores.js';
import { cuerpoPeriodoCerrado, PeriodoCerradoError } from '../flito-bolsas/flito-bolsas.descuento-pago.js';
import { enFrontera, type Entrada } from './flito-soportes-cambio.contexto.js';
import { documentoAnterior, listarEvidencia } from './flito-soportes-cambio.evidencia.js';
import { cambiarSoporte, estadoCambio } from './flito-soportes-cambio.service.js';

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

/** Multipart de Reemplazar: `contrasena` y `motivo` (además del archivo). `strict`: NO acepta `usarNombreComoClave`.
 *  `motivo` (2-dic-2026): opcional, pero obligatorio (422 `motivo_requerido`, en el núcleo) con un trámite Aprobado/Entregado. */
export const cuerpoReemplazarSchema = z.object({
  contrasena: z.string().min(1).max(CONTRASENA_SOPORTE_MAX).optional(),
  motivo: z.string().trim().max(MOTIVO_CAMBIO_SOPORTE_MAX).optional(),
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

/** Rechazo de negocio → audit (sin cuerpo de la petición) + respuesta `{ error, codigo, …extra }`. Otro error: sube. */
async function rechazar(
  req: Request, res: Response, e: unknown, accion: 'reemplazar' | 'eliminar', entrada: Entrada, soporteId: string,
): Promise<void> {
  const periodo = e instanceof PeriodoCerradoError;
  if (!periodo && !(e instanceof CambioSoporteError)) throw e;
  const codigo = periodo ? CodigoErrorCambioSoporte.PERIODO_CERRADO : e.codigo;
  if (periodo || e.status !== 400) {
    await audit(req, {
      action: 'update', resource: 'flito_soporte', resourceId: soporteId,
      detail: `Cambio de soporte rechazado (${accion}, ${codigo}) desde ${entrada.contexto} ${entrada.id}.`,
    });
  }
  if (periodo) { res.status(409).json(cuerpoPeriodoCerrado(e)); return; }
  res.status(e.status).json({ error: e.message, codigo: e.codigo, ...e.extra });
}

const actorDe = (req: Request) => ({ userId: req.user!.sub, username: req.user!.username, role: req.user!.role });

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
  router.get('/:id/soportes/cambio', noStore, soloSinEnlace(), lectura, paramsUuid('id'), async (req: Request, res: Response) => {
    const entrada = { contexto, id: req.params.id };
    const estado = await enFrontera(req, entrada) ? await estadoCambio(entrada) : null;
    if (!estado) { noEncontrado(res); return; }
    res.json(estado);
  });

  /** GET {base}/:id/soportes/evidencia → `EvidenciaSoporte[]` (desc, tope 200). `logPiiAccess` (falla abierto). */
  router.get('/:id/soportes/evidencia', noStore, soloSinEnlace(), lectura, paramsUuid('id'), async (req: Request, res: Response) => {
    const entrada = { contexto, id: req.params.id };
    const lista = await enFrontera(req, entrada) ? await listarEvidencia(entrada) : null;
    if (!lista) { noEncontrado(res); return; }
    // `resourceId` es numérico en `pii_access_log`: el uuid va en `motivo`.
    await logPiiAccess(req, {
      resourceTipo: 'flito_soporte_evidencia', resourceId: null, accion: 'read', camposAccedidos: ['evidencia_soportes'],
      motivo: `${contexto}:${req.params.id}`,
    });
    res.json(lista);
  });

  /** GET {base}/:id/soportes/evidencia/:evidenciaId/anterior → `DocumentoAnterior`. `logPiiAccess`. */
  router.get('/:id/soportes/evidencia/:evidenciaId/anterior', noStore, soloSinEnlace(), lectura,
    paramsUuid('id', 'evidenciaId'), async (req: Request, res: Response) => {
      const entrada = { contexto, id: req.params.id };
      const doc = await enFrontera(req, entrada) ? await documentoAnterior(entrada, req.params.evidenciaId) : null;
      if (!doc) { noEncontrado(res); return; }
      await logPiiAccess(req, {
        resourceTipo: 'flito_soporte_evidencia', resourceId: null, accion: 'read', camposAccedidos: ['documento_anterior'],
        motivo: `evidencia:${req.params.evidenciaId}`,
      });
      res.json(doc);
    });

  /**
   * POST {base}/:id/soportes/:soporteId/reemplazar — multipart `archivo` (uno; PDF/JPG/PNG; ≤ 15 MB) + `contrasena?` + `motivo?`.
   *   400 archivo_invalido · 403 sin función · 404 no_encontrado · 409/422/503 de negocio (422 `motivo_requerido` con un
   *   trámite Aprobado/Entregado) · 429 limitador.
   */
  router.post('/:id/soportes/:soporteId/reemplazar', noStore, soloSinEnlace(), exigirFuncion('tramites.soportes.cambiar'),
    soportesCambioLimiter, recibir, (req: Request, res: Response, next: NextFunction) => {
      const archivo = archivoConMimeReal(req, res);
      if (!archivo) return;
      const cuerpo = cuerpoReemplazarSchema.safeParse(req.body ?? {});
      if (!cuerpo.success) {
        cuerpoInvalido(res, 'La carga trae campos no admitidos o una contraseña inválida');
        return;
      }
      res.locals.archivo = archivo satisfies ArchivoCambio;
      res.locals.contrasena = cuerpo.data.contrasena;
      res.locals.motivo = cuerpo.data.motivo || undefined;
      next();
    }, paramsUuid('id', 'soporteId'), async (req: Request, res: Response) => {
      const entrada = { contexto, id: req.params.id };
      const soporteId = req.params.soporteId;
      try {
        if (!await enFrontera(req, entrada)) { noEncontrado(res); return; }
        res.json(await cambiarSoporte({
          accion: 'reemplazar', entrada, soporteId, actor: actorDe(req),
          archivo: res.locals.archivo as ArchivoCambio, contrasena: res.locals.contrasena as string | undefined,
          motivo: res.locals.motivo as string | undefined,
        }));
      } catch (e) { await rechazar(req, res, e, 'reemplazar', entrada, soporteId); }
    });

  /**
   * POST {base}/:id/soportes/:soporteId/eliminar — JSON `{ motivo?, confirmarIrreversible? }`.
   *   400 archivo_invalido (body) · 403 · 404 · 409/422 de negocio · 429.
   */
  router.post('/:id/soportes/:soporteId/eliminar', noStore, soloSinEnlace(), exigirFuncion('tramites.soportes.cambiar'),
    soportesCambioLimiter, (req: Request, res: Response, next: NextFunction) => {
      const cuerpo = cuerpoEliminarSchema.safeParse(req.body ?? {});
      if (!cuerpo.success) {
        cuerpoInvalido(res, 'El cuerpo de la petición no es válido');
        return;
      }
      res.locals.cuerpoEliminar = cuerpo.data;
      next();
    }, paramsUuid('id', 'soporteId'), async (req: Request, res: Response) => {
      const entrada = { contexto, id: req.params.id };
      const soporteId = req.params.soporteId;
      const cuerpo = res.locals.cuerpoEliminar as z.infer<typeof cuerpoEliminarSchema>;
      try {
        if (!await enFrontera(req, entrada)) { noEncontrado(res); return; }
        res.json(await cambiarSoporte({
          accion: 'eliminar', entrada, soporteId, actor: actorDe(req),
          motivo: cuerpo.motivo || undefined, confirmarIrreversible: cuerpo.confirmarIrreversible === true,
        }));
      } catch (e) { await rechazar(req, res, e, 'eliminar', entrada, soporteId); }
    });

  return router;
}
