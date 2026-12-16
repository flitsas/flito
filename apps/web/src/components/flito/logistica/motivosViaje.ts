// Épica #15055, B3 (ADR-0065) — el catálogo «Motivos de viaje» (antes «Motivos de llegada»; la ruta del API conserva su
// nombre): por qué un documento pasa por FLIT y por qué se cobra un viaje adicional. Cada motivo dice dónde se usa.
import type { MotivoLlegadaDto } from '@operaciones/shared-types';

export const RUTA_MOTIVOS = '/flito/logistica/motivos-llegada';

/** La línea de la página (la usa `SubvistaConfiguracion`), más precisa que la del menú. */
export const LINEA_MOTIVOS =
  'Por qué un documento pasa por FLIT y por qué se cobra un viaje adicional. Se ofrecen en el orden de esta lista.';

type Usos = Pick<MotivoLlegadaDto, 'usaEnLlegada' | 'usaEnViajeAdicional'>;

/** La columna «Se usa». */
export function textoUso(m: Usos): string {
  if (m.usaEnLlegada && m.usaEnViajeAdicional) return 'En los dos';
  return m.usaEnLlegada ? 'Al pasar por FLIT' : 'En viajes adicionales';
}

const DONDE = (m: Usos, losDos: string) =>
  (m.usaEnLlegada && m.usaEnViajeAdicional ? losDos : m.usaEnLlegada ? 'al pasar por FLIT' : 'en viajes adicionales');

export const textoDesactivar = (m: Usos & { nombre: string }) =>
  `Si desactiva «${m.nombre}», no se podrá elegir ${DONDE(m, 'en ninguno de los dos')}. Lo ya registrado lo conserva.`;
export const textoActivar = (m: Usos & { nombre: string }) =>
  `«${m.nombre}» se podrá elegir de nuevo ${DONDE(m, 'al pasar por FLIT y en viajes adicionales')}.`;
