/**
 * Épica #14706 (ADR-0059) — lo que comparten el login (`auth.routes.ts`) y los pasos del desafío
 * (`auth-desafio.routes.ts`): cargar al usuario, las compuertas de acceso, los pendientes y la emisión de la sesión.
 *
 * Extraído tal cual de `auth.routes.ts` (comportamiento sin cambios) para que la sesión se emita en un solo sitio: tras
 * la contraseña si no queda nada pendiente, o tras el último paso del desafío.
 */
import type { Request } from 'express';
import { z } from 'zod';
import { SignJWT } from 'jose';
import { and, asc, eq, getTableColumns, isNull, sql, type SQL } from 'drizzle-orm';
import type { MfaResumenUsuario, PendienteDesafio, RespuestaSesion } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoGestorOrganismos, permisosRoles, users } from '../../db/schema.js';
import { env } from '../../config/env.js';
import { audit } from '../../shared/middleware/audit.js';
import { funcionesDePermisos, paginasEfectivasDeUsuario, resolverPermisos, type PermisosResueltos } from '../../shared/permisos-efectivos.js';
import { clearLockout } from './loginLockout.js';
import { isUserLaftBlocked } from '../laft/employees/auth-block.service.js';
import { laftAudit } from '../laft/audit.service.js';
import { companiaInactiva } from '../clients/clients.service.js';
import { canalSinTramiteAbiertoPara } from '../clients/cliente-operable.js';
import { proveedorInactivo } from '../flito-parametrizacion/flito-proveedores-estado.service.js';

const secret = new TextEncoder().encode(env.JWT_SECRET);

/**
 * HU #12088: `transitoCodigo` del JWT/me = 1.er código ordenado de la puente
 * (`flito_gestor_organismos`). Compat con bandeja de trámites (un solo código).
 */
export async function transitoCodigoDesdePuente(userId: number): Promise<string | null> {
  const [row] = await db
    .select({ c: flitoGestorOrganismos.organismoCodigo })
    .from(flitoGestorOrganismos)
    .where(eq(flitoGestorOrganismos.userId, userId))
    .orderBy(asc(flitoGestorOrganismos.organismoCodigo))
    .limit(1);
  return row?.c ?? null;
}

/**
 * ¿Este usuario puede radicar una solicitud de SOAT sin trámite? (Feature #11912, HU #11914)
 *
 * **Es una CAPACIDAD DE INTERFAZ, no una frontera.** Sirve para que la pantalla no pinte un botón
 * que va a fallar y para la tarjeta del AC5; quien decide de verdad son los dos endpoints del canal,
 * que vuelven a leer el flag en cada petición y responden 403 — y así un `/me` viejo en una pestaña
 * abierta no concede nada.
 *
 * Se calcula en el servidor y no se deriva en la web de `role === 'cliente'`, porque el flag es de la
 * COMPAÑÍA y el navegador no la conoce. Viaja en `/me` y en el sobre de `POST /login` por lo mismo que
 * `allowedPages`: la SPA usa ese sobre hasta el reload, y un flag ausente pinta el canal apagado
 * (Bug #11937). `companiaId` no sale en ninguna de las dos respuestas.
 *
 * HU #13425: se decide por la FUNCIÓN `soat.solicitud.crear` del conjunto efectivo (la misma foto
 * que guarda los endpoints del canal), por el ENLACE `compania` del rol (HU #12875: el tipo
 * interno/externo se retiró; una regla por enlace) y por la compañía enlazada y su canal — nunca por el nombre del rol.
 * HU #13967: el canal está abierto si la compañía tiene proveedor de SOAT sin trámite elegido
 * (`canalSinTramiteAbierto`); el interruptor `clients.soat_sin_tramite` se retiró. Si falta algo, `false` sin consultar `clients`:
 * el JOIN solo lo paga quien puede radicar. HU #12874: sin enlace (`ninguno`) basta con que exista una
 * compañía con el canal, porque la escoge en el formulario.
 */
async function puedeSolicitarSoat(p: PermisosResueltos, companiaId: number | null): Promise<boolean> {
  if (!p.ok || !p.funciones.has('soat.solicitud.crear')) return false;
  // HU #13967: la consulta del canal vive en `canalSinTramiteAbiertoPara` (misma lógica, testeable contra
  // PostgreSQL en `db/soat-canal-por-proveedor.test.ts`).
  return canalSinTramiteAbiertoPara(p.tipoEnlace, companiaId);
}

/**
 * HU #13425 — Lo que la sesión sabe de los permisos del usuario, de UNA lectura del resolutor
 * (cacheado 60 s): páginas, funciones efectivas (códigos, ordenados) y el indicador del canal SOAT.
 * Con el resolutor en `ok:false` todo sale vacío/`false` (falla cerrado; el servidor decide igual).
 */
