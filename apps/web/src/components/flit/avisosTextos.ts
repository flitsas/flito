// Copy de los avisos del usuario (Épica #14707 y Épica #15021, bloque 5; spec §11). Compartido por la campana, el panel
// «Avisos» y el aviso de página de SOAT e Impuestos (`AvisosUsuario.tsx`), que conserva su texto y su voz de hoy.
//
// Cada aviso de la campana tiene una frase de qué pasó (título) y una de qué sigue (cuerpo), en usted. Sin datos del
// titular: cantidad, alias del organismo y nombre de la compañía; las partes opcionales se caen solas. Exhaustivo sobre
// `TipoAvisoUsuario`; un tipo que el API mande y esta web aún no conozca sale con un texto genérico y lleva a la consola.
import {
  RUTA_AVISO_LOGISTICA, RUTA_CONSOLA_LOGISTICA, RUTA_ENTREGAS_CERRADAS,
  type AvisoUsuarioDto, type TipoAvisoUsuario,
} from '@operaciones/shared-types';
import type { NombreIcono } from './kit/Icono';

export interface TextoAviso { titulo: string; cuerpo: string }
export interface DestinoAviso { ruta: string; texto: string }

const docs = (n: number) => (n === 1 ? '1 documento' : `${n} documentos`);
const tiene = (n: number) => (n === 1 ? 'tiene' : 'tienen');

const elTicket = (a: AvisoUsuarioDto) => ('numero' in a && a.numero ? `el ticket ${a.numero}` : 'un ticket');

