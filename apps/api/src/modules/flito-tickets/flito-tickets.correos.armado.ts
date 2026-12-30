// De una fila de la cola a un correo listo para enviar (Épica #15202, §8.5): a quién, qué dice y si todavía corresponde.
//
// RN-TCK-53 · Lo que va al cliente se lee de una lista cerrada de columnas y SOLO de eventos públicos (§9.1).
// RN-TCK-54 · Lo que va al responsable se comprueba con el ticket bloqueado: sigue siendo él, está activo y, si necesita enlace, el suyo
//   no se revocó. Ahí mismo se genera el token y se guarda su hash con el de la dirección. Reasignar con el correo en cola no le escribe a
//   la persona anterior. La persona también queda bloqueada: corregir su correo ocurre antes o después, no en medio.
// RN-TCK-55 · Solo se escribe a los dominios de `TICKETS_CORREO_DOMINIOS_PRUEBA` (`*` = a todos). Se mira antes de generar el token: un
//   correo que no va a salir no invalida el enlace anterior. Y si falla al enviarse, `reponer` deja el enlace como estaba.
// RN-TCK-65 · Hasta 10 «Creado» por hora a una misma dirección (§6.3): la escribe cualquiera, y sin tope serviría para llenarle el buzón a
//   otra persona. El ticket entra igual. Se cuentan los anteriores a este, así que dos procesos deciden lo mismo.
import { and, count, eq, gt, isNull, lt, ne, sql } from 'drizzle-orm';
import { TICKET_ENLACE_DIAS } from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import {
  flitoTicketAsignables, flitoTicketEnlaces, flitoTicketEventos, flitoTicketPrioridades, flitoTickets, flitoTicketSistemas, flitoTicketTextos,
  flitoTicketCorreos, users,
} from '../../db/schema.js';
import type { Tx } from './flito-tickets.bitacora.js';
import { hashSecreto } from './flito-tickets.credenciales.js';
import { asignableActivo, correoAsignable, puedenVer } from './flito-tickets.directorio.js';
import { huellaCorreo, nuevoToken } from './flito-tickets.enlaces.js';
import { NOMBRE_ESTADO } from './flito-tickets.estados.js';
import {
  correoAsignado, correoAvance, correoCambio, correoCreado, correoResuelto, type Acceso, type CorreoArmado,
} from './flito-tickets.plantillas.js';

type Correo = typeof flitoTicketCorreos.$inferSelect;
export type Omision =
  | 'sin_correo' | 'sin_texto' | 'dominio_no_permitido' | 'tope_direccion' | 'ya_no_aplica' | 'otro_responsable' | 'responsable_inactivo' | 'sin_enlace';
/** `reponer`, solo si se cambió el token: lo deshace. Hay que llamarlo si el correo no salió. */
export type Preparado = { para: string; correo: CorreoArmado; reponer?: () => Promise<void> } | { omitir: Omision };

const DIA_MS = 86_400_000;
const HORA_MS = 3_600_000;
export const CREADOS_POR_HORA = 10;
const t = flitoTickets;

export function dominioPermitido(correo: string): boolean {
  const dominios = env.TICKETS_CORREO_DOMINIOS_PRUEBA;
  const [, dominio, sobra] = correo.split('@');
  return dominio !== undefined && sobra === undefined && (dominios === '*' || dominios.includes(dominio.toLowerCase()));
}

const base = () => env.PUBLIC_URL.replace(/\/+$/, '');

async function llegoAlTope(correo: Correo, para: string): Promise<boolean> {
  const c = flitoTicketCorreos;
  const [{ n }] = await db.select({ n: count() }).from(c).innerJoin(t, eq(t.id, c.ticketId)).where(and(
    eq(c.plantilla, 'creado'), ne(c.estado, 'omitido'), sql`lower(${t.reportanteCorreo}) = ${para.toLowerCase()}`,
    gt(c.creadoEn, new Date(correo.creadoEn.getTime() - HORA_MS)), lt(c.creadoEn, correo.creadoEn))) as [{ n: number }];
  return n >= CREADOS_POR_HORA;
}

