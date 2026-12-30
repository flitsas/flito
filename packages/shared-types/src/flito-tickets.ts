// Tickets de soporte (Épica #15202, ADR-0069) — contrato de la API interna `/api/flito/tickets`.
// Diseño: docs/diseno/epica-15202-soporte-tickets.md. El contrato de los sistemas externos llega en el PR 2.

// ── Funciones ────────────────────────────────────────────────────────────────────────────────────────────────────────
export const FUNCION_TICKETS_VER = 'tickets.consola.ver';
export const FUNCION_TICKETS_CREAR = 'tickets.consola.crear';
export const FUNCION_TICKETS_OPERAR = 'tickets.gestion.operar';
export const FUNCION_TICKETS_RESOLVER = 'tickets.gestion.resolver';
export const FUNCION_TICKETS_CONFIGURAR = 'tickets.configuracion.administrar';

// ── Vocabulario ──────────────────────────────────────────────────────────────────────────────────────────────────────
export const TICKET_ESTADO = ['nuevo', 'en_gestion', 'en_espera', 'resuelto'] as const;
export type TicketEstado = (typeof TICKET_ESTADO)[number];

/** Lo único que ve un sistema o un cliente. «En espera» no se publica. */
export const TICKET_ESTADO_PUBLICO = ['recibido', 'en_gestion', 'resuelto'] as const;
export type TicketEstadoPublico = (typeof TICKET_ESTADO_PUBLICO)[number];

export const TICKET_MOTIVO_ESPERA = ['cliente', 'tercero', 'tecnologia', 'otro'] as const;
export type TicketMotivoEspera = (typeof TICKET_MOTIVO_ESPERA)[number];
/** Los que elige una persona. `cliente` lo pone la pregunta al cliente, que también sabe cuándo termina. */
export const TICKET_MOTIVO_ESPERA_MANUAL = ['tercero', 'tecnologia', 'otro'] as const satisfies readonly TicketMotivoEspera[];
export type TicketMotivoEsperaManual = (typeof TICKET_MOTIVO_ESPERA_MANUAL)[number];

export const TICKET_CANAL = ['api', 'flito', 'consola'] as const;
export type TicketCanal = (typeof TICKET_CANAL)[number];

export const TICKET_EVENTO_TIPO = [
  'creado', 'estado', 'clasificacion', 'asignacion', 'nota_interna', 'respuesta_publica', 'pregunta_cliente', 'resuelto',
  'reabierto', 'adjunto',
] as const;
export type TicketEventoTipo = (typeof TICKET_EVENTO_TIPO)[number];
export type TicketVisibilidad = 'interna' | 'publica';
export type TicketActorTipo = 'usuario' | 'asignable' | 'sistema' | 'cliente' | 'flito';

export const TICKET_MODULO_ESTADO = ['por_revisar', 'aprobado', 'oculto'] as const;
export type TicketModuloEstado = (typeof TICKET_MODULO_ESTADO)[number];

export const TICKET_REFERENCIA_TIPO = ['tramite', 'otro'] as const;
export type TicketReferenciaTipo = (typeof TICKET_REFERENCIA_TIPO)[number];

/** Avisos de la creación: el ticket entró igual. */
export type TicketAviso = 'modulo_no_valido';

/** `sin_tomar`: sin responsable, o con uno inactivo. Es también el orden de la bandeja. */
export const TICKET_BLOQUE = ['sin_tomar', 'en_curso', 'en_espera', 'resuelto'] as const;
export type TicketBloque = (typeof TICKET_BLOQUE)[number];

/** `sin_cuenta` y `sin_acceso` reciben enlace (PR 3). `sin_acceso` = tiene cuenta pero no `tickets.consola.ver`. */
export type TicketAcceso = 'con_acceso' | 'sin_acceso' | 'sin_cuenta';

export type TicketErrorCodigo =
  | 'no_encontrado' | 'ticket_cambio' | 'transicion_no_permitida' | 'ticket_resuelto' | 'clave_reutilizada'
  | 'asignable_inactivo' | 'referencia_invalida' | 'duplicado' | 'cuenta_ya_vinculada' | 'fusion_no_permitida' | 'en_uso'
  | 'datos_de_la_cuenta';

