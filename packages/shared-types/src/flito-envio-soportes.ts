// Épica #14712 (ADR-0060 + delta de bloques 1–2) — contrato del envío automático de soportes por correo. Módulo PURO:
// lo consumen API y web. HTTP en `/api/flito/envio-soportes` (cada ruta exige su función):
//   POST /probar                { companiaId, tramiteId, tiposSoporte? } → 200 `ProbarEnvioSoportesRespuesta` | 502
//                                 El destino es SIEMPRE el usuario de prueba guardado en la config (anti-relé).
//   POST /enviar                `EnviarSoportesBody` → 202 `EnviarSoportesRespuesta`
//                                 Con la config `en_prueba` también va SOLO al usuario de prueba, con «[PRUEBA]», y
//                                 no cuenta como enviado al cliente (registro `modo='prueba'`).
//   GET  /avisos?companiaId&limite≤100 → 200 `AvisosEnvioSoportesRespuesta`
//   POST /avisos/:id/reconocer  → 204 (idempotente)
//   — Bloque 3 (configuración) —
//   GET  /config/companias       → 200 `CompaniasConfigEnvioSoportesRespuesta` (selector; ≤ 500, sin PII)
//   GET  /config/usuarios-prueba → 200 `UsuariosPruebaEnvioSoportesRespuesta` (combobox del editor)
//   GET  /config/:companiaId     → 200 `ConfigCompaniaEnvioSoportesRespuesta` (programaciones abiertas + correos; PII → log)
//   PUT  /config/:companiaId     `GuardarConfigEnvioSoportesBody` → 200 (compat; preferir programaciones)
//   POST /config/:companiaId/programaciones `CrearProgramacionEnvioSoportesBody` → 200 (Bug #15200)
//   PUT  /config/:companiaId/programaciones/:configId `GuardarConfigEnvioSoportesBody` → 200 (editar línea)
//   POST /config/:companiaId/estado `CambiarEstadoConfigEnvioSoportesBody` → 200 (anclar a configId de la línea)
//   POST /config/:companiaId/programaciones/:configId/eliminar `EliminarProgramacionEnvioSoportesBody`
//                                 → 200 `EliminarProgramacionEnvioSoportesRespuesta` (cierra sin sucesora + cancela su cola)
//   GET  /config/:companiaId/historial?limite≤100&lineaId? → 200 `HistorialConfigEnvioSoportesRespuesta` (PII → log)
//   GET  /companias/:companiaId/correos → 200 `CorreosCompaniaEnvioSoportesRespuesta` (ficha del cliente; PII → log)
//   PUT  /companias/:companiaId/correos `GuardarCorreosCompaniaEnvioSoportesBody` → 200 idem (historial del cliente)
//   — Bloque 4 (bandeja) —
//   POST /bandeja/buscar         `BuscarBandejaEnvioSoportesBody` → 200 `BandejaEnvioSoportesRespuesta` (filtros en body)
//   — Bloque 5 (detalle y reenvío) —
//   GET  /tramites/:tramiteId/envios → 200 `EnviosTramiteEnvioSoportesRespuesta` (destinatarios = PII → log)
//   POST /reenviar               `ReenviarSoportesBody` → 202 `ReenviarSoportesRespuesta` (Para/CC ACTUALES de la config)
// Errores: `{ error, code }` con 400 DATOS_INVALIDOS, 404 no_encontrado, 409 (conflicto, ya_en_cola), 422
// (config_pausada, config_nueva_en_prueba, sin_usuario_prueba, usuario_prueba_invalido, compania_sin_correos,
// soportes_incompletos, excede_tope), 503 (smtp_off, sin_from). Los correos solo salen en config, historial, correos
// de la compañía y envíos del trámite (lecturas registradas en `pii_access_log`); nunca en la bandeja ni en avisos.

