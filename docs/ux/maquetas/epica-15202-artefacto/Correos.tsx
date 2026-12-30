// SOLO MAQUETA (Épica #15202): los cinco correos y los avisos de la campana. Al cliente se le trata de usted.
import type { ReactNode } from 'react';
import { Icono, type NombreIcono } from '@/components/flit/kit/Icono';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import { TICKETS, ticket, type Ticket } from './datos';
import { R, Tarjeta, tenue } from './piezas';

type Tipo = 'creado' | 'dato' | 'avance' | 'solucion' | 'asignado' | 'asignado-sin' | 'vencido';
const nombre = (t: Ticket) => t.reporta.split(' ')[0];
const ASUNTO: Record<Tipo, (t: Ticket) => string> = {
  creado: (t) => `Recibimos su ticket ${t.n}`, dato: (t) => `Necesitamos un dato para su ticket ${t.n}`, avance: (t) => `Avance de su ticket ${t.n}`, solucion: (t) => `Resolvimos su ticket ${t.n}`,
  asignado: (t) => `Te asignaron el ticket ${t.n}`, 'asignado-sin': (t) => `Te asignaron el ticket ${t.n}`, vencido: (t) => `Venció el ANS del ticket ${t.n}`,
};
const Boton = ({ children }: { children: ReactNode }) => <span className="btn sm mt-1 inline-flex self-start">{children}</span>;
const Cita = ({ children }: { children: ReactNode }) => <p className="m-0 rounded-[9px] bg-[var(--kit-hover)] px-3.5 py-2.5 font-medium">{children}</p>;

export function CorreoVista({ tipo, t, texto, compacto }: { tipo: Tipo; t: Ticket; texto?: string; compacto?: boolean }) {
  const cliente = ['creado', 'dato', 'avance', 'solucion'].includes(tipo);
  const cuerpo: Record<Tipo, ReactNode> = {
    creado: <><p className="m-0">Ya lo tenemos y lo estamos revisando. Le escribimos cuando esté resuelto o si necesitamos algún dato.</p><Cita>Ticket {t.n}</Cita></>,
    dato: <><p className="m-0">Para seguir con su ticket sobre «{t.titulo}» necesitamos que nos responda esto:</p><Cita>{texto}</Cita><Boton>Responder</Boton><p className={`m-0 text-[0.8125rem] ${tenue}`}>El enlace es solo para usted, sirve una vez y vence en 7 días.</p></>,
    avance: <><p className="m-0">Queremos contarle cómo va su ticket sobre «{t.titulo}»:</p><Cita>{texto}</Cita></>,
    solucion: <><p className="m-0">Su ticket sobre «{t.titulo}» ya está resuelto:</p><Cita>{texto}</Cita><p className="m-0">Si vuelve a pasar, cree un ticket nuevo desde donde lo hizo y mencione el número {t.n}.</p></>,
    asignado: <><Cita>{t.titulo}</Cita><p className="m-0">Prioridad {t.prioridad.toLowerCase()} · {t.sistema} · {t.modulo} · {t.ansTexto.toLowerCase()}</p><Boton>Ver el ticket en FLITO</Boton></>,
    'asignado-sin': <><Cita>{t.titulo}</Cita><p className="m-0">Prioridad {t.prioridad.toLowerCase()} · {t.sistema} · {t.modulo} · {t.ansTexto.toLowerCase()}</p><Boton>Ver el ticket y responder</Boton><p className={`m-0 text-[0.8125rem] ${tenue}`}>No necesitas cuenta. El enlace es solo tuyo, dura 30 días y no debes reenviarlo.</p></>,
    vencido: <><Cita>{t.titulo}</Cita><p className="m-0">{t.responsable ? `Lo tiene ${t.responsable}.` : `Nadie lo ha tomado. Espera hace ${t.espera}.`} Prioridad {t.prioridad.toLowerCase()} · {t.sistema} · {t.modulo}</p><Boton>{t.responsable ? 'Ver el ticket' : 'Ver y tomar el ticket'}</Boton></>,
  };
  return (
    <article className="overflow-hidden rounded-[9px] border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] text-sm" aria-label={`Correo: ${ASUNTO[tipo](t)}`}>
      <header className="border-b border-[color:var(--color-border)] px-4 py-2.5"><p className="m-0 font-semibold">{ASUNTO[tipo](t)}</p><p className={`m-0 text-xs ${tenue}`}>De Soporte de FLIT · Para {cliente ? t.correo : tipo === 'asignado-sin' ? 'oscar.ficticio@ejemplo.com' : tipo === 'vencido' ? 'el responsable y Soporte' : 'paula.muestra@ejemplo.com'}</p></header>
      <div className={`flex flex-col gap-3 px-4 ${compacto ? 'py-3' : 'py-5'}`}><p className="m-0">{cliente ? `Hola, ${nombre(t)}.` : tipo === 'vencido' ? 'Hola.' : tipo === 'asignado' ? 'Hola, Paula. Marta Demo te asignó este ticket.' : 'Hola, Óscar. Marta Demo te asignó este ticket.'}</p>{cuerpo[tipo]}
        {cliente && <p className={`m-0 border-t border-[color:var(--color-border)] pt-2.5 text-xs ${tenue}`}>Soporte de FLIT · Este correo no recibe respuestas.</p>}</div>
    </article>
  );
}

