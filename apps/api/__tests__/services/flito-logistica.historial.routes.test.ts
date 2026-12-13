// Épica #15021, bloque 5 (delta §5.2) — `POST /api/flito/logistica/historial/buscar` por HTTP. En el F0 cubre lo que NO
// depende del servicio (que responde 501 hasta la tanda 2): guardas por enlace y por función ([P-B5-5]: la compañía
// recibe 403 sin que se mire el cuerpo; la función es `logistica.consola.ver`, y el mensajero, que solo tiene
// `logistica.documento.ver` por `accion.mi_ruta.ver`, recibe 403), Zod con 400 `PLACA_INVALIDA` sin eco y la normalización del servidor
// ([P-B5-2]), el limitador de 10 por minuto por usuario (429 en el 11.º intento), `Cache-Control: no-store` en todas
// las respuestas y que ningún log lleve la placa. El servicio real y su fila en `pii_access_log` llegan en la tanda 2.
//
// Doble de BD mínimo: la única lectura es la de `users` (sesión y alcance del proveedor). Datos sintéticos: placas «ZQ…».
import 'express-async-errors';
import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { conAlcance } from '../helpers/frontera.js';
import { testToken } from '../helpers/auth.js';

const h = vi.hoisted(() => {
  type Fn = (...a: unknown[]) => unknown;
  const nombre = (t: unknown) => (t as Record<symbol, string>)[Symbol.for('drizzle:Name')];
  const proveedor = '15021000-0000-4000-8000-0000000000b5';
  /** Cadena thenable de drizzle. */
  const cadena = (valor: Promise<unknown>) => {
    const c: Record<string, unknown> = {};
    for (const m of ['from', 'leftJoin', 'innerJoin', 'where', 'limit', 'offset', 'orderBy', 'groupBy']) c[m] = () => c;
    c.then = (ok: Fn, ko: Fn) => valor.then(ok, ko);
    c.catch = (ko: Fn) => valor.catch(ko);
    c.finally = (f: () => void) => valor.finally(f);
    return c;
  };
  const tablas: string[] = [];
  const select = vi.fn(() => ({
    from: (tabla: unknown) => {
      const t = nombre(tabla);
      tablas.push(t);
      // `users`: la sesión (authMiddleware) y el alcance del proveedor (alcanceDeUsuario).
      return cadena(Promise.resolve(t === 'users' ? [{ s: null, deletedAt: null, c: null, p: proveedor }] : []));
    },
  }));
  const log: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const nivel of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) log[nivel] = vi.fn();
  log.child = vi.fn(() => log);
  return { proveedor, tablas, select, log, piiMock: vi.fn(), auditMock: vi.fn() };
});

vi.mock('../../src/db/client.js', () => ({
  db: { select: h.select, insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn(),
}));
// Sin Redis: el limitador usa su almacén en memoria (y ioredis no deja rechazos sin manejar).
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/shared/logger.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()), logger: h.log, loggerFor: () => h.log,
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: h.auditMock }));
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: h.piiMock }));
vi.mock('../../src/shared/historial/permisos-intentos-denegados.js', () => ({
  registrarIntentoDenegado: vi.fn().mockResolvedValue(undefined), ventanaActual: () => new Date(), VENTANA_DEDUP_MS: 3_600_000,
}));

const { default: historialRoutes } = await import('../../src/modules/flito-logistica/flito-logistica-historial.routes.js');
const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');

const BASE = '/api/flito/logistica/historial';
/** La guarda de la búsqueda: la de la consola, no la del documento (decisión del equipo sobre el hallazgo de B5L). */
const CONSOLA = 'logistica.consola.ver';
/** La acción del mensajero: su ruta (`logistica.ruta.ver`) y, de `apoyo`, `logistica.documento.ver`. Sin la consola. */
const MI_RUTA = 'accion.mi_ruta.ver';
const PLACA_INVALIDA = { error: 'Placa inválida', codigo: 'PLACA_INVALIDA' };
/** Todas las placas que este archivo envía: ninguna puede aparecer en un log. */
const ENVIADAS = ['ZQX12', 'ZQX123', 'ZQX12D', 'zqx-12d', ' zq x123 ', 'ZQ1', 'ZQX1', 'ZQX12345', 'ZQ#123', 'ZQX 12 3 4 5 6 7 8 9 0 1'];

const app = express();
app.use(express.json());
app.use(BASE, conAlcance('logistica', historialRoutes));
app.use(errorHandler);

/** Un `sub` por caso: el limitador cuenta por usuario y su almacén en memoria vive todo el archivo. */
type Quien = { role: string; sub: number; tipoEnlace?: string; flitoProveedorId?: string; funciones?: string[] };
const ADMIN = (sub: number): Quien => ({ role: 'admin', sub, funciones: [CONSOLA] });
const PROVEEDOR: Quien = { role: 'proveedor_x', sub: 77, tipoEnlace: 'proveedor', flitoProveedorId: h.proveedor, funciones: [CONSOLA] };
const COMPANIA: Quien = { role: 'cliente', sub: 88, tipoEnlace: 'compania', funciones: [CONSOLA] };
// Un rol sin ninguna función (el auditor SÍ tiene `logistica.consola.ver`: lectura transversal).
const SIN_FUNCION: Quien = { role: 'sin_funciones_x', sub: 2 };
// El mensajero interno de FLITO (sin enlace) y el de un proveedor: tienen el documento por `apoyo`, no la consola.
const MENSAJERO_FLITO: Quien = { role: 'mensajero', sub: 31, funciones: [MI_RUTA] };
const MENSAJERO_PROVEEDOR: Quien = {
  role: 'mensajero_proveedor_x', sub: 32, tipoEnlace: 'proveedor', flitoProveedorId: h.proveedor, funciones: [MI_RUTA],
};

