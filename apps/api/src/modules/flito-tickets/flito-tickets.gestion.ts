// Lo que se le hace a un ticket ya creado (Épica #15202, §5).
//
// RN-TCK-19 · Toda acción, menos la nota interna, envía la `version` que leyó. Si alguien cambió el ticket antes, 409
//   `ticket_cambio` con el estado y la versión actuales, y no se guarda nada.
// RN-TCK-20 · Sobre un ticket resuelto solo se puede anotar y reabrir.
// RN-TCK-21 · Resolver exige un mensaje público. La nota interna va aparte, como su propio evento.
// RN-TCK-22 · Asignar un ticket nuevo lo pasa a En gestión; uno En espera sigue esperando.
// RN-TCK-61 · Los avisos salen de los eventos de la acción, en su misma transacción (`flito-tickets.avisos.ts`). El mensaje al cliente solo
//   va por correo si quien responde lo pide.
import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type {
  AsignarTicketBody, CambiarEstadoTicketBody, ClasificarTicketBody, NotaTicketBody, ReabrirTicketBody, ResolverTicketBody,
  ResponderTicketBody, TicketMutadoDto, TicketReferenciaDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoTicketAsignables, flitoTicketCorreos, flitoTicketModulos, flitoTicketReferencias, flitoTickets } from '../../db/schema.js';
import { avisar } from './flito-tickets.avisos.js';
import { registrarEventos, type CampoTicket, type NuevoEvento, type Tx } from './flito-tickets.bitacora.js';
import { exigirActivo, resolverPrioridad } from './flito-tickets.catalogos.js';
import { encolarCorreo } from './flito-tickets.correos.js';
import { asignableDeUsuario, exigirAsignableActivo, puedenVer } from './flito-tickets.directorio.js';
import { adelantarCorreos, emitirEnlace, enlaceVivo, revocarEnlaceDelTicket, vaciarEnlace } from './flito-tickets.enlaces.js';
import { TicketCambioError, TicketConflictoError, TicketNoEncontradoError, TicketReferenciaError } from './flito-tickets.errors.js';
import { transitar, type CambioDeEstado, type Destino } from './flito-tickets.estados.js';
import { exigirCompania } from './flito-tickets.service.js';

type Ticket = typeof flitoTickets.$inferSelect;
type Cambios = Partial<Pick<Ticket, 'estado' | 'motivoEspera' | 'resueltoEn' | 'ciclo' | 'asignableId' | 'moduloId' | 'submoduloId'
  | 'tipoId' | 'areaId' | 'prioridad' | 'companiaId'>>;
interface Accion { cambios?: Cambios; eventos: NuevoEvento[]; avisarCliente?: boolean }

const MUTADO = {
  id: flitoTickets.id, numero: flitoTickets.numero, estado: flitoTickets.estado, motivoEspera: flitoTickets.motivoEspera,
  asignableId: flitoTickets.asignableId, version: flitoTickets.version,
} as const;

async function leer(tx: Tx, id: string): Promise<Ticket> {
  const [t] = await tx.select().from(flitoTickets).where(eq(flitoTickets.id, id));
  if (!t) throw new TicketNoEncontradoError();
  return t;
}

/** La única forma de cambiar un ticket: versión, cambio y bitácora en una transacción (RN-TCK-19). Sin eventos no hay cambio. */
async function mutar(
  id: string, version: number, usuarioId: number, accion: (tx: Tx, t: Ticket) => Accion | Promise<Accion>,
): Promise<TicketMutadoDto> {
  const conAcceso = await puedenVer();
  return db.transaction(async (tx) => {
    const t = await leer(tx, id);
    if (t.version !== version) throw new TicketCambioError(t.estado, t.version);
    const { cambios, eventos, avisarCliente } = await accion(tx, t);
    if (eventos.length === 0) {
      return { id: t.id, numero: t.numero, estado: t.estado, motivoEspera: t.motivoEspera, asignableId: t.asignableId, version: t.version };
    }
    const [mutado] = await tx.update(flitoTickets)
      .set({ ...cambios, version: sql`${flitoTickets.version} + 1`, actualizadoEn: sql`now()` })
      .where(and(eq(flitoTickets.id, id), eq(flitoTickets.version, version))).returning(MUTADO);
    if (!mutado) {
      const actual = await leer(tx, id);
      throw new TicketCambioError(actual.estado, actual.version);
    }
    const actor = { tipo: 'usuario' as const, usuarioId };
    const guardados = await registrarEventos(tx, id, actor, eventos);
    await avisar(tx, { ticketId: id, asignableId: mutado.asignableId, actor, eventos: guardados, conAcceso, avisarCliente });
    return mutado;
  });
}

