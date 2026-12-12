// FLITO «Informes» — informes a clientes con modelos configurables (Épica #14911, ADR-0061, PR b). Montado en
// `/api/flito/informes` SIN `conAlcance`: cerrado a todo enlace. Diseño: docs/diseno/epica-14911-clientes-360-informes.md
// §3.2–§3.8. Rutas relativas al montaje (p. ej. `POST /api/flito/informes/informes/buscar`).
//
// RN-INF-1 · Toda ruta exige sesión (`authMiddleware`) y su operación (`exigirFuncion`): `informes.informe.ver` /
//   `informes.informe.generar` (ítem `pagina.flito_informes`) e `informes.modelos.ver` / `informes.modelos.gestionar`
//   (ítem `pagina.flito_informes_modelos`), de la 0354, solo `admin` por defecto.
// RN-INF-2 · Estados (§3.3): manual sin `requiere_revision` → `generado`; manual con revisión o programado →
//   `por_revisar` (solo `confirmar` lo pasa a `generado`; sin cuatro ojos). SMTP aceptado → `enviado`; fallo →
//   `error_envio`, nunca `enviado`.
// RN-INF-3 · Ley 1581: el informe y su PDF llevan SOLO agregados — sin gestores (`porGestor` no se usa), documentos,
//   correos ni placas (`DatosInforme` no tiene esos campos). Filtros en el body; en el path, solo uuids.
// RN-INF-4 · La IA no bloquea: si Anthropic falla o se agota el tiempo, los hallazgos quedan vacíos y editables
//   (`hallazgos_origen = 'sin_ia'`), el PDF se genera igual y el prompt nunca se loguea.
// RN-INF-5 · Manda la instantánea (`modelo_snapshot`): editar o eliminar el modelo no cambia informes ya generados.
//   El borrado de modelos es lógico y responde cuántas programaciones quedan sin modelo válido.
// RN-INF-6 · `PUT …/hallazgos` usa control optimista (`version`): 409 `VERSION_DESACTUALIZADA` si no coincide; al
//   guardar se re-renderiza el PDF y `version++` sin cambiar el estado (D-b4). Respuestas `Cache-Control: no-store`; el
//   body no se loguea.
// RN-INF-7 · Generar y editar hallazgos (IA + Chromium) pasan por un limitador por usuario (AGENTS §18).
//
// Errores: 400 (params o body, `RANGO_EXCEDIDO`) · 403 (sin la operación) · 404 `*_NO_ENCONTRADO` / `PDF_NO_DISPONIBLE` ·
// 409 `MODELO_NOMBRE_DUPLICADO` / `MODELO_CON_PROGRAMACIONES` (+ `programaciones`) / `VERSION_DESACTUALIZADA` y
// `ESTADO_INVALIDO` (cuerpo `ConflictoInforme`, N5) · 422 `CLIENTE_SIN_DATOS_FISCALES` / `INFORME_SIN_DATOS` · 429 (limitador
// de generar y editar) · 503 `no_disponible` (motor, lista de clientes o Chromium).
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { hoyColombia } from '../../shared/utils/fecha-rango.js';
import { Clientes360NoDisponibleError } from '../flito-clientes-360/flito-clientes-360.errors.js';
import {
  ClienteNoEncontradoError, ConflictoInformeError, InformesError, ModeloConProgramacionesError, RangoClienteInvalidoError,
  RangoTorreExcedidoError, RenderFallidoError, RenderOcupadoError, TorreClienteNoDisponibleError,
} from './flito-informes.errors.js';
import {
  buscarInformesBodySchema, cuerpoModeloInformeSchema, editarHallazgosBodySchema, generarInformeBodySchema,
  paramsIdSchema,
} from './flito-informes.esquemas.js';
import { generarInforme } from './flito-informes.generar.service.js';
import { informesRenderLimiter } from './flito-informes.limitador.js';
import { actualizarModelo, borrarModelo, crearModelo, listarModelos } from './flito-informes.modelos.service.js';
import {
  buscarInformes, confirmarInforme, editarHallazgos, listarClientesInforme, obtenerInforme, streamPdf,
} from './flito-informes.service.js';
import { loggerFor } from '../../shared/logger.js';

