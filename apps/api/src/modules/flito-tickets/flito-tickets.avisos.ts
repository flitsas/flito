// A quién se le cuenta cada suceso de un ticket (Épica #15202, §8.4). Escribe la campana y encola el correo en la MISMA transacción de la
// acción: si no se guardó el cambio, no hay aviso.
//
//   Suceso                                   Quien reportó        Responsable          Equipo de Soporte
//   creado                                   correo               —                    campana agrupada cada 10 min
//   asignado o reasignado                    —                    campana y correo     —
//   estado o prioridad cambiados por otro    —                    campana y correo     —
//   nota interna de otro                     —                    campana              —
//   respuesta pública del equipo             correo, SI se pide   —                    —
//   resuelto                                 correo               campana y correo     —
//   respuesta del asignado con enlace        —                    —                    campana de quien lo asignó
//
// RN-TCK-41 · Nadie recibe aviso de lo que hizo él mismo. La confirmación a quien reporta no es un aviso: siempre va.
// RN-TCK-42 · Campana, solo a quien puede abrir la consola. Los demás reciben correo con enlace: lo decide quien envía.
// RN-TCK-43 · Una acción, un aviso por persona: asignar un ticket nuevo también cambia su estado y no avisa dos veces.
import { and, desc, eq, gte, lt } from 'drizzle-orm';
import type { TipoAvisoTicket } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoTicketAsignables, flitoTicketEventos, flitoTickets, users } from '../../db/schema.js';
import { encolarAvisosTicket, type AvisoTicket } from '../flito-avisos/flito-avisos.tickets.js';
import type { ActorTicket, EventoGuardado, Tx } from './flito-tickets.bitacora.js';
import { encolarCorreo } from './flito-tickets.correos.js';
import { asignableActivo, equipoDeSoporte } from './flito-tickets.directorio.js';
import { emitirEnlace, enlaceVivo, revocarEnlaceDelTicket } from './flito-tickets.enlaces.js';

export interface Suceso {
  ticketId: string;
  /** El responsable DESPUÉS de la acción. */
  asignableId: string | null;
  actor: ActorTicket;
  eventos: readonly EventoGuardado[];
  /** `puedenVer()`, leído antes de abrir la transacción: dentro pediría otra conexión con el ticket bloqueado. */
  conAcceso: ReadonlySet<number>;
  avisarCliente?: boolean;
}

export async function avisar(tx: Tx, s: Suceso): Promise<void> {
  const { ticketId, asignableId, eventos } = s;
  const de = (tipo: EventoGuardado['tipo']) => eventos.find((x) => x.tipo === tipo);
  const alCliente = (plantilla: 'creado' | 'avance' | 'resuelto', eventoId: string) =>
    encolarCorreo(tx, { clave: `${plantilla}:${eventoId}`, plantilla, destinatario: 'cliente', ticketId, eventoId });

  const creado = de('creado');
  const resuelto = de('resuelto');
  const respuesta = de('respuesta_publica');
  if (creado) await alCliente('creado', creado.id);
  if (respuesta && s.avisarCliente) await alCliente('avance', respuesta.id);
  if (resuelto) await alCliente('resuelto', resuelto.id);

  // El enlace sigue a la asignación, haya o no a quién avisarle (RN-TCK-39).
  const asignacion = de('asignacion');
  let enlaceId: string | null = null;
  if (resuelto) await revocarEnlaceDelTicket(tx, ticketId, 'resuelto');
  else if (asignableId && (asignacion || de('reabierto'))) enlaceId = await emitirEnlace(tx, ticketId, asignableId, 'reasignado');

  if (!asignableId) return;
  const cambio = eventos.find((x) => x.campo === 'estado' || x.campo === 'prioridad');
  const suceso = asignacion ?? cambio ?? de('nota_interna');
  if (!suceso) return;
  const [r] = await tx.select({ usuarioId: flitoTicketAsignables.usuarioId, activo: asignableActivo }).from(flitoTicketAsignables)
    .leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId)).where(eq(flitoTicketAsignables.id, asignableId));
  const fueEl = s.actor.tipo === 'usuario' && s.actor.usuarioId === r!.usuarioId;
  if (!r!.activo || fueEl) return;

  const tipo: TipoAvisoTicket = asignacion ? 'ticket_asignado' : 'ticket_cambio';
  if (r!.usuarioId !== null && s.conAcceso.has(r!.usuarioId)) {
    await encolarAvisosTicket(tx, [{ usuarioId: r!.usuarioId, tipo, clave: `${tipo}:${ticketId}:${suceso.id}`, ticketId }]);
  }
  if (suceso.tipo === 'nota_interna') return;
  const plantilla = asignacion ? 'asignado' : 'cambio';
  await encolarCorreo(tx, {
    clave: `${plantilla}:${suceso.id}`, plantilla, destinatario: 'asignado', ticketId, eventoId: suceso.id, asignableId,
    enlaceId: enlaceId ?? await enlaceVivo(tx, ticketId),
  });
}

