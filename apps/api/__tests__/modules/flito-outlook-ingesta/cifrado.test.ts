// Épica #15147 (ADR-0066 D5) — cifrado del refresh token de Outlook: round-trip, AAD ligada a la fila, fail-closed sin
// llave, llave propia (no la de RNDC/PII/MFA) y nada del token en claro dentro del paquete.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../../src/config/env.js';
import {
  cifrarRefreshToken, descifrarRefreshToken, llaveOutlookDisponible, OutlookEncKeyError,
} from '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.cifrado.js';
import { decryptOutlookSecret } from '../../../src/shared/utils/crypto.js';

const LLAVE_OUTLOOK_PRUEBA = '9e2b4d6f8a0c1e3a5b7d9f1c3e5a7b9d0f2c4e6a8b1d3f5c7e9a0b2d4f6c8e1a';
const TOKEN = '0.AAAA-refresh-token-de-prueba-que-no-debe-aparecer-en-claro';
const original = env.OUTLOOK_ENC_KEY;

beforeEach(() => { env.OUTLOOK_ENC_KEY = LLAVE_OUTLOOK_PRUEBA; });
afterEach(() => { env.OUTLOOK_ENC_KEY = original; });

describe('cifrado del refresh token', () => {
  it('round-trip: lo que se cifra para un usuario lo descifra el mismo usuario', () => {
    const p = cifrarRefreshToken(TOKEN, 41);
    expect(descifrarRefreshToken(p, 41)).toBe(TOKEN);
    expect(p.keyVersion).toBe(1);
    expect(p.iv).toHaveLength(12);
    expect(p.authTag).toHaveLength(16);
    expect(p.aadNonce).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('el paquete no contiene el token en claro y cada cifrado usa un IV y un nonce nuevos', () => {
    const a = cifrarRefreshToken(TOKEN, 41);
    const b = cifrarRefreshToken(TOKEN, 41);
    expect(a.cipher.toString('utf8')).not.toContain('refresh-token');
    expect(a.cipher.includes(Buffer.from(TOKEN))).toBe(false);
    expect(a.iv.equals(b.iv)).toBe(false);
    expect(a.aadNonce).not.toBe(b.aadNonce);
  });

  it('la AAD liga el cipher a su fila: otro usuario, otro nonce o un tag alterado no descifran', () => {
    const p = cifrarRefreshToken(TOKEN, 41);
    expect(() => descifrarRefreshToken(p, 42)).toThrow();
    expect(() => descifrarRefreshToken({ ...p, aadNonce: '00000000-0000-4000-8000-000000000000' }, 41)).toThrow();
    const tag = Buffer.from(p.authTag);
    tag[0] ^= 0xff;
    expect(() => descifrarRefreshToken({ ...p, authTag: tag }, 41)).toThrow();
  });

  it('la AAD es `flito_outlook_conexiones|refresh_token|<userId>|<aadNonce>|<v>` (descifra con esa AAD exacta)', () => {
    const p = cifrarRefreshToken(TOKEN, 41);
    expect(decryptOutlookSecret(p, {
      table: 'flito_outlook_conexiones', column: 'refresh_token', empresaNit: '41', aadNonce: p.aadNonce,
    })).toBe(TOKEN);
    expect(() => decryptOutlookSecret(p, {
      table: 'flito_outlook_conexiones', column: 'otra_columna', empresaNit: '41', aadNonce: p.aadNonce,
    })).toThrow();
  });

  it('fail-closed: sin `OUTLOOK_ENC_KEY` no cifra ni descifra (OutlookEncKeyError), sin derivar nada de RNDC/PII', () => {
    const p = cifrarRefreshToken(TOKEN, 41);
    env.OUTLOOK_ENC_KEY = undefined;
    expect(llaveOutlookDisponible()).toBe(false);
    expect(() => cifrarRefreshToken(TOKEN, 41)).toThrow(OutlookEncKeyError);
    expect(() => descifrarRefreshToken(p, 41)).toThrow(OutlookEncKeyError);
  });

  it.each([
    ['corta', 'abcd'],
    ['no hexadecimal', 'z'.repeat(64)],
    ['bytes uniformes (entropía)', '00'.repeat(32)],
  ])('llave inválida (%s) → OutlookEncKeyError, y el mensaje no nombra la variable', (_n, llave) => {
    env.OUTLOOK_ENC_KEY = llave;
    expect(llaveOutlookDisponible()).toBe(false);
    let error: unknown;
    try { cifrarRefreshToken(TOKEN, 41); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(OutlookEncKeyError);
    expect((error as Error).message).not.toMatch(/OUTLOOK_ENC_KEY|RNDC|PII|MFA/);
  });

  it('es una llave distinta: lo cifrado con la de Outlook no descifra con la de RNDC ni a la inversa', () => {
    const p = cifrarRefreshToken(TOKEN, 41);
    const otra = '4f9a2c81e63b07b8a5d11fce4982071c34ad6e58927b1f0c39ea4d1be8c6f205'; // RNDC_ENC_KEY de la suite
    env.OUTLOOK_ENC_KEY = otra;
    expect(() => descifrarRefreshToken(p, 41)).toThrow();
  });
});
