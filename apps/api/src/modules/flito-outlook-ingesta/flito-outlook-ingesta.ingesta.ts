/**
 * Épica #15147 (ADR-0066 D3/D4/D5/D7/D9, PR 2) — el motor de la ingesta: lee la Inbox de cada buzón conectado y entrega sus PDF
 * a `cargarLote` con el origen `correo`. Lo dispara `flito-outlook-ingesta.cron.ts`; aquí no hay temporizadores.
 *
 * RN-OUT-7 · Qué conexiones tocan: `estado = 'activa'` y (`last_poll_at` nulo o vencido por `intervalo_minutos`). Desde dónde se lee:
 *   `last_poll_at` (o `historico_desde` la primera vez) MENOS un colchón de 30 min de solape (`COLCHON_SOLAPE_MS`): Microsoft 365
 *   retiene minutos los correos externos con adjunto y los entrega con su `receivedDateTime` original, así que un colchón corto
 *   los dejaba fuera de la ventana. El solape nunca duplica porque la idempotencia (RN-OUT-9) lo absorbe. Un correo retenido más
 *   de 30 min se sigue perdiendo (límite conocido).
 * RN-OUT-8 · Quién entra: con lista de remitentes, SOLO los de la lista de la conexión (correo exacto o `@dominio`, en minúsculas);
 *   con la lista VACÍA, TODOS los remitentes (cambio de la Épica #15147 sobre ADR-0066: decisión de la persona del 2026-12-21,
 *   que aceptó por escrito el riesgo de que, sin DMARC, un From falsificado auto-aplique un comprobante). En ambos modos un mensaje
 *   SIN remitente no entra (el historial lo necesita). Y SOLO PDF (`fileAttachment`, `.pdf`, `application/pdf`|`octet-stream`,
 *   ≤ 15 MiB, cabecera real `%PDF-`). La lista vacía ya no frena la lectura: se llama a Graph y `last_poll_at` avanza como siempre
 *   (la migración 0389 llevó a «ahora» el `last_poll_at` de las conexiones que no tenían lista, para no traer el correo acumulado).
 *   Lo que no cumple se ignora; no genera fila en la cola.
 * RN-OUT-9 · Idempotencia de CARGADOS y RECHAZADOS: `(conexion, mensaje Graph, adjunto)` es único en `flito_outlook_mensajes_procesados`;
 *   se consulta ANTES de descargar y se escribe DESPUÉS de entregar (`ON CONFLICT DO NOTHING`). Qué quedó persistido se decide mirando
 *   `flito_soportes` por hash tras `cargarLote` (no por nombres de archivo) → `resultado = 'cargado'`. Un PDF ya cargado por cualquier
 *   puerta lo cubre el dedup propio de `cargarLote` (queda marcado aquí también, para no descargarlo otra vez).
 *   El rechazo POR EL DOCUMENTO es DEFINITIVO (0392): lo que `cargarLote` devuelve en `fallidos` con un motivo del documento
 *   ({@link RECHAZOS_DEL_DOCUMENTO}: no admitido, más de 150 páginas, dañado o cifrado, sobrepeso) y el candidato cuyos bytes no pasan
 *   `esPdfValido` (sin `%PDF-` o sobre el tope) se marcan `resultado = 'rechazado'` con su motivo (copy fijo, sin PII ni nombre de
 *   archivo) y no se reintentan nunca: el correo aparece en el historial y no se descarga en cada latido. Cada fallido se asocia a
 *   su adjunto por el nombre de archivo, único dentro del envío ({@link nombresUnicos}). Lo que no se puede asociar no se marca.
 *   Lo que NO quedó persistido por otra causa (NO_GUARDADO, excepción) no se marca y se reintenta (RN-OUT-12).
 * RN-OUT-10 · Lotes: un mensaje con más de 5 PDF nuevos se entrega en varios `loteId` (`cargarLote` topa 5 por envío).
 * RN-OUT-11 · Actor: el dueño del buzón (`users`). Si está inactivo o borrado, la conexión se pausa (`usuario_inactivo`) sin llamar a Graph.
 * RN-OUT-12 · Resultado por conexión: éxito → `last_poll_at` = INICIO de su lectura y `last_error_code` nulo (si los topes cortaron la
 *   lectura, último mensaje tratado + colchón, topado en el inicio y nunca hacia atrás: la próxima lectura arranca en lo
 *   último tratado y el solape de 30 min no la atasca); `AUTH_REVOCADA` → `pausada_auth` + código corto, sin reintentos hasta reconectar;
 *   `TRANSITORIO` → log y nada más (ni estado ni `last_poll_at`): el próximo latido reintenta. Una conexión que falla no frena a las demás.
 *   Un archivo que `cargarLote` no pudo GUARDAR (S3/BD) cuenta como transitorio: frena el avance para no perder el mensaje.
 * RN-OUT-13 · Rotación: si Entra devuelve un refresh token nuevo se re-cifra con un `aad_nonce` NUEVO y se guarda (solo si la conexión
 *   sigue siendo la misma: un reconectar a mitad de lectura no se pisa).
 * Ley 1581: ni tokens, ni remitentes, ni asuntos, ni cuerpos de Graph en logs: ids de conexión, códigos cortos y conteos.
 */
