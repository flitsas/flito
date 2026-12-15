// Épica #15055, B1a (ADR-0063 rev. 2) — Catálogo de documentos que se recogen: `/api/flito/logistica/documentos-recogida`.
// Sin DELETE. Todas las rutas: sesión (`authMiddleware`), solo usuarios sin enlace (`soloSinEnlace`) y la función
// `logistica.motivos.gestionar` («Gestionar catálogos de Logística»). Escrituras con `audit()`. Sin PII.
// El montaje declara `conAlcance('logistica', …)` (ADR-0039 §6.5).
// La `clave` la genera el servidor: el cuerpo no la acepta (`.strict()` → 422 si viene).
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { MAX_NOMBRE_DOCUMENTO_RECOGIDA } from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';
import {
  DocumentoCatalogoDelSistemaError, DocumentoCatalogoDuplicadoError, DocumentoCatalogoInactivoPorDefectoError,
  DocumentoCatalogoNoEncontradoError, UltimoPorDefectoError,
  actualizarDocumentoCatalogo, cambiarEstadoDocumentoCatalogo, crearDocumentoCatalogo, documentoCatalogoDto,
  listarDocumentosCatalogo,
} from './flito-logistica-documentos-catalogo.service.js';

const RECURSO = 'flito_logistica_documento_catalogo';

const router = Router();
router.use(authMiddleware);

const nombre = z.string({ error: 'El nombre es obligatorio' }).trim()
  .min(1, 'El nombre es obligatorio')
  .max(MAX_NOMBRE_DOCUMENTO_RECOGIDA, `El nombre admite máximo ${MAX_NOMBRE_DOCUMENTO_RECOGIDA} caracteres`);
const orden = z.number({ error: 'El orden debe ser un número entero' }).int('El orden debe ser un número entero')
  .min(0, 'El orden no puede ser negativo').max(10_000, 'El orden admite máximo 10000');
const porDefecto = z.boolean({ error: 'porDefecto debe ser verdadero o falso' });

const crearSchema = z.object({ nombre, orden: orden.optional(), porDefecto: porDefecto.optional() }).strict();
const editarSchema = z.object({ nombre: nombre.optional(), orden: orden.optional(), porDefecto: porDefecto.optional() }).strict();
const estadoSchema = z.object({ activo: z.boolean({ error: 'activo debe ser verdadero o falso' }) }).strict();
const idSchema = z.uuid({ error: 'Identificador inválido' });

function responder422(res: Response, error: z.ZodError): void {
  const f = error.issues[0]!;
  res.status(422).json({ error: f.message, campo: String(f.path[0] ?? ''), details: error.flatten() });
}

router.get('/', soloSinEnlace(), exigirFuncion('logistica.motivos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const filas = await listarDocumentosCatalogo({ soloActivos: req.query.soloActivos === 'true' });
    res.set('Cache-Control', 'no-store').json(filas.map(documentoCatalogoDto));
  } catch (e) { next(e); }
});

router.post('/', soloSinEnlace(), exigirFuncion('logistica.motivos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = crearSchema.safeParse(req.body);
  if (!parsed.success) { responder422(res, parsed.error); return; }
  try {
    const creado = await crearDocumentoCatalogo({ ...parsed.data, creadoPorId: req.user!.sub });
    await audit(req, { action: 'create', resource: RECURSO, resourceId: creado.id, detail: `Documento que se recoge: ${creado.nombre} (${creado.clave})` });
    res.status(201).json(documentoCatalogoDto(creado));
  } catch (e) { manejar(e, res, next); }
});

router.patch('/:id/estado', soloSinEnlace(), exigirFuncion('logistica.motivos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) { responder422(res, id.error); return; }
  const parsed = estadoSchema.safeParse(req.body);
  if (!parsed.success) { responder422(res, parsed.error); return; }
  try {
    const r = await cambiarEstadoDocumentoCatalogo(id.data, parsed.data.activo);
    await audit(req, {
      action: 'update', resource: RECURSO, resourceId: r.documento.id,
      detail: `Documento que se recoge ${r.documento.activo ? 'activado' : 'desactivado'}: ${r.documento.nombre} (abiertos: ${r.documentosAbiertos})`,
    });
    res.json({ documento: documentoCatalogoDto(r.documento), documentosAbiertos: r.documentosAbiertos });
  } catch (e) { manejar(e, res, next); }
});

router.patch('/:id', soloSinEnlace(), exigirFuncion('logistica.motivos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) { responder422(res, id.error); return; }
  const parsed = editarSchema.safeParse(req.body);
  if (!parsed.success) { responder422(res, parsed.error); return; }
  const datos = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined)) as z.infer<typeof editarSchema>;
  if (Object.keys(datos).length === 0) { res.status(422).json({ error: 'No hay datos para actualizar', campo: '' }); return; }
  try {
    const act = await actualizarDocumentoCatalogo(id.data, datos);
    await audit(req, {
      action: 'update', resource: RECURSO, resourceId: act.id,
      detail: `Documento que se recoge: ${act.nombre}${datos.porDefecto === undefined ? '' : ` (por defecto: ${act.porDefecto ? 'sí' : 'no'})`}`,
    });
    res.json(documentoCatalogoDto(act));
  } catch (e) { manejar(e, res, next); }
});

function manejar(e: unknown, res: Response, next: NextFunction): void {
  if (e instanceof DocumentoCatalogoDuplicadoError || e instanceof DocumentoCatalogoDelSistemaError
    || e instanceof UltimoPorDefectoError || e instanceof DocumentoCatalogoInactivoPorDefectoError) {
    res.status(409).json({ error: e.message, codigo: e.codigo });
    return;
  }
  if (e instanceof DocumentoCatalogoNoEncontradoError) { res.status(404).json({ error: e.message }); return; }
  next(e);
}

export default router;