/** Todo lo que un correo al cliente toma del ticket (RN-TCK-53). */
export async function leerParaCliente(ticketId: string) {
  const [f] = await db.select({
    numero: t.numero, titulo: t.titulo, estado: t.estado, sistema: flitoTicketSistemas.nombre, para: t.reportanteCorreo,
  }).from(t).innerJoin(flitoTicketSistemas, eq(flitoTicketSistemas.id, t.sistemaId)).where(eq(t.id, ticketId));
  return f;
}

/** El único sitio donde se arma un mensaje al cliente: lo usan el envío y la vista previa. */
export const armarAlCliente = (
  plantilla: 'avance' | 'resuelto', ticket: { numero: number; sistema: string; titulo: string | null }, mensaje: string,
): CorreoArmado => (plantilla === 'resuelto' ? correoResuelto : correoAvance)({ ...ticket, mensaje });

async function paraCliente(correo: Correo): Promise<Preparado> {
  const { para, ...ticket } = (await leerParaCliente(correo.ticketId))!;
  if (!para) return { omitir: 'sin_correo' };
  if (!dominioPermitido(para)) return { omitir: 'dominio_no_permitido' };
  if (correo.plantilla === 'creado') return await llegoAlTope(correo, para) ? { omitir: 'tope_direccion' } : { para, correo: correoCreado(ticket) };

  // Lo reabrieron antes de que saliera: se le avisa cuando se vuelva a resolver.
  if (correo.plantilla === 'resuelto' && ticket.estado !== 'resuelto') return { omitir: 'ya_no_aplica' };
  const [texto] = await db.select({ cuerpo: flitoTicketTextos.cuerpo }).from(flitoTicketEventos)
    .innerJoin(flitoTicketTextos, eq(flitoTicketTextos.id, flitoTicketEventos.textoId))
    .where(and(eq(flitoTicketEventos.id, correo.eventoId!), eq(flitoTicketEventos.visibilidad, 'publica')));
  if (!texto?.cuerpo) return { omitir: 'sin_texto' };
  return { para, correo: armarAlCliente(correo.plantilla === 'resuelto' ? 'resuelto' : 'avance', ticket, texto.cuerpo) };
}

const nombrePrioridad = async (tx: Tx, codigo: string): Promise<string> =>
  (await tx.select({ nombre: flitoTicketPrioridades.nombre }).from(flitoTicketPrioridades).where(eq(flitoTicketPrioridades.codigo, codigo)))[0]!.nombre;

/** El evento dice qué cambió, con códigos: aquí se vuelve una frase. */
async function fraseDelCambio(tx: Tx, numero: number, eventoId: string): Promise<string> {
  const [e] = await tx.select({ campo: flitoTicketEventos.campo, nuevo: flitoTicketEventos.valorNuevo }).from(flitoTicketEventos)
    .where(eq(flitoTicketEventos.id, eventoId));
  return e!.campo === 'prioridad'
    ? `La prioridad del ticket ${numero} cambió a «${await nombrePrioridad(tx, e!.nuevo!)}».`
    : `El ticket ${numero} pasó a «${NOMBRE_ESTADO[e!.nuevo as keyof typeof NOMBRE_ESTADO]}».`;
}

