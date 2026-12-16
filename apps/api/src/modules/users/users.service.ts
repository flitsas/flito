// Usuarios — datos y transacciones (HU #12053, Feature #12052).
//
// El módulo `users` nunca tuvo el par `.routes`/`.service` que pide AGENTS.md: todo vivía en
// `users.routes.ts`. Las dos ataduras de ámbito de esta HU —el proveedor SOAT del rol `proveedor`
// (CA-09) y los organismos del `gestor_impuestos` (CA-10)— obligan a escribir en DOS tablas dentro
// de UNA transacción, y ese trozo no es HTTP: es dominio. Aquí vive.
//
// La atadura del gestor es una TABLA, no una columna (`flito_gestor_organismos`, migración 0173).
// Consecuencias que se pagan aquí y no en la ruta:
//   · `.returning()` de drizzle no admite `join`, así que `organismosCodigos` NUNCA sale de
//     `userSelect`: se COMPONE (el conjunto recién escrito en POST/PATCH, una lectura en GET/toggle).
//   · AC4 — el `UPDATE` de `users` (con `session_invalidated_at`), el `DELETE` y el `INSERT` van en
//     la MISMA transacción. Partirlos deja al gestor con organismos nuevos y su sesión vieja viva.
//   · El conjunto se REEMPLAZA, no se une: `DELETE` de lo que sobra + `INSERT ... ON CONFLICT DO
//     NOTHING` de lo que falta, que además preserva el `created_at` de lo que no cambió.
//
// HU #12087 (Feature #12072): las EXCEPCIONES por usuario (`permisos_usuario_funcion`, efecto
// `conceder`/`revocar`) siguen el mismo patrón que los organismos —otra tabla, compuestas en cada
// respuesta, reemplazo completo en la misma transacción— con dos diferencias que se pagan aquí:
//   · `users.allowed_pages` queda CONGELADA (0188): no se escribe, no se lee para decidir, no se
//     borra. La fuente de las páginas por usuario es la tabla; el resolutor (`permisos-efectivos`)
//     ya la lee.
//   · El reemplazo es `DELETE` por `user_id` + `INSERT` completo (no el `notInArray` de los
//     organismos): sobre la misma PK `(user_id, funcion_codigo)` el EFECTO puede cambiar, y un
//     `ON CONFLICT DO NOTHING` dejaría el efecto viejo.
//   · Un `revocar` puede dejar el sistema sin administradores: `actualizarUsuario` se envuelve con
//     `conSeguroAntiBloqueo` también cuando vienen `funciones`, no solo cuando cambia el rol.

import { and, eq, ilike, inArray, isNotNull, isNull, notInArray, or, sql, type SQL } from 'drizzle-orm';
import {
  ALL_ROLES, codificarExcepcion, type FuncionDeUsuario, type RoleCode, type UserRole,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoGestorOrganismos, flitoProveedores, flitoProveedoresSoat, organismosTransitoConfig, permisosRoles,
  permisosUsuarioFuncion, users,
} from '../../db/schema.js';
import {
  diffConjunto, mismoConjunto, registrarCambiosPermisos, registrarCambioPermisos,
  type ActorAuditoria, type CambioAuditable,
} from '../../shared/historial/permisos-auditoria.js';
import { conSeguroAntiBloqueo } from '../../shared/permisos-anti-bloqueo.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Proyección del usuario que sale por HTTP. `flitoProveedorSoatId` SÍ está (el listado la necesita para decir a qué
 * proveedor pertenece un `proveedor`; desde la HU #14354 es un campo DERIVADO, ver abajo); los organismos NO pueden
 * estar (son otra tabla y `.returning()` no hace join) y se componen aparte.
 */
export const userSelect = {
  id: users.id,
  username: users.username,
  name: users.name,
  email: users.email,
  role: users.role,
  active: users.active,
  // HU #12087: columna CONGELADA (0188). Sigue saliendo en la fila por compatibilidad; ni se escribe ni
  // decide nada. Lo vivo es `funciones` (compuesto aparte, como los organismos).
  allowedPages: users.allowedPages,
  transitoCodigo: users.transitoCodigo,
  // La lista de usuarios la necesita para decir a qué compañía pertenece un `cliente`: sin ella, el
  // dato que el AC2 de la HU #11913 vuelve obligatorio solo se vería abriendo «Editar».
  companiaId: users.companiaId,
  // Ídem para el proveedor SOAT del rol `proveedor` (AC5 de la #12053): la celda «Ámbito» de la
  // tabla lo pinta sin abrir el formulario.
  // HU #14354 (F5): ya no se lee la columna vieja. Es el proveedor del usuario SI tiene el perfil SOAT vigente, que es lo
  // que el trigger dejaba en ella. Subconsulta correlacionada sobre la PK: vale también en `.returning()`.
  flitoProveedorSoatId: sql<string | null>`(SELECT ${flitoProveedoresSoat.id} FROM ${flitoProveedoresSoat}
    WHERE ${flitoProveedoresSoat.id} = ${users.flitoProveedorId} AND ${flitoProveedoresSoat.deletedAt} IS NULL)`,
  // HU #14341: la pertenencia real, con cualquier servicio. La columna vieja la llena el trigger y se retira en F5.
  flitoProveedorId: users.flitoProveedorId,
  createdAt: users.createdAt,
  // HU #12089: baja lógica. El listado y el DTO la exponen; el chip UI distingue «Dado de baja».
  deletedAt: users.deletedAt,
  deletedBy: users.deletedBy,
};

/** El usuario tal como lo sirve la API. `organismosCodigos` es SIEMPRE un array, nunca null. */
export interface UsuarioConAmbito {
  id: number;
  username: string;
  name: string;
  email: string | null;
  role: string;
  active: boolean;
  /** @deprecated HU #12087: foto congelada de la 0188; la fuente de las páginas por usuario es `funciones`. */
  allowedPages: string[];
  transitoCodigo: string | null;
  companiaId: number | null;
  flitoProveedorSoatId: string | null;
  flitoProveedorId: string | null;
  createdAt: Date;
  /** HU #12089: ISO de la baja, o null si está en alta. */
  deletedAt: Date | null;
  /** Id numérico del actor de la baja (sin join de PII). */
  deletedBy: number | null;
  /** CA-10: los organismos del `gestor_impuestos`. `[]` para los otros once roles. */
  organismosCodigos: string[];
  /** HU #12087: las excepciones sobre lo que da su rol. SIEMPRE un array, ordenado por código. */
  funciones: FuncionDeUsuario[];
}

