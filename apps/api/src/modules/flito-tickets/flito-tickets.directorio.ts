// Directorio de asignables (Épica #15202, §8.3): a quién se le puede asignar un ticket, con cuenta de FLITO o sin ella.
//
// RN-TCK-11 · Una fila por persona. Con cuenta, nombre y correo se leen de `users` y no se editan aquí.
// RN-TCK-12 · Vincular una cuenta es siempre manual: `users.email` no es único ni verificado. La coincidencia solo se sugiere.
// RN-TCK-13 · «Con acceso» mira la función `tickets.consola.ver`, no si existe usuario.
// RN-TCK-14 · Desactivar es siempre posible: sus tickets quedan con responsable inactivo y vuelven a «sin tomar». Sus enlaces dejan
//   de servir en el momento. También al corregir su correo o vincular una cuenta; ahí le llega otro si lo necesita (RN-TCK-66).
import { and, asc, count, eq, ilike, inArray, isNotNull, isNull, ne, notExists, or, sql, type SQL } from 'drizzle-orm';
import {
  FUNCION_TICKETS_OPERAR, FUNCION_TICKETS_VER,
  type CrearAsignableBody, type EditarAsignableBody, type TicketAcceso, type TicketAsignableDto, type TicketAsignableOpcionDto,
  type TicketAsignablesPaginaDto, type TicketCuentaDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoTicketAsignables, flitoTickets, permisosRoles, users } from '../../db/schema.js';
import { usuariosConFuncion } from '../../shared/permisos-efectivos.js';
import { esCodigoPg } from '../../shared/utils/pg-error.js';
import type { Tx } from './flito-tickets.bitacora.js';
import { reenviarEnlacesDe, revocarEnlacesDe, vaciarEnlacesDe } from './flito-tickets.enlaces.js';
import { TicketConflictoError, TicketNoEncontradoError, TicketReferenciaError } from './flito-tickets.errors.js';

/** Un selector no pagina: si el directorio crece por encima de esto, el selector necesita búsqueda. */
const MAX_OPCIONES = 500;
const MAX_CUENTAS = 20;

const cuentaViva = and(eq(users.active, true), isNull(users.deletedAt))!;

/** Puede recibir trabajo. Exige `LEFT JOIN users` por `usuario_id`. */
export const asignableActivo = sql<boolean>`(${flitoTicketAsignables.activo} AND (${flitoTicketAsignables.usuarioId} IS NULL OR (${users.active} AND ${users.deletedAt} IS NULL)))`;
export const nombreAsignable = sql<string | null>`coalesce(${users.name}, ${flitoTicketAsignables.nombre})`;
export const correoAsignable = sql<string | null>`CASE WHEN ${flitoTicketAsignables.usuarioId} IS NULL THEN ${flitoTicketAsignables.correo} ELSE ${users.email} END`;

export const patron = (texto: string): string => `%${texto.replace(/[\\%_]/g, '\\$&')}%`;

/** Quién puede usar la consola con esa función: cuentas activas y sin enlace (el montaje no admite otras). Lee fuera de la transacción. */
async function personasConFuncion(funcion: string): Promise<Set<number>> {
  const ids = await usuariosConFuncion(funcion);
  if (ids.length === 0) return new Set();
  const filas = await db.select({ id: users.id }).from(users).innerJoin(permisosRoles, eq(permisosRoles.codigo, users.role))
    .where(and(inArray(users.id, ids), cuentaViva, eq(permisosRoles.tipoEnlace, 'ninguno')));
  return new Set(filas.map((f) => f.id));
}

export const puedenVer = (): Promise<Set<number>> => personasConFuncion(FUNCION_TICKETS_VER);
export const equipoDeSoporte = (): Promise<Set<number>> => personasConFuncion(FUNCION_TICKETS_OPERAR);

export async function accesos(): Promise<(usuarioId: number | null) => TicketAcceso> {
  const con = await puedenVer();
  return (usuarioId) => (usuarioId === null ? 'sin_cuenta' : con.has(usuarioId) ? 'con_acceso' : 'sin_acceso');
}

async function abiertosPor(ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const filas = await db.select({ id: flitoTickets.asignableId, n: count() }).from(flitoTickets)
    .where(and(inArray(flitoTickets.asignableId, ids), ne(flitoTickets.estado, 'resuelto'))).groupBy(flitoTickets.asignableId);
  return new Map(filas.map((f) => [f.id!, f.n]));
}

