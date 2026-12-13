// FLITO Logística — cola de escrituras de campo sin señal (PWA del mensajero) y datos de campo en el celular.
//
// Las escrituras de campo (marcar, extras y cierre de la parada; recoger, entregar, novedad, devolución) deben
// funcionar sin señal (RN-06/CA-06): se encolan en IndexedDB con su Idempotency-Key y se reenvían al recuperar
// la conexión. El backend deduplica por esa clave y solo guarda bajo ella las respuestas 2xx (Épica #15021, G8):
// por eso «Reintentar» reusa la misma clave y vuelve a ejecutar de verdad. Nunca se genera una clave nueva para
// un reintento.
//
// Bloque 2 de la Épica #15021 (delta §3 y §4):
// - BD v2: `campo-pending`, `campo-conflictos` (lo que el servidor rechazó al sincronizar, con su misma clave) y
//   `ruta-cache` (la última ruta del mensajero, P8: por userId y día de Bogotá, sin entregas).
// - Cada operación lleva dueño (`userId`) y el contexto que necesita el copy de «Cambios que no se guardaron».
// - Un solo envío a la vez, con el token y el usuario fijados al empezar, y solo con las operaciones de ese usuario.
//   401, 429, 5xx, red y la espera cortada (20 s por envío) detienen el envío y conservan todo; los demás 4xx pasan a
//   conflictos, salvo las escrituras sin contexto de parada (entrega, devolución, «Recoger sin parada»), que se borran
//   como en la v1.
// - Nada de una OT se adelanta a su cola: con algo de la OT en cola, lo nuevo se encola detrás y la cola sale en orden de
//   `createdAt`; el cierre envía antes la cola de su OT y solo sale directo si quedó vacía.
// - PII en el dispositivo (para william): la firma de quien entrega vive solo en el body del cierre en cola. Lo leído del
//   código de la licencia (`rawValue`, datos del titular) va en dos escrituras (N9): el extra escaneado
//   (`escaneo.rawValue`, N1) y la v1 `/flito/logistica/escanear` de «Recoger sin parada» (`PanelRecogida`), esta en la
//   raíz del body y junto a `lat`/`lng`. La v1 no lleva contexto: si el servidor la rechaza, se borra de la cola (B3) y
//   nunca pasa a conflictos. En un conflicto la firma y `escaneo.rawValue` se borran en el mismo `put`, salvo
//   OT_REASIGNADA (PT1), que los conserva hasta «Reintentar» con éxito, «Entendido», el cierre de sesión o el fin del día
//   en Bogotá (sobre todos los conflictos del celular, también al abrir la BD). El cierre de sesión sube una generación:
//   lo que seguía en curso ya no escribe. Si su borrado no termina, la marca de `api.ts` guarda la hora del cierre y el
//   borrado se completa al arrancar sin sesión o al iniciar sesión, solo con lo creado hasta esa hora (N3, N7). La
//   ruta guardada va por lista blanca (N6). Nada va a la consola ni a la URL.
// Sin dependencias: IndexedDB a mano.

import { useCallback, useEffect, useState } from 'react';
import type { CodigoErrorRuta, MiRutaDto } from '@operaciones/shared-types';

const DB_NAME = 'flito-offline';
const DB_VERSION = 2;
const PENDIENTES = 'campo-pending';
const CONFLICTOS = 'campo-conflictos';
const RUTA = 'ruta-cache';
type Almacen = typeof PENDIENTES | typeof CONFLICTOS | typeof RUTA;

/** Lo que el copy de un conflicto necesita, guardado con la operación: el error del API solo trae ids. */
export interface ContextoCampo {
  accion: 'marcar' | 'extra' | 'cerrar' | 'otro';
  otId?: string;
  itemId?: string;
  organismoNombre?: string;
  recogidaNumero?: number;
  placa?: string;
  resultado?: 'recogido' | 'no_estaba';
}

export interface PendingOp {
  key: string;
  path: string;
  body: unknown;
  label: string;
  createdAt: number;
  userId?: number;
  contexto?: ContextoCampo;
}

export interface ConflictoCampo extends PendingOp {
  status: number;
  codigo: string | null;
  detectadoEn: number;
}

