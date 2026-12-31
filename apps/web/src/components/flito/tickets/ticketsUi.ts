// Textos, fechas y nombres de los tickets de soporte (Épica #15202). Copy: docs/ux/epica-15202-soporte-tickets.md.
import {
  TICKET_ADJUNTO_MAX_BYTES, TICKET_ADJUNTO_MIME,
  type TicketAsignableOpcionDto, type TicketCorreoCodigo, type TicketCorreoDto, type TicketEstado, type TicketEventoDto,
  type TicketMotivoEspera, type TicketPrioridadDto,
} from '@operaciones/shared-types';
import type { NombreIcono } from '../../flit/kit/Icono';
import { registrarEstados } from '../../flit/kit/tonos';
import { codigoDeError } from '../../../lib/soporteApi';

export const RUTA_SOPORTE = '/flito/soporte';
export const rutaTicket = (numero: number) => `${RUTA_SOPORTE}/tickets/${numero}`;

export const NOMBRE_ESTADO: Record<TicketEstado, string> = {
  nuevo: 'Nuevo', en_gestion: 'En gestión', en_espera: 'En espera', resuelto: 'Resuelto',
};
/** Claves propias: el registro del kit es global y otros módulos ya usan «nuevo» o «resuelto». */
export const claveEstado = (e: TicketEstado) => `ticket_${e}`;
registrarEstados({
  ticket_nuevo: { tono: 'info', glifo: 'asterisco' }, ticket_en_gestion: { tono: 'tinta', glifo: 'avance' },
  ticket_en_espera: { tono: 'neutro', glifo: 'pausa' }, ticket_resuelto: { tono: 'ok', glifo: 'check' },
});

export const MOTIVO_ESPERA: Record<TicketMotivoEspera, string> = {
  cliente: 'la respuesta del cliente', tercero: 'a un tercero', tecnologia: 'una entrega de Tecnología', otro: 'por otra razón',
};

const ICONO_PRIORIDAD: Record<string, NombreIcono> = { alta: 'arriba', baja: 'abajo' };
export const iconoPrioridad = (codigo: string): NombreIcono => ICONO_PRIORIDAD[codigo] ?? 'menos';
/** Mientras el catálogo no llega se nombra por su código, que es la misma palabra. */
export const nombrePrioridad = (codigo: string, prioridades: readonly TicketPrioridadDto[]): string =>
  prioridades.find((p) => p.codigo === codigo)?.nombre ?? codigo.charAt(0).toUpperCase() + codigo.slice(1);

// ── Personas ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export const corto = (nombre: string) => nombre.trim().split(/\s+/)[0];
/** Quien reportó puede haber sido anonimizado. */
export const quienReporta = (nombre: string | null) => nombre ?? 'quien lo reportó';
export const nombrePersona = (nombre: string | null) => nombre ?? 'Persona sin nombre';
export const respondePorCorreo = (acceso: TicketAsignableOpcionDto['acceso']) => acceso !== 'con_acceso';

/** Quién hizo algo en la bitácora. */
export function nombreActor(e: TicketEventoDto, reportante: string | null): string {
  switch (e.actor.tipo) {
    case 'flito': return 'FLITO';
    case 'cliente': return reportante ?? 'El cliente';
    case 'sistema': return e.actor.nombre ?? 'El sistema de origen';
    default: return e.actor.nombre ?? 'Una persona del equipo';
  }
}

/** Quién cambió el ticket, a partir de lo que se agregó a la bitácora desde la última vez que se vio. */
export function quienCambio(nuevos: readonly TicketEventoDto[], reportante: string | null): string {
  const cambio = nuevos.filter((e) => e.tipo !== 'nota_interna' && e.tipo !== 'adjunto').at(-1);
  return cambio ? nombreActor(cambio, reportante) : 'Otra persona';
}

// ── Fechas, en hora de Bogotá ────────────────────────────────────────────────────────────────────────────────────────
const ZONA = 'America/Bogota';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA });
const fmtHora = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, hour: 'numeric', minute: '2-digit', hour12: true });

