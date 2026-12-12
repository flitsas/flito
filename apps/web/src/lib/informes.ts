// Épica #14911 (ADR-0061) — Cliente de «Informes a clientes» (`/api/flito/informes`). Contrato en
// `packages/shared-types/src/flito-informes.ts`; diseño `docs/diseno/epica-14911-clientes-360-informes.md` §3.4 y
// §3.8, UX `docs/ux/epica-14911-informes.md`.
//
// Ley 1581 / AGENTS §14: los filtros de la lista van en el BODY de `POST /informes/buscar`; en el path solo viajan
// ids opacos (uuid del informe o del modelo). Todo pasa por `api.ts` (Bearer, timeout de 90 s y cierre de sesión):
// nada de `fetch` suelto. Los errores se traducen a copy pulido por motivo (tono usted): nunca el cuerpo crudo.
import type {
  BuscarInformesBody, CuerpoModeloInforme, EditarHallazgosBody, EstadoInforme, GenerarInformeBody, InformeDetalle,
  ListaClientesInforme, ListaModelosInforme, ModeloInforme, PaginaInformes, RespuestaBorrarModelo, UsuarioRefInforme,
} from '@operaciones/shared-types';
import { api, ApiError } from './api';

const BASE = '/flito/informes';

/** `GET /clientes`: clientes activos con `datosFiscalesCompletos` (el combobox filtra en el navegador). */
export function listarClientesInforme(): Promise<ListaClientesInforme> {
  return api.get<ListaClientesInforme>(`${BASE}/clientes`);
}

/** `GET /modelos`: los vigentes, por nombre. */
export function listarModelosInforme(): Promise<ListaModelosInforme> {
  return api.get<ListaModelosInforme>(`${BASE}/modelos`);
}

export function crearModeloInforme(body: CuerpoModeloInforme): Promise<ModeloInforme> {
  return api.post<ModeloInforme>(`${BASE}/modelos`, body);
}

export function guardarModeloInforme(id: string, body: CuerpoModeloInforme): Promise<ModeloInforme> {
  return api.put<ModeloInforme>(`${BASE}/modelos/${encodeURIComponent(id)}`, body);
}

/** Borrado lógico: responde cuántas programaciones quedaron sin modelo. */
export function borrarModeloInforme(id: string): Promise<RespuestaBorrarModelo> {
  return api.delete<RespuestaBorrarModelo>(`${BASE}/modelos/${encodeURIComponent(id)}`);
}

/** `POST /informes/buscar`: filtros en el body, nunca en la URL. */
export function buscarInformes(body: BuscarInformesBody): Promise<PaginaInformes> {
  return api.post<PaginaInformes>(`${BASE}/informes/buscar`, body);
}

/** `POST /informes`: cifras + IA + render. Puede tardar (cabe en los 90 s de `api.ts`). */
export function generarInforme(body: GenerarInformeBody): Promise<InformeDetalle> {
  return api.post<InformeDetalle>(`${BASE}/informes`, body);
}

export function obtenerInforme(id: string): Promise<InformeDetalle> {
  return api.get<InformeDetalle>(`${BASE}/informes/${encodeURIComponent(id)}`);
}

/** `GET /informes/:id/pdf` como `Blob` (el endpoint exige el token: no sirve un `src` directo). */
export function pdfInforme(id: string): Promise<Blob> {
  return api.get<Blob>(`${BASE}/informes/${encodeURIComponent(id)}/pdf`);
}

/** `por_revisar → generado`. 409 si otra persona ya lo confirmó. */
export function confirmarInforme(id: string): Promise<InformeDetalle> {
  return api.post<InformeDetalle>(`${BASE}/informes/${encodeURIComponent(id)}/confirmar`);
}

/** Control optimista por `version` (409 si no coincide). Re-renderiza el PDF y sube la versión. */
export function editarHallazgosInforme(id: string, body: EditarHallazgosBody): Promise<InformeDetalle> {
  return api.put<InformeDetalle>(`${BASE}/informes/${encodeURIComponent(id)}/hallazgos`, body);
}

// ── Errores → copy pulido ────────────────────────────────────────────────────────────────────────────────────────

export type TipoErrorInformes =
  | 'sin_datos_fiscales' | 'sin_datos' | 'version' | 'estado' | 'nombre_duplicado' | 'con_programaciones'
  | 'no_encontrado' | 'sin_permiso' | 'limite' | 'render' | 'datos_invalidos' | 'sin_conexion' | 'desconocido';

