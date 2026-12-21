import {
  CODIGO_TRAMITE_NO_VIGENTE, MOTIVOS_DESCARTE, type MotivoDescarte,
} from '@operaciones/shared-types';
import type {
  BolsaDetalleDto, BolsaResumenDto, CierreBolsaTransitoDto, MovimientoTransitoDto, BuscarBolsasDto, CrearBolsaDto, EditarBolsaDto,
  EstadoBolsaCompaniaConAutogestionDto, CierreDto, ExtractoCliente, MovimientoBolsaDto, RespuestaMovimiento, RespuestaRecarga,
} from '@operaciones/shared-types';
import type {
  ArbolRolRespuesta, ArbolUsuarioRespuesta, CrearRolInput, CuadroRol, EditarRolInput, RespuestaGuardarCuadro, RespuestaReemplazoComprobante, RolCatalogo, TipoEnlace,
} from '@operaciones/shared-types';
import type {
  DocumentoBolsaDto, EstadoExpedienteLoteBody, EstadoExpedienteLoteRespuesta, ExpedienteCompaniaDto,
  DocumentoExpedienteDto, HistorialDocumentoBolsaDto, RetirarDocumentoBolsaBody, TipoDocumentoBolsa,
} from '@operaciones/shared-types';
import type {
  ConsultaDetalle, ExportarDetalle, FiltroTorre, InventarioEstadoTorre, ResultadoDetalle, SoportesFaltantesTorre,
} from '@operaciones/shared-types';
import type { ConceptoRegistroManual, ResultadoRegistroManual } from '@operaciones/shared-types';
import type {
  ContextoCambioSoporte, CuerpoEliminarSoporte, DocumentoAnterior, ErrorCambioSoporte, EstadoCambioSoportes, EvidenciaSoporte,
  RespuestaCambioSoporte,
} from '@operaciones/shared-types';
import type {
  AvisosEnvioSoportesRespuesta, BandejaEnvioSoportesRespuesta, BuscarBandejaEnvioSoportesBody,
  CambiarEstadoConfigEnvioSoportesBody, CompaniasConfigEnvioSoportesRespuesta, ConfigCompaniaEnvioSoportesRespuesta,
  CorreosCompaniaEnvioSoportesRespuesta, CrearProgramacionEnvioSoportesBody, EliminarProgramacionEnvioSoportesBody,
  EliminarProgramacionEnvioSoportesRespuesta, EnviarSoportesBody, EnviarSoportesRespuesta,
  EnviosTramiteEnvioSoportesRespuesta, GuardarConfigEnvioSoportesBody, HistorialConfigEnvioSoportesRespuesta,
  ProbarEnvioSoportesBody, ProbarEnvioSoportesRespuesta, ReenviarSoportesBody, ReenviarSoportesRespuesta,
  UsuariosPruebaEnvioSoportesRespuesta,
} from '@operaciones/shared-types';

const BASE = '/api';

// Tope duro de tiempo por petición. Sin esto, un fetch contra una dependencia
// lenta que nunca responde (p.ej. la cadena RUNT del SOAT) deja la promesa
// colgada para siempre → el `finally` que apaga el spinner nunca corre.
// 90s da margen al peor caso de RUNT (captcha + sub-peticiones) pero garantiza
// que el cliente SIEMPRE resuelve o falla con un error legible.
//
// El tope cubre la petición ENTERA —cabeceras y cuerpo—, no solo el `fetch`. `fetch` resuelve en
// cuanto llegan las cabeceras y el cuerpo se lee después (`res.json()`, `res.blob()`): apagar el
// reloj ahí dejaría sin reloj justo la parte que puede estancarse durante minutos, que es lo que
// pasa cuando el servidor responde 200 y luego se queda a medias. Ver `request`.
const REQUEST_TIMEOUT_MS = 90_000;

/**
 * Techo duro para el tope POR PETICIÓN (`postConTimeout`). No sube el de arriba: son cosas distintas.
 *
 * `REQUEST_TIMEOUT_MS` lo comparten ~500 llamadas de toda la app y su valor está justificado por el
 * peor caso de RUNT; subirlo para que una pantalla pueda esperar más cambiaría el comportamiento de
 * todas las demás. Lo que se añade es la posibilidad de que UNA llamada pida más tiempo, y este
 * techo es lo que impide que ese permiso se convierta en «el que llama decide sin límite».
 *
 * El techo va siempre por DEBAJO del corte del proxy: pasado ese punto quien corta es nginx y el
 * cliente recibe un 502/504 en vez de su propio abort — el llamador perdería la distinción entre
 * «se me acabó el tiempo a mí» y «el servidor falló», que es justo la que la consola de
 * sincronización necesita para no pintar un fallo rojo definitivo (HU #11635).
 *
 * Era 115 s cuando `proxy_read_timeout` valía 120 s. Ese corte sube a 900 s en
 * `apps/web/nginx.conf.template` para que quepa la carga masiva de SOAT e impuestos: su OCR es
 * secuencial (~3,4 s por comprobante) y una tanda llena pasa de los tres minutos. 600 s deja margen
 * de sobra por debajo de los 900 del proxy.
 *
 * **Los dos valores están acoplados**: si alguien baja el `proxy_read_timeout` de la plantilla, hay
 * que bajar este techo con él, o se pierde la distinción de arriba.
 */
const TIMEOUT_MAX_MS = 600_000;

/**
 * Tope efectivo de una petición: el pedido, acotado al techo, o el de siempre si no se pide nada.
 *
 * Un valor no finito o ≤ 0 cae al de siempre en vez de abortar al instante: un `NaN` colado en un
 * cálculo del llamador dejaría la petición muerta antes de salir, y eso se diagnostica fatal.
 */
function topeDeTiempo(pedido?: number): number {
  if (pedido === undefined || !Number.isFinite(pedido) || pedido <= 0) return REQUEST_TIMEOUT_MS;
  return Math.min(pedido, TIMEOUT_MAX_MS);
}

export function getToken(): string | null {
  return localStorage.getItem('token');
}

export function setToken(token: string) {
  localStorage.setItem('token', token);
}

export function clearToken() {
  localStorage.removeItem('token');
}

// ---------------------------------------------------------------------------
// Fin de sesión (F-2): en vez de window.location.href (recarga dura que pierde
// el contexto y el motivo), emitimos un evento que AuthProvider escucha para
// hacer logout vía router (navegación SPA). Guardamos el motivo y la ruta para
// que Login muestre el mensaje correcto y devuelva al usuario a donde estaba.
// ---------------------------------------------------------------------------
export const SESSION_ENDED_EVENT = 'auth:session-ended';
export type SessionEndReason = 'invalidated' | 'expired';

function endSession(reason: SessionEndReason): void {
  clearToken();
  limpiarDatosDeCampo(false);
  try {
    sessionStorage.setItem('auth:end-reason', reason);
    const current = window.location.pathname + window.location.search;
    if (!current.startsWith('/login')) sessionStorage.setItem('auth:redirect', current);
  } catch { /* sessionStorage no disponible */ }
  window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT));
}

/**
 * N3: marca de «el borrado de los datos de campo de un cierre de sesión no terminó». Su valor es la hora de ese cierre
 * (N7): la purga pendiente borra solo lo creado hasta ella, nunca lo de una sesión que entró después.
 */
const PURGA_CAMPO_PENDIENTE = 'purgaCampoPendiente';

/** N7: tope de la espera de la purga pendiente al iniciar sesión. Vencido, se entra igual y la purga ya no borra. */
export const ESPERA_PURGA_AL_ENTRAR_MS = 3_000;

