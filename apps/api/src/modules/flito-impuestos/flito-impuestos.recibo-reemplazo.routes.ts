// FLITO Impuestos — reemplazo del comprobante de pago de un impuesto y reenvío a FLIT 2 (HU #13269,
// Feature #13267, ADR-0020). Sub-router del de impuestos, en archivo PROPIO para que el inventario de
// guardas (`FICHEROS_EN_ALCANCE`) vea solo esta ruta con su código `impuestos.recibos.reemplazar`
// (migración 0220, nace sin rol: AC7). Mismo patrón que flito-impuestos.direccion.routes.ts.
//
// AUTENTICACIÓN PROPIA: `permisos.reconduccion-cierre` exige `router.use(authMiddleware)` en cada
// fichero del inventario. Se monta con `router.use(reciboReemplazoRouter(...))` desde
// flito-impuestos.routes.ts (autentica dos veces, inocuo). No montarlo en ningún otro sitio.
//
// La guarda de función va PRIMERO: sin ella, 403 antes de leer el archivo (AC2). Luego el limitador
// (cada reemplazo dispara OCR, AGENTS §18) y el MISMO multer + validación de MIME real que la carga
// desde el impuesto (AC3). Sin PII en la URL (solo el id opaco) ni en el logger.
// Bug #14815: 409 `periodo_cerrado` `{ bolsaId, bolsaNombre, periodo }` si lo cobrado de la bolsa no se puede devolver.

import { Router, type Request, type RequestHandler, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { CodigoErrorReemplazoComprobante, MOTIVO_CAMBIO_SOPORTE_MAX } from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { makeStore, userOrIpKey } from '../../shared/middleware/rateLimiter.js';
import { OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import type { ImpuestoCtx } from './flito-factura-venta.service.js';
import { archivoConMimeReal, recibir } from './flito-impuestos.recibo-fase.routes.js';
import { ReemplazoComprobanteError, reemplazarComprobantePago } from './flito-recibos.reemplazo.js';
import { cuerpoPeriodoCerrado, PeriodoCerradoError } from '../flito-bolsas/flito-bolsas.descuento-pago.js';
import { CambioSoporteError } from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';

type Contexto = (user: NonNullable<Request['user']>) => Promise<ImpuestoCtx>;

/** Cubo propio, por usuario (Operaciones sale por una IP corporativa). Va DELANTE de multer. */
export const reciboReemplazoLimiter: RequestHandler = rateLimit({
  windowMs: 15 * 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-impuestos-recibo-reemplazo'),
  message: { error: 'Demasiados reemplazos seguidos, espera unos minutos' },
  store: makeStore('rl:flito-impuestos-recibo-reemplazo:'),
});

const idSchema = z.string().guid();
/** Campo `motivo` del multipart (2-dic-2026): opcional, obligatorio con un trámite Aprobado/Entregado (422 en el núcleo). */
const motivoSchema = z.string().trim().max(MOTIVO_CAMBIO_SOPORTE_MAX).optional();

export default function reciboReemplazoRouter(contextoImpuesto: Contexto): Router {
  const router = Router();
  router.use(authMiddleware);

  /**
   * POST /:id/recibos/reemplazar-pago — multipart `archivo` (uno) + `motivo?`.
   *   400 archivo_invalido · 403 sin función · 404 no_encontrado · 409 estado_no_permitido |
   *   sin_comprobante_vigente · 422 motivo_requerido (trámite Aprobado/Entregado sin motivo) · 429 limitador ·
   *   503 OCR caído · 200 `RespuestaReemplazoComprobante`
   */
  router.post('/:id/recibos/reemplazar-pago', exigirFuncion('impuestos.recibos.reemplazar'), reciboReemplazoLimiter, recibir,
    async (req: Request, res: Response) => {
      const archivo = archivoConMimeReal(req, res);
      if (!archivo) return;
      const id = idSchema.safeParse(req.params.id);
      if (!id.success) {
        res.status(404).json({ error: 'El impuesto no existe', codigo: CodigoErrorReemplazoComprobante.NO_ENCONTRADO });
        return;
      }
      const motivo = motivoSchema.safeParse((req.body as { motivo?: unknown } | undefined)?.motivo);
      if (!motivo.success) {
        res.status(400).json({ error: 'El motivo no es válido', codigo: CodigoErrorReemplazoComprobante.ARCHIVO_INVALIDO });
        return;
      }
      try {
        const ctx = await contextoImpuesto(req.user!);
        const r = await reemplazarComprobantePago(id.data, archivo, ctx, motivo.data || undefined);
        const detalle = r.resultado === 'reemplazado'
          ? `Reemplazo del comprobante de pago: soporte(s) ${r.soportesDescartados.join(', ')} → ${r.soporteId}. ` +
            `Envío${r.envio.destino ? ` a ${r.envio.destino === 'flit1' ? 'FLIT 1' : 'FLIT 2'}` : ''}: ` +
            `${r.envio.reenviado ? 'reprogramado' : `no (${r.envio.motivo})`}.`
          : `Reemplazo del comprobante de pago rechazado: ${r.resultado}.`;
        await audit(req, { action: 'upload', resource: 'flito_impuesto', resourceId: id.data, detail: detalle });
        res.json(r);
      } catch (e) {
        if (e instanceof ReemplazoComprobanteError) { res.status(e.status).json({ error: e.message, codigo: e.codigo }); return; }
        // Bug #14815: lo cobrado de la bolsa cayó en un periodo cerrado → el reemplazo no se hace (nada se escribió).
        if (e instanceof PeriodoCerradoError) { res.status(409).json(cuerpoPeriodoCerrado(e)); return; }
        if (e instanceof OcrNoDisponibleError) { res.status(e.status).json({ error: e.message }); return; }
        // Épica #14783: el núcleo (OCR caído = 503 `ocr_no_disponible`, revisión abierta = 422 `tipo_no_cambiable`…).
        if (e instanceof CambioSoporteError) { res.status(e.status).json({ error: e.message, codigo: e.codigo, ...e.extra }); return; }
        throw e;
      }
    });

  return router;
}
