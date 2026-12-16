// Épica #14596, bloque 3 — interruptor del detector nocturno de adquirido. Frontera HTTP bajo
// `/api/flito/sync`: GET /detector-adquirido (`procesos_automaticos.corridas.ver` O `.configurar`),
// PUT /detector-adquirido/interruptor y PUT /detector-adquirido/hora (solo `.configurar`, audit siempre).
// Bloque 6 (D7): `sync.sync.ver_estado` ya NO da acceso. Calco de `flito-sync.interruptores.test.ts`.
// Datos SINTÉTICOS.
//
// El servicio del interruptor y la lectura de la última corrida corren de verdad sobre el mock keyed por
// tabla; la persistencia se lee de lo que el servicio pasó a `insert().values()` y `onConflictDoUpdate()`.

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
// El cron (de donde sale `leerEstadoDelDia`) importa el recorrido del detector; estas rutas no recorren nada.
vi.mock('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.service.js', () => ({
  recorrerDetectorAdquirido: vi.fn(),
}));

const BASE = '/api/flito/sync';
const TABLA = 'flito_adquirido_detector_interruptor';
const CORRIDAS = 'flito_soat_verificacion_corridas';
const RUTA_GET = `${BASE}/detector-adquirido`;
const RUTA_PUT = `${BASE}/detector-adquirido/interruptor`;
const RUTA_HORA = `${BASE}/detector-adquirido/hora`;

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-sync/flito-sync.routes.js');
  app.use(BASE, router);
  app.use((_e: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: 'interno' });
  });
  return app;
}

let siguienteSub = 1400;
const auth = async (role: TestRole = 'admin', funciones?: string[]) =>
  `Bearer ${await testToken({ sub: siguienteSub++, username: 'ops@flit.io', role, funciones })}`;

const EN = new Date('2026-10-01T14:00:00.000Z');
// Fila «como en la base» con columnas ajenas de más: el servicio debe proyectar, no reenviar.
const FILA = { encendido: true, horaCorrida: '00:10:00', updatedAt: EN, autorNombre: 'Usuaria Ejemplo', autorId: 7, email: 'usuaria@flit.io' };
const CORRIDA = {
  dia: '2026-09-04', ultimoIntento: 1, verificados: 9, corridas: 1,
  estado: 'completa', fallidos: 0, iniciadaEn: new Date('2026-09-04T05:10:00Z'), cerradaEn: new Date('2026-09-04T05:30:00Z'),
};
// Bloque 5: los seis campos nuevos del DTO. La fila del mock es anterior a la 0333 (sin `adquiridos`):
// sin desglose → `conteos: null`; cerrada → no se ejecuta; de un día pasado → sin reintento manual.
const ULTIMA = {
  dia: '2026-09-04', estado: 'completa', verificados: 9, sinVerificar: 0, proximoIntentoEn: null,
  ejecutando: false, intentoEnEjecucion: null, conteos: null, universo: null, falloInterno: false,
  reintentoManualDisponible: false,
  // Bloque 6b: la fila es anterior a la 0337 (sin `total_soat`/`total_derechos`) → desglose desconocido.
  desglose: null,
};

function espiarInsert() {
  const escrito: { tabla: string; values?: Record<string, unknown>; conflicto?: { target: unknown; set: Record<string, unknown> } }[] = [];
  kdb.insert.mockImplementation((t: unknown) => {
    const reg: (typeof escrito)[number] = { tabla: getTableName(t as never) };
    escrito.push(reg);
    const c: Record<string, unknown> = {
      values: (v: Record<string, unknown>) => { reg.values = v; return c; },
      onConflictDoUpdate: (o: { target: unknown; set: Record<string, unknown> }) => { reg.conflicto = o; return c; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve([]).then(ok),
    };
    return c;
  });
  return escrito;
}

beforeEach(() => {
  kdb.reset();
  auditMock.mockClear();
});

describe('GET /detector-adquirido', () => {
  it('con configurar → 200: interruptor (nombre visible, no correo) + última corrida; claves exactas', async () => {
    kdb.when.select(TABLA, [FILA]);
    kdb.when.select(CORRIDAS, [CORRIDA]);
    const r = await request(await buildApp()).get(RUTA_GET).set('Authorization', await auth());
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ encendido: true, hora: '00:10', actualizadoEn: EN.toISOString(), actualizadoPor: 'Usuaria Ejemplo', ultimaCorrida: ULTIMA });
    expect(JSON.stringify(r.body)).not.toContain('usuaria@flit.io');
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('con solo procesos_automaticos.corridas.ver → 200 (solo lectura en la UI)', async () => {
    kdb.when.select(TABLA, [FILA]);
    kdb.when.select(CORRIDAS, [CORRIDA]);
    const r = await request(await buildApp()).get(RUTA_GET).set('Authorization', await auth('auditor', ['procesos_automaticos.corridas.ver']));
    expect(r.status).toBe(200);
    expect(r.body.encendido).toBe(true);
  });

  it('D7: con solo sync.sync.ver_estado → 403 sin datos (ya no da acceso al detector)', async () => {
    kdb.when.select(TABLA, [FILA]);
    kdb.when.select(CORRIDAS, [CORRIDA]);
    const r = await request(await buildApp()).get(RUTA_GET).set('Authorization', await auth('auditor', ['sync.sync.ver_estado']));
    expect(r.status).toBe(403);
    expect(r.body).not.toHaveProperty('encendido');
    expect(r.body).not.toHaveProperty('ultimaCorrida');
    expect(JSON.stringify(r.body)).not.toContain('Usuaria Ejemplo');
  });

  it('nunca corrió y fila ausente → apagado y ultimaCorrida null', async () => {
    kdb.when.select(TABLA, []);
    kdb.when.select(CORRIDAS, [{ dia: null }]);
    const r = await request(await buildApp()).get(RUTA_GET).set('Authorization', await auth());
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ encendido: false, hora: '00:10', actualizadoEn: null, actualizadoPor: null, ultimaCorrida: null });
  });
});