/** La marca de un borrado a medias (la hora de su cierre de sesión), o `null` si no hay. */
function marcaPurgaCampo(): string | null {
  try {
    return localStorage.getItem(PURGA_CAMPO_PENDIENTE);
  } catch {
    return null;
  }
}

/** Quita la marca solo si sigue siendo `marca`: la de un cierre de sesión posterior es otra y se queda. */
function quitarMarcaPurga(marca: string): void {
  try {
    if (localStorage.getItem(PURGA_CAMPO_PENDIENTE) === marca) localStorage.removeItem(PURGA_CAMPO_PENDIENTE);
  } catch { /* localStorage no disponible */ }
}

/**
 * Datos de campo del mensajero en el celular (Épica #15021, P8 y PT6). Con el 401 solo se borra la ruta guardada: la cola
 * y los conflictos son del mismo usuario y se envían cuando vuelva a entrar. Al cerrar sesión se borra todo, firmas
 * incluidas, sin esperar: el cierre no aguarda al borrado. Import dinámico: `offlineQueue` no entra al chunk de /login.
 *
 * N3: el cierre deja la marca, con su hora, ANTES de empezar a borrar y la quita solo si el borrado terminó. Si el import
 * o la BD fallan, la marca queda y `completarPurgaCampo` termina el borrado al arrancar sin sesión o al iniciar sesión.
 */
export function limpiarDatosDeCampo(cierreExplicito: boolean): void {
  const marca = String(Date.now());
  if (cierreExplicito) {
    try { localStorage.setItem(PURGA_CAMPO_PENDIENTE, marca); } catch { /* localStorage no disponible */ }
  }
  import('./offlineQueue')
    .then((m) => (cierreExplicito ? m.purgarDatosDeCampo().then(() => quitarMarcaPurga(marca)) : m.borrarRutaGuardada()))
    .catch(() => { /* sin IndexedDB no hay nada que borrar; con la marca puesta se termina después */ });
}

/**
 * N3 y N7: termina el borrado que dejó a medias un cierre de sesión, si quedó su marca. Devuelve una promesa que se puede
 * esperar y que nunca rechaza. Borra solo lo creado hasta ese cierre y solo sin sesión (`completarPurgaPendiente`): si
 * vuelve a fallar, o si encuentra una sesión, la marca queda para el siguiente arranque o inicio de sesión.
 *
 * `topeMs` (al iniciar sesión, antes de poner el token): la espera se corta ahí y el login sigue. La purga que llegue
 * después a la BD ya encuentra el token y no borra nada, así que no queda borrando detrás de la sesión nueva.
 */
export function completarPurgaCampo(topeMs?: number): Promise<void> {
  const marca = marcaPurgaCampo();
  if (marca === null) return Promise.resolve();
  const purga = import('./offlineQueue')
    .then((m) => m.completarPurgaPendiente(Number(marca)))
    .then((borro) => { if (borro) quitarMarcaPurga(marca); })
    .catch(() => { /* el import o la BD fallaron: la marca queda */ });
  if (!topeMs) return purga;
  let reloj = 0;
  const corte = new Promise<void>((resolve) => { reloj = window.setTimeout(resolve, topeMs); });
  return Promise.race([purga, corte]).finally(() => window.clearTimeout(reloj));
}

/** «Iniciar sesión» del aviso de cambios sin enviar (PT2): la sesión ya venció; se cierra como un 401. */
export function cerrarSesionVencida(): void {
  endSession('expired');
}

/** Lee y limpia el motivo de fin de sesión (consumido una vez por Login). */
export function consumeSessionEndReason(): SessionEndReason | null {
  try {
    const r = sessionStorage.getItem('auth:end-reason');
    if (r === 'invalidated' || r === 'expired') {
      sessionStorage.removeItem('auth:end-reason');
      return r;
    }
  } catch { /* ignore */ }
  return null;
}

/** Lee y limpia la ruta previa para volver tras re-login. Default '/'. */
export function consumeRedirectPath(): string {
  try {
    const p = sessionStorage.getItem('auth:redirect');
    sessionStorage.removeItem('auth:redirect');
    if (p && p.startsWith('/') && !p.startsWith('/login')) return p;
  } catch { /* ignore */ }
  return '/';
}

/**
 * Error de API con contexto preservado: status HTTP, mensaje del backend, y fieldErrors zod.
 * Permite al frontend distinguir entre validación, conflicto, no autorizado, etc.
 */
export class ApiError extends Error {
  public readonly status: number;
  public readonly fieldErrors?: Record<string, string[]>;
  public readonly rawDetails?: unknown;

  constructor(status: number, message: string, fieldErrors?: Record<string, string[]>, rawDetails?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.rawDetails = rawDetails;
  }

  /** Texto legible para mostrar al usuario, con detalles de validación si los hay. */
  toUserMessage(): string {
    if (this.fieldErrors) {
      const flat = Object.entries(this.fieldErrors)
        .flatMap(([field, msgs]) => msgs.map((m) => `${field}: ${m}`));
      if (flat.length > 0) return flat.join(' · ');
    }
    return this.message;
  }
}

/**
 * Épica #14707 (ADR-0049, UX `docs/ux/epica-14707-tramite-muerto.md` §6): 409 `TRAMITE_NO_VIGENTE`. La pantalla aún
 * mostraba el trámite vivo y FLIT lo anuló o revocó entre la carga y el clic. Nunca se muestra el mensaje ni el
 * código del API: cada pantalla pone su copy y refresca la vista para que el estado real aparezca solo. Sigue
 * siendo un `ApiError` (`instanceof ApiError` vale igual).
 */
export class TramiteNoVigenteError extends ApiError {
  public readonly vigencia: MotivoDescarte | null;
  constructor(message: string, rawDetails: unknown) {
    super(409, message, undefined, rawDetails);
    this.name = 'TramiteNoVigenteError';
    const v = (rawDetails as { vigencia?: unknown } | null | undefined)?.vigencia;
    this.vigencia = (MOTIVOS_DESCARTE as readonly unknown[]).includes(v) ? v as MotivoDescarte : null;
  }
}

/** ¿Es el 409 `TRAMITE_NO_VIGENTE`? */
export function esTramiteNoVigente(e: unknown): e is TramiteNoVigenteError {
  return e instanceof TramiteNoVigenteError;
}

/** Un solo punto que construye el `ApiError` de una respuesta: tipa el 409 de trámite no vigente. */
function errorDeRespuesta(status: number, message: string, fieldErrors: Record<string, string[]> | undefined, cuerpo: unknown): ApiError {
  const codigo = (cuerpo as { code?: unknown } | null | undefined)?.code;
  if (status === 409 && codigo === CODIGO_TRAMITE_NO_VIGENTE) return new TramiteNoVigenteError(message, cuerpo);
  return new ApiError(status, message, fieldErrors, cuerpo);
}

function statusToMessage(status: number, backendMsg?: string): string {
  if (backendMsg) return backendMsg;
  if (status === 0) return 'Sin conexión con el servidor';
  if (status === 400) return 'Solicitud inválida';
  if (status === 403) return 'Sin permisos para esta operación';
  if (status === 404) return 'Recurso no encontrado';
  if (status === 409) return 'Conflicto — recargue y reintente';
  if (status === 429) return 'Demasiadas solicitudes, espere un momento';
  if (status >= 500 && status < 600) return 'Error del servidor — intente más tarde';
  return `Error ${status}`;
}

