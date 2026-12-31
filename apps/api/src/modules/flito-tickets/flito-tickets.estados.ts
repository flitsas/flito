// Transiciones del ticket (Épica #15202, §5). Puro: sin base ni reloj propio.
//
// RN-TCK-1 · Nuevo → En gestión, En espera, Resuelto · En gestión → En espera, Resuelto · En espera → En gestión, Resuelto ·
//   Resuelto → En gestión (solo reabrir). Quedarse en el mismo estado no es una transición.
// RN-TCK-2 · En espera exige motivo; salir de ella lo borra. Reabrir empieza un ciclo nuevo.
import type { TicketEstado, TicketMotivoEspera } from '@operaciones/shared-types';
import { TicketConflictoError } from './flito-tickets.errors.js';

export const TRANSICIONES: Readonly<Record<TicketEstado, readonly TicketEstado[]>> = {
  nuevo: ['en_gestion', 'en_espera', 'resuelto'],
  en_gestion: ['en_espera', 'resuelto'],
  en_espera: ['en_gestion', 'resuelto'],
  resuelto: ['en_gestion'],
};

export const NOMBRE_ESTADO: Readonly<Record<TicketEstado, string>> = {
  nuevo: 'Nuevo', en_gestion: 'En gestión', en_espera: 'En espera', resuelto: 'Resuelto',
};

export interface CambioDeEstado {
  estado: TicketEstado; motivoEspera: TicketMotivoEspera | null; resueltoEn: Date | null; ciclo: number;
}

export function exigirAbierto(t: { estado: TicketEstado }): void {
  if (t.estado === 'resuelto') throw new TicketConflictoError('ticket_resuelto', 'El ticket ya está resuelto. Reábralo para seguir trabajando en él.');
}

/** Destino de la transición: el motivo viaja con «En espera» y solo con ella. */
export type Destino = { estado: 'en_espera'; motivo: TicketMotivoEspera } | { estado: Exclude<TicketEstado, 'nuevo' | 'en_espera'> };

/** Las columnas que cambian, coherentes con los CHECK de `flito_tickets`; lanza si la transición no existe. */
export function transitar(actual: { estado: TicketEstado; ciclo: number }, destino: Destino, ahora: Date): CambioDeEstado {
  if (!TRANSICIONES[actual.estado].includes(destino.estado)) {
    throw new TicketConflictoError('transicion_no_permitida',
      `El ticket está en «${NOMBRE_ESTADO[actual.estado]}» y no puede pasar a «${NOMBRE_ESTADO[destino.estado]}».`);
  }
  return {
    estado: destino.estado,
    motivoEspera: destino.estado === 'en_espera' ? destino.motivo : null,
    resueltoEn: destino.estado === 'resuelto' ? ahora : null,
    ciclo: actual.estado === 'resuelto' ? actual.ciclo + 1 : actual.ciclo,
  };
}