// ── Límites ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export const TICKET_TITULO_MIN = 3;
export const TICKET_TITULO_MAX = 160;
export const TICKET_DETALLE_MIN = 10;
export const TICKET_DETALLE_MAX = 8000;
/** Notas, mensajes al cliente y motivos. */
export const TICKET_TEXTO_MAX = 8000;
export const TICKET_NOMBRE_MODULO_MAX = 80;
export const TICKET_REFERENCIAS_MAX = 10;
export const TICKET_MODULOS_POR_SISTEMA = 200;
export const TICKET_SUBMODULOS_POR_MODULO = 50;
export const TICKET_PAGINA_DEFECTO = 25;
export const TICKET_PAGINA_MAX = 100;
export const TICKET_EVENTOS_DEFECTO = 100;
export const TICKET_EVENTOS_MAX = 200;

// ── Piezas ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface TicketItemDto { id: string; nombre: string }
export interface TicketCatalogoDto { id: string; codigo: string; nombre: string; orden: number; activo: boolean }
export interface TicketSistemaDto { id: string; codigo: string; nombre: string; esCanal: boolean; activo: boolean }
export interface TicketPrioridadDto {
  codigo: string; nombre: string; orden: number; horasAns: number; porDefecto: boolean; activa: boolean;
}
export interface TicketReferenciaDto { tipo: TicketReferenciaTipo; valor: string }
export interface TicketResponsableDto { id: string; nombre: string | null; activo: boolean }

// ── Consola ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface CrearTicketConsolaBody {
  /** La genera la pantalla al abrir el formulario: reintentar no duplica. */
  claveIdempotencia: string;
  sistemaId: string;
  titulo: string;
  detalle: string;
  reportante: { nombre: string; correo: string; telefono?: string };
  /** Por nombre, como llegan de los sistemas: si no existe se registra «por revisar». `submodulo` exige `modulo`. */
  modulo?: string;
  submodulo?: string;
  tipoId?: string;
  /** Ausente = la de la regla de sistema y módulo. */
  areaId?: string;
  /** Ausente = la prioridad por defecto. */
  prioridad?: string;
  asignableId?: string;
  companiaId?: number;
  referencias?: TicketReferenciaDto[];
}
export interface TicketCreadoDto {
  id: string; numero: number; estado: TicketEstado; creadoEn: string; repetido: boolean; avisos: TicketAviso[];
}

export interface BuscarTicketsBody {
  /** Número exacto, o parte del título, de la persona o de una referencia. */
  texto?: string;
  /** Ausente = todos menos `resuelto`. */
  estados?: TicketEstado[];
  responsable?: 'sin_asignar' | 'mios' | { asignableId: string };
  sistemaIds?: string[];
  moduloIds?: string[];
  areaIds?: string[];
  tipoIds?: string[];
  prioridades?: string[];
  /** Oculta los resueltos antes de esta fecha. No afecta a los abiertos. */
  resueltosDesde?: string;
  pagina?: number;
  tamano?: number;
}
/** Sin quién reportó: no hace falta para elegir qué atender y son datos personales. */
export interface TicketFilaDto {
  id: string; numero: number; titulo: string | null; estado: TicketEstado; motivoEspera: TicketMotivoEspera | null;
  prioridad: string; bloque: TicketBloque; sistema: TicketItemDto; modulo: TicketItemDto | null; submodulo: TicketItemDto | null;
  tipo: TicketItemDto | null; area: TicketItemDto | null; responsable: TicketResponsableDto | null; version: number;
  creadoEn: string; actualizadoEn: string; resueltoEn: string | null;
}
export interface TicketsPaginaDto {
  filas: TicketFilaDto[]; total: number; pagina: number; tamano: number;
  /** Con los mismos filtros, sin el de estado. */
  conteos: Record<TicketEstado, number>;
}

export interface TicketDetalleDto extends TicketFilaDto {
  estadoPublico: TicketEstadoPublico;
  detalle: string | null;
  reportante: { nombre: string | null; correo: string | null; telefono: string | null };
  origen: TicketItemDto; canal: TicketCanal; compania: { id: number; nombre: string } | null;
  moduloRecibido: string | null; submoduloRecibido: string | null; referencias: TicketReferenciaDto[]; ciclo: number;
  anonimizado: boolean;
}

export interface TicketEventoDto {
  id: string; orden: number; operacionId: string; tipo: TicketEventoTipo; visibilidad: TicketVisibilidad;
  actor: { tipo: TicketActorTipo; nombre: string | null };
  campo: string | null;
  /** `etiqueta`: el nombre actual del catálogo o de la persona; NULL si el código se explica solo. */
  anterior: { valor: string; etiqueta: string | null } | null;
  nuevo: { valor: string; etiqueta: string | null } | null;
  texto: string | null; textoAnonimizado: boolean; creadoEn: string;
}
/** `siguiente`: el `despues` de la próxima página, o NULL si no hay más. */
export interface TicketEventosDto { eventos: TicketEventoDto[]; siguiente: number | null }