/** «30 dic»; con el año si no es el actual. */
export function dia(iso: string, ahora = new Date()): string {
  const [a, m, d] = fmtDia.format(new Date(iso)).split('-').map(Number);
  return `${d} ${MESES[m - 1]}${a === Number(fmtDia.format(ahora).slice(0, 4)) ? '' : ` ${a}`}`;
}
/** «30 dic, 8:05 a. m.» */
export const diaYHora = (iso: string) => `${dia(iso)}, ${fmtHora.format(new Date(iso))}`;

/** «25 min», «3 h», «1 día y 1 h». */
export function espera(desde: string, ahora = Date.now()): string {
  const min = Math.max(0, Math.floor((ahora - new Date(desde).getTime()) / 60_000));
  if (min < 1) return 'menos de un minuto';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'día' : 'días'}${h % 24 ? ` y ${h % 24} h` : ''}`;
}

// ── Correos ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const MOTIVO_CORREO: Record<TicketCorreoCodigo, string> = {
  sin_correo: 'el ticket no tiene correo',
  dominio_no_permitido: 'este ambiente no le escribe a esa dirección',
  envio_apagado: 'el envío está apagado; saldrá cuando lo enciendan',
  tope_direccion: 'esa dirección ya recibió el máximo de correos por ahora',
  ya_no_aplica: 'el ticket cambió antes de que saliera',
  otro_responsable: 'el ticket cambió de responsable',
  responsable_inactivo: 'el responsable está inactivo',
  sin_enlace: 'el enlace dejó de servir',
  sin_texto: 'el mensaje ya no está disponible',
  error_envio: 'falló el envío',
  error_interno: 'falló el envío',
  sin_confirmar: 'no pudimos confirmar si salió',
};
const NOMBRE_CORREO: Record<TicketCorreoDto['plantilla'], string> = {
  creado: 'El correo con el número del ticket', avance: 'El correo con el avance', resuelto: 'El correo con la solución',
  asignado: 'El correo de la asignación', cambio: 'El correo con el cambio', renovacion: 'El correo con el enlace nuevo',
};
/** Por qué no salió, o por qué sigue esperando; `null` si salió o si solo espera su turno. */
export const motivoCorreo = (c: TicketCorreoDto | null): string | null => {
  if (!c || c.estado === 'enviado') return null;
  if (c.codigo) return MOTIVO_CORREO[c.codigo] ?? 'falló el envío';
  return c.estado === 'no_salio' ? 'falló el envío' : null;
};
/** Una frase solo cuando hay un problema: lo que salió bien no ocupa sitio. */
export function problemaCorreo(c: TicketCorreoDto | null): string | null {
  const motivo = motivoCorreo(c);
  if (!c || !motivo) return null;
  return `${NOMBRE_CORREO[c.plantilla]} ${c.estado === 'no_salio' ? 'no salió' : 'no ha salido'}: ${motivo}.`;
}

// ── Archivos ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export const ERROR_ARCHIVO = 'Ese archivo no se puede subir. Usa PDF, JPG o PNG de hasta 10 MB.';
export const archivoValido = (f: File) =>
  (TICKET_ADJUNTO_MIME as readonly string[]).includes(f.type) && f.size > 0 && f.size <= TICKET_ADJUNTO_MAX_BYTES;

// ── Errores: nunca el texto crudo de la API ──────────────────────────────────────────────────────────────────────────
const ERROR: Record<string, string> = {
  no_encontrado: 'Este ticket ya no existe.',
  asignable_inactivo: 'Esa persona ya no atiende tickets. Elige otra.',
  referencia_invalida: 'Una de las opciones que elegiste ya no existe. Revísala y vuelve a guardar.',
  sin_responsable: 'Este ticket ya no tiene responsable.',
  responsable_con_acceso: 'Esa persona ya entra a Soporte con su cuenta: no necesita enlace.',
  ticket_resuelto: 'Este ticket ya está resuelto. Reábrelo para seguir.',
  adjuntos_completos: 'Este ticket ya tiene 5 archivos, que es el máximo.',
  archivo_no_valido: ERROR_ARCHIVO,
  archivo_muy_grande: ERROR_ARCHIVO,
  subidas_en_curso: 'Todavía se están subiendo otros archivos. Espera un momento y vuelve a intentarlo.',
};
export const textoDeError = (e: unknown, general = 'No pudimos guardar el cambio. Inténtalo de nuevo.'): string =>
  ERROR[codigoDeError(e) ?? ''] ?? general;
