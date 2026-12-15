// Épica #15021 (bloque 4, diseño §5.4 y §7.4; UX `docs/ux/logistica-direcciones-15021.md` §3 y §13) — contrato de la
// libreta de direcciones de entrega por compañía: `/api/flito/logistica/direcciones`.
//
// Una dirección nunca se borra: se desactiva. Al programar una entrega se COPIA al acta, así que editarla o desactivarla
// no cambia lo que ya salió. `contactoNombre` y `contactoTelefono` son datos personales (regla 16): nunca van en URL,
// toast, log ni aviso; los toasts nombran solo el alias. Al desactivar una dirección se borran su nombre y su teléfono de
// contacto (minimización, `docs/privacy/retencion-flito-logistica.md`); la copia del acta no cambia.

/** Máximo de direcciones ACTIVAS por compañía (UX §3, P2). Al llegar, el alta responde 409 `DIRECCIONES_TOPE`. */
export const TOPE_DIRECCIONES_ACTIVAS = 50;

/** `maxLength` de cada campo: el mismo largo que la columna (y que la copia en el acta). */
export const LARGO_DIRECCION_CLIENTE = {
  alias: 80,
  direccion: 300,
  municipio: 120,
  indicaciones: 300,
  contactoNombre: 150,
  contactoTelefono: 30,
} as const;

/**
 * Caracteres admitidos en el teléfono del contacto (además debe traer al menos un dígito). «Mi ruta» lo ofrece como
 * enlace `tel:` (D5): solo números, espacios y `+ ( ) - .`. Una extensión va en las indicaciones.
 */
export const PATRON_TELEFONO_DIRECCION = /^[0-9+()\-.\s]+$/;

/** `codigo` de los 409 de la libreta (P2): el alias ya existe entre las activas, o la compañía llegó al tope. */
export const CODIGO_ERROR_DIRECCIONES = {
  ALIAS_REPETIDO: 'DIRECCION_ALIAS_REPETIDO',
  TOPE: 'DIRECCIONES_TOPE',
  /** 422 de `DireccionEntregaCuerpo`: el `direccionId` no es una dirección activa de esa compañía. */
  NO_DISPONIBLE: 'DIRECCION_ENTREGA_NO_DISPONIBLE',
  /** 403 al proveedor que escribe en la libreta de una compañía con la logística apagada (ADR-0065, R41). */
  SOLO_LECTURA: 'LIBRETA_SOLO_LECTURA',
} as const;
export type CodigoErrorDirecciones = typeof CODIGO_ERROR_DIRECCIONES[keyof typeof CODIGO_ERROR_DIRECCIONES];

/** Una dirección de la libreta. El listado solo trae las activas. */
export interface DireccionClienteDto {
  id: string;
  companiaId: number;
  alias: string;
  direccion: string;
  municipio: string;
  indicaciones: string | null;
  /** Dato personal. */
  contactoNombre: string | null;
  /** Dato personal. */
  contactoTelefono: string | null;
  predeterminada: boolean;
  activa: boolean;
  /** ISO 8601. */
  actualizadoEn: string;
}

/**
 * Alta (`POST /companias/:companiaId`) y, parcial, edición (`PATCH /:id`). Los opcionales aceptan `null` o `''` para
 * vaciarse. `predeterminada` (P5): `true` la marca y quita la anterior en la misma transacción; `false` la deja sin
 * marca; omitida en el alta, queda predeterminada solo si la compañía no tiene una activa (D7).
 */
export interface DireccionClienteCuerpo {
  alias: string;
  direccion: string;
  municipio: string;
  indicaciones?: string | null;
  contactoNombre?: string | null;
  contactoTelefono?: string | null;
  predeterminada?: boolean;
}

/** `PATCH /:id`: cualquier subconjunto, al menos un campo. */
export type DireccionClienteCambios = Partial<DireccionClienteCuerpo>;

/** La dirección de la ficha de la compañía (`clients.address` + `clients.city`), para proponerla sin libreta (P6). */
export interface FichaDireccionCompania {
  direccion: string;
  municipio: string | null;
}

/** `GET /companias/:companiaId` (P6): las activas, la predeterminada primero, y la de la ficha si la hay. */
export interface DireccionesCompaniaDto {
  direcciones: DireccionClienteDto[];
  ficha: FichaDireccionCompania | null;
  /** Quien lee es un proveedor y la compañía tiene la logística apagada: ve la libreta y no la cambia (ADR-0065, R41). */
  soloLectura: boolean;
}

/** `GET /companias` (P4): las compañías que el usuario alcanza (el proveedor, solo las suyas), por nombre. */
export interface CompaniaDireccionesDto {
  id: number;
  nombre: string;
}

/** Una dirección escrita a mano al programar. `alias` es obligatorio cuando `guardar: true` (P1). */
export interface DireccionEntregaLibre {
  direccion: string;
  municipio: string;
  indicaciones?: string | null;
  contactoNombre?: string | null;
  contactoTelefono?: string | null;
  alias?: string;
}

/**
 * Dirección de una entrega (programar entrega y salida externa, N2). Tres formas:
 *   - `{ direccionId }`: una dirección ACTIVA de la libreta de ESA compañía (si no, 422 `DIRECCION_ENTREGA_NO_DISPONIBLE`);
 *   - `{ libre, guardar }`: escrita a mano; con `guardar: true` se agrega a la libreta en la misma transacción, y un
 *     409 de alias o de tope hace fallar todo (no se programa nada). Sin predeterminada activa, la guardada queda como
 *     predeterminada;
 *   - `null`: el acta queda sin dirección y no bloquea (AC6).
 */
export type DireccionEntregaCuerpo =
  | { direccionId: string }
  | { libre: DireccionEntregaLibre; guardar: boolean }
  | null;

/**
 * Lo que se copia al acta (`resolverDireccionEntrega`, `direccionPredeterminadaDe`). `direccionId` null = escrita a
 * mano sin guardar, o la dirección de la ficha. `municipio` null solo cuando viene de la ficha sin ciudad.
 */
export interface DireccionResuelta {
  direccionId: string | null;
  direccion: string;
  municipio: string | null;
  indicaciones: string | null;
  contactoNombre: string | null;
  contactoTelefono: string | null;
}