import crypto from 'node:crypto';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { HISTORICO_OUTLOOK_DIAS } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  flitoComprobantes, flitoOutlookConexiones, flitoOutlookMensajesProcesados, flitoOutlookRemitentes, flitoSoportes, users,
} from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { soporteVigente } from '../../shared/soportes/soporte-vigente.js';
import { cargarLote, DETALLE_FALLIDO, type ArchivoCargado } from '../flito-comprobantes/flito-comprobantes.carga.js';
import type { ComprobanteCtx } from '../flito-comprobantes/flito-comprobantes.service.js';
import {
  cifrarRefreshToken, descifrarRefreshToken, OutlookEncKeyError, type PaqueteOutlook,
} from './flito-outlook-ingesta.cifrado.js';
import {
  descargarAdjunto, esAdjuntoPdfCandidato, esPdfValido, GraphIngestaError, listarAdjuntos, listarMensajes, MAX_BYTES_ADJUNTO,
  refrescarTokens, type AdjuntoGraph, type MensajeGraph,
} from './flito-outlook-ingesta.graph.js';
import { configOutlook } from './flito-outlook-ingesta.oauth.js';
import { OutlookNoConfiguradoError } from './flito-outlook-ingesta.errors.js';

const log = loggerFor('flito-outlook-ingesta.ingesta');

/**
 * Solape con la lectura anterior (RN-OUT-7): se lee desde `last_poll_at` MENOS este colchón.
 * 30 min y no 2 porque Microsoft 365 retiene los correos EXTERNOS con adjunto (Safe Attachments) varios minutos antes de
 * ponerlos en la Bandeja, y al entregarlos conservan su `receivedDateTime` de llegada al servidor: con 2 min, un comprobante
 * que llegó a las 11:36 y apareció a las 11:44 ya caía antes de la ventana y se perdía para siempre (Épica #15147, DEV
 * 2026-12-21). La relectura no duplica: la absorbe la idempotencia (RN-OUT-9, ledger por mensaje + adjunto).
 * Límite conocido: un correo retenido MÁS de 30 min tras su `receivedDateTime` se sigue perdiendo.
 */
export const COLCHON_SOLAPE_MS = 30 * 60_000;
/** `cargarLote` topa 5 archivos por envío (RN-OUT-10). */
export const PDFS_POR_LOTE = 5;
/** Conexiones por latido (las más atrasadas primero). */
export const MAX_CONEXIONES_POR_TICK = 100;
/** Pasado este tiempo desde que arrancó el latido no se empieza otra conexión ni otro mensaje (el candado vive 15 min). */
export const PRESUPUESTO_TICK_MS = 10 * 60_000;
/** Motivo del rechazo de un candidato cuyos bytes no empiezan por `%PDF-` (RN-OUT-9). Sobre el tope, `DETALLE_FALLIDO.PESO`. */
export const MOTIVO_NO_ES_PDF = 'No es un PDF válido';
/** Motivos de `cargarLote` que rechazan el DOCUMENTO (definitivos, RN-OUT-9). `NO_GUARDADO` NO está: es S3/BD y se reintenta. */
export const RECHAZOS_DEL_DOCUMENTO: ReadonlySet<string> = new Set<string>([
  DETALLE_FALLIDO.NO_ADMITIDO, DETALLE_FALLIDO.DEMASIADAS_PAGINAS, DETALLE_FALLIDO.DANADO, DETALLE_FALLIDO.PESO,
]);

export interface ConexionDue {
  id: string;
  usuarioId: number;
  intervaloMinutos: number;
  historicoDesde: Date | null;
  lastPollAt: Date | null;
  paquete: PaqueteOutlook | null;
}

