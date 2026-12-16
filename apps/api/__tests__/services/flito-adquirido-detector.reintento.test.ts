// Épica #14596, bloque 5 (diseño slim D5/D7) — `POST /api/flito/sync/detector-adquirido/reintento`.
//
// Frontera HTTP real (router de `flito-sync`, `exigirFuncion`, limitador, Zod) sobre el mock keyed por
// tabla. El candado y el recorrido se mockean: aquí se mide la regla de disponibilidad, el 409 con su
// código y el estado, la auditoría (solo en 200 y sin PII), el limitador (solo cuenta 2xx) y que el
// candado se libere siempre. Datos SINTÉTICOS: solo conteos.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { getTableName } from 'drizzle-orm';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { testToken, type TestRole } from '../helpers/auth.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({
  db: kdb.db,
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
const auditMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const lock = vi.hoisted(() => ({
  acquireLock: vi.fn().mockResolvedValue(true),
  releaseLock: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/shared/utils/lock.js', () => ({
  acquireLock: lock.acquireLock,
  releaseLock: lock.releaseLock,
  withLock: vi.fn(),
}));
const recorrer = vi.hoisted(() => vi.fn().mockResolvedValue({
  considerados: 6, verificados: 6, pendientes: 0, cambiaron: 0, adquiridos: 2, motivos: {},
}));
vi.mock('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.service.js', () => ({
  recorrerDetectorAdquirido: recorrer,
}));

const { ahoraEnBogota } = await import('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.cron.js');

const RUTA = '/api/flito/sync/detector-adquirido/reintento';
const TABLA = 'flito_adquirido_detector_interruptor';
const CORRIDAS = 'flito_soat_verificacion_corridas';
const HOY = ahoraEnBogota().dia;

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-sync/flito-sync.routes.js');
  app.use('/api/flito/sync', router);
  app.use((_e: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: 'interno' });
  });
  return app;
}

let siguienteSub = 7400;
const auth = async (role: TestRole = 'admin', funciones?: string[], sub = siguienteSub++) =>
  `Bearer ${await testToken({ sub, username: 'ops@flit.io', role, funciones })}`;

const INTERRUPTOR = { encendido: true, horaCorrida: '00:10:00', updatedAt: new Date('2026-10-01T14:00:00Z'), autorNombre: 'Usuaria Ejemplo' };

/**
 * El día simulado. Cada consulta a la tabla de corridas recibe `[base, ...extra]`: la primera fila sirve
 * de día máximo, de agregado y de fila del último intento; la lista entera son las filas del día.
 */
const dia = {
  base: {} as Record<string, unknown>,
  /** La fila `manual` que abre el POST (se añade cuando el servicio la inserta). */
  manualAbierta: null as Record<string, unknown> | null,
  inserta: null as Error | null,
};

function diaConPendientes(p: Record<string, unknown> = {}): void {
  dia.base = {
    dia: HOY, ultimoIntento: 1, verificados: 4, corridas: 1, intentosAutomaticos: 1,
    anclaAutomatica: new Date(Date.now() - 20 * 60_000).toISOString(),
    intento: 1, manual: false, estado: 'en_curso', total: 10, adquiridos: 1, fallidos: 6,
    iniciadaEn: new Date(Date.now() - 20 * 60_000), cerradaEn: new Date(Date.now() - 15 * 60_000),
    latidoEn: new Date(Date.now() - 15 * 60_000), falloInterno: false,
    ...p,
  };
}

const escritos: Array<{ tabla: string; values?: Record<string, unknown> }> = [];

beforeEach(() => {
  kdb.reset();
  auditMock.mockClear();
  lock.acquireLock.mockReset().mockResolvedValue(true);
  lock.releaseLock.mockReset().mockResolvedValue(undefined);
  recorrer.mockClear();
  escritos.length = 0;
  dia.manualAbierta = null;
  dia.inserta = null;
  diaConPendientes();
  kdb.when.select(TABLA, () => [INTERRUPTOR]);
  kdb.when.select(CORRIDAS, () => [dia.base, ...(dia.manualAbierta ? [dia.manualAbierta] : [])]);
  kdb.insert.mockImplementation((t: unknown) => {
    const reg: (typeof escritos)[number] = { tabla: getTableName(t as never) };
    escritos.push(reg);
    const c: Record<string, unknown> = {
      values: (v: Record<string, unknown>) => {
        reg.values = v;
        if (reg.tabla === CORRIDAS && v.manual === true && v.cerradaEn === null) {
          if (dia.inserta) throw dia.inserta;
          dia.manualAbierta = {
            ...v, total: 0, verificados: 0, adquiridos: 0, fallidos: 0, falloInterno: false,
          };
        }
        return c;
      },
      onConflictDoUpdate: () => c,
      then: (ok: (v: unknown) => unknown) => Promise.resolve([]).then(ok),
    };
    return c;
  });
});

