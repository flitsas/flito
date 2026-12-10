// Cliente HTTP de la torre de control del cliente por enlace sin login (Épica #14682, B2; diseño §8).
//
// No usa `api.ts` a propósito: quien abre el enlace no tiene sesión, así que aquí no hay Bearer ni `endSession`
// (un 401 no debe sacar a nadie a /login). Regla 8 de AGENTS: ningún componente hace `fetch`; todo pasa por aquí.
//
// Ley 1581 / AGENTS §14: el token viaja SOLO en el body (nunca en path ni query) y la placa de la búsqueda también.
// Nada de este módulo escribe en consola: ni el token ni las respuestas.
import {
  MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE,
  MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE,
  type ConsultaTorreClienteBody,
  type DetalleTorreClienteBody,
  type ErrorTorreClienteDto,
  type RespuestaTorreCliente,
  type ResultadoDetalleTorreCliente,
} from '@operaciones/shared-types';

const BASE = '/api';
const TIMEOUT_MS = 90_000;

export type TipoErrorTorreCliente =
  | 'enlace_no_valido'
  | 'demasiadas_consultas'
  | 'no_disponible'
  | 'rango_excedido'
  | 'datos_invalidos'
  | 'filas_excedidas'
  | 'tiempo_agotado'
  | 'sin_conexion'
  | 'desconocido';

/** Copy pulido por tipo (tono usted). Nunca se muestra el cuerpo crudo del API. */
const MENSAJES: Record<TipoErrorTorreCliente, string> = {
  enlace_no_valido: MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE,
  demasiadas_consultas: 'Demasiadas consultas seguidas. Espere un minuto e intente de nuevo.',
  no_disponible: MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE,
  rango_excedido: 'El periodo no puede pasar de 24 meses. Elija un rango más corto.',
  datos_invalidos: 'Revise las fechas o la placa e intente de nuevo.',
  filas_excedidas: 'La lista es demasiado grande para mostrarla. Elija un periodo más corto.',
  tiempo_agotado: 'La consulta tardó demasiado. Intente de nuevo en un momento.',
  sin_conexion: 'No pudimos conectar con FLITO. Revise su conexión e intente de nuevo.',
  desconocido: 'No pudimos cargar la torre de control. Intente de nuevo en un momento.',
};

export class ErrorTorreClientePublica extends Error {
  readonly tipo: TipoErrorTorreCliente;
  constructor(tipo: TipoErrorTorreCliente) {
    super(MENSAJES[tipo]);
    this.name = 'ErrorTorreClientePublica';
    this.tipo = tipo;
  }
}

async function leerCuerpoError(res: Response): Promise<ErrorTorreClienteDto | null> {
  try {
    return (await res.json()) as ErrorTorreClienteDto;
  } catch {
    return null;
  }
}

async function tipoPorEstado(res: Response): Promise<TipoErrorTorreCliente> {
  if (res.status === 404) return 'enlace_no_valido';
  if (res.status === 429) return 'demasiadas_consultas';
  if (res.status === 503) return 'no_disponible';
  const cuerpo = await leerCuerpoError(res);
  if (res.status === 400) return cuerpo?.motivo === 'RANGO_EXCEDIDO' ? 'rango_excedido' : 'datos_invalidos';
  if (res.status === 422) return 'filas_excedidas';
  return 'desconocido';
}

async function post<T>(ruta: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  let porTiempo = false;
  const reloj = setTimeout(() => { porTiempo = true; ctrl.abort(); }, TIMEOUT_MS);
  const alAbortarFuera = () => ctrl.abort();
  signal?.addEventListener('abort', alAbortarFuera, { once: true });
  try {
    let res: Response;
    try {
      res = await fetch(`${BASE}${ruta}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: ctrl.signal,
      });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new ErrorTorreClientePublica(porTiempo ? 'tiempo_agotado' : 'sin_conexion');
    }
    if (!res.ok) throw new ErrorTorreClientePublica(await tipoPorEstado(res));
    try {
      return (await res.json()) as T;
    } catch {
      throw new ErrorTorreClientePublica('desconocido');
    }
  } finally {
    clearTimeout(reloj);
    signal?.removeEventListener('abort', alAbortarFuera);
  }
}

/** `POST /api/public/torre-cliente/consultar`. Sin `desde`/`hasta` el API usa el mes en curso de Bogotá. */
export function consultarTorreCliente(body: ConsultaTorreClienteBody, signal?: AbortSignal): Promise<RespuestaTorreCliente> {
  return post<RespuestaTorreCliente>('/public/torre-cliente/consultar', body, signal);
}

/** `POST /api/public/torre-cliente/detalle`. Reenvía el `PedidoDetalleTorreCliente` de la cifra tal cual. */
export function detalleTorreCliente(body: DetalleTorreClienteBody, signal?: AbortSignal): Promise<ResultadoDetalleTorreCliente> {
  return post<ResultadoDetalleTorreCliente>('/public/torre-cliente/detalle', body, signal);
}

/** Error de la consulta pasado a copy pulido; un `AbortError` propio devuelve `null` (no hay nada que mostrar). */
export function mensajeErrorTorreCliente(e: unknown): { tipo: TipoErrorTorreCliente; mensaje: string } | null {
  if (e instanceof ErrorTorreClientePublica) return { tipo: e.tipo, mensaje: e.message };
  if (e instanceof DOMException && e.name === 'AbortError') return null;
  return { tipo: 'desconocido', mensaje: MENSAJES.desconocido };
}