export interface UsuarioDueno { id: number; username: string; role: string; activo: boolean }

/** Acceso a datos del motor. Objeto para que los tests lo sustituyan con `vi.spyOn` (las consultas reales, en `.pg.test.ts`). */
export const repoIngesta = {
  async conexionesDue(limite: number = MAX_CONEXIONES_POR_TICK): Promise<ConexionDue[]> {
    const t = flitoOutlookConexiones;
    const filas = await db.select().from(t).where(and(
      eq(t.estado, 'activa'),
      or(isNull(t.lastPollAt), sql`${t.lastPollAt} + ${t.intervaloMinutos} * interval '1 minute' <= now()`),
    )).orderBy(sql`${t.lastPollAt} ASC NULLS FIRST`, asc(t.id)).limit(limite);
    return filas.map((f) => ({
      id: f.id, usuarioId: f.usuarioId, intervaloMinutos: f.intervaloMinutos, historicoDesde: f.historicoDesde, lastPollAt: f.lastPollAt,
      paquete: f.refreshCipher && f.refreshIv && f.refreshTag && f.refreshKeyVersion !== null && f.aadNonce
        ? { cipher: f.refreshCipher, iv: f.refreshIv, authTag: f.refreshTag, keyVersion: f.refreshKeyVersion, aadNonce: f.aadNonce }
        : null,
    }));
  },
  async usuario(id: number): Promise<UsuarioDueno | null> {
    const [u] = await db.select({ id: users.id, username: users.username, role: users.role, active: users.active, deletedAt: users.deletedAt })
      .from(users).where(eq(users.id, id)).limit(1);
    return u ? { id: u.id, username: u.username, role: u.role, activo: u.active && !u.deletedAt } : null;
  },
  async patrones(conexionId: string): Promise<string[]> {
    const filas = await db.select({ patron: flitoOutlookRemitentes.patron }).from(flitoOutlookRemitentes)
      .where(eq(flitoOutlookRemitentes.conexionId, conexionId));
    return filas.map((f) => f.patron);
  },
  /** Ids de adjunto de ese mensaje que ya se procesaron. */
  async adjuntosProcesados(conexionId: string, mensajeId: string): Promise<Set<string>> {
    const p = flitoOutlookMensajesProcesados;
    const filas = await db.select({ a: p.attachmentId }).from(p).where(and(eq(p.conexionId, conexionId), eq(p.graphMessageId, mensajeId)));
    return new Set(filas.map((f) => f.a));
  },
  async marcarProcesado(
    conexionId: string, mensajeId: string, adjuntoId: string, contentHash: string, loteId: string, comprobanteIds: string[],
    meta?: { remitente: string; asunto: string },
  ): Promise<void> {
    await db.insert(flitoOutlookMensajesProcesados).values({
      conexionId, graphMessageId: mensajeId, attachmentId: adjuntoId, contentHash, loteId, comprobanteIds,
      correoRemitente: meta?.remitente || null,
      correoAsunto: meta?.asunto || null,
    }).onConflictDoNothing({
      target: [flitoOutlookMensajesProcesados.conexionId, flitoOutlookMensajesProcesados.graphMessageId, flitoOutlookMensajesProcesados.attachmentId],
    });
  },
  /** Rechazo DEFINITIVO por el documento (RN-OUT-9, 0392): sin comprobantes; `loteId` nulo si ni llegó a `cargarLote`. */
  async marcarRechazado(
    conexionId: string, mensajeId: string, adjuntoId: string, contentHash: string, loteId: string | null, motivo: string,
    meta?: { remitente: string; asunto: string },
  ): Promise<void> {
    await db.insert(flitoOutlookMensajesProcesados).values({
      conexionId, graphMessageId: mensajeId, attachmentId: adjuntoId, contentHash, loteId, comprobanteIds: null,
      resultado: 'rechazado', motivo: motivo.slice(0, 120),
      correoRemitente: meta?.remitente || null,
      correoAsunto: meta?.asunto || null,
    }).onConflictDoNothing({
      target: [flitoOutlookMensajesProcesados.conexionId, flitoOutlookMensajesProcesados.graphMessageId, flitoOutlookMensajesProcesados.attachmentId],
    });
  },
  /** hash → ids de los comprobantes de su soporte VIGENTE. Un hash ausente del mapa NO quedó persistido. */
  async persistidosPorHash(hashes: string[]): Promise<Map<string, string[]>> {
    const salida = new Map<string, string[]>();
    if (hashes.length === 0) return salida;
    const soportes = await db.select({ id: flitoSoportes.id, hash: flitoSoportes.hash }).from(flitoSoportes)
      .where(and(inArray(flitoSoportes.hash, hashes), soporteVigente()));
    if (soportes.length === 0) return salida;
    const comprobantes = await db.select({ id: flitoComprobantes.id, soporteId: flitoComprobantes.soporteId }).from(flitoComprobantes)
      .where(inArray(flitoComprobantes.soporteId, soportes.map((s) => s.id)));
    for (const s of soportes) {
      const ids = comprobantes.filter((c) => c.soporteId === s.id).map((c) => c.id);
      salida.set(s.hash, [...new Set([...(salida.get(s.hash) ?? []), ...ids])]);
    }
    return salida;
  },
  /** Éxito de la conexión (RN-OUT-12). El `aad_nonce` ata la escritura a ESTA conexión: un reconectar a mitad de lectura no se pisa. */
  async marcarExito(c: ConexionDue, lastPollAt: Date | null): Promise<void> {
    const t = flitoOutlookConexiones;
    await db.update(t).set({ ...(lastPollAt ? { lastPollAt } : {}), lastErrorCode: null, actualizadoEn: new Date() })
      .where(and(eq(t.id, c.id), eq(t.estado, 'activa'), eq(t.aadNonce, c.paquete!.aadNonce))).returning({ id: t.id });
  },
  async pausar(c: ConexionDue, codigo: string): Promise<void> {
    const t = flitoOutlookConexiones;
    await db.update(t).set({ estado: 'pausada_auth', lastErrorCode: codigo.slice(0, 40), actualizadoEn: new Date() })
      .where(and(eq(t.id, c.id), eq(t.estado, 'activa'), ...(c.paquete ? [eq(t.aadNonce, c.paquete.aadNonce)] : [])));
  },
  async guardarRefreshRotado(c: ConexionDue, p: PaqueteOutlook): Promise<boolean> {
    const t = flitoOutlookConexiones;
    const filas = await db.update(t).set({
      refreshCipher: p.cipher, refreshIv: p.iv, refreshTag: p.authTag, refreshKeyVersion: p.keyVersion, aadNonce: p.aadNonce,
      actualizadoEn: new Date(),
    }).where(and(eq(t.id, c.id), eq(t.estado, 'activa'), eq(t.aadNonce, c.paquete!.aadNonce))).returning({ id: t.id });
    return filas.length > 0;
  },
};

