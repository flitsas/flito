// Épica #15149 (ADR-0067 D12) — cifrado de las credenciales propias: round-trip, AAD ligada a la conexión y al proveedor,
// fail-closed sin llave, llave propia (no la de Outlook) y nada del secreto en claro dentro del blob.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../../src/config/env.js';
import {
  cifrarCredenciales, descifrarCredenciales, DrivesEncKeyError, llaveDrivesDisponible,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.cifrado.js';

const LLAVE = '4d7a1c9e2b5f8031a6c4e7b0d3f6a9c2e5b8d1f4a7c0e3b6d9f2a5c8e1b4d7a0';
const PLANO = JSON.stringify({ tenant_id: 't', client_id: 'c', client_secret: 'secreto-que-no-debe-verse' });
const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const original = { drives: env.DRIVES_ENC_KEY, outlook: env.OUTLOOK_ENC_KEY };

beforeEach(() => { env.DRIVES_ENC_KEY = LLAVE; });
afterEach(() => { env.DRIVES_ENC_KEY = original.drives; env.OUTLOOK_ENC_KEY = original.outlook; });

describe('cifrado de credenciales propias', () => {
  it('round-trip por conexión y proveedor; blob = versión | iv(12) | tag(16) | cifrado', () => {
    const blob = cifrarCredenciales(PLANO, ID, 'onedrive');
    expect(descifrarCredenciales(blob, ID, 'onedrive')).toBe(PLANO);
    expect(blob[0]).toBe(1);
    expect(blob.length).toBeGreaterThan(1 + 12 + 16);
  });
  it('el blob no contiene el secreto en claro y cada cifrado usa un IV nuevo', () => {
    const a = cifrarCredenciales(PLANO, ID, 'onedrive');
    const b = cifrarCredenciales(PLANO, ID, 'onedrive');
    expect(a.includes(Buffer.from('secreto-que-no-debe-verse'))).toBe(false);
    expect(a.subarray(1, 13).equals(b.subarray(1, 13))).toBe(false);
  });
  it('la AAD liga el blob a su fila: otra conexión, otro proveedor o un byte alterado no descifran', () => {
    const blob = cifrarCredenciales(PLANO, ID, 'onedrive');
    expect(() => descifrarCredenciales(blob, '00000000-0000-4000-8000-000000000000', 'onedrive')).toThrow();
    expect(() => descifrarCredenciales(blob, ID, 'google')).toThrow();
    const roto = Buffer.from(blob);
    roto[roto.length - 1] = roto[roto.length - 1]! ^ 0xff;
    expect(() => descifrarCredenciales(roto, ID, 'onedrive')).toThrow();
    expect(() => descifrarCredenciales(Buffer.alloc(10), ID, 'onedrive')).toThrow(DrivesEncKeyError);
  });
  it('fail-closed: sin llave o con llave inválida → DrivesEncKeyError, sin derivación de respaldo', () => {
    for (const v of [undefined, 'corta', 'z'.repeat(64)]) {
      env.DRIVES_ENC_KEY = v;
      expect(llaveDrivesDisponible()).toBe(false);
      expect(() => cifrarCredenciales(PLANO, ID, 'onedrive')).toThrow(DrivesEncKeyError);
    }
  });
  it('mensaje de DrivesEncKeyError orienta al operador sin nombrar la variable de entorno', () => {
    env.DRIVES_ENC_KEY = undefined;
    try {
      cifrarCredenciales(PLANO, ID, 'onedrive');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DrivesEncKeyError);
      expect((e as Error).message).toBe('Este ambiente aún no permite guardar credenciales propias de Drive. Pide al administrador que lo configure.');
      expect((e as Error).message).not.toContain('DRIVES_ENC_KEY');
    }
  });
  it('llave propia: no reutiliza la de Outlook', () => {
    env.DRIVES_ENC_KEY = undefined;
    env.OUTLOOK_ENC_KEY = LLAVE;
    expect(llaveDrivesDisponible()).toBe(false);
  });
});