/** Texto de la campana y del panel «Avisos» (§11). */
export function textoAviso(a: AvisoUsuarioDto): TextoAviso {
  const n = a.cantidad;
  const cia = a.companiaNombre ? `${a.companiaNombre}: ` : '';
  const tipo: TipoAvisoUsuario = a.tipo;
  switch (tipo) {
    case 'ot_asignada':
      return {
        titulo: a.organismoNombre ? `Nueva parada: ${a.organismoNombre}` : 'Tiene una parada nueva',
        cuerpo: n ? `Recoja ${docs(n)}. Ábrala en «Mi ruta».` : 'Ábrala en «Mi ruta».',
      };
    case 'entrega_programada':
      return {
        titulo: 'Entrega por recoger en FLIT',
        cuerpo: `${cia}${n ? `${docs(n)}. ` : ''}${n === 1 ? 'Recójalo' : 'Recójalos'} en FLIT; la entrega está en «Mi ruta».`,
      };
    // N2 (B3U P13 = A): Operaciones anuló la entrega programada desde FLIT antes del despacho; le llega al mensajero.
    case 'entrega_anulada': {
      const documentos = n ? (n === 1 ? 'el documento' : `los ${n} documentos`) : 'los documentos';
      return {
        titulo: 'Se anuló una entrega de su ruta',
        cuerpo: `Ya no tiene que recoger en FLIT ${documentos}${a.companiaNombre ? ` de ${a.companiaNombre}` : ''}.`,
      };
    }
    case 'ot_cerrada':
      return {
        titulo: a.organismoNombre ? `Se cerró la OT de ${a.organismoNombre}` : 'Se cerró una OT',
        cuerpo: `${n ? `Se ${n === 1 ? 'recogió' : 'recogieron'} ${docs(n)}. ` : ''}Lo que va a FLIT aparece en «En camino».`,
      };
    case 'novedad_recogida':
      return {
        titulo: a.organismoNombre ? `Novedad en la ruta: ${a.organismoNombre}` : 'Novedad en la ruta',
        cuerpo: n && n > 1 ? `El mensajero reportó ${n} novedades. Resuélvalas en «Hoy».` : 'El mensajero reportó una novedad. Resuélvala en «Hoy».',
      };
    case 'llegada_flit':
      return {
        titulo: n ? `${n === 1 ? 'Llegó 1 documento' : `Llegaron ${n} documentos`} a FLIT` : 'Llegaron documentos a FLIT',
        cuerpo: `${a.organismoNombre ? `Vienen de ${a.organismoNombre}. ` : ''}Ya están en «En FLIT», listos para programar su entrega.`,
      };
    case 'entregado':
      return {
        titulo: a.companiaNombre ? `Entrega firmada: ${a.companiaNombre}` : 'Entrega firmada',
        cuerpo: `${n ? `Se ${n === 1 ? 'entregó' : 'entregaron'} ${docs(n)}. ` : ''}El acta firmada queda en «Entregas», en «Cerradas».`,
      };
    case 'alerta_sin_recoger':
      return {
        titulo: `${cia}${n ? `${docs(n)} ${tiene(n)}` : 'Hay documentos con'} alerta por días sin recoger`,
        cuerpo: 'Véalos en «Hoy» con el filtro «Con alerta».',
      };
    case 'alerta_ot_abierta':
      return n === 1
        ? { titulo: '1 OT de un día anterior sigue abierta', cuerpo: 'Revísela en «Hoy» y hable con el mensajero.' }
        : { titulo: n ? `${n} OT de días anteriores siguen abiertas` : 'Varias OT de días anteriores siguen abiertas', cuerpo: 'Revíselas en «Hoy» y hable con los mensajeros.' };
    case 'alerta_en_flit':
      return {
        titulo: `${cia}${n ? `${docs(n)} ${tiene(n)}` : 'Hay documentos con'} alerta por días en FLIT`,
        cuerpo: 'Programe su entrega en «En FLIT».',
      };
    // Épica #15202: tickets de soporte (UX §5). Hablan de tú, como todo Soporte. El aviso solo trae el número: por eso no
    // dice el nombre de quien respondió.
    case 'ticket_asignado': return { titulo: `Te asignaron ${elTicket(a)}`, cuerpo: 'Ábrelo para ver qué pasó.' };
    case 'ticket_cambio': return { titulo: `Hay novedades en ${elTicket(a)}`, cuerpo: 'Ábrelo para ver qué cambió.' };
    case 'ticket_respuesta': return { titulo: `Respondieron en ${elTicket(a)}`, cuerpo: 'Ábrelo para leer la respuesta.' };
    case 'ticket_vencido': return { titulo: `Venció ${elTicket(a)}`, cuerpo: 'Ábrelo para atenderlo.' };
    case 'tickets_nuevos':
      return n === 1
        ? { titulo: 'Llegó 1 ticket nuevo', cuerpo: 'Revísalo en Soporte.' }
        : { titulo: n ? `Llegaron ${n} tickets nuevos` : 'Llegaron tickets nuevos', cuerpo: 'Revísalos en Soporte.' };
    case 'incidente_detectado':
      return { titulo: n ? `FLITO agrupó ${n} tickets en un incidente` : 'FLITO agrupó varios tickets en un incidente', cuerpo: 'Revísalo en Soporte.' };
    case 'solicitud_retirada': {
      const concepto = a.concepto === 'impuesto' ? 'impuesto' : 'SOAT';
      return {
        titulo: `Se retiró 1 ${concepto} que usted solicitó`,
        cuerpo: `Su trámite se ${a.motivo === 'revocado' ? 'revocó' : 'anuló'} en FLIT y salió de la cola. No tiene que hacer nada más.`,
      };
    }
    default: {
      const desconocido: never = tipo;
      void desconocido;
      return { titulo: 'Tiene un aviso nuevo', cuerpo: 'Ábralo para ver de qué se trata.' };
    }
  }
}

/** Nombre de cada destino interno, para «Ir a {etapa}». */
const NOMBRE_DESTINO: Record<string, string> = {
  '/flito/ruta': 'Mi ruta',
  '/flito/logistica/hoy': 'Hoy',
  '/flito/logistica/en-camino': 'En camino',
  '/flito/logistica/en-flit': 'En FLIT',
  '/flito/logistica/entregas': 'Entregas',
  [RUTA_ENTREGAS_CERRADAS]: 'Entregas',
  '/flito/logistica/historial': 'Historial',
};

/** Adónde lleva el aviso (§11, `RUTA_AVISO_LOGISTICA`). Un tipo desconocido lleva a la consola. */
export function destinoAviso(a: AvisoUsuarioDto): DestinoAviso {
  if (a.tipo === 'solicitud_retirada') {
    return a.concepto === 'impuesto'
      ? { ruta: '/flito/impuestos', texto: 'Cola de impuestos' }
      : { ruta: '/flito/soat', texto: 'Cola de SOAT' };
  }
  if ('numero' in a) return { ruta: a.numero ? `/flito/soporte/tickets/${a.numero}` : '/flito/soporte', texto: 'Soporte' };
  const ruta: string | undefined = (RUTA_AVISO_LOGISTICA as Readonly<Record<string, string>>)[a.tipo];
  if (!ruta) return { ruta: RUTA_CONSOLA_LOGISTICA, texto: 'Logística' };
  return { ruta, texto: NOMBRE_DESTINO[ruta] ?? 'Logística' };
}