// ── Existencia de las dos ataduras ───────────────────────────────────────────────────────────────
// Sin estas dos comprobaciones, un id inventado sale como un 23503 servido en un 500 sin mensaje
// útil. Es el mismo motivo por el que `companiaExiste()` vive en la ruta desde la HU #11913.

/** HU #14341 (AC4): el proveedor no existe, se eliminó o está inactivo. La ruta responde 400 y no se guarda. */
export class ProveedorNoAtableError extends Error {
  constructor() { super('El proveedor no existe o está inactivo'); this.name = 'ProveedorNoAtableError'; }
}

/**
 * HU #14341 (AC4, R21): con cualquier servicio, y padre activo y vigente. Se exige solo al CAMBIAR de proveedor: editarle el nombre a
 * un usuario de un proveedor ya inactivo no falla por un campo que nadie tocó (UX decisión 9). `FOR SHARE` como primera sentencia
 * de la transacción, antes del seguro anti-bloqueo y de `users`: es el orden de quien inactiva o elimina (padre, luego usuarios).
 */
async function exigirProveedorAtable(tx: Tx, id: string): Promise<void> {
  const [p] = await tx.select({ activo: flitoProveedores.activo }).from(flitoProveedores)
    .where(and(eq(flitoProveedores.id, id), isNull(flitoProveedores.deletedAt))).for('share').limit(1);
  if (!p?.activo) throw new ProveedorNoAtableError();
}

/**
 * La fila del rol si es ASIGNABLE —existe en el catálogo y está `activo`—; `null` si no (HU #12169,
 * AC6 + CF-03). Es la hermana de `companiaExiste()`, y está aquí por el
 * mismo motivo: sin ella, un código de rol inventado sería un 23503 de la FK servido en un 500.
 *
 * Sustituye a `z.enum(ALL_ROLES)`: el catálogo es DATO y un esquema de Zod es una constante
 * compilada. Con esto, un rol que el administrador acaba de crear se puede asignar de inmediato, sin
 * publicar una versión (CF-03).
 *
 * **Sí exige `activo`**, a diferencia del proveedor ya atado (`exigirProveedorAtable` solo mira al cambiar). No es
 * incoherencia: allí el ámbito inactivo ya está asignado y rechazarlo rompería una edición ajena al
 * campo; aquí `activo = false` significa «no ofrecer más este rol» y su único efecto útil es impedir
 * ASIGNACIONES NUEVAS. Un usuario que ya tiene un rol desactivado sigue entrando y trabajando:
 * `activo` gobierna la asignación, no la autenticación.
 */
export async function rolAsignable(codigo: string): Promise<{ tipoEnlace: string } | null> {
  const [r] = await db.select({ tipoEnlace: permisosRoles.tipoEnlace })
    .from(permisosRoles)
    .where(and(eq(permisosRoles.codigo, codigo), eq(permisosRoles.activo, true)))
    .limit(1);
  return r ?? null;
}

/**
 * Los códigos que NO están en el catálogo PARAMETRIZADO (`organismos_transito_config`), para poder
 * nombrarlos. El `isKnownOrganismoCodigo` de Zod no basta: el catálogo nacional de `shared-types`
 * tiene todos los municipios y el parametrizado es el subconjunto que la operación configuró.
 */
export async function organismosInexistentes(codigos: string[]): Promise<string[]> {
  if (codigos.length === 0) return [];
  const filas = await db.select({ codigo: organismosTransitoConfig.codigo })
    .from(organismosTransitoConfig)
    .where(inArray(organismosTransitoConfig.codigo, codigos));
  const existen = new Set(filas.map((f) => f.codigo));
  return codigos.filter((c) => !existen.has(c));
}

// ── Lectura de la atadura del gestor ─────────────────────────────────────────────────────────────

/** Los organismos de UN usuario. Orden estable por código: la respuesta no depende del `INSERT`. */
export async function organismosDe(userId: number, ejecutor: Tx | typeof db = db): Promise<string[]> {
  const filas = await ejecutor.select({ codigo: flitoGestorOrganismos.organismoCodigo })
    .from(flitoGestorOrganismos).where(eq(flitoGestorOrganismos.userId, userId));
  return filas.map((f) => f.codigo).sort();
}

/**
 * Los organismos de VARIOS usuarios, en UNA consulta (AC5): el listado los pinta en la celda
 * «Ámbito» y una consulta por fila sería N+1 sobre una página entera de usuarios.
 */
export async function organismosDeVarios(userIds: number[]): Promise<Map<number, string[]>> {
  const mapa = new Map<number, string[]>();
  if (userIds.length === 0) return mapa; // `inArray` con lista vacía no produce SQL válido
  const filas = await db
    .select({ userId: flitoGestorOrganismos.userId, codigo: flitoGestorOrganismos.organismoCodigo })
    .from(flitoGestorOrganismos).where(inArray(flitoGestorOrganismos.userId, userIds));
  for (const f of filas) {
    const ya = mapa.get(f.userId);
    if (ya) ya.push(f.codigo); else mapa.set(f.userId, [f.codigo]);
  }
  for (const lista of mapa.values()) lista.sort();
  return mapa;
}

// ── Lectura de las excepciones por usuario (HU #12087) ───────────────────────────────────────────

/** Las excepciones de UN usuario. Orden estable por código, como `organismosDe`. */
export async function funcionesDe(userId: number, ejecutor: Tx | typeof db = db): Promise<FuncionDeUsuario[]> {
  const filas = await ejecutor
    .select({ codigo: permisosUsuarioFuncion.funcionCodigo, efecto: permisosUsuarioFuncion.efecto })
    .from(permisosUsuarioFuncion).where(eq(permisosUsuarioFuncion.userId, userId));
  return conjuntoDeFunciones(filas.map(aFuncionDeUsuario));
}