/** Para asignar en la consola. Sin correo: no hace falta para elegir. */
export async function opcionesAsignables(): Promise<TicketAsignableOpcionDto[]> {
  const filas = await db.select({
    id: flitoTicketAsignables.id, nombre: nombreAsignable, sector: flitoTicketAsignables.sector, usuarioId: flitoTicketAsignables.usuarioId,
  }).from(flitoTicketAsignables).leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId))
    .where(asignableActivo).orderBy(asc(nombreAsignable), asc(flitoTicketAsignables.id)).limit(MAX_OPCIONES);
  const [acceso, abiertos] = await Promise.all([accesos(), abiertosPor(filas.map((f) => f.id))]);
  return filas.map(({ usuarioId, ...f }) => ({ ...f, acceso: acceso(usuarioId), abiertos: abiertos.get(f.id) ?? 0 }));
}

const libre = () => notExists(db.select({ uno: sql`1` }).from(flitoTicketAsignables).where(eq(flitoTicketAsignables.usuarioId, users.id)));

async function leer(donde: SQL | undefined, limite: number, salto: number): Promise<TicketAsignableDto[]> {
  const filas = await db.select({
    id: flitoTicketAsignables.id, nombre: nombreAsignable, correo: correoAsignable, sector: flitoTicketAsignables.sector,
    usuarioId: flitoTicketAsignables.usuarioId, activo: asignableActivo,
  }).from(flitoTicketAsignables).leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId))
    .where(donde).orderBy(asc(nombreAsignable), asc(flitoTicketAsignables.id)).limit(limite).offset(salto);

  const correos = filas.filter((f) => f.usuarioId === null && f.correo !== null).map((f) => f.correo!.toLowerCase());
  const [acceso, abiertos, cuentas] = await Promise.all([
    accesos(),
    abiertosPor(filas.map((f) => f.id)),
    correos.length === 0 ? [] : db.select({ id: users.id, nombre: users.name, correo: users.email }).from(users)
      .where(and(inArray(sql`lower(${users.email})`, correos), cuentaViva, libre())).orderBy(asc(users.id)),
  ]);
  return filas.map((f) => {
    // Con dos cuentas del mismo correo no se sugiere ninguna: no hay forma de saber cuál es.
    const iguales = f.usuarioId === null ? cuentas.filter((c) => c.correo!.toLowerCase() === f.correo?.toLowerCase()) : [];
    return {
      ...f,
      acceso: acceso(f.usuarioId),
      abiertos: abiertos.get(f.id) ?? 0,
      cuentaSugerida: iguales.length === 1 ? { id: iguales[0]!.id, nombre: iguales[0]!.nombre } : null,
    };
  });
}

const leerUno = async (id: string): Promise<TicketAsignableDto> => {
  const [fila] = await leer(eq(flitoTicketAsignables.id, id), 1, 0);
  if (!fila) throw new TicketNoEncontradoError('La persona no está en el directorio.');
  return fila;
};

export async function buscarAsignables(
  f: { texto?: string; cuenta?: 'con_cuenta' | 'sin_cuenta'; pagina: number; tamano: number },
): Promise<TicketAsignablesPaginaDto> {
  const p = f.texto ? patron(f.texto) : null;
  const donde = and(
    p ? or(ilike(nombreAsignable, p), ilike(correoAsignable, p), ilike(flitoTicketAsignables.sector, p)) : undefined,
    f.cuenta === 'con_cuenta' ? isNotNull(flitoTicketAsignables.usuarioId) : undefined,
    f.cuenta === 'sin_cuenta' ? isNull(flitoTicketAsignables.usuarioId) : undefined,
  );
  const [{ n }] = await db.select({ n: count() }).from(flitoTicketAsignables)
    .leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId)).where(donde) as [{ n: number }];
  return { filas: await leer(donde, f.tamano, (f.pagina - 1) * f.tamano), total: n, pagina: f.pagina, tamano: f.tamano };
}

/** Cuentas que aún se pueden vincular. */
export async function buscarCuentas(texto: string): Promise<TicketCuentaDto[]> {
  const p = patron(texto);
  return db.select({ id: users.id, nombre: users.name, correo: users.email }).from(users)
    .where(and(cuentaViva, libre(), or(ilike(users.name, p), ilike(users.email, p), ilike(users.username, p))))
    .orderBy(asc(users.name), asc(users.id)).limit(MAX_CUENTAS);
}

async function exigirCuenta(usuarioId: number): Promise<{ nombre: string }> {
  const [cuenta] = await db.select({ nombre: users.name }).from(users).where(and(eq(users.id, usuarioId), cuentaViva));
  if (!cuenta) throw new TicketReferenciaError('usuarioId', 'La cuenta no existe o está inactiva.');
  return cuenta;
}

const vinculada = () => new TicketConflictoError('cuenta_ya_vinculada', 'Esa cuenta ya pertenece a otra persona del directorio.');
const correoRepetido = () => new TicketConflictoError('duplicado', 'Ya hay una persona con ese correo en el directorio.');

