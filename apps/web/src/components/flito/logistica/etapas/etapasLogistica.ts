// Consola de Logística por etapas (Épica #15021, bloque 5; spec §4, delta §9.2). Las condiciones de cada etapa y de
// cada acción son las de las pestañas de antes, MUDADAS de `FlitoLogistica.tsx` (no se reinventan). Cada pestaña de
// antes tiene su lugar (spec §4.1): ninguna función se pierde.
import { ETAPAS_LOGISTICA, RUTA_CONSOLA_LOGISTICA, type EtapaLogistica, type TipoEnlace } from '@operaciones/shared-types';
import { FUNCION_RESOLVER_TRAMITE } from '../bandeja/tipos';
import { FUNCION_RECOGIDA_VER } from '../hoy/piezasHoy';
import { FUNCION_FLIT_RECIBIR } from '../en-camino/SeccionEnCamino';
import { FN_DIRECCIONES } from '../direcciones/direccionesUi';
import type { PermisosActas } from '../TabActas';

export interface CapacidadesLogistica {
  esProveedor: boolean;
  esCompania: boolean;
  conEnlace: boolean;
  permisosActas: PermisosActas;
  puedeNovedad: boolean;
  puedeVerDocumento: boolean;
  puedePdf: boolean;
  /** HU #14116 / #14123: «Recogido, sin viaje» (antes la pestaña Viajes). */
  puedeRegistrarViaje: boolean;
  /** HU #14149: la tarjeta y la bandeja de licencias pendientes (antes la pestaña LT pendientes). */
  puedeResolverLt: boolean;
  /** HU #14120: «Configuración › Motivos de viaje». */
  puedeGestionarMotivos: boolean;
  /** «Ver viajes adicionales» del muro: abre el detalle del trámite, que el API sirve con `documento.ver`. */
  puedeVerViajes: boolean;
  /** «Configuración › Viajes adicionales». */
  puedeViajesAdicionales: boolean;
  /** B4-UI: «Configuración › Direcciones de entrega» (antes la pestaña de la consola); sin enlace o proveedor. */
  puedeVerDirecciones: boolean;
  /** HU #14125: «Entregas › Todos los viajes» (`TabEntregas`). */
  puedeVerEntregas: boolean;
  /** «Anular viaje» de `TabEntregas`: sin la función, el resumen de «Todos los viajes» no lo ofrece. */
  puedeAnularViaje: boolean;
  /** «Historial › Todos los trámites aprobados» (`TabTramites`). */
  puedeVerTramites: boolean;
  puedeListarActas: boolean;
  puedeFiltrar: boolean;
  /** «Hoy» y «Configuración › Parámetros y festivos» (quien veía el acordeón). Sin enlace o proveedor. */
  puedeVerRecogida: boolean;
  /** Editar los parámetros, organismos y festivos (lo que pedía el acordeón de «Hoy»). */
  puedeOperarRecogida: boolean;
  /** «En camino» y «En FLIT» (B3U): `logistica.consola.ver`, sin enlace o proveedor. */
  puedeVerFlit: boolean;
  /** La búsqueda de «Historial» (P-B5-5): el contrato excluye a la compañía (`soloSinEnlaceOProveedor`). */
  puedeBuscarHistorial: boolean;
  /** «Cuenta» (ADR-0064): el muro cruza compañías, así que el API lo sirve solo a usuarios sin enlace. */
  puedeVerCuenta: boolean;
  /**
   * «Mes del proveedor» (ADR-0065 PR 2): `finanzas.reporte_costos.ver`, sin enlace. Financiera entra solo aquí.
   * Un 403 quita el mes; el muro sigue si `puedeVerCuenta`.
   */
  puedeVerMes: boolean;
  /** Columna y menú de viajes adicionales en el muro (`logistica.viajes.ver`). */
  puedeVerViajesMuro: boolean;
}

