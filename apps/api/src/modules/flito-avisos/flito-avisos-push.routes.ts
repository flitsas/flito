// FLITO avisos — web push (HTTP). Épica #15021 (ADR-0062 (f) W1, diseño §7.5). Montado en `/api/flito/avisos/push`,
// ANTES del router general de `/api/flito/avisos` (así el `authMiddleware` de aquel no corre también para estas rutas).
//
// PERSONAL, como la campana: `authMiddleware` en todo el router y SIN función ni `requireRole` (cada usuario gestiona
// solo SUS suscripciones; el `usuario_id` sale del token). Las tres rutas están en `RUTAS_TRANSVERSALES`: el mensajero
// de un proveedor tiene enlace y también debe poder suscribirse.
//
//   GET  /clave-publica       → `ClavePublicaPushRespuesta` (`clave: null` = push apagado en el ambiente). `no-store`.
//   POST /suscripciones       → `pushLimiter`; body `SuscripcionPushCuerpo` → 201 `{ ok: true }`. 400 si el cuerpo es
//                               inválido o el endpoint no es https con host de un servicio de push (anti-SSRF, RN-PU2).
//   POST /suscripciones/baja  → body `{ endpoint }` → 200 `{ ok: true }`, exista o no (RN-PU4). Solo las propias.
//
// El endpoint es una CAPACIDAD (RN-PU5): va solo en el body, nunca en el path ni en la query, y no se loguea ni se
// audita (la auditoría dice qué pasó, sin el endpoint).
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  MAX_LARGO_ENDPOINT_PUSH, PLATAFORMAS_PUSH,
  type BajaPushRespuesta, type ClavePublicaPushRespuesta, type SuscripcionPushRespuesta,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { audit } from '../../shared/middleware/audit.js';
import { pushLimiter } from './flito-avisos.limitadores.js';
import {
  clavePublicaPush, darDeBajaPush, EndpointPushNoPermitidoError, suscribirPush,
} from './flito-avisos-push.service.js';

const router = Router();
router.use(authMiddleware);

router.get('/clave-publica', (_req: Request, res: Response) => {
  const cuerpo: ClavePublicaPushRespuesta = { clave: clavePublicaPush() };
  res.set('Cache-Control', 'no-store');
  res.json(cuerpo);
});

/** Claves de `PushSubscription` en base64url (con o sin relleno). */
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

const suscripcionSchema = z.object({
  endpoint: z.string().min(1).max(MAX_LARGO_ENDPOINT_PUSH),
  keys: z.object({
    p256dh: z.string().min(1).max(200).regex(BASE64URL),
    auth: z.string().min(1).max(100).regex(BASE64URL),
  }).strict(),
  plataforma: z.enum(PLATAFORMAS_PUSH).optional(),
  // Lo trae `PushSubscription.toJSON()`; se acepta y se ignora.
  expirationTime: z.number().nullable().optional(),
}).strict();

router.post('/suscripciones', pushLimiter, async (req: Request, res: Response) => {
  const parsed = suscripcionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Suscripción de notificaciones inválida.' });
    return;
  }
  const { endpoint, keys, plataforma } = parsed.data;
  try {
    await suscribirPush(req.user!.sub, { endpoint, keys, plataforma });
  } catch (e) {
    if (e instanceof EndpointPushNoPermitidoError) {
      res.status(400).json({ error: e.message, code: 'ENDPOINT_PUSH_NO_PERMITIDO' });
      return;
    }
    throw e;
  }
  await audit(req, { action: 'create', resource: 'flito_push_suscripcion', detail: 'suscripción de web push registrada' });
  const cuerpo: SuscripcionPushRespuesta = { ok: true };
  res.status(201).json(cuerpo);
});

const bajaSchema = z.object({ endpoint: z.string().min(1).max(MAX_LARGO_ENDPOINT_PUSH) }).strict();

router.post('/suscripciones/baja', async (req: Request, res: Response) => {
  const parsed = bajaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Baja de notificaciones inválida.' });
    return;
  }
  const borradas = await darDeBajaPush(req.user!.sub, parsed.data.endpoint);
  if (borradas > 0) {
    await audit(req, { action: 'delete', resource: 'flito_push_suscripcion', detail: `bajas de web push: ${borradas}` });
  }
  const cuerpo: BajaPushRespuesta = { ok: true };
  res.json(cuerpo);
});

export default router;