/** Las excepciones de VARIOS usuarios en UNA consulta: el listado las pinta sin N+1. */
export async function funcionesDeVarios(userIds: number[]): Promise<Map<number, FuncionDeUsuario[]>> {
  const mapa = new Map<number, FuncionDeUsuario[]>();
  if (userIds.length === 0) return mapa; // `inArray` con lista vacía no produce SQL válido
  const filas = await db.select({
    userId: permisosUsuarioFuncion.userId,
    codigo: permisosUsuarioFuncion.funcionCodigo,
    efecto: permisosUsuarioFuncion.efecto,
  }).from(permisosUsuarioFuncion).where(inArray(permisosUsuarioFuncion.userId, userIds));
  for (const f of filas) {
    const ya = mapa.get(f.userId);
    const fila = aFuncionDeUsuario(f);
    if (ya) ya.push(fila); else mapa.set(f.userId, [fila]);
  }
  for (const [id, lista] of mapa) mapa.set(id, conjuntoDeFunciones(lista));
  return mapa;
}

/** El CHECK de la 0179 solo admite dos literales; cualquier otra cosa en la fila es `conceder` nunca. */
function aFuncionDeUsuario(f: { codigo: string; efecto: string }): FuncionDeUsuario {
  return { codigo: f.codigo, efecto: f.efecto === 'revocar' ? 'revocar' : 'conceder' };
}

/**
 * Duplicados plegados y orden estable por código (y efecto): el orden de llegada no es un cambio.
 * NO resuelve un mismo código con dos efectos —eso lo rechaza el `superRefine` de la ruta— así que
 * si llegan los dos, salen los dos y la PK responde 23505 (un bug de validación, no un 409).
 */
export function conjuntoDeFunciones(fs: FuncionDeUsuario[]): FuncionDeUsuario[] {
  const porClave = new Map<string, FuncionDeUsuario>();
  for (const f of fs) porClave.set(codificarExcepcion(f), { codigo: f.codigo, efecto: f.efecto });
  return [...porClave.values()].sort((a, b) => a.codigo.localeCompare(b.codigo) || a.efecto.localeCompare(b.efecto));
}

/** Las excepciones tal como viajan en `permisos_auditoria`: `<efecto>:<codigo>`, ordenadas. */
const codificadas = (fs: FuncionDeUsuario[]): string[] => fs.map(codificarExcepcion).sort();

/**
 * ¿El cambio de excepciones le QUITA acceso a alguien? Sí cuando sale un `conceder` o entra un
 * `revocar`. Conceder, o levantar un `revocar`, no tira la sesión: los permisos se resuelven por
 * petición (HU #12082) y el JWT no los lleva. Es el predicado que decide `sessionInvalidatedAt`; la
 * SPA calcula el mismo sobre lo que mandó para avisar «debe volver a iniciar sesión».
 */
export function retiraAcceso(diff: { concedidas?: string[]; revocadas?: string[] }): boolean {
  return (diff.revocadas ?? []).some((x) => x.startsWith('conceder:'))
    || (diff.concedidas ?? []).some((x) => x.startsWith('revocar:'));
}

// ── Escritura ────────────────────────────────────────────────────────────────────────────────────

/**
 * Deja las excepciones del usuario EXACTAMENTE en `destino`: `DELETE` por `user_id` + `INSERT`
 * completo. No vale el `DELETE` acotado de `escribirOrganismos`: sobre la misma PK el EFECTO puede
 * cambiar y un `ON CONFLICT DO NOTHING` conservaría el viejo. Los códigos ya existen (la ruta llamó
 * a `funcionesInexistentes` ANTES de abrir la transacción); un 23503 aquí es un bug, no un 400.
 */
export async function escribirFunciones(tx: Tx, userId: number, destino: FuncionDeUsuario[]): Promise<void> {
  await tx.delete(permisosUsuarioFuncion).where(eq(permisosUsuarioFuncion.userId, userId));
  const filas = conjuntoDeFunciones(destino);
  if (filas.length === 0) return;
  await tx.insert(permisosUsuarioFuncion)
    .values(filas.map((f) => ({ userId, funcionCodigo: f.codigo, efecto: f.efecto })));
}

/**
 * Deja el conjunto de organismos del usuario EXACTAMENTE en `destino`. Reemplaza, no une: lo que no
 * está en `destino` se borra. El `DELETE` acotado (en vez de borrar todo y reinsertar) preserva el
 * `created_at` de las filas que siguen.
 */
export async function escribirOrganismos(tx: Tx, userId: number, destino: string[]): Promise<void> {
  if (destino.length === 0) {
    await tx.delete(flitoGestorOrganismos).where(eq(flitoGestorOrganismos.userId, userId));
    return;
  }
  await tx.delete(flitoGestorOrganismos).where(and(
    eq(flitoGestorOrganismos.userId, userId),
    notInArray(flitoGestorOrganismos.organismoCodigo, destino),
  ));
  await tx.insert(flitoGestorOrganismos)
    .values(destino.map((organismoCodigo) => ({ userId, organismoCodigo })))
    .onConflictDoNothing();
}

export interface CrearUsuarioInput {
  username: string;
  name: string;
  /** Épica #14706 (ADR-0059 D8): obligatorio en el alta. */
  email: string;
  passwordHash: string;
  /**
   * El CÓDIGO del rol (HU #12169). Ya no es `users.$inferInsert['role']` —que era la unión cerrada
   * del enum— porque puede ser un rol que creó el administrador. Quien garantiza que existe es
   * `rolAsignable()` en la ruta, y por debajo la FK `users_role_fkey`.
   */
  role: RoleCode;
  /**
   * HU #12088: siempre `null` en escrituras. La fuente de organismos es `flito_gestor_organismos`.
   * Se conserva en el input para no romper el shape de auditoría/`crearUsuario`; la ruta lo fuerza.
   */
  transitoCodigo: string | null;
  companiaId: number | null;
  /** HU #14341: la única pertenencia a proveedor (la columna vieja se eliminó en la 0314, HU #14355). Se exige atable en la transacción. */
  flitoProveedorId: string | null;
  /** Conjunto de organismos para tipo_enlace=organismos_transito; `[]` para el resto. */
  organismosCodigos: string[];
  /** HU #12087: las excepciones iniciales; `[]` si no vienen. Los códigos ya pasaron `funcionesInexistentes`. */
  funciones: FuncionDeUsuario[];
}

