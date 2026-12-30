// Catálogos y reglas de área de los tickets (Épica #15202, §8). No se borran: se desactivan, y los tickets que ya los usan no
// cambian.
//
// RN-TCK-10 · Área al crear: la regla del sistema y el módulo; si no hay, la del sistema; si no, ninguna. Cambiar una regla no
//   mueve los tickets existentes.
import { and, asc, eq, isNull, max, or, sql } from 'drizzle-orm';
import type {
  CrearCatalogoTicketBody, EditarCatalogoTicketBody, EditarPrioridadTicketBody, FijarReglaAreaBody, TicketCatalogoDto,
  TicketOpcionesDto, TicketPrioridadDto, TicketReglaAreaDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  flitoTicketAreas, flitoTicketModulos, flitoTicketPrioridades, flitoTicketReglasArea, flitoTicketSistemas, flitoTicketTipos,
} from '../../db/schema.js';
import type { Tx } from './flito-tickets.bitacora.js';
import { TicketConflictoError, TicketNoEncontradoError, TicketReferenciaError } from './flito-tickets.errors.js';
import { plegar } from './flito-tickets.modulos.js';

/** El sistema de los tickets que entran por FLITO y por la consola (semilla de la 0397). */
export const SISTEMA_FLITO = 'flito';

const TABLA = { tipos: flitoTicketTipos, areas: flitoTicketAreas } as const;
export type CatalogoSimple = keyof typeof TABLA;

async function leer(): Promise<TicketOpcionesDto> {
  const [sistemas, tipos, areas, prioridades] = await Promise.all([
    db.select({
      id: flitoTicketSistemas.id, codigo: flitoTicketSistemas.codigo, nombre: flitoTicketSistemas.nombre,
      esCanal: flitoTicketSistemas.esCanal, activo: flitoTicketSistemas.activo,
    }).from(flitoTicketSistemas).orderBy(asc(flitoTicketSistemas.nombre)),
    db.select().from(flitoTicketTipos).orderBy(asc(flitoTicketTipos.orden), asc(flitoTicketTipos.nombre)),
    db.select().from(flitoTicketAreas).orderBy(asc(flitoTicketAreas.orden), asc(flitoTicketAreas.nombre)),
    db.select().from(flitoTicketPrioridades).orderBy(asc(flitoTicketPrioridades.orden), asc(flitoTicketPrioridades.nombre)),
  ]);
  return { sistemas, tipos, areas, prioridades };
}

/** Configuración: también los inactivos. */
export const leerCatalogos = leer;

/** Para elegir en la consola. Un canal (Mía, Mateo) reporta fallas de otros: no es un sistema afectado. */
export async function leerOpciones(): Promise<TicketOpcionesDto> {
  const c = await leer();
  return {
    sistemas: c.sistemas.filter((s) => s.activo && !s.esCanal),
    tipos: c.tipos.filter((t) => t.activo),
    areas: c.areas.filter((a) => a.activo),
    prioridades: c.prioridades.filter((p) => p.activa),
  };
}

export async function crearEnCatalogo(cual: CatalogoSimple, { nombre }: CrearCatalogoTicketBody): Promise<TicketCatalogoDto> {
  const t = TABLA[cual];
  const codigo = plegar(nombre).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  if (!codigo) throw new TicketReferenciaError('nombre', 'Escriba un nombre con letras o números.');
  const [{ ultimo }] = await db.select({ ultimo: max(t.orden) }).from(t) as [{ ultimo: number | null }];
  const [fila] = await db.insert(t).values({ codigo, nombre, orden: Math.min((ultimo ?? 0) + 10, 32_767) })
    .onConflictDoNothing().returning();
  if (!fila) throw new TicketConflictoError('duplicado', 'Ya existe uno con ese nombre. Si está inactivo, actívelo.');
  return fila;
}

export async function editarCatalogo(cual: CatalogoSimple, id: string, cambios: EditarCatalogoTicketBody): Promise<TicketCatalogoDto> {
  const t = TABLA[cual];
  if (cual === 'areas' && cambios.activo === false) {
    const [regla] = await db.select({ id: flitoTicketReglasArea.id }).from(flitoTicketReglasArea)
      .where(eq(flitoTicketReglasArea.areaId, id)).limit(1);
    if (regla) throw new TicketConflictoError('en_uso', 'Hay reglas que envían tickets a esta área. Cámbielas antes de desactivarla.');
  }
  const [fila] = await db.update(t).set(cambios).where(eq(t.id, id)).returning();
  if (!fila) throw new TicketNoEncontradoError('El valor del catálogo no existe.');
  return fila;
}

export async function editarPrioridad(codigo: string, cambios: EditarPrioridadTicketBody): Promise<TicketPrioridadDto> {
  return db.transaction(async (tx) => {
    // Todas bloqueadas en orden: siempre hay exactamente una por defecto, también con dos ediciones a la vez.
    const todas = await tx.select().from(flitoTicketPrioridades).orderBy(asc(flitoTicketPrioridades.codigo)).for('update');
    const actual = todas.find((p) => p.codigo === codigo);
    if (!actual) throw new TicketNoEncontradoError('La prioridad no existe.');
    if (!(cambios.activa ?? actual.activa) && (cambios.porDefecto ?? actual.porDefecto)) {
      throw new TicketConflictoError('en_uso', 'La prioridad por defecto tiene que estar activa. Elija otra antes de desactivarla.');
    }
    if (cambios.porDefecto) await tx.update(flitoTicketPrioridades).set({ porDefecto: false }).where(eq(flitoTicketPrioridades.porDefecto, true));
    const [fila] = await tx.update(flitoTicketPrioridades).set(cambios).where(eq(flitoTicketPrioridades.codigo, codigo)).returning();
    return fila!;
  });
}

