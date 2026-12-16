// FLITO avisos — despacho del web push (Épica #15021, ADR-0062 (f) W1 e (i) AV1; diseño §4.2 y §13.4). Molde: el
// outbox de ADR-0060 (`flito-envio-soportes.cola.ts`): toma con FOR UPDATE SKIP LOCKED + arrendamiento, y el envío
// sale del API DESPUÉS del commit, nunca dentro de la transacción del negocio.
//
// ── Reglas de negocio ────────────────────────────────────────────────────────────────────────────
//
// RN-PD1  La fila del aviso es la cola: `push_estado = 'pendiente'` y `push_proximo_en <= ahora`. Tomarla suma un
//         intento y mueve `push_proximo_en` al fin del arrendamiento (`ARRENDAMIENTO_PUSH_MS`, 2 min): si el proceso
//         muere a mitad, la fila vuelve sola a la cola.
// RN-PD2  Desenlace por aviso: alguna suscripción aceptó → `enviado`; el usuario no tiene suscripciones (o todas
//         respondieron 404/410 y se borraron) → `sin_suscripcion`; si no, reintento a 1, 5 y 15 min y, al cuarto
//         fallo, `fallido`. El cierre exige el MISMO arrendamiento: un tomador vencido no pisa al que vino después.
// RN-PD3  Por suscripción: éxito → `ultimo_exito_en` y `fallos_consecutivos = 0`; 404/410 → se borra; otro fallo →
//         `fallos_consecutivos + 1` (la purga diaria borra las de 5 o más, `flito-avisos.cron.ts`).
// RN-PD4  Varias réplicas: sin candado; SKIP LOCKED + arrendamiento reparten las filas. La entrega es «al menos una
//         vez»: el `tag` (por objeto referenciado, RN-PU7; la toma devuelve `ref_id` para armarlo) colapsa un
//         duplicado en el sistema operativo.
// RN-PD5  Dos disparadores: la patada después del commit del negocio (`patearDespachoPush`) y el barrido cada 60 s.
//         Con el push apagado (RN-PU1) no corre ninguno.
// RN-PD6  Logs: conteos, ids de aviso y de suscripción y el código HTTP; nunca el endpoint ni el error de `web-push`.
// RN-PD7  La toma resuelve para el payload solo el alias del organismo (RN-PU7): nunca el nombre de la compañía, que
//         con un cliente persona natural es su nombre completo y saldría en la pantalla bloqueada del mensajero.
import os from 'os';
import { and, eq, sql } from 'drizzle-orm';
import { TIPOS_AVISO_LOGISTICA, type EstadoPushAviso, type TipoAvisoLogistica } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoAvisosUsuario } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import {
  borrarSuscripcion, enviarPush, estadoConfigPush, payloadPushAviso, pushEncendido, registrarExitoSuscripcion,
  registrarFalloSuscripcion, suscripcionesDeUsuarios, type SuscripcionDestino,
} from './flito-avisos-push.service.js';

const A = flitoAvisosUsuario;
const log = loggerFor('flito-avisos-push-despacho');
const HOST_ID = `${os.hostname()}-${process.pid}`;

/** RN-PD1. */
export const ARRENDAMIENTO_PUSH_MS = 2 * 60_000;
/** RN-PD2: espera tras el 1.º, 2.º y 3.º fallo; el 4.º es terminal. */
export const REINTENTOS_PUSH_MIN = [1, 5, 15] as const;
export const MAX_INTENTOS_PUSH = REINTENTOS_PUSH_MIN.length + 1;
/** Avisos por toma y envíos simultáneos dentro de una toma (cabe holgado en el arrendamiento). */
export const LOTE_DESPACHO_PUSH = 25;
export const CONCURRENCIA_DESPACHO_PUSH = 5;
/** Tomas por disparo: lo que no cabe lo recoge el barrido siguiente. */
export const MAX_TOMAS_POR_DISPARO = 10;
/** RN-PD5. */
export const BARRIDO_PUSH_MS = 60_000;

const nombreDeError = (e: unknown): string => (e instanceof Error && e.name ? e.name : 'error');
const esTipoLogistica = (t: string): t is TipoAvisoLogistica => (TIPOS_AVISO_LOGISTICA as readonly string[]).includes(t);

export type DesenlaceEnvioAviso = 'enviado' | 'sin_suscripcion' | 'fallo';

