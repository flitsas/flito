// Tickets de soporte (Épica #15202, ADR-0069) — contrato de la API interna `/api/flito/tickets`.
// Diseño: docs/diseno/epica-15202-soporte-tickets.md. El contrato de los sistemas externos está en `flito-tickets-api.ts`.
import type { TicketAlcance } from './flito-tickets-api.js';

// ── Funciones ────────────────────────────────────────────────────────────────────────────────────────────────────────
export const FUNCION_TICKETS_VER = 'tickets.consola.ver';
export const FUNCION_TICKETS_CREAR = 'tickets.consola.crear';
export const FUNCION_TICKETS_OPERAR = 'tickets.gestion.operar';
export const FUNCION_TICKETS_RESOLVER = 'tickets.gestion.resolver';
export const FUNCION_TICKETS_CONFIGURAR = 'tickets.configuracion.administrar';
/** Exclusiva del Administrador. */
export const FUNCION_TICKETS_CREDENCIALES = 'tickets.credenciales.administrar';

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
export type TicketAviso = 'modulo_no_valido' | 'tipo_desconocido';

/** `sin_tomar`: sin responsable, o con uno inactivo. Es también el orden de la bandeja. */
export const TICKET_BLOQUE = ['sin_tomar', 'en_curso', 'en_espera', 'resuelto'] as const;
export type TicketBloque = (typeof TICKET_BLOQUE)[number];

/** `sin_cuenta` y `sin_acceso` reciben enlace. `sin_acceso` = tiene cuenta pero no `tickets.consola.ver`. */
export type TicketAcceso = 'con_acceso' | 'sin_acceso' | 'sin_cuenta';

/** Por qué un correo no va a salir, aunque se pida: no hay dirección, el ambiente no escribe a ese dominio, o falta configurar el envío. */
export type TicketCorreoImpedimento = 'sin_correo' | 'dominio_no_permitido' | 'envio_apagado';
/**
 * Por qué no salió, o por qué sigue esperando. `ya_no_aplica`: el ticket cambió antes de que saliera. `sin_enlace`: lo revocaron.
 * `tope_direccion`: ya se le enviaron muchos «Recibimos su ticket» en una hora. `sin_confirmar`: pudo salir, pero no quedó anotado.
 */
export type TicketCorreoCodigo =
  | TicketCorreoImpedimento | 'tope_direccion' | 'ya_no_aplica' | 'otro_responsable' | 'responsable_inactivo' | 'sin_enlace' | 'sin_texto'
  | 'error_envio' | 'error_interno' | 'sin_confirmar';

export type TicketErrorCodigo =
  | 'no_encontrado' | 'ticket_cambio' | 'transicion_no_permitida' | 'ticket_resuelto' | 'clave_reutilizada'
  | 'asignable_inactivo' | 'referencia_invalida' | 'duplicado' | 'cuenta_ya_vinculada' | 'fusion_no_permitida' | 'en_uso'
  | 'datos_de_la_cuenta' | 'limite_credenciales' | 'ambiente_sin_configurar' | 'sistema_inactivo' | 'adjuntos_completos'
  | 'archivo_no_valido' | 'archivo_muy_grande' | 'subidas_en_curso' | 'sin_responsable' | 'responsable_con_acceso';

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
export const TICKET_ADJUNTOS_MAX = 5;
export const TICKET_ADJUNTO_MAX_BYTES = 10 * 1024 * 1024;
export const TICKET_ADJUNTO_MIME = ['image/png', 'image/jpeg', 'application/pdf'] as const;
export type TicketAdjuntoMime = (typeof TICKET_ADJUNTO_MIME)[number];
/** La parte del `multipart/form-data` que lleva el archivo. */
export const TICKET_ADJUNTO_PARTE = 'archivo';
/** Dos, para cambiar la clave de un sistema sin corte. */
export const TICKET_CREDENCIALES_VIGENTES_MAX = 2;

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
  /** Con todos los filtros: suman `total`. */
  bloques: Record<TicketBloque, number>;
  /** Cuándo se creó el más antiguo de `sin_tomar`; NULL si no hay. */
  sinTomarDesde: string | null;
}