export function capacidadesLogistica(hasFuncion: (f: string) => boolean, tipoEnlace: TipoEnlace | null): CapacidadesLogistica {
  const esProveedor = tipoEnlace === 'proveedor';
  // `/mios` responde 'ninguno' a quien no tiene enlace: es un valor, no un vacío.
  const conEnlace = !!tipoEnlace && tipoEnlace !== 'ninguno';
  const consolaVer = hasFuncion('logistica.consola.ver');
  return {
    esProveedor,
    esCompania: tipoEnlace === 'compania',
    conEnlace,
    // Gate por función (reemplaza a `lote.cerrar`, que el proveedor no tiene).
    permisosActas: {
      ver: hasFuncion('logistica.actas.ver'),
      // D7: `POST /actas/:id/despachar` da 403 al enlace compañía, aunque tenga la función.
      despachar: hasFuncion('logistica.actas.despachar') && tipoEnlace !== 'compania',
      devolver: hasFuncion('logistica.actas.devolver'),
      // Épica #15021: el acta de paquetería no tiene mensajero, así que el API solo deja devolverla con esta función.
      operarAjenas: hasFuncion('logistica.actas.operar_ajenas'),
      // B3U D4: «Recibir en «En camino»» lleva a esa etapa (sustituye a «Firmar llegada»). Recibir en FLIT es solo sin
      // enlace; la etapa, además, tiene que verse (lo comprueba «Entregas» con las etapas perdidas por 403).
      recibirEnCamino: hasFuncion(FUNCION_FLIT_RECIBIR) && !conEnlace && consolaVer,
      // Épica #15021 (P7, P13): con sesión y solo sin enlace la primera; la segunda, también el proveedor (como la ruta).
      entregarTransportadora: hasFuncion('logistica.actas.entregar') && !conEnlace,
      anularProgramacion: hasFuncion('logistica.traslado.anular') && tipoEnlace !== 'compania',
    },
    puedeNovedad: hasFuncion('logistica.documento.reportar_novedad'),
    puedeVerDocumento: hasFuncion('logistica.documento.ver'),
    puedePdf: hasFuncion('logistica.actas.descargar'),
    // H3: sin regla por rol, sin exigir `consola.filtrar`.
    puedeRegistrarViaje: hasFuncion('logistica.traslado.registrar'),
    puedeResolverLt: hasFuncion(FUNCION_RESOLVER_TRAMITE) && !esProveedor,
    puedeGestionarMotivos: hasFuncion('logistica.motivos.gestionar') && !esProveedor,
    puedeVerViajes: hasFuncion('logistica.viajes.ver') && hasFuncion('logistica.documento.ver'),
    puedeViajesAdicionales: hasFuncion('logistica.viajes.registrar') && !esProveedor,
    puedeVerEntregas: consolaVer,
    puedeAnularViaje: hasFuncion('logistica.traslado.anular'),
    puedeVerTramites: consolaVer,
    puedeListarActas: hasFuncion('logistica.actas.listar'),
    puedeFiltrar: hasFuncion('logistica.consola.filtrar'),
    // Épica #15021: el API sirve la recogida a usuarios sin enlace y al proveedor (`soloSinEnlaceOProveedor`).
    puedeVerRecogida: hasFuncion(FUNCION_RECOGIDA_VER) && (!conEnlace || esProveedor),
    // Lo mismo que pide «Hoy» para mandar a recoger (`…operar`, el API exige además usuario sin enlace).
    puedeOperarRecogida: hasFuncion('logistica.recogida.operar') && !conEnlace,
    puedeVerFlit: consolaVer && (!conEnlace || esProveedor),
    puedeBuscarHistorial: consolaVer && (!conEnlace || esProveedor),
    puedeVerCuenta: hasFuncion(FUNCION_RECOGIDA_VER) && !conEnlace,
    puedeVerMes: hasFuncion('finanzas.reporte_costos.ver') && !conEnlace,
    puedeVerViajesMuro: hasFuncion('logistica.viajes.ver') && !conEnlace,
    // B4-UI (`soloSinEnlaceOProveedor`), la guarda de su pestaña de antes.
    puedeVerDirecciones: hasFuncion(FN_DIRECCIONES.ver) && (!conEnlace || esProveedor),
  };
}

interface DefEtapa {
  etiqueta: string;
  /** `false`: sigue marcada en sus sub-rutas (`/hoy/licencias-pendientes`, `/entregas/cerradas`). */
  end: boolean;
  visible: (c: CapacidadesLogistica) => boolean;
}

/** El mapa de etapas (spec §4.1 y §4.2), en el orden de la tira. */
export const ETAPAS: Record<EtapaLogistica, DefEtapa> = {
  // La tarjeta de licencias pendientes vive en «Hoy» (spec §4.1): quien solo resuelve licencias no la pierde.
  hoy: { etiqueta: 'Hoy', end: false, visible: (c) => c.puedeVerRecogida || c.puedeResolverLt },
  // «Recogido, sin viaje» (la pestaña Viajes de antes) vive aquí: con `traslado.registrar` la etapa se ve.
  'en-camino': { etiqueta: 'En camino', end: true, visible: (c) => c.puedeVerFlit || c.puedeRegistrarViaje },
  'en-flit': { etiqueta: 'En FLIT', end: true, visible: (c) => c.puedeVerFlit },
  // Las actas vivas y cerradas (`actas.listar`) y «Todos los viajes» (`consola.ver`).
  entregas: { etiqueta: 'Entregas', end: false, visible: (c) => c.puedeListarActas || c.puedeVerEntregas },
  historial: { etiqueta: 'Historial', end: true, visible: (c) => c.puedeVerTramites },
  // ADR-0064 (B2) + ADR-0065 PR 2: muro y mes del proveedor; `end: false` por `/cuenta/mes`.
  cuenta: { etiqueta: 'Cuenta', end: false, visible: (c) => c.puedeVerCuenta || c.puedeVerMes },
};

export const rutaEtapa = (e: EtapaLogistica) => `${RUTA_CONSOLA_LOGISTICA}/${e}`;

/** Las etapas visibles, en orden, sin las que respondieron 403 con la página abierta (regla 2). */
export function etapasVisibles(c: CapacidadesLogistica, perdidas: ReadonlySet<EtapaLogistica>): EtapaLogistica[] {
  return ETAPAS_LOGISTICA.filter((e) => ETAPAS[e].visible(c) && !perdidas.has(e));
}

/** La etapa de una ruta de la consola (`/flito/logistica/entregas/cerradas` → `entregas`), o `null`. */
export function etapaDeRuta(pathname: string): EtapaLogistica | null {
  const resto = pathname.startsWith(RUTA_CONSOLA_LOGISTICA) ? pathname.slice(RUTA_CONSOLA_LOGISTICA.length) : '';
  const primera = resto.split('/').filter(Boolean)[0] ?? '';
  return (ETAPAS_LOGISTICA as readonly string[]).includes(primera) ? (primera as EtapaLogistica) : null;
}
