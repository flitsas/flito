// Cliente de los tickets de soporte (Épica #15202) — `/api/flito/tickets`. Contrato: `packages/shared-types/src/flito-tickets.ts`.
//
// Vive fuera de `api.ts` (como `ajustesEnvioApi.ts`) para viajar en el chunk lazy de la pantalla y no en el de `/login`, que está
// en el límite de `check:bundle`. Lo que se busca va siempre en el cuerpo: en la URL solo van ids opacos y el número del ticket.
import {
  TICKET_ADJUNTO_PARTE,
  type AsignarTicketBody, type BuscarTicketsBody, type CambiarEstadoTicketBody, type ClasificarTicketBody, type CrearTicketConsolaBody,
  type ReabrirTicketBody, type ResolverTicketBody, type ResponderTicketBody, type TicketAdjuntoCreadoDto, type TicketAsignableOpcionDto,
  type TicketCompaniaOpcionDto, type TicketCorreoVistaDto, type TicketCreadoDto, type TicketDetalleDto, type TicketErrorCodigo,
  type TicketEventoDto, type TicketEventosDto, type TicketModuloOpcionDto, type TicketMutadoDto, type TicketOpcionesDto,
  type TicketsPaginaDto, type VistaCorreoTicketBody,
} from '@operaciones/shared-types';
import { api, ApiError } from './api';

const BASE = '/flito/tickets';

export const soporteApi = {
  opciones: () => api.get<TicketOpcionesDto>(`${BASE}/opciones`),
  modulos: (sistemaId: string) => api.get<TicketModuloOpcionDto[]>(`${BASE}/opciones/modulos?sistemaId=${sistemaId}`),
  companias: (texto: string) => api.post<TicketCompaniaOpcionDto[]>(`${BASE}/opciones/companias/buscar`, { texto }),
  asignables: () => api.get<TicketAsignableOpcionDto[]>(`${BASE}/asignables`),

  buscar: (b: BuscarTicketsBody) => api.post<TicketsPaginaDto>(`${BASE}/buscar`, b),
  porNumero: (numero: string) => api.get<TicketDetalleDto>(`${BASE}/numero/${numero}`),
  detalle: (id: string) => api.get<TicketDetalleDto>(`${BASE}/${id}`),
  /** Todos los eventos posteriores a `despues`, en orden. */
  async eventosDesde(id: string, despues: number): Promise<TicketEventoDto[]> {
    const todos: TicketEventoDto[] = [];
    for (let desde: number | null = despues; desde !== null;) {
      const p: TicketEventosDto = await api.get<TicketEventosDto>(`${BASE}/${id}/eventos?despues=${desde}`);
      todos.push(...p.eventos);
      desde = p.siguiente;
    }
    return todos;
  },

  crear: (b: CrearTicketConsolaBody) => api.post<TicketCreadoDto>(BASE, b),
  adjuntar: (id: string, archivo: File) => api.upload<TicketAdjuntoCreadoDto>(`${BASE}/${id}/adjuntos`, archivo, TICKET_ADJUNTO_PARTE),
  descargar: (id: string, adjuntoId: string, respaldo: string) => api.downloadNamed(`${BASE}/${id}/adjuntos/${adjuntoId}`, respaldo),

  asignar: (id: string, b: AsignarTicketBody) => api.post<TicketMutadoDto>(`${BASE}/${id}/asignar`, b),
  cambiarEstado: (id: string, b: CambiarEstadoTicketBody) => api.post<TicketMutadoDto>(`${BASE}/${id}/estado`, b),
  clasificar: (id: string, b: ClasificarTicketBody) => api.post<TicketMutadoDto>(`${BASE}/${id}/clasificacion`, b),
  anotar: (id: string, nota: string) => api.post<TicketMutadoDto>(`${BASE}/${id}/notas`, { nota }),
  responder: (id: string, b: ResponderTicketBody) => api.post<TicketMutadoDto>(`${BASE}/${id}/respuestas`, b),
  /** Cada llamada queda en el registro de accesos a datos personales: se pide al abrir la vista, nunca por tecla. */
  verCorreo: (id: string, b: VistaCorreoTicketBody) => api.post<TicketCorreoVistaDto>(`${BASE}/${id}/respuestas/vista`, b),
  resolver: (id: string, b: ResolverTicketBody) => api.post<TicketMutadoDto>(`${BASE}/${id}/resolver`, b),
  reabrir: (id: string, b: ReabrirTicketBody) => api.post<TicketMutadoDto>(`${BASE}/${id}/reabrir`, b),
  reenviarEnlace: (id: string) => api.post<unknown>(`${BASE}/${id}/enlace/reenviar`),
};

/** El `codigo` del error de la API, o `null` si no llegó respuesta o no lo trae. */
export function codigoDeError(e: unknown): TicketErrorCodigo | null {
  const c = e instanceof ApiError ? (e.rawDetails as { codigo?: unknown } | null | undefined)?.codigo : null;
  return typeof c === 'string' ? c as TicketErrorCodigo : null;
}

/** Los campos que rechazó el servidor en un 400. */
export function camposDeError(e: unknown): string[] {
  const campos = e instanceof ApiError ? (e.rawDetails as { campos?: unknown } | null | undefined)?.campos : null;
  return Array.isArray(campos) ? campos.flatMap((c: { campo?: unknown }) => (typeof c?.campo === 'string' ? [c.campo] : [])) : [];
}

/** El ticket cambió entre que se vio y que se guardó: hay que traer los datos nuevos. */
export const esCambioAjeno = (e: unknown): boolean =>
  ['ticket_cambio', 'ticket_resuelto', 'transicion_no_permitida'].includes(codigoDeError(e) ?? '');