/**
 * Gancho de SOLO LECTURA sobre la respuesta cruda, antes de que `request` consuma el cuerpo.
 *
 * Existe por una pérdida concreta: `request` devuelve `res.json()` o `res.blob()` y con ello se va
 * el objeto `Response` entero, incluidas sus cabeceras. El nombre de un archivo lo decide el
 * SERVIDOR en `Content-Disposition` —en comparendos, con la hora de Colombia— y sin este gancho el
 * llamador no tiene forma de leerlo: se lo tiene que inventar.
 *
 * No puede alterar nada: no devuelve valor y se llama antes de tocar el cuerpo, así que no compite
 * con quien lo lee después.
 */
type GanchoRespuesta = (res: Response) => void;

/** AbortError = se cumplió el tope de tiempo (no es «sin conexión»), lo pare el `fetch` o el cuerpo. */
function esCorteDelTope(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

const errorDeTope = () => new ApiError(0, 'La consulta tardó demasiado. Intente de nuevo.');

/**
 * Lee el cuerpo BAJO el tope de tiempo.
 *
 * Cuando el tope se cumple mientras el cuerpo se está leyendo, quien rechaza es el stream y lo hace
 * con un `AbortError`: se traduce al MISMO error que sale al agotarse esperando las cabeceras,
 * porque para quien llama es el mismo suceso y no tiene por qué distinguirlos.
 *
 * Cualquier otro fallo sale tal cual. Un JSON malformado no es un corte de tiempo, y disfrazarlo de
 * uno mandaría a reintentar contra un cuerpo que no va a parsear nunca.
 */
async function leerCuerpo<T>(leer: () => Promise<T>): Promise<T> {
  try {
    return await leer();
  } catch (e) {
    throw esCorteDelTope(e) ? errorDeTope() : e;
  }
}

async function request<T>(method: string, path: string, body?: unknown, extraHeaders?: Record<string, string>, alRecibir?: GanchoRespuesta, timeoutMs?: number): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (extraHeaders) Object.assign(headers, extraHeaders);

  const opts: RequestInit = { method, headers };

  if (body instanceof FormData) {
    opts.body = body;
  } else if (body) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  const controller = new AbortController();
  opts.signal = controller.signal;
  const timeoutId = setTimeout(() => controller.abort(), topeDeTiempo(timeoutMs));

  // `await` y no `return` a secas: el `finally` apaga el reloj, y devolver la promesa sin esperarla
  // lo apagaría con el cuerpo todavía a medio leer — que es exactamente el agujero que se cerró.
  try {
    return await pedirYLeer<T>(path, opts, alRecibir);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * La petición y la lectura de su cuerpo, ambas dentro del tope que `request` mantiene armado.
 *
 * Está separada de `request` por eso: el reloj se apaga en el `finally` de allí, así que todo lo que
 * toque el cuerpo tiene que quedar dentro de esta función y ser esperado.
 */
async function pedirYLeer<T>(path: string, opts: RequestInit, alRecibir?: GanchoRespuesta): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, opts);
  } catch (e) {
    if (esCorteDelTope(e)) throw errorDeTope();
    throw new ApiError(0, statusToMessage(0));
  }

  // Antes del 401, del blob y del `!res.ok`: quien lo pasa quiere las cabeceras pase lo que pase
  // después, incluidas las de una respuesta de error.
  alRecibir?.(res);

  // 401 global → fin de sesión vía evento (navegación SPA), no recarga dura.
  // EXCEPCIÓN: el propio /auth/login devuelve 401 para credenciales inválidas.
  // No disparar ahí — dejamos que el componente Login muestre el mensaje real
  // ("Credenciales inválidas") en el toast.
  // Épica #14706: los pasos del desafío (`/auth/desafio/*`) tampoco son una sesión: su 401 es
  // «código o desafío inválido», y lo resuelve `Login.tsx`.
  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/desafio/')) {
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
    const backendMsg = typeof data?.error === 'string' ? data.error : '';
    // EXCEPCIÓN 3 (Épica #14706): la autogestión del MFA (`/auth/mfa/*`) responde 401
    // por contraseña o código incorrectos con la sesión intacta. Los 401 de `authMiddleware`
    // («Token …», «Sesión invalidada …») siguen cerrando la sesión.
    if (path.startsWith('/auth/mfa/') && backendMsg && !/token|sesi[oó]n invalidada/i.test(backendMsg)) {
      throw new ApiError(401, backendMsg);
    }
    // EXCEPCIÓN 2 (HU #13256): `PATCH /users/:id/password` responde 401 «Contraseña actual
    // incorrecta» cuando falla la contraseña actual, con la sesión intacta. Cerrar la sesión ahí
    // echaría de /perfil a quien solo se equivocó al teclear. Se exige ruta Y mensaje: un token
    // vencido en esa misma ruta trae otro texto y sigue cerrando la sesión.
    if (/^\/users\/\d+\/password$/.test(path) && /contraseña actual/i.test(backendMsg)) {
      throw new ApiError(401, backendMsg);
    }
    // EXCEPCIÓN 4 (Épica #15021, X5): la baja del push sale DESPUÉS del cierre de sesión explícito, con el token que se
    // tomó antes de borrarlo. Su 401 no cierra nada: la sesión ya se cerró, y otra que se abra mientras no se toca.
    if (path === '/flito/avisos/push/suscripciones/baja') throw new ApiError(401, backendMsg);
    // El backend distingue "Sesión invalidada…" (permisos cambiados por admin) del
    // resto (token expirado/ inválido). Mapeamos a un motivo legible para Login.
    endSession(/invalidad/i.test(backendMsg) ? 'invalidated' : 'expired');
    throw new ApiError(401, backendMsg || 'Sesión expirada');
  }

  // File downloads — pasar a través como blob.
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('spreadsheet') || ct.includes('octet-stream') || ct.includes('zip') || ct.includes('pdf') || ct.includes('csv') || ct.includes('image/')) {
    return leerCuerpo(() => res.blob() as unknown as Promise<T>);
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
    // Algunos handlers devuelven `error`, otros `message` (p.ej. vehicles/ocr).
    // Aceptamos ambos para no caer al genérico cuando el backend ya dio contexto.
    const backendMsg = typeof data?.error === 'string'
      ? data.error
      : typeof data?.message === 'string'
        ? data.message
        : undefined;
    const details = (data?.details ?? null) as { fieldErrors?: Record<string, string[]> } | null;
    throw errorDeRespuesta(res.status, statusToMessage(res.status, backendMsg), details?.fieldErrors, data);
  }

  // 204 No Content (típicamente DELETE) y respuestas vacías: no parsear JSON.
  if (res.status === 204 || res.headers.get('content-length') === '0') return undefined as unknown as T;
  return leerCuerpo<T>(() => res.json() as Promise<T>);
}

/**
 * El nombre del archivo tal y como lo declara el servidor en `Content-Disposition`.
 *
 * Se prefiere el del servidor al que pueda componer la pantalla porque el sello de tiempo del
 * archivo es SUYO: en comparendos, `nombreArchivoExport()` lo calcula en hora de Colombia, y un
 * nombre fabricado en el cliente llevaría la hora del sistema operativo de quien descarga —que en
 * un equipo con otra zona horaria nombraría el mismo archivo con otro día—.
 *
 * Se admiten las dos formas del RFC 6266 y gana `filename*`, que es la que declara su codificación.
 * Devuelve `null` cuando no hay cabecera, cuando no es interpretable o cuando lo que queda tras
 * sanear está vacío: el llamador siempre tiene que traer un nombre de respaldo.
 */
export function nombreDeContentDisposition(cabecera: string | null): string | null {
  if (!cabecera) return null;
  const extendido = /filename\*\s*=\s*([^;]+)/i.exec(cabecera);
  if (extendido) {
    const valor = extendido[1].trim();
    // `UTF-8''nombre.xlsx` → se descarta el juego de caracteres y el idioma y se decodifica el resto.
    const partes = valor.split("''");
    const texto = partes.length > 1 ? partes.slice(1).join("''") : valor;
    try { return saneaNombreDeArchivo(decodeURIComponent(texto)); } catch { return saneaNombreDeArchivo(texto); }
  }
  const simple = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(cabecera);
  return simple ? saneaNombreDeArchivo(simple[1] ?? simple[2]) : null;
}

