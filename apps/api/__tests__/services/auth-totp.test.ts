/**
 * Épica #14706 (ADR-0059 D2/D5/D9; decisiones humanas 1, 10 y 11) — piezas del doble factor sin HTTP:
 *   - `totp.ts`: vectores del RFC 6238 (Apéndice B, SHA1), ventana ±1 (±2 se rechaza), Base32 (RFC 4648), `otpauth://`.
 *   - `mfa-cifrado.ts`: AES-256-GCM con AAD ligada al usuario, `MfaEncKeyError` sin llave, códigos de respaldo y su HMAC.
 *   - `mfa.service.ts` REAL con un `db` que graba las consultas: la FORMA SQL del anti-replay (`ultimo_paso < $p`) y
 *     del consumo de un solo uso (`usado_en IS NULL`), y qué columnas toca rotar. La atomicidad contra PostgreSQL vive
 *     en `db/user-mfa-esquema.pg.test.ts`.
 *   - `logger.ts`: las claves nuevas de `REDACT_PATHS` se redactan de verdad.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Writable } from 'node:stream';
import pino from 'pino';
import { PgDialect } from 'drizzle-orm/pg-core';
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { env } from '../../src/config/env.js';
import {
  base32Codificar, base32Decodificar, codigoEn, otpauthUri, pasoDe, verificarTotp,
} from '../../src/modules/auth/mfa/totp.js';
import {
  MfaEncKeyError, cifrarSecretoMfa, descifrarSecretoMfa, esFormatoRespaldo, generarCodigoRespaldo, hashCodigoRespaldo,
  mfaConfigurado, normalizarCodigo,
} from '../../src/modules/auth/mfa/mfa-cifrado.js';
import { REDACT_PATHS } from '../../src/shared/logger.js';
import { LLAVE_MFA_PRUEBA } from '../helpers/mfa-rutas.js';

// ── db que graba: cada operación devuelve una cadena que anota sus llamadas y resuelve la siguiente fila encolada ──
type Llamada = { metodo: string; args: unknown[] };
const g = vi.hoisted(() => ({
  ops: [] as { op: string; tabla: string; llamadas: Llamada[] }[],
  filas: [] as unknown[][],
}));
vi.mock('../../src/db/client.js', () => {
  const grabadora = (op: string, tabla: Table | undefined) => {
    const registro = { op, tabla: tabla ? getTableName(tabla) : '', llamadas: [] as Llamada[] };
    g.ops.push(registro);
    const filas = op === 'select' || op === 'update' ? (g.filas.shift() ?? []) : [];
    const t: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'limit', 'set', 'values', 'returning', 'onConflictDoUpdate', 'orderBy']) {
      t[m] = (...args: unknown[]) => {
        if (m === 'from') registro.tabla = getTableName(args[0] as Table);
        registro.llamadas.push({ metodo: m, args });
        return t;
      };
    }
    t.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(filas).then(ok, ko);
    return t;
  };
  const db = {
    select: (..._a: unknown[]) => grabadora('select', undefined),
    update: (t: Table) => grabadora('update', t),
    insert: (t: Table) => grabadora('insert', t),
    delete: (t: Table) => grabadora('delete', t),
    transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  return { db };
});

const { verificarCodigo, iniciarVinculacion, confirmarVinculacion, desactivar, MfaInactivoError, MfaSinPendienteError } =
  await import('../../src/modules/auth/mfa/mfa.service.js');

const SECRETO_RFC = Buffer.from('12345678901234567890', 'ascii');
const dialecto = new PgDialect();
const sqlDe = (cond: unknown) => dialecto.sqlToQuery(cond as SQL);
const llamada = (op: { llamadas: Llamada[] }, metodo: string) => op.llamadas.find((l) => l.metodo === metodo)?.args[0];

beforeEach(() => {
  env.MFA_ENC_KEY = LLAVE_MFA_PRUEBA;
  g.ops.length = 0;
  g.filas.length = 0;
});

describe('TOTP — RFC 6238 (decisión humana 10: node:crypto, sin dependencia nueva)', () => {
  it('vectores del Apéndice B (SHA1, 8 dígitos) y su truncado a 6', () => {
    const vectores: [number, string][] = [
      [59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'],
      [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130'],
    ];
    for (const [t, esperado] of vectores) {
      expect(codigoEn(SECRETO_RFC, Math.floor(t / 30), 8)).toBe(esperado);
      expect(codigoEn(SECRETO_RFC, Math.floor(t / 30))).toBe(esperado.slice(2));
    }
  });

  it('ventana ±1 paso: acepta el anterior y el siguiente y devuelve el paso que casó; ±2 se rechaza', () => {
    const ahora = 1_700_000_000_000;
    const p = pasoDe(ahora);
    expect(verificarTotp(SECRETO_RFC, codigoEn(SECRETO_RFC, p), ahora)).toBe(p);
    expect(verificarTotp(SECRETO_RFC, codigoEn(SECRETO_RFC, p - 1), ahora)).toBe(p - 1);
    expect(verificarTotp(SECRETO_RFC, codigoEn(SECRETO_RFC, p + 1), ahora)).toBe(p + 1);
    expect(verificarTotp(SECRETO_RFC, codigoEn(SECRETO_RFC, p - 2), ahora)).toBeNull();
    expect(verificarTotp(SECRETO_RFC, codigoEn(SECRETO_RFC, p + 2), ahora)).toBeNull();
    expect(verificarTotp(SECRETO_RFC, '12345', ahora)).toBeNull();
    expect(verificarTotp(SECRETO_RFC, 'abcdef', ahora)).toBeNull();
  });

  it('Base32 (RFC 4648, sin relleno) ida y vuelta; tolera minúsculas, espacios y guiones', () => {
    expect(base32Codificar(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Codificar(Buffer.from('f'))).toBe('MY');
    expect(base32Decodificar('mzxw 6ytb-oi').toString()).toBe('foobar');
    expect(base32Decodificar(base32Codificar(SECRETO_RFC))).toEqual(SECRETO_RFC);
    expect(() => base32Decodificar('M1')).toThrow();
  });

  it('`otpauth://totp/FLITO:<usuario>` con emisor, algoritmo, dígitos y periodo', () => {
    const uri = new URL(otpauthUri('ana perez', 'JBSWY3DPEHPK3PXP'));
    expect(uri.protocol).toBe('otpauth:');
    expect(uri.host).toBe('totp');
    expect(decodeURIComponent(uri.pathname)).toBe('/FLITO:ana perez');
    expect(Object.fromEntries(uri.searchParams)).toEqual({
      secret: 'JBSWY3DPEHPK3PXP', issuer: 'FLITO', algorithm: 'SHA1', digits: '6', period: '30',
    });
  });
});

describe('Cifrado del secreto y códigos de respaldo (MFA_ENC_KEY dedicada)', () => {
  it('AES-256-GCM ida y vuelta; la AAD liga el paquete al usuario (otro userId no lo abre)', () => {
    const p = cifrarSecretoMfa(SECRETO_RFC, 5);
    expect(p.keyVersion).toBe(1);
    expect(p.cipher.equals(SECRETO_RFC)).toBe(false);
    expect(descifrarSecretoMfa(p, 5)).toEqual(SECRETO_RFC);
    expect(() => descifrarSecretoMfa(p, 6)).toThrow();
  });

  it('decisión humana 1: sin MFA_ENC_KEY (o con una inválida) → MfaEncKeyError, sin respaldo de desarrollo', () => {
    for (const llave of [undefined, 'corta', '0'.repeat(64)]) {
      env.MFA_ENC_KEY = llave;
      expect(mfaConfigurado()).toBe(false);
      expect(() => cifrarSecretoMfa(SECRETO_RFC, 1)).toThrow(MfaEncKeyError);
      expect(() => hashCodigoRespaldo(1, 'ABCDE-FGHJK')).toThrow(MfaEncKeyError);
    }
  });

  it('decisión humana 10: respaldo `XXXXX-XXXXX` sin 0/O/1/I; normaliza guion, espacios y minúsculas', () => {
    for (let i = 0; i < 200; i++) {
      const c = generarCodigoRespaldo();
      expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
      expect(esFormatoRespaldo(normalizarCodigo(c))).toBe(true);
    }
    expect(normalizarCodigo(' abcde-fghjk ')).toBe('ABCDEFGHJK');
    expect(esFormatoRespaldo('ABCDE0GHJK')).toBe(false);
  });

  it('decisión humana 10: HMAC con llave derivada, de 32 bytes, ligado al usuario y a la llave', () => {
    const h = hashCodigoRespaldo(5, 'abcde-fghjk');
    expect(h).toHaveLength(32);
    expect(hashCodigoRespaldo(5, 'ABCDEFGHJK')).toEqual(h);
    expect(hashCodigoRespaldo(6, 'ABCDEFGHJK')).not.toEqual(h);
    env.MFA_ENC_KEY = '3e8b5c1f9a7d2e4b6c0f8a1d3b5e7c9f2a4d6b8e0c1f3a5d7b9e2c4f6a8d0b1e';
    expect(hashCodigoRespaldo(5, 'ABCDEFGHJK')).not.toEqual(h);
  });
});

describe('mfa.service — forma SQL de las garantías (decisión humana 10)', () => {
  const filaActiva = (extra: Record<string, unknown> = {}) => {
    const p = cifrarSecretoMfa(SECRETO_RFC, 5);
    return {
      userId: 5, exigido: false, activadoEn: new Date(), ultimoPaso: null,
      secretoCipher: p.cipher, secretoIv: p.iv, secretoAuthTag: p.authTag, secretoAadNonce: p.aadNonce, secretoKeyVersion: p.keyVersion,
      pendienteCipher: null, pendienteIv: null, pendienteAuthTag: null, pendienteAadNonce: null, pendienteKeyVersion: null, pendienteCreadoEn: null,
      ...extra,
    };
  };

  it('anti-replay: el TOTP válido se acepta solo con `UPDATE user_mfa … WHERE (ultimo_paso IS NULL OR ultimo_paso < $paso)`', async () => {
    const ahora = Date.now();
    g.filas.push([filaActiva()], [{ userId: 5 }]);
    expect(await verificarCodigo(5, codigoEn(SECRETO_RFC, pasoDe(ahora)), ahora)).toEqual({ tipo: 'totp' });
    const upd = g.ops.find((o) => o.op === 'update')!;
    expect(upd.tabla).toBe('user_mfa');
    const { sql, params } = sqlDe(llamada(upd, 'where'));
    expect(sql).toMatch(/"ultimo_paso" is null or "user_mfa"\."ultimo_paso" < \$\d/);
    expect(sql).toContain('"activado_en" is not null');
    expect(params).toContain(pasoDe(ahora));
    expect(llamada(upd, 'set')).toMatchObject({ ultimoPaso: pasoDe(ahora) });
  });

  it('anti-replay: si el UPDATE no devuelve fila (paso ya usado), el código es inválido', async () => {
    const ahora = Date.now();
    g.filas.push([filaActiva({ ultimoPaso: pasoDe(ahora) })], []);
    expect(await verificarCodigo(5, codigoEn(SECRETO_RFC, pasoDe(ahora)), ahora)).toBeNull();
  });

  it('respaldo de un solo uso: `UPDATE … SET usado_en WHERE codigo_hash = $h AND usado_en IS NULL`; sin fila → inválido', async () => {
    g.filas.push([{ id: 1 }], [{ n: 9 }]);
    expect(await verificarCodigo(5, 'abcde-fghjk')).toEqual({ tipo: 'respaldo', restantes: 9 });
    const upd = g.ops.find((o) => o.op === 'update')!;
    expect(upd.tabla).toBe('user_mfa_codigos_respaldo');
    const { sql, params } = sqlDe(llamada(upd, 'where'));
    expect(sql).toContain('"usado_en" is null');
    expect(params).toContainEqual(hashCodigoRespaldo(5, 'ABCDEFGHJK'));
    g.ops.length = 0;
    g.filas.push([]);
    expect(await verificarCodigo(5, 'abcde-fghjk')).toBeNull();
  });

  it('un código que no es TOTP ni respaldo no toca la base', async () => {
    expect(await verificarCodigo(5, '12-34')).toBeNull();
    expect(g.ops).toHaveLength(0);
  });

  it('decisión humana 7: rotar escribe SOLO el paquete pendiente; el secreto vigente no se toca hasta confirmar', async () => {
    g.filas.push([filaActiva()]);
    const v = await iniciarVinculacion(5, 'ana', 'rotar');
    expect(v.clave).toMatch(/^[A-Z2-7]{32}$/);
    expect(v.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    const ins = g.ops.find((o) => o.op === 'insert')!;
    const set = (llamada(ins, 'onConflictDoUpdate') as { set: Record<string, unknown> }).set;
    expect(Object.keys(set).filter((k) => k.startsWith('secreto') || k === 'activadoEn')).toEqual([]);
    expect(Object.keys(set)).toEqual(expect.arrayContaining(['pendienteCipher', 'pendienteAadNonce', 'pendienteCreadoEn']));
  });

  it('confirmar: pendiente vencido (15 min) → MfaSinPendienteError sin escribir; vigente → condicionado al MISMO pendiente', async () => {
    const p = cifrarSecretoMfa(SECRETO_RFC, 5);
    const pendiente = { pendienteCipher: p.cipher, pendienteIv: p.iv, pendienteAuthTag: p.authTag, pendienteAadNonce: p.aadNonce, pendienteKeyVersion: 1 };
    const ahora = Date.now();
    g.filas.push([filaActiva({ ...pendiente, pendienteCreadoEn: new Date(ahora - 16 * 60_000) })]);
    await expect(confirmarVinculacion(5, codigoEn(SECRETO_RFC, pasoDe(ahora)), ahora)).rejects.toBeInstanceOf(MfaSinPendienteError);
    expect(g.ops.filter((o) => o.op !== 'select')).toHaveLength(0);

    g.filas.push([filaActiva({ ...pendiente, pendienteCreadoEn: new Date(ahora - 60_000) })], [{ userId: 5 }]);
    const codigos = await confirmarVinculacion(5, codigoEn(SECRETO_RFC, pasoDe(ahora)), ahora);
    expect(codigos).toHaveLength(10);
    const upd = g.ops.find((o) => o.op === 'update')!;
    expect(sqlDe(llamada(upd, 'where')).params).toContain(p.aadNonce);
    const ins = g.ops.find((o) => o.op === 'insert' && o.tabla === 'user_mfa_codigos_respaldo')!;
    const filas = llamada(ins, 'values') as { codigoHash: Buffer }[];
    expect(filas).toHaveLength(10);
    expect(JSON.stringify(filas)).not.toContain(codigos[0]);
  });

  it('addendum 2026-12-11 (b): con `exigido`, desactivar borra el factor y RETIRA la exigencia (exigido=false)', async () => {
    g.filas.push([filaActiva({ exigido: true })]);
    await desactivar(5);
    const upd = g.ops.find((o) => o.op === 'update' && o.tabla === 'user_mfa')!;
    expect(llamada(upd, 'set')).toMatchObject({ exigido: false, secretoCipher: null, pendienteCipher: null, ultimoPaso: null, activadoEn: null });
    expect(g.ops.some((o) => o.op === 'delete' && o.tabla === 'user_mfa_codigos_respaldo')).toBe(true);
  });

  it('sin factor activo, desactivar → MfaInactivoError sin escribir', async () => {
    g.filas.push([filaActiva({ activadoEn: null })]);
    await expect(desactivar(5)).rejects.toBeInstanceOf(MfaInactivoError);
    expect(g.ops.filter((o) => o.op !== 'select')).toHaveLength(0);
  });
});

describe('logger — decisión humana 11: REDACT_PATHS cubre el doble factor', () => {
  it('codigo, clave, desafio, otpauthUri, qrDataUrl y codigosRespaldo salen redactados (raíz y un nivel)', () => {
    const lineas: string[] = [];
    const destino = new Writable({ write(c, _e, cb) { lineas.push(String(c)); cb(); } });
    const log = pino({ redact: { paths: [...REDACT_PATHS], censor: '[REDACTED]' } }, destino);
    const sensible = {
      codigo: '123456', clave: 'JBSWY3DP', desafio: 'eyJ.x.y', otpauthUri: 'otpauth://totp/x', qrDataUrl: 'data:image/png;base64,QQ',
      codigosRespaldo: ['ABCDE-FGHJK'],
    };
    log.info({ ...sensible, body: sensible }, 'mfa');
    const salida = lineas.join('');
    for (const v of ['123456', 'JBSWY3DP', 'eyJ.x.y', 'otpauth://', 'base64,QQ', 'ABCDE-FGHJK']) expect(salida).not.toContain(v);
    expect(salida).toContain('[REDACTED]');
  });
});