/**
 * Alta (AC1/AC2): el usuario, sus organismos y sus excepciones, o ninguna de las tres cosas (AC3).
 *
 * HU #12171: en la MISMA transacción se escribe el historial (`permisos_auditoria`) con el estado
 * inicial, una fila por campo y `accion = 'crear'`: rol, el ámbito que traiga y, si las hay, las
 * excepciones. Del titular solo su id y su rol; ni el correo ni el hash entran ahí (RN-A10).
 * `allowed_pages` no se escribe: nace con su default `'{}'` y ahí se queda (congelada, 0188).
 */
export async function crearUsuario(input: CrearUsuarioInput, actor: ActorAuditoria): Promise<UsuarioConAmbito> {
  const { organismosCodigos, funciones, ...fila } = input;
  return db.transaction(async (tx) => {
    if (input.flitoProveedorId !== null) await exigirProveedorAtable(tx, input.flitoProveedorId);
    const [user] = await tx.insert(users).values(fila).returning(userSelect);
    if (organismosCodigos.length > 0) await escribirOrganismos(tx, user.id, organismosCodigos);
    if (funciones.length > 0) await escribirFunciones(tx, user.id, funciones);
    await registrarCambiosPermisos(tx, actor, cambiosDelAlta(user.id, input));
    // El conjunto recién escrito, sin releer: es el mismo que acaba de entrar.
    return {
      ...user, organismosCodigos: [...organismosCodigos].sort(), funciones: conjuntoDeFunciones(funciones),
    } as UsuarioConAmbito;
  });
}

/**
 * Las filas `crear` del alta: el estado inicial, campo a campo, sin `valorAntes`. Las excepciones van
 * en su propia entidad (`usuario_funcion`/`conjunto`), codificadas `<efecto>:<codigo>`, y SOLO si
 * hay alguna (espejo de `crearRol`). La fila `allowed_pages` que había hasta la #12087 se retiró:
 * la columna ya no se escribe.
 */
function cambiosDelAlta(id: number, input: CrearUsuarioInput): CambioAuditable[] {
  const titular = { id, rol: input.role };
  const fila = (campo: CambioAuditable['campo'], valorDespues: CambioAuditable['valorDespues']): CambioAuditable =>
    ({ entidad: 'usuario', accion: 'crear', campo, valorAntes: null, valorDespues, usuarioAfectado: titular });
  const cambios: CambioAuditable[] = [fila('role', input.role)];
  if (input.transitoCodigo !== null) cambios.push(fila('transito_codigo', input.transitoCodigo));
  if (input.companiaId !== null) cambios.push(fila('compania_id', input.companiaId));
  if (input.flitoProveedorId !== null) cambios.push(fila('flito_proveedor_id', input.flitoProveedorId));
  if (input.organismosCodigos.length > 0) cambios.push(fila('organismos_codigos', diffConjunto([], input.organismosCodigos).despues));
  if (input.funciones.length > 0) {
    cambios.push({
      entidad: 'usuario_funcion', accion: 'crear', campo: 'conjunto',
      valorAntes: null, valorDespues: diffConjunto([], codificadas(input.funciones)).despues,
      usuarioAfectado: titular,
    });
  }
  return cambios;
}

export interface ActualizarUsuarioInput {
  /** Columnas de `users` a cambiar, ya resueltas por la ruta. */
  updates: Record<string, unknown>;
  /** Conjunto destino de organismos, o `null` para no tocarlo. `[]` = quitárselos todos. */
  organismosDestino: string[] | null;
  /**
   * HU #12087: conjunto destino de excepciones, o `null` para no tocarlo. `[]` = quitarlas todas.
   * Presente = REEMPLAZO COMPLETO. Los códigos ya pasaron `funcionesInexistentes` en la ruta.
   */
  funcionesDestino: FuncionDeUsuario[] | null;
  /** ¿Hay que invalidar sesiones por lo que cambia en `users` (rol, ámbitos)? */
  invalidarPorCampos: boolean;
  /** HU #14341: el proveedor NUEVO, que se exige atable al abrir la transacción. `null` si no cambia. */
  proveedorAExigir?: string | null;
}

export type ResultadoActualizar =
  | { estado: 'sin_cambios' }
  | { estado: 'no_encontrado' }
  | { estado: 'ok'; usuario: UsuarioConAmbito; invalidada: boolean; camposCambiados: string[] };

/**
 * Edición (AC4). Todo en UNA transacción: leer el conjunto anterior, decidir si cambió, escribir
 * `users` —con `sessionInvalidatedAt` si procede— y reemplazar los organismos.
 *
 * `invalidateSessionCacheFor()` NO se llama aquí: va DESPUÉS del commit, en la ruta, como ya se hacía.
 */