export const FUNCION_ENVIO_SOPORTES_CONFIG_PROBAR = 'envio_soportes.config.probar';
export const FUNCION_ENVIO_SOPORTES_ENVIAR = 'envio_soportes.envios.enviar';
export const FUNCION_ENVIO_SOPORTES_AVISOS_VER = 'envio_soportes.avisos.ver';
export const FUNCION_ENVIO_SOPORTES_AVISOS_RECONOCER = 'envio_soportes.avisos.reconocer';
/** Bandeja (bloque 4): lista sin correos. */
export const FUNCION_ENVIO_SOPORTES_BANDEJA_VER = 'envio_soportes.bandeja.ver';
/** Registro de envíos de un trámite (bloque 5): devuelve correos → acción propia (`ver_registro`) y `logPiiAccess`. */
export const FUNCION_ENVIO_SOPORTES_REGISTRO_VER = 'envio_soportes.registro.ver';
/** Reenvío manual (bloque 5) a los destinatarios ACTUALES de la config. */
export const FUNCION_ENVIO_SOPORTES_REENVIAR = 'envio_soportes.envios.reenviar';
/** Configuración (bloque 3): lectura (incluye correos), historial y edición (versión nueva, estado, correos). */
export const FUNCION_ENVIO_SOPORTES_CONFIG_VER = 'envio_soportes.config.ver';
export const FUNCION_ENVIO_SOPORTES_CONFIG_HISTORIAL = 'envio_soportes.config.historial';
export const FUNCION_ENVIO_SOPORTES_CONFIG_EDITAR = 'envio_soportes.config.editar';
/** Ajustes globales del motor (interruptor y remitente); EXCLUSIVA del Administrador (0372). */
export const FUNCION_ENVIO_SOPORTES_AJUSTES_GESTIONAR = 'envio_soportes.ajustes.gestionar';
/** Correos de la compañía (`clients.correos_envio_soportes`), editados desde la ficha del cliente. */
export const FUNCION_ENVIO_SOPORTES_CORREOS_COMPANIA_EDITAR = 'envio_soportes.compania.editar_correos';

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

/**
 * Orígenes de destinatario, combinables: `comprador`, `compania` y `organismo` van a Para o a CC (no a los dos);
 * `libre` puede ir a los dos (0349). `organismo` = correos de OT en `organismosCodigos` (Bug #15200 / ADR-0066).
 */
export const ORIGENES_DESTINATARIO_ENVIO = ['comprador', 'compania', 'libre', 'organismo'] as const;
export type OrigenDestinatarioEnvio = (typeof ORIGENES_DESTINATARIO_ENVIO)[number];

/** Formatos de soporte que se adjuntan (y cuentan como presentes): PDF, JPEG y PNG. Otro formato = falta. */
export const CONTENT_TYPES_ADJUNTO_ENVIO_SOPORTES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

/** TL-10 (default) u opción de agrupar N trámites en un solo correo (solo envío manual). */
export const EMPAQUETADOS_ENVIO_SOPORTES = ['un_correo_por_tramite', 'un_correo_varios_tramites'] as const;
export type EmpaquetadoEnvioSoportes = (typeof EMPAQUETADOS_ENVIO_SOPORTES)[number];

/** Plantilla mínima cuando no hay config de automatización (solo envío manual real). */
export const ASUNTO_MANUAL_SIN_CONFIG_ENVIO_SOPORTES = 'Soportes {placa}';

export interface EnviarSoportesBody {
  companiaId: number;
  tramiteIds: string[];
  /** Subconjunto de tipos presentes en cada trámite; ≥1 (el modal manda pills). */
  tiposSoporte: TipoSoporteEnvio[];
  /** Para del correo (elegibles de ficha o escritos). Obligatorio sin config abierta en `activa`. */
  para?: string[];
  cc?: string[];
  empaquetado?: EmpaquetadoEnvioSoportes;
}

export interface ProbarEnvioSoportesBody {
  companiaId: number;
  tramiteId: string;
  /** Si se omite, se usan los tipos de la config abierta (requiere config). */
  tiposSoporte?: TipoSoporteEnvio[];
}