export async function sobreDePermisos(userId: number, companiaId: number | null) {
  const p = await resolverPermisos(userId);
  return {
    allowedPages: await paginasEfectivasDeUsuario(userId),
    // ADR-0040 §3: con enlace `proveedor`, sin las funciones de un servicio que su proveedor no presta.
    funciones: p.ok ? funcionesDePermisos(p) : [],
    puedeSolicitarSoat: await puedeSolicitarSoat(p, companiaId),
  };
}

// Username case-insensitive: 'edison' debe matchear 'Edison'/'EDISON'/etc.
// HU #13255 (D1): `rolNombre` = `permisos_roles.nombre` en la MISMA consulta (LEFT JOIN, sin una
// lectura de más por login); `null` si el rol no tiene fila en el catálogo.
function cargarUsuarios(donde: SQL, limite: number) {
  return db.select({ ...getTableColumns(users), rolNombre: permisosRoles.nombre })
    .from(users)
    .leftJoin(permisosRoles, eq(permisosRoles.codigo, users.role))
    .where(donde).limit(limite);
}

async function cargarUsuario(donde: SQL) {
  const [user] = await cargarUsuarios(donde, 1);
  return user;
}

export type UsuarioLogin = NonNullable<Awaited<ReturnType<typeof cargarUsuario>>>;

export function usuarioPorUsername(username: string) {
  return cargarUsuario(sql`lower(${users.username}) = lower(${username})`);
}

export interface IdentificadorResuelto {
  /** La cuenta a la que apunta lo tecleado; `undefined` si no hay ninguna o el correo es de varias. */
  user: UsuarioLogin | undefined;
  /**
   * Con qué se lleva el lockout (Bug #15273): el `username` de la cuenta, para que entrar por usuario o por correo
   * sume al mismo contador; sin cuenta, lo tecleado.
   */
  claveLockout: string;
}

/**
 * Bug #15273: el campo `username` del login admite nombre de usuario o correo. Con `@` se busca primero por correo
 * entre las cuentas habilitadas; como `users.email` no es único (ADR-0059 D8), si es de más de una no se elige
 * ninguna. Sin coincidencia por correo se busca por username (cuentas históricas con `@`).
 */
export async function usuarioPorIdentificador(identificador: string): Promise<IdentificadorResuelto> {
  if (!identificador.includes('@')) {
    const user = await usuarioPorUsername(identificador);
    return { user, claveLockout: user?.username ?? identificador };
  }
  // Los teclados móviles dejan espacios al autocompletar un correo; sin recortarlos, además, cada variante de un
  // correo inexistente llevaría su propio contador y la diferencia delataría a los que sí existen.
  const correo = identificador.trim();
  const porCorreo = await cargarUsuarios(
    and(sql`lower(${users.email}) = lower(${correo})`, eq(users.active, true), isNull(users.deletedAt))!, 2,
  );
  if (porCorreo.length > 1) return { user: undefined, claveLockout: correo };
  const user = porCorreo[0] ?? await usuarioPorUsername(identificador);
  return { user, claveLockout: user?.username ?? correo };
}

export function usuarioPorId(id: number) {
  return cargarUsuario(eq(users.id, id));
}

/** ¿Puede este usuario iniciar sesión todavía? (existe, activo, sin baja). */
export function usuarioHabilitado(user: UsuarioLogin | undefined): user is UsuarioLogin {
  return !!user && user.active && !user.deletedAt;
}

const correoSchema = z.string().trim().email().max(150);

/** ADR-0059 D8: correo presente y con formato válido. */
export function correoValido(email: string | null | undefined): boolean {
  return typeof email === 'string' && correoSchema.safeParse(email).success;
}

/**
 * Lo que le falta al usuario para tener sesión, en orden: primero el segundo factor (`mfa` si está activo,
 * `mfa_vincular` si el admin lo exige y no está activo), después el correo (D8).
 */
export function pendientesDe(user: Pick<UsuarioLogin, 'email'>, mfa: MfaResumenUsuario): PendienteDesafio[] {
  const pendiente: PendienteDesafio[] = [];
  if (mfa.estado === 'activo') pendiente.push('mfa');
  else if (mfa.exigido) pendiente.push('mfa_vincular');
  if (!correoValido(user.email)) pendiente.push('correo');
  return pendiente;
}

export interface BloqueoAcceso { status: 403; error: string }

/**
 * Compuertas que corren tras la contraseña y otra vez antes de emitir la sesión al final del desafío (el usuario pudo
 * cambiar entre medias): compañía inactiva, proveedor inactivo y bloqueo LAFT. Sin `registerFailed` (no son intentos
 * de adivinar). `null` = puede seguir.
 */
