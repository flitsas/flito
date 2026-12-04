// FLITO — Filtro «Concesión» de los listados (Épica #14821, bloque FRONTEND).
//
// Una sola fuente para SOAT, impuestos, trámites y costos: opciones del multiselect y traducción a los
// parámetros de la API. El contrato del backend es `concesiones` (ids separados por coma) y `sinConcesion`
// (1/0). La opción «Sin concesión (independientes)» no es un id: viaja como token en la selección de la UI
// y se traduce aquí a `sinConcesion=1`. Las facetas solo traen compañías padre (nunca hijas).
import type { OpcionFiltro } from '../flit/ThFiltroMulti';

/** Token interno de la opción «Sin concesión». Nunca se envía a la API tal cual. */
export const SIN_CONCESION = '__sin_concesion__';
export const ETIQUETA_SIN_CONCESION = 'Sin concesión (independientes)';

/** Opciones del multiselect «Concesión»: las cabezas de grupo y, al final, «Sin concesión». */
export function opcionesConcesion(concesiones: { id: number | string; nombre: string }[]): OpcionFiltro[] {
  return [
    ...concesiones.map((c) => ({ value: String(c.id), label: c.nombre })),
    { value: SIN_CONCESION, label: ETIQUETA_SIN_CONCESION },
  ];
}

/** Parámetros de los GET (query): `concesiones` como csv de ids y `sinConcesion` como '1'. */
export function parametrosConcesion(seleccion: string[]): { concesiones?: string; sinConcesion?: '1' } {
  const ids = seleccion.filter((v) => v !== SIN_CONCESION);
  return {
    ...(ids.length ? { concesiones: ids.join(',') } : {}),
    ...(seleccion.includes(SIN_CONCESION) ? { sinConcesion: '1' as const } : {}),
  };
}

/** Cuerpo de los POST de export (schema `.strict()` en backend): ids numéricos y `sinConcesion` booleano. */
export function parametrosConcesionCuerpo(seleccion: string[]): { concesiones?: number[]; sinConcesion?: boolean } {
  const ids = seleccion.filter((v) => v !== SIN_CONCESION).map(Number);
  return {
    ...(ids.length ? { concesiones: ids } : {}),
    ...(seleccion.includes(SIN_CONCESION) ? { sinConcesion: true } : {}),
  };
}

/** Texto del chip «Quitar filtro Concesión: …» con los nombres de la selección. */
export function textoConcesion(seleccion: string[], opciones: OpcionFiltro[]): string {
  return seleccion
    .map((v) => opciones.find((o) => o.value === v)?.label ?? v)
    .join(', ');
}
