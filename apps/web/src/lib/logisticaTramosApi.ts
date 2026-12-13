// Épica #15021, B3U-b — cliente de «En camino» y «En FLIT» (`/api/flito/logistica/flit`, router de N2) y de las dos
// acciones de «Actas» que cuelgan de ellas. Contrato: `packages/shared-types/src/flito-logistica-tramos.ts` (G1–G9,
// G15) y el delta `docs/diseno/epica-15021-n2-b3u-delta.md` §3.
//
// Todo pasa por `api.ts` (Bearer, timeout y cierre de sesión): nada de `fetch` suelto. En la URL solo van uuid o el id
// entero interno de la compañía (AGENTS §14): placas, llaves e ids de documento viajan en el body. Las escrituras llevan
// `Idempotency-Key` (`api.post` admite cabeceras extra). Lo importan solo componentes lazy: la consola y, desde B3U-c, el
// panel «Viajes de logística» del Reporte de costos (R10).
import type {
  AplicarTarifaCuerpo, AplicarTarifaDto, EnCaminoDto, EnFlitDto, EntregadoTransportadoraDto, MensajerosEntregaDto,
  ProgramarEntregaCuerpo, RecepcionCorreoCuerpo, RecepcionDto, RecibirEnFlitCuerpo, SalidaExternaCuerpo, TrasladoCreadoDto,
} from '@operaciones/shared-types';
import { api, ApiError } from './api';
import { describirErrorFlit, type AccionFlit, type ContextoErrorFlit, type ErrorFlitUi } from './tramos';
import { nuevaKey } from './viajesCliente';

const BASE = '/flito/logistica/flit';
const LOGISTICA = '/flito/logistica';
const conClave = (clave: string) => ({ 'Idempotency-Key': clave });
const enRuta = (id: string | number) => encodeURIComponent(String(id));

/**
 * Una lectura que no trae la forma del contrato (un proxy, una respuesta vacía) se trata como error de red: la vista
 * muestra su error con «Reintentar» en vez de romperse al leer `grupos`.
 */
function conGrupos<T extends { grupos: unknown }>(d: T, extra?: (d: T) => boolean): T {
  if (!d || typeof d !== 'object' || !Array.isArray(d.grupos) || (extra && !extra(d))) {
    throw new ApiError(0, 'Respuesta sin la forma esperada');
  }
  return d;
}

/** `GET /en-camino`: grupos por mensajero y lo que se espera por correo (`no-store`). */
export function obtenerEnCamino(): Promise<EnCaminoDto> {
  return api.get<EnCaminoDto>(`${BASE}/en-camino`).then((d) => conGrupos(d, (x) => Array.isArray(x.porCorreo)));
}

/** `POST /recepciones`: lo que trae un mensajero, con las excepciones «No llegó». Solo sin enlace. */
export function recibirDeMensajero(cuerpo: RecibirEnFlitCuerpo, clave: string): Promise<RecepcionDto> {
  return api.post<RecepcionDto>(`${BASE}/recepciones`, cuerpo, conClave(clave));
}

/** `POST /recepciones/correo`: todo o nada, un costo por compañía. Solo sin enlace. */
export function recibirPorCorreo(cuerpo: RecepcionCorreoCuerpo, clave: string): Promise<RecepcionDto> {
  return api.post<RecepcionDto>(`${BASE}/recepciones/correo`, cuerpo, conClave(clave));
}

/** `GET /en-flit`: lo que espera en FLIT, por compañía (`no-store`). Al proveedor, sin tarifa. */
export function obtenerEnFlit(): Promise<EnFlitDto> {
  return api.get<EnFlitDto>(`${BASE}/en-flit`).then((d) => conGrupos(d));
}

/** `GET /companias/:companiaId/mensajeros`: los de FLITO y los del proveedor de la compañía (R13). */
export function mensajerosDeEntrega(companiaId: number): Promise<MensajerosEntregaDto> {
  return api.get<MensajerosEntregaDto>(`${BASE}/companias/${enRuta(companiaId)}/mensajeros`).then((d) => {
    if (!d || !Array.isArray(d.mensajeros)) throw new ApiError(0, 'Respuesta sin la forma esperada');
    return d;
  });
}

