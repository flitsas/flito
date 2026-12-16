// Épica #14911 (ADR-0061) — Ficha «Cliente 360»: contrato HTTP de `/api/flito/clientes-360` (solo lectura).
// Diseño: docs/diseno/epica-14911-clientes-360-informes.md §2.3–§2.5. La ficha REUTILIZA los tipos de la torre del
// cliente (`BloquesTorreCliente`, `BloqueTorreCliente`, `AlertaTorreCliente`, `RangoTorreClienteBody`,
// `DetalleTorreClienteBody`, `ResultadoDetalleTorreCliente`): ninguno de ellos cambia aquí.
//
// Ley 1581: en el path solo viaja el id opaco `clients.id`; ningún filtro con PII va en el query. La lista llega
// entera (40+ clientes) y el combobox filtra en el navegador: no hay búsqueda por texto en el API.
import type {
  AlertaTorreCliente, BloqueTorreCliente, BloquesTorreCliente, DetalleTorreClienteBody, RangoFechasTorreCliente,
  RangoTorreClienteBody,
} from './flito-torre-cliente-publica.js';

/** `GET /clientes` y `POST /clientes/:clienteId/ficha`. */
export const FUNCION_CLIENTES_360_VER = 'clients.clientes_360.ver';
/** `POST /clientes/:clienteId/detalle` (proyecta placas: registro PII antes de responder). */
export const FUNCION_CLIENTES_360_DETALLE = 'clients.clientes_360.detalle';

/**
 * Salud del cliente = peor severidad de sus 7 alertas (§2.4): alguna `critico` → `rojo`; si no, alguna `atencion` →
 * `naranja`; si no → `verde`. Sin trámite, SOAT, impuesto ni derecho → `sin_datos`; bloque `alertas` en error →
 * `desconocida`. Las dos últimas se pintan en gris (`COLOR_SALUD_CLIENTE_360`), con su motivo distinto en el copy.
 */
export const SALUDES_CLIENTE_360 = ['verde', 'naranja', 'rojo', 'sin_datos', 'desconocida'] as const;
export type SaludCliente360 = (typeof SALUDES_CLIENTE_360)[number];

export type ColorSaludCliente360 = 'verde' | 'naranja' | 'rojo' | 'gris';
/** El punto de color de cada salud: `sin_datos` y `desconocida` comparten el gris (el texto los distingue). */
export const COLOR_SALUD_CLIENTE_360: Readonly<Record<SaludCliente360, ColorSaludCliente360>> = {
  verde: 'verde', naranja: 'naranja', rojo: 'rojo', sin_datos: 'gris', desconocida: 'gris',
};

export interface ClienteRef360 { id: number; nombre: string }

/** Un cliente del selector. Solo activos y no borrados (supuesto 4). */
export interface ClienteLista360 extends ClienteRef360 {
  activo: boolean;
  /** Cabeza de concesión (o cliente suelto): va en la tira. Las hijas `vinculado` van solo en el combobox (UX-P2). */
  esCabeza: boolean;
  /** Cabeza de la concesión si es hija `vinculado` («Hija de {padre}»); `null` en la cabeza o el cliente suelto. */
  padre: ClienteRef360 | null;
}

/** Resumen de alertas de un cliente para la tira y el combobox (foto de hoy, periodo por defecto del motor). */
export interface ResumenAlertasCliente360 {
  salud: SaludCliente360;
  /** Suma de las 7 alertas. */
  total: number;
  /** Suma de las cuentas «crítico». */
  criticas: number;
  porClave: Record<AlertaTorreCliente['clave'], number>;
  /** Trámites en curso hoy («{n} en curso hoy» / «Sin trámites en curso»). */
  enCursoHoy: number;
}