const MENSAJES: Record<TipoErrorInformes, string> = {
  sin_datos_fiscales: 'Este cliente no tiene documento o nombre registrados, y el informe los lleva en la portada. Complételos en Clientes y vuelva a generar.',
  sin_datos: 'Este cliente no tuvo operación en el periodo elegido, así que no hay informe que generar. Elija otro periodo.',
  version: 'Otra persona guardó cambios en este informe mientras usted editaba.',
  estado: 'Otra persona ya cambió el estado de este informe.',
  nombre_duplicado: 'Ya existe un modelo con este nombre. Use otro.',
  con_programaciones: 'Hay programaciones que usan este modelo. Cámbielas de modelo antes de apagar «Permite programación».',
  no_encontrado: 'No encontramos este informe.',
  sin_permiso: 'Su usuario no tiene permiso para esta acción. Pídalo al administrador.',
  limite: 'Ya está generando otro informe. Espere a que termine e intente de nuevo.',
  render: 'No pudimos armar el PDF en este momento. Intente de nuevo en unos minutos.',
  datos_invalidos: 'Revise los datos del formulario e intente de nuevo.',
  sin_conexion: 'No pudimos conectar con FLITO. Revise su conexión e intente de nuevo.',
  desconocido: 'No pudimos completar la acción. Intente de nuevo; si vuelve a fallar, avise a soporte.',
};

/** Cuerpo JSON del error (`{ error, … }`), o `{}`. */
const cuerpoError = (e: unknown): Record<string, unknown> =>
  (e instanceof ApiError && e.rawDetails && typeof e.rawDetails === 'object' ? e.rawDetails : {}) as Record<string, unknown>;

/** Error del API pasado a tipo + copy pulido. `tiempoAgotado` distingue el corte de 90 s de un fallo de red. */
export function errorInformes(e: unknown): { tipo: TipoErrorInformes; mensaje: string; tiempoAgotado: boolean } {
  const tipo = tipoDeError(e);
  const tiempoAgotado = e instanceof ApiError && e.status === 0 && /tard|tiempo|timeout/i.test(e.message);
  return { tipo, mensaje: MENSAJES[tipo], tiempoAgotado };
}

/** Código de negocio del cuerpo (`{ error: <código> }`), si lo hay. */
export function codigoErrorInformes(e: unknown): string {
  if (!(e instanceof ApiError)) return '';
  const cuerpo = cuerpoError(e);
  return [cuerpo.error, cuerpo.codigo, cuerpo.motivo].filter((x): x is string => typeof x === 'string').join(' ');
}

/**
 * Cuerpo del 409 `VERSION_DESACTUALIZADA` / `ESTADO_INVALIDO` (N5): estado vigente y quién lo tocó por última vez
 * (`null` = el cron o no consta). Espejo de `ConflictoInforme` del API, que shared-types no exporta.
 */
export interface ConflictoInforme {
  estado: EstadoInforme;
  version: number;
  actualizadoPor: UsuarioRefInforme | null;
  actualizadoEn: string;
}

/** El conflicto del cuerpo del 409, o `null` si no es un 409 de versión/estado o el cuerpo no trae la forma N5. */
export function conflictoInforme(e: unknown): ConflictoInforme | null {
  const tipo = tipoDeError(e);
  if (tipo !== 'version' && tipo !== 'estado') return null;
  const c = cuerpoError(e);
  if (typeof c.estado !== 'string' || typeof c.version !== 'number' || typeof c.actualizadoEn !== 'string') return null;
  const por = c.actualizadoPor as { id?: unknown; nombre?: unknown } | null | undefined;
  return {
    estado: c.estado as EstadoInforme,
    version: c.version,
    actualizadoPor: por && typeof por.id === 'number' && typeof por.nombre === 'string' ? { id: por.id, nombre: por.nombre } : null,
    actualizadoEn: c.actualizadoEn,
  };
}

/** D-b13: cuántas programaciones activas trae el 409 `MODELO_CON_PROGRAMACIONES` (`null` si no lo trae). */
export function programacionesDelError(e: unknown): number | null {
  if (tipoDeError(e) !== 'con_programaciones') return null;
  const n = cuerpoError(e).programaciones;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null;
}

function tipoDeError(e: unknown): TipoErrorInformes {
  if (!(e instanceof ApiError)) return 'desconocido';
  const marca = codigoErrorInformes(e);
  if (e.status === 0) return 'sin_conexion';
  if (marca.includes('CLIENTE_SIN_DATOS_FISCALES')) return 'sin_datos_fiscales';
  if (marca.includes('INFORME_SIN_DATOS')) return 'sin_datos';
  if (marca.includes('VERSION_DESACTUALIZADA')) return 'version';
  if (marca.includes('ESTADO_INVALIDO')) return 'estado';
  if (marca.includes('MODELO_NOMBRE_DUPLICADO')) return 'nombre_duplicado';
  if (marca.includes('MODELO_CON_PROGRAMACIONES')) return 'con_programaciones';
  if (e.status === 404) return 'no_encontrado';
  if (e.status === 403) return 'sin_permiso';
  if (e.status === 429) return 'limite';
  if (e.status === 503) return 'render';
  if (e.status === 400 || e.status === 422) return 'datos_invalidos';
  return 'desconocido';
}
