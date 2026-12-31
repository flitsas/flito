// FLITO avisos por usuario (Épica #14707, ADR-0049 §7, diseño §3.3). Módulo PURO: lo consumen API y web.
//
// `solicitud_retirada` — se descartó un SOAT o un impuesto que el usuario había SOLICITADO porque su trámite murió en
// FLIT (D6; decisión cerrada 7: solo a quien envió la solicitud). El aviso guarda solo referencias: la placa y el
// radicado se resuelven con JOIN al leer (Ley 1581).
//
// Épica #15021 (ADR-0062 (f) W1 e (i) AV1; diseño §5.5, §7.5 y §11): avisos de LOGÍSTICA (OT asignada o cerrada,
// novedad, llegada a FLIT, entrega programada o anulada, entregado y alertas), con web push al mensajero y una bitácora
// personal de 90 días. También solo referencias (`refTipo` + `refId`, organismo, compañía, cantidad): los nombres del
// organismo y de la compañía se resuelven con JOIN al leer; ninguno lleva datos del titular.
//
// Épica #15202 (§8.4): avisos de TICKETS de soporte. Solo el número, que se resuelve con JOIN al leer: ni el título ni quién reportó.
//
// `AvisoUsuarioDto` es una UNIÓN discriminada por `tipo`. Las claves comunes están en todas las variantes (con `null` donde no
// aplica; `numero` solo está en la de tickets), así que quien lea `concepto`, `motivo`, `idFlit` o `placa` sin estrechar
// sigue compilando, y quien estreche por `tipo` obtiene los tipos exactos.
//
// API (`/api/flito/avisos`, `authMiddleware`, sin función ni `requireRole`, solo los del usuario del token; las
// rutas están en `RUTAS_TRANSVERSALES`):
//   GET  /?tipo=<TipoAvisoUsuario>
//                         → `AvisosUsuarioRespuesta` con los NO vistos (máx. `MAX_AVISOS_USUARIO`, del más reciente al
//                           más antiguo) y el conteo total de no vistos. [R6] `tipo` es opcional: un enum de
//                           `TIPOS_AVISO_USUARIO`, sin PII; con él, la lista y el total son de ese tipo. 400 si es
//                           desconocido o viene repetido. Nada de placa ni datos personales en la URL.
//   GET  /conteo          → [X1] `ConteoAvisosRespuesta` (`{ noVistos }`): lo que sondea la campana. Sin lista, sin
//                           `pii_access_log` y sin limitador; la lista (`GET /`) solo se pide al abrir el panel.
//   POST /visto           → body `MarcarAvisosVistosBody` con la lista EXACTA de ids mostrados (no «todos»: un retiro
//                           que llegó después de pintar el aviso no se oculta). Idempotente; ids ajenos o inexistentes
//                           se ignoran sin pistas. 200 `MarcarAvisosVistosRespuesta`.
//   GET  /historial?antes=<uuid>
//                         → `HistorialAvisosRespuesta`: vistos y no vistos de los últimos `DIAS_HISTORIAL_AVISOS`
//                           días, `MAX_AVISOS_HISTORIAL` por página. `antes` es el cursor opaco que devolvió la página
//                           anterior en `siguiente` (`null` = no hay más). 400 si no es un uuid.
//   GET  /push/clave-publica          → `ClavePublicaPushRespuesta` (`clave: null` = push apagado en el ambiente).
//   POST /push/suscripciones          → body `SuscripcionPushCuerpo` → 201 `SuscripcionPushRespuesta`. 400 si el
//                                       `endpoint` no es https o su host no es de un servicio de push (anti-SSRF).
//   POST /push/suscripciones/baja     → body `BajaPushCuerpo` → 200 `BajaPushRespuesta`. Solo las propias; el
//                                       endpoint va en el body, nunca en el path. Igual respuesta si no existía.
import type { MotivoDescarte } from './flito-tramite-vigencia.js';

/**
 * Épica #15021: los tipos de logística (diseño §5.5). `entrega_anulada` (N2, `[DECIDIDO-EQUIPO P13]`): se anuló una
 * entrega programada desde FLIT antes del despacho; le llega al mensajero del acta (campana + push). Mismo CHECK
 * `flito_avisos_usuario_tipo_chk` (0368).
 */
export const TIPOS_AVISO_LOGISTICA = [
  'ot_asignada', 'ot_cerrada', 'novedad_recogida', 'llegada_flit', 'entrega_programada', 'entregado',
  'alerta_sin_recoger', 'alerta_ot_abierta', 'alerta_en_flit', 'entrega_anulada',
] as const;
export type TipoAvisoLogistica = (typeof TIPOS_AVISO_LOGISTICA)[number];

