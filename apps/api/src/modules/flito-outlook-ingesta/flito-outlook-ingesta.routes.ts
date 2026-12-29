// FLITO «Comprobantes desde Outlook» — conexión OAuth del buzón y remitentes permitidos (Épica #15147, ADR-0066, PR 1).
// Montado en `/api/flito/outlook` SIN `conAlcance`: cerrado a todo enlace. Diseño: docs/diseno/epica-15147-ingesta-outlook-comprobantes.md.
//
// RN-OUT-A · Toda ruta exige sesión (`authMiddleware`) y su operación (`exigirFuncion`, ítem `pagina.flito_comprobantes_outlook`,
//   0379, solo `admin` por defecto), con DOS EXCEPCIONES PÚBLICAS EXPLÍCITAS, ambas navegaciones del navegador sin JWT, antes
//   del `authMiddleware`, con freno por IP y que solo redirigen (nunca JSON ni detalle):
//   - `POST /oauth/arrancar` (formulario desde la SPA, en el host del `redirect_uri`): exige `Origin` de `PUBLIC_URL` y el
//     boleto que dio `POST /oauth/iniciar`; pone la cookie del nonce y redirige a Entra.
//   - `GET /oauth/callback`: exige el `state` (Redis, 10 min, un solo uso, atado al usuario) Y la cookie de ese navegador.
//     Redirige a la SPA (`?conectado=1` o `?error=<código corto>`).
// RN-OUT-B · El token jamás sale del API: ninguna respuesta lo lleva y ningún log lo registra. Buzón y remitentes (cuasi-PII)
//   viajan en el cuerpo; nada en la URL salvo el id opaco de la conexión.
// RN-OUT-C · Respuestas `Cache-Control: no-store`. Los cuerpos no se loguean.
//
// RN-OUT-D · `GET`/`PUT /config` (función `outlook_ingesta.config.configurar`): la configuración GLOBAL (id de aplicación, tenant e
//   interruptor de la ingesta). `PUT` con Zod `.strict()`: ninguna clave de secreto entra. `GET /conexion` (con `ver`) trae solo
//   booleanos (`entorno`), nunca el id ni el tenant.
//
// Errores: 400 (cuerpo, query o params; remitentes con `indices`) · 403 (sin la operación) · 404 `CONEXION_NO_ENCONTRADA` ·
// 503 `no_disponible` (falta configuración del ambiente o Redis). La lógica vive en `flito-outlook-ingesta.service.ts`.
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import type { z } from 'zod';
import { env } from '../../config/env.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { outlookCallbackLimiter, outlookIniciarLimiter } from '../../shared/middleware/rateLimiter.js';
import type {
  ConfigGlobalOutlookDto, ErrorCallbackOutlook, RespuestaConexionOutlook, RespuestaHistorialOutlook,
  RespuestaIniciarOauthOutlook, RespuestaRemitentesOutlook,
} from '@operaciones/shared-types';
import { OutlookEncKeyError } from './flito-outlook-ingesta.cifrado.js';
import {
  OutlookConexionNoEncontradaError, OutlookNoConfiguradoError, OutlookNoDisponibleError, OutlookRemitenteInvalidoError,
  OutlookStateInvalidoError,
} from './flito-outlook-ingesta.errors.js';
import { estadoEntorno, guardarConfigGlobal, obtenerConfigGlobal } from './flito-outlook-ingesta.config.js';
import {
  editarConexionBodySchema, guardarConfigBodySchema, guardarRemitentesBodySchema, paramsConexionSchema,
  queryAdminConexionesSchema, cuerpoArrancarSchema, queryCallbackSchema, queryHistorialSchema,
} from './flito-outlook-ingesta.esquemas.js';
import {
  arrancarNavegador, desconectarPropia, editarConexionPropia, guardarRemitentesAjenos, guardarRemitentesPropios, iniciarConexion,
  listarConexionesAdmin, listarHistorialPropio, listarRemitentesPropios, obtenerConexionPropia, procesarCallback,
} from './flito-outlook-ingesta.service.js';
import {
  cabeceraBorrarCookieNonce, cabeceraCookieNonce, leerCookieNonce, origenDeLaWeb,
} from './flito-outlook-ingesta.oauth.js';

const router = Router();