function exigirAbierto(t: Ticket): void {
  if (t.estado === 'resuelto') throw new TicketConflictoError('ticket_resuelto', 'El ticket ya está resuelto. Reábralo para seguir trabajando en él.');
}

function cambiarEstado(t: Ticket, destino: Destino): { cambios: CambioDeEstado; eventos: NuevoEvento[] } {
  const cambios = transitar(t, destino, new Date());
  const eventos: NuevoEvento[] = [{ tipo: 'estado', campo: 'estado', anterior: t.estado, nuevo: cambios.estado }];
  if (cambios.motivoEspera !== t.motivoEspera) {
    eventos.push({ tipo: 'estado', campo: 'motivo_espera', anterior: t.motivoEspera, nuevo: cambios.motivoEspera });
  }
  return { cambios, eventos };
}

export const cambiarEstadoTicket = (id: string, b: CambiarEstadoTicketBody, usuarioId: number): Promise<TicketMutadoDto> =>
  mutar(id, b.version, usuarioId, (_tx, t) => {
    exigirAbierto(t);
    return cambiarEstado(t, b.estado === 'en_espera' ? { estado: 'en_espera', motivo: b.motivoEspera! } : { estado: 'en_gestion' });
  });

export const asignarTicket = (id: string, b: AsignarTicketBody, usuarioId: number): Promise<TicketMutadoDto> =>
  mutar(id, b.version, usuarioId, async (tx, t) => {
    exigirAbierto(t);
    const asignableId = 'aMi' in b ? await asignableDeUsuario(tx, usuarioId) : b.asignableId;
    if (asignableId === t.asignableId && b.mensaje === undefined) return { eventos: [] };
    if (!('aMi' in b)) await exigirAsignableActivo(tx, asignableId);
    const asignacion: NuevoEvento = { tipo: 'asignacion', campo: 'responsable', anterior: t.asignableId, nuevo: asignableId, texto: b.mensaje };
    if (t.estado !== 'nuevo') return { cambios: { asignableId }, eventos: [asignacion] };
    const { cambios, eventos } = cambiarEstado(t, { estado: 'en_gestion' });
    return { cambios: { ...cambios, asignableId }, eventos: [asignacion, ...eventos] };
  });

export const responderTicket = (id: string, b: ResponderTicketBody, usuarioId: number): Promise<TicketMutadoDto> =>
  mutar(id, b.version, usuarioId, (_tx, t) => {
    exigirAbierto(t);
    return { eventos: [{ tipo: 'respuesta_publica', texto: b.mensajePublico }], avisarCliente: b.avisarCliente };
  });

/** El evento público lleva solo el mensaje; de qué estado venía queda en el evento interno de estado. */
export const resolverTicket = (id: string, b: ResolverTicketBody, usuarioId: number): Promise<TicketMutadoDto> =>
  mutar(id, b.version, usuarioId, (_tx, t) => {
    exigirAbierto(t);
    const { cambios, eventos } = cambiarEstado(t, { estado: 'resuelto' });
    eventos.push({ tipo: 'resuelto', texto: b.mensajePublico });
    if (b.notaInterna !== undefined) eventos.push({ tipo: 'nota_interna', texto: b.notaInterna });
    return { cambios, eventos };
  });

/** Conserva el responsable y empieza un ciclo nuevo. */
export const reabrirTicket = (id: string, b: ReabrirTicketBody, usuarioId: number): Promise<TicketMutadoDto> =>
  mutar(id, b.version, usuarioId, (_tx, t) => {
    if (t.estado !== 'resuelto') throw new TicketConflictoError('transicion_no_permitida', 'Solo se puede reabrir un ticket resuelto.');
    const { cambios, eventos } = cambiarEstado(t, { estado: 'en_gestion' });
    return { cambios, eventos: [...eventos, { tipo: 'reabierto', texto: b.motivo }] };
  });

