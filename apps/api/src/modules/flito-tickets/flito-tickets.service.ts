// Tickets de soporte (Épica #15202): crear y leer. Las mutaciones viven en `flito-tickets.gestion.ts`.
//
// RN-TCK-15 · En la consola el origen es siempre FLITO y el sistema afectado lo elige quien registra.
// RN-TCK-16 · Reintentar con la misma clave devuelve el mismo ticket; con otro contenido es 409. La clave lleva el usuario: es
//   única por origen y dos personas podrían generar la misma.
// RN-TCK-17 · Si nace con responsable, nace En gestión.
// RN-TCK-18 · La bandeja no trae quién reportó. Sin elegir estados, no muestra los resueltos.
// RN-TCK-71 · Las cuentas de los bloques son de lo que se está mostrando, y suman el total; las de estado no miran el estado elegido.
import { createHash } from 'node:crypto';
import { and, asc, count, eq, exists, ilike, inArray, isNull, min, ne, or, sql, type SQL } from 'drizzle-orm';
import {
  TICKET_BLOQUE, TICKET_ESTADO,
  type CrearTicketConsolaBody, type TicketAdjuntoMime, type TicketAviso, type TicketBloque, type TicketCanal, type TicketCompaniaOpcionDto,
  type TicketCreadoDto, type TicketDetalleDto, type TicketEstado, type TicketEventosDto, type TicketFilaDto, type TicketsPaginaDto,
} from '@operaciones/shared-types';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../db/client.js';
import {
  clients, flitoTicketAdjuntos, flitoTicketAreas, flitoTicketAsignables, flitoTicketEnlaces, flitoTicketModulos, flitoTicketReferencias, flitoTickets,
  flitoTicketSistemas, flitoTicketTipos, users,
} from '../../db/schema.js';
import { avisar } from './flito-tickets.avisos.js';
import { leerEventos, registrarEventos, type ActorTicket, type NuevoEvento, type Tx } from './flito-tickets.bitacora.js';
import { areaPorRegla, exigirActivo, resolverPrioridad, SISTEMA_FLITO } from './flito-tickets.catalogos.js';
import { correosDelTicket, estadoDelEnlace } from './flito-tickets.correos.consulta.js';
import { accesos, asignableActivo, correoAsignable, exigirAsignableActivo, nombreAsignable, patron, puedenVer } from './flito-tickets.directorio.js';
import { TicketConflictoError, TicketNoEncontradoError, TicketReferenciaError } from './flito-tickets.errors.js';
import { transitar } from './flito-tickets.estados.js';
import type { BusquedaTickets } from './flito-tickets.esquemas.js';
import { registrarModulos, seguirFusion } from './flito-tickets.modulos.js';
import { estadoPublico } from './flito-tickets.publico.js';

const INT_MAX = 2_147_483_647;

// ── Crear ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** SHA-256 de una lista fija de campos: el orden en que lleguen no cambia la huella. */
export const huellaDe = (campos: readonly unknown[]): string => createHash('sha256').update(JSON.stringify(campos)).digest('hex');

/** Los campos que comparten todos los canales. */
export const huellaDatos = (d: EntradaTicket['datos']): unknown[] => [
  d.titulo, d.detalle, d.reportante.nombre, d.reportante.correo, d.reportante.telefono, d.modulo, d.submodulo,
  (d.referencias ?? []).map((r) => [r.tipo, r.valor]),
];

export async function exigirCompania(tx: Tx, id: number): Promise<void> {
  const [fila] = await tx.select({ id: clients.id }).from(clients).where(and(eq(clients.id, id), isNull(clients.deletedAt)));
  if (!fila) throw new TicketReferenciaError('companiaId', 'La compañía no existe.');
}

const MAX_COMPANIAS = 20;

