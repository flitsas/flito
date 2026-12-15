// FLITO — dominio del módulo de Logística. La unidad de trazabilidad es el DOCUMENTO
// individual (una LT, una placa), no el lote (RN-01). Actas y rutas son agrupaciones sobre él.
//
// Módulo PURO (sin zod ni side-effects): lo consumen API y web, igual que flito-estados.ts.
// Los tonos de color NO van aquí (viven en la capa web); aquí solo estados + labels + reglas.
//
// OJO con el vocabulario (FEATURE_LOGISTICA §9.7): el `entregado` de logística (documento
// físico en manos del cliente) es DISTINTO del EstadoTramiteFlito.ENTREGADO (compuerta
// SOAT+Impuestos). Son enums y tablas separadas y ocurren en momentos distintos.

import type { VigenciaTramite } from './flito-tramite-vigencia.js';
// Solo de tipo (Épica #15021, bloque 5, §6.2): sin ciclo en tiempo de ejecución.
import type { DocumentoRefDto } from './flito-logistica-documentos-catalogo.js';
import type { EventoOrigenTramo, MedioTramo } from './flito-logistica-tramos.js';

/**
 * Estado de un documento físico (LT o placa) a lo largo del ciclo logístico:
 *
 *   Generado ──> Recogido ──> Clasificado ──> En acta ──> Despachado ──> Entregado
 *       │            │                                          │
 *       └────────────┴──> Novedad ──> (se resuelve y retorna)   └──> Devuelto ──> (se reprograma)
 *
 * - Generado:    el organismo lo emitió; aún en el organismo.
 * - Recogido:    el mensajero lo verificó y lo tiene físicamente (actor, hora, ubicación).
 * - Clasificado: asignado automáticamente a su empresa destino (CA-03, sin Excel).
 * - En acta:     incluido en un acta generada, pendiente de despacho.
 * - Despachado:  entregado al mensajero para su ruta; en tránsito.
 * - Entregado:   recibido y firmado por el cliente. Estado TERMINAL.
 * - Novedad:     faltante, dañado o inconsistente. Motivo obligatorio; bloquea el avance (RN-04).
 * - Devuelto:    el receptor no estaba o rechazó. Motivo obligatorio; se reprograma (CA-10).
 * - Lo gestiona el cliente (`gestion_cliente`, Épica #15021, ADR-0062 IH1): in-house. Sale del pendiente con una
 *                exclusión `in_house` viva y `acta_organismo_pendiente = false`; reversible a `generado`.
 */
export const EstadoDocumentoLogistica = {
  GENERADO: 'generado',
  RECOGIDO: 'recogido',
  CLASIFICADO: 'clasificado',
  EN_FLIT: 'en_flit',
  EN_ACTA: 'en_acta',
  DESPACHADO: 'despachado',
  ENTREGADO: 'entregado',
  NOVEDAD: 'novedad',
  DEVUELTO: 'devuelto',
  GESTION_CLIENTE: 'gestion_cliente',
} as const;

export type EstadoDocumentoLogistica = (typeof EstadoDocumentoLogistica)[keyof typeof EstadoDocumentoLogistica];

export const ESTADO_DOCUMENTO_LOGISTICA_LABEL: Record<EstadoDocumentoLogistica, string> = {
  generado: 'Generado',
  recogido: 'Recogido',
  clasificado: 'Clasificado',
  en_flit: 'En FLIT',
  en_acta: 'En acta',
  despachado: 'Despachado',
  entregado: 'Entregado',
  novedad: 'Novedad',
  devuelto: 'Devuelto',
  gestion_cliente: 'Lo gestiona el cliente',
};

/**
 * Épica #15021 (ADR-0062 IH1, diseño §3.2) — las transiciones del documento que introduce la recogida del día. No hay
 * una máquina de estados global del documento (cada servicio comprueba su origen bajo `FOR UPDATE`, §3.12): aquí viven
 * solo las nuevas, para que API y tests las lean de un único sitio. Materializar un documento no es una transición:
 * la fila nace en `generado`.
 *   · `lo_gestiona_el_cliente`: generado → gestion_cliente (exclusión `in_house`; apaga `acta_organismo_pendiente`).
 *   · `volver_a_pendientes`:    gestion_cliente → generado (sin límite de tiempo; enciende `acta_organismo_pendiente`).
 *   · `recepcion_correo`:       generado → en_flit, SOLO por la recepción por correo (bloque 3). Un in-house que llega
 *                               por correo hace gestion_cliente → generado → en_flit en la misma transacción.
 */
