// Épica #14911 (ADR-0061, PR c1) — outbox del envío de informes (diseño §4.3, §4.4 fase 2 y 3, D-c5, D-c11, S-c2).
//
// · Toma sin columnas de arrendamiento: `proximo_intento_en` hace de plazo de visibilidad. La toma suma 1 a `intentos`
//   y empuja `proximo_intento_en` a `ahora + 10 min`; el SMTP tiene `socketTimeout` de 30 s, muy por debajo.
// · Reintentos 1/5/15/60 min, tope de 5 intentos (S-c2). Agotado o terminal → outbox `error`, informe `error_envio`
//   (también si antes estaba `enviado`, D-c5), con `enviado_en` del informe SIN tocar. Nunca `enviado` en un fallo.
// · Barrido: pendiente con `intentos = 5` cuyo plazo venció (un pod murió en el 5.º) → `error` `INTENTOS_AGOTADOS`.
// · Retención (D-c11): filas terminales de más de 12 meses → `para`/`cc` vacíos, asunto y cuerpo vacíos.
// · Sin SMTP o sin remitente guardado no se toma nada (no gasta intentos).
// · Riesgo declarado (§4.8): si el pod muere entre el «ok» del SMTP y el `UPDATE`, el correo puede salir dos veces.
// · Logs: `outboxId`, `informeId`, `companiaId`, código e intentos. NUNCA direcciones, asunto ni cuerpo.
import type { CodigoErrorEnvioInforme } from '@operaciones/shared-types';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoInformeOutbox, flitoInformes } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { sendEmail } from '../../services/email.js';
import {
  abrirAdjuntoPdf, correoDisponible, cuerpoHtml, nombreAdjunto, PdfFormatoInvalidoError,
} from './flito-informes.correo.js';

const log = loggerFor('flito-informes.outbox');

export const INTENTOS_ENVIO_INFORME_MAX = 5;
/** Plazo de toma: si el tomador muere, la fila vuelve a la cola pasado este tiempo. */
export const PLAZO_TOMA_ENVIO_INFORME_MS = 10 * 60_000;
/** Espera tras el intento n (1..4) que falló de forma transitoria. */
export const ESPERAS_REINTENTO_MIN = [1, 5, 15, 60] as const;
export const LOTE_ENVIO_INFORMES = 10;
export const RETENCION_DESTINATARIOS_MESES = 12;

const TRANSITORIOS: readonly CodigoErrorEnvioInforme[] = ['ERROR_SMTP', 'ERROR_S3'];

/** Espera (ms) antes del siguiente intento, tras `intento` intentos fallidos (1-based). */
export function esperaReintento(intento: number): number {
  const i = Math.min(Math.max(intento, 1), ESPERAS_REINTENTO_MIN.length) - 1;
  return ESPERAS_REINTENTO_MIN[i] * 60_000;
}

export type ResultadoEnvio = { ok: true } | { ok: false; codigo: CodigoErrorEnvioInforme };

export interface DesenlaceEnvio {
  outbox: 'enviado' | 'pendiente' | 'error';
  /** Estado al que pasa el informe; null = sin cambio. */
  informe: 'enviado' | 'error_envio' | null;
  errorCodigo: CodigoErrorEnvioInforme | null;
  /** Solo si `outbox = 'pendiente'`. */
  esperaMs: number | null;
}

/** Desenlace de un intento (pura, §4.3). `intentos` = los ya hechos, contando este. */
export function desenlaceEnvioInforme(r: ResultadoEnvio, intentos: number): DesenlaceEnvio {
  if (r.ok) return { outbox: 'enviado', informe: 'enviado', errorCodigo: null, esperaMs: null };
  if (TRANSITORIOS.includes(r.codigo) && intentos < INTENTOS_ENVIO_INFORME_MAX) {
    return { outbox: 'pendiente', informe: null, errorCodigo: r.codigo, esperaMs: esperaReintento(intentos) };
  }
  return { outbox: 'error', informe: 'error_envio', errorCodigo: r.codigo, esperaMs: null };
}

export interface FilaOutboxTomada {
  id: string; informeId: string; informeVersion: number; para: string[]; cc: string[]; asunto: string; cuerpo: string;
  intentos: number;
}

type Fila = Record<string, unknown>;
const filasDe = (r: unknown): Fila[] => ((r as { rows?: Fila[] })?.rows ?? (Array.isArray(r) ? (r as Fila[]) : []));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Toma: CTE `FOR UPDATE SKIP LOCKED`; suma el intento y empuja el plazo de visibilidad. */
export function sentenciaToma(e: { limite: number; ahora: Date }) {
  const ahora = e.ahora.toISOString();
  const plazo = new Date(e.ahora.getTime() + PLAZO_TOMA_ENVIO_INFORME_MS).toISOString();
  return sql`
    WITH c AS (
      SELECT id FROM flito_informe_outbox
       WHERE estado = 'pendiente' AND proximo_intento_en <= ${ahora}::timestamptz AND intentos < ${INTENTOS_ENVIO_INFORME_MAX}
       ORDER BY proximo_intento_en, creado_en
       LIMIT ${e.limite}
       FOR UPDATE SKIP LOCKED
    )
    UPDATE flito_informe_outbox o
       SET intentos = o.intentos + 1, proximo_intento_en = ${plazo}::timestamptz
      FROM c
     WHERE o.id = c.id
    RETURNING o.id, o.informe_id, o.informe_version, o.para, o.cc, o.asunto, o.cuerpo, o.intentos`;
}