// ── Reglas de área ───────────────────────────────────────────────────────────────────────────────────────────────────

export async function listarReglasArea(id?: string): Promise<TicketReglaAreaDto[]> {
  const filas = await db.select({
    id: flitoTicketReglasArea.id, sistemaId: flitoTicketReglasArea.sistemaId,
    moduloId: flitoTicketModulos.id, moduloNombre: flitoTicketModulos.nombre,
    areaId: flitoTicketAreas.id, areaNombre: flitoTicketAreas.nombre,
  }).from(flitoTicketReglasArea)
    .innerJoin(flitoTicketSistemas, eq(flitoTicketSistemas.id, flitoTicketReglasArea.sistemaId))
    .innerJoin(flitoTicketAreas, eq(flitoTicketAreas.id, flitoTicketReglasArea.areaId))
    .leftJoin(flitoTicketModulos, eq(flitoTicketModulos.id, flitoTicketReglasArea.moduloId))
    .where(id ? eq(flitoTicketReglasArea.id, id) : undefined)
    .orderBy(asc(flitoTicketSistemas.nombre), sql`${flitoTicketModulos.nombre} asc nulls first`);
  return filas.map((f) => ({
    id: f.id,
    sistemaId: f.sistemaId,
    modulo: f.moduloId !== null ? { id: f.moduloId, nombre: f.moduloNombre! } : null,
    area: { id: f.areaId, nombre: f.areaNombre },
  }));
}

/** Crea o cambia la regla de ese sistema y módulo. */
export async function fijarReglaArea({ sistemaId, moduloId, areaId }: FijarReglaAreaBody): Promise<TicketReglaAreaDto> {
  const id = await db.transaction(async (tx) => {
    const [sistema] = await tx.select({ id: flitoTicketSistemas.id }).from(flitoTicketSistemas).where(eq(flitoTicketSistemas.id, sistemaId));
    if (!sistema) throw new TicketReferenciaError('sistemaId', 'El sistema no existe.');
    await exigirActivo(tx, 'areas', areaId);
    if (moduloId) {
      const [modulo] = await tx.select({ id: flitoTicketModulos.id }).from(flitoTicketModulos).where(and(
        eq(flitoTicketModulos.id, moduloId), eq(flitoTicketModulos.sistemaId, sistemaId),
        isNull(flitoTicketModulos.padreId), isNull(flitoTicketModulos.fusionadoEnId))).for('share');
      if (!modulo) throw new TicketReferenciaError('moduloId', 'El módulo no existe en ese sistema o ya se unió con otro.');
    }
    const t = flitoTicketReglasArea;
    const [fila] = await tx.insert(t).values({ sistemaId, moduloId, areaId }).onConflictDoUpdate({
      target: moduloId ? [t.sistemaId, t.moduloId] : [t.sistemaId],
      targetWhere: moduloId ? sql`${t.moduloId} IS NOT NULL` : sql`${t.moduloId} IS NULL`,
      set: { areaId },
    }).returning({ id: t.id });
    return fila!.id;
  });
  return (await listarReglasArea(id))[0]!;
}

export async function quitarReglaArea(id: string): Promise<void> {
  const quitadas = await db.delete(flitoTicketReglasArea).where(eq(flitoTicketReglasArea.id, id)).returning({ id: flitoTicketReglasArea.id });
  if (quitadas.length === 0) throw new TicketNoEncontradoError('La regla no existe.');
}

/** RN-TCK-10. Una regla hacia un área inactiva no se aplica. */
export async function areaPorRegla(tx: Tx, sistemaId: string, moduloId: string | null): Promise<string | null> {
  const t = flitoTicketReglasArea;
  const [regla] = await tx.select({ areaId: t.areaId }).from(t)
    .innerJoin(flitoTicketAreas, and(eq(flitoTicketAreas.id, t.areaId), eq(flitoTicketAreas.activo, true)))
    .where(and(eq(t.sistemaId, sistemaId), moduloId ? or(eq(t.moduloId, moduloId), isNull(t.moduloId)) : isNull(t.moduloId)))
    .orderBy(sql`${t.moduloId} nulls last`).limit(1);
  return regla?.areaId ?? null;
}

// ── Comprobaciones para crear y clasificar ───────────────────────────────────────────────────────────────────────────

export async function exigirActivo(tx: Tx, cual: CatalogoSimple, id: string): Promise<void> {
  const t = TABLA[cual];
  const [fila] = await tx.select({ id: t.id }).from(t).where(and(eq(t.id, id), eq(t.activo, true)));
  if (!fila) {
    throw cual === 'tipos'
      ? new TicketReferenciaError('tipoId', 'El tipo no existe o está inactivo.')
      : new TicketReferenciaError('areaId', 'El área no existe o está inactiva.');
  }
}

/** La prioridad pedida, si está activa; sin pedir ninguna, la de por defecto. */
export async function resolverPrioridad(tx: Tx, codigo?: string): Promise<string> {
  const t = flitoTicketPrioridades;
  const [fila] = await tx.select({ codigo: t.codigo }).from(t)
    .where(codigo ? and(eq(t.codigo, codigo), eq(t.activa, true)) : eq(t.porDefecto, true));
  if (!fila) throw new TicketReferenciaError('prioridad', 'La prioridad no existe o está inactiva.');
  return fila.codigo;
}
