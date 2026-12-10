// Torre de control por cliente con enlace sin login (Épica #14682, ADR-0058). Bloque B2: contrato PÚBLICO de
// `/api/public/torre-cliente/{consultar,detalle,exportar,detalle/exportar}` (diseño §5.2–§5.4, UX aprobada por David el
// 2026-12-09: página única, «Avance de los trámites creados» sin «Entregados», minigráfica por KPI).
//
// Reglas del contrato (diseño §7, Ley 1581):
//   · El token viaja SOLO en el body (nunca en path ni query) y el web lo lee del fragmento `#<token>`.
//   · Sin dinero, sin correo, sin cédula, sin propietario: ningún DTO de este archivo tiene campos para eso. El gestor
//     va solo con su NOMBRE. `compania` solo llega si el cliente es cabeza de concesión.
//   · Cada bloque del tablero va en un sobre `{ estado: 'ok' | 'error' }`: si uno falla, los demás siguen (RN-11).
//   · Toda cifra clicable lleva su `detalle` (el pedido que el web reenvía tal cual a `/detalle`); `null` con 0.
//     El `total` del detalle sale del MISMO fragmento que la cifra (ADR-0047).
import type { TramoAntiguedadTorre } from './flito-torre.js';
import type { ColumnaDetalleId, TipoColumnaDetalle } from './flito-torre-detalle.js';

// ── Token, rango y paginación ────────────────────────────────────────────────────────────────────────────

/** 32 bytes en base64url. El web lo usa para validar el fragmento; la API, en el Zod del body. */
export const TOKEN_TORRE_CLIENTE_RE = /^[A-Za-z0-9_-]{43}$/;
export const TAMANOS_PAGINA_TORRE_CLIENTE = [25, 50, 100] as const;
export type TamanoPaginaTorreCliente = (typeof TAMANOS_PAGINA_TORRE_CLIENTE)[number];
/** Largo máximo de `corte.valor`. */
export const CORTE_VALOR_MAX_TORRE_CLIENTE = 100;

/** `YYYY-MM-DD`, ambos opcionales: por defecto el mes en curso de Bogotá; `hasta` se recorta a hoy; tope 24 meses. */
export interface RangoTorreClienteBody { desde?: string; hasta?: string }
export interface ConsultaTorreClienteBody extends RangoTorreClienteBody { token: string }
export interface RangoFechasTorreCliente { desde: string; hasta: string }

// ── Orígenes, cortes, entidades y columnas públicas (lista blanca, §5.3) ──────────────────────────────────

/**
 * Orígenes del detalle público. Sin `entregados_de_creados`: el «Avance» ya no tiene paso «Entregados» (UX R1,
 * decisión de David 2026-12-09), así que tampoco existe el conjunto `entregados_cohorte`.
 */
export const ORIGENES_TORRE_CLIENTE = [
  'alerta_borrador_abandonado', 'alerta_sin_respuesta_organismo', 'alerta_soat_por_vencer',
  'alerta_soat_sin_gestion', 'alerta_impuesto_sin_gestion', 'alerta_aprobado_sin_soporte', 'alerta_retenido',
  'creados', 'aprobados', 'aprobados_de_creados', 'rechazados_de_creados', 'radicados_de_creados',
  'en_curso',
  'soat_pagados', 'soat_vigencia', 'soat_por_vencer', 'impuestos_por_estado', 'impuestos_con_diferencia',
  'impuestos_direccion_pendiente', 'derechos_pagados', 'derechos_sin_soporte', 'derechos_con_soporte',
] as const;
export type OrigenTorreCliente = (typeof ORIGENES_TORRE_CLIENTE)[number];

export const DIMENSIONES_CORTE_TORRE_CLIENTE = [
  'organismo', 'gestor', 'flit_estado', 'tipo_tramite', 'compania', 'dia', 'semana', 'mes',
  'tramo_antiguedad', 'severidad', 'estado', 'motivo', 'vigencia',
] as const;
export type DimensionCorteTorreCliente = (typeof DIMENSIONES_CORTE_TORRE_CLIENTE)[number];

export const ENTIDADES_TORRE_CLIENTE = ['tramite', 'soat', 'impuesto', 'derecho'] as const;
export type EntidadTorreCliente = (typeof ENTIDADES_TORRE_CLIENTE)[number];

