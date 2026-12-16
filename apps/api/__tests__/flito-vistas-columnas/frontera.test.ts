// Bug del 2026-12-14 (PDN) — vistas de columnas para quien entra al módulo, también con enlace.
//
// Un proveedor de SOAT veía la cola (`GET /api/flito/soat` 200) y recibía 403 «Sin permisos» en
// `GET /api/flito/vistas-columnas/flito-soat`: el montaje no declaraba módulo y `guardiaFrontera` lo cerraba a todo
// enlace antes de `exigirFuncion`. Ahora la frontera es POR TABLA (`moduloFrontera` del catálogo, aplicada por
// `vistasColumnasConFrontera`): la misma del módulo que pinta la tabla. Las de lotes no declaran módulo y siguen
// cerradas a todo enlace; compartidas y predeterminada general siguen siendo de quien administra, y nunca de un enlace.
//
// App REAL (`createApp()`), `authMiddleware` y `exigirFuncion` reales con permisos sembrados; se doblan la base y el
// servicio de vistas (sus reglas las prueba `servicio.pg.test.ts`). Aquí se prueba quién llega a la ruta.
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { chain } from '../helpers/db.js';
import { registrarUsuarioDePrueba, testToken } from '../helpers/auth.js';

const servicio = vi.hoisted(() => ({
  listarVistas: vi.fn(),
  crearVista: vi.fn(),
  actualizarVista: vi.fn(),
  borrarVista: vi.fn(),
  fijarPredeterminadaPersonal: vi.fn(),
  fijarPredeterminadaGeneral: vi.fn(),
}));

vi.mock('../../src/db/client.js', () => {
  const vacio = () => chain([]);
  return {
    db: {
      select: vi.fn(vacio), selectDistinct: vi.fn(vacio), insert: vi.fn(vacio), update: vi.fn(vacio),
      delete: vi.fn(vacio), execute: vi.fn().mockResolvedValue([]), transaction: vi.fn(),
    },
    getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
  };
});
vi.mock('../../src/shared/middleware/rateLimiter.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/shared/middleware/rateLimiter.js')>();
  const pasa = (_req: unknown, _res: unknown, next: () => void) => next();
  return { ...actual, apiLimiter: pasa, authLimiter: pasa, qrPublicLimiter: pasa };
});
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/modules/flito-vistas-columnas/flito-vistas-columnas.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/modules/flito-vistas-columnas/flito-vistas-columnas.service.js')>();
  return { ...actual, ...servicio };
});

const BASE = '/api/flito/vistas-columnas';
const ADMINISTRAR = 'tramites.vistas_columnas.administrar';
const VER_COLAS = ['soat.cola.ver', 'tramites.cola.ver', 'impuestos.cola.ver', 'tramites.lotes.ver'];
const SIN_PERMISOS = { error: 'Sin permisos' };
const VISTA_PERSONAL = { nombre: 'Mi vista', alcance: 'personal', columnas: ['vehiculo', 'concesion'] };

type Enlace = 'proveedor' | 'compania' | 'ninguno';
let siguienteSub = 91_000;

/** Usuario con el enlace y las funciones dados; `servicios` solo aplica al proveedor. */
async function usuario(enlace: Enlace, funciones: string[], servicios?: string[]): Promise<string> {
  const sub = siguienteSub++;
  const role = enlace === 'proveedor' ? 'proveedor' : enlace === 'compania' ? 'cliente' : 'auditor';
  // El token primero: `testToken()` registra al usuario con su rol de fábrica, y este registro lo sustituye.
  const token = await testToken({ sub, role: role as never });
  await registrarUsuarioDePrueba(sub, {
    rol: `${role}_vistas`, tipoEnlace: enlace, funcionesDelRol: funciones, excepciones: [],
    ...(servicios ? { proveedor: { id: '00000000-0000-4000-8000-0000000000f2', activo: true, servicios } } : {}),
  });
  return `Bearer ${token}`;
}

let app: ReturnType<typeof import('../../src/app.js').createApp>;

beforeAll(async () => {
  const { createApp } = await import('../../src/app.js');
  app = createApp();
}, 60_000);

beforeEach(() => {
  vi.clearAllMocks();
  servicio.listarVistas.mockResolvedValue({ columnas: [], vistas: [] });
  servicio.crearVista.mockResolvedValue({ id: 7, version: 1 });
  servicio.fijarPredeterminadaPersonal.mockResolvedValue(undefined);
  servicio.fijarPredeterminadaGeneral.mockResolvedValue(undefined);
});

describe('proveedor con servicio SOAT: entra a SOAT ⇒ tiene sus vistas de `flito-soat`', () => {
  it('GET de la tabla ⇒ 200 (antes 403 de la frontera)', async () => {
    const auth = await usuario('proveedor', VER_COLAS);
    const r = await request(app).get(`${BASE}/flito-soat`).set('Authorization', auth);
    expect(r.status).toBe(200);
    expect(servicio.listarVistas).toHaveBeenCalledTimes(1);
  });

  it('crea y usa su vista personal; no administra aunque tuviera la función', async () => {
    const auth = await usuario('proveedor', [...VER_COLAS, ADMINISTRAR]);
    const creada = await request(app).post(`${BASE}/flito-soat/vistas`).set('Authorization', auth).send(VISTA_PERSONAL);
    expect(creada.status).toBe(201);
    expect(servicio.crearVista.mock.calls[0]![1]).toMatchObject({ puedeAdministrar: false });

    const usar = await request(app).put(`${BASE}/flito-soat/predeterminada/personal`).set('Authorization', auth)
      .send({ vistaId: 7 });
    expect(usar.status).toBe(200);
    expect(servicio.fijarPredeterminadaPersonal).toHaveBeenCalledTimes(1);
  });

  it('proveedor SIN el servicio SOAT ⇒ 403 de la frontera, igual que en el módulo', async () => {
    const auth = await usuario('proveedor', VER_COLAS, ['logistica']);
    const r = await request(app).get(`${BASE}/flito-soat`).set('Authorization', auth);
    expect([r.status, r.body]).toEqual([403, SIN_PERMISOS]);
    expect(servicio.listarVistas).not.toHaveBeenCalled();
  });
});

