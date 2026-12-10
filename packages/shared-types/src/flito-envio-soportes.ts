// Épica #14712 (ADR-0060 + delta de bloques 1–2) — contrato del envío automático de soportes por correo. Módulo PURO:
// lo consumen API y web. HTTP en `/api/flito/envio-soportes` (cada ruta exige su función):
//   POST /probar                { companiaId, tramiteId }   → 200 `ProbarEnvioSoportesRespuesta` | 502 si el SMTP falló
//                                 El destino es SIEMPRE el usuario de prueba guardado en la config (anti-relé).
//   POST /enviar                { companiaId, tramiteIds ≤ 100 } → 202 `EnviarSoportesRespuesta`
//                                 Con la config `en_prueba` también va SOLO al usuario de prueba, con «[PRUEBA]», y
//                                 no cuenta como enviado al cliente (registro `modo='prueba'`).
//   GET  /avisos?companiaId&limite≤100 → 200 `AvisosEnvioSoportesRespuesta`
//   POST /avisos/:id/reconocer  → 204 (idempotente)
// Errores: `{ error, code }` con 400 DATOS_INVALIDOS, 404 no_encontrado, 422 (config_pausada, sin_usuario_prueba,
// soportes_incompletos, excede_tope), 503 (smtp_off, sin_from). Sin correos en las respuestas (PII).

export const FUNCION_ENVIO_SOPORTES_CONFIG_PROBAR = 'envio_soportes.config.probar';
export const FUNCION_ENVIO_SOPORTES_ENVIAR = 'envio_soportes.envios.enviar';
export const FUNCION_ENVIO_SOPORTES_AVISOS_VER = 'envio_soportes.avisos.ver';
export const FUNCION_ENVIO_SOPORTES_AVISOS_RECONOCER = 'envio_soportes.avisos.reconocer';

/** Tipos del envío. `derecho_transito` es el derecho de TRÁNSITO (no «de trámite»): ver el mapeo a BD abajo. */
export const TIPOS_SOPORTE_ENVIO = ['soat', 'impuesto', 'derecho_transito'] as const;
export type TipoSoporteEnvio = (typeof TIPOS_SOPORTE_ENVIO)[number];

/**
 * Decisión B (confirmada por David) — qué `flito_soportes.tipo` cumple cada tipo del envío, alcanzado SIEMPRE por su
 * padre ligado al trámite (RN-14). Uno por tipo: el vigente más reciente de esta lista. Lo que no está aquí no cuenta
 * (`factura_venta`, `comprobante_pago`, `documento_tramite`, `consolidado_comprobantes`…).
 * · soat: SOLO la póliza (`factura_soat`). `documento_adicional_soat` (anexo del alta) no cuenta ni se adjunta.
 * · impuesto: SOLO el pago (`recibo_caja_impuesto`). La liquidación (`recibo_impuesto_sin_marca_agua`) y el recibo con
 *   marca de agua (`recibo_impuesto`) no cuentan como «impuesto presente» ni se adjuntan.
 * · derecho_transito: el soporte del derecho de tránsito, que en BD conserva el valor `derecho_tramite`
 *   (`flito-derechos.service.ts`; renombrar ese valor almacenado queda fuera de la Épica). `carga_organismo` es el de
 *   la recarga de la bolsa de tránsito y nunca cuelga de un derecho.
 */
export const TIPOS_BD_POR_TIPO_ENVIO_SOPORTES = {
  soat: ['factura_soat'],
  impuesto: ['recibo_caja_impuesto'],
  derecho_transito: ['derecho_tramite'],
} as const satisfies Record<TipoSoporteEnvio, readonly string[]>;

/** Etiqueta en español de cada tipo del envío (cuerpo del correo, pantallas). */
export const ETIQUETA_TIPO_SOPORTE_ENVIO: Record<TipoSoporteEnvio, string> = {
  soat: 'SOAT',
  impuesto: 'Impuesto vehicular',
  derecho_transito: 'Derecho de tránsito',
};