/** Página de la SPA a la que vuelve el navegador tras el callback (el origen de la SPA es `PUBLIC_URL`, no el del API). */
const RUTA_SPA = '/flito/comprobantes/outlook';
const destinoSpa = (query: string): string => `${env.PUBLIC_URL.replace(/\/+$/, '')}${RUTA_SPA}?${query}`;

router.use((_req: Request, res: Response, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// ── EXCEPCIONES PÚBLICAS EXPLÍCITAS (RN-OUT-A): sin JWT. ────────────────────────────────────────────────────────────
router.post('/oauth/arrancar', outlookCallbackLimiter, express.urlencoded({ extended: false, limit: '1kb' }), async (req: Request, res: Response) => {
  const body = cuerpoArrancarSchema.safeParse(req.body);
  const resultado = body.success && origenDeLaWeb(req.headers.origin)
    ? await arrancarNavegador(body.data.boleto)
    : { ok: false as const, codigo: 'state_invalido' as ErrorCallbackOutlook };
  if (!resultado.ok) {
    res.redirect(303, destinoSpa(`error=${resultado.codigo}`));
    return;
  }
  res.setHeader('Set-Cookie', cabeceraCookieNonce(resultado.nonce));
  res.redirect(303, resultado.urlEntra);
});

router.get('/oauth/callback', outlookCallbackLimiter, async (req: Request, res: Response) => {
  const q = queryCallbackSchema.safeParse(req.query);
  const resultado = q.success
    ? await procesarCallback(q.data, leerCookieNonce(req.headers.cookie))
    : { ok: false as const, codigo: 'state_invalido' as ErrorCallbackOutlook };
  res.setHeader('Set-Cookie', cabeceraBorrarCookieNonce());
  res.redirect(302, destinoSpa(resultado.ok ? 'conectado=1' : `error=${resultado.codigo}`));
});

router.use(authMiddleware);

/** Traduce los errores de dominio; el resto va al manejador global (500 sin el mensaje interno). */
function responderError(err: unknown, res: Response, next: NextFunction): void {
  if (res.headersSent) { next(err); return; }
  if (err instanceof OutlookConexionNoEncontradaError) { res.status(404).json({ error: 'CONEXION_NO_ENCONTRADA' }); return; }
  if (err instanceof OutlookRemitenteInvalidoError) {
    res.status(400).json({ error: err.message, motivo: 'REMITENTE_INVALIDO', indices: err.indices });
    return;
  }
  if (err instanceof OutlookStateInvalidoError) { res.status(400).json({ error: err.message, motivo: 'STATE_INVALIDO' }); return; }
  if (err instanceof OutlookNoConfiguradoError || err instanceof OutlookEncKeyError || err instanceof OutlookNoDisponibleError) {
    res.status(503).json({ error: err.message, motivo: 'no_disponible' });
    return;
  }
  next(err);
}

/** Valida con Zod; responde 400 y devuelve `undefined` si algo no cuadra. */
function validar<T extends z.ZodTypeAny>(esquema: T, valor: unknown, res: Response): z.infer<T> | undefined {
  const r = esquema.safeParse(valor ?? {});
  if (!r.success) {
    res.status(400).json({ error: 'Datos inválidos.' });
    return undefined;
  }
  return r.data;
}

const userId = (req: Request): number => Number(req.user!.sub);

/** `RespuestaConexionOutlook`: la conexión propia (o `null`) y `entorno` (booleanos de la configuración global, sin valores). */
router.get('/conexion', exigirFuncion('outlook_ingesta.conexion.ver'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const [conexion, entorno] = await Promise.all([obtenerConexionPropia(userId(req)), estadoEntorno()]);
    const cuerpo: RespuestaConexionOutlook = { conexion, entorno };
    res.json(cuerpo);
  } catch (err) {
    responderError(err, res, next);
  }
});

/** → `RespuestaIniciarOauthOutlook` (`{ url, boleto }`). 503 si falta configuración o Redis. */
router.post('/oauth/iniciar', exigirFuncion('outlook_ingesta.conexion.conectar'), outlookIniciarLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cuerpo: RespuestaIniciarOauthOutlook = await iniciarConexion(userId(req));
    res.json(cuerpo);
  } catch (err) {
    responderError(err, res, next);
  }
});

