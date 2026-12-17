// Bug #15126 — Compuerta del «Enviar» del SOAT: un SOAT que nació de un trámite (`origen = 'tramite'`) solo se puede
// pedir al gestor mientras algún trámite VIVO que lo enlaza esté en «Asignado» (`habilitaSoportes`). Si todos los
// trámites vivos enlazados ya pasaron de Asignado (Entregado, Aprobado, …) el SOAT se OMITE del envío y se cuenta
// aparte (`fueraDeAsignado`): no es un error ni un 409.
//
//   · El SOAT es por VIN y puede estar compartido por varios trámites (RN-01): basta UN trámite vivo en Asignado
//     para que se pueda enviar. Los trámites anulados no cuentan (no existen, `TRAMITE_VIVO`).
//   · Los SOAT de otro origen (solicitud sin trámite, carga masiva, renovación…) no dependen de un trámite: nunca
//     quedan «fuera de Asignado».
//   · Un SOAT de trámite sin ningún trámite vivo enlazado también queda fuera: ya nada lo pide.
//   · El predicado de estado es el único del módulo de trámites (`habilitaSoportes`); aquí no se repite la lista.
//   · Vive en su propio archivo porque `flito-soat.service.ts` tiene el techo de líneas congelado.
import { and, eq, inArray } from 'drizzle-orm';
import { flitoSoat, flitoTramites } from '../../db/schema.js';
import { TRAMITE_VIVO, type EjecutorTramite } from '../../shared/tramite-vigente.js';
import { habilitaSoportes } from '../flito-tramites/flito-tramites.soportes.js';

/** Ids (de entre `ids`) de SOAT de trámite que NINGÚN trámite vivo enlazado tiene en «Asignado». Lee con el ejecutor dado. */
export async function soatFueraDeAsignado(ejecutor: EjecutorTramite, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const filas = await ejecutor
    .select({ id: flitoSoat.id, flitEstado: flitoTramites.flitEstado })
    .from(flitoSoat)
    .leftJoin(flitoTramites, and(eq(flitoTramites.soatId, flitoSoat.id), TRAMITE_VIVO()))
    .where(and(inArray(flitoSoat.id, ids), eq(flitoSoat.origen, 'tramite')));
  const candidatos = new Set(filas.map((f) => f.id));
  for (const f of filas) if (habilitaSoportes(f.flitEstado)) candidatos.delete(f.id);
  return candidatos;
}

/** Reparte `ids` (en su orden) entre los que se pueden enviar (`aptos`) y los omitidos por estado (`fuera`). */
export async function separarSoatPorAsignado(
  ejecutor: EjecutorTramite, ids: string[],
): Promise<{ aptos: string[]; fuera: Set<string> }> {
  const fuera = await soatFueraDeAsignado(ejecutor, ids);
  return { aptos: ids.filter((id) => !fuera.has(id)), fuera };
}
