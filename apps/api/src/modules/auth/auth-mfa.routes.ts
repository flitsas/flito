/**
 * Épica #14706 (ADR-0059 D6) — autogestión del doble factor desde Perfil: `/api/auth/mfa*`.
 *
 * Todas con `authMiddleware`: leer con `perfil.datos.ver`; mutar (vincular, confirmar, rotar, desactivar) con
 * `perfil.mfa.gestionar` (addendum 2026-12-11 de ADR-0059, revoca D7: permiso propio, revocable; la 0350 lo reparte a
 * los roles con Perfil). Sin él, Perfil muestra el estado en solo lectura. El desafío de login (`/auth/login*`) no
 * pasa por aquí ni depende de este permiso. Están en `RUTAS_TRANSVERSALES` (es la cuenta propia: sin
 * `:id`, siempre el `sub` del token): la frontera por enlace las deja pasar y la función las sigue guardando. Las mutaciones llevan `passwordChangeLimiter` y reautenticación:
 *   - vincular: contraseña (una sesión robada no basta para poner un autenticador ajeno);
 *   - rotar y desactivar: contraseña + código (TOTP o respaldo). Rotar deja vigente el secreto actual hasta confirmar.
 * Una contraseña o un código inválido suma al lockout del propio usuario (D4).
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { passwordChangeLimiter } from '../../shared/middleware/rateLimiter.js';
import { audit } from '../../shared/middleware/audit.js';
import { loggerFor } from '../../shared/logger.js';
import { checkLockout, registerFailed } from './loginLockout.js';
import { MfaEncKeyError } from './mfa/mfa-cifrado.js';
import {
  MfaCodigoInvalidoError, MfaExigidoError, MfaInactivoError, MfaSinPendienteError, MfaYaActivoError,
  confirmarVinculacion, desactivar, estadoMfa, iniciarVinculacion, verificarCodigo,
} from './mfa/mfa.service.js';

const router = Router();
const log = loggerFor('auth-mfa');

const passwordSchema = z.string().min(1).max(200);
const codigoSchema = z.string().trim().min(6).max(20);
const vincularSchema = z.object({ password: passwordSchema });
const confirmarSchema = z.object({ codigo: z.string().trim().regex(/^\d{6}$/, 'El código son 6 dígitos') });
const reautenticacionSchema = z.object({ password: passwordSchema, codigo: codigoSchema });

const MSG_PASSWORD = 'Contraseña incorrecta.';
const MSG_CODIGO = 'Código incorrecto o vencido.';

/** Errores de dominio → HTTP. `true` si respondió. */
function responderError(res: Response, e: unknown, operacion: string): boolean {
  if (e instanceof MfaEncKeyError) {
    log.error({ operacion }, 'MFA_ENC_KEY ausente o inválida');
    res.status(503).json({ error: e.message });
    return true;
  }
  if (e instanceof MfaYaActivoError || e instanceof MfaInactivoError || e instanceof MfaExigidoError || e instanceof MfaSinPendienteError) {
    res.status(409).json({ error: e.message });
    return true;
  }
  return false;
}

/**
 * Reautenticación del propio usuario: lockout → contraseña → (si se pide) código del factor vigente, que se consume.
 * Responde el error y devuelve `null` si algo falla.
 */
async function reautenticar(req: Request, res: Response, password: string, codigo?: string): Promise<{ id: number; username: string } | null> {
  const [u] = await db.select({ id: users.id, username: users.username, passwordHash: users.passwordHash })
    .from(users).where(eq(users.id, req.user!.sub)).limit(1);
  if (!u) { res.status(404).json({ error: 'Usuario no encontrado' }); return null; }
  const lock = await checkLockout(u.username);
  if (lock.locked) { res.status(429).json({ error: `Cuenta bloqueada. Intente en ${lock.remainingMins} minutos.` }); return null; }
  if (!(await argon2.verify(u.passwordHash, password))) {
    await registerFailed(u.username);
    await audit(req, { action: 'login_failed', resource: 'auth', resourceId: String(u.id), detail: 'mfa_reautenticacion: contraseña incorrecta' });
    res.status(401).json({ error: MSG_PASSWORD });
    return null;
  }
  if (codigo !== undefined && !(await verificarCodigo(u.id, codigo))) {
    await registerFailed(u.username);
    await audit(req, { action: 'login_failed', resource: 'auth', resourceId: String(u.id), detail: 'mfa_codigo_invalido' });
    res.status(401).json({ error: MSG_CODIGO });
    return null;
  }
  return { id: u.id, username: u.username };
}

