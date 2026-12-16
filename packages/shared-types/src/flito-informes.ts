// Épica #14911 (ADR-0061) — Informes a clientes con modelos configurables: contrato HTTP de `/api/flito/informes`.
// Diseño: docs/diseno/epica-14911-clientes-360-informes.md §3.2–§3.4 y §3.8 (B0). Las rutas son relativas al montaje
// `/api/flito/informes`: `GET /clientes`, `GET|POST /modelos`, `PUT|DELETE /modelos/:id`, `POST /informes/buscar`,
// `POST /informes`, `GET /informes/:id`, `GET /informes/:id/pdf`, `PUT /informes/:id/hallazgos`,
// `POST /informes/:id/confirmar`. (c), §4.2: `GET /informes/:id/envio`, `POST /informes/:id/enviar`,
// `POST /programaciones/buscar`, `POST /programaciones`, `GET|PUT|DELETE /programaciones/:id`.
//
// Habeas Data (Ley 1581, AGENTS §14 y §16): `DatosInforme` lleva SOLO agregados. No tiene ningún campo de gestor,
// documento, correo ni placa: la garantía de que el PDF no los lleva es estructural (el molde no tiene de dónde
// sacarlos). Los destinatarios del envío llegan en (c), con su registro PII.
import type { RangoFechasTorreCliente } from './flito-torre-cliente-publica.js';
import type { ClienteRef360 } from './flito-clientes-360.js';

// ── Operaciones (árbol: `pagina.flito_informes` y `pagina.flito_informes_modelos`, solo `admin`) ──────────────────

/** `GET /clientes`, `POST /informes/buscar`, `GET /informes/:id` y `GET /informes/:id/pdf`. */
export const FUNCION_INFORMES_VER = 'informes.informe.ver';
/** `POST /informes`, `PUT /informes/:id/hallazgos` y `POST /informes/:id/confirmar`. */
export const FUNCION_INFORMES_GENERAR = 'informes.informe.generar';
/** `GET /modelos`. */
export const FUNCION_INFORMES_MODELOS_VER = 'informes.modelos.ver';
/** `POST /modelos`, `PUT /modelos/:id` y `DELETE /modelos/:id` (borrado lógico). */
export const FUNCION_INFORMES_MODELOS_GESTIONAR = 'informes.modelos.gestionar';
/** (c) `GET /informes/:id/envio` y `POST /informes/:id/enviar` (acción `accion.informes.enviar`, 0357). */
export const FUNCION_INFORMES_ENVIAR = 'informes.informe.enviar';
/**
 * (c) `POST /programaciones/buscar`, `GET /programaciones/:id`, `POST /programaciones`, `PUT /programaciones/:id` y
 * `DELETE /programaciones/:id` (acción `accion.informes.programar`, 0357).
 */
export const FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR = 'informes.programaciones.gestionar';

// ── Catálogo cerrado de secciones e indicadores ─────────────────────────────────────────────────────────────────

/** Secciones del molde, en el orden en que salen en el PDF. Un modelo elige un subconjunto (≥ 1). */
export const SECCIONES_INFORME = [
  'portada', 'kpis', 'vision_general', 'ans_equipo', 'por_ot', 'tipos_tramite', 'causales_rechazo', 'identidad_flit',
  'hallazgos', 'notas_metodologicas',
] as const;
export type SeccionInforme = (typeof SECCIONES_INFORME)[number];

export const ETIQUETAS_SECCION_INFORME: Readonly<Record<SeccionInforme, string>> = {
  portada: 'Portada',
  kpis: 'Indicadores clave',
  vision_general: 'Visión general',
  ans_equipo: 'ANS del equipo',
  por_ot: 'Por orden de trámite',
  tipos_tramite: 'Tipos de trámite',
  causales_rechazo: 'Causales de rechazo',
  identidad_flit: 'Identidad FLIT 2.0',
  hallazgos: 'Hallazgos y recomendaciones',
  notas_metodologicas: 'Notas metodológicas',
};

