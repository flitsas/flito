// Torre de control por cliente con enlace sin login (Épica #14682, ADR-0058 addendum 2026-12-11, D9–D14): «Mis trámites».
// Contrato de `POST /api/public/torre-cliente/tramites`, `/tramites/soporte` y `/tramites/soportes/zip`.
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §13.
//
// El token viaja SOLO en el body (AGENTS §14). Ningún DTO lleva `storageKey`, URLs firmadas, dinero, gestor, organismo ni
// datos del titular: la fila pública es id opaco + placa + radicado + tipo + estado + fecha de creación (+ compañía solo
// si el cliente es cabeza de concesión).
import { TipoSoporteZip } from './flito-estados.js';
import type {
  ConsultaTorreClienteBody, RangoFechasTorreCliente, TamanoPaginaTorreCliente,
} from './flito-torre-cliente-publica.js';

/** Orígenes de soporte que la vista pública lista (D10). Cualquier otro origen queda fuera por omisión. */
export const ORIGENES_SOPORTE_TORRE_CLIENTE = ['soat', 'impuesto', 'derecho', 'logistica'] as const;
export type OrigenSoporteTorreCliente = (typeof ORIGENES_SOPORTE_TORRE_CLIENTE)[number];

/** Subconjunto público de `TipoSoporteZip`: sin `factura_venta` (la de FLIT es dinero). */
export const TIPOS_ZIP_TORRE_CLIENTE = [
  TipoSoporteZip.LIQUIDACION_IMPUESTO, TipoSoporteZip.PAGO_IMPUESTO, TipoSoporteZip.FACTURA_SOAT,
  TipoSoporteZip.DERECHO_TRANSITO, TipoSoporteZip.LOGISTICA_ENTREGA,
] as const;
export type TipoZipTorreCliente = (typeof TIPOS_ZIP_TORRE_CLIENTE)[number];

export interface ListarTramitesTorreClienteBody extends ConsultaTorreClienteBody {
  /** Prefijo de placa (3 a 7 `[A-Z0-9]`), solo en el body. */
  placa?: string;
  pagina: number;
  tamano: TamanoPaginaTorreCliente;
}

export interface SoporteTramiteTorreCliente {
  /** uuid opaco (`flito_soportes.id`, `flito_logistica_documentos.id` o `flito_logistica_actas.id`). */
  id: string;
  origen: OrigenSoporteTorreCliente;
  /** Valor crudo; la etiqueta la pone el web. */
  tipo: string;
  nombreArchivo: string;
  /** ISO. */
  subidoEn: string;
  /** SOAT/impuesto compartido: `id_flit` del trámite dueño (misma compañía); `null` si es propio. */
  heredadoDeIdFlit: string | null;
}

export interface TramiteTorreCliente {
  /** uuid de `flito_tramites` (opaco; se reenvía en `/soporte` y `/zip`). */
  id: string;
  placa: string | null;
  idFlit: string;
  tipoTramite: string | null;
  /** `flit_estado`. */
  estado: string | null;
  /** ISO de `COALESCE(fecha_creacion_flit, created_at)`. */
  creadoEn: string;
  /** Solo si el cliente es cabeza de concesión; si no, `null`. */
  compania: string | null;
  /** `[]` = «En gestión» (lo decide el web). */
  soportes: SoporteTramiteTorreCliente[];
}

export interface ResultadoTramitesTorreCliente {
  rango: RangoFechasTorreCliente;
  pagina: number;
  tamano: TamanoPaginaTorreCliente;
  total: number;
  filas: TramiteTorreCliente[];
}

export interface DescargarSoporteTorreClienteBody { token: string; tramiteId: string; soporteId: string }

export interface ZipSoportesTorreClienteBody { token: string; tramiteIds: string[]; tipos: TipoZipTorreCliente[] }