async function buscar(quien: Quien, cuerpo: unknown) {
  return request(app).post(`${BASE}/buscar`).set('Authorization', `Bearer ${await testToken(quien as never)}`).send(cuerpo as object);
}

describe('Épica #15021, bloque 5 — historial por placa: guardas', () => {
  it('[P-B5-5] el enlace de compañía recibe 403 sin que se mire el cuerpo (placa válida, inválida o ausente)', async () => {
    for (const cuerpo of [{ placa: 'ZQX123' }, { placa: 'ZQ#123' }, {}]) {
      const r = await buscar(COMPANIA, cuerpo);
      expect(r.status).toBe(403);
      expect(r.body.codigo).not.toBe('PLACA_INVALIDA');
      expect(r.headers['cache-control']).toBe('no-store');
    }
  });

  it('sin `logistica.consola.ver` → 403; Operaciones y el proveedor con la función pasan las guardas (501 del stub)', async () => {
    const sin = await buscar(SIN_FUNCION, { placa: 'ZQX123' });
    expect(sin.status).toBe(403);
    expect(sin.headers['cache-control']).toBe('no-store');
    for (const quien of [ADMIN(21), PROVEEDOR]) {
      const r = await buscar(quien, { placa: 'ZQX123' });
      expect(r.status).toBe(501);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(JSON.stringify(r.body)).not.toContain('ZQX123');
    }
    expect(h.piiMock).not.toHaveBeenCalled(); // sin búsqueda (stub), no hay lectura que registrar
  });

  it('el mensajero, con `logistica.documento.ver` (de `accion.mi_ruta.ver`) pero sin la consola, recibe 403: el de FLITO (sin enlace) y el de un proveedor', async () => {
    for (const quien of [MENSAJERO_FLITO, MENSAJERO_PROVEEDOR]) {
      const r = await buscar(quien, { placa: 'ZQX123' });
      expect([quien.role, r.status]).toEqual([quien.role, 403]);
      expect(r.body.codigo).not.toBe('PLACA_INVALIDA');
      expect(JSON.stringify(r.body)).not.toContain('ZQX123');
      expect(r.headers['cache-control']).toBe('no-store');
    }
    // Control: el 403 es por la consola. El mismo mensajero de FLITO, con la consola concedida, pasa las guardas.
    const conConsola: Quien = { ...MENSAJERO_FLITO, sub: 33, funciones: [MI_RUTA, CONSOLA] };
    expect((await buscar(conConsola, { placa: 'ZQX123' })).status).toBe(501);
    expect(h.piiMock).not.toHaveBeenCalled();
  });

  it('sin sesión → 401', async () => {
    expect((await request(app).post(`${BASE}/buscar`).send({ placa: 'ZQX123' })).status).toBe(401);
  });
});

describe('Épica #15021, bloque 5 — historial por placa: validación [P-B5-2]', () => {
  it('400 `PLACA_INVALIDA` sin eco: vacía, menos de 5, más de 7, con signos, de otro tipo, campo de más o más de 20', async () => {
    const casos: unknown[] = [
      { placa: '' }, { placa: 'ZQX1' }, { placa: 'ZQX12345' }, { placa: 'ZQ#123' }, { placa: 12345 },
      { placa: 'ZQX123', extra: 1 }, { placa: 'ZQX 12 3 4 5 6 7 8 9 0 1' }, {},
    ];
    for (const cuerpo of casos) {
      const r = await buscar(ADMIN(22), cuerpo);
      expect([JSON.stringify(cuerpo), r.status, r.body]).toEqual([JSON.stringify(cuerpo), 400, PLACA_INVALIDA]);
      expect(r.headers['cache-control']).toBe('no-store');
    }
  });

  it('el servidor normaliza antes de validar: minúsculas, espacios y guion pasan; moto y especiales también (501 del stub)', async () => {
    for (const placa of ['zqx-12d', ' zq x123 ', 'ZQX12', 'ZQX12D']) {
      const r = await buscar(ADMIN(23), { placa });
      expect([placa, r.status]).toEqual([placa, 501]);
    }
  });
});

describe('Épica #15021, bloque 5 — historial por placa: limitador [P-B5-2]', () => {
  it('10 búsquedas por minuto por usuario: el 11.º intento → 429 con `{ error }`; otro usuario no comparte la cuenta', async () => {
    for (let i = 1; i <= 10; i++) {
      const r = await buscar(ADMIN(24), { placa: 'ZQX123' });
      expect([i, r.status]).toEqual([i, 501]);
    }
    const once = await buscar(ADMIN(24), { placa: 'ZQX123' });
    expect(once.status).toBe(429);
    expect(typeof once.body.error).toBe('string');
    expect(JSON.stringify(once.body)).not.toContain('ZQX123');
    expect(once.headers['cache-control']).toBe('no-store');
    expect((await buscar(ADMIN(25), { placa: 'ZQX123' })).status).toBe(501);
  });
});

describe('Épica #15021, bloque 5 — historial por placa: ninguna placa en logs', () => {
  it('después de todos los casos de este archivo (400, 403, 429 y 501), ningún log ni auditoría lleva una placa enviada', () => {
    const escrito = JSON.stringify([
      ...Object.values(h.log).flatMap((f) => f.mock.calls),
      h.auditMock.mock.calls, h.piiMock.mock.calls,
    ]);
    for (const placa of ENVIADAS) {
      expect(escrito).not.toContain(placa);
      expect(escrito.toUpperCase()).not.toContain(placa.toUpperCase().replace(/[\s-]/g, ''));
    }
  });
});