/**
 * Indicadores que un modelo puede pedir en la sección `kpis`. Lista cerrada y SOLO de lo que ya da el motor de la
 * torre del cliente (supuesto 1 de la Épica: el motor no se amplía). `fuente` dice de qué campo del motor sale.
 */
export const INDICADORES_INFORME = [
  'creados', 'aprobados', 'tasa_aprobacion', 'tiempo_aprobacion', 'en_curso', 'radicados', 'pct_rechazo',
  'dias_respuesta',
] as const;
export type IndicadorInforme = (typeof INDICADORES_INFORME)[number];

export type UnidadIndicadorInforme = 'n' | 'pct' | 'dias';
export interface IndicadorInformeDef { etiqueta: string; unidad: UnidadIndicadorInforme; fuente: string }

export const DEF_INDICADORES_INFORME: Readonly<Record<IndicadorInforme, IndicadorInformeDef>> = {
  creados: { etiqueta: 'Trámites creados', unidad: 'n', fuente: 'indicadores.creados' },
  aprobados: { etiqueta: 'Trámites aprobados', unidad: 'n', fuente: 'indicadores.aprobados' },
  tasa_aprobacion: { etiqueta: 'Tasa de aprobación', unidad: 'pct', fuente: 'indicadores.tasaAprobacion' },
  tiempo_aprobacion: { etiqueta: 'Tiempo de aprobación (mediana)', unidad: 'dias', fuente: 'indicadores.tiempoAprobacion' },
  en_curso: { etiqueta: 'Trámites en curso', unidad: 'n', fuente: 'indicadores.enCurso.total' },
  radicados: { etiqueta: 'Trámites radicados', unidad: 'n', fuente: "avance.pasos['radicado']" },
  pct_rechazo: { etiqueta: 'Rechazo de los organismos', unidad: 'pct', fuente: 'porOrganismo.total.pctRechazo' },
  dias_respuesta: { etiqueta: 'Días de respuesta de los organismos (mediana)', unidad: 'dias', fuente: 'porOrganismo.total.medianaDiasRespuesta' },
};

// ── Estados, orígenes y frecuencias (§3.3; las programaciones se cablean en (c)) ────────────────────────────────

export const ESTADOS_INFORME = ['generado', 'por_revisar', 'enviado', 'error_envio'] as const;
export type EstadoInforme = (typeof ESTADOS_INFORME)[number];

export const ORIGENES_INFORME = ['manual', 'programado'] as const;
export type OrigenInforme = (typeof ORIGENES_INFORME)[number];

/** `ia`: redactados por la IA sin tocar · `editado`: alguien los cambió · `sin_ia`: la IA no respondió (quedan vacíos). */
export const ORIGENES_HALLAZGOS = ['ia', 'editado', 'sin_ia'] as const;
export type OrigenHallazgosInforme = (typeof ORIGENES_HALLAZGOS)[number];

export const FRECUENCIAS_INFORME = ['diaria', 'mensual', 'trimestral', 'semestral', 'anual'] as const;
export type FrecuenciaInforme = (typeof FRECUENCIAS_INFORME)[number];

// ── Límites (los mismos en Zod, en la BD y en la UI) ────────────────────────────────────────────────────────────

export const NOMBRE_MODELO_INFORME_MAX = 120;
export const HALLAZGOS_INFORME_MAX = 4000;
export const TAMANOS_PAGINA_INFORMES = [10, 25, 50] as const;
export type TamanoPaginaInformes = (typeof TAMANOS_PAGINA_INFORMES)[number];
/** (c) Tope de `para` (mínimo 1) y, aparte, de `cc` (mínimo 0) en el envío y en la programación. */
export const DESTINATARIOS_INFORME_MAX = 10;
/** (c) Largo máximo de una dirección de correo (RFC 5321). */
export const CORREO_INFORME_MAX = 254;
/** (c) Asunto: 1..200, sin saltos de línea (CR/LF). */
export const ASUNTO_INFORME_MAX = 200;
/** (c) Cuerpo en texto plano (sin HTML: el servidor lo escapa): 1..5000. */
export const CUERPO_INFORME_MAX = 5000;
/** (c) Día del mes de una programación no diaria: 1..28 (todos los meses lo tienen). */
export const DIA_DEL_MES_INFORME_MAX = 28;

