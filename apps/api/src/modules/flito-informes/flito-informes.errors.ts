// Épica #14911 (ADR-0061, PR b) — errores de dominio de «Informes». La ruta los traduce a HTTP con el código de
// `ERRORES_INFORMES` (`@operaciones/shared-types`); ninguno lleva datos del cliente, del body ni de la IA en el mensaje.
//
//   404 `MODELO_NO_ENCONTRADO` · `INFORME_NO_ENCONTRADO` · `CLIENTE_NO_ENCONTRADO` · `PDF_NO_DISPONIBLE`
//   409 `MODELO_NOMBRE_DUPLICADO` · `MODELO_CON_PROGRAMACIONES` (D-b13) · `VERSION_DESACTUALIZADA` · `ESTADO_INVALIDO`
//   422 `CLIENTE_SIN_DATOS_FISCALES` (Q-4) · `INFORME_SIN_DATOS` (D-b2)
//   503 `RenderOcupadoError` / `RenderFallidoError` (Chromium) y `TorreClienteNoDisponibleError` (el motor)
import type { EstadoInforme, UsuarioRefInforme } from '@operaciones/shared-types';

export { ClienteNoEncontradoError } from '../flito-jerarquia/flito-jerarquia.service.js';
export { RangoTorreExcedidoError } from '../flito-torre/flito-torre.filtro.js';
export { RangoClienteInvalidoError, TorreClienteNoDisponibleError } from '../flito-torre-cliente/flito-torre-cliente.tablero.service.js';

/**
 * Cuerpo del 409 `VERSION_DESACTUALIZADA` (`PUT …/hallazgos`) y `ESTADO_INVALIDO` (`POST …/confirmar`), N5: el estado
 * vigente del informe y quién lo tocó por última vez (null = el cron o no consta), para el copy sin otra lectura.
 */
export interface ConflictoInforme {
  error: 'VERSION_DESACTUALIZADA' | 'ESTADO_INVALIDO';
  version: number;
  estado: EstadoInforme;
  actualizadoPor: UsuarioRefInforme | null;
  actualizadoEn: string;
}

/** Base: el código de negocio y el estado HTTP viajan juntos. */
export abstract class InformesError extends Error {
  abstract readonly status: number;
  abstract readonly codigo: string;
}

export class ModeloNoEncontradoError extends InformesError {
  readonly status = 404;
  readonly codigo = 'MODELO_NO_ENCONTRADO';
  constructor() { super('modelo de informe no encontrado'); this.name = 'ModeloNoEncontradoError'; }
}

export class NombreModeloDuplicadoError extends InformesError {
  readonly status = 409;
  readonly codigo = 'MODELO_NOMBRE_DUPLICADO';
  constructor() { super('ya existe un modelo con ese nombre'); this.name = 'NombreModeloDuplicadoError'; }
}

/** D-b13: no se apaga «Permite programación» en un modelo con programaciones activas. */
export class ModeloConProgramacionesError extends InformesError {
  readonly status = 409;
  readonly codigo = 'MODELO_CON_PROGRAMACIONES';
  constructor(readonly programaciones: number) {
    super('el modelo tiene programaciones activas');
    this.name = 'ModeloConProgramacionesError';
  }
}

export class InformeNoEncontradoError extends InformesError {
  readonly status = 404;
  readonly codigo = 'INFORME_NO_ENCONTRADO';
  constructor() { super('informe no encontrado'); this.name = 'InformeNoEncontradoError'; }
}

export class PdfNoDisponibleError extends InformesError {
  readonly status = 404;
  readonly codigo = 'PDF_NO_DISPONIBLE';
  constructor() { super('el informe no tiene PDF'); this.name = 'PdfNoDisponibleError'; }
}

/** Conflicto de control optimista (`version`) o de estado (`confirmar` fuera de `por_revisar`), con el estado vigente (N5). */
export class ConflictoInformeError extends InformesError {
  readonly status = 409;
  readonly codigo: ConflictoInforme['error'];
  constructor(readonly cuerpo: ConflictoInforme) {
    super(cuerpo.error === 'VERSION_DESACTUALIZADA' ? 'versión desactualizada' : 'estado inválido');
    this.codigo = cuerpo.error;
    this.name = 'ConflictoInformeError';
  }
}

