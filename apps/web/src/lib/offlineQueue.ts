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
// - Un solo envío a la vez y solo con las operaciones del usuario en sesión. 401, 429, 5xx y red detienen el
//   envío y conservan todo; los demás 4xx pasan a conflictos.
// - PII en el dispositivo (para william): la firma de quien entrega vive solo en el body del cierre en cola. En un
//   conflicto se borra en el mismo `put`, salvo OT_REASIGNADA (PT1), que la conserva hasta «Reintentar» con éxito,
//   «Entendido», el cierre de sesión o el fin del día en Bogotá. Nada de esto va a la consola ni a la URL.
// Sin dependencias: IndexedDB a mano.

import { useCallback, useEffect, useState } from 'react';
import type { MiRutaDto } from '@operaciones/shared-types';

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

// ── IndexedDB ──────────────────────────────────────────────────────────────────────────────────────────────
let conexion: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (conexion) return conexion;
  conexion = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      // v1 → v2: crea lo que falte y conserva las operaciones que ya estaban en cola.
      const db = req.result;
      if (!db.objectStoreNames.contains(PENDIENTES)) db.createObjectStore(PENDIENTES, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(CONFLICTOS)) db.createObjectStore(CONFLICTOS, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(RUTA)) db.createObjectStore(RUTA, { keyPath: 'userId' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Otra pestaña con una versión nueva pide la BD: se suelta para no bloquearla.
      db.onversionchange = () => { db.close(); conexion = null; };
      db.onclose = () => { conexion = null; };
      resolve(db);
    };
    req.onerror = () => { conexion = null; reject(req.error); };
  });
  return conexion;
}