describe('PUT /detector-adquirido/interruptor', () => {
  it('encender → upsert id=1 con autor y hora; 200 con el estado completo releído; audit con el par', async () => {
    const escrito = espiarInsert();
    kdb.when.selectOnce(TABLA, [{ encendido: false }]) // FOR UPDATE: el anterior
      .selectOnce(TABLA, [FILA]); // relectura
    kdb.when.select(CORRIDAS, [CORRIDA]);
    const sub = siguienteSub;
    const r = await request(await buildApp()).put(RUTA_PUT).set('Authorization', await auth()).send({ encendido: true });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ encendido: true, hora: '00:10', actualizadoEn: EN.toISOString(), actualizadoPor: 'Usuaria Ejemplo', ultimaCorrida: ULTIMA });
    expect(kdb.transaction).toHaveBeenCalledTimes(1);
    expect(escrito).toHaveLength(1);
    expect(escrito[0]).toMatchObject({ tabla: TABLA, values: { id: 1, encendido: true, updatedBy: sub } });
    expect(Object.keys(escrito[0]!.conflicto!.set).sort()).toEqual(['encendido', 'updatedAt', 'updatedBy']);
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(auditMock.mock.calls[0]![1]).toEqual({
      action: 'update', resource: 'flito_adquirido_detector_interruptor', resourceId: 'detector',
      detail: 'Detector nocturno de adquirido: apagado → encendido',
    });
  });

  it('mismo valor → también escribe y también se audita, marcado «sin cambio»', async () => {
    const escrito = espiarInsert();
    kdb.when.selectOnce(TABLA, [{ encendido: false }]).selectOnce(TABLA, [{ ...FILA, encendido: false }]);
    kdb.when.select(CORRIDAS, [{ dia: null }]);
    const r = await request(await buildApp()).put(RUTA_PUT).set('Authorization', await auth()).send({ encendido: false });
    expect(r.status).toBe(200);
    expect(escrito).toHaveLength(1);
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(auditMock.mock.calls[0]![1]).toMatchObject({ detail: 'Detector nocturno de adquirido: apagado → apagado (sin cambio)' });
  });

  it('el detalle de auditoría no lleva nombre, correo ni id de la persona', async () => {
    espiarInsert();
    kdb.when.selectOnce(TABLA, [{ encendido: true }]).selectOnce(TABLA, [FILA]);
    kdb.when.select(CORRIDAS, [{ dia: null }]);
    await request(await buildApp()).put(RUTA_PUT).set('Authorization', await auth()).send({ encendido: false });
    const detalle = String((auditMock.mock.calls[0]![1] as { detail: string }).detail);
    for (const pii of ['Usuaria Ejemplo', 'ops@flit.io', '@', '14']) expect(detalle).not.toContain(pii);
  });

  it.each([
    ['encendido como texto', { encendido: 'true' }],
    ['encendido como número', { encendido: 1 }],
    ['sin encendido', {}],
    ['clave de más (.strict)', { encendido: true, servidorEncendido: true }],
  ])('%s → 400 datos_invalidos, sin escribir ni auditar, y sin eco de lo recibido', async (_c, cuerpo) => {
    const escrito = espiarInsert();
    const r = await request(await buildApp()).put(RUTA_PUT).set('Authorization', await auth()).send(cuerpo);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ codigo: 'datos_invalidos' });
    expect(r.body.faltantes.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toContain('"true"');
    expect(escrito).toEqual([]);
    expect(kdb.transaction).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });
});