/** Solo agrega: dos personas pueden anotar a la vez, también en un ticket resuelto. */
export async function anotarTicket(id: string, b: NotaTicketBody, usuarioId: number): Promise<TicketMutadoDto> {
  const conAcceso = await puedenVer();
  return db.transaction(async (tx) => {
    const [t] = await tx.select(MUTADO).from(flitoTickets).where(eq(flitoTickets.id, id));
    if (!t) throw new TicketNoEncontradoError();
    const actor = { tipo: 'usuario' as const, usuarioId };
    const eventos = await registrarEventos(tx, id, actor, [{ tipo: 'nota_interna', texto: b.nota }]);
    await avisar(tx, { ticketId: id, asignableId: t.asignableId, actor, eventos, conAcceso });
    return t;
  });
}

// ── El enlace del responsable que no entra a la consola ──────────────────────────────────────────────────────────────

async function bloquear(tx: Tx, id: string): Promise<TicketMutadoDto> {
  const [t] = await tx.select(MUTADO).from(flitoTickets).where(eq(flitoTickets.id, id)).for('no key update');
  if (!t) throw new TicketNoEncontradoError();
  return t;
}

/**
 * El enlace anterior deja de servir ya; el nuevo llega por correo. Si había uno esperando un reintento, sale ese y no se encola otro. Si uno se
 * está enviando, no se cambia nada: el enlace que lleva quedaría muerto.
 */
export async function reenviarEnlace(id: string): Promise<TicketMutadoDto> {
  const conAcceso = await puedenVer();
  return db.transaction(async (tx) => {
    const t = await bloquear(tx, id);
    if (t.estado === 'resuelto') throw new TicketConflictoError('ticket_resuelto', 'El ticket ya está resuelto: no necesita enlace.');
    if (!t.asignableId) throw new TicketConflictoError('sin_responsable', 'El ticket no tiene responsable. Asígnelo primero.');
    await exigirAsignableActivo(tx, t.asignableId);
    const [persona] = await tx.select({ usuarioId: flitoTicketAsignables.usuarioId }).from(flitoTicketAsignables)
      .where(eq(flitoTicketAsignables.id, t.asignableId));
    if (persona!.usuarioId !== null && conAcceso.has(persona!.usuarioId)) {
      throw new TicketConflictoError('responsable_con_acceso', 'Esa persona entra con su cuenta de FLITO: no necesita enlace.');
    }
    const vivo = await enlaceVivo(tx, id);
    const c = flitoTicketCorreos;
    if (vivo) {
      const adelantado = await adelantarCorreos(tx, [{ enlaceId: vivo, ticketId: id }], 'asignado');
      const enEnvio = await tx.select({ plantilla: c.plantilla }).from(c)
        .where(and(eq(c.ticketId, id), eq(c.enlaceId, vivo), eq(c.estado, 'pendiente'), isNotNull(c.tomadoPor)));
      if (adelantado.size > 0 && enEnvio.length === 0) await vaciarEnlace(tx, vivo);
      if (adelantado.size > 0 || enEnvio.some((x) => x.plantilla === 'asignado')) return t;
    }
    const enlaceId = await emitirEnlace(tx, id, t.asignableId, 'reemplazado');
    await encolarCorreo(tx, {
      clave: `reenvio:${randomUUID()}`, plantilla: 'asignado', destinatario: 'asignado', ticketId: id, asignableId: t.asignableId, enlaceId,
    });
    return t;
  });
}

/** Deja de servir en el momento, y el correo que estuviera en cola ya no sale. Repetirlo no cambia nada. */
export async function revocarEnlace(id: string): Promise<TicketMutadoDto> {
  return db.transaction(async (tx) => {
    const t = await bloquear(tx, id);
    await revocarEnlaceDelTicket(tx, id, 'manual');
    return t;
  });
}

// ── Clasificación ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Bloqueo compartido: una fusión en curso espera a este ticket y lo mueve. */
async function exigirModulo(tx: Tx, id: string, sistemaId: string, padreId: string | null): Promise<void> {
  const m = flitoTicketModulos;
  const [fila] = await tx.select({ estado: m.estado }).from(m).where(and(
    eq(m.id, id), eq(m.sistemaId, sistemaId), padreId ? eq(m.padreId, padreId) : isNull(m.padreId), isNull(m.fusionadoEnId))).for('share');
  if (fila && fila.estado !== 'oculto') return;
  throw padreId
    ? new TicketReferenciaError('submoduloId', 'El submódulo no existe en ese módulo o ya no se usa.')
    : new TicketReferenciaError('moduloId', 'El módulo no existe en el sistema del ticket o ya no se usa.');
}

