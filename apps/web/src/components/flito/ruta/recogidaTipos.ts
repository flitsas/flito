// FLITO Logística — Mi ruta · recogida de LT (HU #14111). Tipos de la lista del mensajero, copy por
// resultado y mapa de errores del API → texto pulido. Nunca se muestra el mensaje crudo del servidor.

import type { ChipTone } from '../../flit/StatusChip';

export interface Candidato {
  tramiteId: string; idFlit: string; companiaNombre: string | null; organismoCodigo: string | null;
  vin?: string | null; organismoNombre?: string | null;
  vehiculo?: { marca: string | null; linea: string | null; modelo: number | null };
}
export type ResultadoEscaneo = 'recogido' | 'novedad' | 'duplicado' | 'sin_match' | 'elegir_tramite';
export interface RespuestaEscaneo {
  resultado: ResultadoEscaneo; documentoId?: string; placa: string; vin: string; idFlit?: string;
  numeroLicencia?: string; propietarioNombre?: string | null; motivo?: string | null; candidatos?: Candidato[]; pendienteTramite?: boolean;
  /** HU #14161: el servidor ya devuelve organismo y compañía (compañía null en pendientes de trámite). */
  organismoCodigo?: string | null; companiaNombre?: string | null;
}
export interface RespuestaValidacion {
  resultado: 'relacionada' | 'novedad' | 'sin_match' | 'ya_registrada' | 'elegir_tramite';
  motivo?: string | null; candidatos?: Candidato[]; organismoCodigo?: string | null; companiaNombre?: string | null;
}
export type RespuestaConsulta = { encontrado: false } | { encontrado: true; candidatos: Candidato[] };
export interface RecogidaConfirmada { firmanteId: string; actas: Array<{ actaId: string; companiaId: number; documentos: number }>; pendientesTramite: number }

/** HU #14161: una LT escaneada y registrada cuya acta aún no tiene la firma del funcionario. */
export interface PendienteFirma {
  documentoId: string; placa: string | null; numeroLt: string | null; idFlit: string | null; companiaId: number | null; companiaNombre: string | null;
  organismoCodigo: string; pendienteTramite: boolean; estado: string; fecha: string;
}
export interface RespuestaPendientesFirma { pendientes: PendienteFirma[] }
export interface ResumenRecogidaMia { firmanteId: string; organismoCodigo: string; nombre: string; documentoEnmascarado: string | null; firmadoEn: string; actas: number; pendientesTramite: number; estadoFirma: 'firmada' }
export interface RespuestaMisRecogidas { recogidas: ResumenRecogidaMia[]; pendientesFirma: number }

/** Una pendiente de firma como fila del paso «Confirmar recogida» (reusa el flujo existente). */
export const filaDePendiente = (p: PendienteFirma): FilaLt => ({
  key: p.documentoId, manual: null, rawValue: null, placa: p.placa ?? '', vin: null, propietario: null, numeroLicencia: '', combustible: null,
  numeroLt: p.numeroLt ?? '', estado: p.pendienteTramite ? 'pendiente' : 'lista', motivo: null, candidatos: null,
  organismoCodigo: p.organismoCodigo, companiaNombre: p.companiaNombre, documentoId: p.documentoId, registro: 'registrada',
});

export interface DatosManual { placa: string; numeroLicencia: string; numeroLt: string }

export type EstadoLt = 'validando' | 'lista' | 'novedad' | 'ya_registrada' | 'sin_tramite' | 'elegir' | 'pendiente' | 'sin_conexion' | 'error';
export type Registro = 'no' | 'registrando' | 'registrada' | 'encolada' | 'error';

/** Una LT de la lista del mensajero. La cédula del funcionario NUNCA vive aquí. */
export interface FilaLt {
  key: string; manual: DatosManual | null; rawValue: string | null;
  placa: string; vin: string | null; propietario: string | null; numeroLicencia: string; combustible: string | null;
  numeroLt: string; estado: EstadoLt; motivo: string | null; candidatos: Candidato[] | null;
  tramiteId?: string; dejarPendiente?: boolean; organismoCodigo: string | null; companiaNombre: string | null;
  documentoId?: string; registro: Registro; firmada?: boolean;
}

export const CHIP: Record<EstadoLt, { tono: ChipTone; texto: string }> = {
  validando: { tono: 'neutral', texto: 'Validando…' },
  lista: { tono: 'success', texto: 'Lista' },
  novedad: { tono: 'warning', texto: 'Con novedad' },
  ya_registrada: { tono: 'neutral', texto: 'Ya registrada' },
  sin_tramite: { tono: 'danger', texto: 'Sin trámite' },
  elegir: { tono: 'active', texto: 'Elija trámite' },
  pendiente: { tono: 'warning', texto: 'Pendiente de trámite' },
  sin_conexion: { tono: 'neutral', texto: 'Sin validar' },
  error: { tono: 'danger', texto: 'Error' },
};