// ── Modelos ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Cuerpo de `POST /modelos` y `PUT /modelos/:id`. También es la instantánea que guarda cada informe. */
export interface CuerpoModeloInforme {
  nombre: string;
  /** ≥ 1, sin repetir, del catálogo. */
  secciones: SeccionInforme[];
  /** Sin repetir, del catálogo. Vacío = la sección `kpis` sale sin tarjetas. */
  indicadores: IndicadorInforme[];
  requiereRevision: boolean;
  permiteProgramacion: boolean;
}

export interface ModeloInforme extends CuerpoModeloInforme {
  id: string;
  creadoEn: string;
  actualizadoEn: string;
}

/** Fila de `GET /modelos` (N3): el modelo y cuántas programaciones activas lo usan, para avisar ANTES de borrarlo. */
export interface ModeloInformeLista extends ModeloInforme { programaciones: number }

/** `GET /modelos`: los no eliminados, por nombre. */
export interface ListaModelosInforme { modelos: ModeloInformeLista[] }

/** `DELETE /modelos/:id` (lógico): cuántas programaciones activas quedan sin modelo válido. */
export interface RespuestaBorrarModelo { programacionesSinModelo: number }

// ── Datos del informe (solo agregados) ──────────────────────────────────────────────────────────────────────────

/** Sección sin fuente en FLITO hoy (Q-2): sale con «Sin dato en FLITO» y el motivo; nunca con una cifra inventada. */
export interface SeccionSinDatoInforme { estado: 'sin_dato'; motivo: string }
export type SeccionDatosInforme<T> = { estado: 'ok'; datos: T } | SeccionSinDatoInforme;

/** Una fila agregada (por tipo de trámite, por estado u organismo): etiqueta del grupo y conteos. */
export interface FilaAgregadaInforme { etiqueta: string; creados: number; aprobados: number; enCursoHoy: number }

export interface FilaOrganismoInforme extends FilaAgregadaInforme {
  rechazados: number;
  pctRechazo: number | null;
  medianaDiasRespuesta: number | null;
}

export interface PortadaInforme {
  /** Razón social del cliente (empresa): sin documento. */
  cliente: string;
  /** Compañías del alcance (concesión: cabeza primero). */
  companias: string[];
  periodo: RangoFechasTorreCliente;
}

export interface KpiInforme {
  clave: IndicadorInforme;
  etiqueta: string;
  unidad: UnidadIndicadorInforme;
  valor: number | null;
  anterior: number | null;
  variacionPct: number | null;
}

export interface VisionGeneralInforme {
  avance: { paso: 'creado' | 'radicado' | 'aprobado'; n: number; pct: number | null }[];
  antiguedad: { etiqueta: string; n: number; pct: number | null }[];
  tendencia: { etiqueta: string; creados: number; aprobados: number }[];
}

/** ANS del equipo: agregado del periodo y por organismo. **Nunca** por funcionario (sin `porGestor`). */
export interface AnsEquipoInforme {
  tasaAprobacionPct: number | null;
  tiempoAprobacionMedianaDias: number | null;
  /** D-b9: el ANS sale solo en tiempos (mediana y p90), sin metas. */
  tiempoAprobacionP90Dias: number | null;
  porOrganismo: FilaOrganismoInforme[];
}

/** Por OT (Q-3: orden de trámite = trámites creados). */
export interface PorOtInforme {
  creados: number;
  aprobados: number;
  enCurso: number;
  porEstado: { etiqueta: string; n: number }[];
}

export interface TiposTramiteInforme { filas: FilaAgregadaInforme[]; total: FilaAgregadaInforme }

export interface NotasMetodologicasInforme { notas: { titulo: string; texto: string }[] }

/**
 * Datos por sección. Solo trae las secciones de la instantánea del modelo. `hallazgos` no vive aquí: es el texto
 * editable de la fila (`InformeDetalle.hallazgos`). `causales_rechazo` e `identidad_flit` no tienen fuente en FLITO
 * hoy (Q-2): siempre `sin_dato`.
 */
