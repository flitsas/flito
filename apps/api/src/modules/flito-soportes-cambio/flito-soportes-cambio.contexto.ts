// Épica #14783 (ADR-0052, Decisión 3) — resolutores del CONTEXTO desde el que se actúa: frontera (404), soportes que le
// pertenecen y regla de vivo. Diseño §«Regla de vivo, contexto y pertenencia» e §«Impuesto compartido».
//
// | ctx      | Frontera (404)                              | Registros del contexto                                   | En curso
// | tramite  | tramiteEnAlcance(id, alcanceDe(req))         | soat(t) ∪ imp(t) ∪ compartidos misma compañía ∪ der(t)   | ESE trámite
// | soat     | buscarConAcceso(id, SoatCtx)                 | el SOAT                                                  | alguno de sus trámites (0 → `sin_tramites`)
// | impuesto | exigirCompaniaPropia + buscarConAcceso       | el impuesto                                              | su trámite o algún hermano (cualquier compañía)
//
// Además, el registro padre del soporte no puede estar `descartado` (ADR-0049): también 409 `TRAMITE_NO_VIVO`.
// Las fronteras de los módulos se cargan a demanda (`import()`): los módulos dueños importarán el núcleo (envoltorios
// B2/B3) y un import estático cerraría el ciclo en la carga.
import { asc, eq, inArray } from 'drizzle-orm';
import type { Request } from 'express';
import {
  motivoNoEnCurso, type ContextoCambioSoporte, type EstadoCambioSoportes, type MotivoNoEnCurso,
} from '@operaciones/shared-types';
import { flitoDerechosTramite, flitoImpuestos, flitoSoat, flitoTramites } from '../../db/schema.js';
import { alcanceDe } from '../../shared/middleware/frontera-enlace.js';
import type { Lector } from '../../shared/soportes/soportes-cambiabilidad.js';
import {
  impuestosCompartidosConTramite, tramitesHermanosDeImpuesto, tramitesHermanosMismaCompania,
} from '../flito-impuestos/impuesto-hermanos.js';

export interface Entrada { contexto: ContextoCambioSoporte; id: string }

/** Registros padre cuyos soportes pertenecen al contexto. */
export interface PadresContexto { soatIds: string[]; impuestoIds: string[]; derechoIds: string[] }

export type MotivoNoVivo = EstadoCambioSoportes['motivoNoVivo'];

export interface ContextoResuelto {
  entrada: Entrada;
  padres: PadresContexto;
  vivo: boolean;
  motivoNoVivo: MotivoNoVivo;
  /** Trámites que se bloquean (paso 1 del orden de locks), sin el dueño del impuesto (ese va con `bloquearTramite`). */
  tramites: string[];
  /** Franja: contexto `tramite` o `impuesto` (el de su trámite). */
  tramite: { id: string; idFlit: string | null; estado: string | null; flitEstado: string | null } | null;
  tramitesTotal: number | null;
  tramitesEnCurso: number | null;
  /** Estado del SOAT / impuesto del contexto (para la reversa). */
  estadoRegistro: string | null;
}

/** ¿El contexto está dentro de la frontera del usuario? Mismo criterio que `GET {base}/:id/soportes` de cada módulo. */
export async function enFrontera(req: Request, e: Entrada): Promise<boolean> {
  const user = req.user!;
  if (e.contexto === 'tramite') {
    const { tramiteEnAlcance } = await import('../flito-tramites/flito-tramites.alcance.js');
    return tramiteEnAlcance(e.id, await alcanceDe(req));
  }
  if (e.contexto === 'soat') {
    const { buscarConAcceso, contextoSoat } = await import('../flito-soat/flito-soat.service.js');
    return (await buscarConAcceso(e.id, await contextoSoat(user))) !== null;
  }
  const [{ contextoImpuesto }, { exigirCompaniaPropia }, { buscarConAcceso }] = await Promise.all([
    import('../flito-impuestos/flito-impuestos.routes.js'),
    import('../flito-impuestos/flito-impuestos.alcance.js'),
    import('../flito-impuestos/flito-impuestos.service.js'),
  ]);
  const ctx = await contextoImpuesto(user);
  await exigirCompaniaPropia([e.id], ctx);
  return (await buscarConAcceso(e.id, ctx)) !== null;
}