// ── Reglas puras ────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * RN-OUT-8: `patrones` (minúsculas) contra la dirección del remitente. Lista VACÍA = entran todos (decisión de la persona del
 * 2026-12-21, sin DMARC); sin dirección no entra nadie en ningún modo.
 */
export function remitentePermitido(direccion: string | null, patrones: readonly string[]): boolean {
  if (!direccion) return false;
  if (patrones.length === 0) return true;
  const d = direccion.trim().toLowerCase();
  return patrones.some((p) => {
    const patron = p.trim().toLowerCase();
    if (!patron) return false;
    return patron.startsWith('@') ? d.endsWith(patron) && d.length > patron.length : d === patron;
  });
}

/** Nombre de archivo apto para `flito_soportes.nombre_archivo`: sin rutas ni caracteres raros, ≤120, siempre `.pdf`. */
export function nombreSeguro(nombre: string, indice: number): string {
  const base = nombre.replace(/[\\/]+/g, '_').replace(/[^\p{L}\p{N}._ -]+/gu, '_').trim().slice(-120);
  if (!base || /^\.pdf$/i.test(base)) return `adjunto-${indice + 1}.pdf`;
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}

/**
 * Nombres únicos dentro de un envío (sin distinguir mayúsculas), en el mismo orden: `cargarLote` informa cada fallido por su
 * nombre de archivo, y dos adjuntos llamados igual serían ambiguos. El repetido lleva ` (n)` antes de `.pdf`, sin pasar de 120.
 */
export function nombresUnicos(nombres: readonly string[]): string[] {
  const usados = new Set<string>();
  return nombres.map((nombre) => {
    let candidato = nombre;
    for (let k = 2; usados.has(candidato.toLowerCase()); k++) {
      const sufijo = ` (${k}).pdf`;
      candidato = `${nombre.replace(/\.pdf$/i, '').slice(0, 120 - sufijo.length)}${sufijo}`;
    }
    usados.add(candidato.toLowerCase());
    return candidato;
  });
}