export const TRANSICIONES_DOCUMENTO_RECOGIDA = [
  { evento: 'lo_gestiona_el_cliente', desde: 'generado', hacia: 'gestion_cliente' },
  { evento: 'volver_a_pendientes', desde: 'gestion_cliente', hacia: 'generado' },
  { evento: 'recepcion_correo', desde: 'generado', hacia: 'en_flit' },
] as const satisfies ReadonlyArray<{ evento: string; desde: EstadoDocumentoLogistica; hacia: EstadoDocumentoLogistica }>;

export type EventoTransicionRecogida = (typeof TRANSICIONES_DOCUMENTO_RECOGIDA)[number]['evento'];

/** ¿`desde → hacia` es la transición nueva de ese evento? (Puro; el servicio igual comprueba el origen bajo bloqueo.) */
export function transicionRecogidaPermitida(evento: EventoTransicionRecogida, desde: string, hacia: string): boolean {
  return TRANSICIONES_DOCUMENTO_RECOGIDA.some((t) => t.evento === evento && t.desde === desde && t.hacia === hacia);
}

/** Estado terminal del documento: no admite más avance. */
export const ESTADOS_DOCUMENTO_LOGISTICA_TERMINALES: readonly EstadoDocumentoLogistica[] = [
  'entregado',
];

/**
 * Solo un documento CLASIFICADO puede entrar en un acta (CA-04). Novedad y devuelto bloquean
 * el avance hasta resolverse (RN-04/RN-12); generado/recogido aún no están listos.
 */
export function puedeEntrarEnActa(estado: EstadoDocumentoLogistica): boolean {
  return estado === EstadoDocumentoLogistica.CLASIFICADO;
}

/** Estados que bloquean incluir el documento en un acta (para mensajes claros al coordinador). */
export const ESTADOS_LOGISTICA_BLOQUEAN_ACTA: readonly EstadoDocumentoLogistica[] = [
  'novedad', 'devuelto',
];

// ── Estado SIMPLIFICADO (vista de negocio) ───────────────────────────────────
// El ciclo interno tiene más matices (recogido/clasificado/en_acta…), pero la operación y el cliente
// razonan con 8 estados de vocabulario. Este es el que se muestra en la consola, el tracking y la ruta.
// El estado interno del documento sigue siendo el de arriba; aquí solo se COLAPSA para presentar.
//
//   Pendiente de recogida → Registrada → Despachada → Entregada
//        (Con novedad, En FLIT, Lo gestiona el cliente y Sin recogida viven fuera de esa línea de 4 pasos)
//
// - Pendiente de recogida: el trámite está aprobado pero el mensajero aún no escaneó la LT.
// - Registrada:  el mensajero la recogió y quedó clasificada a su trámite. Lista para armar el acta.
// - En FLIT:     el documento está en FLIT. No es un paso que todo trámite cruce.
// - Despachada:  se generó el acta y el mensajero salió a entregarla (ya lleva la firma de Operaciones).
// - Entregada:   el mensajero la entregó y el receptor firmó. Estado TERMINAL.
// - Con novedad: hubo una novedad (o devolución) en cualquier punto del ciclo.
// - Lo gestiona el cliente (Épica #15021, ADR-0062 IH1): in-house; estado propio, fuera del pendiente. Reversible.
// - Sin recogida (Épica #15021, §3.3): la LT sigue en `generado` (o no existe), pero el trámite no entra a la recogida
//   (`tramiteEnLogisticaSql`): cierre histórico, aprobado antes de encender la logística [P-C] o trámite anulado. Necesita
//   el trámite, así que lo decide la consulta de la consola y no `simplificarEstadoLogistica`.
export const EstadoLogisticaSimple = {
  PENDIENTE: 'pendiente',
  REGISTRADA: 'registrada',
  EN_FLIT: 'en_flit',
  DESPACHADA: 'despachada',
  ENTREGADA: 'entregada',
  NOVEDAD: 'novedad',
  GESTION_CLIENTE: 'gestion_cliente',
  SIN_RECOGIDA: 'sin_recogida',
} as const;