export interface SeccionesDatosInforme {
  portada: SeccionDatosInforme<PortadaInforme>;
  kpis: SeccionDatosInforme<{ indicadores: KpiInforme[] }>;
  vision_general: SeccionDatosInforme<VisionGeneralInforme>;
  ans_equipo: SeccionDatosInforme<AnsEquipoInforme>;
  por_ot: SeccionDatosInforme<PorOtInforme>;
  tipos_tramite: SeccionDatosInforme<TiposTramiteInforme>;
  causales_rechazo: SeccionSinDatoInforme;
  identidad_flit: SeccionSinDatoInforme;
  notas_metodologicas: SeccionDatosInforme<NotasMetodologicasInforme>;
}

export interface DatosInforme {
  periodo: RangoFechasTorreCliente;
  /** Instante en que se armaron los agregados (ISO). */
  armadoEn: string;
  secciones: Partial<SeccionesDatosInforme>;
}

// ── Informes ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Persona interna (usuario de FLITO), nunca un titular. */
export interface UsuarioRefInforme { id: number; nombre: string }

export interface InformeResumen {
  id: string;
  compania: ClienteRef360;
  /** `id` null si el modelo se eliminó; `nombre` sale de la instantánea. */
  modelo: { id: string | null; nombre: string };
  periodo: RangoFechasTorreCliente;
  origen: OrigenInforme;
  estado: EstadoInforme;
  version: number;
  generadoEn: string;
  /** null = programado. */
  generadoPor: UsuarioRefInforme | null;
  enviadoEn: string | null;
}

/** `GET /informes/:id`. Sin destinatarios (llegan en (c), con registro PII). */
export interface InformeDetalle extends InformeResumen {
  /** Manda la instantánea, no el modelo vivo. */
  modeloSnapshot: CuerpoModeloInforme;
  datos: DatosInforme;
  hallazgos: string;
  hallazgosOrigen: OrigenHallazgosInforme;
  confirmadoPor: UsuarioRefInforme | null;
  confirmadoEn: string | null;
  /** Hay PDF en S3 para la versión vigente (`GET /informes/:id/pdf`). */
  pdfDisponible: boolean;
  /** (c) La programación que lo generó (`origen = 'programado'`); null si es manual. */
  programacion: { id: string } | null;
  /** (c) La última fila del outbox del informe (sin direcciones); null si nunca se envió. */
  envio: EnvioInformeResumen | null;
}

/** `POST /informes/buscar`: filtros en el body (AGENTS §14) + paginación. */
export interface BuscarInformesBody {
  companiaId?: number;
  estado?: EstadoInforme;
  modeloId?: string;
  /** Sobre el periodo del informe (`YYYY-MM-DD`): entra si su periodo se solapa con [desde, hasta]. */
  desde?: string;
  hasta?: string;
  pagina: number;
  tamano: TamanoPaginaInformes;
}

export interface PaginaInformes {
  items: InformeResumen[];
  total: number;
  pagina: number;
  tamano: TamanoPaginaInformes;
  /** N4: informes `por_revisar` en total, SIN los filtros del body (el aviso «Hay {n} informes por revisar»). */
  porRevisar: number;
}

/** `POST /informes`. `desde`/`hasta` con el tope de rango del motor. */
export interface GenerarInformeBody { companiaId: number; modeloId: string; desde: string; hasta: string }

/** `PUT /informes/:id/hallazgos`: control optimista por `version` (409 si no coincide). */
export interface EditarHallazgosBody { version: number; hallazgos: string }

/**
 * Cliente del paso «Cliente» y del filtro de la lista. `datosFiscalesCompletos` = tiene documento y nombre
 * no vacíos (sin exponer el documento): si es `false`, la UI avisa al elegirlo y `POST /informes` responde 422.
 */
export interface ClienteInforme extends ClienteRef360 { datosFiscalesCompletos: boolean }

/** `GET /clientes`: clientes activos no borrados. */
export interface ListaClientesInforme { clientes: ClienteInforme[] }

