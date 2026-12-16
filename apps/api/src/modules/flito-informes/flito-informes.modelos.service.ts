// Épica #14911 (ADR-0061, PR b) — modelos de informe (diseño §3.4, decisiones D-b8 y D-b13).
//
// RN-INF-M1 · Normalización (D-b8): la portada va siempre; las secciones se guardan en el orden FIJO del catálogo;
//   los indicadores solo existen con la sección `kpis` (si no, se guardan vacíos) y van en el orden del catálogo. Que
//   `kpis` traiga ≥ 1 indicador lo valida la ruta (Zod).
// RN-INF-M2 · Nombre único sin distinguir mayúsculas entre los no eliminados (índice `uq_flito_informe_modelos_nombre`)
//   → 409 `MODELO_NOMBRE_DUPLICADO`.
// RN-INF-M3 · D-b13: apagar `permiteProgramacion` con programaciones activas → 409 `MODELO_CON_PROGRAMACIONES`.
// RN-INF-M4 · Borrado lógico (nunca físico): responde cuántas programaciones activas quedan sin modelo válido. Los
//   informes ya generados no cambian (manda su instantánea).
// `audit()` en cada mutación, sin el cuerpo completo.
import {
  INDICADORES_INFORME, SECCIONES_INFORME,
  type CuerpoModeloInforme, type ListaModelosInforme, type ModeloInforme, type RespuestaBorrarModelo,
} from '@operaciones/shared-types';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { Request } from 'express';
import { db } from '../../db/client.js';
import { flitoInformeModelos, flitoInformeProgramaciones } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import {
  ModeloConProgramacionesError, ModeloNoEncontradoError, NombreModeloDuplicadoError,
} from './flito-informes.errors.js';

type FilaModelo = typeof flitoInformeModelos.$inferSelect;

/** D-b8 (pura): portada siempre, orden del catálogo, indicadores solo con `kpis`. */
export function normalizarModelo(c: CuerpoModeloInforme): CuerpoModeloInforme {
  const pedidas = new Set(c.secciones);
  const secciones = SECCIONES_INFORME.filter((s) => s === 'portada' || pedidas.has(s));
  const indicadores = secciones.includes('kpis') ? INDICADORES_INFORME.filter((i) => c.indicadores.includes(i)) : [];
  return {
    nombre: c.nombre.trim(), secciones, indicadores, requiereRevision: c.requiereRevision,
    permiteProgramacion: c.permiteProgramacion,
  };
}

export const aModelo = (f: FilaModelo): ModeloInforme => ({
  id: f.id, nombre: f.nombre, secciones: f.secciones, indicadores: f.indicadores, requiereRevision: f.requiereRevision,
  permiteProgramacion: f.permiteProgramacion, creadoEn: f.creadoEn.toISOString(), actualizadoEn: f.actualizadoEn.toISOString(),
});

const esNombreDuplicado = (e: unknown): boolean => {
  const x = e as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } } | null;
  const c = x?.cause ?? x;
  return c?.code === '23505' && (c.constraint_name === undefined || c.constraint_name === 'uq_flito_informe_modelos_nombre');
};

/**
 * Programaciones activas (no eliminadas) del modelo. `modeloId` es el id literal o, dentro de un select, la referencia
 * al `id` del modelo YA CALIFICADA con su tabla: Drizzle emite una columna suelta sin tabla en un select de una sola
 * tabla, y en la subconsulta `"id"` se resolvería al `p.id` de la programación (el conteo daba siempre 0).
 */
const programacionesActivas = (modeloId: SQL | string) => sql<number>`(
  select count(*)::int from ${flitoInformeProgramaciones} p
  where p.modelo_id = ${modeloId} and p.activa and p.eliminado_en is null)`;

type Ejecutor = Pick<typeof db, 'execute'>;

/** Programaciones activas de un modelo concreto. */
async function contarProgramaciones(q: Ejecutor, id: string): Promise<number> {
  const filas = await q.execute<{ n: number }>(sql`select ${programacionesActivas(id)} as n`);
  return Number(filas[0]?.n ?? 0);
}

