// Épica #14911 (ADR-0061) — Cliente de «Cliente 360» (`/api/flito/clientes-360`, solo lectura). Contrato en
// `packages/shared-types/src/flito-clientes-360.ts`; diseño `docs/diseno/epica-14911-clientes-360-informes.md` §2.3.
//
// Ley 1581 / AGENTS §14: en el path solo viaja el id opaco del cliente; el rango, el pedido de detalle y la placa van
// en el BODY. Todo pasa por `api.ts` (Bearer, timeout y cierre de sesión del cliente único): nada de `fetch` suelto.
// Los errores se traducen a copy pulido (tono usted): nunca se muestra el cuerpo crudo del API.
import type {
  ConsultaFicha360Body, DetalleFicha360Body, FilaRutinaCliente360, GuardarFilaRutinaBody, ListaClientes360,
  RespuestaFicha360, ResultadoDetalleTorreCliente, RutinaCliente360,
} from '@operaciones/shared-types';
import { api, ApiError } from './api';

const BASE = '/flito/clientes-360';

/** `GET /clientes`: la lista entera (el combobox filtra en el navegador; ningún nombre viaja como filtro). */
export function listarClientes360(): Promise<ListaClientes360> {
  return api.get<ListaClientes360>(`${BASE}/clientes`);
}

/** `POST /clientes/:clienteId/ficha`. Sin `desde`/`hasta` el API usa el periodo por defecto del motor. */
export function consultarFicha360(clienteId: number, body: ConsultaFicha360Body): Promise<RespuestaFicha360> {
  return api.post<RespuestaFicha360>(`${BASE}/clientes/${clienteId}/ficha`, body);
}

/** `POST /clientes/:clienteId/detalle`: el pedido de la cifra tal cual, sin token (registra el acceso PII en el API). */
export function detalleFicha360(clienteId: number, body: DetalleFicha360Body): Promise<ResultadoDetalleTorreCliente> {
  return api.post<ResultadoDetalleTorreCliente>(`${BASE}/clientes/${clienteId}/detalle`, body);
}

// ── «Su día en Operaciones» (PR b, §2.8 Opción 2) ──────────────────────────────────────────────────────────────

/** `GET /clientes/:clienteId/rutina`: manuales + automáticas en su sobre `ok | error`. */
export function listarRutina(clienteId: number): Promise<RutinaCliente360> {
  return api.get<RutinaCliente360>(`${BASE}/clientes/${clienteId}/rutina`);
}

/** `PUT /clientes/:clienteId/rutina`: sin `id` crea, con `id` edita. 422 `RUTINA_LLENA` al pasar el tope. */
export function guardarFilaRutina(clienteId: number, body: GuardarFilaRutinaBody): Promise<FilaRutinaCliente360> {
  return api.put<FilaRutinaCliente360>(`${BASE}/clientes/${clienteId}/rutina`, body);
}

/** `DELETE /clientes/:clienteId/rutina/:filaId` (borrado lógico) → 204. */
export function borrarFilaRutina(clienteId: number, filaId: string): Promise<void> {
  return api.delete<void>(`${BASE}/clientes/${clienteId}/rutina/${encodeURIComponent(filaId)}`);
}

/** Error de una escritura de la rutina: tope alcanzado, fila que otra persona borró, u otro. */
export function errorRutina(e: unknown): 'llena' | 'no_encontrada' | 'otro' {
  if (!(e instanceof ApiError)) return 'otro';
  const cuerpo = (e.rawDetails && typeof e.rawDetails === 'object' ? e.rawDetails : {}) as { error?: unknown };
  if (e.status === 422 && cuerpo.error === 'RUTINA_LLENA') return 'llena';
  if (e.status === 404) return 'no_encontrada';
  return 'otro';
}

export type TipoErrorClientes360 =
  | 'no_encontrado' | 'sin_permiso' | 'rango_excedido' | 'datos_invalidos' | 'no_disponible' | 'tiempo_agotado'
  | 'sin_conexion' | 'desconocido';

const MENSAJES: Record<TipoErrorClientes360, string> = {
  no_encontrado: 'No encontramos este cliente.',
  sin_permiso: 'Su usuario no tiene permiso para ver esta información. Pídalo al administrador.',
  rango_excedido: 'El periodo no puede pasar de 24 meses. Elija un rango más corto.',
  datos_invalidos: 'Revise las fechas o la placa e intente de nuevo.',
  no_disponible: 'Esta información no está disponible ahora. Intente de nuevo en unos minutos.',
  tiempo_agotado: 'La consulta tardó demasiado. Intente de nuevo en un momento.',
  sin_conexion: 'No pudimos conectar con FLITO. Revise su conexión e intente de nuevo.',
  desconocido: 'No pudimos cargar esta información. Intente de nuevo en un momento.',
};

/** Error del API pasado a tipo + copy pulido. */
export function errorClientes360(e: unknown): { tipo: TipoErrorClientes360; mensaje: string } {
  const tipo = tipoDeError(e);
  return { tipo, mensaje: MENSAJES[tipo] };
}

function tipoDeError(e: unknown): TipoErrorClientes360 {
  if (!(e instanceof ApiError)) return 'desconocido';
  const cuerpo = (e.rawDetails && typeof e.rawDetails === 'object' ? e.rawDetails : {}) as { motivo?: unknown; codigo?: unknown; error?: unknown };
  const marca = [cuerpo.motivo, cuerpo.codigo, cuerpo.error].filter((x): x is string => typeof x === 'string').join(' ');
  if (e.status === 0) return /tard/i.test(e.message) ? 'tiempo_agotado' : 'sin_conexion';
  if (e.status === 404) return 'no_encontrado';
  if (e.status === 403) return 'sin_permiso';
  if (e.status === 400) return marca.includes('RANGO_EXCEDIDO') ? 'rango_excedido' : 'datos_invalidos';
  if (e.status === 503) return 'no_disponible';
  if (e.status === 504 || e.status === 408) return 'tiempo_agotado';
  return 'desconocido';
}