/** Columnas que la vista pública puede proyectar: subconjunto de `COLUMNAS_DETALLE_IDS` (el compilador lo exige). */
export const COLUMNAS_TORRE_CLIENTE = [
  'placa', 'tipo_tramite', 'organismo', 'compania', 'estado', 'dias_en_estado', 'creado_en', 'aprobado_en',
  'gestor', 'vence_el', 'estado_vigencia', 'motivo', 'fecha_pago', 'con_soporte',
] as const satisfies readonly ColumnaDetalleId[];
export type ColumnaTorreCliente = (typeof COLUMNAS_TORRE_CLIENTE)[number];

/** Encabezado (copy del canal cliente, sin «OT» ni «secretaría») y tipo de formato de cada columna pública. */
export const COLUMNAS_META_TORRE_CLIENTE: Readonly<Record<ColumnaTorreCliente, { etiqueta: string; tipo: TipoColumnaDetalle }>> = {
  placa: { etiqueta: 'Placa', tipo: 'texto' },
  tipo_tramite: { etiqueta: 'Tipo de trámite', tipo: 'texto' },
  organismo: { etiqueta: 'Organismo de tránsito', tipo: 'texto' },
  compania: { etiqueta: 'Compañía', tipo: 'texto' },
  estado: { etiqueta: 'Estado', tipo: 'texto' },
  dias_en_estado: { etiqueta: 'Días en el estado', tipo: 'dias' },
  creado_en: { etiqueta: 'Creado', tipo: 'fecha' },
  aprobado_en: { etiqueta: 'Aprobado', tipo: 'fecha' },
  gestor: { etiqueta: 'Gestor', tipo: 'texto' },
  vence_el: { etiqueta: 'Vence', tipo: 'fecha' },
  estado_vigencia: { etiqueta: 'Vigencia en el RUNT', tipo: 'texto' },
  motivo: { etiqueta: 'Motivo', tipo: 'texto' },
  fecha_pago: { etiqueta: 'Fecha de pago', tipo: 'fecha' },
  con_soporte: { etiqueta: 'Con soporte', tipo: 'booleano' },
};

/**
 * Lista blanca de columnas por entidad (§5.3). `compania` solo se proyecta si el cliente es cabeza de concesión (lo
 * aplica la API). Nunca `valor*`, `correo_gestor`, cédulas, propietarios, `funcionario` ni `poliza_ultimos`.
 */
export const COLUMNAS_PUBLICAS_TORRE_CLIENTE: Readonly<Record<EntidadTorreCliente, readonly ColumnaTorreCliente[]>> = {
  tramite: ['placa', 'tipo_tramite', 'organismo', 'compania', 'estado', 'dias_en_estado', 'creado_en', 'aprobado_en', 'gestor'],
  soat: ['placa', 'estado', 'vence_el', 'estado_vigencia'],
  impuesto: ['placa', 'estado', 'motivo'],
  derecho: ['placa', 'fecha_pago', 'con_soporte'],
};

/** `foto` = situación de hoy (ignora el rango); `rango` = anclado al periodo elegido. */
export type ModoRangoTorreCliente = 'foto' | 'rango';

export interface OrigenTorreClienteDef {
  readonly entidad: EntidadTorreCliente;
  readonly modo: ModoRangoTorreCliente;
  /** ¿Admite `hoy: true` (fija el rango a `{hoy, hoy}`)? Solo orígenes con rango. */
  readonly admiteHoy: boolean;
  /** Cortes admitidos; cualquier otro → 400. `compania` además exige que el cliente sea cabeza. */
  readonly cortes: readonly DimensionCorteTorreCliente[];
  /** Título del panel de detalle (UX §10). */
  readonly etiqueta: string;
  /** «¿Cómo se calcula?» (UX §10), con usted y sin jerga. `{umbral}` lo resuelve la API con el umbral vigente. */
  readonly definicion: string;
}

const CORTES_PERIODO = ['organismo', 'gestor', 'flit_estado', 'tipo_tramite', 'compania', 'dia', 'semana', 'mes'] as const;
const HOY = 'Es la situación de hoy: no depende del periodo.';

/**
 * Catálogo público de orígenes: la cara pública de la lista blanca (entidad, modo, cortes y copy). La correspondencia
 * con el conjunto interno de la Torre (`ConjuntoTorreId`) y el orden fijo de cada lista viven SOLO en la API
 * (`flito-torre-cliente.origenes.ts`).
 */