/**
 * El nombre viene de la red, así que se trata como tal aunque lo haya escrito nuestro propio API.
 *
 * Se queda con el último segmento —un `filename` con separadores no puede proponer una ruta— y
 * quita comillas y caracteres de control, que es lo que un nombre con `\r\n` usaría para escribirse
 * de más en la carpeta de descargas.
 */
function saneaNombreDeArchivo(valor: string | undefined): string | null {
  const base = (valor ?? '').split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex -- es justo lo que hay que quitar.
  const limpio = base.replace(/[\u0000-\u001F\u007F"]/g, '').trim();
  return limpio && limpio !== '.' && limpio !== '..' ? limpio : null;
}

/**
 * Entrega el blob al navegador y **libera el object URL DESPUÉS de la descarga**, no en la misma
 * vuelta síncrona.
 *
 * Revocar en la misma vuelta del `a.click()` funciona en Chromium porque la descarga queda
 * registrada durante el despacho del clic, pero es una carrera que depende del navegador: revocar
 * la URL antes de que la descarga haya empezado a leer el blob la deja sin origen. Aquí se cede el
 * turno primero (`setTimeout`), que es lo que convierte «se libera después de la descarga» en una
 * afirmación cierta y no en una que suele cumplirse.
 *
 * El ancla se ADJUNTA al documento antes de pulsarla y se retira después: hay navegadores que
 * ignoran el clic sobre un ancla que no está en el árbol.
 *
 * La usan las TRES formas de descargar de este módulo —`download`, `downloadPost` y
 * `downloadPostNamed`—: `download` y `downloadPost` nacieron con la revocación síncrona y se
 * migraron aquí en la HU #11652, que es cuando dejaron de estar sin test (AC2).
 */
function entregarArchivo(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Un error que llegó VESTIDO de archivo.
 *
 * `request` mira el `content-type` ANTES que `res.ok`, así que una respuesta de error con
 * `content-type` de xlsx no entra por la rama de error: sale como blob y acaba en la carpeta de
 * descargas del usuario, con extensión `.xlsx` y un JSON dentro. El caso normal no ocurre —el 422
 * del tope y el 429 del limitador responden JSON y sí lanzan `ApiError`—, pero el que ocurra
 * depende de una cabecera que pone el servidor, y eso no es una garantía del cliente.
 *
 * Se reconstruye aquí el mismo `ApiError` que habría salido por la rama buena, leyendo el cuerpo
 * que ya se consumió como blob.
 */
async function errorVestidoDeArchivo(status: number, blob: Blob): Promise<ApiError> {
  let cuerpo: Record<string, unknown> = {};
  try { cuerpo = JSON.parse(await blob.text()) as Record<string, unknown>; } catch { /* no era JSON */ }
  const backendMsg = typeof cuerpo.error === 'string'
    ? cuerpo.error
    : typeof cuerpo.message === 'string' ? cuerpo.message : undefined;
  const details = (cuerpo.details ?? null) as { fieldErrors?: Record<string, string[]> } | null;
  return errorDeRespuesta(status, statusToMessage(status, backendMsg), details?.fieldErrors, cuerpo);
}

export const api = {
  get: <T>(path: string, extraHeaders?: Record<string, string>) => request<T>('GET', path, undefined, extraHeaders),
  /**
   * GET que además deja LEER las cabeceras de la respuesta (HU #12172).
   *
   * Existe por lo mismo que `alLeerCabeceras` en `downloadPostNamed`: hay listados cuyo TOTAL de
   * coincidencias no viaja en el cuerpo —`GET /users` devuelve un array plano y pone el total en
   * `X-Total-Count`— y `get` se queda solo con lo parseado. Sin esto, la pantalla tendría que
   * contar las filas de la página, que es otro número.
   *
   * Recibe un LECTOR y no el `Response`, por la misma razón que allí: con el objeto en la mano
   * cualquier llamador podría intentar releer un cuerpo que aquí ya se está consumiendo. Se invoca
   * también en las respuestas de ERROR —el gancho es previo al `!res.ok`—, así que quien lea una
   * cabecera debe asumir que puede no estar.
   */
  getConCabeceras: <T>(
    path: string,
    alLeerCabeceras: (leer: (cabecera: string) => string | null) => void,
    extraHeaders?: Record<string, string>,
  ) => request<T>('GET', path, undefined, extraHeaders, (res) => alLeerCabeceras((c) => res.headers.get(c))),
  post: <T>(path: string, body?: unknown, extraHeaders?: Record<string, string>) => request<T>('POST', path, body, extraHeaders),
  /**
   * POST que puede esperar MÁS (o menos) que el tope compartido, acotado por `TIMEOUT_MAX_MS`.
   *
   * Se añade en vez de meter un parámetro en `post` —mismo criterio que `downloadPostNamed`— porque
   * `post` lo llaman cientos de sitios y su firma no se mueve por una pantalla. Lo pide el disparo
   * de la sincronización de comparendos (HU #11635), que es síncrono en el servidor y tarda minutos.
   *
   * **Cuánto tiempo se pide lo decide el llamador, no este archivo**: aquí no se sabe qué rutas hay
   * ni cuánto tarda cada una. Lo único que este módulo garantiza es el techo.
   *
   * Al agotarse sale un `ApiError` con `status === 0` —el mismo que un fallo de red— y eso es
   * deliberado: el cliente no puede distinguir «no me respondió a tiempo» de «no llegué a
   * preguntar», y quien lo consume trata ambos igual.
   */
  postConTimeout: <T>(path: string, body: unknown, timeoutMs: number, extraHeaders?: Record<string, string>) =>
    request<T>('POST', path, body, extraHeaders, undefined, timeoutMs),
  patch: <T>(path: string, body?: unknown, extraHeaders?: Record<string, string>) => request<T>('PATCH', path, body, extraHeaders),
  put: <T>(path: string, body?: unknown, extraHeaders?: Record<string, string>) => request<T>('PUT', path, body, extraHeaders),
  delete: <T>(path: string, extraHeaders?: Record<string, string>) => request<T>('DELETE', path, undefined, extraHeaders),
  upload: <T>(path: string, file: File, fieldName = 'file', fields?: Record<string, string>) => {
    const form = new FormData();
    form.append(fieldName, file);
    if (fields) for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return request<T>('POST', path, form);
  },
  /** Igual que `upload`, en PATCH. El archivo es opcional: la corrección puede conservar el PDF. */
  patchForm: <T>(path: string, fields: Record<string, string>, file?: File | null, fieldName = 'file') => {
    const form = new FormData();
    if (file) form.append(fieldName, file);
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return request<T>('PATCH', path, form);
  },
  /** Carga varios archivos bajo el MISMO campo (multer `upload.array`), p.ej. un lote de recibos. */
  uploadMany: <T>(path: string, files: File[], fieldName = 'archivos', fields?: Record<string, string>) => {
    const form = new FormData();
    for (const file of files) form.append(fieldName, file);
    if (fields) for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return request<T>('POST', path, form);
  },
  download: async (path: string, filename: string) => {
    const blob = await request<Blob>('GET', path);
    entregarArchivo(blob, filename);
  },
  /**
   * GET que devuelve un blob **y el nombre que declaró el servidor** (HU #11910).
   *
   * Es `downloadPostNamed` sin la entrega: quien llama no quiere guardar el archivo todavía —lo va a
   * pintar en un visor— pero sí necesita con qué nombre ofrecerlo después. Sin esto, la única forma
   * de nombrar un blob traído por `get` es fabricar el nombre en el cliente, y eso es lo que dejaba
   * la descarga individual con una convención distinta de la del ZIP.
   *
   * `aceptaNombre` decide qué forma se admite, igual que allí: lo que este módulo garantiza es que
   * el nombre no sea una ruta ni lleve caracteres de control; lo que SIGNIFICA se valida donde se
   * sabe. Si el predicado dice que no, se usa el respaldo.
   */
  getBlobNamed: async (
    path: string,
    respaldo: string,
    aceptaNombre?: (nombre: string) => boolean,
  ): Promise<{ blob: Blob; nombre: string }> => {
    let nombre = respaldo;
    const blob = await request<Blob>('GET', path, undefined, undefined, (res) => {
      const declarado = nombreDeContentDisposition(res.headers.get('content-disposition'));
      nombre = declarado && (!aceptaNombre || aceptaNombre(declarado)) ? declarado : respaldo;
    });
    return { blob, nombre };
  },
  /**
   * `getBlobNamed` + entrega al navegador (Épica #14713, bloque 6): la descarga individual de la factura de
   * venta desde el detalle del trámite. Devuelve el nombre con el que se guardó, para anunciarlo.
   */
  downloadNamed: async (
    path: string,
    respaldo: string,
    aceptaNombre?: (nombre: string) => boolean,
  ): Promise<string> => {
    const { blob, nombre } = await api.getBlobNamed(path, respaldo, aceptaNombre);
    entregarArchivo(blob, nombre);
    return nombre;
  },
  /** POST que devuelve un PDF/blob (p.ej. generación de documentos legales) y lo descarga. */
  downloadPost: async (path: string, filename: string, body?: unknown) => {
    const blob = await request<Blob>('POST', path, body);
    entregarArchivo(blob, filename);
  },
  /**
   * POST que descarga un archivo **con el nombre que decide el SERVIDOR** (HU #11561).
   *
   * Se añade en vez de tocar `downloadPost` porque aquel obliga al llamador a inventarse el nombre
   * y lo consumen ya varias pantallas; su firma no se mueve. Las tres diferencias son:
   *
   *   · el nombre sale de `Content-Disposition` y `respaldo` solo se usa si no viene;
   *   · una respuesta de error con `content-type` de archivo **no se descarga**, se lanza;
   *   · el object URL se libera después de la descarga, no en la misma vuelta síncrona.
   *
   * `aceptaNombre` deja que **el llamador** decida qué forma admite, porque solo él la conoce: aquí
   * no se puede saber si un `.xlsx` de comparendos o un `.pdf` de expediente es lo esperado. Lo que
   * este módulo garantiza es que el nombre no sea una ruta ni lleve caracteres de control
   * (`saneaNombreDeArchivo`); lo que SIGNIFICA el nombre se valida donde se sabe. Si el predicado
   * dice que no, se usa el respaldo: nunca se propaga un nombre que no encaja.
   *
   * Devuelve el nombre con el que se guardó, que es lo que la pantalla necesita para poder decir
   * «Archivo descargado: …» sin volver a adivinarlo.
   *
   * `alLeerCabeceras` (HU #11910) es el único hueco por el que una pantalla puede enterarse de algo
   * que la respuesta declaró FUERA del cuerpo — las cabeceras de conteo del ZIP parcial, que son lo
   * que convierte «ZIP descargado» en «2 de las 5 filas marcadas tenían recibo». Cuál de ellas se lee
   * lo decide quien llama y no este módulo (ver `CABECERAS_ZIP_SOPORTES`). Recibe un LECTOR y
   * no el `Response` entero: con el objeto en la mano cualquier llamador podría intentar volver a
   * leer el cuerpo —que aquí ya se está consumiendo como blob— y quedarse con un stream a medias.
   * Se invoca también en las respuestas de ERROR, igual que el resto de este gancho.
   *
   * `timeoutMs` (HU #12817) deja que UNA descarga pida más que el tope compartido, con el mismo
   * techo que `postConTimeout` (`TIMEOUT_MAX_MS`, por debajo del `proxy_read_timeout` de nginx). Lo
   * pide el ZIP de soportes: desde la #12817 el servidor lee y une los PDF de cada registro ANTES
   * del primer byte, y con 300 registros eso pasa de los 90 s de siempre. Sin él, el de siempre.
   */
  downloadPostNamed: async (
    path: string,
    respaldo: string,
    body?: unknown,
    aceptaNombre?: (nombre: string) => boolean,
    alLeerCabeceras?: (leer: (cabecera: string) => string | null) => void,
    timeoutMs?: number,
  ): Promise<string> => {
    let nombre = respaldo;
    let respuesta = { ok: true, status: 200 };
    const blob = await request<Blob>('POST', path, body, undefined, (res) => {
      respuesta = { ok: res.ok, status: res.status };
      const declarado = nombreDeContentDisposition(res.headers.get('content-disposition'));
      nombre = declarado && (!aceptaNombre || aceptaNombre(declarado)) ? declarado : respaldo;
      alLeerCabeceras?.((cabecera) => res.headers.get(cabecera));
    }, timeoutMs);
    if (!respuesta.ok) throw await errorVestidoDeArchivo(respuesta.status, blob);
    entregarArchivo(blob, nombre);
    return nombre;
  },
};

/** Helper para extraer un mensaje útil de cualquier error (incluyendo ApiError y otros). */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.toUserMessage();
  if (err instanceof Error) return err.message;
  return 'Error desconocido';
}

// ---------------------------------------------------------------------------
// Roles y permisos (HU #12085, Feature #12072): las siete llamadas de `/api/permisos/*` que consume
// `pages/RolesPermisos.tsx`, tipadas contra `@operaciones/shared-types` y entregadas por la #12084.
//
// Diferencias con la ficha UX (`docs/ux/roles-y-permisos-panel.md` §7), que se escribió antes de
// que existiera el contrato y se DECLARAN aquí en vez de acomodarse:
//   · No existe `GET /api/permisos/cuadro`. El cuadro se compone: `/funciones` + `/roles` en
//     paralelo al montar, y `/roles/:codigo/funciones` al seleccionar un rol (la pantalla lo
//     cachea por código en estado).
//   · El `PUT` no tiene 409 de «conflicto de versión»: el último que guarda gana (§11-4).
//   · `canalExterno` por función no viaja en el catálogo. Para un rol externo se pinta el aviso
//     general de §8.1 y, tras guardar, `aviso.funciones` de la respuesta del `PUT`.
//   · Los tipos de `/funciones` no los exporta shared-types: se declaran aquí.
// ---------------------------------------------------------------------------

/** Una función del catálogo, tal como llega dentro de su grupo. `descripcion` puede venir nula. */
export interface FuncionDeGrupo {
  codigo: string;
  nombreNegocio: string;
  descripcion: string | null;
  tipo: 'pagina' | 'operacion';
}

/** Un módulo del catálogo. `modulo` es la CLAVE (`logistica`, `comparendos`…), la misma que agrupa pantalla y acciones desde la HU #12716, no la etiqueta. */
export interface GrupoDeFunciones {
  modulo: string;
  funciones: FuncionDeGrupo[];
}

/** Lo que devuelve `GET /api/permisos/mios`: el conjunto efectivo de quien pregunta. */
export interface PermisosMios {
  funciones: string[];
  rol: string;
  /** HU #12875: el enlace del rol (el tipo interno/externo se retiró). */
  tipoEnlace: TipoEnlace | null;
  version: number;
  resueltoEn: string;
}

export const permisosApi = {
  funciones: () => api.get<{ grupos: GrupoDeFunciones[] }>('/permisos/funciones'),
  roles: () => api.get<{ roles: RolCatalogo[] }>('/permisos/roles'),
  crearRol: (input: CrearRolInput) => api.post<{ rol: RolCatalogo }>('/permisos/roles', input),
  editarRol: (codigo: string, input: EditarRolInput) =>
    api.patch<{ rol: RolCatalogo }>(`/permisos/roles/${encodeURIComponent(codigo)}`, input),
  borrarRol: (codigo: string) => api.delete<void>(`/permisos/roles/${encodeURIComponent(codigo)}`),
  cuadroDelRol: (codigo: string) => api.get<CuadroRol>(`/permisos/roles/${encodeURIComponent(codigo)}/funciones`),
  /** Conjunto COMPLETO, no el delta (ADR-0014 §Decisión 3). */
  guardarCuadro: (codigo: string, funciones: string[]) =>
    api.put<RespuestaGuardarCuadro>(`/permisos/roles/${encodeURIComponent(codigo)}/funciones`, { funciones }),
  mios: () => api.get<PermisosMios>('/permisos/mios'),
  // HU #13430 (Feature #13416): el árbol de tres niveles que entregó la #13429. El guardado sigue por
  // `guardarCuadro` (rol) y `PATCH /users/:id` (usuario): el árbol solo cambia cómo se pinta.
  arbolDelRol: (codigo: string) => api.get<ArbolRolRespuesta>(`/permisos/roles/${encodeURIComponent(codigo)}/arbol`),
  /** Guarda del módulo `usuarios` (§5-quater.10): la usa el modal de usuario con el rol que ya tiene. */
  arbolDelUsuario: (id: number) => api.get<ArbolUsuarioRespuesta>(`/users/${id}/arbol`),
};

/** Cuerpo del 409 anti-bloqueo (ADR-0022 + #13429): `nodo` = el más alto que hay que volver a marcar. */
export interface CuerpoAntiBloqueo { funcion?: string; nodo?: string }

/**
 * Lee el cuerpo del 409 sin fiarse de su forma; `null` si el error no es un 409. Nunca devuelve el texto del API.
 * HU #13951: el 409 `FuncionExclusivaAdmin` llega con la misma forma (`{ error, funcion }`). Este helper no
 * conoce el árbol, así que no decide el copy: lo decide `aviso409` (roles-permisos/arbol.ts), que mira si
 * `funcion`/`nodo` resuelve en el índice a un nodo `exclusivaAdmin` y, si no, cae al anti-bloqueo.
 */
export function cuerpoAntiBloqueo(e: unknown): CuerpoAntiBloqueo | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null;
  const raw = (e.rawDetails ?? {}) as Record<string, unknown>;
  const texto = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  return { funcion: texto(raw.funcion), nodo: texto(raw.nodo) };
}

/** FLITO Impuestos — acciones del detalle que no caben en el CRUD genérico. */
// ---------------------------------------------------------------------------
// Épica #14783 (ADR-0052): reemplazar o eliminar un soporte y conservar el anterior como evidencia. Las cinco
// rutas se montan igual en los tres contextos (`/flito/tramites`, `/flito/soat`, `/flito/impuestos`); solo uuids
// opacos en el path. La contraseña de un PDF de SOAT viaja SOLO en el multipart (nunca en la URL ni en consola).
// ---------------------------------------------------------------------------

const BASE_CAMBIO_SOPORTE: Record<ContextoCambioSoporte, string> = {
  tramite: '/flito/tramites', soat: '/flito/soat', impuesto: '/flito/impuestos',
};
const rutaCambio = (contexto: ContextoCambioSoporte, id: string) =>
  `${BASE_CAMBIO_SOPORTE[contexto]}/${encodeURIComponent(id)}/soportes`;

export const soportesCambioApi = {
  /** `GET {base}/:id/soportes/cambio`: franja, vivo y qué retiraría la reversa. */
  estado: (contexto: ContextoCambioSoporte, id: string) =>
    api.get<EstadoCambioSoportes>(`${rutaCambio(contexto, id)}/cambio`),
  /** `GET {base}/:id/soportes/evidencia`: lo retirado, del más reciente al más antiguo. */
  evidencia: (contexto: ContextoCambioSoporte, id: string) =>
    api.get<EvidenciaSoporte[]>(`${rutaCambio(contexto, id)}/evidencia`),
  /** `GET …/evidencia/:evidenciaId/anterior`: URL firmada del documento anterior. */
  verAnterior: (contexto: ContextoCambioSoporte, id: string, evidenciaId: string) =>
    api.get<DocumentoAnterior>(`${rutaCambio(contexto, id)}/evidencia/${encodeURIComponent(evidenciaId)}/anterior`),
  /** `POST …/:soporteId/reemplazar`: multipart `archivo` + `contrasena?` (solo el PDF de SOAT protegido) + `motivo?` (≤ 500). */
  reemplazar: (contexto: ContextoCambioSoporte, id: string, soporteId: string, archivo: File, contrasena?: string, motivo?: string) => {
    const form = new FormData();
    form.append('archivo', archivo);
    if (contrasena) form.append('contrasena', contrasena);
    if (motivo?.trim()) form.append('motivo', motivo.trim());
    return api.post<RespuestaCambioSoporte>(`${rutaCambio(contexto, id)}/${encodeURIComponent(soporteId)}/reemplazar`, form);
  },
  /** `POST …/:soporteId/eliminar`: JSON `{ motivo?, confirmarIrreversible? }`; sin bloque de FLIT no se manda el campo. */
  eliminar: (contexto: ContextoCambioSoporte, id: string, soporteId: string, cuerpo: CuerpoEliminarSoporte) =>
    api.post<RespuestaCambioSoporte>(`${rutaCambio(contexto, id)}/${encodeURIComponent(soporteId)}/eliminar`, cuerpo),
};

/** Bug #15126: opciones del registro manual del SOAT (PDF protegido); el impuesto no las usa. */
export interface OpcionesRegistroManual { contrasena?: string; usarNombreComoClave?: boolean }

/**
 * Bug #15126: registro MANUAL de contingencia desde el trámite (`POST /flito/tramites/:id/soat-manual` y
 * `/impuesto-manual`, multipart `archivo`). Deja el registro `pagado`. La UI decide por `codigo`
 * (`CodigoErrorRegistroManual`) con `codigoDeError`, nunca por el texto del error.
 */
export const registroManualApi = {
  registrar: (concepto: ConceptoRegistroManual, tramiteId: string, archivo: File, opciones: OpcionesRegistroManual = {}) => {
    const form = new FormData();
    form.append('archivo', archivo);
    if (concepto === 'soat') {
      if (opciones.contrasena) form.append('contrasena', opciones.contrasena);
      form.append('usarNombreComoClave', opciones.usarNombreComoClave ? 'true' : 'false');
    }
    const ruta = concepto === 'soat' ? 'soat-manual' : 'impuesto-manual';
    return api.post<ResultadoRegistroManual>(`/flito/tramites/${encodeURIComponent(tramiteId)}/${ruta}`, form);
  },
};

/** `codigo` que el API puso en el rechazo de un registro manual (o de la lectura de un PDF protegido); `null` si no hay. */
export function codigoDeError(e: unknown): string | null {
  if (!(e instanceof ApiError)) return null;
  const d = e.rawDetails as { codigo?: unknown; code?: unknown } | null | undefined;
  if (typeof d?.codigo === 'string') return d.codigo;
  return typeof d?.code === 'string' ? d.code : null;
}

/** Cuerpo de rechazo de las rutas de cambio (la UI decide por `codigo`, nunca por `error`). `null` si no es un `ApiError`. */
export function errorCambioSoporte(e: unknown): (Partial<ErrorCambioSoporte> & { status: number }) | null {
  if (!(e instanceof ApiError)) return null;
  const cuerpo = (e.rawDetails ?? {}) as Partial<ErrorCambioSoporte>;
  return { ...cuerpo, status: e.status };
}

export const impuestosApi = {
  /**
   * HU #13270: reemplaza el comprobante de pago vigente (`POST …/recibos/reemplazar-pago`, HU #13269).
   * Multipart `archivo` + `motivo?` (Épica #14783: obligatorio si el trámite está Aprobado o Entregado; sin él, 422
   * `motivo_requerido`). Mismo patrón que la carga por fase. Solo el id opaco va en la URL.
   */
  reemplazarComprobantePago: (impuestoId: string, archivo: File, motivo?: string) =>
    api.upload<RespuestaReemplazoComprobante>(`/flito/impuestos/${encodeURIComponent(impuestoId)}/recibos/reemplazar-pago`, archivo, 'archivo',
      motivo?.trim() ? { motivo: motivo.trim() } : undefined),
};

// Avisos del usuario (Épica #14707 y #15021): `lib/avisosApi.ts` (delta X4), fuera del chunk de /login.

// ── Bolsas: catálogo (HU #13901, contrato de la HU #13900) ─────────────────────
//
// Los filtros del listado van SIEMPRE en el body de `POST /buscar` (Ley 1581): el nombre y el NIT
// de una compañía nunca viajan en la URL. Solo los ids opacos (uuid de la bolsa, id de compañía) van
// en el path.
export const bolsasApi = {
  buscar: (filtros: BuscarBolsasDto) => api.post<BolsaResumenDto[]>('/flito/bolsas/buscar', filtros),
  detalle: (bolsaId: string) => api.get<BolsaDetalleDto>(`/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}`),
  crear: (dto: CrearBolsaDto) => api.post<BolsaDetalleDto>('/flito/bolsas', dto),
  editar: (bolsaId: string, dto: EditarBolsaDto) =>
    api.patch<BolsaDetalleDto>(`/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}`, dto),
  inactivar: (bolsaId: string, motivo: string) =>
    api.post<BolsaDetalleDto>(`/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}/inactivar`, { motivo }),
  reactivar: (bolsaId: string, motivo: string) =>
    api.post<BolsaDetalleDto>(`/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}/reactivar`, { motivo }),
  estadoCompania: (companiaId: number) =>
    api.get<EstadoBolsaCompaniaConAutogestionDto>(`/flito/bolsas/compania/${companiaId}/estado`),
  // HU #13908: libro, cargas y cierres de una bolsa de TRÁNSITO por id (catálogo único, HU #13907).
  movimientosTransito: (bolsaId: string) =>
    api.get<MovimientoTransitoDto[]>(`/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}/movimientos`),
  /** Multipart: `valor`, `fecha`, `observacion?` y `soporte?` (opcional). */
  cargarTransito: (bolsaId: string, form: FormData) =>
    api.post<{ saldo?: number }>(`/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}/recargas`, form),
  cierresTransito: (bolsaId: string) =>
    api.get<CierreBolsaTransitoDto[]>(`/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}/cierres`),
  cerrarMesTransito: (bolsaId: string, periodo: string) =>
    api.post<CierreBolsaTransitoDto>(`/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}/cierres`, { periodo }),
  // Bug #15068: recuperación de movimientos del mes (tránsito y compañía; el servidor decide por la bolsa).
  recuperarPreview: (bolsaId: string, body: import('@operaciones/shared-types').RecuperacionPreviewRequest) =>
    api.post<import('@operaciones/shared-types').RecuperacionPreviewDto>(
      `/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}/recuperar/preview`, body),
  recuperarAplicar: (bolsaId: string, body: import('@operaciones/shared-types').RecuperacionAplicarRequest) =>
    api.post<import('@operaciones/shared-types').RecuperacionAplicarDto>(
      `/flito/bolsas/bolsa/${encodeURIComponent(bolsaId)}/recuperar/aplicar`, body),
  /** URL prefirmada de vida corta del soporte de un movimiento: se pide AL CLIC, no al renderizar. */
  archivoMovimiento: (movimientoId: string, aplicado: boolean) =>
    api.get<import('@operaciones/shared-types').ArchivoMovimientoDto>(
      `/flito/comprobantes/movimientos-bolsa/${encodeURIComponent(movimientoId)}/archivo?aplicado=${aplicado ? 1 : 0}`),
};

// ── Bolsas de COMPAÑÍA por `/:companiaId/*` (Bug #14815) ─────────────────────────────────────────
//
// Una compañía puede tener varias bolsas: toda llamada lleva el `bolsaId` (uuid opaco, sin PII) — en la
// query en los GET y en el cuerpo/form en los POST. Sin él, con más de una bolsa, la API responde 409
// `bolsa_ambigua`. La corrección cuelga de un movimiento, cuyo `bolsa_id` manda: no lo necesita.
const qBolsa = (bolsaId: string, periodo?: string | null): string => {
  const q = new URLSearchParams({ bolsaId });
  if (periodo) q.set('periodo', periodo);
  return `?${q.toString()}`;
};

export const bolsasCompaniaApi = {
  extracto: (companiaId: number, bolsaId: string, periodo: string) =>
    api.get<ExtractoCliente>(`/flito/bolsas/${companiaId}/extracto${qBolsa(bolsaId, periodo)}`),
  /** `periodo = null` trae el libro entero. */
  movimientos: (companiaId: number, bolsaId: string, periodo: string | null) =>
    api.get<MovimientoBolsaDto[]>(`/flito/bolsas/${companiaId}/movimientos${qBolsa(bolsaId, periodo)}`),
  cierres: (companiaId: number, bolsaId: string) =>
    api.get<CierreDto[]>(`/flito/bolsas/${companiaId}/cierres${qBolsa(bolsaId)}`),
  /** Multipart (`valor`, `fecha`, `observacion?`, `soporte?`); el `bolsaId` se añade aquí al form. */
  recargar: (companiaId: number, bolsaId: string, form: FormData, idempotencyKey: string) => {
    form.set('bolsaId', bolsaId);
    return api.post<RespuestaRecarga>(`/flito/bolsas/${companiaId}/recargas`, form, { 'Idempotency-Key': idempotencyKey });
  },
  movimientoManual: (companiaId: number, bolsaId: string, form: FormData) => {
    form.set('bolsaId', bolsaId);
    return api.post<RespuestaMovimiento>(`/flito/bolsas/${companiaId}/movimientos-manuales`, form);
  },
  cerrarPeriodo: (companiaId: number, bolsaId: string, cuerpo: { periodo: string; observaciones?: string }) =>
    api.post<CierreDto>(`/flito/bolsas/${companiaId}/cierres`, { ...cuerpo, bolsaId }),
};

// ── Bolsas: expediente documental de la compañía (HU #13892, ADR-0028 §5) ─────────────────────────
//
// Solo ids opacos en el path (`companiaId`, uuid del documento). El archivo baja como blob con el
// nombre que declara el servidor (`<tipo>-v<n>.<ext>`): nada de `/api/files` ni URL firmada (D6).
const BOLSAS_DOCS = '/flito/bolsas-documentos';

export const bolsasDocumentosApi = {
  expediente: (companiaId: number) =>
    api.get<ExpedienteCompaniaDto>(`${BOLSAS_DOCS}/companias/${companiaId}`),
  /** E6 (HU #13893): estado del expediente de varias compañías; ids en el body, máx. `TOPE_ESTADO_LOTE_BOLSAS`. */
  estadoLote: (body: EstadoExpedienteLoteBody) =>
    api.post<EstadoExpedienteLoteRespuesta>(`${BOLSAS_DOCS}/estado-lote`, body),
  historial: (companiaId: number, tipo: TipoDocumentoBolsa) =>
    api.get<HistorialDocumentoBolsaDto>(`${BOLSAS_DOCS}/companias/${companiaId}/tipos/${encodeURIComponent(tipo)}/historial`),
  cargar: (companiaId: number, tipo: TipoDocumentoBolsa, archivo: File) =>
    api.upload<DocumentoBolsaDto>(`${BOLSAS_DOCS}/companias/${companiaId}/tipos/${encodeURIComponent(tipo)}`, archivo, 'archivo'),
  fijarFecha: (documentoId: string, fecha: string) =>
    api.put<DocumentoBolsaDto>(`${BOLSAS_DOCS}/documentos/${encodeURIComponent(documentoId)}/fecha-expedicion`, { fecha }),
  /** E7 (HU #13964): retira la versión vigente; responde con la fila del expediente ya pendiente. */
  retirar: (documentoId: string, body: RetirarDocumentoBolsaBody) =>
    api.post<DocumentoExpedienteDto>(`${BOLSAS_DOCS}/documentos/${encodeURIComponent(documentoId)}/retirar`, body),
  /** Descarga el archivo de una versión; `respaldo` solo se usa si el servidor no declara nombre. */
  descargar: async (documentoId: string, respaldo: string) => {
    const { blob, nombre } = await api.getBlobNamed(
      `${BOLSAS_DOCS}/documentos/${encodeURIComponent(documentoId)}/archivo`, respaldo,
    );
    entregarArchivo(blob, nombre);
  },
};

// ── Torre de Control: detalle universal (Épica #14590, ADR-0047) ─────────────
//
// Las dos rutas son POST: el filtro de placa (PII, AGENTS §14) viaja SOLO en el body, nunca en la URL.
// La exportación descarga con el nombre que declara el servidor (`torre-detalle-<conjunto>-<fecha>.xlsx`, sin placa).
export const torreDetalleApi = {
  consultar: (consulta: ConsultaDetalle) => api.post<ResultadoDetalle>('/flito/torre/detalle/consultar', consulta),
  exportar: (consulta: ExportarDetalle) =>
    api.downloadPostNamed('/flito/torre/detalle/exportar', 'torre-detalle.xlsx', consulta),
};

// Torre de Control › Operativa: subvistas Inventario por estado y Soportes (Épica #14590 B2, spec UX §6.2). POST con
// `{ filtro }` como los tableros; el organismo (código DANE, opaco) se suma al filtro de la Torre.
export const torreOperativaApi = {
  inventario: (filtro: FiltroTorre, organismo: string | null) =>
    api.post<InventarioEstadoTorre>('/flito/torre/tableros/operativa/inventario', { filtro, organismo }),
  soportes: (filtro: FiltroTorre) =>
    api.post<SoportesFaltantesTorre>('/flito/torre/tableros/operativa/soportes', { filtro }),
};

// ---------------------------------------------------------------------------
// Envío de soportes por correo (Épica #14712, bloques 3–5). HTTP en `/api/flito/envio-soportes`; contrato en
// `packages/shared-types/src/flito-envio-soportes.ts`. Regla 14: la placa/ID FLIT de la bandeja viaja en el BODY
// (`POST …/bandeja/buscar`); en la URL solo ids numéricos de compañía y uuids de trámite/aviso.
// ---------------------------------------------------------------------------
const ENVIOS = '/flito/envio-soportes';

export const envioSoportesApi = {
  bandeja: (filtros: BuscarBandejaEnvioSoportesBody) =>
    api.post<BandejaEnvioSoportesRespuesta>(`${ENVIOS}/bandeja/buscar`, filtros),
  avisos: () => api.get<AvisosEnvioSoportesRespuesta>(`${ENVIOS}/avisos`),
  reconocerAviso: (id: string) => api.post<void>(`${ENVIOS}/avisos/${encodeURIComponent(id)}/reconocer`),
  enviar: (body: EnviarSoportesBody) => api.post<EnviarSoportesRespuesta>(`${ENVIOS}/enviar`, body),
  probar: (body: ProbarEnvioSoportesBody) => api.post<ProbarEnvioSoportesRespuesta>(`${ENVIOS}/probar`, body),
  reenviar: (body: ReenviarSoportesBody) => api.post<ReenviarSoportesRespuesta>(`${ENVIOS}/reenviar`, body),
  enviosTramite: (tramiteId: string) =>
    api.get<EnviosTramiteEnvioSoportesRespuesta>(`${ENVIOS}/tramites/${encodeURIComponent(tramiteId)}/envios`),
  companias: () => api.get<CompaniasConfigEnvioSoportesRespuesta>(`${ENVIOS}/config/companias`),
  usuariosPrueba: () => api.get<UsuariosPruebaEnvioSoportesRespuesta>(`${ENVIOS}/config/usuarios-prueba`),
  config: (companiaId: number) => api.get<ConfigCompaniaEnvioSoportesRespuesta>(`${ENVIOS}/config/${companiaId}`),
  /** Compat pre-#15200: edita la primera abierta. Preferir `guardarProgramacion`. */
  guardarConfig: (companiaId: number, body: GuardarConfigEnvioSoportesBody) =>
    api.put<ConfigCompaniaEnvioSoportesRespuesta>(`${ENVIOS}/config/${companiaId}`, body),
  /** Alta de línea (Bug #15200). Arranca en `en_prueba`. */
  crearProgramacion: (companiaId: number, body: CrearProgramacionEnvioSoportesBody) =>
    api.post<ConfigCompaniaEnvioSoportesRespuesta>(`${ENVIOS}/config/${companiaId}/programaciones`, body),
  /** Editar una programación abierta (cierra solo esa línea). */
  guardarProgramacion: (companiaId: number, configId: string, body: GuardarConfigEnvioSoportesBody) =>
    api.put<ConfigCompaniaEnvioSoportesRespuesta>(
      `${ENVIOS}/config/${companiaId}/programaciones/${encodeURIComponent(configId)}`,
      body,
    ),
  /** Bug #15200: cierra la programación sin sucesora y cancela su cola. 404 `no_encontrado` · 409 `conflicto`. */
  eliminarProgramacion: (companiaId: number, configId: string, body: EliminarProgramacionEnvioSoportesBody) =>
    api.post<EliminarProgramacionEnvioSoportesRespuesta>(
      `${ENVIOS}/config/${companiaId}/programaciones/${encodeURIComponent(configId)}/eliminar`,
      body,
    ),
  cambiarEstado: (companiaId: number, body: CambiarEstadoConfigEnvioSoportesBody) =>
    api.post<ConfigCompaniaEnvioSoportesRespuesta>(`${ENVIOS}/config/${companiaId}/estado`, body),
  historial: (companiaId: number, lineaId?: string) =>
    api.get<HistorialConfigEnvioSoportesRespuesta>(
      `${ENVIOS}/config/${companiaId}/historial?limite=100${lineaId ? `&lineaId=${encodeURIComponent(lineaId)}` : ''}`,
    ),
  correosCompania: (companiaId: number) =>
    api.get<CorreosCompaniaEnvioSoportesRespuesta>(`${ENVIOS}/companias/${companiaId}/correos`),
  guardarCorreosCompania: (companiaId: number, correos: string[]) =>
    api.put<CorreosCompaniaEnvioSoportesRespuesta>(`${ENVIOS}/companias/${companiaId}/correos`, { correos }),
};
