// FLITO avisos — escritura de los avisos de tickets de soporte (Épica #15202, §8.4). Solo campana: sin web push.
//
// RN-AT1  Solo referencias: el ticket y una cantidad. El número se resuelve con JOIN al leer; ni el título ni quién reportó.
// RN-AT2  Idempotencia por usuario, con el mismo único `(usuario_id, clave)` de logística: `<tipo>:<ticketId>:<eventoId>`, y
//         `tickets_nuevos:<ventana>` para el agrupado.
// RN-AT3  A quién se avisa lo decide `flito-tickets.avisos.ts`.
import type { TipoAvisoTicket } from '@operaciones/shared-types';
import { flitoAvisosUsuario } from '../../db/schema.js';
import type { db } from '../../db/client.js';

type Conexion = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface AvisoTicket { usuarioId: number; tipo: TipoAvisoTicket; clave: string; ticketId: string | null; cantidad?: number }

export async function encolarAvisosTicket(en: Conexion, avisos: readonly AvisoTicket[]): Promise<void> {
  if (avisos.length === 0) return;
  // Orden fijo por usuario: dos procesos que insertan los mismos avisos no se bloquean entre sí.
  const filas = [...avisos].sort((a, b) => a.usuarioId - b.usuarioId || a.clave.localeCompare(b.clave)).map((a) => ({
    usuarioId: a.usuarioId, tipo: a.tipo, clave: a.clave, refTipo: a.ticketId ? 'ticket' as const : null, refId: a.ticketId, cantidad: a.cantidad ?? null,
  }));
  await en.insert(flitoAvisosUsuario).values(filas).onConflictDoNothing();
}
