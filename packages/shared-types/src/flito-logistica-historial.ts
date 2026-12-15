// FLITO Logística — historial por placa (Épica #15021, bloque 5, delta §5). Módulo PURO: lo consumen API y web.
//
// API (`/api/flito/logistica/historial`, router propio montado ANTES del de `/api/flito/logistica`):
//   POST /buscar → body `BuscarHistorialPlacaCuerpo` (la placa va en el BODY, nunca en la URL: regla 14) → 200
//                  `HistorialPlacaRespuesta`. `Cache-Control: no-store`.
//     · Guardas: `authMiddleware` + `soloSinEnlaceOProveedor()` + `exigirFuncion('logistica.consola.ver')` +
//       `historialPlacaLimiter`. La función es la de la consola, no `logistica.documento.ver`: esa la tiene también
//       el mensajero. [P-B5-5] El enlace de compañía recibe 403 por la guarda, sin mirar el cuerpo.
//     · 400 `ErrorHistorialDto` con `codigo: 'PLACA_INVALIDA'` si la placa, ya normalizada, no cumple
//       `RE_PLACA_LOGISTICA`. El error no repite lo que llegó.
//     · 429 del limitador: 10 búsquedas por minuto por usuario (la web lo reconoce por el status).
//     · Cada búsqueda, también con 0 resultados, deja una fila en `pii_access_log` (`search`). La placa no va en el
//       motivo, ni en logs, ni en el error.
//   [P-B5-1] Un `HistorialPlacaDto` es un trámite con sus documentos, actas y viajes. La línea de tiempo NO viaja aquí:
//   se carga al abrir el acordeón con `GET /api/flito/logistica/tramites/:tramiteId/linea-tiempo`. Para el acordeón
//   cerrado viaja solo `ultimoMovimientoEn`.
//   Fuera del DTO (minimización, Ley 1581): propietario, cédula, NIT de la compañía, VIN y cualquier dato del titular.
import type { TipoDocumentoRecogida } from './flito-logistica-recogida.js';
import type { ActaFilaLogistica, EstadoLogisticaSimple, EstadoTrasladoLogistica } from './flito-logistica.js';
import type { MedioTramo } from './flito-logistica-tramos.js';
import type { VigenciaTramite } from './flito-tramite-vigencia.js';

/**
 * [P-B5-2] La ÚNICA regla de placa de logística: placas de carro, de moto (`ABC12D`, `ABC12`) y especiales (`R12345`,
 * `CD1234`). `RE_PLACA_EXTRA` (B2a, `flito-logistica-recogida.ts`) es su alias. Este archivo importa de allá solo tipos.
 */
export const RE_PLACA_LOGISTICA = /^[A-Z0-9]{5,7}$/;
/**
 * [P-B5-2] Lo que hace el servidor antes de validar: mayúsculas, sin espacios ni guion. La web lo usa para mostrar y
 * prevalidar. Igual que `normPlaca` del API (`flito-logistica.aprobado.ts`).
 */
export const normalizarPlacaLogistica = (s: string): string => s.toUpperCase().replace(/[\s-]/g, '');
/** Tope de trámites por búsqueda; uno más en la consulta dice si hubo `truncado`. */
export const MAX_TRAMITES_HISTORIAL = 20;
export const CODIGOS_ERROR_HISTORIAL = ['PLACA_INVALIDA'] as const;
export type CodigoErrorHistorial = (typeof CODIGOS_ERROR_HISTORIAL)[number];
export interface ErrorHistorialDto { error: string; codigo: CodigoErrorHistorial }

export interface BuscarHistorialPlacaCuerpo { placa: string }

export const DESTINOS_DOCUMENTO_HISTORIAL = ['pasa_por_flit', 'directo_al_cliente', 'lo_gestiona_el_cliente', 'llega_por_correo'] as const;
export type DestinoDocumentoHistorial = (typeof DESTINOS_DOCUMENTO_HISTORIAL)[number];
export const UBICACIONES_DOCUMENTO_HISTORIAL = ['organismo', 'en_ot', 'en_camino_a_flit', 'en_flit',
  'en_camino_al_cliente', 'entregado', 'devuelto', 'fuera_de_flito', 'sin_recogida'] as const;
export type UbicacionDocumentoHistorial = (typeof UBICACIONES_DOCUMENTO_HISTORIAL)[number];

export interface DocumentoHistorialDto {
  tipoDocumento: TipoDocumentoRecogida;
  nombreDocumento: string;
  /** `null` = aún no se materializó (licencia pendiente o placa por crear). */
  documentoId: string | null;
  /** «Destino». */
  destino: DestinoDocumentoHistorial;
  /** «Dónde está». */
  ubicacion: UbicacionDocumentoHistorial;
  /** ISO: desde cuándo está ahí. */
  desde: string | null;
  /** Días hábiles; solo en `organismo`, `en_ot` y `en_flit` («Día 2»). */
  dias: number | null;
  alerta: boolean;
}

export type ActaHistorialDto = Pick<ActaFilaLogistica, 'id' | 'punto' | 'estado' | 'estadoLabel' | 'creadoEn' | 'entregadoEn' | 'trasladoId'>;

/**
 * Un tramo; SIN costo (spec §7.5). `origen` y `destino` son los de `ck_flito_log_traslados_medio_ruta` (migración
 * 0363): organismo → FLIT, organismo → cliente y FLIT → cliente. `tercero` es un medio, no un extremo.
 */
export interface ViajeHistorialDto {
  trasladoId: string;
  origen: 'organismo' | 'flit';
  destino: 'flit' | 'cliente';
  /** Si el origen es un organismo. */
  organismoNombre: string | null;
  /** Si el destino es el cliente. */
  companiaNombre: string | null;
  medio: MedioTramo;
  transportadora: string | null;
  guia: string | null;
  fecha: string;
  estado: EstadoTrasladoLogistica;
}

/** Un trámite de la placa. */
export interface HistorialPlacaDto {
  tramiteId: string;
  idFlit: string;
  /** La etiqueta («Traspaso»). */
  tipoTramite: string;
  /** Anulado, abortado o revocado: chip, como en la tabla. */
  vigencia: VigenciaTramite;
  compania: { id: number; nombre: string } | null;
  /** `null` para el usuario de un proveedor (es el suyo). */
  proveedor: { id: string; nombre: string } | null;
  aprobadoEn: string | null;
  /** El mismo chip de «Todos los trámites aprobados». */
  estadoSimple: EstadoLogisticaSimple;
  /** [P-B5-1] Resumen del acordeón cerrado; la línea de tiempo se carga al abrirlo. */
  ultimoMovimientoEn: string | null;
  documentos: DocumentoHistorialDto[];
  /** `null` sin `logistica.actas.listar`. */
  actas: ActaHistorialDto[] | null;
  /** `null` sin `logistica.consola.ver`. */
  viajes: ViajeHistorialDto[] | null;
}

export interface HistorialPlacaRespuesta { placa: string; tramites: HistorialPlacaDto[]; truncado: boolean }