/**
 * Respondió el asignado con su enlace. Como él es el responsable, se le cuenta a quien le asignó el ticket; si ya no está en el equipo,
 * a todo el equipo. `equipo`: `equipoDeSoporte()`, leído antes de la transacción.
 */
export async function avisarRespuestaDelAsignado(
  tx: Tx, s: { ticketId: string; eventoId: string; usuarioId: number | null; equipo: ReadonlySet<number> },
): Promise<void> {
  const v = flitoTicketEventos;
  const [asignacion] = await tx.select({ por: v.actorUsuarioId }).from(v)
    .where(and(eq(v.ticketId, s.ticketId), eq(v.tipo, 'asignacion'))).orderBy(desc(v.orden)).limit(1);
  const por = asignacion?.por;
  const destinos = por && s.equipo.has(por) ? [por] : [...s.equipo];
  await encolarAvisosTicket(tx, destinos.filter((id) => id !== s.usuarioId).map((usuarioId) => ({
    usuarioId, tipo: 'ticket_respuesta', clave: `ticket_respuesta:${s.ticketId}:${s.eventoId}`, ticketId: s.ticketId,
  })));
}

// ── «Llegaron N tickets nuevos», uno cada 10 minutos ─────────────────────────────────────────────────────────────────
const VENTANA_MS = 10 * 60_000;
/** Lo que se espera tras cerrar una ventana: una creación en curso todavía puede confirmar con hora de antes. */
const GRACIA_MS = 60_000;
/** Lo que se recupera tras un reinicio. */
const ATRAS_MS = 60 * 60_000;
let hechoHasta = 0;

/** Solo tests. */
export function reiniciarVentanas(): void { hechoHasta = 0; }

/** Lo llama el cron. Dos procesos no repiten el aviso: la clave es la ventana. Quien creó un ticket no lo cuenta (RN-TCK-41). */
export async function avisarTicketsNuevos(ahora: Date = new Date()): Promise<number> {
  const hasta = Math.floor((ahora.getTime() - GRACIA_MS) / VENTANA_MS) * VENTANA_MS;
  const desde = Math.max(hechoHasta, hasta - ATRAS_MS);
  if (desde >= hasta) return 0;
  const t = flitoTickets;
  const nuevos = await db.select({ id: t.id, creadoEn: t.creadoEn, por: t.creadoPorId }).from(t)
    .where(and(gte(t.creadoEn, new Date(desde)), lt(t.creadoEn, new Date(hasta))));
  const porVentana = new Map<number, typeof nuevos>();
  for (const n of nuevos) {
    const v = Math.floor(n.creadoEn.getTime() / VENTANA_MS);
    porVentana.set(v, [...porVentana.get(v) ?? [], n]);
  }
  const equipo = nuevos.length ? await equipoDeSoporte() : [];
  const avisos: AvisoTicket[] = [];
  for (const [ventana, tickets] of porVentana) {
    for (const usuarioId of equipo) {
      const suyos = tickets.filter((x) => x.por !== usuarioId);
      if (suyos.length === 0) continue;
      avisos.push({
        usuarioId, tipo: 'tickets_nuevos', clave: `tickets_nuevos:${ventana}`, ticketId: suyos.length === 1 ? suyos[0]!.id : null, cantidad: suyos.length,
      });
    }
  }
  await encolarAvisosTicket(db, avisos);
  hechoHasta = hasta;
  return avisos.length;
}