export const CATALOGO_ORIGENES_TORRE_CLIENTE: Readonly<Record<OrigenTorreCliente, OrigenTorreClienteDef>> = {
  alerta_borrador_abandonado: {
    entidad: 'tramite', modo: 'foto', admiteHoy: false, cortes: ['severidad'], etiqueta: 'Borradores abandonados',
    definicion: `Trámites que siguen en borrador más de {umbral} días después de entrar a ese estado. ${HOY}`,
  },
  alerta_sin_respuesta_organismo: {
    entidad: 'tramite', modo: 'foto', admiteHoy: false, cortes: ['severidad', 'organismo'], etiqueta: 'Radicados sin respuesta del organismo',
    definicion: `Trámites radicados ante el organismo de tránsito que llevan más de {umbral} días sin respuesta. ${HOY}`,
  },
  alerta_soat_por_vencer: {
    entidad: 'soat', modo: 'foto', admiteHoy: false, cortes: ['semana'], etiqueta: 'SOAT por vencer',
    definicion: `SOAT de sus vehículos cuya vigencia termina en los próximos {umbral} días. ${HOY}`,
  },
  alerta_soat_sin_gestion: {
    entidad: 'soat', modo: 'foto', admiteHoy: false, cortes: ['severidad'], etiqueta: 'SOAT sin soporte',
    definicion: `Solicitudes de SOAT que llevan más de {umbral} horas sin el soporte de compra. ${HOY}`,
  },
  alerta_impuesto_sin_gestion: {
    entidad: 'impuesto', modo: 'foto', admiteHoy: false, cortes: ['severidad'], etiqueta: 'Impuestos sin soporte',
    definicion: `Solicitudes de pago de impuesto vehicular que llevan más de {umbral} horas sin el soporte de pago. ${HOY}`,
  },
  alerta_aprobado_sin_soporte: {
    entidad: 'tramite', modo: 'foto', admiteHoy: false, cortes: [], etiqueta: 'Aprobados sin soporte de pago',
    definicion: `Trámites aprobados a los que les falta el soporte de pago del SOAT, del impuesto o del derecho de tránsito. ${HOY}`,
  },
  alerta_retenido: {
    entidad: 'tramite', modo: 'foto', admiteHoy: false, cortes: ['organismo', 'flit_estado'], etiqueta: 'Trámites retenidos',
    definicion: `Trámites en curso que están detenidos y no avanzan hasta que se resuelva su novedad. ${HOY}`,
  },
  creados: {
    entidad: 'tramite', modo: 'rango', admiteHoy: true, cortes: CORTES_PERIODO, etiqueta: 'Trámites creados',
    definicion: 'Trámites creados en el periodo elegido.',
  },
  aprobados: {
    entidad: 'tramite', modo: 'rango', admiteHoy: true, cortes: CORTES_PERIODO, etiqueta: 'Trámites aprobados',
    definicion: 'Trámites cuya aprobación cae en el periodo elegido, sin importar cuándo se crearon.',
  },
  aprobados_de_creados: {
    entidad: 'tramite', modo: 'rango', admiteHoy: false, cortes: ['organismo'], etiqueta: 'Creados en el periodo que ya están aprobados',
    definicion: 'De los trámites creados en el periodo, los que ya están aprobados.',
  },
  rechazados_de_creados: {
    entidad: 'tramite', modo: 'rango', admiteHoy: false, cortes: ['organismo'], etiqueta: 'Creados en el periodo que fueron rechazados',
    definicion: 'De los trámites creados en el periodo, los que el organismo rechazó.',
  },
  radicados_de_creados: {
    entidad: 'tramite', modo: 'rango', admiteHoy: false, cortes: ['organismo'], etiqueta: 'Creados en el periodo que ya se radicaron',
    definicion: 'De los trámites creados en el periodo, los que ya se radicaron ante el organismo de tránsito.',
  },
  en_curso: {
    entidad: 'tramite', modo: 'foto', admiteHoy: false, cortes: ['flit_estado', 'tramo_antiguedad'], etiqueta: 'Trámites en curso',
    definicion: `Trámites que hoy no están en borrador ni terminados. ${HOY}`,
  },
  soat_pagados: {
    entidad: 'soat', modo: 'rango', admiteHoy: false, cortes: [], etiqueta: 'SOAT pagados',
    definicion: 'SOAT pagados en el periodo elegido.',
  },
  soat_vigencia: {
    entidad: 'soat', modo: 'foto', admiteHoy: false, cortes: ['vigencia'], etiqueta: 'Vigencia del SOAT en el RUNT',
    definicion: `SOAT según lo que reporta el RUNT: vigente, sin registro o sin verificar todavía. ${HOY}`,
  },
  soat_por_vencer: {
    entidad: 'soat', modo: 'foto', admiteHoy: false, cortes: ['semana'], etiqueta: 'SOAT por vencer',
    definicion: 'SOAT cuya vigencia termina en esa semana.',
  },
  impuestos_por_estado: {
    entidad: 'impuesto', modo: 'rango', admiteHoy: false, cortes: ['estado'], etiqueta: 'Impuestos vehiculares por estado',
    definicion: 'Solicitudes de impuesto vehicular creadas en el periodo elegido, según su estado actual.',
  },
  impuestos_con_diferencia: {
    entidad: 'impuesto', modo: 'rango', admiteHoy: false, cortes: [], etiqueta: 'Impuestos con diferencia en el valor',
    definicion: 'Impuestos creados en el periodo elegido cuyo valor liquidado no coincide con el que reporta la secretaría de tránsito.',
  },
  impuestos_direccion_pendiente: {
    entidad: 'impuesto', modo: 'foto', admiteHoy: false, cortes: [], etiqueta: 'Impuestos con dirección por confirmar',
    definicion: `Impuestos que no se pueden pagar hasta confirmar la dirección del propietario. ${HOY}`,
  },
  derechos_pagados: {
    entidad: 'derecho', modo: 'rango', admiteHoy: false, cortes: [], etiqueta: 'Derechos de tránsito pagados',
    definicion: 'Derechos de tránsito pagados en el periodo elegido.',
  },
  derechos_sin_soporte: {
    entidad: 'derecho', modo: 'rango', admiteHoy: false, cortes: [], etiqueta: 'Derechos de tránsito sin soporte',
    definicion: 'De los derechos de tránsito pagados en el periodo, los que aún no tienen el soporte de pago cargado.',
  },
  derechos_con_soporte: {
    entidad: 'derecho', modo: 'rango', admiteHoy: false, cortes: [], etiqueta: 'Derechos de tránsito con soporte',
    definicion: 'De los derechos de tránsito pagados en el periodo, los que ya tienen el soporte de pago cargado.',
  },
};