export type EstadoLogisticaSimple = (typeof EstadoLogisticaSimple)[keyof typeof EstadoLogisticaSimple];

export const ESTADO_LOGISTICA_SIMPLE_LABEL: Record<EstadoLogisticaSimple, string> = {
  pendiente: 'Pendiente de recogida',
  registrada: 'Registrada',
  en_flit: 'En FLIT',
  despachada: 'Despachada',
  entregada: 'Entregada',
  novedad: 'Con novedad',
  gestion_cliente: 'Lo gestiona el cliente',
  sin_recogida: 'Sin recogida',
};

/**
 * Épica #15021 (P-B, migración 0361): etiqueta del trámite viejo que la depuración sacó del pendiente sin recoger su LT.
 * La consola la pone en `estadoLabel` de esas filas (estado simple `sin_recogida`); la web la importa de aquí.
 */
export const ETIQUETA_CIERRE_HISTORICO = 'Cerrado sin recogida (depuración)';

/** Pasos lineales del tracking (la novedad NO va en la línea: es un desvío lateral). */
export const ESTADOS_LOGISTICA_SIMPLE_ORDEN: readonly EstadoLogisticaSimple[] = [
  'pendiente', 'registrada', 'despachada', 'entregada',
];

/**
 * Colapsa el estado INTERNO del documento (o null = LT aún no escaneada) al vocabulario de 8 estados.
 * `generado` y ausencia de documento = «Pendiente de recogida»; `recogido`/`clasificado`/`en_acta` =
 * «Registrada»; `en_flit` se conserva como «En FLIT» (no se colapsa en Registrada); `despachado` =
 * «Despachada»; `entregado` = «Entregada»; `novedad`/`devuelto` = «Con novedad»; `gestion_cliente` se conserva
 * como «Lo gestiona el cliente» (Épica #15021): NO es pendiente. «Sin recogida» nunca sale de aquí: necesita el
 * trámite, y lo decide la consulta de la consola (`flito-logistica.consulta.ts`) sobre lo que aquí da «pendiente».
 */
export function simplificarEstadoLogistica(interno: string | null | undefined): EstadoLogisticaSimple {
  switch (interno) {
    case 'gestion_cliente':
      return 'gestion_cliente';
    case 'recogido':
    case 'clasificado':
    case 'en_acta':
      return 'registrada';
    case 'en_flit':
      return 'en_flit';
    case 'despachado':
      return 'despachada';
    case 'entregado':
      return 'entregada';
    case 'novedad':
    case 'devuelto':
      return 'novedad';
    case 'generado':
    default:
      return 'pendiente';
  }
}

/** Estado del acta (agrupación por empresa para despacho/entrega). */
export const EstadoActaLogistica = {
  GENERADA: 'generada',
  DESPACHADA: 'despachada',
  ENTREGADA: 'entregada',
  DEVUELTA: 'devuelta',
} as const;

export type EstadoActaLogistica = (typeof EstadoActaLogistica)[keyof typeof EstadoActaLogistica];

export const ESTADO_ACTA_LOGISTICA_LABEL: Record<EstadoActaLogistica, string> = {
  generada: 'Generada',
  despachada: 'Despachada',
  entregada: 'Entregada',
  devuelta: 'Devuelta',
};

/**
 * Tipo de documento físico. LT y placa hoy; `otro` deja espacio a más tipos con el mismo
 * ciclo (FEATURE_LOGISTICA §13.5, pregunta abierta).
 */
export const TipoDocumentoLogistica = {
  LICENCIA_TRANSITO: 'licencia_transito',
  PLACA: 'placa',
  OTRO: 'otro',
} as const;

export type TipoDocumentoLogistica = (typeof TipoDocumentoLogistica)[keyof typeof TipoDocumentoLogistica];

