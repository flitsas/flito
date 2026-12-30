// Tickets de soporte (Épica #15202): crear y leer. Las mutaciones viven en `flito-tickets.gestion.ts`.
//
// RN-TCK-15 · En la consola el origen es siempre FLITO y el sistema afectado lo elige quien registra.
// RN-TCK-16 · Reintentar con la misma clave devuelve el mismo ticket; con otro contenido es 409. La clave lleva el usuario: es
//   única por origen y dos personas podrían generar la misma.
// RN-TCK-17 · Si nace con responsable, nace En gestión.
// RN-TCK-18 · La bandeja no trae quién reportó. Sin elegir estados, no muestra los resueltos.
import { createHash } from 'node:crypto';
import { and, asc, count, eq, exists, ilike, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import {
  TICKET_BLOQUE, TICKET_ESTADO,
  type CrearTicketConsolaBody, type TicketCreadoDto, type TicketDetalleDto, type TicketEstado, type TicketEventosDto,
  type TicketFilaDto, type TicketsPaginaDto,
} from '@operaciones/shared-types';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../db/client.js';
import {
  clients, flitoTicketAreas, flitoTicketAsignables, flitoTicketModulos, flitoTicketReferencias, flitoTickets, flitoTicketSistemas,
  flitoTicketTipos, users,
} from '../../db/schema.js';
import { leerEventos, registrarEventos, type NuevoEvento, type Tx } from './flito-tickets.bitacora.js';
import { areaPorRegla, exigirActivo, resolverPrioridad, SISTEMA_FLITO } from './flito-tickets.catalogos.js';
import { asignableActivo, exigirAsignableActivo, nombreAsignable, patron } from './flito-tickets.directorio.js';
import { TicketConflictoError, TicketNoEncontradoError, TicketReferenciaError } from './flito-tickets.errors.js';
import { transitar } from './flito-tickets.estados.js';
import type { BusquedaTickets } from './flito-tickets.esquemas.js';
import { registrarModulos, seguirFusion } from './flito-tickets.modulos.js';
import { estadoPublico } from './flito-tickets.publico.js';

const INT_MAX = 2_147_483_647;

// ── Crear ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Lista fija de campos: el orden en que lleguen no cambia la huella. */
function huella(b: CrearTicketConsolaBody): string {
  return createHash('sha256').update(JSON.stringify([
    b.sistemaId, b.titulo, b.detalle, b.reportante.nombre, b.reportante.correo, b.reportante.telefono, b.modulo, b.submodulo,
    b.tipoId, b.areaId, b.prioridad, b.asignableId, b.companiaId, (b.referencias ?? []).map((r) => [r.tipo, r.valor]),
  ])).digest('hex');
}

export async function exigirCompania(tx: Tx, id: number): Promise<void> {
  const [fila] = await tx.select({ id: clients.id }).from(clients).where(and(eq(clients.id, id), isNull(clients.deletedAt)));
  if (!fila) throw new TicketReferenciaError('companiaId', 'La compañía no existe.');
}

export async function crearDesdeConsola(b: CrearTicketConsolaBody, usuarioId: number): Promise<TicketCreadoDto> {
  const [origen] = await db.select({ id: flitoTicketSistemas.id }).from(flitoTicketSistemas).where(eq(flitoTicketSistemas.codigo, SISTEMA_FLITO));
  if (!origen) throw new Error(`falta el sistema «${SISTEMA_FLITO}» de la migración 0397`);
  const clave = `consola:${usuarioId}:${b.claveIdempotencia}`;
  const huellaSolicitud = huella(b);

  const repetido = async (tx: Tx | typeof db): Promise<TicketCreadoDto | null> => {
    const [previo] = await tx.select({
      id: flitoTickets.id, numero: flitoTickets.numero, estado: flitoTickets.estado, creadoEn: flitoTickets.creadoEn,
      huella: flitoTickets.huellaSolicitud,
    }).from(flitoTickets).where(and(eq(flitoTickets.origenId, origen.id), eq(flitoTickets.claveIdempotencia, clave)));
    if (!previo) return null;
    if (previo.huella !== huellaSolicitud) {
      throw new TicketConflictoError('clave_reutilizada', 'Esa clave ya se usó para crear otro ticket con datos distintos.');
    }
    return { id: previo.id, numero: previo.numero, estado: previo.estado, creadoEn: previo.creadoEn.toISOString(), repetido: true, avisos: [] };
  };
  const ya = await repetido(db);
  if (ya) return ya;

  // Se comprueba todo antes de registrar un módulo: un cuerpo con ids inválidos no deja nada escrito.
  const prioridad = await db.transaction(async (tx) => {
    const [sistema] = await tx.select({ id: flitoTicketSistemas.id }).from(flitoTicketSistemas).where(and(
      eq(flitoTicketSistemas.id, b.sistemaId), eq(flitoTicketSistemas.activo, true), eq(flitoTicketSistemas.esCanal, false)));
    if (!sistema) throw new TicketReferenciaError('sistemaId', 'El sistema no existe o está inactivo.');
    if (b.tipoId) await exigirActivo(tx, 'tipos', b.tipoId);
    if (b.areaId) await exigirActivo(tx, 'areas', b.areaId);
    if (b.companiaId) await exigirCompania(tx, b.companiaId);
    if (b.asignableId) await exigirAsignableActivo(tx, b.asignableId);
    return resolverPrioridad(tx, b.prioridad);
  });

  const { descartado, moduloId, submoduloId, ...recibido } = await registrarModulos(b.sistemaId, b.modulo, b.submodulo);
  return db.transaction(async (tx) => {
    const modulo = await seguirFusion(tx, { moduloId, submoduloId });
    const inicial = b.asignableId ? transitar({ estado: 'nuevo', ciclo: 1 }, { estado: 'en_gestion' }, new Date()) : {};
    const [ticket] = await tx.insert(flitoTickets).values({
      origenId: origen.id,
      sistemaId: b.sistemaId,
      canal: 'consola',
      creadoPorId: usuarioId,
      claveIdempotencia: clave,
      huellaSolicitud,
      titulo: b.titulo,
      detalle: b.detalle,
      reportanteNombre: b.reportante.nombre,
      reportanteCorreo: b.reportante.correo,
      reportanteTelefono: b.reportante.telefono,
      companiaId: b.companiaId,
      ...recibido,
      ...modulo,
      tipoId: b.tipoId,
      areaId: b.areaId ?? await areaPorRegla(tx, b.sistemaId, modulo.moduloId),
      prioridad,
      asignableId: b.asignableId,
      ...inicial,
    }).onConflictDoNothing({ target: [flitoTickets.origenId, flitoTickets.claveIdempotencia] })
      .returning({ id: flitoTickets.id, numero: flitoTickets.numero, estado: flitoTickets.estado, creadoEn: flitoTickets.creadoEn });
    if (!ticket) return (await repetido(tx))!; // Ganó otra petición con la misma clave.

    if (b.referencias?.length) await tx.insert(flitoTicketReferencias).values(b.referencias.map((r) => ({ ticketId: ticket.id, ...r })));
    const eventos: NuevoEvento[] = [{ tipo: 'creado' }];
    if (b.asignableId) {
      eventos.push({ tipo: 'asignacion', campo: 'responsable', nuevo: b.asignableId },
        { tipo: 'estado', campo: 'estado', anterior: 'nuevo', nuevo: ticket.estado });
    }
    await registrarEventos(tx, ticket.id, { tipo: 'usuario', usuarioId }, eventos);
    return { ...ticket, creadoEn: ticket.creadoEn.toISOString(), repetido: false, avisos: descartado ? ['modulo_no_valido'] : [] };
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
  const porEstado = await db.select({ estado: flitoTickets.estado, n: count() }).from(flitoTickets)
    .leftJoin(flitoTicketAsignables, eq(flitoTicketAsignables.id, flitoTickets.asignableId))
    .leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId))
    .where(and(...base)).groupBy(flitoTickets.estado);
  const conteos: Record<TicketEstado, number> = { nuevo: 0, en_gestion: 0, en_espera: 0, resuelto: 0 };
  for (const c of porEstado) conteos[c.estado] = c.n;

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
    total: [...new Set(estados)].reduce((n, e) => n + conteos[e], 0),
    pagina: f.pagina,
    tamano: f.tamano,
    conteos,
  };
}

