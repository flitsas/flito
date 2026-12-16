// FLITO — Bug #15068: handlers HTTP de «Recuperar movimientos» (los comparten el router de tránsito y el de
// compañía, cada uno con su guarda `exigirFuncion` literal y su frontera de bolsa).
import type { Request, Response } from 'express';
import { z } from 'zod';
import { audit } from '../../shared/middleware/audit.js';
import { previewRecuperacion, aplicarRecuperacion } from './flito-bolsas.recuperar-movimientos.js';
import type { BolsaGuarda } from './flito-bolsas.catalogo.service.js';

const previewSchema = z.object({
  pagina: z.number().int().min(1).max(10_000).optional(),
  limite: z.number().int().min(1).max(100).optional(),
}).strict();

const aplicarSchema = z.object({
  limite: z.number().int().min(1).max(200).optional(),
}).strict();

function ctxDe(req: Request) {
  return { userId: req.user?.sub ?? null, nombre: req.user?.username ?? 'sistema' };
}

/** POST …/recuperar/preview — no escribe. */
export async function previewHttp(req: Request, res: Response): Promise<void> {
  const parsed = previewSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: 'Parámetros inválidos', codigo: 'datos_invalidos' }); return; }
  const bolsa = res.locals.bolsa as BolsaGuarda;
  res.json(await previewRecuperacion(bolsa, ctxDe(req), parsed.data.pagina, parsed.data.limite));
}

/** POST …/recuperar/aplicar — escribe los movimientos; solo ids y conteos en la auditoría. */
export async function aplicarHttp(req: Request, res: Response): Promise<void> {
  const parsed = aplicarSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: 'Parámetros inválidos', codigo: 'datos_invalidos' }); return; }
  const bolsa = res.locals.bolsa as BolsaGuarda;
  if (!bolsa.activa) { res.status(409).json({ error: 'Reactiva la bolsa primero', codigo: 'bolsa_inactiva' }); return; }
  const r = await aplicarRecuperacion(bolsa, ctxDe(req), parsed.data.limite);
  await audit(req, {
    action: 'update', resource: 'flito_bolsa', resourceId: bolsa.id,
    detail: `Recuperación de movimientos: ${r.aplicados} aplicados, ${r.omitidos} omitidos, ${r.errores} con error`,
  });
  res.json(r);
}
