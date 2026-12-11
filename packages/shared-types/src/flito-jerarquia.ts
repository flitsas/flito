// Épica #14821 (ADR-0054) — jerarquía de compañías de concesión, espejo de solo lectura de FLIT 2.
// Contrato de `GET /api/flito/jerarquia/companias/:id`
// (diseño docs/diseno/epica-14821-jerarquia-concesiones.md §5 y §8).
//
// El tipo (`tipoFlit2`) se muestra tal como llega de FLIT 2 (RN-JER-14): no hay lista cerrada ni traducción.
// Tipo y NIT de compañía no son PII (RN-JER-11); el DTO no proyecta datos del titular de `clients`.

/** Estado del vínculo tenant FLIT 2 ↔ cliente de FLITO (columna `estado_vinculo`). */
export type EstadoVinculoJerarquia =
  | 'sin_informar'
  | 'sin_padre'
  | 'vinculado'
  | 'hijo_sin_cliente'
  | 'padre_sin_cliente'
  | 'profundidad_invalida'
  | 'nit_duplicado';

/** Compañía (cliente vigente de FLITO) con su dato de jerarquía. */
export interface CompaniaJerarquiaDto {
  clienteId: number;
  nombre: string;
  /** Null si el cliente es persona natural (un «NIT» ahí puede ser una cédula, RN-JER-11) o no hay dato. */
  nit: string | null;
  /** `tenant_type` de FLIT 2 tal cual llega; null si aún no se conoce (p. ej. un padre sin trámites propios). */
  tipoFlit2: string | null;
  /** `«Padre / Hijo»` para un hijo vinculado; el nombre para cabeza o independiente (RN-JER-7). */
  etiqueta: string;
}

export type PosicionJerarquia = 'cabeza' | 'hijo' | 'independiente';

/** Padre o hijo informado por FLIT 2 que aún no existe como cliente vigente. */
export interface PadrePendienteJerarquiaDto {
  nombre: string | null;
  nit: string | null;
}

/**
 * Faceta «Concesión» de los listados (enmienda ADR-0054, Épica #14821): cabeza de red con hijas vinculadas y cliente
 * vigente. Solo id y nombre; nunca NIT (RN-JER-11).
 */
export interface FacetaConcesion {
  id: number;
  nombre: string;
}

/**
 * Filtro «Concesión» de los listados. `concesiones`: ids de cabeza; `sinConcesion`: compañías sin concesión
 * (independientes). Va en body (`POST …/buscar`) o en query según el listado; los ids no son PII.
 */
export interface FiltroConcesion {
  concesiones?: number[];
  sinConcesion?: boolean;
}

/** Respuesta de `GET /api/flito/jerarquia/companias/:id`: solo la concesión propia del cliente (RN-JER-8). */
export interface FichaConcesionDto {
  posicion: PosicionJerarquia;
  compania: CompaniaJerarquiaDto;
  etiqueta: string;
  padre: CompaniaJerarquiaDto | null;
  padrePendiente: PadrePendienteJerarquiaDto | null;
  hijos: CompaniaJerarquiaDto[];
}