export async function compuertasDeAcceso(req: Request, user: UsuarioLogin): Promise<BloqueoAcceso | null> {
  // HU #13945 (AC3): compañía inactiva. DESPUÉS de la contraseña (con una mala sigue el 401 genérico: no se revela
  // nada a quien no la sabe) y sin `registerFailed` (no es un intento de adivinar). Sin PII en el detalle.
  if (await companiaInactiva(user.companiaId)) {
    await audit(req, { action: 'login_failed', resource: 'auth', resourceId: String(user.id), detail: 'compañía inactiva' });
    return { status: 403, error: 'Tu compañía está inactiva en FLITO. Comunícate con el administrador.' };
  }

  // HU #13958 (AC3) y #14340: proveedor inactivo o eliminado, con cualquier servicio. Mismo criterio que la compañía
  // inactiva (tras la contraseña, sin `registerFailed`, sin PII en el detalle).
  if (await proveedorInactivo(user.flitoProveedorId)) {
    await audit(req, { action: 'login_failed', resource: 'auth', resourceId: String(user.id), detail: 'proveedor inactivo' });
    return { status: 403, error: 'Tu proveedor está inactivo en FLITO. Comunícate con el administrador.' };
  }

  // VUL-LAFT: chequeo de bloqueo por match en lista restrictiva (Resolución UIAF 122/2021).
  // Hacemos esto DESPUÉS de validar password (no leak de existencia del bloqueo a anónimos)
  // pero ANTES de emitir token. Mensaje genérico — NO revelar el match al usuario final.
  const laftBlock = await isUserLaftBlocked(user.id);
  if (laftBlock.blocked) {
    await audit(req, { action: 'login_failed', resource: 'auth', resourceId: String(user.id), detail: 'login_blocked_laft' });
    await laftAudit(req, {
      action: 'login_blocked_laft',
      resource: 'risk_assessment',
      resourceId: user.id,
      after: { reason: laftBlock.reason ?? null, username: user.username },
    });
    // Bumpear session_invalidated_at para invalidar cualquier token preexistente del user.
    await db.update(users).set({ sessionInvalidatedAt: new Date() }).where(eq(users.id, user.id));
    return { status: 403, error: 'Acceso restringido. Contacte al área de cumplimiento.' };
  }
  return null;
}

/**
 * Emite la sesión completa: limpia el lockout (D4: el único sitio donde se limpia con MFA), firma el JWT de 24 h y
 * audita el `login`. `conMfa` solo cambia el texto de la auditoría.
 */
export async function emitirSesion(req: Request, user: UsuarioLogin, conMfa = false): Promise<RespuestaSesion> {
  await clearLockout(user.username);

  // Las páginas EFECTIVAS, como vista del resolutor único (HU #12082). Ya no viajan en el token:
  // cada petición resuelve contra la base (`resolverPermisos`, RN-A5). El sobre las lleva solo para
  // pintar el menú; la decisión la toma `exigirFuncion` en cada ruta.
  // HU #12088: el código del token sale de la puente, no de users.transito_codigo (obsoleta).
  const transitoCodigo = await transitoCodigoDesdePuente(user.id);
  // HU #13425: páginas, funciones e indicador del canal SOAT, de la misma foto que `/me`.
  const sobre = await sobreDePermisos(user.id, user.companiaId);

  const token = await new SignJWT({
    sub: String(user.id),
    username: user.username,
    role: user.role,
    ...(transitoCodigo ? { transitoCodigo } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(secret);

  await audit(req, {
    action: 'login', resource: 'auth', resourceId: String(user.id),
    detail: `Login exitoso${conMfa ? ' con doble factor' : ''}: ${user.username}`,
  });

  // Devolvemos allowedPages "efectivas" (rol defaults ∪ custom) y `puedeSolicitarSoat`
  // igual que /me, para que el frontend pinte la navegación y el canal de SOAT
  // SIN esperar un reload que dispare /me (Bug #11937).
  // HU #13255: `rolNombre`, con la misma forma que en `/me` para que los dos sobres no diverjan.
  // HU #13431: `email` ya NO sale en ninguno de los dos sobres de sesión (la SPA lo guardaba en la
  // sesión sin usarlo); Perfil lo lee de `GET /auth/perfil`, con su propio permiso.
  return {
    estado: 'sesion',
    token,
    user: {
      id: user.id, name: user.name, username: user.username, role: user.role,
      rolNombre: user.rolNombre ?? null,
      transitoCodigo,
      ...sobre,
    },
  };
}
