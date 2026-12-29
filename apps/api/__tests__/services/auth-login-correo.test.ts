/**
 * Bug #15273 — el campo `username` del login admite también el correo.
 *
 * El lockout es el REAL (en memoria): lo que se prueba es que usuario y correo suman al mismo contador. El contador
 * es global al archivo, así que cada caso usa identificadores propios.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { PgDialect } from 'drizzle-orm/pg-core';

const selectMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: vi.fn(), update: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));

const argonVerifyMock = vi.fn();
vi.mock('argon2', () => ({ default: { verify: argonVerifyMock }, verify: argonVerifyMock }));

const auditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));

vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null,
  closeRedis: vi.fn().mockResolvedValue(undefined),
  redisHealthy: vi.fn().mockResolvedValue(false),
}));

vi.mock('../../src/modules/auth/mfa/mfa.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/modules/auth/mfa/mfa.service.js')>();
  return { ...actual, resumenMfa: async () => ({ estado: 'inactivo', exigido: false }) };
});

// La emisión de la sesión ya la cubren `auth.routes.test.ts`; aquí basta saber para qué cuenta se emitió.
vi.mock('../../src/modules/auth/auth-sesion.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/modules/auth/auth-sesion.service.js')>();
  return {
    ...actual,
    compuertasDeAcceso: async () => null,
    emitirSesion: async (_req: unknown, user: { id: number }) => ({ estado: 'sesion', id: user.id }),
  };
});

const { default: router } = await import('../../src/modules/auth/auth.routes.js');
const { checkLockout } = await import('../../src/modules/auth/loginLockout.js');

const app = express();
app.use(express.json());
app.use('/api/auth', router);
const login = (username: string, password = 'p') => request(app).post('/api/auth/login').send({ username, password });

interface Cuenta { id: number; username: string; email: string | null; active?: boolean }

/** Cuentas que «hay en la base»; el mock responde según la condición que arma el servicio. */
let cuentas: Cuenta[] = [];
const condiciones: { sql: string; params: unknown[] }[] = [];

beforeEach(() => {
  cuentas = [];
  condiciones.length = 0;
  auditMock.mockClear();
  argonVerifyMock.mockReset().mockImplementation(async (_h: string, pwd: string) => pwd === 'buena');
  selectMock.mockReset().mockImplementation(() => {
    let filas: unknown[] = [];
    const consulta = {
      from: () => consulta,
      leftJoin: () => consulta,
      where: (cond: never) => {
        const q = new PgDialect().sqlToQuery(cond);
        condiciones.push(q);
        const buscado = String(q.params[0]).toLowerCase();
        const porCorreo = q.sql.includes('"users"."email"');
        filas = cuentas
          .filter((c) => (porCorreo
            ? c.email?.toLowerCase() === buscado && c.active !== false
            : c.username.toLowerCase() === buscado))
          .map((c) => ({ passwordHash: 'h', active: true, role: 'admin', name: 'X', deletedAt: null, ...c }));
        return consulta;
      },
      limit: (n: number) => Promise.resolve(filas.slice(0, n)),
    };
    return consulta;
  });
});

const GENERICO = { error: 'Credenciales inválidas' };
/** Mismos parámetros que `argon2.hash` por defecto: si difieren, el tiempo vuelve a delatar. */
const HASH_REAL = /^\$argon2id\$v=19\$m=65536,t=3,p=4\$/;

