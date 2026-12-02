// Épica #14821 (ADR-0054) — jerarquía de compañías de concesión, espejo de solo lectura de FLIT 2.
// Contrato de `GET /api/flito/jerarquia/companias/:id` y `GET /api/flito/jerarquia/pendientes`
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

/** Por qué una compañía aparece en `GET /pendientes` (subconjunto de `EstadoVinculoJerarquia`). */
export type MotivoPendienteJerarquia =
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

export type RolJerarquia = 'cabeza' | 'hijo' | 'independiente';

/** Padre o hijo informado por FLIT 2 que aún no existe como cliente vigente. */
export interface PadrePendienteJerarquiaDto {
  nombre: string | null;
  nit: string | null;
}

/** Respuesta de `GET /api/flito/jerarquia/companias/:id`: solo la concesión propia del cliente (RN-JER-8). */
export interface FichaConcesionDto {
  rol: RolJerarquia;
  compania: CompaniaJerarquiaDto;
  etiqueta: string;
  padre: CompaniaJerarquiaDto | null;
  padrePendiente: PadrePendienteJerarquiaDto | null;
  hijos: CompaniaJerarquiaDto[];
  hijosPendientes: number;
}

/** Ítem de `GET /api/flito/jerarquia/pendientes` (RN-JER-13). */
export interface PendienteJerarquiaDto {
  tenantId: string;
  nombre: string | null;
  nit: string | null;
  tipo: string | null;
  motivo: MotivoPendienteJerarquia;
}

export interface PendientesJerarquiaRespuesta {
  items: PendienteJerarquiaDto[];
}