// ── Gestión: todas las mutaciones, menos la nota, envían `version` y pueden recibir 409 `ticket_cambio` ──────────────
export interface CambiarEstadoTicketBody { version: number; estado: 'en_gestion' | 'en_espera'; motivoEspera?: TicketMotivoEsperaManual }
/** Solo los campos presentes. `null` = quitar. Cambiar de módulo sin enviar submódulo lo quita. */
export interface ClasificarTicketBody {
  version: number; moduloId?: string | null; submoduloId?: string | null; tipoId?: string | null; areaId?: string | null;
  prioridad?: string; companiaId?: number | null; referencias?: TicketReferenciaDto[];
}
/** `aMi` = tomar. `mensaje`: la instrucción para el responsable; nunca la ve el cliente. */
export type AsignarTicketBody =
  | { version: number; asignableId: string; mensaje?: string }
  | { version: number; aMi: true; mensaje?: string };
export interface NotaTicketBody { nota: string }
export interface ResponderTicketBody { version: number; mensajePublico: string }
/** Dos campos y dos textos: nunca se copia uno en el otro. */
export interface ResolverTicketBody { version: number; mensajePublico: string; notaInterna?: string }
/** El motivo es interno: reabrir no avisa al cliente. */
export interface ReabrirTicketBody { version: number; motivo: string }
export interface TicketMutadoDto {
  id: string; numero: number; estado: TicketEstado; motivoEspera: TicketMotivoEspera | null; asignableId: string | null; version: number;
}

// ── Selectores ───────────────────────────────────────────────────────────────────────────────────────────────────────
export interface TicketOpcionesDto {
  sistemas: TicketSistemaDto[]; tipos: TicketCatalogoDto[]; areas: TicketCatalogoDto[]; prioridades: TicketPrioridadDto[];
}
export interface TicketModuloOpcionDto { id: string; padreId: string | null; nombre: string }
export interface TicketAsignableOpcionDto {
  id: string; nombre: string | null; sector: string | null; acceso: TicketAcceso; abiertos: number;
}

// ── Configuración ────────────────────────────────────────────────────────────────────────────────────────────────────
export interface CrearCatalogoTicketBody { nombre: string }
export interface EditarCatalogoTicketBody { nombre?: string; orden?: number; activo?: boolean }
export interface EditarPrioridadTicketBody { nombre?: string; horasAns?: number; porDefecto?: true; activa?: boolean }
export interface TicketModuloDto {
  id: string; sistemaId: string; padreId: string | null; nombre: string; estado: TicketModuloEstado; tickets: number;
}
export interface TicketModulosPaginaDto { filas: TicketModuloDto[]; total: number; pagina: number; tamano: number }
export interface EditarModuloTicketBody { nombre?: string; estado?: TicketModuloEstado }
export interface FusionarModuloTicketBody { destinoId: string }
export interface TicketReglaAreaDto { id: string; sistemaId: string; modulo: TicketItemDto | null; area: TicketItemDto }
export interface FijarReglaAreaBody { sistemaId: string; moduloId: string | null; areaId: string }

export interface TicketAsignableDto {
  id: string; nombre: string | null; correo: string | null; sector: string | null; usuarioId: number | null;
  acceso: TicketAcceso; activo: boolean; abiertos: number;
  /** Cuenta con el mismo correo, sin vincular a nadie. Vincular siempre lo confirma una persona. */
  cuentaSugerida: { id: number; nombre: string } | null;
}
export interface TicketAsignablesPaginaDto { filas: TicketAsignableDto[]; total: number; pagina: number; tamano: number }
export interface BuscarAsignablesBody { texto?: string; cuenta?: 'con_cuenta' | 'sin_cuenta'; pagina?: number; tamano?: number }
export type CrearAsignableBody =
  | { usuarioId: number; sector?: string }
  | { nombre: string; correo: string; sector?: string };
export interface EditarAsignableBody { nombre?: string; correo?: string; sector?: string | null; activo?: boolean }
export interface VincularAsignableBody { usuarioId: number }
export interface BuscarCuentasBody { texto: string }
export interface TicketCuentaDto { id: number; nombre: string; correo: string | null }
