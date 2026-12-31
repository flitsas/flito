// La bitácora del ticket (Épica #15202, §4.3 y §9.1): la ÚNICA puerta a `flito_ticket_eventos` y `flito_ticket_textos`.
//
// RN-TCK-3 · La visibilidad la decide el tipo del evento, no quien llama: una nota, una asignación o una clasificación no
//   pueden salir públicas ni por descuido. La base lo repite con un CHECK.
// RN-TCK-4 · El evento guarda códigos o ids; el texto libre va en `flito_ticket_textos` y es lo único que se anonimiza. Los
//   nombres se resuelven al leer.
// RN-TCK-5 · Se escribe siempre dentro de la transacción de la acción: cambio y bitácora se guardan juntos o no se guardan.
import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import type { TicketEventoDto, TicketEventosDto, TicketEventoTipo, TicketVisibilidad } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoTicketAreas, flitoTicketAsignables, flitoTicketCredenciales, flitoTicketEventos, flitoTicketModulos,
  flitoTicketPrioridades, flitoTicketSistemas, flitoTicketTextos, flitoTicketTipos, users,
} from '../../db/schema.js';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Reabrir es interno: su motivo lo escribe el equipo y no avisa al cliente. */
export const VISIBILIDAD: Readonly<Record<TicketEventoTipo, TicketVisibilidad>> = {
  creado: 'publica',
  respuesta_publica: 'publica',
  pregunta_cliente: 'publica',
  resuelto: 'publica',
  reabierto: 'interna',
  estado: 'interna',
  clasificacion: 'interna',
  asignacion: 'interna',
  nota_interna: 'interna',
  adjunto: 'interna',
};

export type CampoTicket =
  | 'estado' | 'motivo_espera' | 'responsable' | 'modulo' | 'submodulo' | 'tipo' | 'area' | 'prioridad' | 'compania' | 'referencias';

export interface NuevoEvento {
  tipo: TicketEventoTipo;
  campo?: CampoTicket;
  /** Código o id. */
  anterior?: string | null;
  nuevo?: string | null;
  texto?: string;
}

/** Quién actúa. `asignable`: el asignado, con su enlace. El cliente llega con su pregunta (PR 6). */
export type ActorTicket =
  | { tipo: 'usuario'; usuarioId: number } | { tipo: 'sistema'; credencialId: string } | { tipo: 'asignable'; asignableId: string };

export type EventoGuardado = NuevoEvento & { id: string };

/** Escribe los eventos de UNA acción, en orden, con el mismo `operacion_id`. Los devuelve con su id: de ahí salen los avisos. */
export async function registrarEventos(
  tx: Tx, ticketId: string, actor: ActorTicket, nuevos: readonly NuevoEvento[],
): Promise<EventoGuardado[]> {
  if (nuevos.length === 0) return [];
  const eventos = nuevos.map((e) => ({ ...e, id: randomUUID() }));
  const operacionId = randomUUID();
  const textos = eventos.flatMap((e, i) => (e.texto === undefined ? [] : [{ i, id: randomUUID(), ticketId, cuerpo: e.texto }]));
  if (textos.length) await tx.insert(flitoTicketTextos).values(textos.map(({ id, cuerpo }) => ({ id, ticketId, cuerpo })));
  const textoDe = new Map(textos.map((t) => [t.i, t.id]));
  await tx.insert(flitoTicketEventos).values(eventos.map((e, i) => ({
    id: e.id,
    ticketId,
    operacionId,
    tipo: e.tipo,
    visibilidad: VISIBILIDAD[e.tipo],
    actorTipo: actor.tipo,
    actorUsuarioId: actor.tipo === 'usuario' ? actor.usuarioId : null,
    actorCredencialId: actor.tipo === 'sistema' ? actor.credencialId : null,
    actorAsignableId: actor.tipo === 'asignable' ? actor.asignableId : null,
    campo: e.campo ?? null,
    valorAnterior: e.anterior ?? null,
    valorNuevo: e.nuevo ?? null,
    textoId: textoDe.get(i) ?? null,
  })));
  return eventos;
}

// ── Lectura ──────────────────────────────────────────────────────────────────────────────────────────────────────────

type Etiquetador = (ids: string[]) => Promise<{ id: string | number; nombre: string | null }[]>;

const deModulos: Etiquetador = (ids) => db.select({ id: flitoTicketModulos.id, nombre: flitoTicketModulos.nombre })
  .from(flitoTicketModulos).where(inArray(flitoTicketModulos.id, ids));

