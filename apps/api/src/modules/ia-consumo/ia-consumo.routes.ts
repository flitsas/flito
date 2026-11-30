// Épica #14548 (ADR-0051) — `/api/ia-consumo`: visor de solo lectura de los registros de consumo de IA.
// Montado en `app.ts` SIN `conAlcance` (cerrado a todo enlace). Cadena por ruta: `exigirFuncion` → limitador → handler
// (`exigirFuncion` va primero: es la guarda que lee `inventario-guardas`).
//   · GET  /catalogos                 · `ia_consumo.registros.ver` (+ `exportacion` y `capacidades`, bloque B)
//   · POST /registros/buscar          · `ia_consumo.registros.ver` (filtros en el cuerpo, AGENTS §14)
//   · GET  /registros/:id             · `ia_consumo.registros.ver` (auditoría de lectura, vía abierta)
//   · POST /registros/:id/contenido   · `ia_consumo.contenido.ver` (bloque B: con motivo; auditoría por la vía cerrada)
//   · POST /registros/exportar        · `ia_consumo.registros.ver` y después `ia_consumo.registros.exportar` (bloque B:
//                                       CSV; auditoría por la vía cerrada antes del primer byte)
// Cache-Control `no-store` en todas las respuestas, también las 401 y las 429. Ninguna ruta admite query string.
// Logs: solo códigos y uuid. Nunca el motivo, el texto ni el valor de un filtro.
import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { IaCatalogos } from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, funcionesConcedidas } from '../../shared/middleware/exigir-funcion.js';
import { frenoConRastro, makeStore, userOrIpKey } from '../../shared/middleware/rateLimiter.js';
import { loggerFor } from '../../shared/logger.js';
import { PiiAccessLogError } from '../../shared/pii-audit.js';
import { IaConsumoError, IaExportDemasiadoGrandeError, MENSAJE_MOTIVO_INVALIDO, MENSAJES_IA } from './ia-consumo.errors.js';
import { buscarIaSchema, contenidoIaSchema, exportarIaSchema, idRegistroSchema, sinQuery } from './ia-consumo.esquemas.js';
import { auditarBusqueda, auditarDetalle, clavesPiiDe } from './ia-consumo.pii.js';
import { buscarRegistros, catalogosVisor, detalleRegistro } from './ia-consumo.service.js';
import { contenidoDeRegistro } from './ia-consumo.contenido.service.js';
import { exportarRegistros } from './ia-consumo.export.service.js';

const log = loggerFor('ia-consumo-visor');

/** Las funciones que `GET /catalogos` sondea para decir qué puede hacer la persona (B-18). */
const FUNCION_VER_CONTENIDO = 'ia_consumo.contenido.ver';
const FUNCION_EXPORTAR = 'ia_consumo.registros.exportar';

/** Consultas del visor (catálogos, búsqueda y detalle): 60 por minuto y usuario, como el listado de comparendos. */
const iaConsultasLimiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('ia-consumo-consultas'),
  message: { error: 'Demasiadas consultas seguidas. Espera un minuto.' },
  store: makeStore('rl:ia-consumo-consultas:'),
  handler: frenoConRastro('ia-consumo-consultas'),
});

/** Contenido de una llamada: 20 por minuto y usuario. Cada lectura deja una fila en `pii_access_log`. */
const iaContenidoLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('ia-consumo-contenido'),
  message: { error: 'Demasiadas consultas seguidas. Espera un minuto.' },
  store: makeStore('rl:ia-consumo-contenido:'),
  handler: frenoConRastro('ia-consumo-contenido'),
});

/** Exportación: 5 por minuto y usuario, como `exportLimiter` de comparendos. Cada una puede llevar el tope entero. */
const iaExportLimiter = rateLimit({
  windowMs: 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('ia-consumo-export'),
  message: { error: 'Demasiadas consultas seguidas. Espera un minuto.' },
  store: makeStore('rl:ia-consumo-export:'),
  handler: frenoConRastro('ia-consumo-export'),
});

const router = Router();

/** `no-store` va antes de la autenticación: las 401 y las 429 también salen sin caché (A-19). */
router.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
router.use(authMiddleware);

/** 400 `datos_invalidos`. Nunca devuelve el valor recibido: el mensaje es genérico. */
function datosInvalidos(res: Response, mensaje: string = MENSAJES_IA.datos_invalidos): void {
  res.status(400).json({ error: mensaje, codigo: 'datos_invalidos' });
}

/**
 * Traduce los errores del visor a HTTP. `PiiAccessLogError` es la vía cerrada (contenido y exportación): sin la
 * auditoría escrita, el dato no sale (503). Cualquier otro error va al manejador general (500).
 */
function responderError(e: unknown, res: Response, next: NextFunction): void {
  if (e instanceof IaExportDemasiadoGrandeError) {
    res.status(e.status).json({ error: e.message, codigo: e.codigo, tope: e.tope });
    return;
  }
  if (e instanceof IaConsumoError) {
    res.status(e.status).json({ error: e.message, codigo: e.codigo });
    return;
  }
  if (e instanceof PiiAccessLogError) {
    // `pii-audit` ya registró el fallo de escritura; aquí solo consta que el visor no entregó nada.
    log.warn({ codigo: 'auditoria_no_disponible' }, 'el visor de IA no entregó el dato: la auditoría no se pudo escribir');
    res.status(503).json({ error: MENSAJES_IA.auditoria_no_disponible, codigo: 'auditoria_no_disponible' });
    return;
  }
  next(e);
}