/** El token nuevo del enlace vivo de esta asignación; NULL si no hay o lo revocaron. El anterior deja de servir. */
async function tokenPara(tx: Tx, correo: Correo, para: string): Promise<{ token: string; reponer: () => Promise<void> } | null> {
  if (!correo.enlaceId) return null;
  const e = flitoTicketEnlaces;
  const [antes] = await tx.select({ tokenHash: e.tokenHash, correoHash: e.correoHash, emitidoEn: e.emitidoEn, venceEn: e.venceEn }).from(e)
    .where(and(eq(e.id, correo.enlaceId), eq(e.asignableId, correo.asignableId!), isNull(e.revocadoEn))).for('update');
  if (!antes) return null;
  const token = nuevoToken();
  const tokenHash = hashSecreto(token);
  const ahora = Date.now();
  await tx.update(e)
    .set({ tokenHash, correoHash: huellaCorreo(para), emitidoEn: new Date(ahora), venceEn: new Date(ahora + TICKET_ENLACE_DIAS * DIA_MS) })
    .where(eq(e.id, correo.enlaceId));
  return {
    token,
    // Solo si sigue siendo el de este intento: mientras se enviaba pudieron revocarlo, vaciarlo o emitir otro.
    reponer: async () => {
      await db.update(e).set(antes).where(and(eq(e.id, correo.enlaceId!), eq(e.tokenHash, tokenHash), isNull(e.revocadoEn)));
    },
  };
}

async function paraAsignado(correo: Correo): Promise<Preparado> {
  const conAcceso = await puedenVer(); // Fuera de la transacción: usa otra conexión.
  return db.transaction(async (tx): Promise<Preparado> => {
    const [f] = await tx.select({ numero: t.numero, titulo: t.titulo, estado: t.estado, prioridad: t.prioridad, sistemaId: t.sistemaId, asignableId: t.asignableId })
      .from(t).where(eq(t.id, correo.ticketId)).for('no key update');
    if (f!.asignableId !== correo.asignableId) return { omitir: 'otro_responsable' };
    const resuelto = f!.estado === 'resuelto';
    if (resuelto && correo.plantilla !== 'cambio') return { omitir: 'ya_no_aplica' };
    // En una consulta aparte: si hubo que esperar, la siguiente ya lee el correo y la cuenta nuevos.
    await tx.select({ id: flitoTicketAsignables.id }).from(flitoTicketAsignables).where(eq(flitoTicketAsignables.id, correo.asignableId!)).for('share');
    const [persona] = await tx.select({ para: correoAsignable, usuarioId: flitoTicketAsignables.usuarioId, activo: asignableActivo })
      .from(flitoTicketAsignables).leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId))
      .where(eq(flitoTicketAsignables.id, correo.asignableId!));
    const { para, usuarioId, activo } = persona!;
    if (!activo) return { omitir: 'responsable_inactivo' };
    if (!para) return { omitir: 'sin_correo' };
    if (!dominioPermitido(para)) return { omitir: 'dominio_no_permitido' };

    let acceso: Acceso = null;
    let reponer: (() => Promise<void>) | undefined;
    if (usuarioId !== null && conAcceso.has(usuarioId)) acceso = { tipo: 'consola', url: `${base()}/flito/soporte/tickets/${f!.numero}` };
    else if (!resuelto) {
      const nuevo = await tokenPara(tx, correo, para);
      if (!nuevo) return { omitir: 'sin_enlace' };
      reponer = nuevo.reponer;
      acceso = { tipo: 'enlace', url: `${base()}/soporte/asignado#${nuevo.token}` };
    }
    const [sistema] = await tx.select({ nombre: flitoTicketSistemas.nombre }).from(flitoTicketSistemas).where(eq(flitoTicketSistemas.id, f!.sistemaId));
    const datos = { numero: f!.numero, titulo: f!.titulo, sistema: sistema!.nombre, prioridad: await nombrePrioridad(tx, f!.prioridad), acceso };
    return {
      para,
      reponer,
      correo: correo.plantilla === 'cambio'
        ? correoCambio({ ...datos, cambio: await fraseDelCambio(tx, f!.numero, correo.eventoId!) })
        : correoAsignado(datos, correo.plantilla === 'renovacion'),
    };
  });
}

export const prepararCorreo = (correo: Correo): Promise<Preparado> =>
  (correo.destinatario === 'cliente' ? paraCliente(correo) : paraAsignado(correo));