const sha256 = (b: Buffer): string => crypto.createHash('sha256').update(b).digest('hex');
const trozos = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const nombreDe = (e: unknown): string => (e instanceof Error && e.name ? e.name : 'error');

// ── Una conexión ────────────────────────────────────────────────────────────────────────────────────────────────────
export type DesenlaceConexion = 'ok' | 'pausada' | 'transitorio';

export interface ResultadoConexion {
  desenlace: DesenlaceConexion;
  codigo: string | null;
  mensajes: number;
  /** PDF nuevos entregados a `cargarLote` y confirmados como persistidos (`cargado`). */
  adjuntos: number;
  /** PDF rechazados por el documento y marcados `rechazado` en esta lectura (RN-OUT-9; no se reintentan). */
  rechazados: number;
}

interface PdfPorEntregar { adjunto: AdjuntoGraph; nombre: string; buffer: Buffer; hash: string }
interface Entregados { cargados: number; rechazados: number }

const metaDe = (m: MensajeGraph) => ({ remitente: m.remitente ?? '', asunto: m.asunto });

/**
 * Entrega un envío (≤5 PDF de un mensaje). Marca `cargado` lo que quedó persistido y `rechazado` lo que `cargarLote` rechazó por
 * el documento (RN-OUT-9); lo demás no se marca. NO_GUARDADO o una excepción frenan el avance (RN-OUT-12) DESPUÉS de marcar.
 */
async function entregarLote(
  c: ConexionDue, m: MensajeGraph, pdfs: PdfPorEntregar[], ctx: ComprobanteCtx,
): Promise<Entregados> {
  const loteId = crypto.randomUUID();
  const nombres = nombresUnicos(pdfs.map((p) => p.nombre));
  const porNombre = new Map(pdfs.map((p, i) => [nombres[i]!, p]));
  const archivos: ArchivoCargado[] = pdfs.map((p, i) => ({ originalname: nombres[i]!, mimetype: 'application/pdf', buffer: p.buffer, size: p.buffer.length }));
  let fallo: unknown = null;
  let sinGuardar = false;
  /** id de adjunto → motivo del rechazo por el documento. */
  const rechazos = new Map<string, string>();
  try {
    const res = await cargarLote(archivos, loteId, ctx, { origenCarga: 'correo', correoRemitente: m.remitente ?? '', correoAsunto: m.asunto });
    sinGuardar = res.fallidos.some((f) => f.detalle === DETALLE_FALLIDO.NO_GUARDADO);
    for (const f of res.fallidos) {
      if (!RECHAZOS_DEL_DOCUMENTO.has(f.detalle)) continue;
      const p = porNombre.get(f.archivo);
      if (p) rechazos.set(p.adjunto.id, f.detalle);
      else log.warn({ conexionId: c.id, loteId }, 'rechazo de cargarLote sin adjunto asociable: no se marca y se reintenta');
    }
  } catch (e) {
    fallo = e;
  }
  // Se mira la BD aunque `cargarLote` haya lanzado: lo que alcanzó a persistir se marca; lo demás, no (RN-OUT-9).
  const persistidos = await repoIngesta.persistidosPorHash([...new Set(pdfs.map((p) => p.hash))]);
  const r: Entregados = { cargados: 0, rechazados: 0 };
  for (const p of pdfs) {
    const ids = persistidos.get(p.hash);
    if (ids) {
      await repoIngesta.marcarProcesado(c.id, m.id, p.adjunto.id, p.hash, loteId, ids, metaDe(m));
      r.cargados++;
      continue;
    }
    const motivo = rechazos.get(p.adjunto.id);
    if (!motivo) continue;
    await repoIngesta.marcarRechazado(c.id, m.id, p.adjunto.id, p.hash, loteId, motivo, metaDe(m));
    r.rechazados++;
  }
  if (fallo) throw new GraphIngestaError('TRANSITORIO', `carga_${nombreDe(fallo)}`.slice(0, 40));
  if (sinGuardar) throw new GraphIngestaError('TRANSITORIO', 'no_guardado');
  return r;
}

