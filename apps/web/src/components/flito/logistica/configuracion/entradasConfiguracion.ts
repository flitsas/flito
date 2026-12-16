// Menú «Configuración» de Logística (Épica #15021, bloque 5; spec §6.3, D-B5-5). Una línea por entrada, en el orden
// del menú; cada una con la condición de la pestaña de antes (spec §4.1), mudada de `FlitoLogistica.tsx`. Sin ninguna
// visible, el botón no se pinta. Cada entrada vive en `/flito/logistica/configuracion/<id>`.
import { RUTA_CONSOLA_LOGISTICA } from '@operaciones/shared-types';
import type { NombreIcono } from '../../../flit/kit/Icono';
import type { CapacidadesLogistica } from '../etapas/etapasLogistica';

export interface EntradaConfiguracion {
  id: string;
  nombre: string;
  /** La línea del menú; en la sub-vista, la línea de su cabecera. */
  detalle: string;
  icono: NombreIcono;
  visible: (c: CapacidadesLogistica) => boolean;
}

export const ENTRADAS_CONFIGURACION: readonly EntradaConfiguracion[] = [
  // Quien veía el acordeón de «Hoy»; edita con `logistica.recogida.operar` sin enlace (el coordinador, en solo lectura).
  { id: 'parametros', nombre: 'Parámetros y festivos', detalle: 'Días de alerta, tipos con placa, organismos en ruta y festivos.', icono: 'calendario', visible: (c) => c.puedeVerRecogida },
  // Épica #15055, B1a (ADR-0063): el catálogo de documentos que se recogen; misma función que Motivos.
  { id: 'documentos-recogida', nombre: 'Documentos que se recogen', detalle: 'Qué recoge el mensajero y qué va por defecto.', icono: 'documento', visible: (c) => c.puedeGestionarMotivos },
  { id: 'motivos', nombre: 'Motivos de viaje', detalle: 'Por qué un documento pasa por FLIT y por qué se cobra otro viaje.', icono: 'lista', visible: (c) => c.puedeGestionarMotivos },
  { id: 'viajes-adicionales', nombre: 'Viajes adicionales', detalle: 'Cargar viajes extra por placa, con su valor.', icono: 'ruta', visible: (c) => c.puedeViajesAdicionales },
  // B4-UI: la libreta de direcciones de entrega, antes pestaña de la consola (D2); edita con `logistica.direcciones.gestionar`.
  { id: 'direcciones', nombre: 'Direcciones de entrega', detalle: 'La libreta de direcciones de cada compañía.', icono: 'marcador', visible: (c) => c.puedeVerDirecciones },
];

export const rutaConfiguracion = (id: string) => `${RUTA_CONSOLA_LOGISTICA}/configuracion/${id}`;

export const entradasVisibles = (c: CapacidadesLogistica) => ENTRADAS_CONFIGURACION.filter((e) => e.visible(c));
