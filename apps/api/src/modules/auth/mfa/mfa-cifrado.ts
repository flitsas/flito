/**
 * Épica #14706 (ADR-0059 D2) — cifrado del secreto TOTP y huella de los códigos de respaldo.
 *
 * Las primitivas AES viven en `shared/utils/crypto.ts` (`encryptMfaSecret`/`decryptMfaSecret`): es el único archivo
 * que puede llamar a `createCipheriv` (ADR-0034 D5, prueba `pii-columnas-cobertura`). Aquí, la AAD, los códigos de
 * respaldo y su HMAC. Llave dedicada `MFA_ENC_KEY` (64 hex), sin derivación de respaldo en desarrollo: ausente →
 * {@link MfaEncKeyError} (la ruta responde 503) y el login sin MFA sigue igual.
 *
 *  - Secreto: AES-256-GCM, IV de 12 bytes, AAD `user_mfa|secreto|<userId>|<aadNonce>|<v>` (patrón FLIT2). El paquete
 *    pendiente usa la MISMA AAD: al confirmar se mueve tal cual a las columnas vigentes, sin re-cifrar.
 *  - Códigos de respaldo: `HMAC-SHA256(HKDF(MFA_ENC_KEY, 'flito:mfa:respaldo:v1'), '<userId>:<código normalizado>')`.
 *    Con 50 bits por código un hash sin llave sería atacable fuera de línea si se filtra la base.
 */
import crypto from 'node:crypto';
import { MfaEncKeyError, decryptMfaSecret, encryptMfaSecret, loadMfaKey } from '../../../shared/utils/crypto.js';

export { MfaEncKeyError };

export interface PaqueteMfa {
  cipher: Buffer;
  iv: Buffer;
  authTag: Buffer;
  aadNonce: string;
  keyVersion: number;
}

/** ¿Está la llave disponible? */
export function mfaConfigurado(): boolean {
  try {
    loadMfaKey();
    return true;
  } catch {
    return false;
  }
}

const aad = (userId: number, aadNonce: string) => ({ table: 'user_mfa', column: 'secreto', empresaNit: String(userId), aadNonce });

export function cifrarSecretoMfa(secreto: Buffer, userId: number): PaqueteMfa {
  const aadNonce = crypto.randomUUID();
  return { ...encryptMfaSecret(secreto, aad(userId, aadNonce)), aadNonce };
}

export function descifrarSecretoMfa(p: PaqueteMfa, userId: number): Buffer {
  return decryptMfaSecret(p, aad(userId, p.aadNonce));
}

// ── Códigos de respaldo ─────────────────────────────────────────────────────────────────────────
// 10 caracteres de un alfabeto de 32 SIN 0/O/1/I (no se confunden al teclearlos): 50 bits. Se muestran como
// `XXXXX-XXXXX`; el API acepta guion, espacios y minúsculas.
const ALFABETO_RESPALDO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LARGO_RESPALDO = 10;

/** Quita espacios y guiones y pasa a mayúsculas. */
export function normalizarCodigo(codigo: string): string {
  return codigo.replace(/[\s-]/g, '').toUpperCase();
}

export function esFormatoTotp(normalizado: string): boolean {
  return /^\d{6}$/.test(normalizado);
}

export function esFormatoRespaldo(normalizado: string): boolean {
  return normalizado.length === LARGO_RESPALDO && [...normalizado].every((c) => ALFABETO_RESPALDO.includes(c));
}

export function generarCodigoRespaldo(): string {
  const bytes = crypto.randomBytes(LARGO_RESPALDO);
  const crudo = [...bytes].map((b) => ALFABETO_RESPALDO[b & 31]).join('');
  return `${crudo.slice(0, 5)}-${crudo.slice(5)}`;
}

export function hashCodigoRespaldo(userId: number, codigo: string): Buffer {
  const llave = Buffer.from(crypto.hkdfSync('sha256', loadMfaKey(), Buffer.alloc(0), 'flito:mfa:respaldo:v1', 32));
  return crypto.createHmac('sha256', llave).update(`${userId}:${normalizarCodigo(codigo)}`).digest();
}