/** Errores de negocio del módulo (cuerpo `{ error: <código> }`). */
export const ERRORES_INFORMES = [
  'MODELO_NO_ENCONTRADO', 'MODELO_NOMBRE_DUPLICADO', 'INFORME_NO_ENCONTRADO', 'CLIENTE_NO_ENCONTRADO',
  'CLIENTE_SIN_DATOS_FISCALES', 'VERSION_DESACTUALIZADA', 'ESTADO_INVALIDO', 'PDF_NO_DISPONIBLE',
  /** Informe manual sin operación del cliente en el periodo (422): no se genera un PDF vacío. */
  'INFORME_SIN_DATOS',
  /** D-b13 (409): apagar `permiteProgramacion` en un modelo con programaciones activas. */
  'MODELO_CON_PROGRAMACIONES',
  /** (c) 409: el informe ya tiene un envío pendiente (en `POST …/enviar` y en `PUT …/hallazgos`). */
  'ENVIO_EN_CURSO',
  /** (c) 503: sin SMTP configurado; no se encola nada. */
  'CORREO_NO_DISPONIBLE',
  /** (c) 503: hay SMTP pero no hay remitente guardado (Envío de soportes › Configuración de envíos); no se encola nada. */
  'CORREO_SIN_REMITENTE',
  /** (c) 422: el modelo está eliminado o no tiene `permiteProgramacion`. */
  'MODELO_NO_PROGRAMABLE',
  /** (c) 404. */
  'PROGRAMACION_NO_ENCONTRADA',
  /** (c) 409 (D-c6): ya hay una programación viva del mismo cliente + modelo + frecuencia. */
  'PROGRAMACION_DUPLICADA',
] as const;
export type ErrorInformes = (typeof ERRORES_INFORMES)[number];

// ── (c) Envío por correo ────────────────────────────────────────────────────────────────────────────────────────
// Ley 1581 (AGENTS §14 y §16): las direcciones viajan SOLO en el body y solo salen por `GET /informes/:id/envio` y
// `GET /programaciones/:id`, ambas con `logPiiAccess`. Los resúmenes (`EnvioInformeResumen`,
// `ProgramacionInformeResumen`) llevan el número de destinatarios, nunca las direcciones.

/** Estado de una fila del outbox (`flito_informe_outbox.estado`). */
export const ESTADOS_ENVIO_INFORME = ['pendiente', 'enviado', 'error'] as const;
export type EstadoEnvioInforme = (typeof ESTADOS_ENVIO_INFORME)[number];

/**
 * `flito_informe_outbox.error_codigo`: código propio, NUNCA el texto del servidor SMTP. Transitorios (se reintentan
 * mientras `intentos < 5`): `ERROR_SMTP`, `ERROR_S3`. Terminales (→ informe `error_envio`): el resto.
 */
export const CODIGOS_ERROR_ENVIO_INFORME = [
  'ERROR_SMTP', 'ERROR_S3', 'SMTP_RECHAZO_TAMANO', 'PDF_NO_DISPONIBLE', 'PDF_FORMATO_INVALIDO', 'VERSION_CAMBIADA',
  'INTENTOS_AGOTADOS',
] as const;
export type CodigoErrorEnvioInforme = (typeof CODIGOS_ERROR_ENVIO_INFORME)[number];

/** `POST /informes/:id/enviar`. Correos normalizados (trim + minúsculas), sin repetidos; lo que esté en `para` sale de `cc`. */
export interface EnviarInformeBody {
  /** Versión del informe que se ve en pantalla: 409 `VERSION_DESACTUALIZADA` si ya no es la vigente. */
  version: number;
  /** 1..`DESTINATARIOS_INFORME_MAX`. */
  para: string[];
  /** 0..`DESTINATARIOS_INFORME_MAX` (omitido = vacío). */
  cc: string[];
  /** 1..`ASUNTO_INFORME_MAX`, sin CR/LF. */
  asunto: string;
  /** Texto plano 1..`CUERPO_INFORME_MAX`; el servidor lo escapa a HTML. */
  cuerpo: string;
}