/** «¿Cómo se calcula?» de las cifras que no son un origen (abren su base, §5.3 «Cifras derivadas»). UX §10. */
export const DEFINICIONES_CIFRAS_TORRE_CLIENTE = {
  tasaAprobacion: 'Trámites creados en el periodo que ya están aprobados, divididos entre todos los creados en el periodo.',
  tiempoAprobacion: 'Días entre la creación y la aprobación de los trámites aprobados en el periodo. La mitad tardó lo mismo o menos que la cifra.',
  avance: 'De los trámites creados en el periodo, cuántos llegan a cada paso.',
  antiguedad: `Trámites en curso según los días que llevan en su estado actual. ${HOY}`,
  diasRespuesta: 'La mitad de los trámites aprobados en el periodo en ese organismo tardó este número de días o menos entre su creación y su aprobación.',
  gestor: 'Persona que gestiona el trámite. «Sin gestor» = el trámite no tiene uno registrado.',
} as const;
export type CifraDerivadaTorreCliente = keyof typeof DEFINICIONES_CIFRAS_TORRE_CLIENTE;

// ── Cifras y pedido de detalle ──────────────────────────────────────────────────────────────────────────

/** Corte de una cifra: un solo valor (`null` = «Sin gestor» / «Sin organismo»…; ≤ `CORTE_VALOR_MAX_TORRE_CLIENTE`). */
export interface CorteTorreCliente { dimension: DimensionCorteTorreCliente; valor: string | null }

/** Lo que el web reenvía tal cual a `/detalle`. */
export interface PedidoDetalleTorreCliente { origen: OrigenTorreCliente; corte?: CorteTorreCliente; hoy?: boolean }