/** RN-PD2. `intentos` = intentos hechos, contando el que acaba de terminar. Pura (sin E/S). */
export function desenlacePush(intentos: number, desenlace: DesenlaceEnvioAviso, ahora: Date):
  { estado: EstadoPushAviso; proximoEn: Date | null } {
  if (desenlace === 'enviado') return { estado: 'enviado', proximoEn: null };
  if (desenlace === 'sin_suscripcion') return { estado: 'sin_suscripcion', proximoEn: null };
  if (intentos >= MAX_INTENTOS_PUSH) return { estado: 'fallido', proximoEn: null };
  const espera: number = REINTENTOS_PUSH_MIN[Math.min(Math.max(intentos, 1), REINTENTOS_PUSH_MIN.length) - 1] ?? 15;
  return { estado: 'pendiente', proximoEn: new Date(ahora.getTime() + espera * 60_000) };
}

/** RN-PD1: la toma. El arrendamiento (`hasta`) es también la marca con la que se cierra la fila. */
export function sentenciaTomaPush(e: { limite: number; ahora: Date; hasta: Date }) {
  return sql`
    WITH candidatas AS (
      SELECT a.id
        FROM flito_avisos_usuario a
       WHERE a.push_estado = 'pendiente'
         AND a.push_proximo_en <= ${e.ahora.toISOString()}::timestamptz
       ORDER BY a.push_proximo_en, a.id
       LIMIT ${e.limite}
       FOR UPDATE SKIP LOCKED
    )
    UPDATE flito_avisos_usuario x
       SET push_intentos = x.push_intentos + 1,
           push_proximo_en = ${e.hasta.toISOString()}::timestamptz
      FROM candidatas k
     WHERE x.id = k.id
    RETURNING x.id, x.usuario_id, x.tipo, x.cantidad, x.push_intentos, x.ref_id,
      (SELECT COALESCE(o.alias, o.codigo) FROM organismos_transito_config o WHERE o.codigo = x.organismo_codigo)
        AS organismo_nombre`;
}

function filasDe(r: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(r)) return r as Array<Record<string, unknown>>;
  const rows = (r as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [];
}

interface AvisoTomado {
  id: string;
  usuarioId: number;
  tipo: string;
  cantidad: number | null;
  intentos: number;
  organismoNombre: string | null;
  refId: string | null;
}

const aTexto = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

export interface ResultadoDespachoPush {
  tomados: number;
  enviados: number;
  sinSuscripcion: number;
  reintentos: number;
  fallidos: number;
  suscripcionesBorradas: number;
  /** Cierres que no aplicaron porque otro tomador ya tenía la fila (arrendamiento vencido). */
  cierresPerdidos: number;
}

const resultadoVacio = (): ResultadoDespachoPush => ({
  tomados: 0, enviados: 0, sinSuscripcion: 0, reintentos: 0, fallidos: 0, suscripcionesBorradas: 0, cierresPerdidos: 0,
});

/** RN-PD2: cierra la fila solo si sigue siendo de este tomador (mismo arrendamiento). */
async function cerrarAviso(id: string, hasta: Date, estado: EstadoPushAviso, proximoEn: Date | null): Promise<boolean> {
  const filas = await db.update(A).set({ pushEstado: estado, pushProximoEn: proximoEn })
    .where(and(eq(A.id, id), eq(A.pushEstado, 'pendiente'), eq(A.pushProximoEn, hasta)))
    .returning({ id: A.id });
  return filas.length > 0;
}

async function despacharAviso(a: AvisoTomado, suscripciones: readonly SuscripcionDestino[], borradas: Set<string>,
  ahora: Date, hasta: Date, r: ResultadoDespachoPush): Promise<void> {
  if (!esTipoLogistica(a.tipo)) {
    // Inalcanzable por construcción (solo la escritura de logística pone `pendiente`): se cierra sin enviar.
    await cerrarAviso(a.id, hasta, 'no_aplica', null);
    return;
  }
  const payload = payloadPushAviso({
    id: a.id, tipo: a.tipo, cantidad: a.cantidad, organismoNombre: a.organismoNombre, refId: a.refId,
  });
  let exitos = 0;
  let fallos = 0;
  for (const s of suscripciones) {
    if (borradas.has(s.id)) continue;
    const envio = await enviarPush(s, payload);
    if (envio.resultado === 'enviado') {
      exitos += 1;
      await registrarExitoSuscripcion(s.id, ahora);
    } else if (envio.resultado === 'caducada') {
      borradas.add(s.id);
      r.suscripcionesBorradas += 1;
      await borrarSuscripcion(s.id);
    } else {
      fallos += 1;
      log.warn({ avisoId: a.id, suscripcionId: s.id, status: envio.status }, 'push: el servicio no aceptó el envío');
      await registrarFalloSuscripcion(s.id);
    }
  }
  const desenlace: DesenlaceEnvioAviso = exitos > 0 ? 'enviado' : fallos > 0 ? 'fallo' : 'sin_suscripcion';
  const { estado, proximoEn } = desenlacePush(a.intentos, desenlace, ahora);
  if (!(await cerrarAviso(a.id, hasta, estado, proximoEn))) {
    r.cierresPerdidos += 1;
    return;
  }
  if (estado === 'enviado') r.enviados += 1;
  else if (estado === 'sin_suscripcion') r.sinSuscripcion += 1;
  else if (estado === 'fallido') r.fallidos += 1;
  else r.reintentos += 1;
}