/**
 * Descarga y valida los PDF candidatos de un mensaje (los ya procesados ni se descargan). Un candidato cuyos bytes no pasan
 * `esPdfValido` se marca `rechazado` aquí mismo (RN-OUT-9) y no llega a `cargarLote`. Sin bytes (`null`) no se marca: se reintenta.
 */
async function pdfsNuevos(c: ConexionDue, m: MensajeGraph, token: string): Promise<{ pdfs: PdfPorEntregar[]; rechazados: number }> {
  const candidatos = (await listarAdjuntos(token, m.id)).filter(esAdjuntoPdfCandidato);
  if (candidatos.length === 0) return { pdfs: [], rechazados: 0 };
  const hechos = await repoIngesta.adjuntosProcesados(c.id, m.id);
  const salida: PdfPorEntregar[] = [];
  let rechazados = 0;
  for (const [i, adjunto] of candidatos.filter((a) => !hechos.has(a.id)).entries()) {
    const buffer = await descargarAdjunto(token, m.id, adjunto.id);
    if (!buffer) continue;
    if (!esPdfValido(buffer)) {
      const motivo = buffer.length > MAX_BYTES_ADJUNTO ? DETALLE_FALLIDO.PESO : MOTIVO_NO_ES_PDF;
      await repoIngesta.marcarRechazado(c.id, m.id, adjunto.id, sha256(buffer), null, motivo, metaDe(m));
      rechazados++;
      continue;
    }
    salida.push({ adjunto, nombre: nombreSeguro(adjunto.nombre, i), buffer, hash: sha256(buffer) });
  }
  return { pdfs: salida, rechazados };
}

async function accessTokenDe(c: ConexionDue, userId: number): Promise<string> {
  const refresh = descifrarRefreshToken(c.paquete!, userId);
  const tokens = await refrescarTokens(refresh);
  if (tokens.refreshTokenNuevo) {
    try {
      const nuevo = cifrarRefreshToken(tokens.refreshTokenNuevo, userId);
      const ok = await repoIngesta.guardarRefreshRotado(c, nuevo);
      // Las escrituras siguientes de esta lectura se atan al nonce NUEVO.
      if (ok) c.paquete = nuevo;
      else log.warn({ conexionId: c.id }, 'refresh token rotado sin guardar: la conexión cambió durante la lectura');
    } catch (e) {
      // El anterior sigue valiendo hasta que Entra lo expire: se sigue y se reintenta guardar en el próximo latido.
      log.error({ conexionId: c.id, err: nombreDe(e) }, 'no se pudo guardar el refresh token rotado');
    }
  }
  return tokens.accessToken;
}