/** `GET /modelos`: los no eliminados, por nombre, cada uno con sus programaciones activas (N3). */
export async function listarModelos(): Promise<ListaModelosInforme> {
  const filas = await db.select({ m: flitoInformeModelos, programaciones: programacionesActivas(sql`${flitoInformeModelos}.id`) })
    .from(flitoInformeModelos)
    .where(isNull(flitoInformeModelos.eliminadoEn))
    .orderBy(asc(sql`lower(${flitoInformeModelos.nombre})`), asc(flitoInformeModelos.id));
  return { modelos: filas.map((f) => ({ ...aModelo(f.m), programaciones: Number(f.programaciones) })) };
}

/** El modelo vivo (no eliminado) o `ModeloNoEncontradoError`. */
export async function modeloVigente(id: string): Promise<ModeloInforme> {
  const [f] = await db.select().from(flitoInformeModelos)
    .where(and(eq(flitoInformeModelos.id, id), isNull(flitoInformeModelos.eliminadoEn))).limit(1);
  if (!f) throw new ModeloNoEncontradoError();
  return aModelo(f);
}

export async function crearModelo(cuerpo: CuerpoModeloInforme, req: Request): Promise<ModeloInforme> {
  const m = normalizarModelo(cuerpo);
  const usuarioId = req.user!.sub;
  let fila: FilaModelo | undefined;
  try {
    [fila] = await db.insert(flitoInformeModelos)
      .values({ ...m, creadoPorId: usuarioId, actualizadoPorId: usuarioId })
      .returning();
  } catch (e) {
    if (esNombreDuplicado(e)) throw new NombreModeloDuplicadoError();
    throw e;
  }
  await audit(req, { action: 'create', resource: 'flito_informe_modelo', resourceId: fila!.id, detail: `secciones=${m.secciones.length}` });
  return aModelo(fila!);
}

export async function actualizarModelo(id: string, cuerpo: CuerpoModeloInforme, req: Request): Promise<ModeloInforme> {
  const m = normalizarModelo(cuerpo);
  const fila = await db.transaction(async (tx) => {
    const [actual] = await tx.select({ permite: flitoInformeModelos.permiteProgramacion }).from(flitoInformeModelos)
      .where(and(eq(flitoInformeModelos.id, id), isNull(flitoInformeModelos.eliminadoEn))).for('update').limit(1);
    if (!actual) throw new ModeloNoEncontradoError();
    if (actual.permite && !m.permiteProgramacion) {
      const n = await contarProgramaciones(tx, id);
      if (n > 0) throw new ModeloConProgramacionesError(n);
    }
    try {
      const [f] = await tx.update(flitoInformeModelos)
        .set({ ...m, actualizadoPorId: req.user!.sub, actualizadoEn: new Date() })
        .where(eq(flitoInformeModelos.id, id))
        .returning();
      return f!;
    } catch (e) {
      if (esNombreDuplicado(e)) throw new NombreModeloDuplicadoError();
      throw e;
    }
  });
  await audit(req, { action: 'update', resource: 'flito_informe_modelo', resourceId: id, detail: `secciones=${m.secciones.length}` });
  return aModelo(fila);
}

export async function borrarModelo(id: string, req: Request): Promise<RespuestaBorrarModelo> {
  const programaciones = await db.transaction(async (tx) => {
    const [f] = await tx.update(flitoInformeModelos)
      .set({ eliminadoEn: new Date(), eliminadoPorId: req.user!.sub, actualizadoEn: new Date() })
      .where(and(eq(flitoInformeModelos.id, id), isNull(flitoInformeModelos.eliminadoEn)))
      .returning({ id: flitoInformeModelos.id });
    if (!f) throw new ModeloNoEncontradoError();
    return contarProgramaciones(tx, id);
  });
  await audit(req, { action: 'delete', resource: 'flito_informe_modelo', resourceId: id, detail: `programaciones_sin_modelo=${programaciones}` });
  return { programacionesSinModelo: programaciones };
}