export async function leerTicket(cual: { id: string } | { numero: number }): Promise<TicketDetalleDto> {
  const [f] = await db.select({
    ...COLUMNAS,
    detalle: flitoTickets.detalle, reportanteNombre: flitoTickets.reportanteNombre, reportanteCorreo: flitoTickets.reportanteCorreo,
    reportanteTelefono: flitoTickets.reportanteTelefono, origenId: flitoTickets.origenId, origen: origenes.nombre, canal: flitoTickets.canal,
    companiaId: flitoTickets.companiaId, compania: clients.name, moduloRecibido: flitoTickets.moduloRecibido,
    submoduloRecibido: flitoTickets.submoduloRecibido, ciclo: flitoTickets.ciclo, anonimizadoEn: flitoTickets.anonimizadoEn,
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
    .where('id' in cual ? eq(flitoTickets.id, cual.id) : eq(flitoTickets.numero, cual.numero));
  if (!f) throw new TicketNoEncontradoError();
  const referencias = await db.select({ tipo: flitoTicketReferencias.tipo, valor: flitoTicketReferencias.valor })
    .from(flitoTicketReferencias).where(eq(flitoTicketReferencias.ticketId, f.id)).orderBy(asc(flitoTicketReferencias.tipo), asc(flitoTicketReferencias.valor));
  return {
    ...aFila(f),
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
    anonimizado: f.anonimizadoEn !== null,
  };
}

/** La bitácora con el número del ticket, que es lo que registra la lectura de datos personales. */
export async function leerBitacora(id: string, despues: number, limite: number): Promise<TicketEventosDto & { numero: number }> {
  const [ticket] = await db.select({ numero: flitoTickets.numero }).from(flitoTickets).where(eq(flitoTickets.id, id));
  if (!ticket) throw new TicketNoEncontradoError();
  return { numero: ticket.numero, ...await leerEventos(id, despues, limite) };
}
