// FLITO — Trámites: tipos y utilidades de presentación compartidos por la página `FlitoTramites` y
// sus subcomponentes (filas, celdas y modales). Se movieron tal cual desde la página al partirla
// (rediseño UI Kit 2026, Épica #14560): no cambia ningún contrato.

import type {
  CondicionImpuesto, EstadoImpuesto, EstadoSoat, ImpuestoExcluido, MotivoCondicionImpuesto, VigenciaTramite,
} from '@operaciones/shared-types';
import { condicionVisible } from '../impuestos/ChipCondicionImpuesto';

export interface FilaSoat {
  id: string; estado: EstadoSoat; proveedorSoatNombre: string | null; valorPagado: number | null;
  enviadoEn: string | null; pagadoEn: string | null; estancado: boolean; motivoRechazo: string | null;
}
export interface FilaImpuesto {
  id: string; estado: EstadoImpuesto; tieneFacturaVenta: boolean; coincidenciaFacturaVenta: number | null;
  valorLiquidado: number | null; valorPagado: number | null; marcadoPorDiferencia: boolean;
  enviadoEn: string | null; pagadoEn: string | null; estancado: boolean; motivoRechazo: string | null;
  /**
   * Épica #14713: condición de envío, calculada en cada lectura (no es un estado). Solo decide algo con el
   * impuesto en `pendiente`; `cilindraje` es el texto crudo de FLIT (para «110 cc» y el detalle de «Verificar»).
   */
  condicion: CondicionImpuesto; motivoCondicion: MotivoCondicionImpuesto | null; cilindraje: string | null;
}
export interface TramiteFila {
  tramiteId: string; idFlit: string; estado: string; asignado: boolean; fuente: string;
  tipoTramite: string | null; ciudad: string | null; fechaAprobacion: string | null;
  fechaCreacion: string | null;
  /** Valor real del derecho de tránsito; null = aún sin recibo cargado. */
  derechoTramiteValor: number | null;
  companiaNombre: string | null; empresaExiste: boolean; empresaNit: string | null;
  /** Concesión (Épica 14821): cabeza del grupo, la propia si es cabeza; `null` = «—». */
  concesion: string | null;
  organismoNombre: string | null; secretariaEmparejada: boolean; transitoNombre: string | null;
  facturaVentaFlitId: string | null;
  /** `tipoServicio`: texto crudo de `vehicles.tipo_servicio` (Épica #14707); lo interpreta `Placa` vía shared-types. */
  vehiculo: { vin: string | null; placa: string | null; marca: string | null; linea: string | null; tipoVehiculo: string | null; tipoServicio: string | null };
  /** Épica #14707 (ADR-0049): un trámite anulado, abortado o revocado en FLIT no existe en FLITO; se consulta, sin acciones. */
  vigenciaTramite: VigenciaTramite;
  /**
   * `tipoDocumento` es el CÓDIGO ya resuelto por el API (`'CC' | 'NIT' | 'PP' | 'CE'`) o null, no el
   * `tipo` crudo de FLIT: la traducción vive en el backend y aquí no hay copia (HU #11947, AC6/AC7).
   */
  compradorPrincipal: { nombreCompleto: string; numeroDocumento: string; tipoDocumento: string | null; correo: string | null } | null;
  /** Persona que gestiona el trámite (no la compañía). */
  nombreGestor: string | null; correoGestor: string | null;
  compradores: unknown[]; soat: FilaSoat | null; soatAutogestionado: boolean; impuesto: FilaImpuesto | null; impuestosAutogestionado: boolean;
  /** Épica #14713: el organismo del trámite autogestiona el impuesto (sin vigencia abierta en `requiere_gestion`). */
  impuestosAutogestionadoOrganismo: boolean;
  soatResuelto: boolean; impuestosResueltos: boolean; listoParaEntregar: boolean;
  valorSoat: number | null; valorImpuesto: number | null; sincronizadoEn: string;
  logistica: { estado: string } | null;
  /** Conceptos desbloqueados excepcionalmente pese a que la compañía los autogestiona (HU #10980). */
  excepcionesAutogestion: string[];
}
// Estados FLIT en los que se solicitan y cargan SOAT e impuestos (Épica #14596, bloque 3). Única fuente de
// `puedeSolicitarSoportes`; ningún componente repite la lista. Anulado y Rechazado quedan fuera.
export const ESTADOS_HABILITAN_SOPORTES: readonly string[] = ['asignado', 'entregado', 'aprobado'];
const normalizarEstado = (estado: string) => estado.toLowerCase().replace(/\s+/g, '');
export const habilitaSoportes = (estado: string) => ESTADOS_HABILITAN_SOPORTES.includes(normalizarEstado(estado));

