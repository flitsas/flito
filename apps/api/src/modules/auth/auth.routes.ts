import { Router, Request, Response } from 'express';
import { z } from 'zod';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { permisosRoles, users } from '../../db/schema.js';
import { authMiddleware, blacklistToken } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { checkLockout, registerFailed, clearLockout } from './loginLockout.js';
import {
  compuertasDeAcceso, emitirSesion, pendientesDe, sobreDePermisos, transitoCodigoDesdePuente, usuarioPorIdentificador,
} from './auth-sesion.service.js';
import { resumenMfa } from './mfa/mfa.service.js';
import { firmarDesafio } from './mfa/desafio.js';
import desafioRoutes from './auth-desafio.routes.js';
import mfaRoutes from './auth-mfa.routes.js';

const router = Router();

// Hash argon2id de un valor aleatorio descartado, con los parámetros por defecto de `argon2.hash` (los de las
// contraseñas reales). Sin cuenta habilitada se verifica contra él para que el tiempo de respuesta no diga si existe.
const HASH_FICTICIO = '$argon2id$v=19$m=65536,t=3,p=4$YPD1+CZRHyueMkp8iUzVQA$9/HcKPs10nMzPAYh31ofP/RqMVOkSy9BQ37owDIZBSE';

const loginSchema = z.object({
  username: z.string().min(1).max(150),
  password: z.string().min(1),
});

/**
 * Épica #14706 (ADR-0059): el login responde ramificado. Sin MFA y con correo válido → `estado: 'sesion'` (lo de
 * siempre, más el discriminante). Con MFA activo o exigido, o sin correo válido → `estado: 'desafio'` SIN token de
 * sesión; los pasos van por `/api/auth/desafio/*`. Con MFA activo o exigido la contraseña correcta NO limpia el
 * lockout (D4): se limpia solo al emitir la sesión.
 *
 * Bug #15273: `username` es el nombre de usuario o el correo; el lockout se lleva por la cuenta resuelta.
 */
router.post('/login', async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Usuario y contraseña requeridos' });
    return;
  }

  const { username, password } = parsed.data;

  // Los conductores tipean en móvil y los usernames se crearon con mayúsculas mixtas (búsqueda sin distinguir).
  const { user, claveLockout } = await usuarioPorIdentificador(username);

  // VUL-09: lockout distribuido (Redis-backed), antes de verificar la contraseña.
  const lock = await checkLockout(claveLockout);
  if (lock.locked) {
    res.status(429).json({ error: `Cuenta bloqueada. Intente en ${lock.remainingMins} minutos.` });
    return;
  }

  if (!user || !user.active || user.deletedAt) {
    await argon2.verify(HASH_FICTICIO, password);
    await audit(req, { action: 'login_failed', resource: 'auth', detail: `Username: ${username.slice(0, 3)}*** - no encontrado, inactivo o de baja` });
    await registerFailed(claveLockout);
    res.status(401).json({ error: 'Credenciales inválidas' });
    return;
  }

  const valid = await argon2.verify(user.passwordHash, password);
  if (!valid) {
    await audit(req, { action: 'login_failed', resource: 'auth', detail: `Username: ${username.slice(0, 3)}*** - contraseña incorrecta` });
    await registerFailed(claveLockout);
    res.status(401).json({ error: 'Credenciales inválidas' });
    return;
  }

  // Compañía inactiva, proveedor inactivo y bloqueo LAFT (HU #13945, #13958, #14340, VUL-LAFT): tras la contraseña.
  const bloqueo = await compuertasDeAcceso(req, user);
  if (bloqueo) {
    res.status(bloqueo.status).json({ error: bloqueo.error });
    return;
  }

  const mfa = await resumenMfa(user.id);
  const pendiente = pendientesDe(user, mfa);
  // ADR-0059 D4: con MFA activo o exigido, la contraseña buena no reinicia el contador (si no, contraseña + 4 códigos
  // malos + volver a entrar lo reiniciaría sin fin). Sin MFA, el comportamiento de siempre.
  if (mfa.estado !== 'activo' && !mfa.exigido) await clearLockout(claveLockout);

  if (pendiente.length > 0) {
    res.json({ estado: 'desafio', ...(await firmarDesafio(user.id, pendiente)) });
    return;
  }
  res.json(await emitirSesion(req, user));
});

