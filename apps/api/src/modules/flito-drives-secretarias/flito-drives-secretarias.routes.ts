// FLITO «Drives y secretarías» — catálogo de carpetas Google Drive / OneDrive de las secretarías (Épica #15149, ADR-0067).
// Montado en `/api/flito/drives-secretarias` SIN `conAlcance`: cerrado a todo enlace. Diseño: docs/diseno/epica-15149-catalogo-drives-secretarias.md.
//
// RN-DRV-A · Toda ruta exige sesión (`authMiddleware`) y su operación (`exigirFuncion`, ítem `pagina.flito_drives_secretarias`, 0385,
//   solo `admin` por defecto + quien ya procesaba Drive de derechos). No hay endpoints públicos.
// RN-DRV-B · Ninguna respuesta lleva credenciales: la conexión solo expone `tieneCredenciales`. Los secretos entran por el CUERPO
//   (nunca URL ni query) y se cifran en el servidor. Los cuerpos y los nombres de archivo no se loguean.
// RN-DRV-C · Respuestas `Cache-Control: no-store`.
//
// Errores: 400 (cuerpo/params/query; con `campos` cuando se sabe cuáles; `ARCHIVO_NO_PDF`) · 403 (sin la operación) · 404 `CONEXION_NO_ENCONTRADA` /
// `ARCHIVO_NO_ENCONTRADO` · 409 `CONEXION_DUPLICADA` / `ARCHIVO_PROCESANDO` · 413 `ARCHIVO_DEMASIADO_GRANDE` · 429 (probar/procesar) ·
// 502 (el proveedor rechazó el acceso o no respondió; `motivo` = código corto, nunca el cuerpo del proveedor) · 503 `no_disponible`
// (identidad global o llave sin configurar).
// La lógica vive en `flito-drives-secretarias.service.ts`.
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { drivesProbarLimiter, drivesProcesarLimiter } from '../../shared/middleware/rateLimiter.js';
import { DrivesEncKeyError } from './flito-drives-secretarias.cifrado.js';
import {
  DriveAccesoDenegadoError, DriveArchivoDemasiadoGrandeError, DriveArchivoNoEncontradoError, DriveArchivoNoPdfError,
  DriveConexionDesactivadaError, DriveConexionDuplicadaError, DriveConexionNoEncontradaError, DriveDatosInvalidosError,
  DriveProcesandoError, DriveSecretariasNoConfiguradoError,
} from './flito-drives-secretarias.errors.js';
import {
  automaticoBodySchema, crearConexionBodySchema, editarConexionBodySchema, paramsArchivoSchema, paramsConexionSchema,
  procesarBodySchema, queryArchivosSchema, queryConexionesSchema, queryHistorialSchema, resolverEnlaceBodySchema,
} from './flito-drives-secretarias.esquemas.js';
import { procesarArchivoManual } from './flito-drives-secretarias.manual.js';
import {
  configurarAutomatico, crearConexion, desactivarConexion, editarConexion, listarArchivosConexion, listarConexiones,
  listarHistorial, obtenerDetalleArchivo, probarConexion, reactivarConexion, resolverEnlaceDeConexion, resolverEnlaceLibre,
} from './flito-drives-secretarias.service.js';

const router = Router();

