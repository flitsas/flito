import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { SignJWT } from 'jose';
import { operacionesDePartida, registrarUsuarioDePrueba } from '../helpers/auth.js';
import { chain } from '../helpers/db.js';

const selectMock = vi.fn();
const updateMock = vi.fn();
const insertMock = vi.fn();
const deleteMock = vi.fn();
const executeMock = vi.fn();
const transactionMock = vi.fn();

/**
 * El objeto `db` se declara aparte porque `db.transaction` ejecuta el callback contra ESTE MISMO
 * doble: desde la HU #12053 `PATCH /api/users/:id` delega en `actualizarUsuario`, que abre una
 * transacción y hace DENTRO el `SELECT` de `flito_gestor_organismos` y el `UPDATE` de `users`.
 *
 * Aquí había un `transaction: vi.fn()` pelado, que no ejecuta el callback y resuelve `undefined`:
 * el handler leía `r.estado` sobre `undefined`, el `errorHandler` lo servía como 500 y el
 * `updateMock` que estos tests preparan no llegaba a llamarse nunca. Lo que no sabía de la
 * transacción era el doble, no la ruta — la transacción es el AC4 de esa HU (el `UPDATE` de `users`
 * y el `DELETE`/`INSERT` de la tabla puente confirman o revierten juntos).
 */
const dbMock = {
  select: selectMock,
  update: updateMock,
  insert: insertMock,
  delete: deleteMock,
  execute: executeMock,
  transaction: transactionMock,
};

