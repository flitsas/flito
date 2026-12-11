// Épica #14783 (ADR-0052) — CONTRATO de los adaptadores por tipo y su registro. El núcleo
// (`flito-soportes-cambio.service.ts`) no sabe de OCR, storage, estados ni envíos: eso lo pone el módulo dueño del tipo.
//
//   · B2 `flito-impuestos/flito-recibos.cambio.ts` (liquidación, pago, caja), B3 `flito-soat/flito-soat.soporte-cambio.ts`
//     (`factura_soat`), B4 `flito-derechos/flito-derechos.soporte-cambio.ts` (`derecho_tramite`). Cada uno llama a
//     `registrarAdaptador(...)` al cargarse y `flito-soportes-cambio.routes.ts` los importa por su efecto.
//   · Este archivo NO importa adaptadores concretos (rompería el ciclo núcleo ↔ módulos): solo tipos, el error y el Map.
//   · Transición (hasta B2-B4): un tipo cambiable SIN adaptador registrado se trata como NO cambiable
//     (`tipo_no_admitido`), igual en el GET y en el POST: falla cerrado y el GET nunca ofrece lo que el POST rechazaría.
//   · R5 (Bug #14815): hooks opcionales `antesDeBloquearPadre` (bloquea las bolsas y lanza el 409 `periodo_cerrado`
//     ANTES de la primera escritura; orden trámite → bolsa → padre) y `devolucionBolsa` (dato del panel). Por defecto
//     no-op y null. El núcleo no importa `flito-bolsas`.
import type {
  AdvertenciaEliminar, AvisoValorCambio, CodigoErrorCambioSoporte, ContextoCambioSoporte, EfectoEliminar, EnvioComprobante, MotivoNoCambiable,
  TipoSoporteCambiable,
} from '@operaciones/shared-types';
import type { db } from '../../db/client.js';
import type { Lector, RegistroSoporte } from '../../shared/soportes/soportes-cambiabilidad.js';
import type { SoporteARetirar } from '../../shared/soportes/soporte-retiro.js';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Error de dominio del cambio de soportes. La ruta lo traduce a `{ error, codigo, motivo?, advertencias?, …extra }`. */
export class CambioSoporteError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 422 | 503,
    readonly codigo: CodigoErrorCambioSoporte,
    message: string,
    readonly extra: { motivo?: MotivoNoCambiable; advertencias?: AdvertenciaEliminar[]; [k: string]: unknown } = {},
  ) {
    super(message);
    this.name = 'CambioSoporteError';
  }
}

/** Quién actúa (sin PII: id y nombre de usuario, como el resto de los audit). */
export interface ActorCambio {
  userId: number; username: string; role: string;
  /** Contexto propio del módulo dueño del tipo (p. ej. el `ImpuestoCtx` del envoltorio de `reemplazar-pago`). El núcleo no lo lee. */
  ctxModulo?: unknown;
}

/** El archivo nuevo de Reemplazar, ya validado por la ruta (MIME real, tamaño). */
export interface ArchivoCambio { buffer: Buffer; originalname: string; mimetype: string; size: number }

/** El soporte que se cambia, tal como lo leyó el núcleo. */
export interface SoporteAnterior extends SoporteARetirar { hash: string; storageKey: string; subidoEn: Date }

/** Lo que `preparar` deja listo FUERA de la tx (OCR hecho, archivo ya archivado). Opaco para el núcleo salvo lo común. */
export interface Preparado {
  nombreArchivo: string;
  contentType: string;
  storageKey: string;
  hash: string;
  /** Lo propio del tipo (extracción, valores leídos…): solo lo lee el mismo adaptador en `aplicar`. */
  datos?: unknown;
}

/** Rechazos del documento (422): la ruta los registra en `audit` sin contenido, nombres ni contraseña. */
export type CodigoRechazoSoporte = 'placa_no_coincide' | 'tipo_distinto' | 'duplicado' | 'ilegible' | 'archivo_protegido'
  | 'contrasena_incorrecta' | 'valor_no_coincide' | 'valor_no_legible'; // Bug #14908: pago ↔ liquidación

export type ResultadoPreparar = { ok: true; preparado: Preparado } | { ok: false; codigo: CodigoRechazoSoporte; detalle?: string };

/** El soporte nuevo que `aplicar` insertó (mismo padre que el anterior). */
export interface SoporteNuevo { id: string; tipo: string; nombreArchivo: string; storageKey: string; subidoEn: Date }

export interface EntradaComun {
  contexto: ContextoCambioSoporte;
  registro: RegistroSoporte;
  anterior: SoporteAnterior;
  actor: ActorCambio;
}

