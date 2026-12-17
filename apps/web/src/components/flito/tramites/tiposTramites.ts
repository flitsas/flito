// FLITO — Trámites: tipos y utilidades de presentación compartidos por la página `FlitoTramites` y
// sus subcomponentes (filas, celdas y modales). Se movieron tal cual desde la página al partirla
// (rediseño UI Kit 2026, Épica #14560): no cambia ningún contrato.

import type {
  CondicionImpuesto, EstadoImpuesto, EstadoLoteDeFila, EstadoSoat, ImpuestoExcluido, MotivoCondicionImpuesto, MotivoDescarteLote,
  VigenciaTramite,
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
  /**
   * Épica #14782 (ADR-0057): entra al lote para FLIT 2 y, si está pendiente en uno vigente, cuál. Opcional en la web
   * a propósito: en el despliegue la web puede llegar antes que el API y una fila sin el campo no debe tumbar la tabla
   * (sin campo = no entra y sin lote).
   */
  lote?: EstadoLoteDeFila;
  /** Entrada a «Asignado» en FLIT 2 (ISO); null si hoy no está en Asignado. */
  asignadoDesde?: string | null;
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

/**
 * Épica #14782: por qué una fila marcada NO entra al lote para FLIT 2. La regla vive en el servidor (`MOTIVO_LOTE`);
 * la fila solo trae `lote.elegible`, así que aquí se aproxima el motivo con los campos de la fila, con la misma
 * precedencia, para la nota de la fila. El desglose exacto lo da `/flito/lotes/previsualizar` en la confirmación.
 */
export function motivoFueraDeLote(f: TramiteFila): MotivoDescarteLote | null {
  if (!f.lote || f.lote.elegible) return null;
  if (f.fuente !== 'flit2') return 'no_flit2';
  if (f.vigenciaTramite !== 'vigente' || !f.asignado) return 'no_asignado';
  if (!f.asignadoDesde) return 'flit2_no_asignado';
  if (f.lote.abierto) return 'en_lote_abierto';
  // Bug #15143: `soatResuelto`/`impuestosResueltos` siguen siendo «pagado» (semáforo de la bandeja); para el lote basta
  // «solicitado». Sin esto, un SOAT solicitado se rotulaba «SOAT sin solicitar» aunque lo que faltara fuera el impuesto.
  if (!f.soatResuelto && f.soat?.estado !== 'solicitado') return 'soat_pendiente';
  if (!f.impuestosResueltos && f.impuesto?.estado !== 'solicitado') return 'impuesto_pendiente';
  return 'sin_concepto_flito';
}

export interface HistorialItem { id: string; campo: string; valorAnterior: string | null; valorNuevo: string | null; origen: string; usuarioNombre: string | null; creadoEn: string }

// Épica #14707: `noVigentes` = trámites del lote que FLIT anuló o revocó (subconjunto de los no enviados).
export interface ResSoat { enviados: number; yaEnviados: number; autogestionados: number; sinRegistro: number; noVigentes?: number }
// Épica #14713: `noAplica` / `verificar` / `sinFactura` salen de `noEnviables` (que ya no los cuenta); `excluidos`
// los nombra uno a uno (id = trámite).
export interface ResImpuestos {
  enviados: number; yaEnviados: number; noEnviables: number; noVigentes?: number;
  noAplica: number; verificar: number; sinFactura: number; excluidos: ImpuestoExcluido[];
}
export type Resultado =
  | { tipo: 'soat'; soat: ResSoat }
  | { tipo: 'impuestos'; impuestos: ResImpuestos }
  | { tipo: 'ambos'; soat: ResSoat; impuestos: ResImpuestos };

export const pesos = (v: number | null) => v === null ? null
  : new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(v);
export const fecha = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: '2-digit' }) : '—';