// Pasos del desafío (sin `authMiddleware`: los autentica el desafío; ver la excepción en el archivo) y autogestión.
router.use('/desafio', desafioRoutes);
router.use('/mfa', mfaRoutes);

router.get('/me', authMiddleware, async (req: Request, res: Response) => {
  const [user] = await db.select({
    id: users.id,
    username: users.username,
    name: users.name,
    // HU #13255: `rolNombre` del catálogo (LEFT JOIN: misma consulta). `email` ya NO se pide (HU #13431):
    // Perfil lo lee de `GET /auth/perfil` con su propio permiso; `/me` corre en cada carga de pantalla y
    // no debe arrastrar un dato personal que nadie más usa.
    role: users.role,
    rolNombre: permisosRoles.nombre,
    allowedPages: users.allowedPages,
    companiaId: users.companiaId,
  }).from(users)
    .leftJoin(permisosRoles, eq(permisosRoles.codigo, users.role))
    .where(eq(users.id, req.user!.sub)).limit(1);

  if (!user) {
    res.status(404).json({ error: 'Usuario no encontrado' });
    return;
  }

  // `companiaId` se saca del objeto y NO se devuelve: la web no lo usa —el aislamiento lo aplica el
  // servidor en cada consulta— y publicarlo solo añadiría un identificador interno a una respuesta
  // que ya viaja a un tercero. Lo que sale es el booleano derivado.
  // HU #12088: `transitoCodigo` = 1.er código de la puente (no la columna obsoleta).
  const { companiaId, ...publico } = user;
  const transitoCodigo = await transitoCodigoDesdePuente(req.user!.sub);

  // Devuelve allowedPages "efectivas" para que el frontend filtre UI directamente. Desde la
  // HU #12082 salen del resolutor único (`resolverPermisos`, cacheado 60 s por usuario), el mismo
  // que decide en el servidor: el menú y el 403 no pueden divergir.
  res.json({
    ...publico,
    // Normalizados: un mock o una fila sin el dato no deben dejar la clave fuera del sobre.
    rolNombre: publico.rolNombre ?? null,
    transitoCodigo,
    ...(await sobreDePermisos(req.user!.sub, companiaId)),
  });
});

// HU #13428 (AC3) — «Ver mis datos»: lo que pinta Perfil, del PROPIO usuario (`sub` del token; sin `:id`
// ni PII en la URL). `/me` no se guarda (lo pide el shell de todos); este sí, con `perfil.datos.ver`
// (repartida a todos los roles en la 0237, P-22). Sin ella → 403 con fila en la bitácora de denegados.
router.get('/perfil', authMiddleware, exigirFuncion('perfil.datos.ver'), async (req: Request, res: Response) => {
  const [user] = await db.select({
    name: users.name,
    username: users.username,
    email: users.email,
    rolNombre: permisosRoles.nombre,
  }).from(users)
    .leftJoin(permisosRoles, eq(permisosRoles.codigo, users.role))
    .where(eq(users.id, req.user!.sub)).limit(1);
  if (!user) {
    res.status(404).json({ error: 'Usuario no encontrado' });
    return;
  }
  res.json({ name: user.name, username: user.username, email: user.email ?? null, rolNombre: user.rolNombre ?? null });
});

// VUL-07: Endpoint logout con revocación de token (Redis-backed con fallback in-memory).
router.post('/logout', authMiddleware, async (req: Request, res: Response) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (token) await blacklistToken(token);
  res.json({ ok: true });
});

export default router;