/** Para elegir el cliente de un ticket. Solo id y nombre: `/api/clients` pide otro permiso y trae documento y contacto. */
export const buscarCompanias = (texto: string): Promise<TicketCompaniaOpcionDto[]> =>
  db.select({ id: clients.id, nombre: clients.name }).from(clients)
    .where(and(isNull(clients.deletedAt), ilike(clients.name, patron(texto)))).orderBy(asc(clients.name), asc(clients.id)).limit(MAX_COMPANIAS);

/** De dónde viene el ticket. Lo decide cada canal a partir de la sesión o de la credencial, nunca del cuerpo. */
export interface EntradaTicket {
  origenId: string;
  sistemaId: string;
  actor: ActorTicket;
  canal: TicketCanal;
  /** Con el prefijo de su canal: la clave es única por origen. */
  clave: string;
  huella: string;
  datos: Pick<CrearTicketConsolaBody, 'titulo' | 'detalle' | 'reportante' | 'modulo' | 'submodulo' | 'referencias'>;
}
/** Lo que cada canal resuelve de su cuerpo. `areaId` ausente = la de la regla. */
export interface ClasificacionInicial {
  prioridad: string; tipoId?: string; areaId?: string; companiaId?: number | null; asignableId?: string; avisos?: TicketAviso[];
}

/**
 * Crear un ticket, venga de donde venga: repetición, módulos, área y bitácora se resuelven solo aquí. `comprobar` valida lo propio
 * del canal ANTES de registrar un módulo: un cuerpo con datos inválidos no deja nada escrito.
 */
export async function crearTicket(e: EntradaTicket, comprobar: (tx: Tx) => Promise<ClasificacionInicial>): Promise<TicketCreadoDto> {
  const repetido = async (tx: Tx | typeof db): Promise<TicketCreadoDto | null> => {
    const [previo] = await tx.select({
      id: flitoTickets.id, numero: flitoTickets.numero, estado: flitoTickets.estado, creadoEn: flitoTickets.creadoEn,
      huella: flitoTickets.huellaSolicitud,
    }).from(flitoTickets).where(and(eq(flitoTickets.origenId, e.origenId), eq(flitoTickets.claveIdempotencia, e.clave)));
    if (!previo) return null;
    if (previo.huella !== e.huella) {
      throw new TicketConflictoError('clave_reutilizada', 'Esa clave ya se usó para crear otro ticket con datos distintos.');
    }
    return { id: previo.id, numero: previo.numero, estado: previo.estado, creadoEn: previo.creadoEn.toISOString(), repetido: true, avisos: [] };
  };
  const ya = await repetido(db);
  if (ya) return ya;

  const { datos, actor } = e;
  const { avisos = [], areaId, ...clasificacion } = await db.transaction(comprobar);
  const { descartado, moduloId, submoduloId, ...recibido } = await registrarModulos(e.sistemaId, datos.modulo, datos.submodulo);
  const conAcceso = clasificacion.asignableId ? await puedenVer() : new Set<number>();
  return db.transaction(async (tx) => {
    const modulo = await seguirFusion(tx, { moduloId, submoduloId });
    const { asignableId } = clasificacion;
    const inicial = asignableId ? transitar({ estado: 'nuevo', ciclo: 1 }, { estado: 'en_gestion' }, new Date()) : {};
    const [ticket] = await tx.insert(flitoTickets).values({
      origenId: e.origenId,
      sistemaId: e.sistemaId,
      canal: e.canal,
      creadoPorId: actor.tipo === 'usuario' ? actor.usuarioId : null,
      credencialId: actor.tipo === 'sistema' ? actor.credencialId : null,
      claveIdempotencia: e.clave,
      huellaSolicitud: e.huella,
      titulo: datos.titulo,
      detalle: datos.detalle,
      reportanteNombre: datos.reportante.nombre,
      reportanteCorreo: datos.reportante.correo,
      reportanteTelefono: datos.reportante.telefono,
      ...clasificacion,
      ...recibido,
      ...modulo,
      areaId: areaId ?? await areaPorRegla(tx, e.sistemaId, modulo.moduloId),
      ...inicial,
    }).onConflictDoNothing({ target: [flitoTickets.origenId, flitoTickets.claveIdempotencia] })
      .returning({ id: flitoTickets.id, numero: flitoTickets.numero, estado: flitoTickets.estado, creadoEn: flitoTickets.creadoEn });
    if (!ticket) return (await repetido(tx))!; // Ganó otra petición con la misma clave.

    if (datos.referencias?.length) {
      await tx.insert(flitoTicketReferencias).values(datos.referencias.map((r) => ({ ticketId: ticket.id, ...r })));
    }
    const eventos: NuevoEvento[] = [{ tipo: 'creado' }];
    if (asignableId) {
      eventos.push({ tipo: 'asignacion', campo: 'responsable', nuevo: asignableId },
        { tipo: 'estado', campo: 'estado', anterior: 'nuevo', nuevo: ticket.estado });
    }
    const guardados = await registrarEventos(tx, ticket.id, actor, eventos);
    await avisar(tx, { ticketId: ticket.id, asignableId: asignableId ?? null, actor, eventos: guardados, conAcceso });
    return {
      ...ticket, creadoEn: ticket.creadoEn.toISOString(), repetido: false, avisos: descartado ? [...avisos, 'modulo_no_valido'] : avisos,
    };
  });
}