/** Error HTTP de una escritura enviada con señal. `message` es el texto del API: la UI no lo muestra crudo. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly codigo: string | null = null,
    readonly cuerpo: unknown = null,
  ) {
    super(message);
  }
}

/** Fallo de red o espera cortada: la operación se puede reenviar con la misma clave. */
class RedError extends Error {}

// ── Fecha de Bogotá (caducidad de la ruta guardada y de la firma en conflicto) ─────────────────────────────
const FORMATO_DIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' });
/** `AAAA-MM-DD` en hora de Bogotá. */
export const diaBogota = (fecha: Date | number = new Date()) => FORMATO_DIA.format(fecha);

// ── Datos sensibles del cuerpo en un conflicto (PT1, N1) ───────────────────────────────────────────────────
// La firma del cierre (`firmante`) y lo leído del código de la licencia en un extra escaneado (`escaneo.rawValue`: el
// PDF417 trae datos del titular). Nada los lee en un conflicto: la tarjeta usa `contexto.placa` y «Agregarla a la parada»
// manda `{ placa }`.
const esObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

const tieneDatosSensibles = (body: unknown): boolean =>
  esObjeto(body) && ('firmante' in body || (esObjeto(body.escaneo) && 'rawValue' in body.escaneo));

/** Devuelve el body sin `firmante` ni `escaneo.rawValue` (PT1, N1); lo demás queda igual. */
function sinDatosSensibles(body: unknown): unknown {
  if (!tieneDatosSensibles(body)) return body;
  const { firmante: _firmante, ...resto } = body as Record<string, unknown>;
  const escaneo = resto.escaneo;
  if (esObjeto(escaneo)) {
    const { rawValue: _rawValue, ...sinLeido } = escaneo;
    resto.escaneo = sinLeido;
  }
  return resto;
}

/**
 * B4: el tope del día de los datos sensibles conservados (la firma y lo leído del escaneo) se aplica a TODOS los
 * conflictos del celular, no solo a los del usuario en sesión: al pasar el día en Bogotá se borran. Lee y escribe en la
 * misma transacción, así nada revive tras una purga. Devuelve la lectura ya limpia.
 */
function caducarFirmas(tx: IDBTransaction): IDBRequest<ConflictoCampo[]> {
  const almacen = tx.objectStore(CONFLICTOS);
  const req = almacen.getAll() as IDBRequest<ConflictoCampo[]>;
  req.onsuccess = () => {
    const hoy = diaBogota();
    for (const c of req.result) {
      if (tieneDatosSensibles(c.body) && diaBogota(c.detectadoEn) !== hoy) { c.body = sinDatosSensibles(c.body); almacen.put(c); }
    }
  };
  return req;
}

// ── IndexedDB ──────────────────────────────────────────────────────────────────────────────────────────────
let conexion: Promise<IDBDatabase> | null = null;

/**
 * Generación de los datos de campo (B5). La purga del cierre de sesión la sube ANTES de abrir su transacción; una escritura
 * que empezó antes la compara al abrir la suya, sin `await` en medio: o va antes del borrado (y se borra) o no escribe.
 */
let generacion = 0;

/** Se cerró sesión (purga) mientras la operación seguía en curso: no se escribe nada más con ella. */
class DatosPurgadosError extends Error {}

function openDB(): Promise<IDBDatabase> {
  if (conexion) return conexion;
  conexion = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    let bloqueada = false;
    req.onupgradeneeded = () => {
      // v1 → v2: crea lo que falte y conserva las operaciones que ya estaban en cola.
      const db = req.result;
      if (!db.objectStoreNames.contains(PENDIENTES)) db.createObjectStore(PENDIENTES, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(CONFLICTOS)) db.createObjectStore(CONFLICTOS, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(RUTA)) db.createObjectStore(RUTA, { keyPath: 'userId' });
    };
    // N1: una pestaña con la v1 abierta no suelta la BD. Se rechaza en vez de colgar las promesas; la próxima petición
    // vuelve a abrir (la cola sigue en la BD: nada se pierde).
    req.onblocked = () => { bloqueada = true; conexion = null; reject(new Error('BD de campo bloqueada por otra pestaña')); };
    req.onsuccess = () => {
      const db = req.result;
      // Se abrió cuando ya se había rechazado por el bloqueo: se suelta para no dejar una conexión huérfana.
      if (bloqueada) { db.close(); return; }
      // Otra pestaña con una versión nueva pide la BD: se suelta para no bloquearla.
      db.onversionchange = () => { db.close(); conexion = null; };
      db.onclose = () => { conexion = null; };
      // B4: el tope del día de la firma conservada también se aplica al abrir la BD, sin esperar a que alguien abra Mi ruta.
      try { caducarFirmas(db.transaction([CONFLICTOS], 'readwrite')); } catch { /* se aplica de nuevo al listar */ }
      resolve(db);
    };
    req.onerror = () => { conexion = null; reject(req.error); };
  });
  return conexion;
}

