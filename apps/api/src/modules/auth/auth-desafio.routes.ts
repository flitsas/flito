/**
 * Épica #14706 (ADR-0059 D3/D4) — pasos del desafío de login: `/api/auth/desafio/*`.
 *
 * ── EXCEPCIÓN EXPLÍCITA A LA REGLA 4 DE AGENTS.md ───────────────────────────────────────────────────────────────
 * Estas rutas NO llevan `authMiddleware`: quien llega aquí todavía no tiene sesión. Las autentica el DESAFÍO (JWT
 * firmado con una llave HKDF distinta de `JWT_SECRET`, `typ`/`aud` propios, TTL corto y de un solo uso), emitido por
 * `POST /api/auth/login` solo tras una contraseña válida. Frenos: `desafioLimiter` (montado en `app.ts`, IP + usuario)
 * y el lockout por cuenta (`loginLockout.ts`), al que suma cada código inválido.
 *
 * Cada paso: verifica el desafío → recarga al usuario (pudo desactivarse) → lockout → su acción → consume el desafío →
 * vuelve a pasar las compuertas → responde otro desafío con lo que falte, o la sesión.
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { PendienteDesafio } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import { loggerFor } from '../../shared/logger.js';
import { checkLockout, registerFailed } from './loginLockout.js';
import {
  compuertasDeAcceso, correoValido, emitirSesion, usuarioHabilitado, usuarioPorId, type UsuarioLogin,
} from './auth-sesion.service.js';
import { DesafioInvalidoError, consumirDesafio, firmarDesafio, verificarDesafio, type DesafioVerificado } from './mfa/desafio.js';
import { MfaEncKeyError } from './mfa/mfa-cifrado.js';
import {
  MfaCodigoInvalidoError, MfaSinPendienteError, MfaYaActivoError, confirmarVinculacion, iniciarVinculacion, verificarCodigo,
} from './mfa/mfa.service.js';

const router = Router();
const log = loggerFor('auth-desafio');

const MSG_CODIGO = 'Código incorrecto o vencido.';
const MSG_PASO = 'Este paso no corresponde al inicio de sesión en curso.';
const desafioSchema = z.string().min(20).max(4096);
const codigoSchema = z.string().trim().min(6).max(20);

const verificarSchema = z.object({ desafio: desafioSchema, codigo: codigoSchema });
const vincularSchema = z.object({ desafio: desafioSchema });
const correoSchema = z.object({ desafio: desafioSchema, email: z.string().trim().email('Correo con formato inválido').max(150) });

interface Contexto { d: DesafioVerificado; user: UsuarioLogin }

/**
 * Verifica el desafío, que el paso le corresponda y que el usuario siga habilitado y sin bloqueo. Responde el error
 * y devuelve `null` si algo falla.
 */
async function abrir(req: Request, res: Response, desafio: string, paso: PendienteDesafio): Promise<Contexto | null> {
  let d: DesafioVerificado;
  try {
    d = await verificarDesafio(desafio);
  } catch (e) {
    if (e instanceof DesafioInvalidoError) { res.status(401).json({ error: e.message }); return null; }
    throw e;
  }
  const user = await usuarioPorId(d.userId);
  if (!usuarioHabilitado(user)) {
    await audit(req, { action: 'login_failed', resource: 'auth', resourceId: String(d.userId), detail: 'desafio: usuario inactivo o de baja' });
    res.status(401).json({ error: 'Credenciales inválidas' });
    return null;
  }
  const lock = await checkLockout(user.username);
  if (lock.locked) {
    res.status(429).json({ error: `Cuenta bloqueada. Intente en ${lock.remainingMins} minutos.` });
    return null;
  }
  if (d.pendiente[0] !== paso) {
    res.status(409).json({ error: MSG_PASO });
    return null;
  }
  return { d, user };
}

/** Código malo: suma al lockout de la cuenta (D4) y deja rastro sin el código. */
async function codigoInvalido(req: Request, res: Response, user: UsuarioLogin): Promise<void> {
  await registerFailed(user.username);
  await audit(req, { action: 'login_failed', resource: 'auth', resourceId: String(user.id), detail: 'mfa_codigo_invalido' });
  res.status(401).json({ error: MSG_CODIGO });
}

/**
 * Tras un paso exitoso: el desafío no vale más; vuelven a correr las compuertas (el usuario pudo cambiar) y, si aún
 * falta el correo, se emite un desafío nuevo; si no, la sesión.
 */
async function continuar(req: Request, res: Response, ctx: Contexto, conMfa: boolean, extra: Record<string, unknown> = {}): Promise<void> {
  await consumirDesafio(ctx.d.token);
  const user = await usuarioPorId(ctx.user.id);
  if (!usuarioHabilitado(user)) {
    res.status(401).json({ error: 'Credenciales inválidas' });
    return;
  }
  const bloqueo = await compuertasDeAcceso(req, user);
  if (bloqueo) {
    res.status(bloqueo.status).json({ error: bloqueo.error });
    return;
  }
  if (!correoValido(user.email)) {
    res.json({ estado: 'desafio', ...(await firmarDesafio(user.id, ['correo'])), ...extra });
    return;
  }
  res.json({ ...(await emitirSesion(req, user, conMfa)), ...extra });
}

