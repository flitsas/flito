/**
 * Épica #15147 (ADR-0066 D5) — cifrado del refresh token de Outlook.
 *
 * Las primitivas AES viven en `shared/utils/crypto.ts` (`encryptOutlookSecret`/`decryptOutlookSecret`): es el único
 * archivo que puede llamar a `createCipheriv` (ADR-0034 D5, prueba `pii-columnas-cobertura`). Aquí, la AAD y el
 * paquete de columnas. Llave dedicada `OUTLOOK_ENC_KEY` (64 hex), sin derivación de respaldo en desarrollo y distinta
 * de RNDC/PII/MFA: ausente o inválida → {@link OutlookEncKeyError} (la ruta responde 503, fail-closed).
 *
 * AAD: `flito_outlook_conexiones|refresh_token|<userId>|<aadNonce>|<v>`. El nonce se genera antes del INSERT y se
 * guarda en la fila: un cipher copiado a otra fila (otro usuario u otro nonce) no descifra.
 */
import crypto from 'node:crypto';
import { OutlookEncKeyError, decryptOutlookSecret, encryptOutlookSecret, loadOutlookKey } from '../../shared/utils/crypto.js';

export { OutlookEncKeyError };

export interface PaqueteOutlook {
  cipher: Buffer;
  iv: Buffer;
  authTag: Buffer;
  aadNonce: string;
  keyVersion: number;
}

/** ¿Está la llave disponible y es válida? No lanza. */
export function llaveOutlookDisponible(): boolean {
  try {
    loadOutlookKey();
    return true;
  } catch {
    return false;
  }
}

const aad = (userId: number, aadNonce: string) => ({
  table: 'flito_outlook_conexiones', column: 'refresh_token', empresaNit: String(userId), aadNonce,
});

export function cifrarRefreshToken(refreshToken: string, userId: number): PaqueteOutlook {
  const aadNonce = crypto.randomUUID();
  return { ...encryptOutlookSecret(refreshToken, aad(userId, aadNonce)), aadNonce };
}

export function descifrarRefreshToken(p: PaqueteOutlook, userId: number): string {
  return decryptOutlookSecret(p, aad(userId, p.aadNonce));
}