type FilaTramite = { id: string; idFlit: string | null; estado: string | null; flitEstado: string | null; fechaAprobacion: Date | null };

const COLS_TRAMITE = {
  id: flitoTramites.id, idFlit: flitoTramites.idFlit, estado: flitoTramites.estado, flitEstado: flitoTramites.flitEstado,
  fechaAprobacion: flitoTramites.fechaAprobacion,
};

async function leerTramites(lector: Lector, ids: readonly string[]): Promise<FilaTramite[]> {
  if (ids.length === 0) return [];
  return lector.select(COLS_TRAMITE).from(flitoTramites).where(inArray(flitoTramites.id, [...ids])).orderBy(asc(flitoTramites.id));
}

/** Resumen de vivo sobre un conjunto de trámites: vivo si ALGUNO está en curso. */
function vivoDe(ts: readonly FilaTramite[]): { vivo: boolean; motivo: MotivoNoEnCurso | null; enCurso: number } {
  const motivos = ts.map((t) => motivoNoEnCurso(t));
  const enCurso = motivos.filter((m) => m === null).length;
  return { vivo: enCurso > 0, motivo: enCurso > 0 ? null : (motivos[0] ?? null), enCurso };
}

/**
 * Resuelve el contexto (sin bloqueo; el núcleo lo repite con la `tx` tras los locks). `null` = el registro no existe
 * (la ruta responde 404).
 */
export async function resolverContexto(lector: Lector, e: Entrada): Promise<ContextoResuelto | null> {
  if (e.contexto === 'tramite') {
    const [t] = await lector.select({
      ...COLS_TRAMITE, soatId: flitoTramites.soatId, impuestoId: flitoImpuestos.id, derechoId: flitoDerechosTramite.id,
    }).from(flitoTramites)
      .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, flitoTramites.id))
      .leftJoin(flitoDerechosTramite, eq(flitoDerechosTramite.tramiteId, flitoTramites.id))
      .where(eq(flitoTramites.id, e.id)).limit(1);
    if (!t) return null;
    const compartidos = await impuestosCompartidosConTramite(lector, e.id);
    const motivo = motivoNoEnCurso(t);
    return {
      entrada: e,
      padres: {
        soatIds: t.soatId ? [t.soatId] : [],
        impuestoIds: [...new Set([...(t.impuestoId ? [t.impuestoId] : []), ...compartidos.map((c) => c.impuestoId)])],
        derechoIds: t.derechoId ? [t.derechoId] : [],
      },
      vivo: motivo === null, motivoNoVivo: motivo, tramites: [e.id],
      tramite: { id: t.id, idFlit: t.idFlit, estado: t.estado, flitEstado: t.flitEstado },
      tramitesTotal: null, tramitesEnCurso: null, estadoRegistro: null,
    };
  }
  if (e.contexto === 'soat') {
    const [s] = await lector.select({ id: flitoSoat.id, estado: flitoSoat.estado }).from(flitoSoat).where(eq(flitoSoat.id, e.id)).limit(1);
    if (!s) return null;
    const ts = await lector.select(COLS_TRAMITE).from(flitoTramites).where(eq(flitoTramites.soatId, e.id)).orderBy(asc(flitoTramites.id));
    const v = vivoDe(ts);
    const motivoNoVivo: MotivoNoVivo = s.estado === 'descartado' ? 'descartado' : ts.length === 0 ? 'sin_tramites' : v.motivo;
    return {
      entrada: e, padres: { soatIds: [e.id], impuestoIds: [], derechoIds: [] },
      vivo: s.estado !== 'descartado' && v.vivo, motivoNoVivo: s.estado !== 'descartado' && v.vivo ? null : motivoNoVivo,
      tramites: ts.map((t) => t.id), tramite: null, tramitesTotal: ts.length, tramitesEnCurso: v.enCurso, estadoRegistro: s.estado,
    };
  }
  const [i] = await lector.select({ id: flitoImpuestos.id, estado: flitoImpuestos.estado, tramiteId: flitoImpuestos.tramiteId })
    .from(flitoImpuestos).where(eq(flitoImpuestos.id, e.id)).limit(1);
  if (!i) return null;
  const hermanos = await tramitesHermanosDeImpuesto(lector, e.id);
  const ts = await leerTramites(lector, [i.tramiteId, ...hermanos]);
  const v = vivoDe(ts);
  const dueno = ts.find((t) => t.id === i.tramiteId) ?? null;
  const descartado = i.estado === 'descartado';
  return {
    entrada: e, padres: { soatIds: [], impuestoIds: [e.id], derechoIds: [] },
    vivo: !descartado && v.vivo, motivoNoVivo: descartado ? 'descartado' : v.vivo ? null : (dueno ? motivoNoEnCurso(dueno) : v.motivo),
    // Solo el dueño se bloquea (con `bloquearTramite`, en el núcleo); los hermanos de otra compañía no se tocan.
    tramites: [],
    tramite: dueno ? { id: dueno.id, idFlit: dueno.idFlit, estado: dueno.estado, flitEstado: dueno.flitEstado } : null,
    tramitesTotal: ts.length, tramitesEnCurso: v.enCurso, estadoRegistro: i.estado,
  };
}