/** Bloquea el ticket antes de tocar sus referencias: van en otra tabla y dos personas a la vez chocarían en su UNIQUE. */
async function reemplazarReferencias(tx: Tx, { id: ticketId, version }: Ticket, nuevas: TicketReferenciaDto[]): Promise<boolean> {
  const [actual] = await tx.select(MUTADO).from(flitoTickets).where(eq(flitoTickets.id, ticketId)).for('no key update');
  if (actual!.version !== version) throw new TicketCambioError(actual!.estado, actual!.version);
  const r = flitoTicketReferencias;
  const actuales = await tx.select({ tipo: r.tipo, valor: r.valor }).from(r).where(eq(r.ticketId, ticketId)).orderBy(asc(r.valor));
  const clave = (rs: TicketReferenciaDto[]) => rs.map((x) => `${x.tipo}:${x.valor}`).sort().join('\n');
  if (clave(actuales) === clave(nuevas)) return false;
  await tx.delete(r).where(eq(r.ticketId, ticketId));
  if (nuevas.length) await tx.insert(r).values(nuevas.map((x) => ({ ticketId, tipo: x.tipo, valor: x.valor })));
  return true;
}

const comoTexto = (v: string | number | null): string | null => (v === null ? null : String(v));

/** Un evento por campo que de verdad cambia. Cambiar el módulo no cambia el área: las reglas solo se aplican al crear. */
export const clasificarTicket = (id: string, b: ClasificarTicketBody, usuarioId: number): Promise<TicketMutadoDto> =>
  mutar(id, b.version, usuarioId, async (tx, t) => {
    exigirAbierto(t);
    const eventos: NuevoEvento[] = [];
    const cambios: Cambios = {};
    const cambiar = <C extends keyof Cambios & keyof Ticket>(columna: C, campo: CampoTicket, nuevo: Cambios[C]) => {
      cambios[columna] = nuevo;
      eventos.push({
        tipo: 'clasificacion', campo, anterior: comoTexto(t[columna] as string | number | null), nuevo: comoTexto(nuevo as string | number | null),
      });
    };

    const moduloId = b.moduloId === undefined ? t.moduloId : b.moduloId;
    const mismoModulo = moduloId === t.moduloId;
    const submoduloId = b.submoduloId === undefined ? (mismoModulo ? t.submoduloId : null) : b.submoduloId;
    if (submoduloId !== null && moduloId === null) throw new TicketReferenciaError('submoduloId', 'Un submódulo necesita su módulo.');
    if (!mismoModulo) {
      if (moduloId) await exigirModulo(tx, moduloId, t.sistemaId, null);
      cambiar('moduloId', 'modulo', moduloId);
    }
    if (submoduloId !== t.submoduloId) {
      if (submoduloId) await exigirModulo(tx, submoduloId, t.sistemaId, moduloId);
      cambiar('submoduloId', 'submodulo', submoduloId);
    } else if (!mismoModulo && submoduloId) {
      throw new TicketReferenciaError('submoduloId', 'El submódulo no existe en ese módulo o ya no se usa.');
    }
    if (b.tipoId !== undefined && b.tipoId !== t.tipoId) {
      if (b.tipoId) await exigirActivo(tx, 'tipos', b.tipoId);
      cambiar('tipoId', 'tipo', b.tipoId);
    }
    if (b.areaId !== undefined && b.areaId !== t.areaId) {
      if (b.areaId) await exigirActivo(tx, 'areas', b.areaId);
      cambiar('areaId', 'area', b.areaId);
    }
    if (b.prioridad !== undefined && b.prioridad !== t.prioridad) cambiar('prioridad', 'prioridad', await resolverPrioridad(tx, b.prioridad));
    if (b.companiaId !== undefined && b.companiaId !== t.companiaId) {
      if (b.companiaId) await exigirCompania(tx, b.companiaId);
      cambiar('companiaId', 'compania', b.companiaId);
    }
    // El valor de una referencia lo escribe una persona: el evento dice que cambiaron, no cuáles.
    if (b.referencias && await reemplazarReferencias(tx, t, b.referencias)) eventos.push({ tipo: 'clasificacion', campo: 'referencias' });
    return { cambios, eventos };
  });