// GET /api/auth/mfa — estado del propio doble factor (sin secreto ni códigos).
router.get('/', authMiddleware, exigirFuncion('perfil.datos.ver'), async (req: Request, res: Response) => {
  res.json(await estadoMfa(req.user!.sub));
});

// POST /api/auth/mfa/vincular — { password } → datos para vincular (QR, clave). Con MFA ya activo → 409 (usar rotar).
router.post('/vincular', authMiddleware, passwordChangeLimiter, exigirFuncion('perfil.mfa.gestionar'), async (req: Request, res: Response) => {
  const parsed = vincularSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Contraseña requerida' }); return; }
  const actual = await estadoMfa(req.user!.sub);
  if (actual.estado === 'activo') { res.status(409).json({ error: new MfaYaActivoError().message }); return; }
  const u = await reautenticar(req, res, parsed.data.password);
  if (!u) return;
  try {
    const v = await iniciarVinculacion(u.id, u.username, 'vincular');
    await audit(req, { action: 'update', resource: 'user_mfa', resourceId: String(u.id), detail: 'Vinculación iniciada desde Perfil' });
    res.json(v);
  } catch (e) {
    if (responderError(res, e, 'vincular')) return;
    throw e;
  }
});

// POST /api/auth/mfa/vincular/confirmar — { codigo } del secreto pendiente → activa (o cambia de dispositivo) y
// devuelve los 10 códigos de respaldo, una sola vez.
router.post('/vincular/confirmar', authMiddleware, passwordChangeLimiter, exigirFuncion('perfil.mfa.gestionar'), async (req: Request, res: Response) => {
  const parsed = confirmarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'El código son 6 dígitos' }); return; }
  const userId = req.user!.sub;
  try {
    const codigosRespaldo = await confirmarVinculacion(userId, parsed.data.codigo);
    await audit(req, { action: 'update', resource: 'user_mfa', resourceId: String(userId), detail: 'Doble factor confirmado desde Perfil' });
    res.json({ codigosRespaldo });
  } catch (e) {
    if (e instanceof MfaCodigoInvalidoError) {
      await registerFailed(req.user!.username);
      await audit(req, { action: 'login_failed', resource: 'auth', resourceId: String(userId), detail: 'mfa_codigo_invalido' });
      res.status(401).json({ error: MSG_CODIGO });
      return;
    }
    if (responderError(res, e, 'confirmar')) return;
    throw e;
  }
});

// POST /api/auth/mfa/rotar — { password, codigo } → datos del secreto NUEVO (pendiente). El vigente sigue hasta
// confirmar con `vincular/confirmar`.
router.post('/rotar', authMiddleware, passwordChangeLimiter, exigirFuncion('perfil.mfa.gestionar'), async (req: Request, res: Response) => {
  const parsed = reautenticacionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Contraseña y código requeridos' }); return; }
  const actual = await estadoMfa(req.user!.sub);
  if (actual.estado !== 'activo') { res.status(409).json({ error: new MfaInactivoError().message }); return; }
  try {
    const u = await reautenticar(req, res, parsed.data.password, parsed.data.codigo);
    if (!u) return;
    const v = await iniciarVinculacion(u.id, u.username, 'rotar');
    await audit(req, { action: 'update', resource: 'user_mfa', resourceId: String(u.id), detail: 'Cambio de dispositivo iniciado desde Perfil' });
    res.json(v);
  } catch (e) {
    if (responderError(res, e, 'rotar')) return;
    throw e;
  }
});

// POST /api/auth/mfa/desactivar — { password, codigo } → 204. Con `exigido` por el admin → 409.
router.post('/desactivar', authMiddleware, passwordChangeLimiter, exigirFuncion('perfil.mfa.gestionar'), async (req: Request, res: Response) => {
  const parsed = reautenticacionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Contraseña y código requeridos' }); return; }
  const actual = await estadoMfa(req.user!.sub);
  if (actual.exigido) { res.status(409).json({ error: new MfaExigidoError().message }); return; }
  if (actual.estado !== 'activo') { res.status(409).json({ error: new MfaInactivoError().message }); return; }
  try {
    const u = await reautenticar(req, res, parsed.data.password, parsed.data.codigo);
    if (!u) return;
    await desactivar(u.id);
    await audit(req, { action: 'update', resource: 'user_mfa', resourceId: String(u.id), detail: 'Doble factor desactivado desde Perfil' });
    res.status(204).end();
  } catch (e) {
    if (responderError(res, e, 'desactivar')) return;
    throw e;
  }
});

export default router;
