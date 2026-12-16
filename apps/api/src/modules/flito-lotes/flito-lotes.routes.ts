// FLITO Lotes (HTTP) — lote «entregado» para FLIT 2 (Épica #14782, ADR-0057). Montado en `/api/flito/lotes` SIN
// `conAlcance`: por ADR-0024 queda cerrado a todo enlace (compañía, proveedor, organismo); un lote mezcla compañías (R8).
// Guardas por función (`exigirFuncion`): generar/anular = `tramites.lotes.generar`; ver = `tramites.lotes.ver` (R7).
//
// PII: la selección «todo el filtro» puede traer placa/NIT en `buscar`, así que va en el BODY (AGENTS.md §14) y no se
// loguea. El texto copiable y el listado de lotes no proyectan datos del titular. `items/buscar` proyecta la placa del
// trámite (cuasi-PII): POST y rastro `logPiiAccess` (falla abierto). `audit()` sin PII: código del lote y conteos.
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ESTADOS_LOTE, RESULTADOS_ITEM_LOTE } from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { alcanceDe } from '../../shared/middleware/frontera-enlace.js';
import { audit } from '../../shared/middleware/audit.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { lotesEntregaLimiter } from '../../shared/middleware/rateLimiter.js';
import { exigirTramitesPropios } from '../flito-tramites/flito-tramites.alcance.js';
import { concesionValida, filtrosDesdeQuery } from '../flito-tramites/flito-tramites.filtros.js';
import {
  anularLote, detalleAuditGenerado, detalleLote, generarLote, itemsLote, listarLotes, previsualizarLote,
  LoteError, LoteVacioError, type LotesCtx, type UniversoLote,
} from './flito-lotes.service.js';

const router = Router();
router.use(authMiddleware);

