// Lo que un ticket muestra hacia fuera (Épica #15202, §5 «Estado público»). Función con mapa exhaustivo, no columna: un
// estado interno nuevo no compila hasta decidir qué se publica.
import type { TicketEstado, TicketEstadoPublico } from '@operaciones/shared-types';

/** «En espera» se publica como `en_gestion`: diría que FLIT depende de un tercero o de una respuesta. */
const ESTADO_PUBLICO: Readonly<Record<TicketEstado, TicketEstadoPublico>> = {
  nuevo: 'recibido',
  en_gestion: 'en_gestion',
  en_espera: 'en_gestion',
  resuelto: 'resuelto',
};

export const estadoPublico = (estado: TicketEstado): TicketEstadoPublico => ESTADO_PUBLICO[estado];