/** Última fila del outbox de un informe, SIN direcciones (va en `InformeDetalle.envio` y en la respuesta de enviar). */
export interface EnvioInformeResumen {
  estado: EstadoEnvioInforme;
  /** `para` + `cc` de esa fila. */
  destinatarios: number;
  /** Versión del informe (del PDF) que se envía o se envió. */
  version: number;
  intentos: number;
  /** Solo con `estado = 'pendiente'`. */
  proximoIntentoEn: string | null;
  errorCodigo: CodigoErrorEnvioInforme | null;
  actualizadoEn: string;
}

/** `POST /informes/:id/enviar` → 202. Encola y lanza un drenaje inmediato sin esperarlo. */
export interface RespuestaEnviarInforme { envio: EnvioInformeResumen }

/** De dónde sale la propuesta de destinatarios y textos (D-c3: programación → último del informe → último al cliente → plantilla). */
export const FUENTES_PROPUESTA_ENVIO_INFORME = [
  'programacion', 'ultimo_envio_informe', 'ultimo_envio_cliente', 'plantilla',
] as const;
export type FuentePropuestaEnvioInforme = (typeof FUENTES_PROPUESTA_ENVIO_INFORME)[number];

/** Último envío terminado del informe (con direcciones: solo en `GET /informes/:id/envio`, con registro PII). */
export interface UltimoEnvioInforme {
  version: number;
  para: string[];
  cc: string[];
  estado: Exclude<EstadoEnvioInforme, 'pendiente'>;
  enviadoEn: string | null;
  errorCodigo: CodigoErrorEnvioInforme | null;
}

/** Prellenado editable del panel «Enviar al cliente». `asunto` y `cuerpo` van con las variables ya sustituidas. */
export interface PropuestaEnvioInforme {
  para: string[];
  cc: string[];
  asunto: string;
  cuerpo: string;
  fuente: FuentePropuestaEnvioInforme;
}

/** `GET /informes/:id/envio` (con `logPiiAccess`, `camposAccedidos ['para','cc']`). */
export interface EnvioInformeDetalle {
  /** Hay una fila `pendiente` en el outbox: «Enviar» queda deshabilitado (409 `ENVIO_EN_CURSO`). */
  enCurso: boolean;
  ultimo: UltimoEnvioInforme | null;
  propuesta: PropuestaEnvioInforme;
}

// ── (c) Plantillas de asunto y cuerpo (D-c9) ────────────────────────────────────────────────────────────────────

/**
 * Variables que se sustituyen en una sola pasada (lo que traiga el valor no se vuelve a interpretar): `{cliente}` =
 * razón social, `{periodo}` = «1 al 30 de noviembre de 2026», `{desde}` / `{hasta}` = fechas del corte.
 */
export const VARIABLES_PLANTILLA_INFORME = ['cliente', 'periodo', 'desde', 'hasta'] as const;
export type VariablePlantillaInforme = (typeof VARIABLES_PLANTILLA_INFORME)[number];

/** Asunto por defecto (D-c9). */
export const ASUNTO_INFORME_POR_DEFECTO = 'Informe de operación — {cliente} — {periodo}';
/**
 * Cuerpo por defecto (D-c9; copy de N-c4 aprobado por David el 2026-12-11): saludo, qué trae el PDF adjunto y a quién
 * escribir, porque el remitente de FLITO no recibe respuestas (D-c10, sin Reply-To). Texto plano.
 */
export const CUERPO_INFORME_POR_DEFECTO = [
  'Buenos días:',
  '',
  'Adjuntamos el informe de operación de {cliente} del {periodo}. Ahí encuentra los indicadores del periodo, los tiempos de servicio por tipo de trámite y nuestros hallazgos y recomendaciones.',
  '',
  'Si tiene preguntas, escríbale a su asesor de FLIT: este correo no recibe respuestas.',
  '',
  'Cordialmente,',
  'Equipo de Operaciones FLIT',
].join('\n');

