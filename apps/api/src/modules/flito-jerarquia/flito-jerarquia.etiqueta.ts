// FLITO jerarquía de compañías de concesión — etiqueta «Padre / Hijo» (RN-JER-7, Épica #14821, ADR-0054).
// Función PURA: se calcula en el backend y se entrega solo en la ficha del cliente; el web no la recalcula ni la
// propaga a otras pantallas. El tipo de FLIT 2 NO se traduce (RN-JER-14); aquí solo van nombres.

/** Nombre comparable: sin espacios de más y sin distinguir mayúsculas (dos hijos «Renting S.A.» y «RENTING  S.A.» son homónimos). */
export const nombreComparable = (nombre: string): string => nombre.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');

/** Texto base de la etiqueta de un hijo vinculado: `«<padre> / <hijo>»`. */
export const etiquetaBase = (padreNombre: string, hijoNombre: string): string => `${padreNombre.trim()} / ${hijoNombre.trim()}`;

export interface ParConcesion {
  clienteId: number;
  padreNombre: string;
  hijoNombre: string;
}

/** ¿Otro cliente vinculado comparte la misma etiqueta (mismo nombre de padre y de hijo)? */
export function hayHomonimo(par: ParConcesion, vinculados: ParConcesion[]): boolean {
  const clave = nombreComparable(etiquetaBase(par.padreNombre, par.hijoNombre));
  return vinculados.some((o) => o.clienteId !== par.clienteId
    && nombreComparable(etiquetaBase(o.padreNombre, o.hijoNombre)) === clave);
}

/**
 * Etiqueta de un hijo vinculado. Con homónimo se añade ` (NIT <nit>)`; si el NIT no se puede mostrar (persona
 * natural) se añade ` (cliente <id>)`: el id de `clients` es opaco y no es un dato personal.
 */
export function etiquetaHijo(par: ParConcesion, nit: string | null, homonimo: boolean): string {
  const base = etiquetaBase(par.padreNombre, par.hijoNombre);
  if (!homonimo) return base;
  return nit ? `${base} (NIT ${nit})` : `${base} (cliente ${par.clienteId})`;
}