export interface AdaptadorSoporte {
  /** Tipos de `flito_soportes.tipo` que atiende. Un tipo, un adaptador. */
  readonly tipos: readonly TipoSoporteCambiable[];
  /**
   * Reemplazar, FUERA de la tx: abre el PDF (SOAT con `contrasena`), dedup por hash entre VIGENTES, OCR y validación,
   * y archiva en storage si se acepta. La `contrasena` nunca se loguea ni se guarda. OCR caído → lanza
   * `CambioSoporteError(503, 'ocr_no_disponible')`.
   */
  preparar(e: EntradaComun & { archivo: ArchivoCambio; contrasena?: string }): Promise<ResultadoPreparar>;
  /**
   * Reemplazar, DENTRO de la tx, con el anterior ya marcado retirado: inserta el nuevo (mismo padre) y lo propio del tipo
   * (`derecho.soporte_id`, reprogramar el envío a FLIT…). RN-R4 generalizada: no reescribe la póliza; la única excepción
   * son los valores del impuesto (decisión 2-dic-2026): el adaptador actualiza `valor_liquidado`/`valor_pagado` y devuelve `avisoValor`.
   */
  aplicar(tx: Tx, e: EntradaComun & { preparado: Preparado }): Promise<{ nuevo: SoporteNuevo; envio?: EnvioComprobante | null; avisoValor?: AvisoValorCambio }>;
  /**
   * Comprobaciones propias del tipo DENTRO de la tx, tras los bloqueos y ANTES de la primera escritura (impuesto: fila
   * del outbox `FOR UPDATE` y 409 `envio_en_curso`; SOAT: 409 `soat_otro_abierto`). Lanza `CambioSoporteError`.
   */
  antesDeEscribir?(tx: Tx, e: EntradaComun & { accion: 'reemplazar' | 'eliminar'; efecto: EfectoEliminar | null }): Promise<void>;
  /**
   * Eliminar, DENTRO de la tx, con el anterior ya retirado: el efecto lateral (volver a `solicitado`, limpiar la
   * liquidación, cancelar el envío pendiente, mover `derecho.soporte_id` al que queda…). `motivoTexto` va al historial
   * de estado (`Comprobante eliminado: …`).
   */
  alRetirar?(tx: Tx, e: EntradaComun & {
    efecto: EfectoEliminar | null; quedaVigente: { id: string; tipo: string } | null; motivoTexto: string;
  }): Promise<{ envio?: EnvioComprobante | null } | void>;
  /**
   * R5: paso 2 del orden de locks (bolsas, tras los trámites y antes del padre). El núcleo lo llama SIEMPRE con el efecto
   * provisional y la acción; el adaptador decide si mueve dinero (Eliminar `vuelve_a_solicitado`; Reemplazar el pago de
   * un impuesto `pagado`) y solo entonces bloquea las bolsas / lanza `periodo_cerrado`. Por defecto no-op.
   */
  antesDeBloquearPadre?(tx: Tx, registro: RegistroSoporte, efecto: EfectoEliminar | null, accion: 'reemplazar' | 'eliminar'): Promise<void>;
  /** R5: lo que Eliminar devolverá a la bolsa (`CambioSoporteVista.devolucionBolsa`). Por defecto null. */
  devolucionBolsa?(lector: Lector, registro: RegistroSoporte): Promise<{ valor: number } | null>;
}

const REGISTRO = new Map<string, AdaptadorSoporte>();

/** Registra el adaptador de sus tipos. Dos adaptadores para un tipo es un error de cableado: falla al cargar. */
export function registrarAdaptador(a: AdaptadorSoporte): void {
  for (const t of a.tipos) {
    const previo = REGISTRO.get(t);
    if (previo && previo !== a) throw new Error(`flito-soportes-cambio: el tipo «${t}» ya tiene adaptador`);
    REGISTRO.set(t, a);
  }
}

/** El adaptador del tipo, o null (sin adaptador = no cambiable). */
export const adaptadorDe = (tipo: string): AdaptadorSoporte | null => REGISTRO.get(tipo) ?? null;

/** Tipos con adaptador registrado: `tiposAdmitidos` de la cambiabilidad. */
export const tiposConAdaptador = (): ReadonlySet<string> => new Set(REGISTRO.keys());

/** Solo para tests: deja el registro como estaba. */
export function quitarAdaptadorParaPruebas(a: AdaptadorSoporte): void {
  for (const t of a.tipos) if (REGISTRO.get(t) === a) REGISTRO.delete(t);
}

/**
 * R5: `devolucionBolsa` del registro, despachada al adaptador que sostiene su estado `pagado` (SOAT → `factura_soat`,
 * impuesto → `recibo_impuesto`; el derecho no cobra bolsa). Sin adaptador o sin hook: null.
 */
export async function devolucionBolsaDeRegistro(lector: Lector, registro: RegistroSoporte): Promise<{ valor: number } | null> {
  const tipo = registro.tipo === 'soat' ? 'factura_soat' : registro.tipo === 'impuesto' ? 'recibo_impuesto' : null;
  const a = tipo ? adaptadorDe(tipo) : null;
  return a?.devolucionBolsa ? a.devolucionBolsa(lector, registro) : null;
}