export const TEXTO_ESTADO: Partial<Record<EstadoLt, string>> = {
  novedad: 'El VIN no coincide con el del vehículo. Se registra igual y Operaciones de FLITO la revisa.',
  ya_registrada: 'Esta licencia ya fue recogida. No se incluye de nuevo.',
  pendiente: 'Operaciones de FLITO elegirá el trámite. La licencia queda firmada igualmente.',
  sin_conexion: 'Sin señal: no se pudo validar. Se registrará al continuar.',
};

/** Cuenta para el botón «Continuar»: lo que se confirmará (no duplicadas ni sin trámite). */
export const entra = (f: FilaLt): boolean => ['lista', 'novedad', 'pendiente', 'sin_conexion'].includes(f.estado);

export const estadoDeEscaneo = (r: RespuestaEscaneo): EstadoLt => {
  switch (r.resultado) {
    case 'recogido': return r.pendienteTramite ? 'pendiente' : 'lista';
    case 'novedad': return r.pendienteTramite ? 'pendiente' : 'novedad';
    case 'duplicado': return 'ya_registrada';
    case 'sin_match': return 'sin_tramite';
    default: return 'elegir';
  }
};
export const estadoDeValidacion = (r: RespuestaValidacion): EstadoLt => {
  switch (r.resultado) {
    case 'relacionada': return 'lista';
    case 'novedad': return 'novedad';
    case 'ya_registrada': return 'ya_registrada';
    case 'sin_match': return 'sin_tramite';
    default: return 'elegir';
  }
};

// ── Errores ──────────────────────────────────────────────────────────────────

export const statusDe = (e: unknown): number => (e && typeof e === 'object' && 'status' in e ? Number((e as { status: unknown }).status) : 0);
export const codigoDe = (e: unknown): string | null => {
  const d = e && typeof e === 'object' && 'rawDetails' in e ? (e as { rawDetails?: unknown }).rawDetails : null;
  const c = d && typeof d === 'object' ? (d as { codigo?: unknown; detalle?: { code?: unknown } }) : null;
  const v = c?.codigo ?? c?.detalle?.code;
  return typeof v === 'string' ? v : null;
};

export function mensajeConsulta(e: unknown): string {
  if (statusDe(e) === 429) return 'Demasiadas consultas seguidas. Espere un minuto e inténtelo de nuevo.';
  if (statusDe(e) === 403) return 'Su usuario no puede consultar vehículos.';
  return 'No pudimos consultar la placa. Revise la señal e inténtelo de nuevo.';
}
export function mensajeEscanear(e: unknown): string {
  const s = statusDe(e);
  if (s === 403) return 'Su usuario no puede registrar licencias. Pídale a Operaciones de FLITO que lo habilite.';
  if (s === 422 || s === 400) return 'Revise los datos de la licencia: el N.º de sustrato empieza por «LT».';
  if (s === 429) return 'Demasiados intentos seguidos. Espere un momento e inténtelo de nuevo.';
  return 'No pudimos registrar la licencia. Revise la señal e inténtelo de nuevo.';
}
/** HU #14350 (AC5): la API rechazó dejar la LT pendiente. Aviso en página; se puede elegir el trámite y seguir escaneando. */
export const avisoPendienteSinPermiso = (placa: string): string =>
  `Su usuario no puede dejar pendiente la licencia ${placa}. Elija el trámite o avise a Operaciones de FLITO. Puede seguir escaneando.`;
export function mensajeValidar(e: unknown): string {
  if (statusDe(e) === 429) return 'Demasiados intentos seguidos. Espere un momento e inténtelo de nuevo.';
  return 'No pudimos validar la licencia. Revise la señal e inténtelo de nuevo.';
}
export function mensajeConfirmar(e: unknown): string {
  const s = statusDe(e); const c = codigoDe(e);
  if (c === 'LT_ESTADO_NO_CONFIRMABLE') return 'Algunas licencias no se pueden confirmar porque ya tienen otro estado. Quítelas de la lista e inténtelo de nuevo.';
  if (c === 'LT_YA_EN_ACTA_ORGANISMO') return 'Una de estas licencias ya está en un acta de recogida. Quítela y confirme las demás.';
  if (s === 403) return 'Su usuario no puede confirmar recogidas. Pídale a Operaciones de FLITO que lo haga.';
  if (s === 422) return 'La firma no se pudo guardar. Bórrela y firme de nuevo.';
  if (s === 429) return 'Demasiados intentos seguidos. Espere un momento e inténtelo de nuevo.';
  return 'No pudimos confirmar la recogida. Revise la señal e inténtelo de nuevo. Lo que escribió se conserva.';
}

export const nuevaKey = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
