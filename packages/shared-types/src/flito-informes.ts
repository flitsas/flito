// Épica #14911 (ADR-0061) — Informes a clientes con modelos configurables: contrato HTTP de `/api/flito/informes`.
// Diseño: docs/diseno/epica-14911-clientes-360-informes.md §3.2–§3.4 y §3.8 (B0). Las rutas son relativas al montaje
// `/api/flito/informes`: `GET /clientes`, `GET|POST /modelos`, `PUT|DELETE /modelos/:id`, `POST /informes/buscar`,
// `POST /informes`, `GET /informes/:id`, `GET /informes/:id/pdf`, `PUT /informes/:id/hallazgos`,
// `POST /informes/:id/confirmar`.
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
] as const;
export type ErrorInformes = (typeof ERRORES_INFORMES)[number];