/** ¿El soporte pertenece al contexto? (lo que no, 404 — también un impuesto de otra compañía). */
export function perteneceAlContexto(
  ctx: ContextoResuelto, s: { soatId: string | null; impuestoId: string | null; derechoId: string | null },
): boolean {
  return (s.soatId !== null && ctx.padres.soatIds.includes(s.soatId))
    || (s.impuestoId !== null && ctx.padres.impuestoIds.includes(s.impuestoId))
    || (s.derechoId !== null && ctx.padres.derechoIds.includes(s.derechoId));
}

/** Trámite dueño de un impuesto (para `bloquearTramite`, la evidencia y el historial). */
export async function tramiteDuenoDeImpuesto(lector: Lector, impuestoId: string): Promise<string | null> {
  const [i] = await lector.select({ t: flitoImpuestos.tramiteId }).from(flitoImpuestos).where(eq(flitoImpuestos.id, impuestoId)).limit(1);
  return i?.t ?? null;
}

/**
 * Trámites que reciben la fila de historial del soporte: SOAT → todos los del SOAT (P-3b); impuesto → su trámite + los
 * hermanos de la MISMA compañía; derecho → su trámite. Más el trámite del contexto, si lo hay.
 */
export async function tramitesDelHistorial(
  lector: Lector, s: { soatId: string | null; impuestoId: string | null; derechoId: string | null }, ctx: ContextoResuelto,
): Promise<string[]> {
  const ids = new Set<string>(ctx.entrada.contexto === 'tramite' ? [ctx.entrada.id] : []);
  if (s.soatId) {
    for (const t of await lector.select({ id: flitoTramites.id }).from(flitoTramites).where(eq(flitoTramites.soatId, s.soatId))) ids.add(t.id);
  }
  if (s.impuestoId) {
    const dueno = await tramiteDuenoDeImpuesto(lector, s.impuestoId);
    if (dueno) ids.add(dueno);
    for (const t of await tramitesHermanosMismaCompania(lector, s.impuestoId)) ids.add(t);
  }
  if (s.derechoId) {
    const [d] = await lector.select({ t: flitoDerechosTramite.tramiteId }).from(flitoDerechosTramite)
      .where(eq(flitoDerechosTramite.id, s.derechoId)).limit(1);
    if (d?.t) ids.add(d.t);
  }
  return [...ids];
}