// SOAT e impuestos: vigente (Épica #14707), estado que habilita soportes y con empresa + secretaría emparejadas.
export const puedeSolicitarSoportes = (f: TramiteFila) =>
  f.vigenciaTramite === 'vigente' && habilitaSoportes(f.estado) && f.empresaExiste && f.secretariaEmparejada;

// Épica #14713, regla 11: impuesto `pendiente` que no se solicita por su condición («No aplica», «Verificar»,
// «Sin factura»). La fila sigue marcable; solo deja de sumar en «Solicitar Impuestos (k de n)». Todo lo demás
// (sin registro, pagado, solicitado, autogestionado) cuenta como siempre, y lo enviado no cambia: excluye el servidor.
const CONDICIONES_EXCLUIDAS: readonly CondicionImpuesto[] = ['no_aplica', 'verificar', 'sin_factura'];
export const impuestoExcluidoPorCondicion = (f: TramiteFila) =>
  f.impuesto?.estado === 'pendiente' && CONDICIONES_EXCLUIDAS.includes(f.impuesto.condicion);

// Épica #14713: hay un impuesto que se puede solicitar — `pendiente`, habilitado (sin condición visible) y no
// autogestionado por la compañía salvo excepción. Lo usan la celda («Solicitar») y el detalle («Solicitar
// Impuestos» / «Solicitar ambos»). El organismo autogestionado no entra aquí: sin registro ya no hay qué solicitar.
export const impuestoSolicitable = (f: TramiteFila) =>
  puedeSolicitarSoportes(f) && f.impuesto?.estado === 'pendiente' && condicionVisible(f.impuesto) === null
  && !(f.impuestosAutogestionado && !f.excepcionesAutogestion.includes('impuesto'));

// Compuerta de Entrega: sin cambios (exige `asignado` del DTO). Épica #14596: no depende del nuevo conjunto de estados.
export const esAccionable = (f: TramiteFila) =>
  f.vigenciaTramite === 'vigente' && f.asignado && f.empresaExiste && f.secretariaEmparejada;

export interface HistorialItem { id: string; campo: string; valorAnterior: string | null; valorNuevo: string | null; origen: string; usuarioNombre: string | null; creadoEn: string }

// Épica #14707: `noVigentes` = trámites del lote que FLIT anuló o revocó (subconjunto de los no enviados).
export interface ResSoat { enviados: number; yaEnviados: number; autogestionados: number; sinRegistro: number; noVigentes?: number }
// Épica #14713: `noAplica` / `verificar` / `sinFactura` salen de `noEnviables` (que ya no los cuenta); `excluidos`
// los nombra uno a uno (id = trámite).
export interface ResImpuestos {
  enviados: number; yaEnviados: number; noEnviables: number; noVigentes?: number;
  noAplica: number; verificar: number; sinFactura: number; excluidos: ImpuestoExcluido[];
}
export interface ResEntrega { entregados: number; noVigentes?: number; noHabilitados: Array<{ tramiteId: string; idFlit: string; placa: string; motivo: string }> }
export type Resultado =
  | { tipo: 'soat'; soat: ResSoat }
  | { tipo: 'impuestos'; impuestos: ResImpuestos }
  | { tipo: 'ambos'; soat: ResSoat; impuestos: ResImpuestos }
  | { tipo: 'entrega'; entrega: ResEntrega };

export const pesos = (v: number | null) => v === null ? null
  : new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(v);
export const fecha = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: '2-digit' }) : '—';
