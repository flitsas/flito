import nodemailer, { type Mail } from 'nodemailer';
import type { Readable } from 'node:stream';
import { env } from '../config/env.js';

// Servicio compartido de email. Usa el mismo transport singleton optimizado para Office 365
// que ya usa identidad biométrica. Sin SMTP configurado, sendEmail() no falla el proceso.
// Épica #14712 (ADR-0060): `cc`, `attachments` (Buffer o stream) y `from` explícito opcionales; sin `from`, el
// remitente sigue siendo SMTP_USER (legacy).

let transport: Mail | null = null;

function getTransport(): Mail | null {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: false,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      tls: { minVersion: 'TLSv1.2' },
      pool: true,
      maxConnections: 3,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
      dnsTimeout: 10_000,
    });
  }
  return transport;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isValidEmail = (e: string): boolean => EMAIL_RE.test(e);

export const escapeHtml = (s: string): string => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

/**
 * From del motor de envío de soportes (Épica #14712, delta D5): SOLO `SMTP_FROM` válido; si falta, `null` y el motor
 * falla cerrado (no toma filas ni gasta intentos). NO hay fallback a `SMTP_USER`: ese buzón es el de la cuenta de
 * autenticación y no está decidido como remitente de este módulo. Los callers legacy no pasan `from` y conservan
 * `SMTP_USER` como antes (From, `replyTo` y `List-Unsubscribe` intactos).
 */
export function fromEnvioSoportes(): string | null {
  const from = env.SMTP_FROM?.trim();
  return from && isValidEmail(from) ? from : null;
}

export interface SendAttachment {
  filename: string;
  /** `Readable` para no cargar hasta 25 MB en memoria: nodemailer consume el stream al serializar el mensaje. */
  content: Buffer | Readable;
  contentType?: string;
}

interface SendArgs {
  to: string | string[];
  cc?: string | string[];
  subject: string;
  html: string;
  text?: string;
  headers?: Record<string, string>;
  replyTo?: string;
  attachments?: SendAttachment[];
  /** From explícito (solo el motor de envío de soportes). Sin él: `SMTP_USER`, comportamiento legacy. */
  from?: string;
}

/**
 * `code` distingue lo que NO es un fallo del servidor SMTP (el motor no gasta intento por ellos) del rechazo por
 * tamaño (terminal) y del error transitorio. `error` conserva el texto legacy que ya leían los callers.
 */
export type CodigoEnvioEmail =
  | 'smtp_no_config' | 'sin_from' | 'sin_destinatarios' | 'smtp_rechazo_tamano' | 'error_smtp';

interface SendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
  code?: CodigoEnvioEmail;
}

function normalizeEmails(value: string | string[] | undefined): string[] {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map((e) => e.trim()).filter(isValidEmail);
}

/** 552 (RFC 5321: excede almacenamiento) o el texto de tamaño de Exchange/Postfix: reintentar no lo arregla. */
function esRechazoPorTamano(e: { responseCode?: number; message?: string } | null | undefined): boolean {
  if (e?.responseCode === 552) return true;
  return /size|too large|exceed/i.test(e?.message ?? '');
}

export async function sendEmail(args: SendArgs): Promise<SendResult> {
  const tp = getTransport();
  if (!tp) return { ok: false, error: 'SMTP no configurado', code: 'smtp_no_config' };

  let from: string;
  if (args.from !== undefined) {
    if (!isValidEmail(args.from.trim())) return { ok: false, error: 'sin_from', code: 'sin_from' };
    from = args.from.trim();
  } else {
    from = env.SMTP_USER!;
  }

  const valid = normalizeEmails(args.to);
  if (valid.length === 0) return { ok: false, error: 'sin_destinatarios', code: 'sin_destinatarios' };

  const cc = normalizeEmails(args.cc);

  try {
    const info = await tp.sendMail({
      from: { name: env.SMTP_FROM_NAME, address: from },
      to: valid.join(', '),
      ...(cc.length > 0 ? { cc: cc.join(', ') } : {}),
      subject: args.subject,
      html: args.html,
      text: args.text,
      replyTo: args.replyTo ?? from,
      headers: {
        'List-Unsubscribe': `<mailto:${from}?subject=unsubscribe>`,
        ...(args.headers ?? {}),
      },
      ...(args.attachments && args.attachments.length > 0
        ? {
            attachments: args.attachments.map((a) => ({
              filename: a.filename,
              content: a.content,
              contentType: a.contentType ?? 'application/pdf',
            })),
          }
        : {}),
    });
    return { ok: true, messageId: info.messageId };
  } catch (e: any) {
    return {
      ok: false,
      error: e?.message ?? 'error_smtp',
      code: esRechazoPorTamano(e) ? 'smtp_rechazo_tamano' : 'error_smtp',
    };
  }
}

export function isSmtpConfigured(): boolean {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
}