/** Una cifra clicable: `detalle` es `null` cuando vale 0 (no es botón). */
export interface CifraTorreCliente { valor: number; detalle: PedidoDetalleTorreCliente | null }

/** Agrupación de las series y de la tendencia: ≤ 31 días → `dia`, ≤ 183 → `semana`, más → `mes`. */
export type AgrupacionSerieTorreCliente = 'dia' | 'semana' | 'mes';

/**
 * Un punto de una serie del periodo (minigráfica de KPI y tendencia). `clave`: `YYYY-MM-DD` (día, o lunes de la
 * semana) o `YYYY-MM`. `valor` `null` = no aplica en ese tramo (p. ej. una tasa sin creados). `parcial` = el tramo
 * contiene hoy y aún no termina (la maqueta lo pinta punteado).
 */
export interface PuntoSerieTorreCliente { clave: string; etiqueta: string; valor: number | null; parcial: boolean }

/** KPI de conteo con su comparación y su serie del periodo (RN-TOR-K1: periodo anterior de igual duración). */
export interface IndicadorTorreCliente extends CifraTorreCliente {
  anterior: number | null;
  variacionPct: number | null;
  serie: PuntoSerieTorreCliente[];
}

// ── Bloques del tablero ─────────────────────────────────────────────────────────────────────────────────

export type MotivoErrorBloqueTorreCliente = 'tiempo_agotado' | 'no_disponible';
export type BloqueTorreCliente<T> =
  | { estado: 'ok'; datos: T }
  | { estado: 'error'; motivo: MotivoErrorBloqueTorreCliente };

/** Las 7 alertas, en el orden de la maqueta. Siempre llegan las 7, también en 0 («Al día»). */
export const ALERTAS_TORRE_CLIENTE = [
  'borrador_abandonado', 'sin_respuesta_organismo', 'soat_por_vencer', 'soat_sin_gestion', 'impuesto_sin_gestion',
  'aprobado_sin_soporte', 'retenido',
] as const;
export type ClaveAlertaTorreCliente = (typeof ALERTAS_TORRE_CLIENTE)[number];
export type SeveridadAlertaTorreCliente = 'ok' | 'atencion' | 'critico';

export interface AlertaTorreCliente extends CifraTorreCliente {
  clave: ClaveAlertaTorreCliente;
  etiqueta: string;
  /** Frase de la tarjeta, ya con `{n}` y el umbral resueltos (singular con 1). */
  frase: string;
  /** «¿Cómo se calcula?», con el umbral resuelto. */
  definicion: string;
  umbral: { valor: number; unidad: 'dias' | 'horas' } | null;
  severidad: SeveridadAlertaTorreCliente;
}

export interface IndicadoresTorreCliente {
  agrupacion: AgrupacionSerieTorreCliente;
  creados: IndicadorTorreCliente;
  aprobados: IndicadorTorreCliente;
  /** De los creados del periodo, los ya aprobados. `numerador` abre `aprobados_de_creados`; `denominador`, `creados`. */
  tasaAprobacion: {
    pct: number | null; anteriorPct: number | null;
    numerador: CifraTorreCliente; denominador: CifraTorreCliente;
    /** Para la frase «{r} ya se radicaron» (abre `radicados_de_creados`). */
    radicados: CifraTorreCliente;
    serie: PuntoSerieTorreCliente[];
  };
  /** Mediana y p90 con `percentile_cont` sobre el mismo fragmento de `aprobados`; `base` lo abre. */
  tiempoAprobacion: {
    medianaDias: number | null; p90Dias: number | null; anteriorMedianaDias: number | null;
    base: CifraTorreCliente;
    serie: PuntoSerieTorreCliente[];
  };
  /** Foto de hoy, sin serie: barra apilada por estado, cada estado clicable (`en_curso` + corte `flit_estado`). */
  enCurso: { total: CifraTorreCliente; porEstado: { clave: string | null; etiqueta: string; n: CifraTorreCliente }[] };
}

export interface TendenciaTorreCliente {
  agrupacion: AgrupacionSerieTorreCliente;
  /** Cada barra abre `creados`/`aprobados` con corte `dia`/`semana`/`mes`. */
  puntos: { clave: string; etiqueta: string; parcial: boolean; creados: CifraTorreCliente; aprobados: CifraTorreCliente }[];
}

