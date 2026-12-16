// Épica #14911 (ADR-0061) — Cliente de «Informes a clientes» (`/api/flito/informes`). Contrato en
// `packages/shared-types/src/flito-informes.ts`; diseño `docs/diseno/epica-14911-clientes-360-informes.md` §3.4 y
// §3.8, UX `docs/ux/epica-14911-informes.md`.
//
// Ley 1581 / AGENTS §14: los filtros de la lista van en el BODY de `POST /informes/buscar`; en el path solo viajan
// ids opacos (uuid del informe o del modelo). Todo pasa por `api.ts` (Bearer, timeout de 90 s y cierre de sesión):
// nada de `fetch` suelto. Los errores se traducen a copy pulido por motivo (tono usted): nunca el cuerpo crudo.
import {
  VARIABLES_PLANTILLA_INFORME,
  type ActualizarProgramacionInformeBody, type BuscarInformesBody, type BuscarProgramacionesBody, type CuerpoModeloInforme,
  type CuerpoProgramacionInforme, type EditarHallazgosBody, type EnviarInformeBody, type EnvioInformeDetalle, type EstadoInforme,
  type FrecuenciaInforme, type GenerarInformeBody, type InformeDetalle, type ListaClientesInforme, type ListaModelosInforme,
  type ModeloInforme, type PaginaInformes, type PaginaProgramaciones, type ProgramacionInforme, type RespuestaBorrarModelo,
  type RespuestaEnviarInforme, type UsuarioRefInforme,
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

// ── (c) Envío por correo y programaciones ───────────────────────────────────────────────────────────────────────
// Las direcciones viajan SOLO en el body (AGENTS §14): nada de correos en la URL ni en la query.

/** `GET /informes/:id/envio`: propuesta del correo y último envío (lectura con `logPiiAccess` en el API). */
export function leerEnvioInforme(id: string): Promise<EnvioInformeDetalle> {
  return api.get<EnvioInformeDetalle>(`${BASE}/informes/${encodeURIComponent(id)}/envio`);
}

/** `POST /informes/:id/enviar` → 202: encola el envío; el desenlace se lee sondeando `GET /informes/:id`. */
export function enviarInformeCliente(id: string, body: EnviarInformeBody): Promise<RespuestaEnviarInforme> {
  return api.post<RespuestaEnviarInforme>(`${BASE}/informes/${encodeURIComponent(id)}/enviar`, body);
}

/** `POST /programaciones/buscar`: filtros en el body, nunca en la URL. */
export function buscarProgramaciones(body: BuscarProgramacionesBody): Promise<PaginaProgramaciones> {
  return api.post<PaginaProgramaciones>(`${BASE}/programaciones/buscar`, body);
}

export function obtenerProgramacion(id: string): Promise<ProgramacionInforme> {
  return api.get<ProgramacionInforme>(`${BASE}/programaciones/${encodeURIComponent(id)}`);
}

export function crearProgramacion(body: CuerpoProgramacionInforme): Promise<ProgramacionInforme> {
  return api.post<ProgramacionInforme>(`${BASE}/programaciones`, body);
}

export function guardarProgramacion(id: string, body: ActualizarProgramacionInformeBody): Promise<ProgramacionInforme> {
  return api.put<ProgramacionInforme>(`${BASE}/programaciones/${encodeURIComponent(id)}`, body);
}

/** Borrado lógico (204). */
export function borrarProgramacion(id: string): Promise<unknown> {
  return api.delete<unknown>(`${BASE}/programaciones/${encodeURIComponent(id)}`);
}

/** Por qué no salió `POST …/enviar` (UX §17.2): cada uno tiene su copy; `campos` = 400 con los campos marcados. */
export type FalloEnvioInforme = 'en_curso' | 'version' | 'estado' | 'sin_remitente' | 'correo' | 'no_disponible' | 'pdf' | 'limite' | 'campos' | 'red';

export function falloEnvioInforme(e: unknown): FalloEnvioInforme {
  if (!(e instanceof ApiError)) return 'red';
  const marca = codigoErrorInformes(e);
  if (marca.includes('ENVIO_EN_CURSO')) return 'en_curso';
  if (marca.includes('VERSION_DESACTUALIZADA')) return 'version';
  if (marca.includes('ESTADO_INVALIDO')) return 'estado';
  // Por código antes que por estado: los tres casos llegan con 503 y cada uno lo arregla alguien distinto.
  if (marca.includes('CORREO_SIN_REMITENTE')) return 'sin_remitente';
  if (marca.includes('CORREO_NO_DISPONIBLE')) return 'correo';
  if (e.status === 503) return 'no_disponible';
  if (marca.includes('PDF_NO_DISPONIBLE')) return 'pdf';
  if (e.status === 429) return 'limite';
  if (e.status === 400 && camposDelError(e).length) return 'campos';
  return 'red';
}

/** Por qué no se guardó una programación (UX §18.5). */
export type FalloProgramacion = 'duplicada' | 'sin_datos_fiscales' | 'modelo_no_programable' | 'no_encontrada' | 'campos' | 'red';

export function falloProgramacion(e: unknown): FalloProgramacion {
  if (!(e instanceof ApiError)) return 'red';
  const marca = codigoErrorInformes(e);
  if (marca.includes('PROGRAMACION_DUPLICADA')) return 'duplicada';
  if (marca.includes('CLIENTE_SIN_DATOS_FISCALES')) return 'sin_datos_fiscales';
  if (marca.includes('MODELO_NO_PROGRAMABLE')) return 'modelo_no_programable';
  if (marca.includes('PROGRAMACION_NO_ENCONTRADA')) return 'no_encontrada';
  if (e.status === 400 && camposDelError(e).length) return 'campos';
  return 'red';
}

/** Rutas de los campos que el 400 de Zod marca (`para.2`, `asunto`…): solo rutas, nunca valores. */
export function camposDelError(e: unknown): string[] {
  const c = cuerpoError(e).campos;
  return Array.isArray(c) ? c.filter((x): x is string => typeof x === 'string') : [];
}

// ── (c) Plantillas y cortes: espejo del API para la previa del panel (N-c5) ────────────────────────────────────

const MESES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const partesFecha = (f: string) => { const [y, m, d] = f.split('-').map(Number); return { y, m: m - 1, d }; };

/** N-c5: `YYYY-MM-DD` → «1 nov 2026». Mismo formato que `fechaCortaInforme` de `flito-informes.correo.ts` del API. */
export function fechaCortaInforme(f: string): string {
  const p = partesFecha(f);
  return `${p.d} ${MESES_C[p.m]} ${p.y}`;
}

/** `{periodo}`: «1 al 30 de noviembre de 2026» (mismo formato que `periodoLegible` del API). */
export function periodoLegible(desde: string, hasta: string): string {
  const a = partesFecha(desde);
  const b = partesFecha(hasta);
  const fin = `${b.d} de ${MESES_L[b.m]} de ${b.y}`;
  if (desde === hasta) return fin;
  if (a.y !== b.y) return `${a.d} de ${MESES_L[a.m]} de ${a.y} al ${fin}`;
  if (a.m !== b.m) return `${a.d} de ${MESES_L[a.m]} al ${fin}`;
  return `${a.d} al ${fin}`;
}

/** Sustituye `{cliente}`, `{periodo}`, `{desde}` y `{hasta}` en una sola pasada (como `renderPlantilla` del API). */
export function renderPlantillaInforme(t: string, v: { cliente: string; desde: string; hasta: string }): string {
  const valores: Record<string, string> = {
    cliente: v.cliente, periodo: periodoLegible(v.desde, v.hasta), desde: fechaCortaInforme(v.desde), hasta: fechaCortaInforme(v.hasta),
  };
  return t.replace(/\{(cliente|periodo|desde|hasta)\}/g, (_m, k: string) => valores[k]);
}

/** Variables desconocidas de una plantilla («{mes}»), para el error en línea. */
export function variablesInvalidas(t: string): string[] {
  const validas: readonly string[] = VARIABLES_PLANTILLA_INFORME;
  return [...t.matchAll(/\{([^{}]*)\}/g)].filter((m) => !validas.includes(m[1])).map((m) => m[0]);
}

const MESES_DISPARO: Record<Exclude<FrecuenciaInforme, 'diaria'>, { meses: readonly number[]; cubre: number }> = {
  mensual: { meses: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], cubre: 1 },
  trimestral: { meses: [0, 3, 6, 9], cubre: 3 },
  semestral: { meses: [0, 6], cubre: 6 },
  anual: { meses: [0], cubre: 12 },
};
const isoCivil = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/**
 * Siguiente corte estrictamente posterior a `ahora` (Bogotá UTC−5 fijo), espejo de `proximoCorte` de
 * `flito-informes.cortes.ts`: solo para la previa «Primer informe» del panel; la lista usa `proximoCorte` del API.
 */