describe('POST /api/auth/login — usuario o correo (Bug #15273)', () => {
  it('entra con el correo, sin distinguir mayúsculas ni espacios sobrantes; solo entre cuentas habilitadas', async () => {
    cuentas = [{ id: 1, username: 'ana_1', email: 'Ana.Uno@flit.test' }];
    const r = await login('  ana.uno@FLIT.test ', 'buena');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ estado: 'sesion', id: 1 });
    expect(condiciones).toHaveLength(1);
    expect(condiciones[0].sql).toContain('lower("users"."email") = lower($1)');
    expect(condiciones[0].sql).toContain('"users"."active" = $2');
    expect(condiciones[0].sql).toContain('"users"."deleted_at" is null');
    expect(condiciones[0].params).toEqual(['ana.uno@FLIT.test', true]);
  });

  it('correo de dos cuentas habilitadas → 401 genérico sin verificar contraseña', async () => {
    cuentas = [
      { id: 2, username: 'dup_a', email: 'dup@flit.test' },
      { id: 3, username: 'dup_b', email: 'DUP@flit.test' },
    ];
    const r = await login('dup@flit.test', 'buena');
    expect(r.status).toBe(401);
    expect(r.body).toEqual(GENERICO);
    // Se verifica contra el hash ficticio, nunca contra el de una de las dos cuentas.
    expect(argonVerifyMock).toHaveBeenCalledTimes(1);
    expect(argonVerifyMock.mock.calls[0][0]).toMatch(HASH_REAL);
  });

  it.each([
    ['usuario inexistente', 'fantasma_1', []],
    ['correo inexistente', 'fantasma@flit.test', []],
    ['cuenta inactiva', 'apagada_1', [{ id: 11, username: 'apagada_1', email: null, active: false }]],
  ])('sin cuenta habilitada (%s) argon2 también se verifica y responde el mismo 401', async (_caso, identificador, filas) => {
    cuentas = filas;
    const r = await login(identificador, 'buena');
    expect(r.status).toBe(401);
    expect(r.body).toEqual(GENERICO);
    expect(argonVerifyMock).toHaveBeenCalledTimes(1);
    expect(argonVerifyMock).toHaveBeenCalledWith(expect.stringMatching(HASH_REAL), 'buena');
  });

  it('identificador de más de 150 caracteres → 400 sin consultar', async () => {
    expect((await login('a'.repeat(151))).status).toBe(400);
    expect(selectMock).not.toHaveBeenCalled();
  });

  it('una cuenta inactiva no vuelve ambiguo el correo', async () => {
    cuentas = [
      { id: 4, username: 'viva', email: 'compartido@flit.test' },
      { id: 5, username: 'vieja', email: 'compartido@flit.test', active: false },
    ];
    expect((await login('compartido@flit.test', 'buena')).body).toEqual({ estado: 'sesion', id: 4 });
  });

  it('cuenta histórica con «@» en el username sigue entrando', async () => {
    cuentas = [{ id: 6, username: 'hist@flit', email: 'otro.correo@flit.test' }];
    expect((await login('hist@flit', 'buena')).body).toEqual({ estado: 'sesion', id: 6 });
  });

  it('usuario sin correo entra con su usuario (al desafío de correo, como hoy), con una sola consulta', async () => {
    cuentas = [{ id: 7, username: 'SinCorreo', email: null }];
    expect((await login('sincorreo', 'buena')).body).toMatchObject({ estado: 'desafio', pendiente: ['correo'] });
    expect(condiciones).toHaveLength(1);
  });

  it('fallos por usuario y por correo suman al mismo contador: 5 en total', async () => {
    cuentas = [{ id: 8, username: 'Mixto_1', email: 'mixto@flit.test' }];
    for (const identificador of ['mixto_1', 'mixto@flit.test', 'MIXTO_1', 'Mixto@flit.test', 'mixto_1']) {
      expect((await login(identificador, 'mala')).body).toEqual(GENERICO);
    }
    expect((await login('mixto_1', 'buena')).status).toBe(429);
    expect((await login('mixto@flit.test', 'buena')).status).toBe(429);
  });

  it('el acierto por correo limpia el contador de la cuenta', async () => {
    cuentas = [{ id: 9, username: 'limpia_1', email: 'limpia@flit.test' }];
    for (let i = 0; i < 4; i++) await login('limpia_1', 'mala');
    expect((await login('limpia@flit.test', 'buena')).status).toBe(200);
    for (let i = 0; i < 4; i++) await login('limpia_1', 'mala');
    expect((await checkLockout('limpia_1')).locked).toBe(false);
  });

  it('correo sin cuenta: bloquea igual que uno existente, y los espacios no abren otro contador', async () => {
    for (let i = 0; i < 5; i++) expect((await login(i % 2 ? ' nadie@flit.test ' : 'nadie@flit.test')).body).toEqual(GENERICO);
    expect((await login('nadie@flit.test ')).status).toBe(429);
  });

  it('la auditoría del fallo no lleva el correo completo', async () => {
    cuentas = [{ id: 10, username: 'audit_1', email: 'persona.auditada@flit.test' }];
    await login('persona.auditada@flit.test', 'mala');
    await login('otra.persona@flit.test', 'mala');
    const rastro = JSON.stringify(auditMock.mock.calls.map((c) => c[1]));
    expect(rastro).not.toContain('persona.auditada');
    expect(rastro).not.toContain('otra.persona');
    expect(rastro).not.toContain('@flit.test');
  });
});