describe('PUT /detector-adquirido/hora', () => {
  it('hora válida → upsert de la hora, 200 con el estado completo (hora nueva) y audit «hh:mm → hh:mm»', async () => {
    const escrito = espiarInsert();
    kdb.when.selectOnce(TABLA, [{ horaCorrida: '00:10:00' }]) // FOR UPDATE: la anterior
      .selectOnce(TABLA, [{ ...FILA, horaCorrida: '06:00:00' }]); // relectura
    kdb.when.select(CORRIDAS, [CORRIDA]);
    const r = await request(await buildApp()).put(RUTA_HORA).set('Authorization', await auth()).send({ hora: '06:00' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ encendido: true, hora: '06:00', actualizadoEn: EN.toISOString(), actualizadoPor: 'Usuaria Ejemplo', ultimaCorrida: ULTIMA });
    expect(escrito[0]).toMatchObject({ tabla: TABLA, values: { id: 1, horaCorrida: '06:00' } });
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(auditMock.mock.calls[0]![1]).toEqual({
      action: 'update', resource: 'flito_adquirido_detector_interruptor', resourceId: 'detector',
      detail: 'Hora del detector nocturno de adquirido: 00:10 → 06:00',
    });
  });

  it.each(['00:00', '19:00'])('los extremos del rango (%s) se aceptan', async (hora) => {
    espiarInsert();
    kdb.when.select(TABLA, [FILA]);
    kdb.when.select(CORRIDAS, [{ dia: null }]);
    const r = await request(await buildApp()).put(RUTA_HORA).set('Authorization', await auth()).send({ hora });
    expect(r.status).toBe(200);
  });

  it.each([
    ['fuera de rango (19:01)', { hora: '19:01' }],
    ['fuera de rango (20:59)', { hora: '20:59' }],
    ['fuera de rango (23:59)', { hora: '23:59' }],
    ['formato sin cero (6:00)', { hora: '6:00' }],
    ['con segundos (06:00:00)', { hora: '06:00:00' }],
    ['hora imposible (24:00)', { hora: '24:00' }],
    ['minuto imposible (06:60)', { hora: '06:60' }],
    ['número', { hora: 600 }],
    ['sin hora', {}],
    ['clave de más (.strict)', { hora: '06:00', encendido: true }],
  ])('%s → 400 datos_invalidos, sin escribir ni auditar', async (_c, cuerpo) => {
    const escrito = espiarInsert();
    const r = await request(await buildApp()).put(RUTA_HORA).set('Authorization', await auth()).send(cuerpo);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ codigo: 'datos_invalidos' });
    expect(r.body.faltantes.length).toBeGreaterThan(0);
    expect(escrito).toEqual([]);
    expect(kdb.transaction).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('ver las corridas (procesos_automaticos.corridas.ver) NO basta para cambiar la hora → 403', async () => {
    const escrito = espiarInsert();
    const r = await request(await buildApp()).put(RUTA_HORA)
      .set('Authorization', await auth('auditor', ['procesos_automaticos.corridas.ver'])).send({ hora: '06:00' });
    expect(r.status).toBe(403);
    expect(escrito).toEqual([]);
  });
});

describe('401 sin sesión, 403 sin la función', () => {
  it.each([['GET', RUTA_GET], ['PUT', RUTA_PUT], ['PUT', RUTA_HORA]])('%s %s sin token → 401', async (metodo, ruta) => {
    const app = await buildApp();
    const r = metodo === 'GET' ? await request(app).get(ruta) : await request(app).put(ruta).send({ encendido: true, hora: '06:00' });
    expect(r.status).toBe(401);
    expect(kdb.transaction).not.toHaveBeenCalled();
  });

  it.each<TestRole>(['auditor', 'financiera', 'gestor_impuestos'])('rol %s sin ninguna función → 403 en GET y en PUT, sin escribir', async (rol) => {
    const escrito = espiarInsert();
    const app = await buildApp();
    expect((await request(app).get(RUTA_GET).set('Authorization', await auth(rol))).status).toBe(403);
    expect((await request(app).put(RUTA_PUT).set('Authorization', await auth(rol)).send({ encendido: true })).status).toBe(403);
    expect((await request(app).put(RUTA_HORA).set('Authorization', await auth(rol)).send({ hora: '06:00' })).status).toBe(403);
    expect(escrito).toEqual([]);
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('ver las corridas (procesos_automaticos.corridas.ver) NO basta para encender → 403 en el PUT', async () => {
    const escrito = espiarInsert();
    const r = await request(await buildApp()).put(RUTA_PUT)
      .set('Authorization', await auth('auditor', ['procesos_automaticos.corridas.ver'])).send({ encendido: true });
    expect(r.status).toBe(403);
    expect(escrito).toEqual([]);
  });
});