/** «Avance de los trámites creados»: Creados → Radicados → Aprobados. `pct` sobre los creados (`null` sin creados). */
export type PasoAvanceTorreCliente = 'creado' | 'radicado' | 'aprobado';
export interface AvanceTorreCliente { pasos: { paso: PasoAvanceTorreCliente; n: CifraTorreCliente; pct: number | null }[] }

/** Tramos fijos de `TRAMOS_ANTIGUEDAD_TORRE` (días en el estado actual); cada `n` abre `en_curso` + `tramo_antiguedad`. */
export interface AntiguedadTorreCliente {
  total: CifraTorreCliente;
  tramos: { tramo: TramoAntiguedadTorre; etiqueta: string; n: CifraTorreCliente; pct: number | null }[];
}

/**
 * Fila de las tablas «Rango + Hoy». `clave` es el valor del corte: código de organismo, estado, tipo, NOMBRE del gestor
 * o id de compañía como texto; `null` = «Sin …».
 */
export interface FilaTablaTorreCliente {
  clave: string | null; etiqueta: string;
  creados: CifraTorreCliente; hoy: CifraTorreCliente; aprobados: CifraTorreCliente;
}
export interface FilaOrganismoTorreCliente extends FilaTablaTorreCliente {
  /** Rechazados de los creados / creados (`rechazados_de_creados` + corte `organismo`). */
  pctRechazo: number | null;
  rechazados: CifraTorreCliente;
  /** Mediana de días de creación a aprobación sobre los aprobados del periodo con ese corte. */
  medianaDiasRespuesta: number | null;
}
/** `otros`: las filas que no caben en el top (sin detalle propio: sus cifras llevan `detalle: null`). */
export interface TablaTorreCliente<F = FilaTablaTorreCliente> { filas: F[]; otros: F | null; total: F }

export interface SoatTorreCliente {
  pagados: CifraTorreCliente;
  vigencia: { vigente: CifraTorreCliente; sinRegistro: CifraTorreCliente; noVerificado: CifraTorreCliente };
  porVencer: CifraTorreCliente;
  /** `semana` = lunes de la semana `YYYY-MM-DD`; el web formatea la etiqueta. */
  porVencerPorSemana: { semana: string; n: CifraTorreCliente }[];
}
export interface ImpuestosTorreCliente {
  porEstado: { estado: string; etiqueta: string; n: CifraTorreCliente }[];
  novedades: { diferenciaValor: CifraTorreCliente; direccion: CifraTorreCliente };
}
/** `conSoporte + sinSoporte = pagados` (los tres sobre los pagados del periodo, UX R3). */
export interface DerechosTorreCliente { pagados: CifraTorreCliente; conSoporte: CifraTorreCliente; sinSoporte: CifraTorreCliente }

export interface BloquesTorreCliente {
  alertas: BloqueTorreCliente<AlertaTorreCliente[]>;
  indicadores: BloqueTorreCliente<IndicadoresTorreCliente>;
  tendencia: BloqueTorreCliente<TendenciaTorreCliente>;
  avance: BloqueTorreCliente<AvanceTorreCliente>;
  antiguedad: BloqueTorreCliente<AntiguedadTorreCliente>;
  porOrganismo: BloqueTorreCliente<TablaTorreCliente<FilaOrganismoTorreCliente>>;
  porGestor: BloqueTorreCliente<TablaTorreCliente>;
  porEstado: BloqueTorreCliente<TablaTorreCliente>;
  porTipo: BloqueTorreCliente<TablaTorreCliente>;
  /** `null` si el cliente no es cabeza de concesión. */
  porCompania: BloqueTorreCliente<TablaTorreCliente> | null;
  /** Una tarjeta por servicio, cada una con su sobre (RN-11). */
  soat: BloqueTorreCliente<SoatTorreCliente>;
  impuestos: BloqueTorreCliente<ImpuestosTorreCliente>;
  derechos: BloqueTorreCliente<DerechosTorreCliente>;
}

export interface ClienteTorreCliente {
  nombre: string;
  esCabeza: boolean;
  /** Nombres de las compañías de la concesión (cabeza incluida); `[]` si no es cabeza. */
  companias: string[];
}