function sinLlave(res: Response, e: unknown): boolean {
  if (!(e instanceof MfaEncKeyError)) return false;
  log.error({ operacion: 'desafio' }, 'MFA_ENC_KEY ausente o inválida');
  res.status(503).json({ error: e.message });
  return true;
}

// POST /api/auth/desafio/verificar — código TOTP o de respaldo del factor vigente.
router.post('/verificar', async (req: Request, res: Response) => {
  const parsed = verificarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Desafío y código requeridos' }); return; }
  const ctx = await abrir(req, res, parsed.data.desafio, 'mfa');
  if (!ctx) return;
  let r;
  try {
    r = await verificarCodigo(ctx.user.id, parsed.data.codigo);
  } catch (e) {
    if (sinLlave(res, e)) return;
    throw e;
  }
  if (!r) { await codigoInvalido(req, res, ctx.user); return; }
  if (r.tipo === 'respaldo') {
    await audit(req, { action: 'update', resource: 'user_mfa', resourceId: String(ctx.user.id), detail: 'Código de respaldo usado en el inicio de sesión' });
  }
  await continuar(req, res, ctx, true, r.tipo === 'respaldo' ? { avisoMfa: { codigosRespaldoRestantes: r.restantes } } : {});
});

// POST /api/auth/desafio/vincular — el admin exige el doble factor y el usuario aún no lo tiene: datos para vincular.
// No consume el desafío (lo necesita `vincular/confirmar`); llamarlo otra vez reemplaza el secreto pendiente.
router.post('/vincular', async (req: Request, res: Response) => {
  const parsed = vincularSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Desafío requerido' }); return; }
  const ctx = await abrir(req, res, parsed.data.desafio, 'mfa_vincular');
  if (!ctx) return;
  try {
    const vinculacion = await iniciarVinculacion(ctx.user.id, ctx.user.username, 'vincular');
    await audit(req, { action: 'update', resource: 'user_mfa', resourceId: String(ctx.user.id), detail: 'Vinculación iniciada en el inicio de sesión' });
    res.json(vinculacion);
  } catch (e) {
    if (sinLlave(res, e)) return;
    if (e instanceof MfaYaActivoError) { res.status(409).json({ error: e.message }); return; }
    throw e;
  }
});

// POST /api/auth/desafio/vincular/confirmar — primer código de la app recién vinculada: activa y emite los respaldos.
router.post('/vincular/confirmar', async (req: Request, res: Response) => {
  const parsed = verificarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Desafío y código requeridos' }); return; }
  const ctx = await abrir(req, res, parsed.data.desafio, 'mfa_vincular');
  if (!ctx) return;
  let codigosRespaldo: string[];
  try {
    codigosRespaldo = await confirmarVinculacion(ctx.user.id, parsed.data.codigo);
  } catch (e) {
    if (sinLlave(res, e)) return;
    if (e instanceof MfaCodigoInvalidoError) { await codigoInvalido(req, res, ctx.user); return; }
    if (e instanceof MfaSinPendienteError) { res.status(409).json({ error: e.message }); return; }
    throw e;
  }
  await audit(req, { action: 'update', resource: 'user_mfa', resourceId: String(ctx.user.id), detail: 'Doble factor activado en el inicio de sesión' });
  await continuar(req, res, ctx, true, { codigosRespaldo });
});

// POST /api/auth/desafio/correo — completar el correo obligatorio (D8). Único sin distinguir mayúsculas, incluidas
// las bajas (misma regla del alta), sin contar al propio usuario.
router.post('/correo', async (req: Request, res: Response) => {
  const parsed = correoSchema.safeParse(req.body);
  if (!parsed.success) {
    const sinFormato = parsed.error.issues.some((i) => i.path[0] === 'email');
    res.status(400).json({ error: sinFormato ? 'Ingresa un correo válido.' : 'Desafío requerido' });
    return;
  }
  const ctx = await abrir(req, res, parsed.data.desafio, 'correo');
  if (!ctx) return;
  const email = parsed.data.email;
  const [otro] = await db.select({ id: users.id }).from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, ne(users.id, ctx.user.id))).limit(1);
  if (otro) {
    res.status(409).json({ error: 'Ese correo ya está registrado en otro usuario. Usa otro o comunícate con el administrador.' });
    return;
  }
  await db.update(users).set({ email }).where(eq(users.id, ctx.user.id));
  await audit(req, { action: 'update', resource: 'user', resourceId: String(ctx.user.id), detail: 'Correo completado en el inicio de sesión' });
  await continuar(req, res, ctx, false);
});

export default router;
