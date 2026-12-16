// Bug #14921 — `/api/flito/descarte`: descarte masivo (admin) de SOAT e impuestos viejos en `solicitado`.
// Montado en `app.ts` SIN `conAlcance` (admin global, no de un cliente/proveedor/organismo). SOLO quien tenga `descarte.masivo.ejecutar` (exclusiva del Administrador, 0343;
// el literal va en la línea de la ruta porque el lector de guardas solo lee literales).
// Filtros en el body (AGENTS §14). Fechas en America/Bogota; `enviadoHasta` inclusivo. Sin «descartar todo»:
// `/ejecutar` exige ids explícitos (máx. 500). `/previsualizar` no muta y registra `logPiiAccess` (search) sin placas.
import { Router, type Response } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { descarteMasivoLimiter } from '../../shared/middleware/rateLimiter.js';
import { logger } from '../../shared/logger.js';
import { DescarteError, MAX_IDS_DESCARTE, ejecutar, previsualizar } from './flito-descarte.service.js';

const router = Router();
router.use(authMiddleware);

const tipoSchema = z.enum(['soat', 'impuestos']);
const fechaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'formato YYYY-MM-DD')
  .refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s); }, 'fecha inválida');

const previsualizarSchema = z.object({
  tipo: tipoSchema,
  enviadoDesde: fechaSchema.optional(),
  enviadoHasta: fechaSchema,
  companiaId: z.number().int().positive().optional(),
}).strict();

const ejecutarSchema = z.object({
  tipo: tipoSchema,
  ids: z.array(z.string().uuid()).min(1).max(MAX_IDS_DESCARTE),
}).strict();

const invalido = (res: Response, e: z.ZodError): void => {
  const detalle = e.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
  res.status(400).json({ error: `Datos inválidos: ${detalle}`, code: 'DATOS_INVALIDOS' });
};

router.post('/previsualizar', exigirFuncion('descarte.masivo.ejecutar'), descarteMasivoLimiter, async (req, res) => {
  const parsed = previsualizarSchema.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  const f = parsed.data;
  if (f.enviadoDesde && f.enviadoDesde > f.enviadoHasta) {
    return void res.status(400).json({ error: 'enviadoDesde no puede ser posterior a enviadoHasta', code: 'RANGO_INVALIDO' });
  }
  try {
    const r = await previsualizar(f);
    await logPiiAccess(req, {
      resourceTipo: f.tipo === 'soat' ? 'flito_soat' : 'flito_impuestos', accion: 'search', camposAccedidos: ['placa'],
      motivo: `Descarte masivo #14921 (previsualización) tipo=${f.tipo} candidatos=${r.candidatos.length} total=${r.total} rango=${f.enviadoDesde ?? ''}..${f.enviadoHasta}`,
    });
    res.json(r);
  } catch (e) {
    logger.error({ err: e instanceof Error ? e.message : String(e), tipo: f.tipo }, 'Descarte masivo #14921: fallo al previsualizar');
    res.status(500).json({ error: 'No se pudo calcular la previsualización', code: 'ERROR_INTERNO' });
  }
});

router.post('/ejecutar', exigirFuncion('descarte.masivo.ejecutar'), descarteMasivoLimiter, async (req, res) => {
  const parsed = ejecutarSchema.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  const { tipo, ids } = parsed.data;
  try {
    const r = await ejecutar(tipo, ids, req.user!.sub);
    await audit(req, {
      action: 'update', resource: tipo === 'soat' ? 'flito_soat' : 'flito_impuestos', resourceId: 'masivo',
      detail: `Descarte masivo #14921 motivo=anulado descartados=${r.descartados} omitidos=${r.omitidos.length} ids=[${[...new Set(ids)].join(',')}]`,
    });
    res.json(r);
  } catch (e) {
    if (e instanceof DescarteError) return void res.status(400).json({ error: e.message, code: e.code });
    logger.error({ err: e instanceof Error ? e.message : String(e), tipo }, 'Descarte masivo #14921: fallo al ejecutar');
    res.status(500).json({ error: 'No se pudo ejecutar el descarte', code: 'ERROR_INTERNO' });
  }
});

export default router;