const filtrosBody = z.record(z.string(), z.string().max(200)).default({}); // mismo contrato que novedades/buscar
const seleccionSchema = z.discriminatedUnion('tipo', [
  // Sin `.max`: «sin tope» (lo acota `express.json` de 5 MB; para lotes grandes está el modo filtro).
  z.object({ tipo: z.literal('ids'), tramiteIds: z.array(z.string().guid()).min(1) }).strict(),
  z.object({ tipo: z.literal('filtro'), filtros: filtrosBody }).strict(),
]);
const generarSchema = z.object({ seleccion: seleccionSchema }).strict();
const itemsSchema = z.object({
  resultado: z.array(z.enum(RESULTADOS_ITEM_LOTE)).min(1).default(['pendiente']),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(200).default(50),
}).strict();
const listadoSchema = z.object({
  estado: z.string().optional()
    .transform((v) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []))
    .pipe(z.array(z.enum(ESTADOS_LOTE))),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
const anularSchema = z.object({}).strict();
const loteIdSchema = z.string().guid();

function bad(res: Response): void { res.status(400).json({ error: 'Datos inválidos' }); }
function noExiste(res: Response): void { res.status(404).json({ error: 'El lote no existe' }); }

async function ctxDe(req: Request): Promise<LotesCtx> {
  return { userId: req.user!.sub, username: req.user!.username, alcance: await alcanceDe(req) };
}

/** Body → universo. Responde (400) y devuelve null si no es válido. Ids: defensa en profundidad del alcance. */
async function universoDe(req: Request, res: Response, ctx: LotesCtx): Promise<UniversoLote | null> {
  const parsed = generarSchema.safeParse(req.body);
  if (!parsed.success) { bad(res); return null; }
  const s = parsed.data.seleccion;
  if (s.tipo === 'ids') {
    await exigirTramitesPropios(s.tramiteIds, ctx.alcance);
    return { tipo: 'ids', tramiteIds: s.tramiteIds };
  }
  if (!concesionValida(s.filtros, res)) return null;
  // `page`/`pageSize` del filtro se ignoran: el universo es el filtro completo.
  return { tipo: 'filtro', filtros: filtrosDesdeQuery(s.filtros) };
}

function responderError(err: unknown, res: Response): boolean {
  if (err instanceof LoteVacioError) { res.status(422).json({ error: err.message, previsualizacion: err.previsualizacion }); return true; }
  if (err instanceof LoteError) { res.status(err.status).json({ error: err.message }); return true; }
  return false;
}

// POST /previsualizar — k de n y descartes por motivo. No escribe.
router.post('/previsualizar', exigirFuncion('tramites.lotes.generar'), lotesEntregaLimiter, async (req: Request, res: Response) => {
  const ctx = await ctxDe(req);
  const u = await universoDe(req, res, ctx);
  if (!u) return;
  res.set('Cache-Control', 'no-store');
  res.json(await previsualizarLote(u, ctx));
});

// POST / — genera el lote y devuelve el detalle con el texto copiable.
router.post('/', exigirFuncion('tramites.lotes.generar'), lotesEntregaLimiter, async (req: Request, res: Response) => {
  const ctx = await ctxDe(req);
  const u = await universoDe(req, res, ctx);
  if (!u) return;
  try {
    const lote = await generarLote(u, ctx);
    await audit(req, { action: 'create', resource: 'flito_lote_entrega', resourceId: lote.id, detail: detalleAuditGenerado(lote) });
    res.status(201).json(lote);
  } catch (err) {
    if (!responderError(err, res)) throw err;
  }
});

// GET / — lotes enviados (concilia antes). Query sin PII: estado=generado,parcial, page, pageSize.
router.get('/', exigirFuncion('tramites.lotes.ver'), async (req: Request, res: Response) => {
  const parsed = listadoSchema.safeParse(req.query);
  if (!parsed.success) { bad(res); return; }
  res.set('Cache-Control', 'no-store');
  res.json(await listarLotes({ estados: parsed.data.estado, page: parsed.data.page, pageSize: parsed.data.pageSize }));
});

// GET /:loteId — detalle con el texto copiable. Uuid inválido o inexistente → el mismo 404.
router.get('/:loteId', exigirFuncion('tramites.lotes.ver'), async (req: Request, res: Response) => {
  const id = loteIdSchema.safeParse(req.params.loteId);
  const lote = id.success ? await detalleLote(id.data) : null;
  if (!lote) { noExiste(res); return; }
  res.set('Cache-Control', 'no-store');
  res.json(lote);
});

// POST /:loteId/items/buscar — ítems del lote por resultado. Proyecta la placa: rastro PII (falla abierto).
router.post('/:loteId/items/buscar', exigirFuncion('tramites.lotes.ver'), async (req: Request, res: Response) => {
  const id = loteIdSchema.safeParse(req.params.loteId);
  if (!id.success) { noExiste(res); return; }
  const parsed = itemsSchema.safeParse(req.body ?? {});
  if (!parsed.success) { bad(res); return; }
  const r = await itemsLote(id.data, parsed.data);
  if (!r) { noExiste(res); return; }
  if (r.items.length > 0) {
    await logPiiAccess(req, {
      resourceTipo: 'flito_lotes_items', accion: 'read', camposAccedidos: ['placa'],
      motivo: `Lectura de ítems de lote FLIT 2 — lote=${id.data}`,
    });
  }
  res.set('Cache-Control', 'no-store');
  res.json(r);
});

// POST /:loteId/anular — R2: libera los pendientes y cierra el lote como `anulado`. 409 si ya está cerrado.
router.post('/:loteId/anular', exigirFuncion('tramites.lotes.generar'), async (req: Request, res: Response) => {
  const id = loteIdSchema.safeParse(req.params.loteId);
  if (!id.success) { noExiste(res); return; }
  if (!anularSchema.safeParse(req.body ?? {}).success) { bad(res); return; }
  try {
    const { lote, liberados } = await anularLote(id.data, { userId: req.user!.sub });
    await audit(req, {
      action: 'update', resource: 'flito_lote_entrega', resourceId: lote.id,
      detail: `${lote.codigo} anulado: ${liberados} pendientes liberados`,
    });
    res.json(lote);
  } catch (err) {
    if (!responderError(err, res)) throw err;
  }
});

export default router;