/** Barrido de agotadas: pendiente con 5 intentos y plazo vencido → `error` + informe `error_envio` (D-c5). */
export function sentenciaBarridoAgotadas(ahora: Date) {
  const t = ahora.toISOString();
  return sql`
    WITH a AS (
      UPDATE flito_informe_outbox
         SET estado = 'error', error_codigo = 'INTENTOS_AGOTADOS'
       WHERE estado = 'pendiente' AND intentos >= ${INTENTOS_ENVIO_INFORME_MAX} AND proximo_intento_en <= ${t}::timestamptz
      RETURNING informe_id
    )
    UPDATE flito_informes i SET estado = 'error_envio', actualizado_en = ${t}::timestamptz
      FROM a WHERE i.id = a.informe_id
    RETURNING i.id`;
}

/** Retención (D-c11): filas terminales de más de 12 meses quedan sin destinatarios, asunto ni cuerpo. */
export function sentenciaRetencion(ahora: Date) {
  return sql`
    UPDATE flito_informe_outbox
       SET para = '{}'::text[], cc = '{}'::text[], asunto = '', cuerpo = ''
     WHERE estado <> 'pendiente'
       AND creado_en < (${ahora.toISOString()}::timestamptz - make_interval(months => ${RETENCION_DESTINATARIOS_MESES}))
       AND (cardinality(para) > 0 OR cardinality(cc) > 0 OR asunto <> '' OR cuerpo <> '')
    RETURNING id`;
}

/** Acceso a datos del outbox. Objeto para que los tests lo sustituyan con `vi.spyOn`. */
export const repoOutbox = {
  async tomar(limite: number, ahora: Date): Promise<FilaOutboxTomada[]> {
    return filasDe(await db.execute(sentenciaToma({ limite, ahora }))).map((f) => ({
      id: String(f.id), informeId: String(f.informe_id), informeVersion: Number(f.informe_version), para: arr(f.para),
      cc: arr(f.cc), asunto: String(f.asunto ?? ''), cuerpo: String(f.cuerpo ?? ''), intentos: Number(f.intentos) || 0,
    }));
  },
  async barrerAgotadas(ahora: Date): Promise<number> {
    return filasDe(await db.execute(sentenciaBarridoAgotadas(ahora))).length;
  },
  async retener(ahora: Date): Promise<number> {
    return filasDe(await db.execute(sentenciaRetencion(ahora))).length;
  },
  async informe(id: string): Promise<{
    companiaId: number; version: number; pdfStorageKey: string | null; periodoDesde: string; periodoHasta: string;
  } | null> {
    const [f] = await db.select({
      companiaId: flitoInformes.companiaId, version: flitoInformes.version, pdfStorageKey: flitoInformes.pdfStorageKey,
      periodoDesde: flitoInformes.periodoDesde, periodoHasta: flitoInformes.periodoHasta,
    }).from(flitoInformes).where(eq(flitoInformes.id, id)).limit(1);
    return f ?? null;
  },
  /** Aplica el desenlace. Guarda `intentos` como testigo: si otro tomador ya la retomó, no pisa nada. */
  async aplicar(fila: FilaOutboxTomada, d: DesenlaceEnvio, ahora: Date): Promise<boolean> {
    return db.transaction(async (tx) => {
      const [hecha] = await tx.update(flitoInformeOutbox).set({
        estado: d.outbox,
        errorCodigo: d.errorCodigo,
        enviadoEn: d.outbox === 'enviado' ? ahora : null,
        ...(d.outbox === 'pendiente' && d.esperaMs != null ? { proximoIntentoEn: new Date(ahora.getTime() + d.esperaMs) } : {}),
      }).where(and(eq(flitoInformeOutbox.id, fila.id), eq(flitoInformeOutbox.estado, 'pendiente'),
        eq(flitoInformeOutbox.intentos, fila.intentos)))
        .returning({ id: flitoInformeOutbox.id });
      if (!hecha) return false;
      if (d.informe === 'enviado') {
        await tx.update(flitoInformes).set({
          estado: 'enviado', enviadoEn: ahora, ultimoPara: fila.para, ultimoCc: fila.cc, actualizadoEn: ahora,
        }).where(eq(flitoInformes.id, fila.informeId));
      } else if (d.informe === 'error_envio') {
        // D-c5: `enviado_en` conserva la fecha del último envío bueno.
        await tx.update(flitoInformes).set({ estado: 'error_envio', actualizadoEn: ahora })
          .where(eq(flitoInformes.id, fila.informeId));
      }
      return true;
    });
  },
};