describe('cada tabla con la frontera de SU módulo', () => {
  it('proveedor ⇒ `flito-tramites` 403 (trámites no se abre al proveedor)', async () => {
    const auth = await usuario('proveedor', VER_COLAS);
    const r = await request(app).get(`${BASE}/flito-tramites`).set('Authorization', auth);
    expect([r.status, r.body]).toEqual([403, SIN_PERMISOS]);
  });

  it('compañía ⇒ `flito-tramites`, `flito-soat` e `flito-impuestos` 200', async () => {
    const auth = await usuario('compania', VER_COLAS);
    for (const tabla of ['flito-tramites', 'flito-soat', 'flito-impuestos']) {
      const r = await request(app).get(`${BASE}/${tabla}`).set('Authorization', auth);
      expect(r.status, tabla).toBe(200);
    }
  });

  it.each(['compania', 'proveedor'] as const)('%s ⇒ las tres tablas de lotes 403 (cerradas a todo enlace)', async (enlace) => {
    const auth = await usuario(enlace, VER_COLAS);
    for (const tabla of ['flito-lotes', 'flito-lotes-pendientes', 'flito-entregas-listos']) {
      const r = await request(app).get(`${BASE}/${tabla}`).set('Authorization', auth);
      expect([r.status, r.body], tabla).toEqual([403, SIN_PERMISOS]);
    }
  });

  it('enlace + tabla desconocida ⇒ 403 de la frontera (no revela el catálogo con un 404)', async () => {
    const auth = await usuario('compania', VER_COLAS);
    const r = await request(app).get(`${BASE}/no-existe`).set('Authorization', auth);
    expect([r.status, r.body]).toEqual([403, SIN_PERMISOS]);
  });
});

describe('configuración global: solo sin enlace y con la función de administrar', () => {
  it('compañía CON la función ⇒ `PUT …/predeterminada/general` 403 y no llega al servicio', async () => {
    const auth = await usuario('compania', [...VER_COLAS, ADMINISTRAR]);
    const r = await request(app).put(`${BASE}/flito-tramites/predeterminada/general`).set('Authorization', auth)
      .send({ vistaId: 7 });
    expect([r.status, r.body]).toEqual([403, SIN_PERMISOS]);
    expect(servicio.fijarPredeterminadaGeneral).not.toHaveBeenCalled();
  });

  it('compañía CON la función ⇒ crea compartida con `puedeAdministrar: false` (el servicio la rechaza)', async () => {
    const auth = await usuario('compania', [...VER_COLAS, ADMINISTRAR]);
    await request(app).post(`${BASE}/flito-tramites/vistas`).set('Authorization', auth)
      .send({ ...VISTA_PERSONAL, alcance: 'compartida', columnas: ['fuente'] });
    expect(servicio.crearVista.mock.calls[0]![1]).toMatchObject({ puedeAdministrar: false });
  });
});

describe('sin enlace: sin cambios', () => {
  it('lotes 200, general 200 con la función, y administra', async () => {
    const auth = await usuario('ninguno', [...VER_COLAS, ADMINISTRAR]);
    expect((await request(app).get(`${BASE}/flito-lotes`).set('Authorization', auth)).status).toBe(200);
    const general = await request(app).put(`${BASE}/flito-tramites/predeterminada/general`).set('Authorization', auth)
      .send({ vistaId: 7 });
    expect(general.status).toBe(200);
    await request(app).post(`${BASE}/flito-soat/vistas`).set('Authorization', auth).send(VISTA_PERSONAL).expect(201);
    expect(servicio.crearVista.mock.calls[0]![1]).toMatchObject({ puedeAdministrar: true });
  });

  it('sin la función de administrar ⇒ la general sigue 403 por función (no por frontera)', async () => {
    const auth = await usuario('ninguno', VER_COLAS);
    const r = await request(app).put(`${BASE}/flito-tramites/predeterminada/general`).set('Authorization', auth)
      .send({ vistaId: 7 });
    expect(r.status).toBe(403);
    expect(r.body).not.toEqual(SIN_PERMISOS);
    expect(servicio.fijarPredeterminadaGeneral).not.toHaveBeenCalled();
  });

  it('tabla desconocida ⇒ 404 TABLA_NO_ENCONTRADA', async () => {
    const auth = await usuario('ninguno', VER_COLAS);
    const r = await request(app).get(`${BASE}/no-existe`).set('Authorization', auth);
    expect([r.status, r.body.codigo]).toEqual([404, 'TABLA_NO_ENCONTRADA']);
  });
});