export async function actualizarUsuario(
  id: number, { updates, organismosDestino, funcionesDestino, invalidarPorCampos, proveedorAExigir }: ActualizarUsuarioInput,
  actor: ActorAuditoria,
): Promise<ResultadoActualizar> {
  return db.transaction(async (tx): Promise<ResultadoActualizar> => {
    if (Object.keys(updates).length === 0 && organismosDestino === null && funcionesDestino === null) {
      return { estado: 'sin_cambios' };
    }
    if (proveedorAExigir) await exigirProveedorAtable(tx, proveedorAExigir);

    // HU #12084 (AC4): cambiar el ROL es uno de los cinco caminos que pueden dejar el sistema sin
    // administradores. El invariante envuelve el cuerpo entero y va PRIMERO en la transacción: bloquea
    // la población administradora ANTES que al titular, en orden fijo, para que dos administradores
    // que se degraden mutuamente no se crucen (deadlock) y uno de los dos reciba 409. Editarle el
    // nombre a alguien no paga el lock. Re-bloquear al titular después es un no-op si ya estaba en la
    // población.
    const cuerpo = async (): Promise<ResultadoActualizar> => {
      // HU #12171 (§6 del diseño): el «antes» del historial se lee AQUÍ, dentro de la transacción y con
      // la fila bloqueada, no del `before` que la ruta leyó para sus guardas. Dos administradores
      // editando al mismo usuario a la vez quedan serializados y el registro nunca afirma un valor
      // anterior que ya no era el vigente. Solo las columnas auditables: nada de correo ni de hash.
      const [anterior] = await tx.select(estadoAuditable).from(users).where(eq(users.id, id)).limit(1).for('update');
      if (!anterior) return { estado: 'no_encontrado' };

      const anteriores = await organismosDe(id, tx);
      // Conjuntos, no arrays: el orden no es un cambio.
      const organismosCambiaron = organismosDestino !== null && !mismoConjunto(anteriores, organismosDestino);

      // HU #12087: las excepciones, leídas también dentro de la tx. El «cambió» se decide sobre las
      // excepciones CODIFICADAS (`<efecto>:<codigo>`): cambiar el efecto de un código es un cambio.
      const funcionesAnteriores = await funcionesDe(id, tx);
      const antesCod = codificadas(funcionesAnteriores);
      const despuesCod = funcionesDestino !== null ? codificadas(funcionesDestino) : null;
      const funcionesCambiaron = despuesCod !== null && !mismoConjunto(antesCod, despuesCod);
      const diffFunciones = funcionesCambiaron ? diffConjunto(antesCod, despuesCod!) : null;

      const set = { ...updates };
      if (Object.keys(set).length === 0 && !organismosCambiaron && !funcionesCambiaron) return { estado: 'sin_cambios' };

      // Un cambio de excepciones tira la sesión SOLO si retira acceso (§4-5 del diseño): conceder, o
      // levantar un `revocar`, no obliga a volver a entrar — los permisos se resuelven por petición.
      const retira = diffFunciones !== null && retiraAcceso(diffFunciones.despues as { concedidas?: string[]; revocadas?: string[] });
      const invalidada = invalidarPorCampos || organismosCambiaron || retira;
      // Cuando lo ÚNICO que cambia son los organismos (o se retira acceso por excepciones), es esta
      // marca la que mantiene el UPDATE no vacío.
      if (invalidada) set.sessionInvalidatedAt = new Date();

      // Solo conceder (o levantar un revocar) sin nada más: no hay columna de `users` que escribir y
      // drizzle rechaza un `set({})`; la fila ya está bloqueada, se relee con la misma proyección.
      const [updated] = Object.keys(set).length > 0
        ? await tx.update(users).set(set).where(eq(users.id, id)).returning(userSelect)
        : await tx.select(userSelect).from(users).where(eq(users.id, id)).limit(1);
      if (!updated) return { estado: 'no_encontrado' };

      if (organismosCambiaron) await escribirOrganismos(tx, id, organismosDestino!);
      if (funcionesCambiaron) await escribirFunciones(tx, id, funcionesDestino!);

      // El historial va en la MISMA transacción y sin try/catch: si no se puede escribir, el cambio
      // tampoco se confirma (ADR-0014). Solo los campos que de verdad cambiaron de valor.
      await registrarCambiosPermisos(tx, actor, cambiosDeLaEdicion(id, anterior, updates, {
        anteriores, destino: organismosCambiaron ? organismosDestino! : null,
      }, { antes: antesCod, destino: despuesCod, diff: diffFunciones }));

      const finales = organismosDestino !== null ? [...organismosDestino].sort() : anteriores;
      const funciones = funcionesDestino !== null ? conjuntoDeFunciones(funcionesDestino) : funcionesAnteriores;
      return {
        estado: 'ok',
        usuario: { ...updated, organismosCodigos: finales, funciones } as UsuarioConAmbito,
        invalidada,
        camposCambiados: [
          ...Object.keys(updates),
          ...(organismosCambiaron ? ['organismosCodigos'] : []),
          ...(funcionesCambiaron ? ['funciones'] : []),
        ],
      };
    };
    // HU #12087 (§4-6): también cuando vienen excepciones. `tiene()` cuenta `conceder` y `revocar`, así
    // que un `revocar permisos.cuadro.guardar` sobre el último administrador, o retirar el `conceder
    // usuarios.usuario.editar` al único titular de un rol no-admin, dejan la cuenta en cero → 409.
    return updates.role !== undefined || funcionesDestino !== null ? conSeguroAntiBloqueo(tx, cuerpo) : cuerpo();
  });
}

/**
 * Lo que el historial necesita del usuario ANTES de un cambio. Es una proyección cerrada y corta a
 * propósito: no está el correo, ni el nombre, ni el hash. Lo que no se lee no se puede escribir.
 */
const estadoAuditable = {
  id: users.id,
  role: users.role,
  active: users.active,
  transitoCodigo: users.transitoCodigo,
  companiaId: users.companiaId,
  flitoProveedorId: users.flitoProveedorId,
};
type EstadoAuditable = {
  id: number; role: string; active: boolean;
  transitoCodigo: string | null; companiaId: number | null; flitoProveedorId: string | null;
};

/** Las excepciones del PATCH, ya codificadas: el «antes», el destino (o null) y su diff (o null). */
interface FuncionesDeLaEdicion {
  antes: string[];
  destino: string[] | null;
  diff: ReturnType<typeof diffConjunto> | null;
}

/** El `motivo` de la fila del conjunto cuando la revisión viene de un cambio de rol (§4-3, filtrable). */
export const MOTIVO_CAMBIO_DE_ROL = 'cambio_de_rol';

/**
 * El `motivo` de la fila `role` cuando el rol y las excepciones vienen juntos (AC3): «conservar todo»
 * también deja rastro. Conservadas = las de antes que siguen; retiradas = las de antes que salen. Las
 * que ENTRAN nuevas no se cuentan aquí: van en `concedidas` de la fila del conjunto.
 */
export function motivoExcepcionesRevisadas(antes: string[], destino: string[]): string {
  const d = new Set(destino);
  const conservadas = antes.filter((x) => d.has(x)).length;
  return `excepciones revisadas: ${conservadas} conservadas, ${antes.length - conservadas} retiradas`;
}

/**
 * Las filas `editar` de un PATCH: una por campo auditable cuyo valor CAMBIÓ. `name` y `email` no
 * están —no son campos de la lista blanca: son datos personales del titular (RN-A10)—. Los conjuntos
 * (organismos, excepciones) van con el conjunto completo y con `concedidas`/`revocadas`; las
 * excepciones en su propia entidad (`usuario_funcion`/`conjunto`) y codificadas `<efecto>:<codigo>`.
 */
