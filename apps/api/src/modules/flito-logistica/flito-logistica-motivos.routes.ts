// HU #14119 — Catálogo «Motivos de viaje»: `/api/flito/logistica/motivos-llegada` (conserva la ruta de cuando solo era de
// llegada a FLIT). POST y PATCH aceptan dónde se usa cada motivo (ADR-0065, R23); `exigeDetalle` no se edita (R27).
// CRUD sin DELETE (AC4). POST y PATCH: `logistica.motivos.gestionar`.
// GET (HU #14123): `?soloActivos=true` también lo abre `logistica.traslado.registrar`. Sin ese query
// exacto sigue exigiendo `gestionar`, en el handler (`tieneFuncion`), no como middleware.
// HU #14351 (ADR-0039 §6.5): el montaje declara `conAlcance('logistica', …)`. El GET, sin PII, alcanza a sin enlace y a proveedor; la escritura sigue siendo solo sin enlace.
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, funcionesConcedidas, tieneFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { soloSinEnlace, soloSinEnlaceOProveedor } from '../../shared/middleware/frontera-enlace.js';
import {
  MotivoLlegadaDelSistemaError, MotivoLlegadaDuplicadoError, MotivoLlegadaNoEncontradoError, MotivoSinUsoError,
  actualizarMotivoLlegada, cambiarEstadoMotivoLlegada, crearMotivoLlegada, listarMotivos, listarMotivosElegibles, motivoLlegadaDto,
} from './flito-logistica-motivos.service.js';

const router = Router();
router.use(authMiddleware);

const texto = (max: number, etiqueta: string) =>
  z.string({ error: `${etiqueta} es obligatorio` }).trim().min(1, `${etiqueta} es obligatorio`).max(max, `${etiqueta} admite máximo ${max} caracteres`);

const usos = { usaEnLlegada: z.boolean().optional(), usaEnViajeAdicional: z.boolean().optional() };
const crearSchema = z.object({
  nombre: texto(120, 'El nombre'),
  orden: z.number().int().optional(),
  ...usos,
});
const editarSchema = z.object({
  nombre: texto(120, 'El nombre').optional(),
  orden: z.number().int().optional(),
  ...usos,
});
const estadoSchema = z.object({ activo: z.boolean() });

function responder422(res: Response, error: z.ZodError): void {
  const f = error.issues[0]!;
  res.status(422).json({ error: f.message, campo: String(f.path[0] ?? ''), details: error.flatten() });
}

// Sin `exigirFuncion` de middleware: quien solo registra recibiría 403 antes del O.
router.get('/', soloSinEnlaceOProveedor(), async (req: Request, res: Response) => {
  if (!req.user) { res.status(401).json({ error: 'Token requerido' }); return; }
  const soloActivos = req.query.soloActivos === 'true';
  if (soloActivos && (await funcionesConcedidas(req, ['logistica.traslado.registrar', 'logistica.motivos.gestionar'])).size > 0) {
    // [P7] El select de «Registrar viaje a FLIT»: sin los motivos del sistema (Épica #15021, G3) y solo los de llegada (R24).
    res.json((await listarMotivosElegibles()).map(motivoLlegadaDto));
    return;
  }
  if (!(await tieneFuncion(req, 'logistica.motivos.gestionar'))) {
    res.status(403).json({
      error: 'Su rol no tiene esa función («Gestionar catálogos de Logística»).',
      funcion: 'logistica.motivos.gestionar',
    });
    return;
  }
  res.json((await listarMotivos({ soloActivos })).map(motivoLlegadaDto));
});

router.post('/', soloSinEnlace(), exigirFuncion('logistica.motivos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = crearSchema.safeParse(req.body);
  if (!parsed.success) { responder422(res, parsed.error); return; }
  try {
    const creado = await crearMotivoLlegada({ ...parsed.data, creadoPorId: req.user!.sub });
    await audit(req, { action: 'create', resource: 'flito_logistica_motivo_llegada', resourceId: creado.id, detail: `Motivo de llegada: ${creado.nombre}` });
    res.status(201).json(motivoLlegadaDto(creado));
  } catch (e) { manejar(e, res, next); }
});

router.patch('/:id/estado', soloSinEnlace(), exigirFuncion('logistica.motivos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = estadoSchema.safeParse(req.body);
  if (!parsed.success) { responder422(res, parsed.error); return; }
  try {
    const act = await cambiarEstadoMotivoLlegada(req.params.id!, parsed.data.activo);
    await audit(req, { action: 'update', resource: 'flito_logistica_motivo_llegada', resourceId: act.id, detail: `Motivo de llegada ${act.activo ? 'activado' : 'desactivado'}: ${act.nombre}` });
    res.json(motivoLlegadaDto(act));
  } catch (e) { manejar(e, res, next); }
});

router.patch('/:id', soloSinEnlace(), exigirFuncion('logistica.motivos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = editarSchema.safeParse(req.body);
  if (!parsed.success) { responder422(res, parsed.error); return; }
  const datos = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined)) as z.infer<typeof editarSchema>;
  if (Object.keys(datos).length === 0) { res.status(422).json({ error: 'No hay datos para actualizar', campo: '' }); return; }
  try {
    const act = await actualizarMotivoLlegada(req.params.id!, datos);
    await audit(req, { action: 'update', resource: 'flito_logistica_motivo_llegada', resourceId: act.id, detail: `Motivo de llegada: ${act.nombre}` });
    res.json(motivoLlegadaDto(act));
  } catch (e) { manejar(e, res, next); }
});

function manejar(e: unknown, res: Response, next: NextFunction): void {
  if (e instanceof MotivoLlegadaDuplicadoError) { res.status(409).json({ error: e.message }); return; }
  if (e instanceof MotivoLlegadaDelSistemaError) { res.status(409).json({ error: e.message, codigo: e.codigo }); return; }
  if (e instanceof MotivoSinUsoError) { res.status(422).json({ error: e.message, codigo: e.codigo }); return; }
  if (e instanceof MotivoLlegadaNoEncontradoError) { res.status(404).json({ error: e.message }); return; }
  next(e);
}

export default router;