/** Épica #15202. `ticket_vencido` e `incidente_detectado` se emiten desde el PR 6. Mismo CHECK (0401). */
export const TIPOS_AVISO_TICKET = [
  'ticket_asignado', 'ticket_cambio', 'ticket_respuesta', 'ticket_vencido', 'tickets_nuevos', 'incidente_detectado',
] as const;
export type TipoAvisoTicket = (typeof TIPOS_AVISO_TICKET)[number];

export const TIPOS_AVISO_USUARIO = ['solicitud_retirada', ...TIPOS_AVISO_LOGISTICA, ...TIPOS_AVISO_TICKET] as const;
export type TipoAvisoUsuario = (typeof TIPOS_AVISO_USUARIO)[number];

export const CONCEPTOS_AVISO_USUARIO = ['soat', 'impuesto'] as const;
export type ConceptoAvisoUsuario = (typeof CONCEPTOS_AVISO_USUARIO)[number];

/** Qué objeto referencia `refId` en un aviso de logística (sin FK: el tipo decide la tabla). */
export const REFS_AVISO_LOGISTICA = ['recogida', 'recogida_ot', 'traslado', 'novedad'] as const;
export type RefTipoAviso = (typeof REFS_AVISO_LOGISTICA)[number];

/** Estado del web push de un aviso (la fila del aviso es la cola del push, ADR-0062 (i) AV1). */
export const ESTADOS_PUSH_AVISO = ['no_aplica', 'pendiente', 'enviado', 'sin_suscripcion', 'fallido'] as const;
export type EstadoPushAviso = (typeof ESTADOS_PUSH_AVISO)[number];

/** Plataforma gruesa de una suscripción (no se guarda el user agent completo). */
export const PLATAFORMAS_PUSH = ['ios_pwa', 'android', 'escritorio', 'otro'] as const;
export type PlataformaPush = (typeof PLATAFORMAS_PUSH)[number];

/** Tope de avisos por respuesta (el conteo `noVistos` es el total real). */
export const MAX_AVISOS_USUARIO = 50;
/** Tope de ids por llamada a «marcar visto». */
export const MAX_IDS_AVISOS_VISTOS = 200;
/** Bitácora personal: avisos por página y ventana en días (vistos y no vistos). */
export const MAX_AVISOS_HISTORIAL = 50;
export const DIAS_HISTORIAL_AVISOS = 90;
/**
 * Largo máximo aceptado de un `endpoint` de push, medido sobre su forma canónica (`new URL(endpoint).href`, ASCII):
 * cabe holgado en el índice único (límite de 2704 bytes del btree).
 */
export const MAX_LARGO_ENDPOINT_PUSH = 2048;

/** Épica #15021, bloque 5 (D-B5-1): las etapas de la consola viven en la URL. Fuente única para la web y los avisos. */
export const RUTA_CONSOLA_LOGISTICA = '/flito/logistica';
/** [P-B5-6] Etapas de la consola, en orden. La web arma su mapa de etapas como `Record<EtapaLogistica, …>`. */
export const ETAPAS_LOGISTICA = ['hoy', 'en-camino', 'en-flit', 'entregas', 'historial', 'cuenta'] as const;
export type EtapaLogistica = (typeof ETAPAS_LOGISTICA)[number];
/** [X3] «Entregas» con «Cerradas · últimos 30 días» elegido: en la URL no puede ir un filtro, así que es sub-ruta. */
export const RUTA_ENTREGAS_CERRADAS = '/flito/logistica/entregas/cerradas';
export type RutaAvisoLogistica = '/flito/ruta' | `/flito/logistica/${EtapaLogistica}` | typeof RUTA_ENTREGAS_CERRADAS;

/**
 * [P-B5-6] Ruta interna de la SPA que abre cada aviso de logística: la usan la notificación push (payload `ruta`) y la
 * campana. El mensajero va a «Mi ruta»; el resto, a la etapa de la consola. Se aplica al leer, así que los avisos
 * creados antes también llevan a su etapa. `solicitud_retirada` no está: el push nunca la lleva y la campana la
 * traduce por `concepto`.
 */
export const RUTA_AVISO_LOGISTICA: Readonly<Record<TipoAvisoLogistica, RutaAvisoLogistica>> = {
  ot_asignada: '/flito/ruta',
  entrega_programada: '/flito/ruta',
  entrega_anulada: '/flito/ruta',
  ot_cerrada: '/flito/logistica/en-camino',
  novedad_recogida: '/flito/logistica/hoy',
  llegada_flit: '/flito/logistica/en-flit',
  entregado: RUTA_ENTREGAS_CERRADAS,
  alerta_sin_recoger: '/flito/logistica/hoy',
  alerta_ot_abierta: '/flito/logistica/hoy',
  alerta_en_flit: '/flito/logistica/en-flit',
};