function cambiosDeLaEdicion(
  id: number, anterior: EstadoAuditable, updates: Record<string, unknown>,
  organismos: { anteriores: string[]; destino: string[] | null },
  funciones: FuncionesDeLaEdicion,
): CambioAuditable[] {
  const titular = { id, rol: anterior.role };
  const cambios: CambioAuditable[] = [];
  const par = (campo: CambioAuditable['campo'], valorAntes: CambioAuditable['valorAntes'], valorDespues: CambioAuditable['valorDespues'], motivo?: string) => {
    if (valorAntes === valorDespues) return;
    cambios.push({ entidad: 'usuario', accion: 'editar', campo, valorAntes, valorDespues, usuarioAfectado: titular, motivo: motivo ?? null });
  };
  const rolCambia = 'role' in updates && updates.role !== anterior.role;
  if ('role' in updates) {
    par('role', anterior.role, updates.role as string,
      funciones.destino !== null ? motivoExcepcionesRevisadas(funciones.antes, funciones.destino) : undefined);
  }
  if ('transitoCodigo' in updates) par('transito_codigo', anterior.transitoCodigo, updates.transitoCodigo as string | null);
  if ('companiaId' in updates) par('compania_id', anterior.companiaId, updates.companiaId as number | null);
  if ('flitoProveedorId' in updates) par('flito_proveedor_id', anterior.flitoProveedorId, updates.flitoProveedorId as string | null);
  if (organismos.destino !== null) {
    const d = diffConjunto(organismos.anteriores, organismos.destino);
    cambios.push({ entidad: 'usuario', accion: 'editar', campo: 'organismos_codigos', valorAntes: d.antes, valorDespues: d.despues, usuarioAfectado: titular });
  }
  if (funciones.diff !== null) {
    cambios.push({
      entidad: 'usuario_funcion', accion: 'editar', campo: 'conjunto',
      valorAntes: funciones.diff.antes, valorDespues: funciones.diff.despues, usuarioAfectado: titular,
      motivo: rolCambia ? MOTIVO_CAMBIO_DE_ROL : null,
    });
  }
  return cambios;
}

/**
 * Activar / desactivar (HU #12171: es la SUSPENSIÓN temporal; la baja definitiva es `deleted_at`,
 * HU #12089). Antes vivía en la ruta como un `db.update` suelto; pasa aquí para que el cambio y su
 * fila de historial entren en la misma transacción.
 *
 * El «antes» no se lee aparte: el `UPDATE … SET active = NOT active … RETURNING` es atómico, así
 * que el valor anterior es, exactamente, la negación del que vuelve. Sin `FOR UPDATE` y sin
 * ventana entre lectura y escritura.
 */
// ── HU #13960 — RN-PROV-8: un usuario huérfano (su proveedor fue eliminado) no se activa sin reasignarlo ───────
// Activar (`PATCH /api/users/:id/toggle`) o reactivar tras baja (`POST /api/users/:id/reactivar`) dejaría un usuario
// activo atado a un proveedor eliminado: 409 hasta que el administrador le asigne uno vigente (`PATCH /api/users/:id`).
// HU #14341: se mira el PADRE. Un perfil de SOAT de baja con el proveedor vigente es quitarle un servicio, no eliminarlo.
export const MENSAJE_PROVEEDOR_SOAT_ELIMINADO =
  'El proveedor de este usuario fue eliminado; asígnale otro antes de activarlo.';

export class ProveedorSoatDelUsuarioEliminadoError extends Error {
  constructor() { super(MENSAJE_PROVEEDOR_SOAT_ELIMINADO); this.name = 'ProveedorSoatDelUsuarioEliminadoError'; }
}

/** RN-PROV-8. Dentro de la transacción que activa: lanza `ProveedorSoatDelUsuarioEliminadoError` si es huérfano. */
async function exigirProveedorNoEliminado(tx: Tx, userId: number): Promise<void> {
  const [fila] = await tx.select({ eliminado: flitoProveedores.deletedAt }).from(users)
    .innerJoin(flitoProveedores, eq(flitoProveedores.id, users.flitoProveedorId))
    .where(eq(users.id, userId)).limit(1);
  if (fila?.eliminado != null) throw new ProveedorSoatDelUsuarioEliminadoError();
}

export async function cambiarActivo(id: number, actor: ActorAuditoria): Promise<UsuarioConAmbito | null> {
  return db.transaction(async (tx) => {
    // HU #12084 (AC4): desactivar es otro de los cinco caminos. Se envuelve SIEMPRE: reactivar nunca
    // falla la cuenta y la comprobación cuesta una consulta; distinguirlo sería una rama más.
    const [updated] = await conSeguroAntiBloqueo(tx, () => tx.update(users)
      .set({ active: sql`NOT active`, sessionInvalidatedAt: new Date() })
      .where(eq(users.id, id))
      .returning(userSelect));
    if (!updated) return null;
    // HU #13960 (AC7): activar a un usuario cuyo proveedor fue eliminado → 409; la transacción revierte.
    if (updated.active && updated.flitoProveedorId != null) await exigirProveedorNoEliminado(tx, id);
    await registrarCambioPermisos(tx, actor, {
      entidad: 'usuario',
      accion: updated.active ? 'activar' : 'desactivar',
      campo: 'active',
      valorAntes: !updated.active,
      valorDespues: updated.active,
      usuarioAfectado: { id, rol: updated.role },
    });
    // Aquí SÍ hay que leerlos: devolver `[]` haría que el front borrase de la fila los organismos del
    // gestor (o sus excepciones) con solo activarlo o desactivarlo. Dos consultas por `user_id`.
    return {
      ...updated, organismosCodigos: await organismosDe(id, tx), funciones: await funcionesDe(id, tx),
    } as UsuarioConAmbito;
  });
}

// #12089 (baja definitiva, `deleted_at`): `darDeBaja` / `reactivarUsuario` abajo. Baja envuelve el
// `UPDATE` con `conSeguroAntiBloqueo`; `CONDICION_USUARIO_VIVO` = `deleted_at IS NULL`.

/**
 * Dar de baja (HU #12089). NO toca `active`. Escribe `deleted_at`, `deleted_by` y
 * `sessionInvalidatedAt` dentro de `conSeguroAntiBloqueo`. Idempotente: si ya estaba de baja,
 * devuelve el DTO actual sin reescribir.
 *
 * NUNCA hace `db.delete(users)` ni `DELETE FROM users`.
 */
