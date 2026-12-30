// Los correos de los tickets (Épica #15202, §9.1 y §9.4; textos de docs/ux/epica-15202-soporte-tickets.md §5). Puro.
//
// RN-TCK-44 · Al cliente solo le llegan número, sistema, título y el mensaje público. «Creado» lleva SOLO el número y el sistema: el título
//   lo escribe cualquiera, y el correo puede ser de un tercero. Nunca el responsable, el área, el incidente ni una nota.
// RN-TCK-45 · El asunto lleva número y sistema, nunca el título.
// RN-TCK-46 · Todo texto entra plano y se escapa en un solo sitio, `aHtml`: una plantilla no puede olvidarlo.
import { escapeHtml } from '../../services/email.js';

export interface CorreoArmado { asunto: string; html: string; text: string }
interface Partes { asunto: string; parrafos: string[]; boton?: { texto: string; url: string }; cierre: string }

const aHtml = (t: string): string => escapeHtml(t).replace(/\r?\n/g, '<br>');

function armar({ asunto, parrafos, boton, cierre }: Partes): CorreoArmado {
  const p = (t: string, estilo = 'margin:0 0 16px') => `<p style="${estilo}">${aHtml(t)}</p>`;
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1b2333;max-width:560px">',
    ...parrafos.map((t) => p(t)),
    boton ? `<p style="margin:0 0 16px"><a href="${escapeHtml(boton.url)}" style="color:#1b2333;font-weight:bold">${aHtml(boton.texto)}</a></p>` : '',
    p(cierre, 'margin:24px 0 0;font-size:13px;color:#4b5568'),
    '</div>',
  ].join('');
  const text = [...parrafos, ...boton ? [`${boton.texto}: ${boton.url}`] : [], cierre].join('\n\n');
  return { asunto, html, text };
}

const CIERRE_CLIENTE = 'Soporte de FLIT · Este correo no recibe respuestas.';
const CIERRE_EQUIPO = 'Soporte de FLIT';

interface Ticket { numero: number; sistema: string }
const conSistema = (asunto: string, t: Ticket) => `${asunto} ${t.numero} · ${t.sistema}`;

export const correoCreado = (t: Ticket): CorreoArmado => armar({
  asunto: conSistema('Recibimos su ticket', t),
  parrafos: [
    'Ya lo tenemos y lo estamos revisando. Le escribimos cuando esté resuelto o si necesitamos algún dato.',
    `Su número de ticket es ${t.numero}.`,
  ],
  cierre: CIERRE_CLIENTE,
});

export const correoAvance = (t: Ticket & { titulo: string | null; mensaje: string }): CorreoArmado => armar({
  asunto: conSistema('Avance de su ticket', t),
  parrafos: [t.titulo ? `Queremos contarle cómo va su ticket sobre «${t.titulo}»:` : 'Queremos contarle cómo va su ticket:', t.mensaje],
  cierre: CIERRE_CLIENTE,
});

export const correoResuelto = (t: Ticket & { titulo: string | null; mensaje: string }): CorreoArmado => armar({
  asunto: conSistema('Resolvimos su ticket', t),
  parrafos: [
    t.titulo ? `Resolvimos su ticket sobre «${t.titulo}»:` : 'Resolvimos su ticket:',
    t.mensaje,
    `Si vuelve a pasar, cree un ticket nuevo desde donde lo hizo y mencione el número ${t.numero}.`,
  ],
  cierre: CIERRE_CLIENTE,
});

/** `enlace`: sin cuenta, con su token. `consola`: entra con su usuario. `null`: ya no hay nada que hacer en el ticket. */
export type Acceso = { tipo: 'enlace' | 'consola'; url: string } | null;
interface ParaAsignado extends Ticket { titulo: string | null; prioridad: string; acceso: Acceso }

const datos = (t: ParaAsignado) => [`${t.titulo ? `«${t.titulo}»\n` : ''}Prioridad: ${t.prioridad}\nSistema: ${t.sistema}`];
const entrada = (acceso: Acceso): Pick<Partes, 'boton'> & { aviso: string[] } => {
  if (!acceso) return { aviso: ['No tienes que hacer nada más.'] };
  if (acceso.tipo === 'consola') return { aviso: [], boton: { texto: 'Ver el ticket en FLITO', url: acceso.url } };
  return {
    aviso: ['No necesitas cuenta. El enlace es solo tuyo, dura 30 días y no debes reenviarlo. Si tenías otro enlace de este ticket, ya no sirve: usa este.'],
    boton: { texto: 'Ver el ticket y responder', url: acceso.url },
  };
};

export function correoAsignado(t: ParaAsignado, renovado = false): CorreoArmado {
  const { aviso, boton } = entrada(t.acceso);
  return armar({
    asunto: conSistema(renovado ? 'Tu enlace nuevo para el ticket' : 'Te asignaron el ticket', t),
    parrafos: [renovado ? `Pediste un enlace nuevo para el ticket ${t.numero}.` : `Te asignaron el ticket ${t.numero}.`, ...datos(t), ...aviso],
    boton,
    cierre: CIERRE_EQUIPO,
  });
}

export function correoCambio(t: ParaAsignado & { cambio: string }): CorreoArmado {
  const { aviso, boton } = entrada(t.acceso);
  return armar({ asunto: conSistema('Cambió el ticket', t), parrafos: [t.cambio, ...datos(t), ...aviso], boton, cierre: CIERRE_EQUIPO });
}