/** `origen` dice quién lo envió: `api` y `flito`, quien reporta; `consola`, el equipo. Se descarga por su propia ruta. */
export interface TicketAdjuntoDto {
  id: string; nombre: string | null; mime: TicketAdjuntoMime; bytes: number; origen: TicketCanal | 'asignado' | 'cliente'; creadoEn: string;
}
/** `repetido`: el ticket ya tenía ese mismo archivo. */
export interface TicketAdjuntoCreadoDto { id: string; repetido: boolean }

/** `esperando`: está en la cola, también entre un intento y otro. `no_salio`: ya no se va a intentar. Sin la dirección. */
export interface TicketCorreoDto {
  plantilla: 'creado' | 'avance' | 'resuelto' | 'asignado' | 'cambio' | 'renovacion';
  estado: 'esperando' | 'enviado' | 'no_salio';
  /** NULL si salió, o si espera su turno sin problemas. */
  codigo: TicketCorreoCodigo | null;
  /** Cuándo salió; si no salió, el último intento; si espera, desde cuándo. */
  fecha: string;
}
/** El correo de un mensaje al cliente. `eventoId`: el `id` de ese mensaje en la bitácora. */
export interface TicketCorreoMensajeDto extends TicketCorreoDto { plantilla: 'avance' | 'resuelto'; eventoId: string }
/** `revocado` es también el que dejó de servir porque la persona cambió de correo: en los dos casos hay que reenviarlo. */
export interface TicketEnlaceEstadoDto {
  estado: 'sin_enviar' | 'vigente' | 'vencido' | 'revocado';
  /** Solo con `vigente` y `vencido`. */
  venceEn: string | null;
}