export const TIPO_DOCUMENTO_LOGISTICA_LABEL: Record<TipoDocumentoLogistica, string> = {
  licencia_transito: 'Licencia de tránsito',
  placa: 'Placa',
  otro: 'Otro',
};

/**
 * Tipo de EVENTO de bitácora (la ACCIÓN, no el estado). HU #14117.
 * `tramite_resuelto` se conserva fuera del catálogo AC1.
 */
export const EventoDocumentoLogisticaTipo = {
  RECOGIDA: 'recogida',
  ACTA_ORGANISMO: 'acta_organismo',
  DESTINO_REGISTRADO: 'destino_registrado',
  SALIDA: 'salida',
  ENTREGA: 'entrega',
  ACTA_CLIENTE: 'acta_cliente',
  /** HU #14122: acta del viaje a FLIT (sin cambio de estado; el caller lo pasa siempre). */
  ACTA_FLIT: 'acta_flit',
  /** HU #14122: llegada firmada a FLIT. No se infiere de `en_flit`. */
  LLEGADA: 'llegada',
  DEVOLUCION: 'devolucion',
  ANULACION: 'anulacion',
  NOVEDAD: 'novedad',
  REVERSA: 'reversa',
  TRAMITE_RESUELTO: 'tramite_resuelto',
  // Épica #15021 (ADR-0062, diseño §3.6 y §3.7): eventos de la recogida. Ninguno infiere ni cambia el estado por sí solo.
  /** El documento salió en un envío, en una OT nueva (payload: `recogidaId`, `otId`). */
  ENVIADO_A_OT: 'enviado_a_ot',
  /** Operaciones lo devolvió a pendientes desde una OT `enviada`, suelto o con «Liberar OT» (D2). */
  DEVUELTO_DE_OT: 'devuelto_de_ot',
  /** «Lo gestiona el cliente» o «Llega por correo a FLIT» (payload: `tipo`; el motivo va en `motivo`). */
  EXCLUSION_CREADA: 'exclusion_creada',
  /** «Volver a pendientes»: se revierte la exclusión viva (payload: `tipo`). */
  EXCLUSION_REVERTIDA: 'exclusion_revertida',
  /**
   * Bloque 2 (la ruta del mensajero, delta §5 paso 7): «No estaba» al cerrar la OT, uno por ítem (payload: `recogidaId`,
   * `otId`, `itemId`). Sin cambio de estado: el documento sigue en pendientes. «La recogí» deja `recogida` (con `otId`).
   */
  NO_ESTABA_EN_OT: 'no_estaba_en_ot',
  /**
   * Hitos SINTÉTICOS de la línea de tiempo del trámite (no se guardan como eventos): el cierre de la depuración del
   * histórico («Cerrado sin recogida (depuración)», migración 0361) y su reapertura (`POST …/cierres-historicos/:id/reabrir`).
   */
  CIERRE_HISTORICO: 'cierre_historico',
  CIERRE_HISTORICO_REVERTIDO: 'cierre_historico_revertido',
  /** Épica #15021 (§3.10, N1): el cobro del trámite pasó a otra línea del mismo tramo. Lo emite `trasladarCobro` (devolución, entrega parcial o reversa). */
  COBRO_TRASLADADO: 'cobro_trasladado',
} as const;

export type EventoDocumentoLogisticaTipo =
  (typeof EventoDocumentoLogisticaTipo)[keyof typeof EventoDocumentoLogisticaTipo];

/** Aliases históricos → canónico. `anulado` ↔ `anulacion`. */
export const EVENTO_DOCUMENTO_LOGISTICA_TIPO_ALIAS: Readonly<Record<string, EventoDocumentoLogisticaTipo>> = {
  recogida_organismo: 'recogida',
  despachado: 'salida',
  entregado: 'entrega',
  devuelto: 'devolucion',
  anulado: 'anulacion',
  anulacion: 'anulacion',
  // Nombres del ADR-0030: se guarda el canónico. `en_flit` no es alias (devolver también deja ese estado).
  llegada_flit: 'llegada',
  acta_flit_firmada: 'acta_flit',
};

