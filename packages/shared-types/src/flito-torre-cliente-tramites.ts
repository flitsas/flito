// Torre de control por cliente con enlace sin login (Épica #14682, ADR-0058 addendum 2026-12-11, D9–D14): «Mis trámites».
// Contrato de `POST /api/public/torre-cliente/tramites`, `/tramites/soporte`, `/tramites/soportes/zip` y `/tramites/seleccion`.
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

/**
 * Tipos del ZIP de la torre pública. Cinco son miembros de `TipoSoporteZip` y dos son PROPIOS de esta superficie
 * (`factura_venta_soporte`, `recibo_caja_impuesto`, RN-TC-T12: el ajuste del 2026-12-17 revoca la decisión Q1 que los dejaba
 * fuera del ZIP).
 *
 * `factura_venta_soporte` NO es `TipoSoporteZip.FACTURA_VENTA`: aquel es la factura de venta que emite FLIT
 * (`factura_venta_flit_id`, dinero, prohibida aquí, RN-TC-T5); este es el adjunto `flito_soportes.tipo='factura_venta'` del
 * vehículo (origen SOAT o impuesto) que ya sale como chip. Los dos nombres no se pueden confundir a propósito.
 */
export const TIPO_ZIP_FACTURA_VENTA_SOPORTE = 'factura_venta_soporte';
export const TIPO_ZIP_RECIBO_CAJA_IMPUESTO = 'recibo_caja_impuesto';
export const TIPOS_ZIP_TORRE_CLIENTE = [
  TipoSoporteZip.LIQUIDACION_IMPUESTO, TipoSoporteZip.PAGO_IMPUESTO, TipoSoporteZip.FACTURA_SOAT,
  TipoSoporteZip.DERECHO_TRANSITO, TipoSoporteZip.LOGISTICA_ENTREGA,
  TIPO_ZIP_FACTURA_VENTA_SOPORTE, TIPO_ZIP_RECIBO_CAJA_IMPUESTO,
] as const;
export type TipoZipTorreCliente = (typeof TIPOS_ZIP_TORRE_CLIENTE)[number];

/**
 * LA tabla tipo-del-ZIP ↔ (origen, `tipo` del soporte). Es el único sitio donde se decide qué soporte público pertenece a
 * qué opción del ZIP: la lista, los chips (web) y el ZIP (API) la leen de aquí para no volver a divergir. Cada par
 * (origen, tipo) de la lista blanca pública (`SOPORTES_PUBLICOS_TORRE_CLIENTE`, API) está en EXACTAMENTE un tipo de ZIP:
 * un test lo fija en las dos direcciones. Los literales de `tipo` son los de `TipoSoporte` / `TIPO_SOPORTE_DERECHO_TRAMITE`
 * / `TIPO_ACTA_ENTREGA` (el API fija la igualdad con test).
 */
export const SOPORTES_POR_TIPO_ZIP_TORRE_CLIENTE: Readonly<Record<
  TipoZipTorreCliente, readonly { origen: OrigenSoporteTorreCliente; tipo: string }[]
>> = {
  [TipoSoporteZip.FACTURA_SOAT]: [{ origen: 'soat', tipo: 'factura_soat' }],
  [TIPO_ZIP_FACTURA_VENTA_SOPORTE]: [{ origen: 'soat', tipo: 'factura_venta' }, { origen: 'impuesto', tipo: 'factura_venta' }],
  [TipoSoporteZip.LIQUIDACION_IMPUESTO]: [{ origen: 'impuesto', tipo: 'recibo_impuesto_sin_marca_agua' }],
  [TipoSoporteZip.PAGO_IMPUESTO]: [{ origen: 'impuesto', tipo: 'recibo_impuesto' }],
  [TIPO_ZIP_RECIBO_CAJA_IMPUESTO]: [{ origen: 'impuesto', tipo: 'recibo_caja_impuesto' }],
  [TipoSoporteZip.DERECHO_TRANSITO]: [{ origen: 'derecho', tipo: 'derecho_tramite' }],
  [TipoSoporteZip.LOGISTICA_ENTREGA]: [{ origen: 'logistica', tipo: 'acta_entrega' }],
};

/** El tipo de ZIP de un soporte público, o `null` si el contrato no lo admite en el ZIP (hoy: ninguno de la lista pública). */
export function tipoZipDeSoporteTorreCliente(origen: string, tipo: string): TipoZipTorreCliente | null {
  for (const t of TIPOS_ZIP_TORRE_CLIENTE) {
    if (SOPORTES_POR_TIPO_ZIP_TORRE_CLIENTE[t].some((p) => p.origen === origen && p.tipo === tipo)) return t;
  }
  return null;
}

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

/**
 * Body de `POST /tramites/seleccion` («seleccionar todos los del periodo»): el mismo rango y placa que el listado, sin
 * paginar. Estricto (`.strict()` en el API): ni `companiaIds` ni nada fuera de estos campos.
 */
export interface SeleccionTramitesTorreClienteBody extends ConsultaTorreClienteBody {
  /** Prefijo de placa (3 a 7 `[A-Z0-9]`), solo en el body. */
  placa?: string;
}

/** Tope de trámites que revisa `/seleccion` por petición (seguridad: acota el recorrido del periodo). */
export const SELECCION_TRAMITES_MAX_REVISADOS_TORRE_CLIENTE = 3000;

/**
 * Respuesta de `POST /tramites/seleccion`: las filas completas (mismo DTO del listado, con `soportes`) de los PRIMEROS
 * `ZIP_SOPORTES_MAX_REGISTROS` trámites del periodo (creado desc, id desc) que tienen ≥1 soporte descargable en ZIP.
 *   · `total`: cuántos trámites del periodo con soportes se contaron (si `truncado` por tope de revisión, es «al menos»).
 *   · `truncado`: hay más trámites con soportes que filas devueltas, o el periodo es más largo que lo que se revisó.
 */
export interface ResultadoSeleccionTramitesTorreCliente {
  rango: RangoFechasTorreCliente;
  total: number;
  truncado: boolean;
  filas: TramiteTorreCliente[];
}

/*
 * Qué cuenta el ZIP en las cabeceras `CABECERAS_ZIP_SOPORTES` (RN-TC-T12; todas ciertas ANTES del primer byte):
 *   · `X-Soportes-Incluidos`: archivos (un soporte = un archivo) que lleva el ZIP.
 *   · `X-Soportes-Registros`: trámites que aportaron ≥1 archivo (= carpetas del ZIP).
 *   · `X-Soportes-Omitidos`: documentos de los tipos pedidos, de trámites de la concesión, que se encontraron y NO se
 *     pudieron leer en el almacenamiento (se verificó cada uno antes de emitir). Los trámites seleccionados que no
 *     aportaron NINGÚN archivo (sin soportes de esos tipos, con todos ilegibles, o ajenos) = `seleccionados - registros`,
 *     y no se distinguen entre sí (sin oráculo de pertenencia, RN-TC-T7).
 * Copy sugerido: «Incluimos {registros} de {seleccionados} trámites ({incluidos} documentos). {seleccionados − registros}
 * no se pudieron incluir; descárguelos uno a uno.»
 */