export function proximoCorteInforme(
  frecuencia: FrecuenciaInforme, diaDelMes: number | null, hora: number, ahora = new Date(),
): { fecha: string; desde: string; hasta: string } {
  const b = new Date(ahora.getTime() - 5 * 3_600_000);
  const y0 = b.getUTCFullYear(); const m0 = b.getUTCMonth(); const d0 = b.getUTCDate();
  const despues = (y: number, m: number, d: number) => Date.UTC(y, m, d, hora + 5) > ahora.getTime();
  if (frecuencia === 'diaria') {
    const k = despues(y0, m0, d0) ? 0 : 1;
    return { fecha: isoCivil(y0, m0, d0 + k), desde: isoCivil(y0, m0, d0 + k - 1), hasta: isoCivil(y0, m0, d0 + k - 1) };
  }
  const { meses, cubre } = MESES_DISPARO[frecuencia];
  const dia = diaDelMes ?? 1;
  for (let k = 0; ; k++) {
    const y = y0 + Math.floor((m0 + k) / 12);
    const m = (m0 + k) % 12;
    if (!meses.includes(m) || !despues(y, m, dia)) continue;
    return { fecha: isoCivil(y, m, dia), desde: isoCivil(y, m - cubre, 1), hasta: isoCivil(y, m, 0) };
  }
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