const EVENTO_DOCUMENTO_LOGISTICA_TIPOS = new Set<string>(Object.values(EventoDocumentoLogisticaTipo));

/** estadoNuevo → tipo cuando el evento viejo no trajo `tipo`. No adivina clasificado/en_flit/generado. */
const TIPO_DESDE_ESTADO_NUEVO: Readonly<Record<string, EventoDocumentoLogisticaTipo>> = {
  recogido: 'recogida',
  novedad: 'novedad',
  despachado: 'salida',
  entregado: 'entrega',
  devuelto: 'devolucion',
  anulado: 'anulacion',
};

/**
 * Tipo efectivo en LECTURA (y auto-fill de escritura): canónico si `tipo` viene (con aliases);
 * si es nulo, se interpreta por `estadoNuevo`. Sin backfill SQL.
 */
export function tipoEventoEfectivo(
  tipo: string | null | undefined,
  estadoNuevo?: string | null,
): EventoDocumentoLogisticaTipo | null {
  if (tipo) {
    const alias = EVENTO_DOCUMENTO_LOGISTICA_TIPO_ALIAS[tipo];
    if (alias) return alias;
    if (EVENTO_DOCUMENTO_LOGISTICA_TIPOS.has(tipo)) return tipo as EventoDocumentoLogisticaTipo;
    return null;
  }
  if (!estadoNuevo) return null;
  return TIPO_DESDE_ESTADO_NUEVO[estadoNuevo] ?? EVENTO_DOCUMENTO_LOGISTICA_TIPO_ALIAS[estadoNuevo] ?? null;
}

/**
 * LT candidata a viaje a cliente (GET /facetas): `clasificado` (origen `organismo`, admite destino
 * cliente o FLIT) o `en_flit` (origen `flit`, solo destino cliente). Placa = identificador del documento; no VIN.
 */
export interface LtClasificadaCerrable {
  documentoId: string;
  /** De dónde sale el viaje: el organismo (clasificada) o las instalaciones de FLIT (`en_flit`). */
  origen: 'organismo' | 'flit';
  placa: string | null;
  numeroLt: string | null;
  idFlit: string | null;
}

/**
 * Compañía con LTs listas para viaje a cliente (HU #14116). `disponibles === lts.length`.
 * `precioEntregaCliente` y `precioEntregaFlit` null = sin tarifa (nunca pintar $0); `0` es un precio configurado.
 * Sin `vigenciaId` en el DTO.
 */
export interface CompaniaCerrableLogistica {
  companiaId: number;
  nombre: string | null;
  disponibles: number;
  /** Ausente al proveedor (ADR-0039 §7.2): la web no puede pintar una cifra que no llega. */
  precioEntregaCliente?: number | null;
  /** Tarifa de entrega en instalaciones FLIT (HU #14123). Misma `ahora` que el precio a cliente. Ausente al proveedor. */
  precioEntregaFlit?: number | null;
  /** Solo al proveedor (HU #14351, R2): a qué destinos puede registrar el viaje, sin revelar el precio. */
  destinos?: DestinosViajeLogistica;
  lts: LtClasificadaCerrable[];
}

/** A qué destinos hay tarifa para esta compañía. Lo que recibe el proveedor en vez de los precios (HU #14351, R2). */
export interface DestinosViajeLogistica {
  cliente: boolean;
  flit: boolean;
}

/**
 * Fila de la consola: `GET /` y `POST /buscar`. `propietario` no le llega al proveedor en las listas (decisión H2 de
 * HU #14351); lo ve en el Detalle. `actaId` null también si el acta es anterior al corte y lee el proveedor (R5).
 */
export interface TramiteFilaLogistica {
  tramiteId: string;
  idFlit: string;
  /**
   * Épica #14707 (D8): trámite anulado/abortado/revocado = no existe en FLITO. Su LT ya movida sigue como histórico
   * (con chip, sin acciones); sin LT no sale en la consola.
   */
  vigenciaTramite: VigenciaTramite;
  placa: string | null;
  vin: string | null;
  propietario?: string | null;
  companiaId: number | null;
  companiaNombre: string | null;
  companiaNit: string | null;
  organismoCodigo: string | null;
  organismoNombre: string | null;
  docId: string | null;
  estado: string;
  estadoLabel: string;
  estadoSimple: EstadoLogisticaSimple;
  estadoSimpleLabel: string;
  numeroLicencia: string | null;
  numeroLt: string | null;
  actaId: string | null;
  motivo: string | null;
  actualizadoEn: string | null;
}