/** Borra los tokens y deja la conexión `desconectada` → 204. Idempotente. `audit()`. */
router.post('/desconectar', exigirFuncion('outlook_ingesta.conexion.desconectar'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    await desconectarPropia(userId(req), req);
    res.status(204).end();
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `EditarConexionOutlookBody` → `ConexionOutlookDto`. Frecuencia en [5, 1440] minutos. `audit()`. */
router.patch('/conexion', exigirFuncion('outlook_ingesta.conexion.editar_propia'), async (req: Request, res: Response, next: NextFunction) => {
  const body = validar(editarConexionBodySchema, req.body, res);
  if (!body) return;
  try {
    res.json(await editarConexionPropia(userId(req), body, req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `RespuestaRemitentesOutlook`: los remitentes de la conexión propia. */
router.get('/remitentes', exigirFuncion('outlook_ingesta.conexion.ver'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cuerpo: RespuestaRemitentesOutlook = { remitentes: await listarRemitentesPropios(userId(req)) };
    res.json(cuerpo);
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `GuardarRemitentesOutlookBody` → `RespuestaRemitentesOutlook`. Reemplaza la lista; idempotente. `audit()`. */
router.put('/remitentes', exigirFuncion('outlook_ingesta.conexion.editar_propia'), async (req: Request, res: Response, next: NextFunction) => {
  const body = validar(guardarRemitentesBodySchema, req.body, res);
  if (!body) return;
  try {
    const cuerpo: RespuestaRemitentesOutlook = { remitentes: await guardarRemitentesPropios(userId(req), body.patrones, req) };
    res.json(cuerpo);
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `?limite=&desde=` → `RespuestaHistorialOutlook`. Una fila por correo; PII en cuerpo → `pii_access_log`. */
router.get('/historial', exigirFuncion('outlook_ingesta.conexion.ver'), async (req: Request, res: Response, next: NextFunction) => {
  const q = validar(queryHistorialSchema, req.query, res);
  if (!q) return;
  try {
    const cuerpo: RespuestaHistorialOutlook = await listarHistorialPropio(userId(req), q.limite, q.desde, req);
    res.json(cuerpo);
  } catch (err) {
    responderError(err, res, next);
  }
});

/** → `ConfigGlobalOutlookDto`: el id y el tenant en claro, solo para quien configura. Nunca secreto, redirect ni llave. */
router.get('/config', exigirFuncion('outlook_ingesta.config.configurar'), async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const cuerpo: ConfigGlobalOutlookDto = await obtenerConfigGlobal();
    res.json(cuerpo);
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `GuardarConfigOutlookBody` (`.strict()`) → `ConfigGlobalOutlookDto`. Reemplaza la configuración; idempotente. `audit()`. */
router.put('/config', exigirFuncion('outlook_ingesta.config.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const body = validar(guardarConfigBodySchema, req.body, res);
  if (!body) return;
  try {
    const cuerpo: ConfigGlobalOutlookDto = await guardarConfigGlobal(body, userId(req), req);
    res.json(cuerpo);
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `?limite=&desde=` → `RespuestaAdminConexionesOutlook`. Sin tokens; deja registro en `pii_access_log`. */
router.get('/admin/conexiones', exigirFuncion('outlook_ingesta.conexion.editar_ajena'), async (req: Request, res: Response, next: NextFunction) => {
  const q = validar(queryAdminConexionesSchema, req.query, res);
  if (!q) return;
  try {
    res.json(await listarConexionesAdmin(q.limite, q.desde, req));
  } catch (err) {
    responderError(err, res, next);
  }
});

/** `GuardarRemitentesOutlookBody` → `RespuestaRemitentesOutlook` de OTRA conexión. 404 si no existe. `audit()`. */
router.put('/admin/conexiones/:id/remitentes', exigirFuncion('outlook_ingesta.conexion.editar_ajena'), async (req: Request, res: Response, next: NextFunction) => {
  const params = validar(paramsConexionSchema, req.params, res);
  if (!params) return;
  const body = validar(guardarRemitentesBodySchema, req.body, res);
  if (!body) return;
  try {
    const cuerpo: RespuestaRemitentesOutlook = { remitentes: await guardarRemitentesAjenos(params.id, body.patrones, userId(req), req) };
    res.json(cuerpo);
  } catch (err) {
    responderError(err, res, next);
  }
});

export default router;