vi.mock('../../src/db/client.js', () => ({
  db: dbMock,
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('express-rate-limit', () => ({ default: () => (_req: any, _res: any, next: any) => next() }));

let app: any;
const originalSkip = process.env.AUTH_SKIP_SESSION_INVAL_CHECK;

beforeEach(async () => {
  selectMock.mockReset(); updateMock.mockReset(); insertMock.mockReset(); executeMock.mockReset();
  deleteMock.mockReset().mockImplementation(() => chain([]));
  // El `tx` es el mismo doble: así lo que pasa dentro de la transacción sigue viéndose en
  // `selectMock`/`updateMock`, que es sobre lo que estos tests afirman.
  transactionMock.mockReset().mockImplementation(async (cb: (tx: unknown) => unknown) => cb(dbMock));
  executeMock.mockResolvedValue([{ '?column?': 1 }]);
  // Activar check explícitamente en este archivo de tests (la suite global lo desactiva).
  process.env.AUTH_SKIP_SESSION_INVAL_CHECK = '';
  // HU #12082: la frontera del canal y `exigirFuncion`/`requirePage` resuelven permisos por `sub`. Este
  // archivo firma sus tokens a mano (necesita gobernar el `iat`), así que registra al usuario 6 en el
  // double del helper para que el resolutor no consuma `selectMock`, que es sobre lo que se afirma.
  // HU #12083: `PATCH /users/:id` y `POST /:id/invalidate-sessions` exigen `usuarios.*`; el usuario 6
  // recibe las operaciones de partida de `admin` (la foto), como haría `testToken`.
  await registrarUsuarioDePrueba(6, { rol: 'admin', tipoEnlace: 'ninguno', funcionesDelRol: operacionesDePartida('admin'), excepciones: [] });
  const { createApp } = await import('../../src/app.js');
  app = createApp();
});

import { afterAll } from 'vitest';
afterAll(() => {
  if (originalSkip !== undefined) process.env.AUTH_SKIP_SESSION_INVAL_CHECK = originalSkip;
});

const secret = () => new TextEncoder().encode(process.env.JWT_SECRET);

async function tokenWithIat(iatSeconds: number, role = 'admin'): Promise<string> {
  return await new SignJWT({ username: 'edison', role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('6')
    .setIssuedAt(iatSeconds)
    .setExpirationTime('24h')
    .sign(secret());
}

describe('Auth · invalidación automática de sesiones JWT', () => {
  it('JWT con iat anterior a session_invalidated_at → 401', async () => {
    const invalDate = new Date('2026-05-07T20:00:00Z');
    // El primer select del middleware busca session_invalidated_at del user
    selectMock.mockReturnValueOnce(chain([{ s: invalDate }]));

    const tokenIat = Math.floor(new Date('2026-05-07T19:00:00Z').getTime() / 1000); // 1h antes
    const tok = await tokenWithIat(tokenIat);
    const r = await request(app).get('/api/users').set('Authorization', `Bearer ${tok}`);
    expect(r.status).toBe(401);
    expect(r.body.error).toMatch(/Sesi[óo]n invalidada/i);
  });

  it('JWT con iat posterior → pasa el check de invalidación (no 401 por esa causa)', async () => {
    const invalDate = new Date('2026-05-07T20:00:00Z');
    selectMock.mockReturnValueOnce(chain([{ s: invalDate }]));
    // Después del middleware, el handler GET /users hace su propio select
    selectMock.mockReturnValueOnce(chain([])); // lista vacía de users

    const tokenIat = Math.floor(new Date('2026-05-07T21:00:00Z').getTime() / 1000); // 1h después
    const tok = await tokenWithIat(tokenIat);
    const r = await request(app).get('/api/users').set('Authorization', `Bearer ${tok}`);
    expect(r.status).not.toBe(401);
  });

  it('JWT sin iat (token viejo) y user con marca de invalidación → 401', async () => {
    const invalDate = new Date('2026-05-07T20:00:00Z');
    selectMock.mockReturnValueOnce(chain([{ s: invalDate }]));

    // Token sin setIssuedAt — payload.iat undefined → middleware usa 0
    const tok = await new SignJWT({ username: 'edison', role: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('6')
      .setExpirationTime('24h')
      .sign(secret());
    const r = await request(app).get('/api/users').set('Authorization', `Bearer ${tok}`);
    expect(r.status).toBe(401);
  });

  it('user sin session_invalidated_at (null) → JWT pasa siempre', async () => {
    selectMock.mockReturnValueOnce(chain([{ s: null }]));
    selectMock.mockReturnValueOnce(chain([])); // handler GET

    const tok = await tokenWithIat(Math.floor(Date.now() / 1000));
    const r = await request(app).get('/api/users').set('Authorization', `Bearer ${tok}`);
    expect(r.status).not.toBe(401);
  });
});

describe('PATCH /users/:id invalida sesiones cuando cambia role/allowedPages', () => {
  it('cambiar role → updates incluye sessionInvalidatedAt', async () => {
    // Épica #14706 (D8): con la puerta de sesión ya en caché (pruebas previas del archivo) esta fila la lee el handler
    // como `before`; lleva correo para que el PATCH no se rechace por «usuario sin correo».
    selectMock.mockReturnValueOnce(chain([{ s: null, email: 'edison@flit.test' }]));        // middleware
    selectMock.mockReturnValueOnce(chain([{ id: 6, role: 'lider_pesv', email: 'edison@flit.test' }])); // before (Épica #14706, D8: con correo)
    selectMock.mockReturnValueOnce(chain([{ id: 6 }])); // HU #12084: lock de la población administradora (FOR UPDATE), primero en la tx
    selectMock.mockReturnValueOnce(chain([{ id: 6, role: 'lider_pesv', allowedPages: [] }])); // antes, dentro de la tx con FOR UPDATE (HU #12171)
    selectMock.mockReturnValueOnce(chain([])); // organismos del usuario, dentro de la tx (HU #12053)
    selectMock.mockReturnValueOnce(chain([])); // funciones del usuario, dentro de la tx (HU #12087)
    // HU #12084 / #13424: la cuenta del invariante tras el UPDATE — `todas` = quien reúne las cuatro
    // funciones de administración (decide), `f0..f3` = una por función (solo nombran la del 409).
    selectMock.mockReturnValueOnce(chain([{ todas: 1, f0: 1, f1: 1, f2: 1, f3: 1 }]));
    // HU #12171: el cambio de rol deja su fila en permisos_auditoria dentro de la misma transacción.
    insertMock.mockImplementation(() => chain([]));
    let capturedSet: any = null;
    updateMock.mockImplementationOnce(() => ({
      set: (s: any) => { capturedSet = s; return { where: () => ({ returning: () => Promise.resolve([{ id: 6, name: 'Edison', role: 'admin' }]) }) }; },
    }));

    const tok = await tokenWithIat(Math.floor(Date.now() / 1000));
    const r = await request(app).patch('/api/users/6').set('Authorization', `Bearer ${tok}`)
      .send({ role: 'admin' });
    expect(r.status).toBe(200);
    expect(capturedSet?.role).toBe('admin');
    expect(capturedSet?.sessionInvalidatedAt).toBeInstanceOf(Date);
  });

  it('cambiar solo nombre → NO bumpea sessionInvalidatedAt', async () => {
    selectMock.mockReturnValueOnce(chain([{ s: null, email: 'edison@flit.test' }])); // ver la nota de la prueba anterior
    selectMock.mockReturnValueOnce(chain([{ id: 6, role: 'admin', email: 'edison@flit.test' }])); // Épica #14706 (D8): con correo
    selectMock.mockReturnValueOnce(chain([{ id: 6, role: 'admin', allowedPages: [] }])); // antes, dentro de la tx con FOR UPDATE (HU #12171)
    selectMock.mockReturnValueOnce(chain([])); // organismos del usuario, dentro de la tx (HU #12053)
    selectMock.mockReturnValueOnce(chain([])); // funciones del usuario, dentro de la tx (HU #12087)
    let capturedSet: any = null;
    updateMock.mockImplementationOnce(() => ({
      set: (s: any) => { capturedSet = s; return { where: () => ({ returning: () => Promise.resolve([{ id: 6, name: 'Edison Nuevo', role: 'admin' }]) }) }; },
    }));

    const tok = await tokenWithIat(Math.floor(Date.now() / 1000));
    const r = await request(app).patch('/api/users/6').set('Authorization', `Bearer ${tok}`)
      .send({ name: 'Edison Nuevo' });
    expect(r.status).toBe(200);
    expect(capturedSet?.sessionInvalidatedAt).toBeUndefined();
  });

  it('POST /:id/invalidate-sessions setea marca + 200', async () => {
    selectMock.mockReturnValueOnce(chain([{ s: null }]));
    let capturedSet: any = null;
    updateMock.mockImplementationOnce(() => ({
      set: (s: any) => { capturedSet = s; return { where: () => ({ returning: () => Promise.resolve([{ id: 6, username: 'edison' }]) }) }; },
    }));

    const tok = await tokenWithIat(Math.floor(Date.now() / 1000));
    const r = await request(app).post('/api/users/6/invalidate-sessions').set('Authorization', `Bearer ${tok}`);
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(capturedSet?.sessionInvalidatedAt).toBeInstanceOf(Date);
  });
});