export interface TicketDetalleDto extends TicketFilaDto {
  responsable: (TicketResponsableDto & { acceso: TicketAcceso }) | null;
  /**
   * `cliente` y `responsable`: el último a quien reportó y el último al responsable actual; NULL si no se le ha escrito. `mensajes`: uno por
   * cada mensaje al cliente que pidió correo, del más reciente al más antiguo. El mensaje que no está ahí no se envió por correo.
   */
  correos: { cliente: TicketCorreoDto | null; responsable: TicketCorreoDto | null; mensajes: TicketCorreoMensajeDto[] };
  /** NULL si no hace falta: sin responsable o inactivo, entra con su cuenta, o el ticket está resuelto. */
  enlace: TicketEnlaceEstadoDto | null;
  estadoPublico: TicketEstadoPublico;
  detalle: string | null;
  reportante: { nombre: string | null; correo: string | null; telefono: string | null };
  origen: TicketItemDto; canal: TicketCanal; compania: { id: number; nombre: string } | null;
  moduloRecibido: string | null; submoduloRecibido: string | null; referencias: TicketReferenciaDto[]; ciclo: number;
  adjuntos: TicketAdjuntoDto[];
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
/** `avisarCliente`: enviarle también el mensaje por correo. Ausente = no se envía. */
export interface ResponderTicketBody { version: number; mensajePublico: string; avisarCliente?: boolean }
/** Cómo le llegaría ese mensaje a quien reportó: `avance` con `/respuestas` y `avisarCliente`, `resuelto` con `/resolver`. No envía nada. */
export interface VistaCorreoTicketBody { plantilla: 'avance' | 'resuelto'; mensajePublico: string }
export interface TicketCorreoVistaDto {
  /** NULL si el ticket no tiene correo. */
  para: string | null;
  asunto: string;
  /** El mismo texto que se envía, sin formato. */
  texto: string;
  /** NULL si el correo saldría. Con `envio_apagado` queda esperando; con los otros dos no sale nunca. */
  impedimento: TicketCorreoImpedimento | null;
}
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
export interface BuscarCompaniasTicketBody { texto: string }
export interface TicketCompaniaOpcionDto { id: number; nombre: string }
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

/** `envio`: `apagado` si el ambiente no dice a quién puede escribir; `restringido`, solo a unos dominios. */
export interface TicketCorreoAjustesDto { remitente: string | null; servidorConfigurado: boolean; envio: 'apagado' | 'restringido' | 'abierto' }
/** `null` = quitarlo: deja de salir todo correo de tickets, y lo pendiente espera. */
export interface EditarCorreoAjustesBody { remitente: string | null }

// ── Enlace del asignado sin cuenta: `/api/public/tickets/asignado/*` ─────────────────────────────────────────────────
/** El token va en el cuerpo; solo la carga de un archivo lo lleva en esta cabecera. Nunca en la URL. */
export const TICKET_ENLACE_CABECERA = 'x-ticket-token';
export const TICKET_ENLACE_DIAS = 30;
export const TICKET_ENLACE_RENOVACIONES_MAX = 3;
export interface TicketEnlaceBody { token: string }
export interface ResponderEnlaceBody { token: string; mensaje: string }
/** Va en la consulta de `/adjuntar`: a qué respuesta pertenece el archivo. Uno por respuesta. */
export interface TicketRespuestaEnlaceDto { respuestaId: string }
export interface DescargarAdjuntoEnlaceBody { token: string; adjuntoId: string }
/** Sin id: `repetido` puede referirse a un archivo que el asignado no ve. */
export interface TicketAdjuntoEnlaceDto { repetido: boolean }
/** Todo lo que ve el asignado con su enlace (§9.2). Sin quién reportó, sin notas internas y sin archivos del equipo. */
export interface TicketEnlaceDto {
  numero: number; titulo: string | null; detalle: string | null; estado: TicketEstado; prioridad: string;
  sistema: string; modulo: string | null; submodulo: string | null; creadoEn: string;
  /** Lo que escribió quien le asignó el ticket. */
  instruccion: string | null;
  /** `usted`: el archivo lo envió el asignado; si no, quien reportó. */
  adjuntos: { id: string; nombre: string | null; mime: TicketAdjuntoMime; bytes: number; de: 'usted' | 'quien_reporta'; creadoEn: string }[];
  /** Las del equipo al cliente y las del asignado, en orden. */
  respuestas: { id: string; de: 'usted' | 'equipo'; texto: string | null; creadoEn: string }[];
  venceEn: string;
}
export type TicketEnlaceErrorCodigo =
  | 'enlace_no_valido' | 'enlace_vencido' | 'enlace_vigente' | 'renovaciones_agotadas' | 'respuesta_con_archivo' | 'datos_invalidos'
  | 'limite_superado' | 'no_disponible' | Extract<TicketErrorCodigo,
    'adjuntos_completos' | 'archivo_no_valido' | 'archivo_muy_grande' | 'subidas_en_curso'>;
export interface TicketEnlaceErrorDto { error: string; codigo: TicketEnlaceErrorCodigo; campos?: { campo: string; mensaje: string }[] }

// ── «Pedir soporte»: cualquier persona con sesión ────────────────────────────────────────────────────────────────────
export interface CrearSolicitudSoporteBody {
  claveIdempotencia: string;
  titulo: string;
  detalle: string;
  /** Ausente = el correo de la cuenta. Obligatorio si la cuenta no tiene. */
  correo?: string;
  telefono?: string;
  modulo?: string;
  submodulo?: string;
}
/** `id` solo sirve para adjuntar archivos a esta misma solicitud. */
export interface SolicitudSoporteCreadaDto { id: string; numero: number; repetido: boolean }

// ── Sistemas y credenciales: solo el Administrador ───────────────────────────────────────────────────────────────────
export interface TicketCredencialDto {
  id: string; sistemaId: string; etiqueta: string;
  /** Los últimos cuatro caracteres del secreto. */
  pista: string;
  alcances: TicketAlcance[]; estado: 'vigente' | 'vencida' | 'revocada';
  creadaEn: string; venceEn: string; revocadaEn: string | null; ultimoUsoEn: string | null;
}
export interface TicketSistemaAccesoDto extends TicketSistemaDto {
  limitePorMinuto: number;
  /** Solo canales: los sistemas sobre los que puede reportar. */
  destinoIds: string[];
  credenciales: TicketCredencialDto[];
}
export interface CrearSistemaTicketBody {
  codigo: string; nombre: string; esCanal?: boolean; limitePorMinuto?: number; destinoIds?: string[];
}
/** El código y si es canal no cambian: los tickets ya creados dependen de ellos. */
export interface EditarSistemaTicketBody { nombre?: string; activo?: boolean; limitePorMinuto?: number; destinoIds?: string[] }
/** Sin `venceEn`, vence en 12 meses. */
export interface EmitirCredencialTicketBody { etiqueta: string; alcances: TicketAlcance[]; venceEn?: string }
export interface RotarCredencialTicketBody { venceEn?: string }
/** `secreto` se entrega esta única vez. */
export interface TicketCredencialEmitidaDto { credencial: TicketCredencialDto; secreto: string }