export const LIMITES_ENVIO_SOPORTES = {
  maxIntentos: 5,
  /** Tope agregado de los adjuntos de un correo (25 MB). */
  maxBytesAdjuntos: 25 * 1024 * 1024,
  maxCorreosCompania: 10,
  maxCorreosLibresPorRol: 10,
  maxTramitesPorEnvioManual: 100,
  maxAvisos: 100,
  /** Códigos OT por programación (CHECK BD + Zod). */
  maxOrganismosPorProgramacion: 50,
  /** Tope propuesto de programaciones abiertas por compañía (validación servicio; Bug #15200). */
  maxProgramacionesAbiertas: 20,
  maxNombreProgramacion: 120,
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

// ─────────────────────────────────────────── Bloque 3 — configuración ───────────────────────────────────────────

/**
 * Variables de la plantilla del asunto, con sintaxis de UNA llave (`{placa}`), que reemplaza el motor (`renderAsunto`)
 * con los datos del trámite que se envía: `placa`, `tramite` (ID FLIT), `compania` (nombre de la compañía) y
 * `tipoTramite`. Cualquier otra `{…}` es 400 al guardar (el motor la enviaría literal); también la forma antigua
 * `{{placa}}`, que el motor solo sigue entendiendo por compatibilidad con plantillas ya guardadas.
 */
export const VARIABLES_ASUNTO_ENVIO_SOPORTES = ['placa', 'tramite', 'compania', 'tipoTramite'] as const;
export type VariableAsuntoEnvioSoportes = (typeof VARIABLES_ASUNTO_ENVIO_SOPORTES)[number];
export const MAX_LONGITUD_ASUNTO_ENVIO_SOPORTES = 200;

export interface PersonaRefEnvioSoportes {
  id: number;
  nombre: string;
}

/** Usuario de prueba: lleva el correo porque la UI lo muestra («solo a Admin Demo (admin.demo@…)»). */
export interface UsuarioPruebaEnvioSoportes extends PersonaRefEnvioSoportes {
  correo: string;
}

/** Una versión de la configuración (abierta o del historial). Fechas ISO-8601. */
export interface ConfigEnvioSoportesDto {
  id: string;
  /** Identidad estable de la programación (misma al editar/cerrar/abrir sucesora). */
  lineaId: string;
  companiaId: number;
  /** Etiqueta UI opcional. */
  nombre: string | null;
  estado: EstadoConfigEnvioSoportes;
  tiposSoporte: TipoSoporteEnvio[];
  /** Horas de Bogotá (0–23), ascendentes. */
  horas: number[];
  paraOrigenes: OrigenDestinatarioEnvio[];
  ccOrigenes: OrigenDestinatarioEnvio[];
  paraLibres: string[];
  ccLibres: string[];
  /** Códigos de organismos de tránsito fijados al guardar (origen `organismo`). */
  organismosCodigos: string[];
  asuntoPlantilla: string;
  /** Default del modal de envío manual (`un_correo_por_tramite`). */
  empaquetadoManualDefecto: EmpaquetadoEnvioSoportes;
  usuarioPrueba: UsuarioPruebaEnvioSoportes | null;
  elegibleDesde: string;
  vigenteDesde: string;
  vigenteHasta: string | null;
  fijadoPor: PersonaRefEnvioSoportes | null;
  cerradoPor: PersonaRefEnvioSoportes | null;
  /**
   * Bug #15200: `eliminada` = la cerró «Eliminar programación» (historial: «Hasta» = fecha de eliminación y
   * «Qué cambió» = «Eliminada»). `null` = abierta, o cerrada porque se guardó una versión nueva.
   */
  motivoCierre: MotivoCierreConfigEnvioSoportes | null;
}

/** Motivo de cierre de una versión de la config (hoy solo la eliminación lo marca). */
export type MotivoCierreConfigEnvioSoportes = 'eliminada';

export interface ConfigCompaniaEnvioSoportesRespuesta {
  compania: {
    id: number;
    nombre: string;
    /** `clients.impuestos_autogestionable`: la compañía gestiona sus impuestos (la UI advierte; el envío no cambia). */
    autogestionaImpuestos: boolean;
  };
  /** `clients.correos_envio_soportes` (≤ 10): se editan en la ficha del cliente. */
  correosCompania: string[];
  /**
   * Compat pre-#15200: primera programación abierta (o `null`). Preferir `programaciones`.
   * El motor multi-línea vive en bloque B.
   */
  vigente: ConfigEnvioSoportesDto | null;
  /** Todas las programaciones abiertas de la compañía (Bug #15200). */
  programaciones: ConfigEnvioSoportesDto[];
  /** Próximo slot automático entre programaciones en marcha, ISO; `null` si ninguna aplica. */
  proximoEnvio: string | null;
}

/** Campos comunes al guardar/crear una programación. */
export interface CamposProgramacionEnvioSoportes {
  tiposSoporte: TipoSoporteEnvio[];
  horas: number[];
  paraOrigenes: OrigenDestinatarioEnvio[];
  ccOrigenes: OrigenDestinatarioEnvio[];
  paraLibres: string[];
  ccLibres: string[];
  organismosCodigos?: string[];
  nombre?: string | null;
  asuntoPlantilla: string;
  empaquetadoManualDefecto?: EmpaquetadoEnvioSoportes;
  usuarioPruebaId: number | null;
  estado?: EstadoConfigEnvioSoportes;
}

/**
 * Body de `PUT /config/:companiaId` (compat) o `PUT …/programaciones/:configId`:
 * guarda una versión NUEVA de la línea (la anterior abierta de esa línea pasa al historial).
 */
export interface GuardarConfigEnvioSoportesBody extends CamposProgramacionEnvioSoportes {
  /** Id de la versión abierta de la línea sobre la que se editó (`null` si no había): otra distinta = 409. */
  versionBaseId: string | null;
}

/** Body de `POST /config/:companiaId/programaciones`: alta de línea (A2 `en_prueba`). */
export type CrearProgramacionEnvioSoportesBody = CamposProgramacionEnvioSoportes;

/** Body de `POST /config/:companiaId/estado`: pausar / prueba / activar anclado a la línea (`versionBaseId` = config abierta). */
export interface CambiarEstadoConfigEnvioSoportesBody {
  versionBaseId: string;
  estado: EstadoConfigEnvioSoportes;
}

/**
 * Body de `POST /config/:companiaId/programaciones/:configId/eliminar`. `:configId` = una versión de la línea (la que
 * ve la pantalla); `versionBaseId` = id de la versión ABIERTA sobre la que se decidió eliminar. Si la línea ya tiene
 * otra abierta → 409 `conflicto`; si ya no tiene ninguna (eliminada antes) o no existe → 404 `no_encontrado`.
 */
export interface EliminarProgramacionEnvioSoportesBody {
  versionBaseId: string;
}

/** Respuesta de eliminar: la config de la compañía ya sin esa programación + correos en cola cancelados. */
export interface EliminarProgramacionEnvioSoportesRespuesta extends ConfigCompaniaEnvioSoportesRespuesta {
  /** Filas del outbox pendientes de ESA programación (cualquier versión de la línea) que pasaron a cancelado. */
  correosCancelados: number;
}

/** `ultimo_resultado` del outbox con que quedan los correos cancelados al eliminar la programación. */
export const CODIGO_CANCELADO_PROGRAMACION_ELIMINADA = 'programacion_eliminada';

export type CampoConfigEnvioSoportes =
  | 'estado' | 'tiposSoporte' | 'horas' | 'para' | 'cc' | 'asuntoPlantilla' | 'empaquetadoManualDefecto'
  | 'usuarioPrueba' | 'nombre' | 'organismos';

export interface VersionHistorialConfigEnvioSoportes {
  version: ConfigEnvioSoportesDto;
  /** Campos que cambiaron frente a la versión anterior; vacío si no cambió nada. `creada` = primera versión. */
  creada: boolean;
  cambios: CampoConfigEnvioSoportes[];
}

export interface HistorialConfigEnvioSoportesRespuesta {
  versiones: VersionHistorialConfigEnvioSoportes[];
}

export interface CompaniaConfigEnvioSoportes {
  id: number;
  nombre: string;
  /** Estado de la config abierta; `null` = sin configurar. */
  estado: EstadoConfigEnvioSoportes | null;
}

export interface CompaniasConfigEnvioSoportesRespuesta {
  companias: CompaniaConfigEnvioSoportes[];
  conteos: { todas: number; configuradas: number; sinConfigurar: number };
}

export interface UsuariosPruebaEnvioSoportesRespuesta {
  usuarios: UsuarioPruebaEnvioSoportes[];
}

export interface CorreosCompaniaEnvioSoportesRespuesta {
  companiaId: number;
  correos: string[];
}

export interface GuardarCorreosCompaniaEnvioSoportesBody {
  correos: string[];
}

// ─────────────────────────────────────────── Bloque 4 — bandeja ───────────────────────────────────────────

/** Segmento de la bandeja (UX §2.3). Mutuamente excluyentes, en este orden de precedencia: en_cola > con_problema >
 * enviado > faltan > por_enviar. `enviado` = hay un envío REAL con los soportes vigentes (una prueba no cuenta). */
export const SEGMENTOS_BANDEJA_ENVIO_SOPORTES = ['por_enviar', 'faltan', 'en_cola', 'enviado', 'con_problema'] as const;
export type SegmentoBandejaEnvioSoportes = (typeof SEGMENTOS_BANDEJA_ENVIO_SOPORTES)[number];
export const LIMITES_BANDEJA_ENVIO_SOPORTES = { tamanoDefecto: 25, tamanoMax: 100, maxTexto: 40 } as const;

export interface BuscarBandejaEnvioSoportesBody {
  companiaId?: number;
  /** Omitido = todos los segmentos. */
  segmento?: SegmentoBandejaEnvioSoportes;
  /** Solo trámites a los que les falta (o no es PDF/imagen) este tipo. */
  tipoFalta?: TipoSoporteEnvio;
  /** Placa o ID FLIT (contiene, sin distinguir mayúsculas). */
  texto?: string;
  /** Último envío en o después de este instante (ISO). */
  ultimoEnvioDesde?: string;
  pagina?: number;
  tamano?: number;
}

export type EstadoSoporteBandeja = 'tiene' | 'falta' | 'formato_no_admitido';

export interface UltimoEnvioBandeja {
  fecha: string;
  resultado: 'enviado' | 'error' | 'omitido';
  origen: 'automatico' | 'manual' | 'probar' | 'reenvio';
  modo: 'real' | 'prueba';
  codigo: string | null;
  /**
   * «Soporte reemplazado»: envío automático real que salió porque los soportes cambiaron (otra firma) respecto de un
   * envío real previo del mismo trámite. Siempre `false` en manual, reenvío y prueba.
   */
  reemplazoSoportes: boolean;
  solicitadoPor: PersonaRefEnvioSoportes | null;
}

export interface FilaBandejaEnvioSoportes {
  tramiteId: string;
  idFlit: string | null;
  tipoTramite: string | null;
  placa: string | null;
  companiaId: number;
  companiaNombre: string;
  estadoConfig: EstadoConfigEnvioSoportes;
  /** Un elemento por tipo que pide la config de la compañía (los demás no se pintan). */
  soportes: Array<{ tipo: TipoSoporteEnvio; estado: EstadoSoporteBandeja }>;
  /** La config manda al correo del comprador y el trámite no lo tiene (booleano: la bandeja no muestra correos). */
  sinCorreoComprador: boolean;
  segmento: SegmentoBandejaEnvioSoportes;
  /** Pendiente en cola: cuándo sale. */
  enColaDesde: string | null;
  proximoIntentoEn: string | null;
  ultimoEnvio: UltimoEnvioBandeja | null;
}

export interface BandejaEnvioSoportesRespuesta {
  filas: FilaBandejaEnvioSoportes[];
  /** Total de filas con TODOS los filtros (incluido el segmento): paginación. */
  total: number;
  pagina: number;
  tamano: number;
  /** Conteo por segmento con los demás filtros (sin el de segmento): contadores del `FiltroSegmentado`. */
  conteos: Record<SegmentoBandejaEnvioSoportes, number> & { todos: number };
  /** ¿Alguna compañía tiene config abierta? `false` = vacío «Todavía ninguna compañía…». */
  hayConfiguradas: boolean;
}

// ─────────────────────────────────────────── Bloque 5 — detalle y reenvío ───────────────────────────────────────────

export interface DestinatarioEnvioSoportesDto {
  correo: string;
  origen: OrigenDestinatarioEnvio | 'usuario_prueba';
  rol: 'para' | 'cc';
}

export interface EnvioTramiteEnvioSoportes {
  id: string;
  fecha: string;
  resultado: 'enviado' | 'error' | 'omitido';
  origen: 'automatico' | 'manual' | 'probar' | 'reenvio';
  modo: 'real' | 'prueba';
  codigo: string | null;
  motivo: string | null;
  /** Vacío si se purgaron (`destinatariosPurgados`). */
  destinatarios: DestinatarioEnvioSoportesDto[];
  destinatariosPurgados: boolean;
  tiposSoporte: string[];
  /** «Soporte reemplazado» (misma regla que `UltimoEnvioBandeja.reemplazoSoportes`). */
  reemplazoSoportes: boolean;
  /** `null` = automático (FLITO). */
  solicitadoPor: PersonaRefEnvioSoportes | null;
}

export interface EnviosTramiteEnvioSoportesRespuesta {
  tramiteId: string;
  placa: string | null;
  compania: { id: number; nombre: string } | null;
  /** Config abierta de la compañía del trámite (sin ella no se puede reenviar). */
  config: Pick<ConfigEnvioSoportesDto, 'id' | 'estado' | 'tiposSoporte' | 'paraOrigenes' | 'ccOrigenes'> | null;
  soportes: Array<{ tipo: TipoSoporteEnvio; estado: EstadoSoporteBandeja }>;
  listo: boolean;
  enCola: boolean;
  /** A quién saldría un reenvío AHORA (Para/CC actuales; `en_prueba` = solo el usuario de prueba). */
  destinatariosActuales: { para: string[]; cc: string[]; soloPrueba: boolean } | null;
  envios: EnvioTramiteEnvioSoportes[];
  /** Hay más envíos que los devueltos (máx. 100, los más recientes). */
  hayMas: boolean;
}

export interface ReenviarSoportesBody {
  tramiteId: string;
  tiposSoporte?: TipoSoporteEnvio[];
  para?: string[];
  cc?: string[];
}

export interface ReenviarSoportesRespuesta {
  encolado: true;
  outboxId: string;
  companiaId: number;
}

/**
 * Ajustes globales del motor (Épica #14712): interruptor y remitente editables desde el sistema. Solo `admin`.
 * Interruptor: sin registro en BD (`origen: 'entorno'`) manda `ENVIO_SOPORTES_CRON`; con registro (`'sistema'`) manda lo
 * guardado aunque la variable diga otra cosa. El registro se crea al primer guardado.
 * Remitente: SOLO el guardado aquí (sin variable de entorno); es también el From de los informes (Épica #14911).
 */
export interface AjustesMotorEnvioSoportes {
  /** Valor efectivo hoy (el que el motor aplica). */
  habilitado: boolean;
  /** Remitente guardado en el sistema (el que edita la pantalla); `null` = no hay y no sale nada. */
  remitente: string | null;
  origen: 'sistema' | 'entorno';
  actualizadoPor: string | null;
  actualizadoEn: string | null;
}

/** `PUT /api/flito/envio-soportes/ajustes`. `remitente` vacío o `null` = sin remitente: no sale nada. */
export interface GuardarAjustesMotorEnvioSoportesBody {
  habilitado: boolean;
  remitente: string | null;
}