const log = loggerFor('flito-informes');
const router = Router();
router.use(authMiddleware);
router.use((_req: Request, res: Response, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/** Valida params (si `conId`) y body (si se da); responde 400 y devuelve false si algo no cuadra. */
function validar(req: Request, res: Response, opciones: { conId?: boolean; body?: z.ZodTypeAny }): boolean {
  if (opciones.conId && !paramsIdSchema.safeParse(req.params).success) {
    res.status(400).json({ error: 'Identificador inválido.' });
    return false;
  }
  if (opciones.body) {
    const r = opciones.body.safeParse(req.body ?? {});
    if (!r.success) {
      // Solo las rutas de los campos (nunca sus valores): la UI marca el campo.
      const campos = [...new Set(r.error.issues.map((i) => i.path.join('.')).filter(Boolean))];
      res.status(400).json({ error: 'Datos inválidos.', campos });
      return false;
    }
  }
  return true;
}

const NO_DISPONIBLE = { error: 'Los informes no están disponibles en este momento. Intente más tarde.', motivo: 'no_disponible' };

/** Mapea los errores de dominio; el resto va al manejador global (500 sin el mensaje interno). Nunca se loguea el body. */
function responderError(err: unknown, res: Response, next: NextFunction): void {
  if (res.headersSent) { next(err); return; }
  if (err instanceof ConflictoInformeError) { res.status(409).json(err.cuerpo); return; }
  if (err instanceof ModeloConProgramacionesError) {
    res.status(409).json({ error: err.codigo, programaciones: err.programaciones });
    return;
  }
  if (err instanceof InformesError) { res.status(err.status).json({ error: err.codigo }); return; }
  if (err instanceof ClienteNoEncontradoError) { res.status(404).json({ error: 'CLIENTE_NO_ENCONTRADO' }); return; }
  if (err instanceof RangoTorreExcedidoError) { res.status(400).json({ error: err.message, motivo: 'RANGO_EXCEDIDO' }); return; }
  if (err instanceof RangoClienteInvalidoError) { res.status(400).json({ error: err.message }); return; }
  if (err instanceof RenderOcupadoError || err instanceof RenderFallidoError || err instanceof TorreClienteNoDisponibleError
    || err instanceof Clientes360NoDisponibleError) {
    res.status(503).json(NO_DISPONIBLE);
    return;
  }
  next(err);
}

const idDe = (req: Request): string => paramsIdSchema.parse(req.params).id;

/** `ListaClientesInforme`: clientes activos no borrados con `datosFiscalesCompletos` (D-b5), sin documento. */
router.get('/clientes', exigirFuncion('informes.informe.ver'), async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await listarClientesInforme());
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `ListaModelosInforme`: los no eliminados, cada uno con sus programaciones activas (N3). */
router.get('/modelos', exigirFuncion('informes.modelos.ver'), async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await listarModelos());
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `CuerpoModeloInforme` → 201 `ModeloInforme` (normalizado, D-b8). `audit()`. */
router.post('/modelos', exigirFuncion('informes.modelos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, { body: cuerpoModeloInformeSchema })) return;
  try {
    res.status(201).json(await crearModelo(cuerpoModeloInformeSchema.parse(req.body), req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `CuerpoModeloInforme` → `ModeloInforme`. 409 `MODELO_CON_PROGRAMACIONES` (D-b13). `audit()`. */
router.put('/modelos/:id', exigirFuncion('informes.modelos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, { conId: true, body: cuerpoModeloInformeSchema })) return;
  try {
    res.json(await actualizarModelo(idDe(req), cuerpoModeloInformeSchema.parse(req.body), req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** Borrado lógico → `RespuestaBorrarModelo`. `audit()`. */
router.delete('/modelos/:id', exigirFuncion('informes.modelos.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, { conId: true })) return;
  try {
    res.json(await borrarModelo(idDe(req), req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `BuscarInformesBody` → `PaginaInformes` (con `porRevisar`, N4). */
router.post('/informes/buscar', exigirFuncion('informes.informe.ver'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, { body: buscarInformesBodySchema })) return;
  try {
    res.json(await buscarInformes(buscarInformesBodySchema.parse(req.body)));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `GenerarInformeBody` → 201 `InformeDetalle` (motor, hallazgos IA, PDF a S3, estado §3.3). Con limitador. */
router.post('/informes', exigirFuncion('informes.informe.generar'), informesRenderLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    if (!validar(req, res, { body: generarInformeBodySchema })) return;
    try {
      const b = generarInformeBodySchema.parse(req.body);
      res.status(201).json(await generarInforme({ ...b, origen: 'manual', usuarioId: req.user!.sub, hoy: hoyColombia() }));
    } catch (err) {
      responderError(err, res, next);
    }
  });

/** `InformeDetalle`. */
router.get('/informes/:id', exigirFuncion('informes.informe.ver'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, { conId: true })) return;
  try {
    res.json(await obtenerInforme(idDe(req)));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** PDF de la versión vigente desde S3 (`application/pdf`, `inline`, nombre opaco `informe-<id>.pdf`). */
router.get('/informes/:id/pdf', exigirFuncion('informes.informe.ver'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, { conId: true })) return;
  const id = idDe(req);
  try {
    const { stream, nombreArchivo } = await streamPdf(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${nombreArchivo}"`,
      'X-Content-Type-Options': 'nosniff',
    });
    stream.on('error', (e: Error) => {
      log.warn({ informeId: id, err: e.name }, 'informe: falló la lectura del PDF en S3');
      if (!res.headersSent) res.status(503).json(NO_DISPONIBLE); else res.destroy();
    });
    stream.pipe(res);
  } catch (err) {
    log.warn({ informeId: id, err: (err as Error)?.name }, 'informe: no se pudo abrir el PDF');
    if (err instanceof InformesError) { responderError(err, res, next); return; }
    if (!res.headersSent) { res.status(503).json(NO_DISPONIBLE); return; }
    next(err);
  }
});

/** `EditarHallazgosBody` → `InformeDetalle` (re-render, `version + 1`, estado sin cambio, D-b4). Con limitador. */
router.put('/informes/:id/hallazgos', exigirFuncion('informes.informe.generar'), informesRenderLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    if (!validar(req, res, { conId: true, body: editarHallazgosBodySchema })) return;
    try {
      res.json(await editarHallazgos(idDe(req), editarHallazgosBodySchema.parse(req.body), req));
    } catch (err) {
      responderError(err, res, next);
    }
  });

/** `por_revisar → generado` → `InformeDetalle`. 409 `ESTADO_INVALIDO` (N5). `audit()`. */
router.post('/informes/:id/confirmar', exigirFuncion('informes.informe.generar'), async (req: Request, res: Response, next: NextFunction) => {
  if (!validar(req, res, { conId: true })) return;
  try {
    res.json(await confirmarInforme(idDe(req), req));
  } catch (err) {
    responderError(err, res, next);
  }
});

export default router;