/** `POST /entregas-programadas`: tramo FLIT → cliente `registrado` (sin tarifa no bloquea, P12). */
export function programarEntrega(cuerpo: ProgramarEntregaCuerpo, clave: string): Promise<TrasladoCreadoDto> {
  return api.post<TrasladoCreadoDto>(`${BASE}/entregas-programadas`, cuerpo, conClave(clave));
}

/** `POST /salidas-externas`: paquetería (queda en tránsito) o un tercero que firma. Solo sin enlace. */
export function registrarSalidaExterna(cuerpo: SalidaExternaCuerpo, clave: string): Promise<TrasladoCreadoDto> {
  return api.post<TrasladoCreadoDto>(`${BASE}/salidas-externas`, cuerpo, conClave(clave));
}

/** `POST /traslados/:id/entregado-transportadora` (P7): cierra el envío de paquetería en tránsito. */
export function confirmarEntregaTransportadora(trasladoId: string, clave: string): Promise<EntregadoTransportadoraDto> {
  return api.post<EntregadoTransportadoraDto>(`${BASE}/traslados/${enRuta(trasladoId)}/entregado-transportadora`, {}, conClave(clave));
}

/**
 * `POST /api/flito/logistica/traslados/:id/despachar` con sesión (AC8, P15): sin firma ni nombre, el servidor deja la
 * firma `modo = 'sesion'` con el usuario. Es la ruta del viaje, que ya admite la firma opcional.
 */
export function despacharConSesion(trasladoId: string, mensajeroId: number, clave: string): Promise<unknown> {
  return api.post<unknown>(`${LOGISTICA}/traslados/${enRuta(trasladoId)}/despachar`, { mensajeroId }, conClave(clave));
}

/**
 * `POST /api/flito/logistica/traslados/:id/anular` (P13): la ruta de hoy, que pasa por `conIdempotencia`; desde FLIT, los
 * documentos vuelven a «En FLIT». Como las demás escrituras, con `Idempotency-Key` (`crearClaveIdempotente`).
 */
export function anularProgramacion(trasladoId: string, motivo: string, clave: string): Promise<unknown> {
  return api.post<unknown>(`${LOGISTICA}/traslados/${enRuta(trasladoId)}/anular`, { motivo }, conClave(clave));
}

/**
 * `POST /lineas/aplicar-tarifa` (G9, D7): las líneas `sin_tarifa` toman la tarifa vigente AL APLICAR (C2). La respuesta
 * dice cuántas se aplicaron, cuáles siguen sin vigencia y cuáles no se tocaron. Solo sin enlace.
 */
export function aplicarTarifa(cuerpo: AplicarTarifaCuerpo, clave: string): Promise<AplicarTarifaDto> {
  return api.post<AplicarTarifaDto>(`${BASE}/lineas/aplicar-tarifa`, cuerpo, conClave(clave));
}

/** Copy por `codigo` de un error de estas rutas (nunca el texto crudo del servidor). */
export function errorFlit(e: unknown, accion: AccionFlit, ctx?: ContextoErrorFlit): ErrorFlitUi {
  if (e instanceof ApiError) return describirErrorFlit(e.status, e.rawDetails, accion, ctx);
  return describirErrorFlit(0, null, accion, ctx);
}

/**
 * Una `Idempotency-Key` por intento de confirmar. Si el usuario reintenta el MISMO envío tras un fallo de red o de
 * servidor, se reusa (la réplica devuelve la misma respuesta); si el cuerpo cambia, o tras un rechazo o un éxito, se
 * abre otra. Vive en un `useRef` del modal.
 */
export interface ClaveIdempotente {
  para: (cuerpo: unknown) => string;
  olvidar: () => void;
}

export function crearClaveIdempotente(): ClaveIdempotente {
  let firma: string | null = null;
  let clave = '';
  return {
    para(cuerpo) {
      const f = JSON.stringify(cuerpo);
      if (f !== firma) { firma = f; clave = nuevaKey(); }
      return clave;
    },
    olvidar() { firma = null; },
  };
}