/**
 * `en_prueba`: el motor corre completo (automático y manual) pero solo envía al usuario de prueba, con «[PRUEBA]» en el
 * asunto; esos envíos no cuentan como enviados al cliente ni impiden el envío real posterior.
 */
export const ESTADOS_CONFIG_ENVIO_SOPORTES = ['activa', 'en_prueba', 'pausada'] as const;
export type EstadoConfigEnvioSoportes = (typeof ESTADOS_CONFIG_ENVIO_SOPORTES)[number];

/** Decisión A2: toda config NUEVA de una compañía (sin config abierta) arranca en prueba. */
export const ESTADO_INICIAL_CONFIG_ENVIO_SOPORTES: EstadoConfigEnvioSoportes = 'en_prueba';

// Decisión A — histórico. El envío AUTOMÁTICO solo toma los trámites que quedan listos en o después de la referencia
// `elegibleDesde` de la config. Se fija al estrenar config (siempre `en_prueba`, A2) y SE MUEVE al instante en que la
// config pasa de prueba a `activa` (P-2): al cliente solo le llega lo que quede listo después de activar; lo que quedó
// listo durante la prueba no sale por el automático (el manual sí puede mandarlo). Editar Para/CC/horas/asunto o
// pausar/reanudar (activa↔pausada) no la mueve; volver a `en_prueba` y activar otra vez sí la mueve de nuevo. Se
// reinicia también si la compañía se queda sin config abierta. «Quedó listo» = el más reciente, entre los soportes elegidos, de `vinculo_cambiado_en` (o
// `subido_en` si es histórico sin ese dato). El envío manual no mira la referencia.

/** Orígenes de destinatario, combinables: cada uno va a Para o a CC. */
export const ORIGENES_DESTINATARIO_ENVIO = ['comprador', 'compania', 'libre'] as const;
export type OrigenDestinatarioEnvio = (typeof ORIGENES_DESTINATARIO_ENVIO)[number];

/** Formatos de soporte que se adjuntan (y cuentan como presentes): PDF, JPEG y PNG. Otro formato = falta. */
export const CONTENT_TYPES_ADJUNTO_ENVIO_SOPORTES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export const LIMITES_ENVIO_SOPORTES = {
  maxIntentos: 5,
  /** Tope agregado de los adjuntos de un correo (25 MB). */
  maxBytesAdjuntos: 25 * 1024 * 1024,
  maxCorreosCompania: 10,
  maxCorreosLibresPorRol: 10,
  maxTramitesPorEnvioManual: 100,
  maxAvisos: 100,
} as const;

export type CodigoResultadoEnvioSoportes =
  | 'enviado' | 'ya_enviado' | 'smtp_error' | 's3_error' | 'smtp_rechazo_tamano' | 'formato_invalido' | 'excede_tope'
  | 'sin_destinatarios' | 'soportes_incompletos' | 'config_inexistente' | 'config_pausada'
  | 'sin_usuario_prueba' | 'sin_from' | 'smtp_off';

export interface ProbarEnvioSoportesRespuesta {
  ok: boolean;
  codigo: CodigoResultadoEnvioSoportes;
  messageId?: string;
}

export interface EnviarSoportesRespuesta {
  encolados: number;
  omitidos: Array<{ tramiteId: string; motivo: 'no_encontrado' | 'soportes_incompletos' | 'ya_en_cola' }>;
}

export interface AvisoEnvioSoportes {
  id: string;
  tramiteId: string;
  companiaId: number;
  estado: 'error' | 'omitido';
  codigo: string | null;
  intentos: number;
  fecha: string;
}

export interface AvisoGlobalEnvioSoportes {
  codigo: 'sin_remitente' | 'smtp_sin_configurar' | 'compania_sin_correos';
  companiaId?: number;
}

export interface AvisosEnvioSoportesRespuesta {
  avisos: AvisoEnvioSoportes[];
  globales: AvisoGlobalEnvioSoportes[];
}