/** `GET /clientes`. El orden (criticas ↓ · total ↓ · nombre) lo aplica la UI sobre `resumen`. */
export interface ListaClientes360 {
  hoy: string;
  rango: RangoFechasTorreCliente;
  generadoEn: string;
  /** Siempre llega: no depende del motor. */
  clientes: ClienteLista360[];
  /** Por `clients.id`. Si el motor falla, `{ estado: 'error' }` y el selector lista sin orden por alertas. */
  resumen: BloqueTorreCliente<Record<number, ResumenAlertasCliente360>>;
}

export interface ClienteFicha360 extends ClienteRef360 {
  activo: boolean;
  esCabeza: boolean;
  padre: ClienteRef360 | null;
  /** Alcance de la concesión (`companiasDeConcesion`): cabeza primero. La hija se ve sola. */
  companias: ClienteRef360[];
}

/** `POST /clientes/:clienteId/ficha`. Sin «Su día en Operaciones» (PR b) ni Flota. */
export type RespuestaFicha360 =
  | { estado: 'sin_datos'; cliente: ClienteFicha360; rango: RangoFechasTorreCliente; hoy: string }
  | {
    estado: 'activa'; cliente: ClienteFicha360; rango: RangoFechasTorreCliente; periodoAnterior: RangoFechasTorreCliente;
    hoy: string; generadoEn: string; salud: SaludCliente360; bloques: BloquesTorreCliente;
  };

/** Cuerpo de `POST /clientes/:clienteId/ficha` (`.strict()`, tope de rango del motor). */
export type ConsultaFicha360Body = RangoTorreClienteBody;
/** Cuerpo de `POST /clientes/:clienteId/detalle`: el pedido de detalle de la torre del cliente, sin token. */
export type DetalleFicha360Body = Omit<DetalleTorreClienteBody, 'token'>;

// ── «Su día en Operaciones» (§2.8, Opción 2 — PR b) ──────────────────────────────────────────────────────────────

/** `PUT` y `DELETE /clientes/:clienteId/rutina…`. La lectura (`GET …/rutina`) va con `FUNCION_CLIENTES_360_VER`. */
export const FUNCION_CLIENTES_360_RUTINA_EDITAR = 'clients.clientes_360.rutina_editar';

/** Quién hace la tarea: FLITO (automático) u Operaciones (manual). */
export const RESPONSABLES_RUTINA = ['flito', 'operaciones'] as const;
export type ResponsableRutina = (typeof RESPONSABLES_RUTINA)[number];

export const TAREA_RUTINA_MAX = 160;
/** Tope de filas manuales vivas por compañía (lo aplica el servicio: 422 `RUTINA_LLENA`). */
export const FILAS_RUTINA_MAX = 30;

/** Fila que escribe Operaciones (`flito_cliente_rutina`). `hora` en `HH:MM` (Bogotá). */
export interface FilaRutinaCliente360 {
  id: string;
  hora: string;
  tarea: string;
  responsable: ResponsableRutina;
  orden: number;
  actualizadoEn: string;
}

/**
 * Fila «FLITO lo hace», de solo lectura, derivada de la configuración real: horas de envío de soportes de la versión
 * vigente de `flito-envio-soportes` y, desde (c), las programaciones de informes. Nunca se edita.
 */
export interface FilaRutinaAutomatica {
  hora: string;
  tarea: string;
  origen: 'envio_soportes' | 'informe_programado';
  /** Compañía de la fila (D-b11): en una concesión, la cabeza o la hija que la tiene configurada. */
  compania: ClienteRef360;
}

/** `GET /clientes/:clienteId/rutina`. Las automáticas en su sobre `ok | error`: si fallan, las manuales llegan igual. */
export interface RutinaCliente360 {
  manuales: FilaRutinaCliente360[];
  automaticas: BloqueTorreCliente<FilaRutinaAutomatica[]>;
}

/** `PUT /clientes/:clienteId/rutina`: sin `id` crea, con `id` edita. Responde la `FilaRutinaCliente360` guardada. */
export interface GuardarFilaRutinaBody {
  id?: string;
  hora: string;
  tarea: string;
  responsable: ResponsableRutina;
  orden: number;
}