// ── (c) Programaciones ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * `flito_informe_programaciones.ultimo_resultado` (§4.4): el desenlace del último corte que procesó el cron. La UI lo
 * traduce a copy. `error_transitorio` no avanza el corte (se reintenta); el resto sí.
 */
export const RESULTADOS_CORTE_INFORME = [
  'generado', 'ya_generado', 'sin_datos', 'cliente_sin_datos_fiscales', 'cliente_no_disponible', 'sin_modelo',
  'error_transitorio', 'cortes_omitidos',
] as const;
export type ResultadoCorteInforme = (typeof RESULTADOS_CORTE_INFORME)[number];

/**
 * `POST /programaciones`. `diaDelMes`: null ⇔ `diaria`; si no, 1..`DIA_DEL_MES_INFORME_MAX`. `hora`: 0..23 (Bogotá).
 * `asunto` y `cuerpo` son PLANTILLAS (admiten `VARIABLES_PLANTILLA_INFORME`). Sin retroactividad (D-c12): el primer
 * corte es el siguiente disparo después de crearla.
 */
export interface CuerpoProgramacionInforme {
  companiaId: number;
  modeloId: string;
  frecuencia: FrecuenciaInforme;
  diaDelMes: number | null;
  hora: number;
  activa: boolean;
  para: string[];
  cc: string[];
  asunto: string;
  cuerpo: string;
}

/**
 * `PUT /programaciones/:id`: el mismo cuerpo sin `companiaId` (la compañía no cambia). Cambiar `frecuencia`,
 * `diaDelMes` u `hora`, o pasar `activa` a `true`, reinicia `vigenteDesde`. Reasignar `modeloId` es la salida de
 * «Sin modelo válido».
 */
export type ActualizarProgramacionInformeBody = Omit<CuerpoProgramacionInforme, 'companiaId'>;

/** Siguiente disparo (ISO, Bogotá −05:00) y el rango que cubrirá (`YYYY-MM-DD`). */
export interface ProximoCorteInforme { disparo: string; desde: string; hasta: string }

/** Fila de `POST /programaciones/buscar`. SIN direcciones (no lleva `logPiiAccess`). */
export interface ProgramacionInformeResumen {
  id: string;
  compania: ClienteRef360;
  /** `valido = false`: el modelo se eliminó o ya no permite programación («Sin modelo válido»). */
  modelo: { id: string; nombre: string; valido: boolean };
  frecuencia: FrecuenciaInforme;
  diaDelMes: number | null;
  hora: number;
  activa: boolean;
  /** `para` + `cc`. */
  destinatarios: number;
  /** null si está pausada o sin modelo válido. */
  proximoCorte: ProximoCorteInforme | null;
  ultimoCorteEn: string | null;
  ultimoResultado: ResultadoCorteInforme | null;
  /** El último informe que generó (para «Ver informe»); null si ninguno. */
  ultimoInformeId: string | null;
  vigenteDesde: string;
  creadoEn: string;
  actualizadoEn: string;
}

/** `GET /programaciones/:id`, 201 de `POST` y respuesta de `PUT` (con direcciones: `GET` lleva `logPiiAccess`). */
export interface ProgramacionInforme extends ProgramacionInformeResumen {
  para: string[];
  cc: string[];
  /** Plantillas (sin sustituir). */
  asunto: string;
  cuerpo: string;
}

/** `POST /programaciones/buscar`: filtros en el body (AGENTS §14) + paginación. */
export interface BuscarProgramacionesBody {
  companiaId?: number;
  modeloId?: string;
  activa?: boolean;
  pagina: number;
  tamano: TamanoPaginaInformes;
}

export interface PaginaProgramaciones {
  items: ProgramacionInformeResumen[];
  total: number;
  pagina: number;
  tamano: TamanoPaginaInformes;
  /**
   * (N-c2) Programaciones activas que no están generando informes, SIN filtros (como `porRevisar`): modelo no válido o
   * último resultado `sin_modelo`, `cliente_sin_datos_fiscales`, `cliente_no_disponible` o `cortes_omitidos`.
   */
  requierenAtencion: number;
}