/** El sistema de lo que se crea con sesión, desde la consola o desde «Pedir soporte». */
export async function sistemaFlito(): Promise<string> {
  const [fila] = await db.select({ id: flitoTicketSistemas.id }).from(flitoTicketSistemas).where(eq(flitoTicketSistemas.codigo, SISTEMA_FLITO));
  if (!fila) throw new Error(`falta el sistema «${SISTEMA_FLITO}» de la migración 0397`);
  return fila.id;
}

export async function crearDesdeConsola(b: CrearTicketConsolaBody, usuarioId: number): Promise<TicketCreadoDto> {
  return crearTicket({
    origenId: await sistemaFlito(),
    sistemaId: b.sistemaId,
    actor: { tipo: 'usuario', usuarioId },
    canal: 'consola',
    clave: `consola:${usuarioId}:${b.claveIdempotencia}`,
    huella: huellaDe([
      b.sistemaId, ...huellaDatos(b), b.tipoId, b.areaId, b.prioridad, b.asignableId, b.companiaId,
    ]),
    datos: b,
  }, async (tx) => {
    const [sistema] = await tx.select({ id: flitoTicketSistemas.id }).from(flitoTicketSistemas).where(and(
      eq(flitoTicketSistemas.id, b.sistemaId), eq(flitoTicketSistemas.activo, true), eq(flitoTicketSistemas.esCanal, false)));
    if (!sistema) throw new TicketReferenciaError('sistemaId', 'El sistema no existe o está inactivo.');
    if (b.tipoId) await exigirActivo(tx, 'tipos', b.tipoId);
    if (b.areaId) await exigirActivo(tx, 'areas', b.areaId);
    if (b.companiaId) await exigirCompania(tx, b.companiaId);
    if (b.asignableId) await exigirAsignableActivo(tx, b.asignableId);
    return {
      prioridad: await resolverPrioridad(tx, b.prioridad), tipoId: b.tipoId, areaId: b.areaId, companiaId: b.companiaId, asignableId: b.asignableId,
    };
  });
}

// ── Leer ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const submodulos = alias(flitoTicketModulos, 'submodulo');
const origenes = alias(flitoTicketSistemas, 'origen');
/** LEFT JOIN: sin responsable, la expresión es NULL y cuenta como «nadie lo atiende». */
const atendido = sql<boolean>`coalesce(${asignableActivo}, false)`;
/** Posición en `TICKET_BLOQUE`. */
const bloque = sql<number>`CASE WHEN ${flitoTickets.estado} = 'resuelto' THEN 3 WHEN NOT ${atendido} THEN 0
  WHEN ${flitoTickets.estado} = 'en_espera' THEN 2 ELSE 1 END`.mapWith(Number);

