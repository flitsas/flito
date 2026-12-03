// Épica #14783 (ADR-0052) — EVIDENCIA de soportes retirados: la lista del contexto y «Ver anterior».
//
//   · Se lista por REGISTRO PADRE (los del contexto: un SOAT compartido la ve en todos sus trámites; un impuesto
//     compartido, solo desde trámites de la MISMA compañía, porque `padres` ya viene acotado por esa frontera).
//   · Tope 200, del más reciente al más antiguo. Sin `motivo` (no se guarda en la evidencia: va al historial/audit).
//   · `heredadoDe` (D5) solo en el contexto `tramite`: el impuesto compartido → su dueño; el SOAT → su trámite origen.
//   · «Ver anterior»: la evidencia debe pertenecer al contexto (si no, 404) y el enlace es firmado y con caducidad.
//   · `logPiiAccess` lo hace la ruta (falla abierto, regla 16: documentos).
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import type { DocumentoAnterior, EvidenciaSoporte, HeredadoDe } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoSoporteEvidencias, flitoSoportes, flitoTramites } from '../../db/schema.js';
import { firmarDescargaEntidad } from '../../services/storage.js';
import { heredadoDelSoat } from '../../shared/soportes/soportes-consulta.js';
import { impuestosCompartidosConTramite } from '../flito-impuestos/impuesto-hermanos.js';
import type { Tx } from './flito-soportes-cambio.adaptadores.js';
import { resolverContexto, type Entrada, type PadresContexto } from './flito-soportes-cambio.contexto.js';

type Ejecutor = typeof db | Tx;

export const TOPE_EVIDENCIA = 200;

function delContexto(p: PadresContexto) {
  const c = [
    ...(p.soatIds.length ? [inArray(flitoSoporteEvidencias.soatId, p.soatIds)] : []),
    ...(p.impuestoIds.length ? [inArray(flitoSoporteEvidencias.impuestoId, p.impuestoIds)] : []),
    ...(p.derechoIds.length ? [inArray(flitoSoporteEvidencias.derechoId, p.derechoIds)] : []),
  ];
  return c.length ? or(...c) : undefined;
}

/** Evidencia del contexto. `null` = el registro no existe (404). */
export async function listarEvidencia(entrada: Entrada, ex: Ejecutor = db): Promise<EvidenciaSoporte[] | null> {
  const ctx = await resolverContexto(ex, entrada);
  if (!ctx) return null;
  const filtro = delContexto(ctx.padres);
  if (!filtro) return [];
  const filas = await ex.select().from(flitoSoporteEvidencias).where(filtro)
    .orderBy(desc(flitoSoporteEvidencias.createdAt), desc(flitoSoporteEvidencias.id)).limit(TOPE_EVIDENCIA);

  // D5: solo desde un trámite hay «trámite actual» frente al que algo es heredado.
  const heredado = new Map<string, HeredadoDe | null>();
  if (entrada.contexto === 'tramite') {
    for (const c of await impuestosCompartidosConTramite(ex, entrada.id)) {
      heredado.set(c.impuestoId, { tramiteId: c.tramiteDuenoId, idFlit: String(c.idFlitDueno ?? '') });
    }
    const [soatId] = ctx.padres.soatIds;
    if (soatId && filas.some((f) => f.soatId === soatId)) {
      heredado.set(soatId, await heredadoDelSoat(soatId, entrada.id, await companiaDeTramite(ex, entrada.id), ex));
    }
  }
  return filas.map((f) => ({
    id: f.id, accion: f.accion as EvidenciaSoporte['accion'], via: f.via as EvidenciaSoporte['via'], tipo: f.tipo,
    registro: f.soatId ? 'soat' : f.impuestoId ? 'impuesto' : 'derecho',
    nombreAnterior: f.nombreAnterior, nombreVigente: f.nombreVigente, usuarioNombre: f.usuarioNombre,
    creadoEn: f.createdAt.toISOString(), contexto: f.contexto as EvidenciaSoporte['contexto'],
    heredadoDe: heredado.get(f.soatId ?? f.impuestoId ?? '') ?? null,
    yaEnviadoAFlit: f.yaEnviadoAFlit,
  }));
}

async function companiaDeTramite(ex: Ejecutor, tramiteId: string): Promise<number | null> {
  const [t] = await ex.select({ c: flitoTramites.companiaId }).from(flitoTramites).where(eq(flitoTramites.id, tramiteId)).limit(1);
  return t?.c ?? null;
}

/** «Ver anterior» de una evidencia del contexto. `null` = no existe o no es del contexto (404, sin distinguir). */
export async function documentoAnterior(entrada: Entrada, evidenciaId: string, ex: Ejecutor = db): Promise<DocumentoAnterior | null> {
  const ctx = await resolverContexto(ex, entrada);
  if (!ctx) return null;
  const filtro = delContexto(ctx.padres);
  if (!filtro) return null;
  const [f] = await ex.select({
    storageKey: flitoSoportes.storageKey, nombreArchivo: flitoSoportes.nombreArchivo, contentType: flitoSoportes.contentType,
  }).from(flitoSoporteEvidencias)
    .innerJoin(flitoSoportes, eq(flitoSoportes.id, flitoSoporteEvidencias.soporteAnteriorId))
    .where(and(eq(flitoSoporteEvidencias.id, evidenciaId), filtro)).limit(1);
  if (!f) return null;
  return { url: firmarDescargaEntidad(f.storageKey), nombreArchivo: f.nombreArchivo, contentType: f.contentType };
}
