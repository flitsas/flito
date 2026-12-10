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
  type ExportarDetalleTorreClienteBody,
  type ExportarTorreClienteBody,
  type RespuestaTorreCliente,
  type ResultadoDetalleTorreCliente,
} from '@operaciones/shared-types';
// Solo el ayudante PURO que lee el nombre del `Content-Disposition` (ya exportado): ni Bearer ni `endSession` entran.
import { nombreDeContentDisposition } from './api';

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

/** El `fetch` público, con el tope de tiempo y el error traducido; `Accept` es lo único que cambia entre JSON y libro. */
async function pedir<T>(ruta: string, body: unknown, accept: string, leer: (res: Response) => Promise<T>, signal?: AbortSignal): Promise<T> {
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
        headers: { 'Content-Type': 'application/json', Accept: accept },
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
      return await leer(res);
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new ErrorTorreClientePublica(porTiempo ? 'tiempo_agotado' : 'desconocido');
    }
  } finally {
    clearTimeout(reloj);
    signal?.removeEventListener('abort', alAbortarFuera);
  }
}

function post<T>(ruta: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return pedir<T>(ruta, body, 'application/json', async (res) => (await res.json()) as T, signal);
}

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * El patrón de `entregarArchivo` de `api.ts`, replicado aquí para no crecer el chunk de entrada (`/login`): ancla
 * adjunta al documento, clic, y la URL del blob se libera DESPUÉS de ceder el turno, no en la misma vuelta del clic.
 */
function entregarArchivo(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Descarga el libro: el nombre lo pone el SERVIDOR (`Content-Disposition`) y la URL del blob se libera DESPUÉS de la
 * descarga (`entregarArchivo`). Un cuerpo que no es libro (un error vestido de 200) no se entrega: se lanza.
 */
async function descargar(ruta: string, body: unknown, respaldo: string): Promise<string> {
  const { blob, nombre } = await pedir(ruta, body, MIME_XLSX, async (res) => {
    const tipo = res.headers.get('content-type') ?? '';
    if (!tipo.includes('spreadsheet') && !tipo.includes('octet-stream')) throw new Error('no es un libro');
    const declarado = nombreDeContentDisposition(res.headers.get('content-disposition'));
    return { blob: await res.blob(), nombre: declarado && /\.xlsx$/i.test(declarado) ? declarado : respaldo };
  });
  entregarArchivo(blob, nombre);
  return nombre;
}

/** `POST /api/public/torre-cliente/exportar`: el libro completo del rango vigente. Devuelve el nombre del archivo. */
export function exportarTorreCliente(body: ExportarTorreClienteBody): Promise<string> {
  return descargar('/public/torre-cliente/exportar', body, 'torre-cliente.xlsx');
}

/** `POST /api/public/torre-cliente/detalle/exportar`: el corte del panel (origen, corte, `hoy`, rango y placa). */
export function exportarDetalleTorreCliente(body: ExportarDetalleTorreClienteBody): Promise<string> {
  return descargar('/public/torre-cliente/detalle/exportar', body, 'torre-cliente-detalle.xlsx');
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

/** Copy de los errores del Excel (UX §5.4 y §9.2): otro tono que el de la consulta, nunca el cuerpo crudo. */
const MENSAJES_EXCEL: Partial<Record<TipoErrorTorreCliente, string>> = {
  demasiadas_consultas: 'Ya descargó varios Excel seguidos. Espere unos minutos e intente de nuevo.',
  filas_excedidas: 'Esta lista tiene más de 10.000 filas y no cabe en un Excel. Acorte el periodo e intente de nuevo.',
  tiempo_agotado: 'El Excel tardó demasiado. Acorte el periodo e intente de nuevo.',
  enlace_no_valido: 'Este enlace ya no está disponible. Recargue la página para ver el estado de la torre.',
  rango_excedido: MENSAJES.rango_excedido,
};
const EXCEL_GENERICO = 'No pudimos generar el Excel. Intente de nuevo en un momento.';

/** Error de una descarga pasado a copy pulido. `reintentable` = otro intento puede salir distinto (red, 503). */
export function mensajeErrorExcelTorreCliente(e: unknown): { mensaje: string; reintentable: boolean } {
  const tipo = e instanceof ErrorTorreClientePublica ? e.tipo : 'desconocido';
  const mensaje = MENSAJES_EXCEL[tipo];
  return mensaje ? { mensaje, reintentable: false } : { mensaje: EXCEL_GENERICO, reintentable: true };
}