const COLUMNAS = {
  id: flitoTickets.id, numero: flitoTickets.numero, titulo: flitoTickets.titulo, estado: flitoTickets.estado,
  motivoEspera: flitoTickets.motivoEspera, prioridad: flitoTickets.prioridad, version: flitoTickets.version,
  creadoEn: flitoTickets.creadoEn, actualizadoEn: flitoTickets.actualizadoEn, resueltoEn: flitoTickets.resueltoEn,
  bloque,
  sistemaId: flitoTickets.sistemaId, sistema: flitoTicketSistemas.nombre,
  moduloId: flitoTickets.moduloId, modulo: flitoTicketModulos.nombre,
  submoduloId: flitoTickets.submoduloId, submodulo: submodulos.nombre,
  tipoId: flitoTickets.tipoId, tipo: flitoTicketTipos.nombre,
  areaId: flitoTickets.areaId, area: flitoTicketAreas.nombre,
  asignableId: flitoTickets.asignableId, responsable: nombreAsignable, responsableActivo: atendido,
} as const;

interface FilaLeida {
  id: string; numero: number; titulo: string | null; estado: TicketEstado; motivoEspera: TicketFilaDto['motivoEspera'];
  prioridad: string; version: number; creadoEn: Date; actualizadoEn: Date; resueltoEn: Date | null; bloque: number;
  sistemaId: string; sistema: string; moduloId: string | null; modulo: string | null; submoduloId: string | null; submodulo: string | null;
  tipoId: string | null; tipo: string | null; areaId: string | null; area: string | null;
  asignableId: string | null; responsable: string | null; responsableActivo: boolean;
}

const item = (id: string | null, nombre: string | null) => (id === null ? null : { id, nombre: nombre! });

function aFila(f: FilaLeida): TicketFilaDto {
  return {
    id: f.id,
    numero: f.numero,
    titulo: f.titulo,
    estado: f.estado,
    motivoEspera: f.motivoEspera,
    prioridad: f.prioridad,
    bloque: TICKET_BLOQUE[f.bloque]!,
    sistema: { id: f.sistemaId, nombre: f.sistema },
    modulo: item(f.moduloId, f.modulo),
    submodulo: item(f.submoduloId, f.submodulo),
    tipo: item(f.tipoId, f.tipo),
    area: item(f.areaId, f.area),
    responsable: f.asignableId === null ? null : { id: f.asignableId, nombre: f.responsable, activo: f.responsableActivo },
    version: f.version,
    creadoEn: f.creadoEn.toISOString(),
    actualizadoEn: f.actualizadoEn.toISOString(),
    resueltoEn: f.resueltoEn?.toISOString() ?? null,
  };
}

function filtros(f: BusquedaTickets, usuarioId: number): (SQL | undefined)[] {
  const t = flitoTickets;
  const porTexto = (texto: string) => {
    const p = patron(texto);
    const numero = /^\d+$/.test(texto) ? Number(texto) : 0;
    return or(
      numero > 0 && numero <= INT_MAX ? eq(t.numero, numero) : undefined,
      ilike(t.titulo, p),
      ilike(t.reportanteNombre, p),
      exists(db.select({ uno: sql`1` }).from(flitoTicketReferencias)
        .where(and(eq(flitoTicketReferencias.ticketId, t.id), ilike(flitoTicketReferencias.valor, p)))),
    );
  };
  const porResponsable = (r: NonNullable<BusquedaTickets['responsable']>) => {
    if (r === 'sin_asignar') return sql`NOT ${atendido}`;
    return r === 'mios' ? eq(flitoTicketAsignables.usuarioId, usuarioId) : eq(t.asignableId, r.asignableId);
  };
  return [
    f.texto ? porTexto(f.texto) : undefined,
    f.responsable ? porResponsable(f.responsable) : undefined,
    f.sistemaIds?.length ? inArray(t.sistemaId, f.sistemaIds) : undefined,
    f.moduloIds?.length ? or(inArray(t.moduloId, f.moduloIds), inArray(t.submoduloId, f.moduloIds)) : undefined,
    f.areaIds?.length ? inArray(t.areaId, f.areaIds) : undefined,
    f.tipoIds?.length ? inArray(t.tipoId, f.tipoIds) : undefined,
    f.prioridades?.length ? inArray(t.prioridad, f.prioridades) : undefined,
    f.resueltosDesde ? or(ne(t.estado, 'resuelto'), sql`${t.resueltoEn} >= ${new Date(f.resueltosDesde).toISOString()}::timestamptz`) : undefined,
  ];
}

