/**
 * Épica #15149 (ADR-0067 D12) — cifrado de las credenciales propias de una conexión de Drive.
 *
 * Las primitivas AES viven en `shared/utils/crypto.ts` (`encryptDrivesSecret`/`decryptDrivesSecret`): es el único archivo que
 * puede llamar a `createCipheriv` (ADR-0034 D5). Aquí, la AAD y el EMPAQUE en un solo `bytea`: `[versión:1][iv:12][tag:16][cifrado…]`.
 * Llave dedicada `DRIVES_ENC_KEY` (64 hex), sin derivación de respaldo en desarrollo: ausente o inválida → {@link DrivesEncKeyError}
 * (503, fail-closed).
 *
 * AAD: `flito_drive_conexiones|credenciales|<conexionId>|<proveedor>|<v>`. El id de la conexión lo genera el servicio ANTES del
 * INSERT: un blob copiado a otra fila (otra conexión u otro proveedor) no descifra.
 *
 * El plano que se cifra es JSON interno por proveedor: onedrive `{tenant_id, client_id, client_secret}`; google, el JSON
 * completo de la cuenta de servicio. NUNCA se loguea ni se devuelve.
 */
import { DrivesEncKeyError, decryptDrivesSecret, encryptDrivesSecret, loadDrivesKey } from '../../shared/utils/crypto.js';

export { DrivesEncKeyError };

const LON_VERSION = 1;
const LON_IV = 12;
const LON_TAG = 16;

/** ¿Está la llave disponible y es válida? No lanza. */
export function llaveDrivesDisponible(): boolean {
  try {
    loadDrivesKey();
    return true;
  } catch {
    return false;
  }
}

const aad = (conexionId: string, proveedor: string) => ({
  table: 'flito_drive_conexiones', column: 'credenciales', empresaNit: conexionId, aadNonce: proveedor,
});

export function cifrarCredenciales(plano: string, conexionId: string, proveedor: string): Buffer {
  const b = encryptDrivesSecret(plano, aad(conexionId, proveedor));
  return Buffer.concat([Buffer.from([b.keyVersion]), b.iv, b.authTag, b.cipher]);
}

export function descifrarCredenciales(blob: Buffer, conexionId: string, proveedor: string): string {
  if (blob.length <= LON_VERSION + LON_IV + LON_TAG) throw new DrivesEncKeyError();
  const keyVersion = blob[0]!;
  const iv = blob.subarray(LON_VERSION, LON_VERSION + LON_IV);
  const authTag = blob.subarray(LON_VERSION + LON_IV, LON_VERSION + LON_IV + LON_TAG);
  const cipher = blob.subarray(LON_VERSION + LON_IV + LON_TAG);
  return decryptDrivesSecret({ cipher, iv, authTag, keyVersion }, aad(conexionId, proveedor));
}