/** Devuelve `false` (y responde 400) si la URL trae query string: un dato personal en la URL acaba en los logs de acceso. */
function sinParametrosEnUrl(req: Request, res: Response): boolean {
  if (sinQuery.safeParse(req.query).success) return true;
  datosInvalidos(res);
  return false;
}

router.get('/catalogos', exigirFuncion('ia_consumo.registros.ver'), iaConsultasLimiter, async (req: Request, res: Response, next: NextFunction) => {
  if (!sinParametrosEnUrl(req, res)) return;
  try {
    // Sonda, no guarda: preguntar «¿podría?» al pintar la pantalla no registra intentos denegados (B-18).
    const concedidas = await funcionesConcedidas(req, [FUNCION_VER_CONTENIDO, FUNCION_EXPORTAR]);
    const catalogos: IaCatalogos = {
      ...catalogosVisor(),
      capacidades: { verContenido: concedidas.has(FUNCION_VER_CONTENIDO), exportar: concedidas.has(FUNCION_EXPORTAR) },
    };
    res.json(catalogos);
  } catch (e) {
    responderError(e, res, next);
  }
});

router.post('/registros/buscar', exigirFuncion('ia_consumo.registros.ver'), iaConsultasLimiter, async (req: Request, res: Response, next: NextFunction) => {
  if (!sinParametrosEnUrl(req, res)) return;
  const cuerpo = buscarIaSchema.safeParse(req.body);
  if (!cuerpo.success) {
    datosInvalidos(res);
    return;
  }
  try {
    const resultado = await buscarRegistros(cuerpo.data);
    // La auditoría va antes de responder: con o sin filas, una búsqueda que proyecta datos personales queda registrada.
    await auditarBusqueda(req, resultado.items.length, clavesPiiDe(cuerpo.data.filtros));
    res.json(resultado);
  } catch (e) {
    responderError(e, res, next);
  }
});

/**
 * La exportación va antes de `/registros/:id`: sus métodos difieren (POST frente a GET), pero así nadie tiene que
 * comprobarlo para saber que `exportar` no se lee como un id.
 */
router.post('/registros/exportar', exigirFuncion('ia_consumo.registros.ver'), exigirFuncion('ia_consumo.registros.exportar'), iaExportLimiter, async (req: Request, res: Response, next: NextFunction) => {
  if (!sinParametrosEnUrl(req, res)) return;
  const cuerpo = exportarIaSchema.safeParse(req.body);
  if (!cuerpo.success) {
    datosInvalidos(res);
    return;
  }
  try {
    // El servicio ya dejó la auditoría `export` escrita (o lanzó). Las cabeceras de fichero van lo ÚLTIMO: hasta aquí,
    // cualquier error sale como JSON limpio, sin `Content-Disposition` (B-11, B-12).
    const { nombre, contenido } = await exportarRegistros(cuerpo.data, req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    res.send(contenido);
  } catch (e) {
    responderError(e, res, next);
  }
});

router.get('/registros/:id', exigirFuncion('ia_consumo.registros.ver'), iaConsultasLimiter, async (req: Request, res: Response, next: NextFunction) => {
  if (!sinParametrosEnUrl(req, res)) return;
  const id = idRegistroSchema.safeParse(req.params.id);
  if (!id.success) {
    datosInvalidos(res);
    return;
  }
  try {
    const registro = await detalleRegistro(id.data);
    // Solo se audita lo que se devuelve: un 404 no proyecta datos del titular.
    await auditarDetalle(req, id.data, registro.metadatos !== null);
    res.json(registro);
  } catch (e) {
    responderError(e, res, next);
  }
});

router.post('/registros/:id/contenido', exigirFuncion('ia_consumo.contenido.ver'), iaContenidoLimiter, async (req: Request, res: Response, next: NextFunction) => {
  if (!sinParametrosEnUrl(req, res)) return;
  const id = idRegistroSchema.safeParse(req.params.id);
  if (!id.success) {
    datosInvalidos(res);
    return;
  }
  const cuerpo = contenidoIaSchema.safeParse(req.body);
  if (!cuerpo.success) {
    // Un motivo que no cumple la regla recibe el mensaje que la dice; una clave de más o un cuerpo que no es un objeto,
    // el genérico. Ninguno repite lo que se escribió.
    const delMotivo = cuerpo.error.issues.some((issue) => issue.path[0] === 'motivo');
    datosInvalidos(res, delMotivo ? MENSAJE_MOTIVO_INVALIDO : MENSAJES_IA.datos_invalidos);
    return;
  }
  try {
    res.json(await contenidoDeRegistro(id.data, cuerpo.data.motivo, req));
  } catch (e) {
    responderError(e, res, next);
  }
});

export default router;