export async function crearAsignable(body: CrearAsignableBody, actorId: number): Promise<TicketAsignableDto> {
  const conCuenta = 'usuarioId' in body;
  const valores = conCuenta
    ? { usuarioId: body.usuarioId, nombre: (await exigirCuenta(body.usuarioId)).nombre, sector: body.sector, vinculadoEn: new Date(), vinculadoPorId: actorId }
    : body;
  const [fila] = await db.insert(flitoTicketAsignables).values(valores).onConflictDoNothing().returning({ id: flitoTicketAsignables.id });
  if (!fila) throw conCuenta ? vinculada() : correoRepetido();
  return leerUno(fila.id);
}

export async function editarAsignable(id: string, cambios: EditarAsignableBody): Promise<TicketAsignableDto> {
  const deLaCuenta = cambios.nombre !== undefined || cambios.correo !== undefined;
  try {
    const fila = await db.transaction(async (tx) => {
      const [antes] = await tx.select({ correo: flitoTicketAsignables.correo }).from(flitoTicketAsignables)
        .where(eq(flitoTicketAsignables.id, id)).for('no key update');
      const [f] = await tx.update(flitoTicketAsignables).set(cambios)
        .where(and(eq(flitoTicketAsignables.id, id), deLaCuenta ? isNull(flitoTicketAsignables.usuarioId) : undefined))
        .returning({ id: flitoTicketAsignables.id });
      if (!f) return f;
      if (cambios.activo === false) await revocarEnlacesDe(tx, id, 'desactivado');
      else if (cambios.correo !== undefined && cambios.correo.toLowerCase() !== antes!.correo?.toLowerCase()) await reenviarEnlacesDe(tx, id);
      return f;
    });
    const actual = await leerUno(id);
    if (!fila) throw new TicketConflictoError('datos_de_la_cuenta', 'El nombre y el correo de esta persona se cambian en su cuenta de FLITO.');
    return actual;
  } catch (e) {
    throw esCodigoPg(e, '23505') ? correoRepetido() : e;
  }
}

/** Misma fila: tickets y bitácora apuntan aquí, así que el historial no cambia. */
export async function vincularAsignable(id: string, usuarioId: number, actorId: number): Promise<TicketAsignableDto> {
  await exigirCuenta(usuarioId);
  const conAcceso = await puedenVer();
  try {
    const fila = await db.transaction(async (tx) => {
      const [f] = await tx.update(flitoTicketAsignables)
        .set({ usuarioId, vinculadoEn: new Date(), vinculadoPorId: actorId })
        .where(and(eq(flitoTicketAsignables.id, id), isNull(flitoTicketAsignables.usuarioId))).returning({ id: flitoTicketAsignables.id });
      if (f) {
        if (!conAcceso.has(usuarioId)) await reenviarEnlacesDe(tx, id);
        await vaciarEnlacesDe(tx, id);
      }
      return f;
    });
    const actual = await leerUno(id);
    if (!fila) throw new TicketConflictoError('cuenta_ya_vinculada', 'Esta persona ya tiene una cuenta vinculada.');
    return actual;
  } catch (e) {
    throw esCodigoPg(e, '23505') ? vinculada() : e;
  }
}

// ── Para asignar ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Bloqueo compartido: quien la está desactivando espera, y revoca también el enlace de esta asignación. */
export async function exigirAsignableActivo(tx: Tx, id: string): Promise<void> {
  const [fila] = await tx.select({ activo: asignableActivo }).from(flitoTicketAsignables)
    .leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId)).where(eq(flitoTicketAsignables.id, id))
    .for('share', { of: flitoTicketAsignables });
  if (!fila) throw new TicketReferenciaError('asignableId', 'La persona no está en el directorio.');
  if (!fila.activo) throw new TicketConflictoError('asignable_inactivo', 'Esa persona está inactiva. Elija a otra.');
}

/** La fila del directorio de quien toma el ticket; la crea la primera vez. */
export async function asignableDeUsuario(tx: Tx, usuarioId: number): Promise<string> {
  const buscar = async () => (await tx.select({ id: flitoTicketAsignables.id }).from(flitoTicketAsignables)
    .where(eq(flitoTicketAsignables.usuarioId, usuarioId)))[0];
  let fila = await buscar();
  if (!fila) {
    const [cuenta] = await tx.select({ nombre: users.name }).from(users).where(eq(users.id, usuarioId));
    if (!cuenta) throw new TicketReferenciaError('aMi', 'Su cuenta no existe.');
    await tx.insert(flitoTicketAsignables)
      .values({ usuarioId, nombre: cuenta.nombre, vinculadoEn: new Date(), vinculadoPorId: usuarioId }).onConflictDoNothing();
    fila = await buscar();
  }
  await exigirAsignableActivo(tx, fila!.id);
  return fila!.id;
}
