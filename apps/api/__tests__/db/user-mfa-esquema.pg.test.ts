// Épica #14706 (ADR-0059), bloque F0 — esquema del doble factor (migración 0344) contra Postgres REAL
// (TEST_DATABASE_URL). Fija lo que la BD garantiza por sí sola, sin servicios:
//   - CHECK de paquete del secreto vigente (todo nulo o todo no nulo) y su par con `activado_en`
//   - CHECK de paquete del pendiente (incluye `pendiente_creado_en`)
//   - HMAC de 32 bytes y unicidad (user_id, codigo_hash)
//   - ON DELETE CASCADE de ambas tablas al borrar el usuario
//   - consumo concurrente de un código de respaldo: con `UPDATE … WHERE usado_en IS NULL RETURNING`, solo uno gana
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import postgres from 'postgres';
import { randomBytes, randomUUID } from 'node:crypto';

const URL_BASE = process.env.TEST_DATABASE_URL;
const PREFIJO = `epica14706-${Date.now().toString(36)}`;

describe.skipIf(!URL_BASE)('Épica #14706 — esquema user_mfa (Postgres real)', () => {
  let sql: postgres.Sql;
  let seq = 0;

  const nuevoUsuario = async (): Promise<number> => {
    const [u] = await sql`INSERT INTO users (username, name, password_hash, role)
      VALUES (${`${PREFIJO}-${++seq}`}, 'MFA esquema', 'x', 'admin') RETURNING id`;
    return u!.id as number;
  };
  const paqueteVigente = () => ({
    secreto_cipher: randomBytes(20), secreto_iv: randomBytes(12), secreto_auth_tag: randomBytes(16),
    secreto_aad_nonce: randomUUID(), secreto_key_version: 1,
  });
  const codigoDe = (sqlc: postgres.Sql | postgres.TransactionSql, userId: number, hash: Buffer) =>
    sqlc`UPDATE user_mfa_codigos_respaldo SET usado_en = now()
         WHERE user_id = ${userId} AND codigo_hash = ${hash} AND usado_en IS NULL RETURNING id`;
  const violacion = async (p: Promise<unknown>) => {
    const e = await p.then(() => null, (err: { code?: string; constraint_name?: string }) => err);
    return e ? { code: e.code, constraint: e.constraint_name } : null;
  };

  beforeAll(() => { sql = postgres(URL_BASE!, { max: 2, onnotice: () => {} }); });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE username LIKE ${`${PREFIJO}-%`}`;
    await sql.end();
  });

  it('acepta la fila sin secreto (exigido sin vincular) y la fila activa con el paquete completo', async () => {
    const a = await nuevoUsuario();
    await sql`INSERT INTO user_mfa (user_id, exigido) VALUES (${a}, true)`;
    const b = await nuevoUsuario();
    await sql`INSERT INTO user_mfa ${sql({ user_id: b, ...paqueteVigente(), activado_en: new Date(), ultimo_paso: 58_000_000 })}`;
    const filas = await sql`SELECT user_id, exigido, activado_en IS NOT NULL AS activo FROM user_mfa WHERE user_id IN (${a}, ${b}) ORDER BY user_id`;
    expect(filas.map((f) => [f.exigido, f.activo])).toEqual([[true, false], [false, true]]);
  });

  it('rechaza el paquete vigente incompleto y el secreto sin activado_en (y viceversa)', async () => {
    const u = await nuevoUsuario();
    const { secreto_iv: _sinIv, ...incompleto } = paqueteVigente();
    expect(await violacion(sql`INSERT INTO user_mfa ${sql({ user_id: u, ...incompleto, activado_en: new Date() })}`))
      .toEqual({ code: '23514', constraint: 'ck_user_mfa_secreto_paquete' });
    expect(await violacion(sql`INSERT INTO user_mfa ${sql({ user_id: u, ...paqueteVigente() })}`))
      .toEqual({ code: '23514', constraint: 'ck_user_mfa_activo_con_secreto' });
    expect(await violacion(sql`INSERT INTO user_mfa (user_id, activado_en) VALUES (${u}, now())`))
      .toEqual({ code: '23514', constraint: 'ck_user_mfa_activo_con_secreto' });
  });

  it('el pendiente exige su paquete completo, con pendiente_creado_en', async () => {
    const u = await nuevoUsuario();
    const pendiente = {
      pendiente_cipher: randomBytes(20), pendiente_iv: randomBytes(12), pendiente_auth_tag: randomBytes(16),
      pendiente_aad_nonce: randomUUID(), pendiente_key_version: 1,
    };
    expect(await violacion(sql`INSERT INTO user_mfa ${sql({ user_id: u, ...pendiente })}`))
      .toEqual({ code: '23514', constraint: 'ck_user_mfa_pendiente_paquete' });
    await sql`INSERT INTO user_mfa ${sql({ user_id: u, ...pendiente, pendiente_creado_en: new Date() })}`;
    const [f] = await sql`SELECT activado_en, pendiente_creado_en IS NOT NULL AS hay_pendiente FROM user_mfa WHERE user_id = ${u}`;
    expect(f).toEqual({ activado_en: null, hay_pendiente: true });
  });

  it('códigos de respaldo: HMAC de 32 bytes y sin repetir por usuario', async () => {
    const u = await nuevoUsuario();
    const hash = randomBytes(32);
    await sql`INSERT INTO user_mfa_codigos_respaldo (user_id, codigo_hash) VALUES (${u}, ${hash})`;
    expect(await violacion(sql`INSERT INTO user_mfa_codigos_respaldo (user_id, codigo_hash) VALUES (${u}, ${hash})`))
      .toEqual({ code: '23505', constraint: 'uq_user_mfa_codigos_respaldo_usuario_hash' });
    expect(await violacion(sql`INSERT INTO user_mfa_codigos_respaldo (user_id, codigo_hash) VALUES (${u}, ${randomBytes(31)})`))
      .toEqual({ code: '23514', constraint: 'ck_user_mfa_codigos_respaldo_hash' });
  });

  it('borrar el usuario borra en cascada su doble factor y sus códigos', async () => {
    const u = await nuevoUsuario();
    await sql`INSERT INTO user_mfa ${sql({ user_id: u, ...paqueteVigente(), activado_en: new Date() })}`;
    await sql`INSERT INTO user_mfa_codigos_respaldo (user_id, codigo_hash) VALUES (${u}, ${randomBytes(32)}), (${u}, ${randomBytes(32)})`;
    await sql`DELETE FROM users WHERE id = ${u}`;
    const [c] = await sql`SELECT (SELECT count(*) FROM user_mfa WHERE user_id = ${u})::int AS mfa,
      (SELECT count(*) FROM user_mfa_codigos_respaldo WHERE user_id = ${u})::int AS codigos`;
    expect(c).toEqual({ mfa: 0, codigos: 0 });
  });

  it('consumo concurrente de un código de respaldo: solo uno gana', async () => {
    const u = await nuevoUsuario();
    const hash = randomBytes(32);
    await sql`INSERT INTO user_mfa_codigos_respaldo (user_id, codigo_hash) VALUES (${u}, ${hash})`;
    const otra = postgres(URL_BASE!, { max: 1, onnotice: () => {} });
    try {
      let soltar!: () => void;
      const puerta = new Promise<void>((r) => { soltar = r; });
      let tomado!: () => void;
      const primeroTomo = new Promise<void>((r) => { tomado = r; });
      // A consume dentro de una transacción abierta (bloquea la fila); B intenta el mismo código mientras tanto.
      const a = sql.begin(async (tx) => {
        const filas = await codigoDe(tx, u, hash);
        tomado();
        await puerta;
        return filas.length;
      });
      await primeroTomo;
      const b = codigoDe(otra, u, hash).then((f) => f.length);
      await new Promise((r) => setTimeout(r, 150));
      soltar();
      expect([await a, await b]).toEqual([1, 0]);
    } finally {
      await otra.end();
    }
    const [f] = await sql`SELECT count(*)::int AS vigentes FROM user_mfa_codigos_respaldo WHERE user_id = ${u} AND usado_en IS NULL`;
    expect(f!.vigentes).toBe(0);
  });
});
