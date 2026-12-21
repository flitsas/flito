// Épica #14911 (ADR-0061, PR b) — «Su día en Operaciones» de la ficha Cliente 360 (§2.8 Opción 2, decisión D-b11).
//
// RN-C360-R1 · Manuales: SOLO las de la compañía abierta (se editan donde se ven), responsable SIEMPRE «operaciones»
//   (la ruta rechaza otro valor). Orden del día: hora y, a la misma hora, `orden` (el orden manual solo desempata
//   entre filas de la misma hora; no hace falta columna nueva: el índice `(compania_id, hora, orden)` ya lo sirve).
// RN-C360-R2 · Automáticas («FLITO lo hace», solo lectura): de la cabeza y sus hijas `vinculado` (`companiasDeConcesion`),
//   una fila por hora de cada config de envío de soportes EN MARCHA (`activa` | `en_prueba`, como el cron), cada una
//   con su `compania` (id y nombre) para que la UI la nombre en una concesión. Una config `pausada` no se pinta: lo automatizado nunca miente.
//   (c1, §4.4 y N-c3) Más una fila por programación de informes DIARIA, activa, no eliminada y con modelo válido
//   (vigente + `permiteProgramacion`), a su hora: «Preparar el informe diario «{modelo}» para revisar» (el cron lo deja
//   por revisar; nada sale solo). Pausadas y sin modelo válido no se pintan. Las demás frecuencias no pintan fila
//   diaria. Van en su sobre `ok | error`: si fallan, las manuales llegan igual.
// RN-C360-R3 · Tope de `FILAS_RUTINA_MAX` filas vivas por compañía (422 `RUTINA_LLENA`), contado con la fila del
//   cliente bloqueada (`FOR UPDATE`) para que dos altas a la vez no lo pasen. Borrado lógico. `audit()` en cada
//   mutación, sin el texto de la tarea.
import {
  FILAS_RUTINA_MAX,
  type BloqueTorreCliente, type FilaRutinaAutomatica, type FilaRutinaCliente360, type GuardarFilaRutinaBody,
  type RutinaCliente360,
} from '@operaciones/shared-types';
import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import type { Request } from 'express';
import { db } from '../../db/client.js';
import {
  clients, flitoClienteRutina, flitoEnvioSoportesConfig, flitoInformeModelos, flitoInformeProgramaciones,
} from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { audit } from '../../shared/middleware/audit.js';
import { companiasDeConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { ClienteNoEncontradoError, FilaRutinaNoEncontradaError, RutinaLlenaError } from './flito-clientes-360.errors.js';

const log = loggerFor('flito-clientes-360');

export const TAREA_ENVIO_SOPORTES = 'Envío de soportes por correo';
/** N-c3: tarea de la fila automática de un informe programado diario. */
export const tareaInformeDiario = (modelo: string): string => `Preparar el informe diario «${modelo}» para revisar`;

type FilaBd = typeof flitoClienteRutina.$inferSelect;

/** `time` de Postgres (`HH:MM:SS`) → `HH:MM`. */
const hhmm = (t: string): string => t.slice(0, 5);

const aFila = (f: FilaBd): FilaRutinaCliente360 => ({
  id: f.id, hora: hhmm(f.hora), tarea: f.tarea, responsable: f.responsable, orden: f.orden, actualizadoEn: f.actualizadoEn.toISOString(),
});

/** Acceso a datos de las automáticas. Objeto para que los tests lo sustituyan con `vi.spyOn`. */
export const repoRutina = {
  /** Configs abiertas de envío de soportes en marcha de las compañías dadas. */
  async enviosEnMarcha(ids: readonly number[]): Promise<{ companiaId: number; horas: number[] }[]> {
    if (!ids.length) return [];
    const filas = await db.select({ companiaId: flitoEnvioSoportesConfig.companiaId, horas: flitoEnvioSoportesConfig.horas })
      .from(flitoEnvioSoportesConfig)
      .where(and(inArray(flitoEnvioSoportesConfig.companiaId, [...ids]), isNull(flitoEnvioSoportesConfig.vigenteHasta),
        inArray(flitoEnvioSoportesConfig.estado, ['activa', 'en_prueba'])));
    return filas.map((f) => ({ companiaId: f.companiaId, horas: (f.horas ?? []).map(Number) }));
  },
  /** Programaciones de informes diarias, activas, vivas y con modelo válido de las compañías dadas. */
  async informesDiarios(ids: readonly number[]): Promise<{ companiaId: number; hora: number; modelo: string }[]> {
    if (!ids.length) return [];
    const P = flitoInformeProgramaciones;
    return db.select({ companiaId: P.companiaId, hora: P.hora, modelo: flitoInformeModelos.nombre })
      .from(P).innerJoin(flitoInformeModelos, eq(flitoInformeModelos.id, P.modeloId))
      .where(and(inArray(P.companiaId, [...ids]), eq(P.frecuencia, 'diaria'), eq(P.activa, true), isNull(P.eliminadoEn),
        isNull(flitoInformeModelos.eliminadoEn), eq(flitoInformeModelos.permiteProgramacion, true)));
  },
};

/** RN-C360-R2 (pura): una fila por hora y compañía (con su `compania`), ordenadas por hora y nombre de compañía. */
export function filasAutomaticas(
  companias: readonly { id: number; nombre: string }[], envios: readonly { companiaId: number; horas: number[] }[],
  informes: readonly { companiaId: number; hora: number; modelo: string }[] = [],
): FilaRutinaAutomatica[] {
  const nombre = new Map(companias.map((c) => [c.id, c.nombre]));
  const filas: FilaRutinaAutomatica[] = [];
  // Bug #15200 — `envios` trae una entrada por programación: las horas se unen por compañía.
  const horasPorCompania = new Map<number, Set<number>>();
  for (const e of envios) {
    horasPorCompania.set(e.companiaId, new Set([...(horasPorCompania.get(e.companiaId) ?? []), ...e.horas]));
  }
  for (const [companiaId, horas] of horasPorCompania) {
    for (const h of [...horas].filter((x) => Number.isInteger(x) && x >= 0 && x <= 23)) {
      filas.push({
        hora: `${String(h).padStart(2, '0')}:00`, tarea: TAREA_ENVIO_SOPORTES, origen: 'envio_soportes',
        compania: { id: companiaId, nombre: nombre.get(companiaId) ?? '' },
      });
    }
  }
  for (const i of informes) {
    if (!Number.isInteger(i.hora) || i.hora < 0 || i.hora > 23) continue;
    filas.push({
      hora: `${String(i.hora).padStart(2, '0')}:00`, tarea: tareaInformeDiario(i.modelo), origen: 'informe_programado',
      compania: { id: i.companiaId, nombre: nombre.get(i.companiaId) ?? '' },
    });
  }
  return filas.sort((a, b) => a.hora.localeCompare(b.hora) || a.compania.nombre.localeCompare(b.compania.nombre, 'es'));
}

/** `GET /clientes/:clienteId/rutina`. */
export async function listarRutina(clienteId: number): Promise<RutinaCliente360> {
  const concesion = await companiasDeConcesion(clienteId);
  if (!concesion.companias.length) throw new ClienteNoEncontradoError();
  const filas = await db.select().from(flitoClienteRutina)
    .where(and(eq(flitoClienteRutina.companiaId, clienteId), isNull(flitoClienteRutina.eliminadoEn)))
    .orderBy(asc(flitoClienteRutina.hora), asc(flitoClienteRutina.orden), asc(flitoClienteRutina.creadoEn));

  let automaticas: BloqueTorreCliente<FilaRutinaAutomatica[]>;
  try {
    const ids = concesion.companias.map((c) => c.id);
    const [envios, informes] = await Promise.all([repoRutina.enviosEnMarcha(ids), repoRutina.informesDiarios(ids)]);
    automaticas = { estado: 'ok', datos: filasAutomaticas(concesion.companias, envios, informes) };
  } catch (e) {
    log.warn({ op: 'rutina-automaticas', clienteId, err: e instanceof Error ? e.name : undefined }, 'rutina: no se pudieron derivar las filas automáticas');
    automaticas = { estado: 'error', motivo: 'no_disponible' };
  }
  return { manuales: filas.map(aFila), automaticas };
}

/** `PUT /clientes/:clienteId/rutina`: sin `id` crea, con `id` edita (solo filas de esa compañía). */
export async function guardarFilaRutina(clienteId: number, body: GuardarFilaRutinaBody, req: Request): Promise<FilaRutinaCliente360> {
  const usuarioId = req.user!.sub;
  const ahora = new Date();
  const fila = await db.transaction(async (tx) => {
    const [cliente] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, clienteId), isNull(clients.deletedAt))).for('update').limit(1);
    if (!cliente) throw new ClienteNoEncontradoError();
    // D-b11: las filas manuales son siempre de Operaciones (la ruta ya lo valida; aquí se fuerza).
    const valores = { hora: body.hora, tarea: body.tarea.trim(), responsable: 'operaciones' as const, orden: body.orden };
    if (body.id) {
      const [f] = await tx.update(flitoClienteRutina)
        .set({ ...valores, actualizadoPorId: usuarioId, actualizadoEn: ahora })
        .where(and(eq(flitoClienteRutina.id, body.id), eq(flitoClienteRutina.companiaId, clienteId), isNull(flitoClienteRutina.eliminadoEn)))
        .returning();
      if (!f) throw new FilaRutinaNoEncontradaError();
      return f;
    }
    const [{ n }] = await tx.select({ n: count() }).from(flitoClienteRutina)
      .where(and(eq(flitoClienteRutina.companiaId, clienteId), isNull(flitoClienteRutina.eliminadoEn)));
    if (Number(n) >= FILAS_RUTINA_MAX) throw new RutinaLlenaError();
    const [f] = await tx.insert(flitoClienteRutina)
      .values({ companiaId: clienteId, ...valores, creadoPorId: usuarioId, actualizadoPorId: usuarioId })
      .returning();
    return f!;
  });
  await audit(req, {
    action: body.id ? 'update' : 'create', resource: 'flito_cliente_rutina', resourceId: fila.id,
    detail: `compania=${clienteId} hora=${body.hora}`,
  });
  return aFila(fila);
}

/** `DELETE /clientes/:clienteId/rutina/:filaId`: borrado lógico. */
export async function borrarFilaRutina(clienteId: number, filaId: string, req: Request): Promise<void> {
  const ahora = new Date();
  const [f] = await db.update(flitoClienteRutina)
    .set({ eliminadoEn: ahora, eliminadoPorId: req.user!.sub, actualizadoEn: ahora, actualizadoPorId: req.user!.sub })
    .where(and(eq(flitoClienteRutina.id, filaId), eq(flitoClienteRutina.companiaId, clienteId), isNull(flitoClienteRutina.eliminadoEn)))
    .returning({ id: flitoClienteRutina.id });
  if (!f) throw new FilaRutinaNoEncontradaError();
  await audit(req, { action: 'delete', resource: 'flito_cliente_rutina', resourceId: filaId, detail: `compania=${clienteId}` });
}