/** Arma y manda el correo de una fila; no escribe nada. */
export async function mandarFila(fila: FilaOutboxTomada, from: string): Promise<{ resultado: ResultadoEnvio; companiaId: number | null }> {
  const inf = await repoOutbox.informe(fila.informeId);
  if (!inf || !inf.pdfStorageKey) return { resultado: { ok: false, codigo: 'PDF_NO_DISPONIBLE' }, companiaId: inf?.companiaId ?? null };
  if (inf.version !== fila.informeVersion) return { resultado: { ok: false, codigo: 'VERSION_CAMBIADA' }, companiaId: inf.companiaId };
  let adjunto: Awaited<ReturnType<typeof abrirAdjuntoPdf>>;
  try {
    adjunto = await abrirAdjuntoPdf(inf.pdfStorageKey);
  } catch (e) {
    const codigo = e instanceof PdfFormatoInvalidoError ? 'PDF_FORMATO_INVALIDO' : 'ERROR_S3';
    return { resultado: { ok: false, codigo }, companiaId: inf.companiaId };
  }
  try {
    const envio = await sendEmail({
      from,
      to: fila.para,
      cc: fila.cc.length ? fila.cc : undefined,
      subject: fila.asunto,
      html: cuerpoHtml(fila.cuerpo),
      text: fila.cuerpo,
      attachments: [{ filename: nombreAdjunto(inf.periodoDesde, inf.periodoHasta), content: adjunto, contentType: 'application/pdf' }],
    });
    if (envio.ok) return { resultado: { ok: true }, companiaId: inf.companiaId };
    // El texto del servidor SMTP puede traer direcciones: solo el código propio.
    const codigo: CodigoErrorEnvioInforme = envio.code === 'smtp_rechazo_tamano' ? 'SMTP_RECHAZO_TAMANO' : 'ERROR_SMTP';
    return { resultado: { ok: false, codigo }, companiaId: inf.companiaId };
  } finally {
    adjunto.destroy();
  }
}

export interface ResultadoDrenajeInformes {
  bloqueado: 'en_vuelo' | 'sin_smtp' | 'sin_remitente' | null;
  agotadas: number; tomadas: number; enviadas: number; reintentos: number; errores: number;
}

let drenando = false;

/** Solo tests. */
export function reiniciarEstadoOutboxInformes(): void {
  drenando = false;
}

/** Fase 2 del cron y drenaje tras `POST …/enviar`: barrido de agotadas y luego la toma. Uno a la vez por proceso. */
export async function drenarColaInformes(opts: { limite?: number; ahora?: () => Date } = {}): Promise<ResultadoDrenajeInformes> {
  const vacio: ResultadoDrenajeInformes = { bloqueado: null, agotadas: 0, tomadas: 0, enviadas: 0, reintentos: 0, errores: 0 };
  if (drenando) return { ...vacio, bloqueado: 'en_vuelo' };
  const reloj = opts.ahora ?? (() => new Date());
  // Antes del primer `await`: si no, dos drenajes del mismo proceso pasarían la guarda a la vez.
  drenando = true;
  try {
    const correo = await correoDisponible();
    if (correo.codigo) return { ...vacio, bloqueado: correo.codigo };
    const r = { ...vacio };
    r.agotadas = await repoOutbox.barrerAgotadas(reloj());
    const filas = await repoOutbox.tomar(opts.limite ?? LOTE_ENVIO_INFORMES, reloj());
    r.tomadas = filas.length;
    for (const fila of filas) {
      let companiaId: number | null = null;
      try {
        const m = await mandarFila(fila, correo.from);
        companiaId = m.companiaId;
        const d = desenlaceEnvioInforme(m.resultado, fila.intentos);
        const aplicada = await repoOutbox.aplicar(fila, d, reloj());
        if (d.outbox === 'enviado') r.enviadas++; else if (d.outbox === 'pendiente') r.reintentos++; else r.errores++;
        if (d.outbox !== 'enviado' || !aplicada) {
          log.warn({ outboxId: fila.id, informeId: fila.informeId, companiaId, codigo: d.errorCodigo, intentos: fila.intentos,
            desenlace: d.outbox, aplicada }, 'envío de informe sin éxito');
        }
      } catch (e) {
        // Fallo inesperado (BD): la fila vuelve a la cola cuando venza su plazo de toma.
        r.errores++;
        log.error({ outboxId: fila.id, informeId: fila.informeId, companiaId, intentos: fila.intentos,
          err: (e as Error)?.name }, 'envío de informe: fallo inesperado');
      }
    }
    return r;
  } finally {
    drenando = false;
  }
}