/** [X1] `GET /api/flito/avisos/conteo`: lo que sondea la campana (sin lista, sin PII, sin `pii_access_log`). */
export interface ConteoAvisosRespuesta { noVistos: number }

interface AvisoUsuarioComunDto {
  /** Id opaco (uuid) del aviso. */
  id: string;
  /** ISO 8601. */
  creadoEn: string;
  vistoEn: string | null;
}

/** Variante histórica (Épica #14707): las claves de logística van en `null`. */
export interface AvisoSolicitudRetiradaDto extends AvisoUsuarioComunDto {
  tipo: 'solicitud_retirada';
  concepto: ConceptoAvisoUsuario;
  motivo: MotivoDescarte;
  /** Radicado FLIT del trámite (JOIN a `flito_tramites`). */
  idFlit: string | null;
  /** Placa del vehículo (JOIN al leer; no se persiste en el aviso). */
  placa: string | null;
  refTipo: null;
  refId: null;
  organismoNombre: null;
  companiaNombre: null;
  cantidad: null;
}

/** Épica #15021: aviso de logística. Sin datos del titular: las claves de la solicitud retirada van en `null`. */
export interface AvisoLogisticaDto extends AvisoUsuarioComunDto {
  tipo: TipoAvisoLogistica;
  concepto: null;
  motivo: null;
  idFlit: null;
  placa: null;
  refTipo: RefTipoAviso | null;
  /** Id opaco del objeto referenciado (OT, recogida, traslado o novedad). */
  refId: string | null;
  /** Alias del organismo de tránsito (JOIN al leer). */
  organismoNombre: string | null;
  /** Nombre de la compañía (JOIN al leer). */
  companiaNombre: string | null;
  /** Documentos, OT o lo que cuente el evento. */
  cantidad: number | null;
}

/** Épica #15202: aviso de tickets. */
export interface AvisoTicketDto extends AvisoUsuarioComunDto {
  tipo: TipoAvisoTicket;
  concepto: null;
  motivo: null;
  idFlit: null;
  placa: null;
  /** `null` en `tickets_nuevos` cuando son varios. */
  refTipo: 'ticket' | 'incidente' | null;
  refId: string | null;
  /** El número del ticket (JOIN al leer). */
  numero: number | null;
  organismoNombre: null;
  companiaNombre: null;
  /** Cuántos llegaron, en `tickets_nuevos`. */
  cantidad: number | null;
}

export type AvisoUsuarioDto = AvisoSolicitudRetiradaDto | AvisoLogisticaDto | AvisoTicketDto;

export interface AvisosUsuarioRespuesta {
  avisos: AvisoUsuarioDto[];
  noVistos: number;
}

export interface MarcarAvisosVistosBody {
  ids: string[];
}

export interface MarcarAvisosVistosRespuesta {
  /** Avisos propios que pasaron de no visto a visto en esta llamada (los ya vistos y los ajenos no cuentan). */
  marcados: number;
}

/** Bitácora personal: una página y el cursor de la siguiente (`null` = no hay más). */
export interface HistorialAvisosRespuesta {
  avisos: AvisoUsuarioDto[];
  siguiente: string | null;
}

/** `null` = el ambiente no tiene claves VAPID: el push está apagado (la campana sigue igual). */
export interface ClavePublicaPushRespuesta {
  clave: string | null;
}

/** Lo que entrega `PushSubscription.toJSON()` del navegador, más una plataforma gruesa opcional. */
export interface SuscripcionPushCuerpo {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  plataforma?: PlataformaPush;
  /** Lo trae `PushSubscription.toJSON()`: se acepta y se ignora. */
  expirationTime?: number | null;
}

export interface SuscripcionPushRespuesta {
  ok: true;
}

export interface BajaPushCuerpo {
  endpoint: string;
}

export interface BajaPushRespuesta {
  ok: true;
}

/**
 * Lo que viaja cifrado en la notificación push (ADR-0062 (f) W1). Se lee con el celular bloqueado: lleva SOLO el
 * tipo, la cantidad, el alias del organismo (o `null`) y la ruta interna. Nunca la compañía (con un cliente persona
 * natural, su nombre es el de una persona), placa, nombres de personas ni direcciones. `tag`: uno por OBJETO
 * referenciado (`logistica-<ref_id>`; un aviso sin referencia, `aviso-<id>`): el sistema operativo colapsa un
 * duplicado (la entrega es «al menos una vez») y un aviso nuevo del mismo objeto reemplaza al anterior (la
 * anulación de una entrega pisa a su programación).
 */
export interface PayloadPushAviso {
  tipo: TipoAvisoLogistica;
  cantidad: number | null;
  /** Alias del organismo o `null` (el service worker pinta un texto genérico); nunca la compañía ni personas. */
  nombre: string | null;
  ruta: string;
  tag: string;
}