/** Q-4: el cliente no tiene documento o nombre (cualquier tipo de documento basta). */
export class ClienteSinDatosFiscalesError extends InformesError {
  readonly status = 422;
  readonly codigo = 'CLIENTE_SIN_DATOS_FISCALES';
  constructor() { super('cliente sin documento o nombre'); this.name = 'ClienteSinDatosFiscalesError'; }
}

/** D-b2: informe manual de un cliente sin operación en el periodo. No se genera un PDF vacío. */
export class InformeSinDatosError extends InformesError {
  readonly status = 422;
  readonly codigo = 'INFORME_SIN_DATOS';
  constructor() { super('el cliente no tiene operación en el periodo'); this.name = 'InformeSinDatosError'; }
}

/** 503: ya hay un render en curso en este pod y la espera se agotó. */
export class RenderOcupadoError extends Error {
  readonly status = 503;
  constructor() { super('render de informes ocupado'); this.name = 'RenderOcupadoError'; }
}

/** 503: Chromium no pudo producir el PDF (no arrancó, se agotó el tiempo o se cayó). */
export class RenderFallidoError extends Error {
  readonly status = 503;
  constructor(options?: { cause?: unknown }) { super('no se pudo renderizar el informe', options); this.name = 'RenderFallidoError'; }
}

// ── (c) Envío y programaciones (§4.2) ──────────────────────────────────────────────────────────────────────────

/** 409: el informe ya tiene un envío pendiente (en `POST …/enviar` y en `PUT …/hallazgos`). */
export class EnvioEnCursoError extends InformesError {
  readonly status = 409;
  readonly codigo = 'ENVIO_EN_CURSO';
  constructor() { super('el informe tiene un envío en curso'); this.name = 'EnvioEnCursoError'; }
}

/** 503: sin SMTP configurado; no se encola nada. */
export class CorreoNoDisponibleError extends InformesError {
  readonly status = 503;
  readonly codigo = 'CORREO_NO_DISPONIBLE';
  constructor() { super('correo no disponible'); this.name = 'CorreoNoDisponibleError'; }
}

/** 503: hay SMTP pero no hay remitente guardado en el ajuste del sistema; no se encola nada. */
export class CorreoSinRemitenteError extends InformesError {
  readonly status = 503;
  readonly codigo = 'CORREO_SIN_REMITENTE';
  constructor() { super('correo sin remitente configurado'); this.name = 'CorreoSinRemitenteError'; }
}

/** 422: el modelo está eliminado o no tiene `permiteProgramacion`. */
export class ModeloNoProgramableError extends InformesError {
  readonly status = 422;
  readonly codigo = 'MODELO_NO_PROGRAMABLE';
  constructor() { super('el modelo no admite programación'); this.name = 'ModeloNoProgramableError'; }
}

export class ProgramacionNoEncontradaError extends InformesError {
  readonly status = 404;
  readonly codigo = 'PROGRAMACION_NO_ENCONTRADA';
  constructor() { super('programación no encontrada'); this.name = 'ProgramacionNoEncontradaError'; }
}

/** 409 (D-c6): ya hay una programación viva del mismo cliente + modelo + frecuencia. */
export class ProgramacionDuplicadaError extends InformesError {
  readonly status = 409;
  readonly codigo = 'PROGRAMACION_DUPLICADA';
  constructor() { super('programación duplicada'); this.name = 'ProgramacionDuplicadaError'; }
}

/** Código de Postgres de una violación de unicidad, también si viene envuelto en `cause` (drizzle). */
export function esUnicidad(err: unknown, indice?: string): boolean {
  const e = err as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } } | null;
  const code = e?.code ?? e?.cause?.code;
  if (code !== '23505') return false;
  if (!indice) return true;
  const c = e?.constraint ?? e?.cause?.constraint;
  return c === undefined || c === indice;
}
