// Lo que la consola muestra de los correos sin enviar nada (Épica #15202, UX §4.2 y §7): cómo le llegaría un mensaje a quien reportó, y qué
// pasó con los que ya se pidieron.
//
// RN-TCK-68 · La vista previa usa la misma función que arma el envío (`armarAlCliente`): no puede decir otra cosa. No guarda ni encola nada.
// RN-TCK-69 · La pantalla no promete un correo que no va a llegar: si no hay dirección, no se escribe a ese dominio o falta configurar el
//   envío, se dice antes de pedirlo y también mientras espera en la cola.
// RN-TCK-70 · De un correo se muestran su estado, un código propio y la fecha. Nunca la dirección ni lo que respondió el servidor de correo.
// RN-TCK-72 · Cada mensaje al cliente dice qué pasó con SU correo. El que no pidió correo no aparece: no se puede dar por recibido.
import { and, desc, eq, or } from 'drizzle-orm';
import type {
  TicketAcceso, TicketCorreoCodigo, TicketCorreoDto, TicketCorreoImpedimento, TicketCorreoMensajeDto, TicketCorreoVistaDto, TicketDetalleDto,
  TicketEnlaceEstadoDto, TicketEstado, VistaCorreoTicketBody,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoTicketCorreos } from '../../db/schema.js';
import { armarAlCliente, dominioPermitido, leerParaCliente, type Omision } from './flito-tickets.correos.armado.js';
import { remitenteListo } from './flito-tickets.correos.js';
import { esSuCorreo } from './flito-tickets.enlaces.js';
import { TicketNoEncontradoError } from './flito-tickets.errors.js';
import { exigirAbierto } from './flito-tickets.estados.js';

const c = flitoTicketCorreos;

/** `listo`: hay desde dónde enviar (`remitenteListo`). */
function impedimento(para: string | null, listo: boolean): TicketCorreoImpedimento | null {
  if (!para) return 'sin_correo';
  if (!listo) return 'envio_apagado';
  return dominioPermitido(para) ? null : 'dominio_no_permitido';
}

// ── Vista previa ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Con el ticket resuelto, el mismo 409 que daría enviarlo. */
export async function vistaDelCorreo(id: string, b: VistaCorreoTicketBody): Promise<TicketCorreoVistaDto & { numero: number }> {
  const f = await leerParaCliente(id);
  if (!f) throw new TicketNoEncontradoError();
  const { para, ...ticket } = f;
  exigirAbierto(ticket);
  const { asunto, text } = armarAlCliente(b.plantilla, ticket, b.mensajePublico);
  return { numero: ticket.numero, para, asunto, texto: text, impedimento: impedimento(para, await remitenteListo() !== null) };
}

// ── Qué pasó con ellos ───────────────────────────────────────────────────────────────────────────────────────────────

const PROPIOS: ReadonlySet<string> = new Set<Omision | 'error_interno' | 'sin_confirmar'>([
  'sin_correo', 'sin_texto', 'dominio_no_permitido', 'tope_direccion', 'ya_no_aplica', 'otro_responsable', 'responsable_inactivo', 'sin_enlace',
  'error_interno', 'sin_confirmar',
]);
/** Los dos que deja la cola cuando falta configurar algo: mientras siga así lo dice `impedimento`; después, ya no es cierto. */
const PASAJEROS: ReadonlySet<string> = new Set(['smtp_no_config', 'sin_from']);

function codigoPublico(codigo: string | null): TicketCorreoCodigo | null {
  if (codigo === null || PASAJEROS.has(codigo)) return null;
  return PROPIOS.has(codigo) ? codigo as TicketCorreoCodigo : 'error_envio';
}

export interface DuenosDelCorreo { id: string; reportanteCorreo: string | null; asignableId: string | null; responsableCorreo: string | null }

/** El último a cada uno y el de cada mensaje al cliente. La dirección que se compara es la de hoy: es a la que saldría. */
export async function correosDelTicket(t: DuenosDelCorreo): Promise<TicketDetalleDto['correos']> {
  const filas = await db.select({
    plantilla: c.plantilla, destinatario: c.destinatario, estado: c.estado, codigo: c.ultimoCodigo, creadoEn: c.creadoEn, tomadoEn: c.tomadoEn,
    enviadoEn: c.enviadoEn, eventoId: c.eventoId,
  }).from(c).where(and(eq(c.ticketId, t.id), or(eq(c.destinatario, 'cliente'), t.asignableId ? eq(c.asignableId, t.asignableId) : undefined)))
    .orderBy(desc(c.creadoEn), desc(c.id));
  const cliente = filas.find((f) => f.destinatario === 'cliente');
  const responsable = filas.find((f) => f.destinatario === 'asignado');
  const listo = filas.some((f) => f.estado === 'pendiente') && await remitenteListo() !== null;

  const aDto = (f: (typeof filas)[number], para: string | null): TicketCorreoDto => {
    const { plantilla, estado } = f;
    const codigo = codigoPublico(f.codigo);
    if (estado === 'pendiente') return { plantilla, estado: 'esperando', codigo: impedimento(para, listo) ?? codigo, fecha: f.creadoEn.toISOString() };
    if (estado === 'enviado') return { plantilla, estado, codigo: null, fecha: f.enviadoEn!.toISOString() };
    return { plantilla, estado: 'no_salio', codigo, fecha: (f.tomadoEn ?? f.creadoEn).toISOString() };
  };
  // La clave de la cola (`<plantilla>:<evento>`) ya deja uno por mensaje; si hubiera más, vale el más reciente, que viene primero.
  const mensajes = new Map<string, TicketCorreoMensajeDto>();
  for (const f of filas) {
    const { plantilla, eventoId } = f;
    if (f.destinatario !== 'cliente' || (plantilla !== 'avance' && plantilla !== 'resuelto') || !eventoId || mensajes.has(eventoId)) continue;
    mensajes.set(eventoId, { ...aDto(f, t.reportanteCorreo), plantilla, eventoId });
  }
  return {
    cliente: cliente ? aDto(cliente, t.reportanteCorreo) : null,
    responsable: responsable ? aDto(responsable, t.responsableCorreo) : null,
    mensajes: [...mensajes.values()],
  };
}

export interface DuenoDelEnlace {
  estado: TicketEstado;
  responsable: { activo: boolean; acceso: TicketAcceso } | null;
  responsableCorreo: string | null;
  /** El enlace sin revocar del ticket; `enlaceId` NULL si no queda ninguno, que es lo que pasa tras revocarlo a mano. */
  enlaceId: string | null; correoHash: string | null; venceEn: Date | null;
}

/** NULL si el responsable no lo necesita. */
export function estadoDelEnlace(t: DuenoDelEnlace): TicketEnlaceEstadoDto | null {
  if (t.estado === 'resuelto' || !t.responsable?.activo || t.responsable.acceso === 'con_acceso') return null;
  if (t.enlaceId === null) return { estado: 'revocado', venceEn: null };
  if (!t.venceEn) return { estado: 'sin_enviar', venceEn: null };
  if (!esSuCorreo({ correoHash: t.correoHash, correo: t.responsableCorreo })) return { estado: 'revocado', venceEn: null };
  return { estado: t.venceEn.getTime() <= Date.now() ? 'vencido' : 'vigente', venceEn: t.venceEn.toISOString() };
}