/** Respuesta de `POST /consultar`. Inactiva: solo el nombre, sin cifras (RN-2). Sin datos (RN-10): sin bloques. */
export type RespuestaTorreCliente =
  | { estado: 'inactiva'; cliente: { nombre: string } }
  | { estado: 'sin_datos'; cliente: ClienteTorreCliente; rango: RangoFechasTorreCliente; hoy: string }
  | {
    estado: 'activa'; cliente: ClienteTorreCliente; rango: RangoFechasTorreCliente;
    periodoAnterior: RangoFechasTorreCliente; hoy: string; generadoEn: string; bloques: BloquesTorreCliente;
  };
export type EstadoTorreCliente = RespuestaTorreCliente['estado'];

// ── Detalle ─────────────────────────────────────────────────────────────────────────────────────────────

/** Body de `POST /detalle`. El orden es fijo por origen (UX R2): el body no lleva `orden`. */
export interface DetalleTorreClienteBody extends ConsultaTorreClienteBody, PedidoDetalleTorreCliente {
  /** 1-based. */
  pagina: number;
  tamano: TamanoPaginaTorreCliente;
  /** SOLO body (AGENTS §14). 3–7 [A-Z0-9], por prefijo (mismo validador que `FiltrosDetalleTorre.placa`). */
  placa?: string;
}

/** `con_soporte` llega booleano; el web lo pinta «Sí»/«No». */
export type ValorCeldaTorreCliente = string | number | boolean | null;
/** Una fila del detalle: solo columnas públicas, sin ids internos. */
export type FilaTorreCliente = Partial<Record<ColumnaTorreCliente, ValorCeldaTorreCliente>>;

export interface ResultadoDetalleTorreCliente {
  origen: OrigenTorreCliente;
  corte: CorteTorreCliente | null;
  hoy: boolean;
  /** Copy del catálogo público, con el umbral resuelto. */
  etiqueta: string;
  definicion: string;
  /** = la cifra clicada (mismo fragmento). */
  total: number;
  columnas: { id: ColumnaTorreCliente; etiqueta: string; tipo: TipoColumnaDetalle }[];
  filas: FilaTorreCliente[];
  pagina: number;
  tamano: TamanoPaginaTorreCliente;
  truncado: boolean;
  /** `null` en orígenes de foto. */
  rango: RangoFechasTorreCliente | null;
  generadoEn: string;
}

// ── Errores ─────────────────────────────────────────────────────────────────────────────────────────────

/** 404 de token mal formado, desconocido, regenerado, cliente borrado (y torre inactiva fuera de `/consultar`). */
export const MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE = 'Enlace no válido';
/** 503 cuando falla el lookup o todos los bloques. */
export const MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE = 'La torre no está disponible en este momento. Intente más tarde.';

/** Cuerpo de error de las rutas públicas: 400 (`RANGO_EXCEDIDO`, validación), 404, 422 (tope de filas), 429, 503. */
export interface ErrorTorreClienteDto {
  error: string;
  motivo?: 'no_disponible' | 'RANGO_EXCEDIDO' | 'FILAS_EXCEDIDAS';
}

// ── Excel (B3) ──────────────────────────────────────────────────────────────────────────────────────────

/** Body de `POST /exportar` (libro completo, RN-9): mismo rango y alcance que la pantalla. */
export type ExportarTorreClienteBody = ConsultaTorreClienteBody;
/** Body de `POST /detalle/exportar` (el corte del panel, sin paginar). */
export type ExportarDetalleTorreClienteBody = Omit<DetalleTorreClienteBody, 'pagina' | 'tamano'>;

/** Hojas del libro completo, en orden. «Por compañía» solo si el cliente es cabeza. Nombres ≤ 31 caracteres. */
export const HOJAS_LIBRO_TORRE_CLIENTE = [
  'Alertas', 'Indicadores', 'Por organismo', 'Por gestor', 'Por estado', 'Por tipo', 'Por compañía', 'Tendencia',
  'Avance de los trámites', 'Antigüedad', 'SOAT', 'Impuestos', 'Derechos de tránsito', 'Detalle de trámites',
  'Definiciones',
] as const;
export type HojaLibroTorreCliente = (typeof HOJAS_LIBRO_TORRE_CLIENTE)[number];

/** `torre-cliente-<desde>_<hasta>.xlsx`, SIN el nombre de la compañía (§5.4). */
export const nombreArchivoTorreCliente = (rango: RangoFechasTorreCliente): string =>
  `torre-cliente-${rango.desde}_${rango.hasta}.xlsx`;