export async function buscarTickets(f: BusquedaTickets, usuarioId: number): Promise<TicketsPaginaDto> {
  const base = filtros(f, usuarioId);
  const estados = f.estados ?? TICKET_ESTADO.filter((e) => e !== 'resuelto');
  const grupos = await db.select({ estado: flitoTickets.estado, bloque, n: count(), desde: min(flitoTickets.creadoEn) }).from(flitoTickets)
    .leftJoin(flitoTicketAsignables, eq(flitoTicketAsignables.id, flitoTickets.asignableId))
    .leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId))
    .where(and(...base)).groupBy(flitoTickets.estado, bloque);
  const conteos: Record<TicketEstado, number> = { nuevo: 0, en_gestion: 0, en_espera: 0, resuelto: 0 };
  const bloques: Record<TicketBloque, number> = { sin_tomar: 0, en_curso: 0, en_espera: 0, resuelto: 0 };
  let sinTomarDesde: Date | null = null;
  for (const g of grupos) {
    conteos[g.estado] += g.n;
    if (!estados.includes(g.estado)) continue;
    const cual = TICKET_BLOQUE[g.bloque]!;
    bloques[cual] += g.n;
    if (cual === 'sin_tomar' && (sinTomarDesde === null || g.desde! < sinTomarDesde)) sinTomarDesde = g.desde;
  }

  const filas = await db.select(COLUMNAS).from(flitoTickets)
    .innerJoin(flitoTicketSistemas, eq(flitoTicketSistemas.id, flitoTickets.sistemaId))
    .leftJoin(flitoTicketModulos, eq(flitoTicketModulos.id, flitoTickets.moduloId))
    .leftJoin(submodulos, eq(submodulos.id, flitoTickets.submoduloId))
    .leftJoin(flitoTicketTipos, eq(flitoTicketTipos.id, flitoTickets.tipoId))
    .leftJoin(flitoTicketAreas, eq(flitoTicketAreas.id, flitoTickets.areaId))
    .leftJoin(flitoTicketAsignables, eq(flitoTicketAsignables.id, flitoTickets.asignableId))
    .leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId))
    .where(and(...base, inArray(flitoTickets.estado, estados)))
    // Dentro de cada bloque, el que más espera; los resueltos, del más reciente al más antiguo.
    .orderBy(bloque, sql`${flitoTickets.resueltoEn} desc nulls last`, asc(flitoTickets.creadoEn), asc(flitoTickets.numero))
    .limit(f.tamano).offset((f.pagina - 1) * f.tamano);
  return {
    filas: filas.map(aFila),
    total: TICKET_BLOQUE.reduce((n, b) => n + bloques[b], 0),
    pagina: f.pagina,
    tamano: f.tamano,
    conteos,
    bloques,
    sinTomarDesde: sinTomarDesde?.toISOString() ?? null,
  };
}