const entradaManual = () => escritos.find((e) => e.tabla === CORRIDAS && e.values?.manual === true && e.values.cerradaEn === null);

describe('POST /detector-adquirido/reintento — 200', () => {
  it('abre una fila `manual` con la llave siguiente, responde el estado ya en ejecución y audita sin PII', async () => {
    const r = await request(await buildApp()).post(RUTA).set('Authorization', await auth()).send({});

    expect(r.status).toBe(200);
    expect(r.body.encendido).toBe(true);
    expect(r.body.ultimaCorrida).toMatchObject({
      dia: HOY, ejecutando: true, intentoEnEjecucion: { tipo: 'reintento_manual' }, reintentoManualDisponible: false,
      conteos: { sinRespuesta: 6 },
    });
    expect(entradaManual()!.values).toMatchObject({ dia: HOY, intento: 2, manual: true, falloInterno: false });
    expect(lock.acquireLock).toHaveBeenCalledWith('flito-soat-vigencia', 50 * 60_000);

    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(auditMock.mock.calls[0]![1]).toEqual({
      action: 'create', resource: 'flito_soat_verificacion_corridas', resourceId: `${HOY}#2`,
      detail: `Reintento manual del detector de adquirido (día ${HOY}, intento 2): 6 vehículos sin respuesta del RUNT.`,
    });
    const detalle = String((auditMock.mock.calls[0]![1] as { detail: string }).detail);
    for (const pii of ['Usuaria Ejemplo', 'ops@flit.io', '@']) expect(detalle).not.toContain(pii);

    // El recorrido corre en segundo plano y el candado se libera al terminar (RN-R3).
    await vi.waitFor(() => expect(lock.releaseLock).toHaveBeenCalledWith('flito-soat-vigencia'));
    expect(recorrer).toHaveBeenCalledWith({ dia: HOY, intento: 2 }, expect.objectContaining({ debeSeguir: expect.any(Function) }));
    const cierre = escritos.filter((e) => e.tabla === CORRIDAS).at(-1)!;
    // Cerró sin pendientes → completa; no tocó el ordinal de los automáticos.
    expect(cierre.values).toMatchObject({ intento: 2, estado: 'completa', fallidos: 0, adquiridos: 2, falloInterno: false });
  });
});