export async function darDeBaja(id: number, actor: ActorAuditoria): Promise<UsuarioConAmbito | null> {
  const ahora = new Date();
  return db.transaction(async (tx) => {
    const resultado = await conSeguroAntiBloqueo(tx, async () => {
      const [antes] = await tx.select({
        deletedAt: users.deletedAt, role: users.role,
      }).from(users).where(eq(users.id, id)).limit(1).for('update');
      if (!antes) return null as UsuarioConAmbito | null | 'noop';
      if (antes.deletedAt) return 'noop' as const;

      const [updated] = await tx.update(users)
        .set({
          deletedAt: ahora,
          deletedBy: actor.userId,
          sessionInvalidatedAt: ahora,
        })
        .where(eq(users.id, id))
        .returning(userSelect);
      if (!updated) return null;

      await registrarCambioPermisos(tx, actor, {
        entidad: 'usuario',
        accion: 'baja',
        campo: 'deleted_at',
        valorAntes: null,
        valorDespues: ahora.toISOString(),
        usuarioAfectado: { id, rol: updated.role },
      });
      return {
        ...updated,
        organismosCodigos: await organismosDe(id, tx),
        funciones: await funcionesDe(id, tx),
      } as UsuarioConAmbito;
    });

    if (resultado === 'noop') {
      const [fila] = await tx.select(userSelect).from(users).where(eq(users.id, id)).limit(1);
      if (!fila) return null;
      return {
        ...fila,
        organismosCodigos: await organismosDe(id, tx),
        funciones: await funcionesDe(id, tx),
      } as UsuarioConAmbito;
    }
    return resultado;
  });
}

/**
 * Reactivar (HU #12089). Solo limpia `deleted_at` / `deleted_by`; conserva `active`, permisos y
 * ámbito. Idempotente si ya estaba en alta. No exige el invariante (añade capacidad).
 */
export async function reactivarUsuario(id: number, actor: ActorAuditoria): Promise<UsuarioConAmbito | null> {
  return db.transaction(async (tx) => {
    const [antes] = await tx.select({
      deletedAt: users.deletedAt, role: users.role,
    }).from(users).where(eq(users.id, id)).limit(1).for('update');
    if (!antes) return null;

    if (!antes.deletedAt) {
      const [fila] = await tx.select(userSelect).from(users).where(eq(users.id, id)).limit(1);
      if (!fila) return null;
      return {
        ...fila,
        organismosCodigos: await organismosDe(id, tx),
        funciones: await funcionesDe(id, tx),
      } as UsuarioConAmbito;
    }

    const isoAntes = antes.deletedAt.toISOString();
    const [updated] = await tx.update(users)
      .set({ deletedAt: null, deletedBy: null })
      .where(eq(users.id, id))
      .returning(userSelect);
    if (!updated) return null;
    // HU #13960 (AC7): quedaría activo con un proveedor eliminado → 409; la transacción revierte.
    if (updated.active && updated.flitoProveedorId != null) await exigirProveedorNoEliminado(tx, id);

    await registrarCambioPermisos(tx, actor, {
      entidad: 'usuario',
      accion: 'reactivar',
      campo: 'deleted_at',
      valorAntes: isoAntes,
      valorDespues: null,
      usuarioAfectado: { id, rol: updated.role },
    });
    return {
      ...updated,
      organismosCodigos: await organismosDe(id, tx),
      funciones: await funcionesDe(id, tx),
    } as UsuarioConAmbito;
  });
}

/**
 * Restablecer la contraseña (HU #12171): el hash nuevo y la fila de historial en la misma
 * transacción. La fila dice que PASÓ, y nada más: `campo = 'password'` con los dos valores en null
 * (el CHECK de la 0185 lo obliga). Ni el hash ni un fragmento entran jamás en el historial.
 */
export async function restablecerContrasena(
  id: number, rolTitular: string, passwordHash: string, actor: ActorAuditoria,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, id));
    await registrarCambioPermisos(tx, actor, {
      entidad: 'usuario', accion: 'editar', campo: 'password',
      valorAntes: null, valorDespues: null,
      usuarioAfectado: { id, rol: rolTitular },
    });
  });
}

// ── Listado filtrado, paginado y su resumen (HU #12172) ──────────────────────────────────────────
//
// Hasta esta HU `GET /api/users` devolvía la tabla ENTERA sin filtro ni tope. Los tres filtros y la
// paginación viven AQUÍ y no en la ruta por dos motivos: los comparte la descarga de `/export` —que
// tiene que bajar exactamente lo que la pantalla está mostrando, no la tabla entera— y así el
// predicado se puede probar contra el SQL que de verdad se ejecuta.

/** Los filtros del listado. Sin ninguno (salvo bajas), el comportamiento histórico + exclusión de bajas. */
export interface FiltrosUsuarios {
  /** Código de rol EXACTO. La ruta ya lo validó contra `ALL_ROLES`; aquí llega vivo o no llega. */
  rol?: UserRole;
  activo?: boolean;
  /** Texto libre sobre `username`, `name` y `email`. Sin distinguir mayúsculas ni acentos de más. */
  q?: string;
  /**
   * HU #12089 — default `false`: el listado excluye `deleted_at IS NOT NULL`.
   * `true` = incluir bajas (la UI puede filtrar solo bajas en cliente o con `soloBajas`).
   */
  incluirBajas?: boolean;
  /** Mutuamente excluyente con el default: solo filas con `deleted_at IS NOT NULL`. */
  soloBajas?: boolean;
}

/**
 * Escapa los comodines de `LIKE` en lo que escribió el usuario.
 *
 * Sin esto, buscar `%` lista a TODO el mundo y buscar `a_b` casa con `axb`: el texto de una caja de
 * búsqueda no es un patrón. El carácter de escape es la barra invertida, que es el que Postgres usa
 * por defecto en `LIKE`/`ILIKE` cuando no se declara `ESCAPE`.
 */
