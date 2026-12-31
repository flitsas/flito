// Lo que los tests de correos y enlaces de tickets (Épica #15202) siembran en `db-en-memoria.ts`: el equipo, dos personas sin cuenta y un
// ticket asignado. Todos los datos son ficticios.
import { randomBytes, randomUUID } from 'node:crypto';
import * as t from '../../src/db/schema.js';
import { hashSecreto } from '../../src/modules/flito-tickets/flito-tickets.credenciales.js';
import { huellaCorreo } from '../../src/modules/flito-tickets/flito-tickets.enlaces.js';
import type { dbEnMemoria } from './db-en-memoria.js';

export const DIA = 86_400_000;
export const ANA = 1;
export const BETO = 2;
type Mundo = ReturnType<typeof dbEnMemoria>;
type Fila = Record<string, unknown>;

export function escena(mundo: Mundo) {
  mundo.vaciar();
  mundo.sembrar(t.permisosRoles, { codigo: 'admin', nombre: 'Administrador', tipoEnlace: 'ninguno' });
  for (const [id, name] of [[ANA, 'Ana'], [BETO, 'Beto']] as const) {
    mundo.sembrar(t.users, { id, name, email: `${name.toLowerCase()}@flit.test`, role: 'admin', active: true, deletedAt: null });
  }
  mundo.sembrar(t.flitoTicketAjustes, { id: 1, remitente: 'soporte@flit.test' });
  mundo.sembrar(t.flitoTicketPrioridades, { codigo: 'media', nombre: 'Media', horasAns: 24, porDefecto: true }, { codigo: 'alta', nombre: 'Alta', horasAns: 4 });
  const sistemaId = mundo.sembrar(t.flitoTicketSistemas, { codigo: 'flito', nombre: 'FLITO' })[0]!.id as string;
  const persona = (nombre: string, cambios: Fila = {}) =>
    mundo.sembrar(t.flitoTicketAsignables, { nombre, correo: `${nombre.toLowerCase()}@taller.test`, activo: true, ...cambios })[0]!.id as string;
  const oscar = persona('Oscar');
  const pia = persona('Pia');

  const ticket = (cambios: Fila = {}): { id: string; numero: number } => mundo.sembrar(t.flitoTickets, {
    origenId: sistemaId, sistemaId, canal: 'flito', claveIdempotencia: randomUUID(), titulo: 'No abre el SOAT', detalle: 'Sale un error.',
    reportanteNombre: 'Persona Cliente', reportanteCorreo: 'persona@cliente.test', prioridad: 'media', estado: 'nuevo', version: 1, ciclo: 1, ...cambios,
  })[0] as { id: string; numero: number };
  const correoDe = (asignableId: string): string => {
    const p = mundo.filas(t.flitoTicketAsignables).find((f) => f.id === asignableId)!;
    return (p.usuarioId === null ? p.correo : mundo.filas(t.users).find((u) => u.id === p.usuarioId)!.email) as string;
  };
  /** Un ticket de `asignableId` con su enlace ya enviado, como quedaría tras el correo. */
  const asignado = (asignableId: string = oscar, cambios: Fila = {}) => {
    const x = ticket({ estado: 'en_gestion', asignableId });
    mundo.sembrar(t.flitoTicketEventos, { ticketId: x.id, tipo: 'asignacion', visibilidad: 'interna', actorTipo: 'usuario', actorUsuarioId: ANA, valorNuevo: asignableId });
    const token = randomBytes(32).toString('base64url');
    const [enlace] = mundo.sembrar(t.flitoTicketEnlaces, {
      ticketId: x.id, asignableId, tokenHash: hashSecreto(token), correoHash: huellaCorreo(correoDe(asignableId)), emitidoEn: new Date(),
      venceEn: new Date(Date.now() + DIA), ...cambios,
    });
    return { ...x, token, enlaceId: enlace!.id as string };
  };
  const correo = (ticketId: string, cambios: Fila = {}) =>
    mundo.sembrar(t.flitoTicketCorreos, { clave: randomUUID(), plantilla: 'creado', destinatario: 'cliente', ticketId, ...cambios })[0]!;
  return { sistemaId, oscar, pia, persona, ticket, asignado, correo };
}