/** Transacción sobre uno o varios almacenes; resuelve al confirmarse (no al pedirse). */
async function transaccion<T>(almacenes: Almacen[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest | void): Promise<T> {
  const db = await openDB();
  return new Promise<T>((resolve, reject) => {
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

export const listaPendientes = async (): Promise<PendingOp[]> => {
  const userId = idUsuarioSesion();
  const ops = await todos<PendingOp>(PENDIENTES);
  return ops.filter((op) => esDelUsuario(op, userId)).sort((a, b) => a.createdAt - b.createdAt);
};

/** Quita la firma del cierre (PT1): devuelve el body sin `firmante`. */
function sinFirma(body: unknown): unknown {
  if (!body || typeof body !== 'object' || !('firmante' in body)) return body;
  const { firmante: _firmante, ...resto } = body as Record<string, unknown>;
  return resto;
}

const conservaFirma = (codigo: string | null) => codigo === 'OT_REASIGNADA';

function aConflicto(op: PendingOp, status: number, codigo: string | null): ConflictoCampo {
  const body = conservaFirma(codigo) ? op.body : sinFirma(op.body);
  return { ...op, body, status, codigo, detectadoEn: Date.now() };
}

/** Mueve la operación de la cola a conflictos en un solo `put`, con la misma clave. */
async function moverAConflicto(op: PendingOp, status: number, codigo: string | null): Promise<void> {
  const conflicto = aConflicto(op, status, codigo);
  await transaccion<void>([PENDIENTES, CONFLICTOS], 'readwrite', (tx) => {
    tx.objectStore(PENDIENTES).delete(op.key);
    tx.objectStore(CONFLICTOS).put(conflicto);
  });
}

/** Un ítem que otro mensajero se llevó, marcado aquí como «No estaba», es coherente: se descarta sin tarjeta. */
const descartableSinTarjeta = (op: PendingOp, codigo: string | null) => codigo === 'ITEM_REUBICADO' && op.contexto?.resultado === 'no_estaba';

/** Los conflictos del usuario en sesión. Al pasar el día en Bogotá, la firma conservada (PT1) se borra. */
export async function listaConflictos(): Promise<ConflictoCampo[]> {
  const userId = idUsuarioSesion();
  const hoy = diaBogota();
  const conflictos = (await todos<ConflictoCampo>(CONFLICTOS)).filter((c) => esDelUsuario(c, userId));
  const vencidos = conflictos.filter((c) => c.body !== sinFirma(c.body) && diaBogota(c.detectadoEn) !== hoy);
  if (vencidos.length > 0) {
    await transaccion<void>([CONFLICTOS], 'readwrite', (tx) => {
      vencidos.forEach((c) => { c.body = sinFirma(c.body); tx.objectStore(CONFLICTOS).put(c); });
    });
  }
  return conflictos.sort((a, b) => a.createdAt - b.createdAt);
}

// ── Envío HTTP con clave de idempotencia ───────────────────────────────────────────────────────────────────
async function postWithKey(path: string, body: unknown, key: string, timeoutMs?: number): Promise<unknown> {
  const token = localStorage.getItem('token');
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
}

/**
 * Envía una escritura de campo. Con señal la manda directo y devuelve la respuesta en `result`; sin señal, con
 * la red caída o con la espera cortada, la encola para reenviarla luego con la misma clave. Un error HTTP SÍ se
 * propaga (`HttpError`), salvo un 5xx con `encolarSiFallaServidor`.
 */
export async function submitCampo(
  path: string,
  body: unknown,
  label: string,
  contexto?: ContextoCampo,
  opciones: OpcionesCampo = {},
): Promise<{ queued: boolean; result?: unknown; key: string }> {
  const key = crypto.randomUUID();
  const op: PendingOp = { key, path, body, label, createdAt: Date.now(), userId: idUsuarioSesion() ?? undefined, contexto };
  if (navigator.onLine) {
    try {
      const result = await postWithKey(path, body, key, opciones.timeoutMs);
      return { queued: false, result, key };
    } catch (e) {
      if (e instanceof HttpError) {
        const encolable = !!opciones.encolarSiFallaServidor && esReintentable(e.status) && !(e.status === 429 && opciones.avisarLimite);
        if (encolable && e.status === 401) sesionRequerida = true;
        if (!encolable) {
          if (!esReintentable(e.status) && opciones.conflictoSi?.(e.status, e.codigo)) {
            await transaccion<void>([CONFLICTOS], 'readwrite', (tx) => { tx.objectStore(CONFLICTOS).put(aConflicto(op, e.status, e.codigo)); });
            sincronizaciones += 1;
            notify();
          }
          throw e;
        }
      }
      // red, espera cortada, servidor caído u ocupado, o sesión vencida → a la cola
    }
  }
  await transaccion<void>([PENDIENTES], 'readwrite', (tx) => { tx.objectStore(PENDIENTES).put(op); });
  notify();
  return { queued: true, key };
}

export interface ResultadoEnvio {
  enviados: number;
  conflictos: number;
  pendientes: number;
  /** Un 401 detuvo el envío: la UI pide iniciar sesión para enviar lo pendiente. */
  requiereSesion: boolean;
}

let envioEnCurso: Promise<ResultadoEnvio> | null = null;

async function enviarCola(): Promise<ResultadoEnvio> {
  const ops = await listaPendientes();
  let enviados = 0;
  let conflictos = 0;
  let requiereSesion = false;
  if (ops.length > 0 && !localStorage.getItem('token')) requiereSesion = true;
  else {
    for (const op of ops) {
      try {
        await postWithKey(op.path, op.body, op.key);
        await transaccion<void>([PENDIENTES], 'readwrite', (tx) => { tx.objectStore(PENDIENTES).delete(op.key); });
        enviados += 1;
      } catch (e) {
        if (!(e instanceof HttpError)) break; // red: se reintenta después
        if (esReintentable(e.status)) { requiereSesion = e.status === 401; break; } // sesión, límite o servidor: se conserva todo
        if (descartableSinTarjeta(op, e.codigo)) {
          await transaccion<void>([PENDIENTES], 'readwrite', (tx) => { tx.objectStore(PENDIENTES).delete(op.key); });
        } else {
          await moverAConflicto(op, e.status, e.codigo);
          conflictos += 1;
        }
      }
      notify();
    }
  }
  if (enviados + conflictos > 0) sincronizaciones += 1;
  return { enviados, conflictos, pendientes: (await listaPendientes()).length, requiereSesion };
}

/** Reenvía la cola del usuario en sesión, en el orden en que se hizo. Un solo envío a la vez. */
export function flushQueue(): Promise<ResultadoEnvio> {
  if (envioEnCurso) return envioEnCurso;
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
  const deLaOt = (await listaConflictos()).filter((c) => c.contexto?.otId === otId);
  await transaccion<void>([PENDIENTES, CONFLICTOS], 'readwrite', (tx) => {
    deLaOt.forEach(({ status: _s, codigo: _c, detectadoEn: _d, ...op }) => {
      tx.objectStore(CONFLICTOS).delete(op.key);
      tx.objectStore(PENDIENTES).put(op);
    });
  });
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
/** Lo que se guarda: la ruta sin entregas (llevan dirección y el nombre de una persona). */
export type RutaParaGuardar = Omit<MiRutaDto, 'entregas'>;
interface RutaGuardada { userId: number; diaBogota: string; guardadaEn: number; dto: RutaParaGuardar }

/** Guarda la ruta del mensajero (una sola en el celular: la de otro usuario se borra). Quien opera ajenas no la guarda: lo decide el llamador. */
export async function guardarRutaEnCelular(userId: number, ruta: MiRutaDto): Promise<void> {
  const { entregas: _entregas, ...dto } = ruta;
  const registro: RutaGuardada = { userId, diaBogota: diaBogota(), guardadaEn: Date.now(), dto };
  await transaccion<void>([RUTA], 'readwrite', (tx) => { tx.objectStore(RUTA).clear(); tx.objectStore(RUTA).put(registro); });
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

/** Cierre de sesión explícito: borra la ruta guardada, la cola y los conflictos (con sus firmas). */
export async function purgarDatosDeCampo(): Promise<void> {
  await transaccion<void>([PENDIENTES, CONFLICTOS, RUTA], 'readwrite', (tx) => {
    tx.objectStore(PENDIENTES).clear();
    tx.objectStore(CONFLICTOS).clear();
    tx.objectStore(RUTA).clear();
  });
  notify();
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