/** Respuesta de `GET /` y `POST /buscar`. */
export interface ListadoTramitesLogistica {
  items: TramiteFilaLogistica[];
  total: number;
  page: number;
  pageSize: number;
}

/** Cuerpo de `POST /buscar` (`.strict()`, HU #14351, R3). Placa, VIN y NIT no viajan en la URL (AGENTS §14). */
export interface BuscarLogisticaCuerpo {
  buscar?: string;
  estados?: string[];
  /** NIT de las compañías. */
  empresas?: string[];
  page?: number;
  pageSize?: number;
}

/**
 * Fila de `GET /actas`. HU #14109: `companiaId` es null solo en el acta de organismo (multi-compañía).
 * `proveedorLogisticaId` (HU #14350): dueño del acta, null = sin dueño. Ausente al proveedor, que solo lee las suyas.
 */
export interface ActaFilaLogistica {
  id: string;
  companiaId: number | null;
  companiaNombre: string | null;
  estado: string;
  estadoLabel: string;
  mensajeroId: number | null;
  mensajeroNombre: string | null;
  documentos: number;
  receptorNombre: string | null;
  entregadoEn: string | null;
  creadoEn: string;
  /** Destino del acta (`flito_logistica_actas.punto`). HU #14123. */
  punto: 'organismo' | 'flit' | 'cliente';
  /** Viaje que originó el acta. Null en actas anteriores al viaje. No se omite. */
  trasladoId: string | null;
  proveedorLogisticaId?: string | null;
  /**
   * Épica #15021, N2 (G11, P11, D9): el tramo del acta, que completa el handler de `GET /actas`. Opcional en el tipo
   * (el listado de S1 compila sin él) y siempre presente en la respuesta: `null` = acta sin traslado o viaje viejo.
   * El mensajero programado es el `mensajeroId` / `mensajeroNombre` del acta `generada`: no se duplica aquí.
   */
  tramo?: TramoDeActaDto | null;
}

/** Épica #15021, N2 (G11): el tramo de una fila de «Actas». Aquí, y no en tramos, para no ciclar con el estado. */
export interface TramoDeActaDto {
  origen: 'organismo' | 'flit';
  medio: MedioTramo;
  estado: EstadoTrasladoLogistica;
  eventoOrigen: EventoOrigenTramo;
  /** ISO 8601: el registro del tramo, solo si `eventoOrigen = 'entrega_programada'`. */
  programadaEn: string | null;
  /** La dirección del acta; `null` = «Sin dirección». */
  direccionEntrega: string | null;
  /** Épica #15055: el municipio de la copia del acta (`direccion_municipio`); `null` = sin municipio. */
  direccionMunicipio: string | null;
  transportadora: string | null;
  guia: string | null;
}

/**
 * Elemento de `GET /actas/:id/mensajeros` (HU #14353, R1). `grupo` y `proveedorNombre` solo llegan a Operaciones;
 * `proveedorNombre`, solo con `grupo: 'proveedor'`. El proveedor recibe únicamente `id` y `nombre`.
 */
export interface MensajeroDeActa {
  id: number;
  nombre: string;
  grupo?: 'flito' | 'proveedor';
  proveedorNombre?: string;
}

/**
 * Épica #15021, bloque 5 (delta §6.2): qué cuenta un hito de la línea de tiempo. La web arma el texto del §8.2 de la
 * spec con la clase y el `contexto`; un hito sin `clase` (mock E2E viejo) se pinta como `otro`.
 */
export const CLASES_HITO_LINEA = ['entrada', 'envio_ot', 'devuelto_de_ot', 'no_estaba', 'exclusion', 'exclusion_revertida',
  'recogida', 'lote', 'no_llego', 'tramo', 'recepcion', 'entrega', 'cierre_historico', 'cierre_historico_revertido',
  'agregado_a_cuenta', 'quitado_de_cuenta', 'otro'] as const;