/**
 * Transacción sobre uno o varios almacenes; resuelve al confirmarse (no al pedirse). Con `gen`, rechaza sin escribir si
 * hubo una purga desde que empezó la operación (B5).
 */
async function transaccion<T>(
  almacenes: Almacen[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest | void, gen?: number,
): Promise<T> {
  const db = await openDB();
  return new Promise<T>((resolve, reject) => {
    if (gen !== undefined && gen !== generacion) { reject(new DatosPurgadosError('purga')); return; }
    const tx = db.transaction(almacenes, mode);
    const r = fn(tx);
    tx.oncomplete = () => resolve((r ? r.result : undefined) as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const todos = <T,>(almacen: Almacen) => transaccion<T[]>([almacen], 'readonly', (tx) => tx.objectStore(almacen).getAll());

// ── Sesión ─────────────────────────────────────────────────────────────────────────────────────────────────
/** Id del usuario en sesión, leído del payload del token que guarda `api.ts`. */
export function idUsuarioSesion(): number | null {
  const token = localStorage.getItem('token');
  const parte = token?.split('.')[1];
  if (!parte) return null;
  try {
    const payload = JSON.parse(atob(parte.replace(/-/g, '+').replace(/_/g, '/'))) as { id?: unknown; userId?: unknown; sub?: unknown };
    const id = Number(payload.id ?? payload.userId ?? payload.sub);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/** Las operaciones sin dueño son de la v1 (antes del bloque 2): se envían con la sesión vigente, como antes. */
const esDelUsuario = (op: PendingOp, userId: number | null) => op.userId === undefined || op.userId === userId;

// ── Notificación a la UI ───────────────────────────────────────────────────────────────────────────────────
const listeners = new Set<() => void>();
let enviando = false;
/** Sube cada vez que un envío cambia algo en el servidor o en los conflictos: la pantalla recarga la ruta. */
let sincronizaciones = 0;
/** El último envío se detuvo por un 401 (o sin token) con cambios en cola: la UI pide iniciar sesión. */
let sesionRequerida = false;
function notify() { listeners.forEach((l) => l()); }

/** Lo que sigue en cola de ese usuario (el de la sesión, si no se dice), en el orden en que se hizo. */
export const listaPendientes = async (userId: number | null = idUsuarioSesion()): Promise<PendingOp[]> => {
  const ops = await todos<PendingOp>(PENDIENTES);
  return ops.filter((op) => esDelUsuario(op, userId)).sort((a, b) => a.createdAt - b.createdAt);
};

/** B1: ¿queda algo de esa OT en la cola del usuario en sesión? Mientras quede, nada nuevo de la OT sale directo. */
const hayPendientesDeOt = async (otId: string) => (await listaPendientes()).some((op) => op.contexto?.otId === otId);

/**
 * PT1 y N1: solo `OT_REASIGNADA` conserva la firma del cierre y lo leído del escaneo de un extra (es el único que
 * «Reintentar» puede sacar adelante).
 */
const conservaFirma = (codigo: string | null) => codigo === ('OT_REASIGNADA' satisfies CodigoErrorRuta);

function aConflicto(op: PendingOp, status: number, codigo: string | null): ConflictoCampo {
  const body = conservaFirma(codigo) ? op.body : sinDatosSensibles(op.body);
  return { ...op, body, status, codigo, detectadoEn: Date.now() };
}

/** Mueve la operación de la cola a conflictos en un solo `put`, con la misma clave. No escribe si hubo purga (B5). */
async function moverAConflicto(op: PendingOp, status: number, codigo: string | null, gen: number): Promise<void> {
  const conflicto = aConflicto(op, status, codigo);
  await transaccion<void>([PENDIENTES, CONFLICTOS], 'readwrite', (tx) => {
    tx.objectStore(PENDIENTES).delete(op.key);
    tx.objectStore(CONFLICTOS).put(conflicto);
  }, gen);
}

const quitarDeLaCola = (key: string, gen: number) =>
  transaccion<void>([PENDIENTES], 'readwrite', (tx) => { tx.objectStore(PENDIENTES).delete(key); }, gen);

/** Un ítem que otro mensajero se llevó, marcado aquí como «No estaba», es coherente: se descarta sin tarjeta. */
const descartableSinTarjeta = (op: PendingOp, codigo: string | null) =>
  codigo === ('ITEM_REUBICADO' satisfies CodigoErrorRuta) && op.contexto?.resultado === 'no_estaba';

/** Los conflictos del usuario en sesión, con el tope del día de la firma ya aplicado a todos los del celular (B4). */
export async function listaConflictos(): Promise<ConflictoCampo[]> {
  const userId = idUsuarioSesion();
  const conflictos = await transaccion<ConflictoCampo[]>([CONFLICTOS], 'readwrite', caducarFirmas);
  return conflictos.filter((c) => esDelUsuario(c, userId)).sort((a, b) => a.createdAt - b.createdAt);
}

// ── Envío HTTP con clave de idempotencia ───────────────────────────────────────────────────────────────────
/**
 * `token`: el que quien llama fijó al empezar (B5, N2a), sin valor por defecto (N11): leerlo aquí, tras las esperas de la
 * cola o del turno de la OT, podría tomar el de otra sesión.
 */
async function postWithKey(
  path: string, body: unknown, key: string, timeoutMs: number | undefined, token: string | null,
): Promise<unknown> {
  const ctrl = timeoutMs ? new AbortController() : null;
  const reloj = ctrl ? window.setTimeout(() => ctrl.abort(), timeoutMs) : 0;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: ctrl?.signal,
    });
  } catch {
    throw new RedError('red'); // fetch solo lanza por red o por la espera cortada; los HTTP se resuelven.
  } finally {
    if (reloj) window.clearTimeout(reloj);
  }
  if (!res.ok) {
    const e = (await res.json().catch(() => ({}))) as { error?: unknown; codigo?: unknown };
    throw new HttpError(res.status, typeof e.error === 'string' ? e.error : `HTTP ${res.status}`, typeof e.codigo === 'string' ? e.codigo : null, e);
  }
  return res.json().catch(() => ({}));
}

const esReintentable = (status: number) => status === 401 || status === 408 || status === 429 || status >= 500;

export interface OpcionesCampo {
  /** Corta la espera y encola con la misma clave (conexión lenta: 10 s al marcar, 20 s al cerrar). */
  timeoutMs?: number;
  /**
   * Un 5xx, 408, 429 o 401 encola en vez de propagarse: el servidor caído, ocupado o la sesión vencida no son errores del
   * mensajero (§7). El 401 además prende el aviso de «inicie sesión para enviarlos». Sin esta opción (Entregas, «Recoger sin
   * parada») todo rechazo se propaga como antes.
   */
  encolarSiFallaServidor?: boolean;
  /** Con `encolarSiFallaServidor`, el 429 se propaga en vez de encolarse: el cierre lo dice en pantalla (§7). */
  avisarLimite?: boolean;
  /** Un rechazo inmediato que cumple esto queda también en «Cambios que no se guardaron» antes de propagarse. */
  conflictoSi?: (status: number, codigo: string | null) => boolean;
  /**
   * B1 (el cierre): antes de enviarse, manda lo que su OT tiene en cola, con `timeoutMs` como tope de espera. Solo sale
   * directo si la cola de la OT quedó vacía; si no, se encola detrás. Así ninguna marca llega después del cierre.
   */
  enviarColaDeOtAntes?: boolean;
}

/** Espera la promesa, como mucho `ms` (sin tope si no se da). No rechaza: quien llama decide con lo que quedó en la cola. */
function conTope(p: Promise<unknown>, ms?: number): Promise<void> {
  const fin = p.then(() => undefined, () => undefined);
  if (!ms) return fin;
  let reloj = 0;
  const corte = new Promise<void>((resolve) => { reloj = window.setTimeout(resolve, ms); });
  return Promise.race([fin, corte]).finally(() => window.clearTimeout(reloj));
}

/**
 * B1: una escritura de campo a la vez por OT. La siguiente de la misma OT espera a que la anterior se resuelva (o quede en
 * cola, con su `createdAt` anterior), así una corrección enviada mientras la marca vieja sigue en vuelo no la adelanta.
 */
const turnos = new Map<string, Promise<void>>();
function enTurnoDeOt<T>(otId: string | undefined, fn: () => Promise<T>): Promise<T> {
  if (!otId) return fn();
  const actual = (turnos.get(otId) ?? Promise.resolve()).then(fn);
  const fin = actual.then(() => undefined, () => undefined);
  turnos.set(otId, fin);
  void fin.then(() => { if (turnos.get(otId) === fin) turnos.delete(otId); });
  return actual;
}

/**
 * Envía una escritura de campo. Con señal la manda directo y devuelve la respuesta en `result`; sin señal, con
 * la red caída o con la espera cortada, la encola para reenviarla luego con la misma clave. Un error HTTP SÍ se
 * propaga (`HttpError`), salvo un 5xx con `encolarSiFallaServidor`.
 *
 * B1: si su OT tiene algo en cola, no sale directo: se encola detrás y se envía la cola en orden (`createdAt`).
 *
 * N2a: la sesión queda fija al empezar, como en el envío de la cola (B5). El turno de la OT o la cola del cierre pueden
 * tardar 10–20 s; si en ese rato se cerró sesión o entró otro usuario, no sale directo con la sesión de otro: queda en la
 * cola de su dueño, y con la purga hecha no se escribe (`DatosPurgadosError`).
 */
export async function submitCampo(
  path: string,
  body: unknown,
  label: string,
  contexto?: ContextoCampo,
  opciones: OpcionesCampo = {},
): Promise<{ queued: boolean; result?: unknown; key: string }> {
  const gen = generacion;
  const token = localStorage.getItem('token');
  const userId = idUsuarioSesion();
  const key = crypto.randomUUID();
  const op: PendingOp = { key, path, body, label, createdAt: Date.now(), userId: userId ?? undefined, contexto };
  const otId = contexto?.otId;
  if (opciones.enviarColaDeOtAntes && otId && navigator.onLine && (await hayPendientesDeOt(otId))) {
    await conTope(flushQueue(), opciones.timeoutMs);
  }
  return enTurnoDeOt(otId, async () => {
    const detrasDeLaCola = !!otId && (await hayPendientesDeOt(otId));
    const mismaSesion = gen === generacion && idUsuarioSesion() === userId;
    if (navigator.onLine && !detrasDeLaCola && mismaSesion) {
      try {
        const result = await postWithKey(path, body, key, opciones.timeoutMs, token);
        return { queued: false, result, key };
      } catch (e) {
        if (e instanceof HttpError) {
          const encolable = !!opciones.encolarSiFallaServidor && esReintentable(e.status) && !(e.status === 429 && opciones.avisarLimite);
          if (encolable && e.status === 401) sesionRequerida = true;
          if (!encolable) {
            if (!esReintentable(e.status) && opciones.conflictoSi?.(e.status, e.codigo)) {
              await transaccion<void>([CONFLICTOS], 'readwrite', (tx) => { tx.objectStore(CONFLICTOS).put(aConflicto(op, e.status, e.codigo)); }, gen);
              sincronizaciones += 1;
              notify();
            }
            throw e;
          }
        }
        // red, espera cortada, servidor caído u ocupado, o sesión vencida → a la cola
      }
    }
    await transaccion<void>([PENDIENTES], 'readwrite', (tx) => { tx.objectStore(PENDIENTES).put(op); }, gen);
    notify();
    if (detrasDeLaCola && navigator.onLine) flushQueue().catch(() => { /* se reintenta luego */ });
    return { queued: true, key };
  });
}

export interface ResultadoEnvio {
  enviados: number;
  conflictos: number;
  pendientes: number;
  /** Un 401 detuvo el envío: la UI pide iniciar sesión para enviar lo pendiente. */
  requiereSesion: boolean;
}

/** B2: tope de cada envío de la cola (el del cierre, S16). Un `fetch` colgado no deja el envío tomado: el corte es de red. */
const ESPERA_ENVIO_COLA_MS = 20_000;

let envioEnCurso: Promise<ResultadoEnvio> | null = null;
/** N2: lo que se pide durante un envío (un «Reintentar», una marca detrás de la cola) sale en una vuelta más, con la lista nueva. */
let otraVuelta: Promise<ResultadoEnvio> | null = null;

async function enviarCola(): Promise<ResultadoEnvio> {
  // B5: la sesión con la que se envía queda fija al empezar. Si cambia el usuario o llega la purga, se corta.
  const gen = generacion;
  const token = localStorage.getItem('token');
  const userId = idUsuarioSesion();
  const ops = await listaPendientes(userId);
  let enviados = 0;
  let conflictos = 0;
  let descartados = 0;
  let requiereSesion = false;
  if (ops.length > 0 && !token) requiereSesion = true;
  else {
    for (const op of ops) {
      if (gen !== generacion || idUsuarioSesion() !== userId) break; // cerró sesión o entró otro usuario
      let rechazo: HttpError | null = null;
      try {
        await postWithKey(op.path, op.body, op.key, ESPERA_ENVIO_COLA_MS, token);
      } catch (e) {
        if (!(e instanceof HttpError)) break; // red o espera cortada: se reintenta después, con la misma clave
        if (esReintentable(e.status)) { requiereSesion = e.status === 401; break; } // sesión, límite o servidor: se conserva todo
        rechazo = e;
      }
      try {
        if (!rechazo) {
          await quitarDeLaCola(op.key, gen);
          enviados += 1;
        } else if (!op.contexto || descartableSinTarjeta(op, rechazo.codigo)) {
          // B3: las escrituras sin contexto de parada (entrega, devolución, «Recoger sin parada») se borran como en la v1:
          // su body lleva datos de quien recibe, firma o foto, y no tienen tarjeta en «Cambios que no se guardaron».
          await quitarDeLaCola(op.key, gen);
          descartados += 1;
        } else {
          await moverAConflicto(op, rechazo.status, rechazo.codigo, gen);
          conflictos += 1;
        }
      } catch (e) {
        if (e instanceof DatosPurgadosError) break; // se cerró sesión durante el envío: no se escribe nada más
        throw e;
      }
      notify();
    }
  }
  if (enviados + conflictos + descartados > 0) sincronizaciones += 1;
  return { enviados, conflictos, pendientes: (await listaPendientes()).length, requiereSesion };
}

/**
 * Reenvía la cola del usuario en sesión, en el orden en que se hizo. Un solo envío a la vez; lo que se pide mientras
 * tanto sale en una vuelta más al terminar (N2), y esa es la promesa que recibe quien lo pidió.
 */
export function flushQueue(): Promise<ResultadoEnvio> {
  if (envioEnCurso) {
    otraVuelta ??= envioEnCurso.then(() => undefined, () => undefined).then(() => { otraVuelta = null; return flushQueue(); });
    return otraVuelta;
  }
  enviando = true;
  notify();
  envioEnCurso = enviarCola()
    .then((r) => { sesionRequerida = r.requiereSesion; return r; })
    .finally(() => {
      envioEnCurso = null;
      enviando = false;
      notify();
    });
  return envioEnCurso;
}

// ── Conflictos: reintentar y descartar ─────────────────────────────────────────────────────────────────────
/** «Reintentar»: devuelve a la cola los conflictos de esa OT con su clave y su `createdAt`, y envía. */
export async function reintentarConflictos(otId: string): Promise<ResultadoEnvio> {
  const gen = generacion;
  const deLaOt = (await listaConflictos()).filter((c) => c.contexto?.otId === otId);
  await transaccion<void>([PENDIENTES, CONFLICTOS], 'readwrite', (tx) => {
    deLaOt.forEach(({ status: _s, codigo: _c, detectadoEn: _d, ...op }) => {
      tx.objectStore(CONFLICTOS).delete(op.key);
      tx.objectStore(PENDIENTES).put(op);
    });
  }, gen);
  notify();
  return flushQueue();
}

/** «Entendido» / «No la tengo»: borra el conflicto (con su firma, si la tenía). */
export async function descartarConflicto(key: string): Promise<void> {
  await transaccion<void>([CONFLICTOS], 'readwrite', (tx) => { tx.objectStore(CONFLICTOS).delete(key); });
  notify();
}

export async function descartarConflictosDeOt(otId: string): Promise<void> {
  const deLaOt = (await listaConflictos()).filter((c) => c.contexto?.otId === otId);
  await transaccion<void>([CONFLICTOS], 'readwrite', (tx) => { deLaOt.forEach((c) => tx.objectStore(CONFLICTOS).delete(c.key)); });
  notify();
}

// ── P8: la última ruta en el celular ───────────────────────────────────────────────────────────────────────
/**
 * Lo que se guarda, por lista blanca (N6): lo que la ruta sin señal necesita. Las entregas no (llevan dirección y el nombre
 * de una persona), y un campo raíz nuevo de `MiRutaDto` tampoco, hasta que alguien decida aquí que va al celular.
 */
export type RutaParaGuardar = Pick<MiRutaDto, 'generadoEn' | 'paradas' | 'motivosLlegada'>;
interface RutaGuardada { userId: number; diaBogota: string; guardadaEn: number; dto: RutaParaGuardar }

/** Guarda la ruta del mensajero (una sola en el celular: la de otro usuario se borra). Quien opera ajenas no la guarda: lo decide el llamador. */
export async function guardarRutaEnCelular(userId: number, ruta: MiRutaDto): Promise<void> {
  const dto: RutaParaGuardar = { generadoEn: ruta.generadoEn, paradas: ruta.paradas, motivosLlegada: ruta.motivosLlegada };
  const registro: RutaGuardada = { userId, diaBogota: diaBogota(), guardadaEn: Date.now(), dto };
  await transaccion<void>([RUTA], 'readwrite', (tx) => {
    // B5: si la sesión se cerró mientras llegaba la ruta, no se guarda (el cierre ya borró el token y purga detrás).
    if (!localStorage.getItem('token')) return;
    tx.objectStore(RUTA).clear();
    tx.objectStore(RUTA).put(registro);
  });
}

/** La ruta guardada de hoy para ese usuario. La de otro día o de otro usuario se borra al leerla. */
export async function leerRutaGuardada(userId: number): Promise<RutaParaGuardar | null> {
  const registros = await todos<RutaGuardada>(RUTA);
  const vigente = registros.find((r) => r.userId === userId && r.diaBogota === diaBogota());
  if (registros.length > (vigente ? 1 : 0)) {
    await transaccion<void>([RUTA], 'readwrite', (tx) => {
      registros.filter((r) => r !== vigente).forEach((r) => tx.objectStore(RUTA).delete(r.userId));
    });
  }
  return vigente?.dto ?? null;
}

/** 401: se borra la ruta guardada; la cola y los conflictos se conservan para cuando vuelva a entrar. */
export async function borrarRutaGuardada(): Promise<void> {
  await transaccion<void>([RUTA], 'readwrite', (tx) => tx.objectStore(RUTA).clear());
}

/** Cambios que se perderían al cerrar sesión (PT6): lo que sigue en cola del usuario en sesión. */
export async function contarCambiosSinEnviar(): Promise<number> {
  return (await listaPendientes()).length;
}

/**
 * Cierre de sesión explícito: borra la ruta guardada, la cola y los conflictos (con sus firmas). B5: sube la generación
 * antes de abrir su transacción, así un envío o una escritura que seguía en curso ya no vuelve a guardar nada.
 */
export async function purgarDatosDeCampo(): Promise<void> {
  generacion += 1;
  await transaccion<void>([PENDIENTES, CONFLICTOS, RUTA], 'readwrite', (tx) => {
    tx.objectStore(PENDIENTES).clear();
    tx.objectStore(CONFLICTOS).clear();
    tx.objectStore(RUTA).clear();
  });
  notify();
}

/** Borra los registros con `campo` hasta `hasta` inclusive, o sin él (un registro sin hora no es de una sesión posterior). */
function borrarHasta(almacen: IDBObjectStore, campo: 'createdAt' | 'guardadaEn', hasta: number): void {
  const req = almacen.openCursor();
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    const hora = (cursor.value as Record<string, unknown>)[campo];
    if (!(typeof hora === 'number' && hora > hasta)) cursor.delete();
    cursor.continue();
  };
}

/**
 * N3 y N7: termina el borrado que dejó a medias un cierre de sesión. `hasta` es la hora de ese cierre (la guarda la marca
 * de `api.ts`): borra lo que la cola y los conflictos crearon hasta entonces (`createdAt`) y la ruta guardada hasta
 * entonces (`guardadaEn`). Lo de una sesión que entró después es posterior y queda, aunque esa sesión ya terminara: la
 * cola que conserva un 401 es justo lo que no se puede perder (R3).
 *
 * Solo sin sesión: si al tener la BD ya hay token, no crea su transacción, no borra nada y resuelve `false` (la marca
 * queda). Entre esa comprobación y crear la transacción no hay `await`, así que si la sesión aún no entró, su transacción
 * queda creada antes que cualquier escritura de esa sesión. Al iniciar sesión el token se pone al terminar la espera de
 * `completarPurgaCampo`, o al cortarla: una purga que llega tarde lo encuentra y no borra.
 *
 * No sube `generacion`, a diferencia del cierre: lo que siga en curso es de una sesión posterior (la del cierre quedó
 * cortada con su propia subida) y tiene que poder escribir. Rechaza si la BD o la transacción fallan.
 */
export async function completarPurgaPendiente(hasta: number): Promise<boolean> {
  const db = await openDB();
  if (localStorage.getItem('token') !== null) return false;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([PENDIENTES, CONFLICTOS, RUTA], 'readwrite');
    borrarHasta(tx.objectStore(PENDIENTES), 'createdAt', hasta);
    borrarHasta(tx.objectStore(CONFLICTOS), 'createdAt', hasta);
    borrarHasta(tx.objectStore(RUTA), 'guardadaEn', hasta);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  notify();
  return true;
}

// ── Envío automático: al recuperar la señal y al volver a la app ───────────────────────────────────────────
function enviarSiHaySenal() {
  if (navigator.onLine) flushQueue().catch(() => { /* se reintenta luego */ });
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', enviarSiHaySenal);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') enviarSiHaySenal(); });
}