/** Una toma y su envío. `ahora` inyectable para el test. */
export async function despacharLotePush(o: { ahora?: Date; limite?: number } = {}): Promise<ResultadoDespachoPush> {
  const ahora = o.ahora ?? new Date();
  const hasta = new Date(ahora.getTime() + ARRENDAMIENTO_PUSH_MS);
  const r = resultadoVacio();
  const tomados: AvisoTomado[] = filasDe(await db.execute(sentenciaTomaPush({
    limite: o.limite ?? LOTE_DESPACHO_PUSH, ahora, hasta,
  }))).map((f) => ({
    id: String(f.id),
    usuarioId: Number(f.usuario_id),
    tipo: String(f.tipo),
    cantidad: f.cantidad === null || f.cantidad === undefined ? null : Number(f.cantidad),
    intentos: Number(f.push_intentos) || 1,
    organismoNombre: aTexto(f.organismo_nombre),
    refId: aTexto(f.ref_id),
  }));
  r.tomados = tomados.length;
  if (tomados.length === 0) return r;

  const porUsuario = await suscripcionesDeUsuarios([...new Set(tomados.map((a) => a.usuarioId))]);
  const borradas = new Set<string>();
  for (let i = 0; i < tomados.length; i += CONCURRENCIA_DESPACHO_PUSH) {
    await Promise.all(tomados.slice(i, i + CONCURRENCIA_DESPACHO_PUSH).map(async (a) => {
      try {
        await despacharAviso(a, porUsuario.get(a.usuarioId) ?? [], borradas, ahora, hasta, r);
      } catch (e) {
        // La fila queda tomada hasta que venza el arrendamiento; entonces vuelve a la cola (RN-PD1).
        log.error({ avisoId: a.id, err: nombreDeError(e) }, 'push: no se pudo despachar el aviso');
      }
    }));
  }
  log.info({ host: HOST_ID, ...r }, 'despacho de push: toma completa');
  return r;
}

/** Drena hasta vaciar la cola o agotar `MAX_TOMAS_POR_DISPARO`. */
export async function drenarPush(): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_TOMAS_POR_DISPARO; i += 1) {
    const r = await despacharLotePush();
    total += r.tomados;
    if (r.tomados < LOTE_DESPACHO_PUSH) break;
  }
  return total;
}

let enVuelo = false;
let otraVuelta = false;

/**
 * RN-PD5: la patada. La llama el emisor DESPUÉS del commit de su transacción cuando `encolarAvisoLogistica` devolvió
 * `pushPendientes > 0`. No bloquea (corre en el siguiente ciclo del event loop) y nunca lanza. Si ya hay un drenaje en
 * vuelo en este proceso, deja pedida una vuelta más.
 */
export function patearDespachoPush(): void {
  if (!pushEncendido()) return;
  if (enVuelo) {
    otraVuelta = true;
    return;
  }
  enVuelo = true;
  setImmediate(() => { void ciclo(); });
}

async function ciclo(): Promise<void> {
  try {
    do {
      otraVuelta = false;
      await drenarPush();
    } while (otraVuelta);
  } catch (e) {
    log.error({ host: HOST_ID, err: nombreDeError(e) }, 'despacho de push: el drenaje falló');
  } finally {
    enVuelo = false;
  }
}

/** Solo para tests. */
export function reiniciarEstadoDespachoPush(): void {
  enVuelo = false;
  otraVuelta = false;
}

let timer: NodeJS.Timeout | null = null;

export function startDespachoPush(): void {
  if (timer) return;
  const cfg = estadoConfigPush();
  if (!cfg.encendido) {
    log.warn({ faltan: cfg.faltan, invalidas: cfg.invalidas },
      'web push APAGADO (claves VAPID ausentes o inválidas): los avisos solo van a la campana');
    return;
  }
  log.info({ host: HOST_ID, barridoMs: BARRIDO_PUSH_MS }, 'web push ENCENDIDO: despacho de avisos ACTIVO');
  timer = setInterval(() => { patearDespachoPush(); }, BARRIDO_PUSH_MS);
  timer.unref();
  // Lo que dejó pendiente un arranque anterior sale ya, sin esperar el primer barrido.
  patearDespachoPush();
}

export function stopDespachoPush(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    log.info({ host: HOST_ID }, 'despacho de web push detenido');
  }
}
