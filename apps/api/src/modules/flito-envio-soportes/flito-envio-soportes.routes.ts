// Épica #14712 (ADR-0060 + delta) — HTTP `/api/flito/envio-soportes`. Cada ruta exige su función de permisos (árbol
// `pagina.flito_envios`, migración 0346; el literal va en la línea de la ruta porque el lector de guardas solo lee
// literales). Sin PII en query ni en respuesta: ids, compañía y códigos; los correos solo viven en el registro.
//
//   POST /probar                 envio_soportes.config.probar     → al usuario de prueba GUARDADO en la config (anti-relé)
//   POST /enviar                 envio_soportes.envios.enviar     → encola manual (config activa|en_prueba; en_prueba = solo al usuario de prueba); 202
//   (/probar y /enviar comparten `envioSoportesLimiter`, 10/min/usuario: correo saliente, regla 18)
//   GET  /avisos                 envio_soportes.avisos.ver        → avisos derivados del outbox + globales
//   POST /avisos/:id/reconocer   envio_soportes.avisos.reconocer  → idempotente
//
// Config (historial), bandeja y registro por trámite: bloques 3–5. El drenaje lo hace el cron (no hay ruta).
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { envioSoportesLimiter } from '../../shared/middleware/rateLimiter.js';
import { loggerFor } from '../../shared/logger.js';
import {
  FlitoEnvioSoportesError,
  drenarColaEnvioSoportes,
  encolarManual,
  listarAvisosEnvioSoportes,
  probarEnvioSoportes,
  reconocerAvisoEnvioSoportes,
} from './flito-envio-soportes.service.js';

const log = loggerFor('flito-envio-soportes.routes');
const router = Router();
router.use(authMiddleware);

const companiaId = z.number().int().positive();
const uuid = z.string().uuid();

const bodyProbar = z.object({ companiaId, tramiteId: uuid }).strict();
const bodyEnviar = z.object({ companiaId, tramiteIds: z.array(uuid).min(1).max(100) }).strict();
const queryAvisos = z.object({
  companiaId: z.coerce.number().int().positive().optional(),
  limite: z.coerce.number().int().min(1).max(100).optional(),
}).strict();

function invalido(res: Response, e: z.ZodError): void {
  const detalle = e.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
  res.status(400).json({ error: `Datos inválidos: ${detalle}`, code: 'DATOS_INVALIDOS' });
}

function manejarError(e: unknown, res: Response, operacion: string, ctx: Record<string, unknown>): void {
  if (e instanceof FlitoEnvioSoportesError) {
    res.status(e.status).json({ error: e.message, code: e.code });
    return;
  }
  log.error({ ...ctx, operacion, err: (e as Error)?.name }, 'error no controlado en envío de soportes');
  res.status(500).json({ error: 'No se pudo completar la operación de envío de soportes', code: 'ERROR_INTERNO' });
}

router.post('/probar', exigirFuncion('envio_soportes.config.probar'), envioSoportesLimiter, async (req: Request, res: Response) => {
  const parsed = bodyProbar.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await probarEnvioSoportes({ ...parsed.data, userId: req.user!.sub });
    await audit(req, {
      action: 'create', resource: 'flito_envio_soportes_prueba', resourceId: parsed.data.tramiteId,
      detail: `compania=${parsed.data.companiaId} codigo=${r.codigo}`,
    });
    res.status(r.ok ? 200 : 502).json(r);
  } catch (e) {
    manejarError(e, res, 'probar', { companiaId: parsed.data.companiaId, tramiteId: parsed.data.tramiteId });
  }
});

router.post('/enviar', exigirFuncion('envio_soportes.envios.enviar'), envioSoportesLimiter, async (req: Request, res: Response) => {
  const parsed = bodyEnviar.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await encolarManual({ ...parsed.data, userId: req.user!.sub });
    await audit(req, {
      action: 'create', resource: 'flito_envio_soportes_manual', resourceId: String(parsed.data.companiaId),
      detail: `encolados=${r.encolados} omitidos=${r.omitidos.length}`,
    });
    // El drenaje no bloquea la respuesta (adjuntos de hasta 25 MB); un drenaje a la vez por proceso.
    if (r.encolados > 0) {
      void drenarColaEnvioSoportes({ tomadoPor: `manual-${req.user!.sub}`, limite: r.encolados }).catch((e) => {
        log.error({ err: (e as Error)?.name, companiaId: parsed.data.companiaId }, 'drenaje tras envío manual falló');
      });
    }
    res.status(202).json(r);
  } catch (e) {
    manejarError(e, res, 'enviar', { companiaId: parsed.data.companiaId });
  }
});

router.get('/avisos', exigirFuncion('envio_soportes.avisos.ver'), async (req: Request, res: Response) => {
  const parsed = queryAvisos.safeParse(req.query);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    res.json(await listarAvisosEnvioSoportes(parsed.data));
  } catch (e) {
    manejarError(e, res, 'avisos', { companiaId: parsed.data.companiaId });
  }
});

router.post('/avisos/:id/reconocer', exigirFuncion('envio_soportes.avisos.reconocer'), async (req: Request, res: Response) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return invalido(res, id.error);
  try {
    await reconocerAvisoEnvioSoportes(id.data, req.user!.sub);
    await audit(req, { action: 'update', resource: 'flito_envio_soportes_aviso', resourceId: id.data });
    res.status(204).end();
  } catch (e) {
    manejarError(e, res, 'reconocer', { outboxId: id.data });
  }
});

export default router;