const CAMPANA: [NombreIcono, string, string, string][] = [
  ['correo', 'Hernán Supuesto respondió', 'Ticket 100033 · El reloj volvió a correr', 'Hace 15 min'],
  ['todos', 'FLITO agrupó 5 tickets en el incidente 13', 'FLITO · Comprobantes · Nadie lo ha tomado', 'Hace 25 min'],
  ['persona', 'Te asignaron el ticket 100056', 'Marta Demo · El valor del SOAT sale en cero', 'Hace 30 min'],
  ['asterisco', 'Llegaron 2 tickets nuevos', 'Nadie los ha tomado', 'Hace 40 min'],
  ['vencido', 'Venció el ticket 100051', 'Nadie lo ha tomado · No me deja firmar el contrato de mandato', 'Hace 3 h'],
];
export default function Correos() {
  const t = ticket(100042)!;
  const bloque = (titulo: string, items: [string, Tipo, Ticket, string?][]) => <section className="flex flex-col gap-3"><h2 className="m-0 text-lg font-semibold">{titulo}</h2><div className="grid gap-4 lg:grid-cols-2 lg:items-start">{items.map(([r, k, x, tx]) => <div key={r}><p className={`m-0 mb-1.5 text-[0.8125rem] font-semibold ${tenue}`}>{r}</p><CorreoVista tipo={k} t={x} texto={tx} /></div>)}</div></section>;
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-6">
      <PageHeaderCard title="Correos y avisos" icono="invitado" miga={[{ etiqueta: 'Soporte', to: R }]} subtitle="Vista de la maqueta para revisar los textos. No es una pantalla del producto." />
      {bloque('Al cliente', [['Al crear', 'creado', t], ['Al pedir un dato', 'dato', t, '¿Nos puede enviar el PDF que le devolvió el organismo?'], ['Al resolver', 'solucion', t, 'Ya corregimos el documento. Puede descargarlo de nuevo desde su trámite y verá las dos firmas.'], ['Al contar un avance', 'avance', t, 'Ya encontramos la causa y estamos corrigiendo su documento.']])}
      {bloque('Al equipo', [['Asignación, con cuenta', 'asignado', TICKETS[1]], ['Asignación, sin cuenta', 'asignado-sin', t], ['ANS vencido', 'vencido', TICKETS[0]]])}
      <Tarjeta titulo="En la campana de FLITO" icono="campana"><ul className="m-0 grid list-none gap-1 p-0">{CAMPANA.map(([i, a, b, c]) => <li key={a} className="flex items-start gap-3 border-t border-[color:var(--color-border)] py-2 first:border-t-0"><span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--kit-hover)] text-[color:var(--color-action)]"><Icono nombre={i} size={18} /></span><span className="min-w-0"><strong className="block text-sm font-semibold">{a}</strong><span className="block text-[0.8125rem]">{b}</span><small className={`block text-xs ${tenue}`}>{c}</small></span></li>)}</ul></Tarjeta>
    </div>
  );
}