const ICONO_AVISO: Record<TipoAvisoUsuario, NombreIcono> = {
  ot_asignada: 'ruta',
  entrega_programada: 'ruta',
  entrega_anulada: 'devolucion',
  ot_cerrada: 'doble-check',
  novedad_recogida: 'exclamacion',
  llegada_flit: 'check',
  entregado: 'firma',
  alerta_sin_recoger: 'alerta',
  alerta_ot_abierta: 'alerta',
  alerta_en_flit: 'alerta',
  solicitud_retirada: 'devolucion',
  ticket_asignado: 'campana',
  ticket_cambio: 'campana',
  ticket_respuesta: 'campana',
  ticket_vencido: 'alerta',
  tickets_nuevos: 'campana',
  incidente_detectado: 'alerta',
};

export function iconoAviso(a: AvisoUsuarioDto): NombreIcono {
  return (ICONO_AVISO as Partial<Record<string, NombreIcono>>)[a.tipo] ?? 'campana';
}

// ── Fechas en hora de Bogotá ─────────────────────────────────────────────────────────────────────────
const ZONA = 'America/Bogota';
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA });
const fmtHora = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, hour: 'numeric', minute: '2-digit' });
const fmtCorta = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, weekday: 'short', day: 'numeric', month: 'short' });
const fmtLarga = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, weekday: 'long', day: 'numeric', month: 'long' });

/** YYYY-MM-DD en Bogotá. */
export const diaBogota = (d: Date) => fmtDia.format(d);

function diaAnterior(dia: string): string {
  const [y, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/** «hace 5 min», «7:00 a. m.», «ayer, 4:10 p. m.» o «jue. 10 dic., 11:20 a. m.». */
export function cuandoAviso(iso: string, ahora: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const minutos = Math.floor((ahora.getTime() - d.getTime()) / 60_000);
  if (minutos < 1) return 'hace un momento';
  if (minutos < 60) return `hace ${minutos} min`;
  const dia = diaBogota(d);
  const hoy = diaBogota(ahora);
  if (dia === hoy) return fmtHora.format(d);
  if (dia === diaAnterior(hoy)) return `ayer, ${fmtHora.format(d)}`;
  return `${fmtCorta.format(d).replace(/,/g, '')}, ${fmtHora.format(d)}`;
}

/** Grupo del panel «Avisos»: «Hoy», «Ayer» o «jueves 10 de diciembre». */
export function grupoDia(iso: string, ahora: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sin fecha';
  const dia = diaBogota(d);
  const hoy = diaBogota(ahora);
  if (dia === hoy) return 'Hoy';
  if (dia === diaAnterior(hoy)) return 'Ayer';
  return fmtLarga.format(d).replace(',', '');
}

// ── Aviso de página de SOAT e Impuestos (Épica #14707): su texto y su voz de hoy, sin cambios ────────────
const revocado = (a: AvisoUsuarioDto) => a.motivo === 'revocado';

export function copyRetiros(concepto: 'soat' | 'impuesto', usted: boolean, avisos: AvisoUsuarioDto[]): { titulo: string; texto: string } {
  const n = avisos.length;
  const nombre = concepto === 'soat' ? 'SOAT' : n === 1 ? 'impuesto' : 'impuestos';
  const quien = usted ? 'que usted solicitó' : 'que solicitaste';
  const titulo = n === 1 ? `Se retiró 1 ${nombre} ${quien}` : `Se retiraron ${n} ${nombre} ${quien}`;
  const donde = usted ? 'esta lista' : 'la cola';
  const cierre = usted ? 'No tiene que hacer nada más.' : 'No tienes que hacer nada más.';
  const texto = n === 1
    ? `Su trámite se ${revocado(avisos[0]) ? 'revocó' : 'anuló'} en FLIT: ya no se tramita y salió de ${donde}. ${cierre}`
    : `Sus trámites se anularon o se revocaron en FLIT: ya no se tramitan y salieron de ${donde}. ${cierre}`;
  return { titulo, texto };
}

export { revocado as avisoRevocado };