router.use((_req: Request, res: Response, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authMiddleware);

const userId = (req: Request): number => Number(req.user!.sub);

/** Traduce los errores de dominio; el resto va al manejador global (500 sin el mensaje interno). */
function responderError(err: unknown, res: Response, next: NextFunction): void {
  if (res.headersSent) { next(err); return; }
  if (err instanceof DriveConexionNoEncontradaError) { res.status(404).json({ error: err.message, motivo: 'CONEXION_NO_ENCONTRADA' }); return; }
  if (err instanceof DriveArchivoNoEncontradoError) { res.status(404).json({ error: err.message, motivo: 'ARCHIVO_NO_ENCONTRADO' }); return; }
  if (err instanceof DriveConexionDesactivadaError) { res.status(409).json({ error: err.message, motivo: 'CONEXION_DESACTIVADA' }); return; }
  if (err instanceof DriveConexionDuplicadaError) { res.status(409).json({ error: err.message, motivo: 'CONEXION_DUPLICADA' }); return; }
  if (err instanceof DriveDatosInvalidosError) { res.status(400).json({ error: err.message, campos: err.campos }); return; }
  if (err instanceof DriveArchivoNoPdfError) { res.status(400).json({ error: err.message, motivo: 'ARCHIVO_NO_PDF' }); return; }
  if (err instanceof DriveArchivoDemasiadoGrandeError) { res.status(413).json({ error: err.message, motivo: 'ARCHIVO_DEMASIADO_GRANDE' }); return; }
  if (err instanceof DriveProcesandoError) { res.status(409).json({ error: err.message, motivo: 'ARCHIVO_PROCESANDO' }); return; }
  if (err instanceof DriveAccesoDenegadoError) { res.status(502).json({ error: err.message, motivo: err.codigo }); return; }
  if (err instanceof DriveSecretariasNoConfiguradoError || err instanceof DrivesEncKeyError) {
    res.status(503).json({ error: err.message, motivo: 'no_disponible' });
    return;
  }
  next(err);
}

/** Valida con Zod; responde 400 con `campos` (ruta + mensaje, jamás el valor recibido) y devuelve `undefined` si algo no cuadra. */
function validar<T extends z.ZodType>(esquema: T, valor: unknown, res: Response): z.infer<T> | undefined {
  const r = esquema.safeParse(valor ?? {});
  if (r.success) return r.data;
  const campos = r.error.issues.map((i) => ({ campo: i.path.join('.') || '(cuerpo)', mensaje: i.message }));
  res.status(400).json({ error: 'Datos inválidos.', campos });
  return undefined;
}

/** `RespuestaConexionesDrive`: el catálogo, sin secretos. Query `incluirDesactivadas=1` opcional. */
router.get('/conexiones', exigirFuncion('drives_secretarias.conexion.ver'), async (req: Request, res: Response, next: NextFunction) => {
  const q = validar(queryConexionesSchema, req.query, res);
  if (!q) return;
  try {
    res.json(await listarConexiones(q.incluirDesactivadas === true));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `CrearConexionDriveBody` → 201 `DriveConexionDto`. Cuerpo distinto por proveedor y modo de acceso. `audit()`. */
router.post('/conexiones', exigirFuncion('drives_secretarias.conexion.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const body = validar(crearConexionBodySchema, req.body, res);
  if (!body) return;
  try {
    res.status(201).json(await crearConexion(body, userId(req), req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/**
 * OneDrive: URL → site/drive/item ANTES de guardar (sin conexión).
 * Sin `credenciales` → identidad global FLITO; con ellas → app de la secretaría (nunca se loguean).
 * → `DriveResolverEnlaceResultadoDto`.
 */
router.post('/conexiones/resolver-enlace', exigirFuncion('drives_secretarias.conexion.gestionar'), drivesProbarLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    const body = validar(resolverEnlaceBodySchema, req.body, res);
    if (!body) return;
    try {
      res.json(await resolverEnlaceLibre(body.url, body.credenciales));
    } catch (err) {
      responderError(err, res, next);
    }
  });

/** `EditarConexionDriveBody` → `DriveConexionDto`. Parcial; el proveedor y el modo no cambian. `audit()`. */
router.patch('/conexiones/:id', exigirFuncion('drives_secretarias.conexion.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const p = validar(paramsConexionSchema, req.params, res);
  if (!p) return;
  const body = validar(editarConexionBodySchema, req.body, res);
  if (!body) return;
  try {
    res.json(await editarConexion(p.id, body, userId(req), req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** Prueba el acceso con la identidad de la conexión (`DriveProbarResultadoDto`); anota `error_acceso` si falla. */
router.post('/conexiones/:id/probar', exigirFuncion('drives_secretarias.conexion.gestionar'), drivesProbarLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    const p = validar(paramsConexionSchema, req.params, res);
    if (!p) return;
    try {
      res.json(await probarConexion(p.id));
    } catch (err) {
      responderError(err, res, next);
    }
  });

/** OneDrive sobre una conexión existente: URL → site/drive/item (`DriveResolverEnlaceResultadoDto`), con la identidad de la conexión. */
router.post('/conexiones/:id/resolver-enlace', exigirFuncion('drives_secretarias.conexion.gestionar'), drivesProbarLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    const p = validar(paramsConexionSchema, req.params, res);
    if (!p) return;
    const body = validar(resolverEnlaceBodySchema, req.body, res);
    if (!body) return;
    try {
      res.json(await resolverEnlaceDeConexion(p.id, body.url));
    } catch (err) {
      responderError(err, res, next);
    }
  });

/** PDF de la carpeta con sus marcas procesado/omitido (`RespuestaArchivosDrive`), paginado. Deja registro PII. */
router.get('/conexiones/:id/archivos', exigirFuncion('drives_secretarias.conexion.listar_archivos'), async (req: Request, res: Response, next: NextFunction) => {
  const p = validar(paramsConexionSchema, req.params, res);
  if (!p) return;
  const q = validar(queryArchivosSchema, req.query, res);
  if (!q) return;
  try {
    res.json(await listarArchivosConexion(p.id, q, req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `RespuestaHistorialDrive`: el ledger, paginado. Deja registro PII. */
router.get('/conexiones/:id/historial', exigirFuncion('drives_secretarias.conexion.ver_historial'), async (req: Request, res: Response, next: NextFunction) => {
  const p = validar(paramsConexionSchema, req.params, res);
  if (!p) return;
  const q = validar(queryHistorialSchema, req.query, res);
  if (!q) return;
  try {
    res.json(await listarHistorial(p.id, q, req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `DriveArchivoDetalleDto`: un archivo del ledger con sus trámites (D11). Deja registro PII. */
router.get('/conexiones/:id/historial/:archivoId', exigirFuncion('drives_secretarias.conexion.ver_historial'), async (req: Request, res: Response, next: NextFunction) => {
  const p = validar(paramsArchivoSchema, req.params, res);
  if (!p) return;
  try {
    res.json(await obtenerDetalleArchivo(p.id, p.archivoId, req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `ProcesarArchivoDriveBody` → `DriveProcesarResultadoDto`. Manual; reproceso permitido. `audit()`. */
router.post('/conexiones/:id/procesar', exigirFuncion('drives_secretarias.conexion.procesar'), drivesProcesarLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    const p = validar(paramsConexionSchema, req.params, res);
    if (!p) return;
    const body = validar(procesarBodySchema, req.body, res);
    if (!body) return;
    try {
      res.json(await procesarArchivoManual(p.id, body, req));
    } catch (err) {
      responderError(err, res, next);
    }
  });

/** `AutomaticoDriveBody` → `DriveConexionDto`. Switch + `hora_fija` (0–23) o `intervalo` (15–1440). `audit()`. */
router.patch('/conexiones/:id/automatico', exigirFuncion('drives_secretarias.conexion.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const p = validar(paramsConexionSchema, req.params, res);
  if (!p) return;
  const body = validar(automaticoBodySchema, req.body, res);
  if (!body) return;
  try {
    res.json(await configurarAutomatico(p.id, body, userId(req), req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** Soft-delete: saca la conexión del catálogo; historial se conserva. `audit()`. */
router.post('/conexiones/:id/desactivar', exigirFuncion('drives_secretarias.conexion.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const p = validar(paramsConexionSchema, req.params, res);
  if (!p) return;
  try {
    res.json(await desactivarConexion(p.id, userId(req), req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** Reactiva una conexión `desactivada`. `audit()`. 409 si la carpeta ya está activa en otra fila. */
router.post('/conexiones/:id/reactivar', exigirFuncion('drives_secretarias.conexion.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const p = validar(paramsConexionSchema, req.params, res);
  if (!p) return;
  try {
    res.json(await reactivarConexion(p.id, userId(req), req));
  } catch (err) {
    responderError(err, res, next);
  }
});

export default router;