/** Cómo se nombra el valor de cada campo. Los que faltan (estado, motivo, referencias) se explican solos. */
const ETIQUETAS: Partial<Record<CampoTicket, Etiquetador>> = {
  modulo: deModulos,
  submodulo: deModulos,
  tipo: (ids) => db.select({ id: flitoTicketTipos.id, nombre: flitoTicketTipos.nombre })
    .from(flitoTicketTipos).where(inArray(flitoTicketTipos.id, ids)),
  area: (ids) => db.select({ id: flitoTicketAreas.id, nombre: flitoTicketAreas.nombre })
    .from(flitoTicketAreas).where(inArray(flitoTicketAreas.id, ids)),
  prioridad: (ids) => db.select({ id: flitoTicketPrioridades.codigo, nombre: flitoTicketPrioridades.nombre })
    .from(flitoTicketPrioridades).where(inArray(flitoTicketPrioridades.codigo, ids)),
  compania: (ids) => db.select({ id: clients.id, nombre: clients.name })
    .from(clients).where(inArray(clients.id, ids.map(Number))),
  responsable: async (ids) => (await db.select({
    id: flitoTicketAsignables.id, propio: flitoTicketAsignables.nombre, cuenta: users.name,
  }).from(flitoTicketAsignables).leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId))
    .where(inArray(flitoTicketAsignables.id, ids))).map((f) => ({ id: f.id, nombre: f.cuenta ?? f.propio })),
};

async function etiquetar(filas: { campo: string | null; anterior: string | null; nuevo: string | null }[]): Promise<Map<string, string | null>> {
  const salida = new Map<string, string | null>();
  for (const [campo, leer] of Object.entries(ETIQUETAS)) {
    const ids = [...new Set(filas.filter((f) => f.campo === campo).flatMap((f) => [f.anterior, f.nuevo]))].filter((v) => v !== null);
    if (ids.length) for (const f of await leer(ids)) salida.set(`${campo}:${f.id}`, f.nombre);
  }
  return salida;
}

/** Página de la bitácora en orden de escritura. `despues`: el `orden` del último evento ya leído. */
export async function leerEventos(ticketId: string, despues: number, limite: number): Promise<TicketEventosDto> {
  const filas = await db.select({
    id: flitoTicketEventos.id,
    orden: flitoTicketEventos.orden,
    operacionId: flitoTicketEventos.operacionId,
    tipo: flitoTicketEventos.tipo,
    visibilidad: flitoTicketEventos.visibilidad,
    actorTipo: flitoTicketEventos.actorTipo,
    actorUsuario: users.name,
    actorAsignable: flitoTicketAsignables.nombre,
    actorSistema: flitoTicketSistemas.nombre,
    campo: flitoTicketEventos.campo,
    anterior: flitoTicketEventos.valorAnterior,
    nuevo: flitoTicketEventos.valorNuevo,
    texto: flitoTicketTextos.cuerpo,
    textoAnonimizadoEn: flitoTicketTextos.anonimizadoEn,
    creadoEn: flitoTicketEventos.creadoEn,
  }).from(flitoTicketEventos)
    .leftJoin(users, eq(users.id, flitoTicketEventos.actorUsuarioId))
    .leftJoin(flitoTicketAsignables, eq(flitoTicketAsignables.id, flitoTicketEventos.actorAsignableId))
    .leftJoin(flitoTicketCredenciales, eq(flitoTicketCredenciales.id, flitoTicketEventos.actorCredencialId))
    .leftJoin(flitoTicketSistemas, eq(flitoTicketSistemas.id, flitoTicketCredenciales.sistemaId))
    .leftJoin(flitoTicketTextos, eq(flitoTicketTextos.id, flitoTicketEventos.textoId))
    .where(and(eq(flitoTicketEventos.ticketId, ticketId), gt(flitoTicketEventos.orden, despues)))
    .orderBy(asc(flitoTicketEventos.orden))
    .limit(limite + 1);

  const pagina = filas.slice(0, limite);
  const etiquetas = await etiquetar(pagina);
  const valor = (campo: string | null, v: string | null) =>
    (v === null ? null : { valor: v, etiqueta: etiquetas.get(`${campo}:${v}`) ?? null });
  const eventos: TicketEventoDto[] = pagina.map((f) => ({
    id: f.id,
    orden: f.orden,
    operacionId: f.operacionId,
    tipo: f.tipo,
    visibilidad: f.visibilidad,
    actor: { tipo: f.actorTipo, nombre: f.actorUsuario ?? f.actorAsignable ?? f.actorSistema },
    campo: f.campo,
    anterior: valor(f.campo, f.anterior),
    nuevo: valor(f.campo, f.nuevo),
    texto: f.texto,
    textoAnonimizado: f.textoAnonimizadoEn !== null,
    creadoEn: f.creadoEn.toISOString(),
  }));
  return { eventos, siguiente: filas.length > limite ? pagina[pagina.length - 1]!.orden : null };
}