export function escaparComodines(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * El `WHERE` del listado. Por defecto exige `deleted_at IS NULL` (HU #12089). Con `incluirBajas`
 * no añade ese predicado; con `soloBajas` exige la marca.
 *
 * Se exporta para poder renderizarlo, pero eso NO basta como prueba: el test tiene que afirmar sobre
 * la condición que llegó a `.where()`, no sobre el resultado de llamar a esta función.
 */
export function condicionesUsuarios(f: FiltrosUsuarios): SQL | undefined {
  const cs: (SQL | undefined)[] = [];
  if (f.soloBajas) cs.push(isNotNull(users.deletedAt));
  else if (!f.incluirBajas) cs.push(isNull(users.deletedAt));
  if (f.rol) cs.push(eq(users.role, f.rol));
  if (f.activo !== undefined) cs.push(eq(users.active, f.activo));
  if (f.q) {
    const patron = `%${escaparComodines(f.q)}%`;
    // Tres parámetros con el mismo valor, no uno reutilizado: drizzle no deduplica literales. En un
    // `WHERE` eso es inofensivo (a diferencia de un `GROUP BY`), y a cambio la condición se lee.
    cs.push(or(ilike(users.username, patron), ilike(users.name, patron), ilike(users.email, patron)));
  }
  const vivas = cs.filter((c): c is SQL => c !== undefined);
  return vivas.length > 0 ? and(...vivas) : undefined;
}

/** Página pedida. `porPagina` ausente = sin paginar, que es el comportamiento histórico. */
export interface PaginacionUsuarios {
  /** 1-based. Solo cuenta si viene `porPagina`. */
  pagina?: number;
  porPagina?: number;
}

export interface ListadoUsuarios {
  /** Sin los dos conjuntos: la ruta los compone por lote (`organismosDeVarios`, `funcionesDeVarios`). */
  filas: Omit<UsuarioConAmbito, 'organismosCodigos' | 'funciones'>[];
  /** Coincidencias TOTALES del filtro, no las de la página. Es lo que viaja en `X-Total-Count`. */
  total: number;
}

/**
 * Las filas del listado y cuántas coincidencias hay en total.
 *
 * El `count(*)` solo se ejecuta CUANDO se pagina: sin paginación el total es el largo de lo que ya
 * se trajo, y una consulta de más aquí sería gasto puro sobre el camino que usan los consumidores
 * de siempre.
 */
export async function listarUsuarios(
  f: FiltrosUsuarios, p: PaginacionUsuarios = {},
): Promise<ListadoUsuarios> {
  const cond = condicionesUsuarios(f);
  const base = db.select(userSelect).from(users).where(cond).orderBy(users.username);

  if (p.porPagina === undefined) {
    const filas = await base;
    return { filas: filas as ListadoUsuarios['filas'], total: filas.length };
  }

  const pagina = p.pagina && p.pagina > 0 ? p.pagina : 1;
  const filas = await base.limit(p.porPagina).offset((pagina - 1) * p.porPagina);
  const [conteo] = await db.select({ total: sql<number>`count(*)::int` }).from(users).where(cond);
  return { filas: filas as ListadoUsuarios['filas'], total: Number(conteo?.total ?? 0) };
}

export interface ResumenUsuarios {
  /** Un número por CADA código de rol vivo, incluidos los que hoy no tiene nadie (0). */
  porRol: Record<string, number>;
  activos: number;
  inactivos: number;
  /** HU #12089: cuántos tienen `deleted_at` (solo con `incluirBajas`; si no, 0 y no cuentan en activos/inactivos). */
  dadosDeBaja: number;
}

/**
 * El conteo por rol y por estado, en UNA sola consulta.
 *
 * Se agrupa por DOS columnas (`role`, `active`) para sacar las tres cifras del mismo barrido: una
 * consulta por rol serían doce, y `count(*) FILTER` por rol volvería a atarnos al catálogo. Ojo con
 * el `GROUP BY`: aquí se agrupa por COLUMNAS, no por literales — repetir un literal en un `GROUP BY`
 * genera dos parámetros distintos y Postgres responde 42803.
 *
 * Los roles sin usuarios salen en 0 y no ausentes: así el front pinta el catálogo completo sin
 * escribir `?? 0` en cada celda.
 *
 * HU #12089: por defecto solo cuenta vivos (`deleted_at IS NULL`). Con `incluirBajas` cuenta todos y
 * rellena `dadosDeBaja`.
 */
export async function resumenUsuarios(f: Pick<FiltrosUsuarios, 'incluirBajas' | 'soloBajas'> = {}): Promise<ResumenUsuarios> {
  const cond = condicionesUsuarios(f);
  // Agrupar por «¿es baja?» (booleano), no por el timestamp: cada baja tendría su propio grupo.
  const esBajaExpr = sql<boolean>`(${users.deletedAt} is not null)`;
  const filas = await db.select({
    role: users.role,
    active: users.active,
    esBaja: esBajaExpr,
    total: sql<number>`count(*)::int`,
  }).from(users).where(cond).groupBy(users.role, users.active, esBajaExpr);

  const porRol: Record<string, number> = {};
  for (const rol of ALL_ROLES) porRol[rol] = 0;

  let activos = 0;
  let inactivos = 0;
  let dadosDeBaja = 0;
  for (const fila of filas) {
    const n = Number(fila.total) || 0;
    porRol[fila.role] = (porRol[fila.role] ?? 0) + n;
    if (fila.esBaja) {
      dadosDeBaja += n;
      continue;
    }
    if (fila.active) activos += n; else inactivos += n;
  }
  return { porRol, activos, inactivos, dadosDeBaja };
}

/**
 * Los NOMBRES de las dos ataduras que son claves foráneas, para la descarga y para la lista: `compania_id` es un
 * entero y `flito_proveedor_id` un uuid, y ninguno de los dos le dice nada a quien abre el
 * Excel. Dos consultas por lote (`inArray`), no una por fila: el AC prohíbe el N+1 en el listado y
 * la descarga no es distinta.
 */
export async function nombresDeAmbito(
  companiaIds: number[], proveedorIds: string[],
): Promise<{ companias: Map<number, string>; proveedores: Map<string, string> }> {
  const companias = new Map<number, string>();
  const proveedores = new Map<string, string>();
  if (companiaIds.length > 0) {
    const filas = await db.select({ id: clients.id, name: clients.name })
      .from(clients).where(inArray(clients.id, [...new Set(companiaIds)]));
    for (const f of filas) companias.set(f.id, f.name);
  }
  if (proveedorIds.length > 0) {
    const filas = await db.select({ id: flitoProveedores.id, nombre: flitoProveedores.nombre })
      .from(flitoProveedores).where(inArray(flitoProveedores.id, [...new Set(proveedorIds)]));
    for (const f of filas) proveedores.set(f.id, f.nombre);
  }
  return { companias, proveedores };
}
