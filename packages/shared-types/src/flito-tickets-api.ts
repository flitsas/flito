// Contrato de `/api/integracion/tickets/v1`: lo que usan los demás productos de FLIT para reportar tickets (Épica #15202, §6.3).
// Es público hacia esos equipos: contracts/openapi/tickets-sistemas.v1.yaml. Un cambio aquí se avisa a quienes lo consumen.
import type { TicketAviso, TicketEstadoPublico, TicketReferenciaDto } from './flito-tickets.js';

export const TICKET_ALCANCE = ['tickets:crear', 'tickets:consultar', 'adjuntos:subir'] as const;
export type TicketAlcance = (typeof TICKET_ALCANCE)[number];

/** Cuerpo estricto: un campo de más es 400. La prioridad la fija el equipo de soporte. */
export interface CrearTicketSistema {
  /** Código del sistema con la falla. Solo para canales, y para ellos es obligatorio. */
  sistema?: string;
  titulo: string;
  detalle: string;
  reportante: { nombre: string; correo: string; telefono?: string };
  modulo?: string;
  submodulo?: string;
  /** Código del catálogo de FLITO. Uno desconocido no impide crear el ticket. */
  tipo?: string;
  /** Si coincide con una compañía de FLITO, la vincula. Si no, no se guarda. */
  clienteNit?: string;
  referencias?: TicketReferenciaDto[];
}

export interface TicketRecibidoDto {
  numero: number; estado: TicketEstadoPublico; creadoEn: string; repetido: boolean; avisos: TicketAviso[];
}

/** Lista blanca (§9.1): no se construye quitando campos al detalle interno. */
export interface TicketConsultaDto { numero: number; estado: TicketEstadoPublico; creadoEn: string; resueltoEn: string | null }

export type TicketApiErrorCodigo =
  | 'campo_invalido' | 'credencial_invalida' | 'alcance_insuficiente' | 'no_encontrado' | 'clave_reutilizada' | 'ticket_resuelto'
  | 'adjuntos_completos' | 'cuerpo_muy_grande' | 'archivo_muy_grande' | 'tipo_no_admitido' | 'limite_superado' | 'error_interno';

/** `campo`: cuál corregir. Nunca se repite el valor recibido. */
export interface TicketApiErrorDto { error: string; codigo: TicketApiErrorCodigo; campo?: string }