/** Lee e ingiere UNA conexión. Nunca lanza: todo desenlace es un {@link ResultadoConexion}. */
export async function ingerirConexion(c: ConexionDue, inicio: Date, limiteTick: number = inicio.getTime() + PRESUPUESTO_TICK_MS): Promise<ResultadoConexion> {
  const r: ResultadoConexion = { desenlace: 'ok', codigo: null, mensajes: 0, adjuntos: 0, rechazados: 0 };
  try {
    const dueno = await repoIngesta.usuario(c.usuarioId);
    if (!dueno?.activo) {
      await repoIngesta.pausar(c, 'usuario_inactivo');
      log.warn({ conexionId: c.id }, 'conexión de Outlook pausada: el dueño está inactivo o borrado');
      return { ...r, desenlace: 'pausada', codigo: 'usuario_inactivo' };
    }
    // RN-OUT-8: lista vacía = todos los remitentes; se lee igual y `last_poll_at` avanza.
    const patrones = await repoIngesta.patrones(c.id);
    if (!c.paquete) {
      log.error({ conexionId: c.id }, 'conexión activa sin paquete cifrado');
      return { ...r, desenlace: 'transitorio', codigo: 'sin_paquete' };
    }

    const token = await accessTokenDe(c, c.usuarioId);
    const base = c.lastPollAt ?? c.historicoDesde ?? new Date(inicio.getTime() - HISTORICO_OUTLOOK_DIAS * 24 * 3600_000);
    const lista = await listarMensajes(token, new Date(base.getTime() - COLCHON_SOLAPE_MS));
    const ctx: ComprobanteCtx = { userId: dueno.id, username: dueno.username, role: dueno.role };

    let ultimoTratado: string | null = null;
    let cortado = lista.truncado;
    for (const m of lista.mensajes) {
      if (Date.now() > limiteTick) { cortado = true; break; }
      r.mensajes++;
      if (m.tieneAdjuntos && remitentePermitido(m.remitente, patrones)) {
        const nuevos = await pdfsNuevos(c, m, token);
        r.rechazados += nuevos.rechazados;
        for (const grupo of trozos(nuevos.pdfs, PDFS_POR_LOTE)) {
          const e = await entregarLote(c, m, grupo, ctx);
          r.adjuntos += e.cargados;
          r.rechazados += e.rechazados;
        }
      }
      ultimoTratado = m.recibidoEn;
    }

    let avance: Date | null = inicio;
    if (cortado) {
      // Los topes cortaron la lectura (RN-OUT-12). El próximo `desde` es `avance − COLCHON`, así que se guarda
      // `último tratado + COLCHON` (topado en el inicio): la próxima lectura arranca justo en lo último tratado (no se salta
      // nada posterior) y, si se trató algo más allá del `desde` de hoy, arranca estrictamente después (no se atasca releyendo
      // el mismo tramo cuando el solape tiene más mensajes que los topes). Nunca hacia atrás; sin nada tratado, no se toca.
      const hasta = ultimoTratado ? new Date(Math.min(Date.parse(ultimoTratado) + COLCHON_SOLAPE_MS, inicio.getTime())) : null;
      avance = hasta && (!c.lastPollAt || hasta > c.lastPollAt) ? hasta : null;
    }
    await repoIngesta.marcarExito(c, avance);
    if (r.rechazados > 0) log.info({ conexionId: c.id, rechazados: r.rechazados }, 'PDF rechazados por el documento: marcados sin reintento');
    return r;
  } catch (e) {
    if (e instanceof GraphIngestaError && e.clase === 'AUTH_REVOCADA') {
      await repoIngesta.pausar(c, e.codigo).catch((err: unknown) => log.error({ conexionId: c.id, err: nombreDe(err) }, 'no se pudo pausar la conexión'));
      log.warn({ conexionId: c.id, codigo: e.codigo }, 'conexión de Outlook pausada: autorización revocada');
      return { ...r, desenlace: 'pausada', codigo: e.codigo };
    }
    if (e instanceof GraphIngestaError) {
      log.warn({ conexionId: c.id, codigo: e.codigo, retryAfterMs: e.retryAfterMs }, 'lectura de Outlook fallida: se reintenta en el próximo latido');
      return { ...r, desenlace: 'transitorio', codigo: e.codigo };
    }
    // Cifrado ilegible, BD caída… : operativo, no de la persona; se deja la conexión como está.
    log.error({ conexionId: c.id, err: nombreDe(e) }, 'lectura de Outlook fallida por un error interno');
    return { ...r, desenlace: 'transitorio', codigo: e instanceof OutlookEncKeyError ? 'sin_llave' : 'interno' };
  }
}

// ── El latido ───────────────────────────────────────────────────────────────────────────────────────────────────────
export interface ResumenIngesta {
  conexiones: number;
  ok: number;
  pausadas: number;
  transitorias: number;
  mensajes: number;
  adjuntos: number;
}

/** ¿Hay configuración (id y tenant en BD; secreto, redirect y llave en el ambiente)? Sin ella no se toca ninguna conexión. */
export async function ingestaConfigurada(): Promise<boolean> {
  try {
    await configOutlook();
    return true;
  } catch (e) {
    if (e instanceof OutlookNoConfiguradoError) return false;
    throw e;
  }
}

/** Procesa, una tras otra, las conexiones que ya tocan. `null` si el ambiente no está configurado. */
export async function ingerirConexionesDue(inicio: Date = new Date()): Promise<ResumenIngesta | null> {
  if (!(await ingestaConfigurada())) return null;
  const resumen: ResumenIngesta = { conexiones: 0, ok: 0, pausadas: 0, transitorias: 0, mensajes: 0, adjuntos: 0 };
  const limiteTick = inicio.getTime() + PRESUPUESTO_TICK_MS;
  for (const c of await repoIngesta.conexionesDue()) {
    if (Date.now() > limiteTick) break;
    const r = await ingerirConexion(c, new Date(), limiteTick);
    resumen.conexiones++;
    resumen.mensajes += r.mensajes;
    resumen.adjuntos += r.adjuntos;
    if (r.desenlace === 'ok') resumen.ok++;
    else if (r.desenlace === 'pausada') resumen.pausadas++;
    else resumen.transitorias++;
  }
  return resumen;
}
