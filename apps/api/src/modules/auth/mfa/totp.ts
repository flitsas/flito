/**
 * Épica #14706 (ADR-0059 D5) — TOTP (RFC 6238) con `node:crypto`, sin dependencias nuevas.
 *
 * HMAC-SHA1, pasos de 30 s, 6 dígitos, ventana ±1 paso y comparación en tiempo constante. `verificarTotp` devuelve el
 * paso que casó (para el anti-replay `ultimo_paso` de `user_mfa`) o `null`. El secreto es de 20 bytes aleatorios y se
 * muestra en Base32 (RFC 4648, sin relleno), que es lo que leen Google y Microsoft Authenticator.
 *
 * Nada de aquí loguea: el secreto, la clave Base32 y el `otpauth://` son credenciales.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const TOTP_PERIODO_SEG = 30;
export const TOTP_DIGITOS = 6;
/** Pasos de tolerancia a cada lado (±30 s de deriva del reloj del teléfono). */
export const TOTP_VENTANA = 1;
export const TOTP_EMISOR = 'FLITO';
const BYTES_SECRETO = 20;

const ALFABETO_B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Codificar(buf: Buffer): string {
  let bits = 0;
  let valor = 0;
  let salida = '';
  for (const byte of buf) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      salida += ALFABETO_B32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) salida += ALFABETO_B32[(valor << (5 - bits)) & 31];
  return salida;
}

/** Decodifica Base32 (ignora espacios, guiones y `=`; sin distinguir mayúsculas). Carácter fuera del alfabeto → error. */
export function base32Decodificar(texto: string): Buffer {
  const limpio = texto.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let valor = 0;
  const bytes: number[] = [];
  for (const c of limpio) {
    const i = ALFABETO_B32.indexOf(c);
    if (i < 0) throw new Error('Base32 inválido');
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generarSecreto(): Buffer {
  return randomBytes(BYTES_SECRETO);
}

/** Paso de tiempo (contador T del RFC 6238) de un instante en milisegundos. */
export function pasoDe(ahoraMs: number): number {
  return Math.floor(ahoraMs / 1000 / TOTP_PERIODO_SEG);
}

/** Código HOTP (RFC 4226) del paso dado, con `digitos` cifras (6 por defecto; 8 solo para los vectores del RFC). */
export function codigoEn(secreto: Buffer, paso: number, digitos: number = TOTP_DIGITOS): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(paso));
  const hmac = createHmac('sha1', secreto).update(contador).digest();
  const desplazamiento = hmac[hmac.length - 1] & 0x0f;
  const binario = ((hmac[desplazamiento] & 0x7f) << 24)
    | (hmac[desplazamiento + 1] << 16)
    | (hmac[desplazamiento + 2] << 8)
    | hmac[desplazamiento + 3];
  return String(binario % 10 ** digitos).padStart(digitos, '0');
}

/**
 * Verifica un código de 6 dígitos contra el secreto en la ventana ±{@link TOTP_VENTANA}. Devuelve el paso que casó o
 * `null`. Recorre siempre toda la ventana (sin salida temprana) y compara en tiempo constante.
 */
export function verificarTotp(secreto: Buffer, codigo: string, ahoraMs: number = Date.now()): number | null {
  if (!/^\d{6}$/.test(codigo)) return null;
  const recibido = Buffer.from(codigo, 'utf8');
  const actual = pasoDe(ahoraMs);
  let casado: number | null = null;
  for (let d = -TOTP_VENTANA; d <= TOTP_VENTANA; d++) {
    const esperado = Buffer.from(codigoEn(secreto, actual + d), 'utf8');
    if (timingSafeEqual(esperado, recibido) && casado === null) casado = actual + d;
  }
  return casado;
}

/** URI `otpauth://totp/...` que codifica el QR. La etiqueta es `FLITO:<usuario>`. */
export function otpauthUri(username: string, secretoB32: string): string {
  const etiqueta = `${encodeURIComponent(TOTP_EMISOR)}:${encodeURIComponent(username)}`;
  const params = new URLSearchParams({
    secret: secretoB32,
    issuer: TOTP_EMISOR,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITOS),
    period: String(TOTP_PERIODO_SEG),
  });
  return `otpauth://totp/${etiqueta}?${params.toString()}`;
}