export async function leerTicket(cual: { id: string } | { numero: number }): Promise<TicketDetalleDto> {
  const [f] = await db.select({
    ...COLUMNAS,
    detalle: flitoTickets.detalle, reportanteNombre: flitoTickets.reportanteNombre, reportanteCorreo: flitoTickets.reportanteCorreo,
    reportanteTelefono: flitoTickets.reportanteTelefono, origenId: flitoTickets.origenId, origen: origenes.nombre, canal: flitoTickets.canal,
    companiaId: flitoTickets.companiaId, compania: clients.name, moduloRecibido: flitoTickets.moduloRecibido,
    submoduloRecibido: flitoTickets.submoduloRecibido, ciclo: flitoTickets.ciclo, anonimizadoEn: flitoTickets.anonimizadoEn,
    responsableUsuarioId: flitoTicketAsignables.usuarioId, responsableCorreo: correoAsignable,
    enlaceId: flitoTicketEnlaces.id, correoHash: flitoTicketEnlaces.correoHash, venceEn: flitoTicketEnlaces.venceEn,
  }).from(flitoTickets)
    .innerJoin(flitoTicketSistemas, eq(flitoTicketSistemas.id, flitoTickets.sistemaId))
    .innerJoin(origenes, eq(origenes.id, flitoTickets.origenId))
    .leftJoin(flitoTicketModulos, eq(flitoTicketModulos.id, flitoTickets.moduloId))
    .leftJoin(submodulos, eq(submodulos.id, flitoTickets.submoduloId))
    .leftJoin(flitoTicketTipos, eq(flitoTicketTipos.id, flitoTickets.tipoId))
    .leftJoin(flitoTicketAreas, eq(flitoTicketAreas.id, flitoTickets.areaId))
    .leftJoin(flitoTicketAsignables, eq(flitoTicketAsignables.id, flitoTickets.asignableId))
    .leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId))
    .leftJoin(clients, eq(clients.id, flitoTickets.companiaId))
    // Uno sin revocar por ticket, como mucho (`uq_flito_ticket_enlaces_vivo`).
    .leftJoin(flitoTicketEnlaces, and(eq(flitoTicketEnlaces.ticketId, flitoTickets.id), isNull(flitoTicketEnlaces.revocadoEn)))
    .where('id' in cual ? eq(flitoTickets.id, cual.id) : eq(flitoTickets.numero, cual.numero));
  if (!f) throw new TicketNoEncontradoError();
  const referencias = await db.select({ tipo: flitoTicketReferencias.tipo, valor: flitoTicketReferencias.valor })
    .from(flitoTicketReferencias).where(eq(flitoTicketReferencias.ticketId, f.id)).orderBy(asc(flitoTicketReferencias.tipo), asc(flitoTicketReferencias.valor));
  const a = flitoTicketAdjuntos;
  const adjuntos = await db.select({ id: a.id, nombre: a.nombre, mime: a.mime, bytes: a.bytes, origen: a.origen, creadoEn: a.creadoEn })
    .from(a).where(and(eq(a.ticketId, f.id), isNull(a.retiradoEn))).orderBy(asc(a.creadoEn), asc(a.id));
  const fila = aFila(f);
  const responsable = fila.responsable && { ...fila.responsable, acceso: (await accesos())(f.responsableUsuarioId) };
  return {
    ...fila,
    responsable,
    correos: await correosDelTicket(f),
    enlace: estadoDelEnlace({ ...f, responsable }),
    estadoPublico: estadoPublico(f.estado),
    detalle: f.detalle,
    reportante: { nombre: f.reportanteNombre, correo: f.reportanteCorreo, telefono: f.reportanteTelefono },
    origen: { id: f.origenId, nombre: f.origen },
    canal: f.canal,
    compania: f.companiaId === null ? null : { id: f.companiaId, nombre: f.compania! },
    moduloRecibido: f.moduloRecibido,
    submoduloRecibido: f.submoduloRecibido,
    referencias,
    ciclo: f.ciclo,
    adjuntos: adjuntos.map((x) => ({ ...x, mime: x.mime as TicketAdjuntoMime, creadoEn: x.creadoEn.toISOString() })),
    anonimizado: f.anonimizadoEn !== null,
  };
}

/** La bitácora con el número del ticket, que es lo que registra la lectura de datos personales. */
export async function leerBitacora(id: string, despues: number, limite: number): Promise<TicketEventosDto & { numero: number }> {
  const [ticket] = await db.select({ numero: flitoTickets.numero }).from(flitoTickets).where(eq(flitoTickets.id, id));
  if (!ticket) throw new TicketNoEncontradoError();
  return { numero: ticket.numero, ...await leerEventos(id, despues, limite) };
}