describe('POST /detector-adquirido/reintento — 409 con el código y el estado', () => {
  it.each([
    ['apagado', () => { kdb.when.select(TABLA, () => [{ ...INTERRUPTOR, encendido: false }]); }],
    ['ya_en_ejecucion', () => { diaConPendientes({ cerradaEn: null, latidoEn: new Date() }); }],
    ['sin_corrida_hoy', () => { diaConPendientes({ dia: '2020-01-02' }); }],
    ['fallo_interno', () => { diaConPendientes({ falloInterno: true }); }],
    ['sin_pendientes', () => { diaConPendientes({ estado: 'completa', fallidos: 0 }); }],
  ] as const)('%s → 409, sin candado, sin escribir y sin auditar', async (codigo, preparar) => {
    preparar();
    const r = await request(await buildApp()).post(RUTA).set('Authorization', await auth()).send({});

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: 'Reintento no disponible', codigo });
    expect(r.body.estado).toHaveProperty('ultimaCorrida');
    expect(r.body.estado).toHaveProperty('encendido');
    expect(lock.acquireLock).not.toHaveBeenCalled();
    expect(entradaManual()).toBeUndefined();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('el candado lo tiene el detector (cron u otro pod con un intento de hoy en ejecución) → 409 ya_en_ejecucion, sin liberar el candado ajeno', async () => {
    // Entre la primera lectura y el candado, otro proceso del detector abrió el intento de hoy.
    lock.acquireLock.mockImplementation(async () => { diaConPendientes({ cerradaEn: null, latidoEn: new Date() }); return false; });
    const r = await request(await buildApp()).post(RUTA).set('Authorization', await auth()).send({});

    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('ya_en_ejecucion');
    expect(lock.releaseLock).not.toHaveBeenCalled();
    expect(entradaManual()).toBeUndefined();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('bloque 6 (D3) — el candado lo tiene la verificación de vigencia (el detector no tiene intento en ejecución) → 409 runt_ocupado', async () => {
    lock.acquireLock.mockResolvedValue(false);
    const r = await request(await buildApp()).post(RUTA).set('Authorization', await auth()).send({});

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: 'Reintento no disponible', codigo: 'runt_ocupado' });
    expect(r.body.estado.ultimaCorrida.ejecutando).toBe(false);
    expect(lock.releaseLock).not.toHaveBeenCalled();
    expect(entradaManual()).toBeUndefined();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('carrera: dentro del candado el día ya no tiene pendientes → 409 sin_pendientes y el candado se libera', async () => {
    lock.acquireLock.mockImplementation(async () => { diaConPendientes({ estado: 'completa', fallidos: 0 }); return true; });
    const r = await request(await buildApp()).post(RUTA).set('Authorization', await auth()).send({});

    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('sin_pendientes');
    expect(lock.releaseLock).toHaveBeenCalledTimes(1);
    expect(entradaManual()).toBeUndefined();
  });
});

describe('POST /detector-adquirido/reintento — errores y guardas', () => {
  it('falla la escritura de entrada → 500 y el candado se libera antes de propagar; sin auditar', async () => {
    dia.inserta = new Error('base caída');
    const r = await request(await buildApp()).post(RUTA).set('Authorization', await auth()).send({});

    expect(r.status).toBe(500);
    expect(lock.releaseLock).toHaveBeenCalledTimes(1);
    expect(recorrer).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('body con cualquier clave (.strict) → 400 datos_invalidos, sin candado ni auditoría', async () => {
    const r = await request(await buildApp()).post(RUTA).set('Authorization', await auth()).send({ dia: '2026-01-01' });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ codigo: 'datos_invalidos' });
    expect(r.body.faltantes).toEqual(['Campo no admitido: dia.']);
    expect(lock.acquireLock).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('sin sesión → 401', async () => {
    const r = await request(await buildApp()).post(RUTA).send({});
    expect(r.status).toBe(401);
    expect(lock.acquireLock).not.toHaveBeenCalled();
  });

  it('ver las corridas (procesos_automaticos.corridas.ver) NO basta para reintentar → 403', async () => {
    const r = await request(await buildApp()).post(RUTA).set('Authorization', await auth('auditor', ['procesos_automaticos.corridas.ver'])).send({});
    expect(r.status).toBe(403);
    expect(lock.acquireLock).not.toHaveBeenCalled();
    expect(entradaManual()).toBeUndefined();
  });
});

describe('POST /detector-adquirido/reintento — limitador 4/h por usuario, solo 2xx', () => {
  it('dos 409 no gastan cupo; cuatro 200 sí; el quinto → 429 sin tocar el candado', async () => {
    const app = await buildApp();
    const token = await auth('admin', undefined, 99_001);

    kdb.when.select(TABLA, () => [{ ...INTERRUPTOR, encendido: false }]);
    for (let i = 0; i < 2; i++) {
      expect((await request(app).post(RUTA).set('Authorization', token).send({})).status).toBe(409);
    }
    kdb.when.select(TABLA, () => [INTERRUPTOR]);
    for (let i = 0; i < 4; i++) {
      dia.manualAbierta = null; // el anterior ya cerró
      expect((await request(app).post(RUTA).set('Authorization', token).send({})).status).toBe(200);
    }
    await vi.waitFor(() => expect(lock.releaseLock).toHaveBeenCalledTimes(4));
    dia.manualAbierta = null;
    lock.acquireLock.mockClear();

    const r = await request(app).post(RUTA).set('Authorization', token).send({});
    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({ codigo: 'demasiados-reintentos' });
    expect(lock.acquireLock).not.toHaveBeenCalled();

    // El cupo es POR USUARIO: otra persona sí puede.
    expect((await request(app).post(RUTA).set('Authorization', await auth()).send({})).status).toBe(200);
  });
});
