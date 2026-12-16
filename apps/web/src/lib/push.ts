// Avisos push del celular del mensajero (Épica #15021, bloque 5; spec §12, delta §9.2 y §10).
//
// Solo se importa de forma estática desde chunks perezosos («Activar avisos» de «Mi ruta» y la campana) y de forma
// dinámica desde `auth.tsx` (la baja al cerrar sesión): nunca viaja en el chunk de /login (§9.2, punto 4).
//
// Lo único que se guarda en el celular es `flito-push:<idUsuario>` (id interno opaco, sin PII) con `activo`,
// `pospuesto` o `desactivado`: que la resincronización del inicio de sesión no deshaga un «Desactivar» y que un segundo
// mensajero en el mismo celular decida por sí mismo. El permiso se pide SOLO dentro de un clic (gesto del usuario).
import type { PlataformaPush, SuscripcionPushCuerpo } from '@operaciones/shared-types';
import { avisosApi } from './avisosApi';

export type PreferenciaPush = 'activo' | 'pospuesto' | 'desactivado';
type IdUsuario = number | string;

/** Sin service worker activo en este tiempo (p. ej. en desarrollo), se da por fallido: nunca «Activando…» sin fin. */
const ESPERA_SW_MS = 10_000;

const clave = (id: IdUsuario) => `flito-push:${id}`;

export function leerPreferencia(id: IdUsuario): PreferenciaPush | null {
  try {
    const v = localStorage.getItem(clave(id));
    return v === 'activo' || v === 'pospuesto' || v === 'desactivado' ? v : null;
  } catch { return null; }
}

export function guardarPreferencia(id: IdUsuario, v: PreferenciaPush): void {
  try { localStorage.setItem(clave(id), v); } catch { /* almacenamiento no disponible: se decide de nuevo al montar */ }
}

export function soportaPush(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** iPhone o iPad (el iPad nuevo se presenta como un Mac con pantalla táctil). */
export function esIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** iOS 16.4 o superior: desde ahí una app instalada en la pantalla de inicio recibe push. Sin versión legible, se asume reciente. */
export function iosConPush(): boolean {
  const m = /OS (\d+)[._](\d+)/.exec(navigator.userAgent);
  if (!m) return true;
  const mayor = Number(m[1]);
  return mayor > 16 || (mayor === 16 && Number(m[2]) >= 4);
}

export function esAndroid(): boolean {
  return /Android/i.test(navigator.userAgent);
}

/** Abierta desde el ícono de la pantalla de inicio (PWA instalada). */
export function esInstalada(): boolean {
  const standalone = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return standalone || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Plataforma gruesa que acepta el contrato (`PLATAFORMAS_PUSH`): nunca el user agent. */
function plataforma(): PlataformaPush {
  if (esIos()) return 'ios_pwa';
  if (esAndroid()) return 'android';
  if (/Windows|Macintosh|Linux|CrOS/.test(navigator.userAgent)) return 'escritorio';
  return 'otro';
}

/** Clave VAPID en base64url → bytes, como la pide `applicationServerKey`. */
function claveABytes(b64url: string): Uint8Array<ArrayBuffer> {
  const relleno = '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob((b64url + relleno).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function cuerpoDe(sub: PushSubscription): SuscripcionPushCuerpo | null {
  const j = sub.toJSON();
  const p256dh = j.keys?.p256dh;
  const auth = j.keys?.auth;
  if (!j.endpoint || !p256dh || !auth) return null;
  return { endpoint: j.endpoint, keys: { p256dh, auth }, plataforma: plataforma() };
}

async function registroListo(): Promise<ServiceWorkerRegistration> {
  let espera: number | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, rechazar) => { espera = window.setTimeout(() => rechazar(new Error('sin service worker')), ESPERA_SW_MS); }),
    ]);
  } finally { window.clearTimeout(espera); }
}

/** La suscripción de este navegador, si la hay. Nunca pide permiso. */
export async function suscripcionActual(): Promise<PushSubscription | null> {
  if (!soportaPush()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

async function suscribirYRegistrar(clavePublica: string): Promise<void> {
  const reg = await registroListo();
  const sub = (await reg.pushManager.getSubscription())
    ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveABytes(clavePublica) });
  const cuerpo = cuerpoDe(sub);
  if (!cuerpo) throw new Error('suscripción incompleta');
  await avisosApi.suscribir(cuerpo);
}

/** `cerrado`: la persona cerró el cuadro del permiso sin elegir (vuelve a «listo» sin mensaje). */
export type ResultadoActivar = 'activo' | 'denegado' | 'cerrado' | 'error';

/** «Activar avisos», DENTRO del clic: el permiso primero (iOS solo lo pide con un gesto), luego la suscripción y el POST. */
export async function activar(id: IdUsuario, clavePublica: string): Promise<ResultadoActivar> {
  let permiso: NotificationPermission;
  try { permiso = await Notification.requestPermission(); } catch { return 'error'; }
  if (permiso === 'denied') return 'denegado';
  if (permiso !== 'granted') return 'cerrado';
  try {
    await suscribirYRegistrar(clavePublica);
    guardarPreferencia(id, 'activo');
    return 'activo';
  } catch { return 'error'; }
}

/** «Desactivar»: primero la baja en el servidor; si falla, lanza y nada cambia (la línea sigue en «activos»). */
export async function desactivar(id: IdUsuario): Promise<void> {
  const sub = await suscripcionActual();
  if (sub) {
    await avisosApi.darDeBaja(sub.endpoint);
    await sub.unsubscribe().catch(() => false);
  }
  guardarPreferencia(id, 'desactivado');
}

/**
 * Resincroniza en silencio, sin gesto (al iniciar sesión, desde la campana, y al montar «Mi ruta»): solo con el permiso
 * concedido y este usuario en `activo` (delta §9.2). Si el `subscribe()` sin gesto falla (iOS), devuelve `false` y la
 * persona lo activa con un toque.
 */
export async function resincronizar(id: IdUsuario, clavePublica?: string | null): Promise<boolean> {
  if (!soportaPush() || Notification.permission !== 'granted' || leerPreferencia(id) !== 'activo') return false;
  try {
    const clavePush = clavePublica ?? (await avisosApi.clavePublica()).clave;
    if (!clavePush) return false;
    await suscribirYRegistrar(clavePush);
    return true;
  } catch { return false; }
}

/**
 * Cierre de sesión explícito (F8, X5): baja local y en el servidor con el token tomado ANTES de borrarlo. Best-effort:
 * nunca bloquea la salida. Un 401 no cierra nada (excepción en `api.ts`): la sesión ya se cerró y el push no lleva PII.
 * Un 401 de la sesión (`SESSION_ENDED_EVENT`) NO llama aquí: la suscripción se conserva para el mismo usuario (X5).
 */
export async function darDeBajaAlSalir(token: string | null): Promise<void> {
  if (!token) return;
  const sub = await suscripcionActual().catch(() => null);
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => false);
  await avisosApi.darDeBaja(endpoint, { Authorization: `Bearer ${token}` }).catch(() => undefined);
}