// ── Hooks ──────────────────────────────────────────────────────────────────────────────────────────────────
/** Hook de la cola: lo pendiente del usuario, estado de la señal, envío manual (CA-15) y avisos del envío. */
export function usePendingQueue() {
  const [ops, setOps] = useState<PendingOp[]>([]);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [flushing, setFlushing] = useState(enviando);
  const [sincronizadas, setSincronizadas] = useState(sincronizaciones);
  const [requiereSesion, setRequiereSesion] = useState(sesionRequerida);

  useEffect(() => {
    let vivo = true;
    const refrescar = () => {
      setFlushing(enviando);
      setSincronizadas(sincronizaciones);
      setRequiereSesion(sesionRequerida);
      listaPendientes().then((p) => { if (vivo) setOps(p); }).catch(() => {});
    };
    refrescar();
    listeners.add(refrescar);
    const on = () => { setOnline(true); refrescar(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { vivo = false; listeners.delete(refrescar); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const flush = useCallback(() => flushQueue(), []);
  return { count: ops.length, ops, online, flushing, flush, requiereSesion, sincronizadas };
}

/** Hook de «Cambios que no se guardaron»: los conflictos del usuario en sesión, del más viejo al más nuevo. */
export function useConflictosCampo(): ConflictoCampo[] {
  const [conflictos, setConflictos] = useState<ConflictoCampo[]>([]);
  useEffect(() => {
    let vivo = true;
    const refrescar = () => { listaConflictos().then((c) => { if (vivo) setConflictos(c); }).catch(() => {}); };
    refrescar();
    listeners.add(refrescar);
    return () => { vivo = false; listeners.delete(refrescar); };
  }, []);
  return conflictos;
}