export type ClaseHitoLinea = (typeof CLASES_HITO_LINEA)[number];

/**
 * Lo que el texto del §8.2 de la spec necesita. Usuarios de FLIT o del proveedor, organismos y compañías: nunca el
 * titular. Cada clave es opcional: solo viaja la que aplica a la clase del hito.
 */
export interface ContextoHitoDto {
  organismoNombre?: string | null;
  recogidaNumero?: number | null;
  recogidaEnviadaEn?: string | null;
  /** `null` si es de otro proveedor (ADR-0039 §7.2, `ajenoAlProveedor`). */
  mensajeroNombre?: string | null;
  /** `null` para el usuario de un proveedor. */
  proveedorNombre?: string | null;
  companiaNombre?: string | null;
  exclusion?: 'in_house' | 'por_correo' | null;
  medio?: MedioTramo | null;
  transportadora?: string | null;
  guia?: string | null;
  /** La web lo rotula como hoy en las actas. */
  actaId?: string | null;
}

/** Hito de la línea de tiempo (HU #14124). Sin payload, ubicación ni firmas. */
export interface HitoLineaTiempoLogistica {
  id: string;
  tipo: EventoDocumentoLogisticaTipo | null;
  fecha: string; // created_at ISO
  actorNombre: string | null; // users.name; null si el usuario ya no está
  destino: string | null; // columna destino, tal cual; no se deduce del estado
  motivo: string | null;
  estadoNuevo: string;
  /** Épica #15021, bloque 5 (§6.2). Obligatorio: el API es el único que produce el tipo. */
  clase: ClaseHitoLinea;
  /** Chip del hito: los documentos del hito, con su nombre del catálogo (los hitos de varios documentos se fusionan). */
  documentos: DocumentoRefDto[];
  contexto: ContextoHitoDto;
}

export interface LineaTiempoLogistica {
  documentoId: string | null;
  tramiteId: string | null;
  hitos: HitoLineaTiempoLogistica[];
}

/**
 * Estado de un viaje (`flito_logistica_traslados.estado`). HU #14125.
 * Etiquetas: Registrado, En ruta, Entregado, Devuelto, Anulado.
 */
export type EstadoTrasladoLogistica = 'registrado' | 'en_ruta' | 'entregado' | 'devuelto' | 'anulado';

export const ESTADO_TRASLADO_LOGISTICA_LABEL: Record<EstadoTrasladoLogistica, string> = {
  registrado: 'Registrado',
  en_ruta: 'En ruta',
  entregado: 'Entregado',
  devuelto: 'Devuelto',
  anulado: 'Anulado',
};

/** Destino del viaje. Etiquetas: cliente → Cliente, flit → FLIT. */
export type DestinoTrasladoLogistica = 'flit' | 'cliente';

export const DESTINO_TRASLADO_LOGISTICA_LABEL: Record<DestinoTrasladoLogistica, string> = {
  cliente: 'Cliente',
  flit: 'FLIT',
};

/** Fila de la pestaña Entregas. Sin mensajero, precio, placa, cédula, dirección, firma, payload, origen, NIT ni legado. */
export interface FilaEntregaLogistica {
  id: string;
  companiaId: number;
  companiaNombre: string | null;
  destino: DestinoTrasladoLogistica;
  estado: EstadoTrasladoLogistica;
  cantidadLt: number;
  registradoEn: string; // ISO
}

/** Compañía con al menos un traslado. Sin NIT. */
export interface CompaniaConViajeLogistica {
  companiaId: number;
  nombre: string | null;
}

export interface ListadoEntregasLogistica {
  viajes: FilaEntregaLogistica[];
  companias: CompaniaConViajeLogistica[];
  truncado: boolean;
}

/** HU #14348 (ADR-0039 §8.3): el único mensaje de una licencia que no se puede gestionar. La web lo pinta sin variantes, también ante `{encontrado:false}`. */
export const MENSAJE_LT_NO_ENCONTRADA = 'No se encontró un trámite para esta licencia';
