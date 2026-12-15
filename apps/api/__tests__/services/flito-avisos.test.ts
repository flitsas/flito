/**
 * Épica #14707 (ADR-0049 §7, diseño §3.3) — API de avisos por usuario, contra PostgreSQL de verdad.
 *
 * El `db` de la aplicación es el `dbProxy` de `flito-torre/torre-pg.ts`: una conexión con BEGIN abierto que cada test
 * deshace con ROLLBACK (la base local no se ensucia). Sin `TEST_DATABASE_URL` los describe se SALTAN (el CI no levanta
 * Postgres); la validación del body y la exigencia de sesión se prueban siempre.
 *
 * Cubre: RN-AV1 (aislamiento entre usuarios), RN-AV2 (solo no vistos, orden, placa y radicado por JOIN, conteo total),
 * RN-AV3 (marcar la lista exacta; ajeno o inexistente ignorado sin pistas; idempotencia), RN-AV4 (purga 90/180 días,
 * frontera inclusiva), la ruta HTTP (sesión obligatoria, usuario del token, body inválido → 400) y, desde la Épica
 * #15021, el registro en `pii_access_log` de las páginas con compañía (regla 16 de AGENTS.md). Épica #15021, bloque 5:
 * el filtro opcional `?tipo=` de la lista [R6] y el conteo de la campana `GET /conteo` [X1].
 * Datos sintéticos: placas «ZQ…», ningún dato real.
 */
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { URL_BASE, dbProxy, abrirTx, cerrarTx, cerrarBase, sembrador, placaNueva } from './flito-torre/torre-pg.js';

vi.mock('../../src/db/client.js', () => ({ db: dbProxy, getPoolStats: vi.fn() }));
const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const auditMock = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
// Sesión de prueba: el usuario sale de la cabecera `x-usuario` (como saldría del token); sin ella, 401.
vi.mock('../../src/shared/middleware/auth.js', () => ({
  authMiddleware: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const u = req.headers['x-usuario'];
    if (!u) { res.status(401).json({ error: 'sin sesión' }); return; }
    req.user = { sub: Number(u), username: `u${u}`, role: 'admin' } as never;
    next();
  },
}));

// Enlace del usuario para la frontera real (`guardiaFrontera`): por defecto, cada usuario tiene el que diga el mapa.
const enlaces = vi.hoisted(() => new Map<number, string>());
vi.mock('../../src/shared/permisos-efectivos.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  resolverPermisos: async (userId: number) => ({
    ok: true, userId, rol: 'cliente', tipoEnlace: enlaces.get(userId) ?? 'ninguno', proveedor: null, funciones: new Set<string>(),
  }),
}));

// `logPiiAccess` envuelto (por defecto, el real, que escribe en la transacción de prueba) para simular su fallo.
vi.mock('../../src/shared/pii-audit.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/shared/pii-audit.js')>();
  return { ...real, logPiiAccess: vi.fn(real.logPiiAccess) };
});

const { logPiiAccess } = await import('../../src/shared/pii-audit.js');
const { contarAvisosNoVistos, listarAvisosNoVistos, marcarAvisosVistos, purgarAvisos } = await import('../../src/modules/flito-avisos/flito-avisos.service.js');
const { default: rutas } = await import('../../src/modules/flito-avisos/flito-avisos.routes.js');
const { default: rutasPush } = await import('../../src/modules/flito-avisos/flito-avisos-push.routes.js');
const { guardiaFrontera } = await import('../../src/shared/middleware/frontera-enlace.js');

const app = express();
app.use(express.json());
app.use('/api/flito/avisos', rutas);

/**
 * Montaje con la FRONTERA POR ENLACE real delante (la que `authMiddleware` corre al final): decisión del humano
 * (2026-11-26) — un usuario con enlace (compañía, proveedor, organismo) también lee y marca SUS avisos.
 */
const appFrontera = express();
appFrontera.use(express.json());
appFrontera.use((req, res, next) => {
  req.user = { sub: Number(req.headers['x-usuario']), username: 'u', role: 'cliente' } as never;
  void guardiaFrontera(req, res, next);
});
// Épica #15021: mismo orden que `app.ts` (el web push antes del router general).
appFrontera.use('/api/flito/avisos/push', rutasPush);
appFrontera.use('/api/flito/avisos', rutas);

const describeDb = URL_BASE ? describe : describe.skip;
type Tx = Awaited<ReturnType<typeof abrirTx>>;
let tx: Tx;

let n = 0;
async function usuario(): Promise<number> {
  n += 1;
  const [u] = await tx`INSERT INTO users (username, name, password_hash, role)
    VALUES (${`av14707_${Date.now().toString(36)}_${n}`}, 'Prueba avisos', 'h', 'admin') RETURNING id`;
  return Number(u!.id);
}

async function aviso(o: { usuarioId: number; tramiteId?: string | null; concepto?: 'soat' | 'impuesto'; motivo?: string;
  creadoEn?: string; vistoEn?: string | null }): Promise<string> {
  const [a] = await tx`INSERT INTO flito_avisos_usuario (usuario_id, tipo, concepto, registro_id, tramite_id, motivo, creado_en, visto_en)
    VALUES (${o.usuarioId}, 'solicitud_retirada', ${o.concepto ?? 'impuesto'}, gen_random_uuid(), ${o.tramiteId ?? null},
      ${o.motivo ?? 'anulado'}, ${o.creadoEn ?? '2035-03-01T15:00:00Z'}, ${o.vistoEn ?? null}) RETURNING id`;
  return String(a!.id);
}

/** Épica #15021: un aviso de logística (por SQL, sin la escritura), con o sin compañía; reciente (entra al historial). */
async function avisoLogistica(o: { usuarioId: number; companiaId?: number | null }): Promise<string> {
  const [a] = await tx`INSERT INTO flito_avisos_usuario (usuario_id, tipo, clave, compania_id, cantidad)
    VALUES (${o.usuarioId}, 'entregado', ${`entregado:${randomUUID()}`}, ${o.companiaId ?? null}, 1) RETURNING id`;
  return String(a!.id);
}

/** Filas de `pii_access_log` de la campana para ese usuario. */
async function filasPii(usuarioId: number): Promise<Array<{ accion: string; campos: string[]; motivo: string }>> {
  const filas = await tx`SELECT accion, campos_accedidos, motivo FROM pii_access_log
    WHERE user_id = ${usuarioId} AND resource_tipo = 'flito_avisos_usuario' ORDER BY id`;
  return filas.map((f) => ({ accion: String(f.accion), campos: f.campos_accedidos as string[], motivo: String(f.motivo) }));
}

async function vistoEn(id: string): Promise<string | null> {
  const [f] = await tx`SELECT visto_en FROM flito_avisos_usuario WHERE id = ${id}`;
  return f ? (f.visto_en ? new Date(f.visto_en as string).toISOString() : null) : 'BORRADO';
}

afterAll(async () => { if (URL_BASE) await cerrarBase(); });

describe('ruta — sesión y validación (sin base)', () => {
  it('sin sesión → 401 en todas las rutas (también historial, Épica #15021)', async () => {
    expect((await request(app).get('/api/flito/avisos')).status).toBe(401);
    expect((await request(app).post('/api/flito/avisos/visto').send({ ids: [] })).status).toBe(401);
    expect((await request(app).get('/api/flito/avisos/historial')).status).toBe(401);
    expect((await request(app).get('/api/flito/avisos/conteo')).status).toBe(401); // Épica #15021, bloque 5 [X1]
  });
  // Épica #15021, bloque 5
  it('[R6] `tipo` desconocido, vacío o repetido → 400 en español, sin repetir lo que llegó y sin tocar la base', async () => {
    for (const q of ['?tipo=ZQX999', '?tipo=', '?tipo=entregado&tipo=entregado', '?tipo=SOLICITUD_RETIRADA']) {
      const r = await request(app).get(`/api/flito/avisos${q}`).set('x-usuario', '1');
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ error: 'Tipo de aviso inválido.' });
      expect(JSON.stringify(r.body)).not.toMatch(/ZQX999|entregado|SOLICITUD/);
    }
    expect(logPiiAccess).not.toHaveBeenCalled();
  });
  it('historial: cursor que no es uuid (o repetido) → 400 sin tocar la base', async () => {
    for (const q of ['?antes=no-es-uuid', '?antes=1&antes=2']) {
      const r = await request(app).get(`/api/flito/avisos/historial${q}`).set('x-usuario', '1');
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ error: 'Cursor de historial inválido.' });
    }
  });
  it('body inválido → 400 sin tocar nada: vacío, id no uuid, campo extra (sin «todos»)', async () => {
    for (const body of [{ ids: [] }, { ids: ['no-es-uuid'] }, { ids: ['00000000-0000-4000-8000-000000000000'], todos: true }, {}]) {
      const r = await request(app).post('/api/flito/avisos/visto').set('x-usuario', '1').send(body);
      expect(r.status).toBe(400);
    }
    expect(auditMock).not.toHaveBeenCalled();
  });
});

describe('frontera por enlace (sin base): las rutas de avisos son de sesión y no abren nada más', () => {
  it.each(['compania', 'proveedor', 'organismos_transito'])('enlace %s: GET / y POST /visto pasan la frontera; otra ruta, 403', async (enlace) => {
    enlaces.set(901, enlace);
    // POST con body inválido: si la frontera deja pasar, responde la ruta (400), no la guarda (403).
    expect((await request(appFrontera).post('/api/flito/avisos/visto').set('x-usuario', '901').send({ ids: [] })).status).toBe(400);
    // Épica #15021: historial y web push también son de sesión (el mensajero de un proveedor tiene enlace).
    expect((await request(appFrontera).get('/api/flito/avisos/historial?antes=x').set('x-usuario', '901')).status).toBe(400);
    // Épica #15021, bloque 5 [R6]: la query de la lista no cambia la ruta transversal (la frontera la compara sin ella).
    expect((await request(appFrontera).get('/api/flito/avisos?tipo=x').set('x-usuario', '901')).status).toBe(400);
    expect((await request(appFrontera).post('/api/flito/avisos/conteo').set('x-usuario', '901').send({})).status).toBe(403);
    const clave = await request(appFrontera).get('/api/flito/avisos/push/clave-publica').set('x-usuario', '901');
    expect(clave.status).toBe(200);
    expect(clave.body).toEqual({ clave: null }); // push apagado en este archivo (sin claves VAPID)
    expect((await request(appFrontera).post('/api/flito/avisos/push/suscripciones').set('x-usuario', '901').send({})).status).toBe(400);
    expect((await request(appFrontera).post('/api/flito/avisos/push/suscripciones/baja').set('x-usuario', '901').send({})).status).toBe(400);
    expect((await request(appFrontera).get('/api/flito/avisos/push/suscripciones').set('x-usuario', '901')).status).toBe(403);
    expect((await request(appFrontera).get('/api/flito/avisos/visto').set('x-usuario', '901')).status).toBe(403);
    expect((await request(appFrontera).post('/api/flito/avisos/otra').set('x-usuario', '901').send({})).status).toBe(403);
  });
});

describeDb('avisos por usuario (PostgreSQL)', () => {
  beforeEach(async () => { tx = await abrirTx(); auditMock.mockClear(); vi.mocked(logPiiAccess).mockClear(); logMock.error.mockClear(); });
  afterEach(async () => { await cerrarTx(); });

  it('RN-AV1/AV2: cada usuario ve SOLO sus no vistos, del más reciente, con placa y radicado por JOIN y el conteo', async () => {
    const s = sembrador(tx);
    await s.organismos('05001');
    const cia = await s.cia();
    const placa = placaNueva();
    const tramiteId = await s.tramite({ cia, placa });
    const [{ id_flit: idFlit }] = await tx`SELECT id_flit FROM flito_tramites WHERE id = ${tramiteId}` as unknown as [{ id_flit: string }];
    const a = await usuario();
    const b = await usuario();
    const viejo = await aviso({ usuarioId: a, tramiteId, creadoEn: '2035-03-01T10:00:00Z', motivo: 'abortado' });
    const nuevo = await aviso({ usuarioId: a, tramiteId, concepto: 'soat', creadoEn: '2035-03-02T10:00:00Z', motivo: 'revocado' });
    await aviso({ usuarioId: a, tramiteId, vistoEn: '2035-03-03T10:00:00Z' }); // visto: no sale
    const deB = await aviso({ usuarioId: b, tramiteId });

    const ra = await listarAvisosNoVistos(a);
    expect(ra.noVistos).toBe(2);
    expect(ra.avisos.map((x) => x.id)).toEqual([nuevo, viejo]);
    // Épica #15021: la unión conserva TODAS las claves; en `solicitud_retirada` las de logística van en null.
    expect(ra.avisos[0]).toEqual({
      id: nuevo, tipo: 'solicitud_retirada', concepto: 'soat', motivo: 'revocado', placa, idFlit,
      creadoEn: '2035-03-02T10:00:00.000Z', vistoEn: null,
      refTipo: null, refId: null, organismoNombre: null, companiaNombre: null, cantidad: null,
    });
    expect(ra.avisos[1]).toMatchObject({ concepto: 'impuesto', motivo: 'abortado' });
    expect(ra.avisos.map((x) => x.id)).not.toContain(deB);

    const rb = await listarAvisosNoVistos(b);
    expect(rb.avisos.map((x) => x.id)).toEqual([deB]);

    // Por HTTP: el usuario es el del token; la respuesta no se cachea.
    const http = await request(app).get('/api/flito/avisos').set('x-usuario', String(b));
    expect(http.status).toBe(200);
    expect(http.headers['cache-control']).toBe('no-store');
    expect(http.body).toEqual({ noVistos: 1, avisos: [expect.objectContaining({ id: deB, placa })] });
  });

  it('usuario con enlace (compañía, proveedor): pasa la frontera y lee y marca SOLO los suyos', async () => {
    const deCompania = await usuario();
    const deProveedor = await usuario();
    const interno = await usuario();
    enlaces.set(deCompania, 'compania');
    enlaces.set(deProveedor, 'proveedor');
    const suyo = await aviso({ usuarioId: deCompania });
    const delProveedor = await aviso({ usuarioId: deProveedor });
    const ajeno = await aviso({ usuarioId: interno });

    const r = await request(appFrontera).get('/api/flito/avisos').set('x-usuario', String(deCompania));
    expect(r.status).toBe(200);
    expect(r.body.avisos.map((x: { id: string }) => x.id)).toEqual([suyo]);
    expect(r.body.noVistos).toBe(1);
    const rp = await request(appFrontera).get('/api/flito/avisos').set('x-usuario', String(deProveedor));
    expect(rp.body.avisos.map((x: { id: string }) => x.id)).toEqual([delProveedor]);

    const v = await request(appFrontera).post('/api/flito/avisos/visto').set('x-usuario', String(deCompania)).send({ ids: [suyo, ajeno, delProveedor] });
    expect(v.status).toBe(200);
    expect(v.body).toEqual({ marcados: 1 });
    expect(await vistoEn(ajeno)).toBeNull();
    expect(await vistoEn(delProveedor)).toBeNull();
  });

  it('regla 16: una página con avisos de compañía escribe UNA fila por petición (campana e historial), sin el nombre', async () => {
    const u = await usuario();
    const [c] = await tx`INSERT INTO clients (name, document) VALUES ('Pedro Pérez Prueba 15021', 'TPII15021') RETURNING id`;
    await avisoLogistica({ usuarioId: u, companiaId: Number(c!.id) });
    await avisoLogistica({ usuarioId: u, companiaId: Number(c!.id) });
    await avisoLogistica({ usuarioId: u });
    await aviso({ usuarioId: u });

    const campana = await request(app).get('/api/flito/avisos').set('x-usuario', String(u));
    expect(campana.status).toBe(200);
    expect(campana.body.avisos.filter((a: { companiaNombre: string | null }) => a.companiaNombre !== null)).toHaveLength(2);
    expect(await filasPii(u)).toEqual([
      { accion: 'read', campos: ['compania_nombre'], motivo: 'Avisos de logística (campana): 2 con compañía' },
    ]);
    const historial = await request(app).get('/api/flito/avisos/historial').set('x-usuario', String(u));
    expect(historial.status).toBe(200);
    const filas = await filasPii(u);
    expect(filas).toHaveLength(2);
    expect(filas[1]!.motivo).toBe('Avisos de logística (historial): 2 con compañía');
    expect(JSON.stringify(filas)).not.toContain('Pérez');
  });

  it('regla 16: solo `solicitud_retirada` (exenta, ADR-0049 §8) o logística sin compañía → 0 filas', async () => {
    const soloRetiro = await usuario();
    const sinCompania = await usuario();
    await aviso({ usuarioId: soloRetiro });
    await avisoLogistica({ usuarioId: sinCompania });
    for (const u of [soloRetiro, sinCompania]) {
      expect((await request(app).get('/api/flito/avisos').set('x-usuario', String(u))).status).toBe(200);
      expect((await request(app).get('/api/flito/avisos/historial').set('x-usuario', String(u))).status).toBe(200);
      expect(await filasPii(u)).toEqual([]);
    }
    expect(logPiiAccess).not.toHaveBeenCalled();
  });

  it('regla 16: si `logPiiAccess` falla, la campana y el historial responden 200 igual (falla abierto)', async () => {
    const u = await usuario();
    const [c] = await tx`INSERT INTO clients (name, document) VALUES ('Compañía Prueba Falla 15021', 'TPIIF15021') RETURNING id`;
    const id = await avisoLogistica({ usuarioId: u, companiaId: Number(c!.id) });
    vi.mocked(logPiiAccess).mockRejectedValueOnce(new Error('pii_access_log no disponible'))
      .mockRejectedValueOnce(new Error('pii_access_log no disponible'));
    const campana = await request(app).get('/api/flito/avisos').set('x-usuario', String(u));
    expect(campana.status).toBe(200);
    expect(campana.body.avisos.map((a: { id: string }) => a.id)).toEqual([id]);
    const historial = await request(app).get('/api/flito/avisos/historial').set('x-usuario', String(u));
    expect(historial.status).toBe(200);
    expect(historial.body.avisos.map((a: { id: string }) => a.id)).toEqual([id]);
    expect(logMock.error).toHaveBeenCalledWith(expect.objectContaining({ vista: 'campana' }),
      'avisos: no se pudo registrar la lectura en pii_access_log');
  });

  // Épica #15021, bloque 5
  it('[R6] con `tipo`, la lista y el total son de ese tipo, con el mismo tope, orden y registro; sin `tipo`, nada cambia', async () => {
    const u = await usuario();
    const otro = await usuario();
    const [c] = await tx`INSERT INTO clients (name, document) VALUES ('Compañía Prueba R6 15021', 'TPIIR615021') RETURNING id`;
    // El caso de R6: 51 avisos de logística (con compañía) más recientes que el único retiro no visto.
    await tx`INSERT INTO flito_avisos_usuario (usuario_id, tipo, clave, compania_id, cantidad, creado_en)
      SELECT ${u}, 'entregado', 'entregado:' || gen_random_uuid(), ${Number(c!.id)}, 1,
        TIMESTAMPTZ '2035-03-01T15:00:00Z' - g * INTERVAL '1 minute'
      FROM generate_series(1, 51) AS g`;
    const retiro = await aviso({ usuarioId: u, creadoEn: '2030-01-01T15:00:00Z' });
    await aviso({ usuarioId: u, creadoEn: '2030-01-02T15:00:00Z', vistoEn: '2030-01-03T15:00:00Z' });
    await aviso({ usuarioId: otro });

    // Sin `tipo`, nada cambia: 50 (los más recientes, todos de logística) y el total de todos los tipos.
    const todos = await request(app).get('/api/flito/avisos').set('x-usuario', String(u));
    expect(todos.status).toBe(200);
    expect(todos.body.avisos).toHaveLength(50);
    expect(todos.body.avisos.map((a: { id: string }) => a.id)).not.toContain(retiro);
    expect(todos.body.noVistos).toBe(52);

    const retiros = await request(app).get('/api/flito/avisos?tipo=solicitud_retirada').set('x-usuario', String(u));
    expect(retiros.status).toBe(200);
    expect(retiros.headers['cache-control']).toBe('no-store');
    expect(retiros.body.avisos.map((a: { id: string; tipo: string }) => [a.id, a.tipo])).toEqual([[retiro, 'solicitud_retirada']]);
    expect(retiros.body.noVistos).toBe(1);

    const entregados = await request(app).get('/api/flito/avisos?tipo=entregado').set('x-usuario', String(u));
    expect(entregados.body.avisos).toHaveLength(50);
    expect(entregados.body.noVistos).toBe(51);
    const fechas = entregados.body.avisos.map((a: { tipo: string; creadoEn: string }) => {
      expect(a.tipo).toBe('entregado');
      return a.creadoEn;
    });
    expect(fechas).toEqual([...fechas].sort().reverse()); // mismo orden: del más reciente al más antiguo

    expect((await request(app).get('/api/flito/avisos?tipo=ot_asignada').set('x-usuario', String(u))).body)
      .toEqual({ avisos: [], noVistos: 0 });
    // Mismo `registrarLecturaCompania`: una fila por página con compañía (sin tipo y `entregado`), ninguna para el retiro.
    expect(await filasPii(u)).toEqual([
      { accion: 'read', campos: ['compania_nombre'], motivo: 'Avisos de logística (campana): 50 con compañía' },
      { accion: 'read', campos: ['compania_nombre'], motivo: 'Avisos de logística (campana): 50 con compañía' },
    ]);
  });

  it('[X1] conteo: solo los no vistos PROPIOS, con no-store y sin `pii_access_log`; un usuario con enlace también', async () => {
    const u = await usuario();
    const ajeno = await usuario();
    const [c] = await tx`INSERT INTO clients (name, document) VALUES ('Compañía Prueba X1 15021', 'TPIIX115021') RETURNING id`;
    await avisoLogistica({ usuarioId: u, companiaId: Number(c!.id) });
    await avisoLogistica({ usuarioId: u });
    await aviso({ usuarioId: u });
    await aviso({ usuarioId: u, vistoEn: '2035-03-02T10:00:00Z' });
    await aviso({ usuarioId: ajeno });
    await avisoLogistica({ usuarioId: ajeno, companiaId: Number(c!.id) });

    const r = await request(app).get('/api/flito/avisos/conteo').set('x-usuario', String(u));
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toEqual({ noVistos: 3 });
    expect(await contarAvisosNoVistos(ajeno)).toEqual({ noVistos: 2 });
    enlaces.set(u, 'proveedor');
    const conEnlace = await request(appFrontera).get('/api/flito/avisos/conteo').set('x-usuario', String(u));
    expect([conEnlace.status, conEnlace.body]).toEqual([200, { noVistos: 3 }]);
    expect(logPiiAccess).not.toHaveBeenCalled();
    expect(await filasPii(u)).toEqual([]);
  });

  it('RN-AV2: un aviso de SOAT sin trámite toma la placa del vehículo del SOAT', async () => {
    const s = sembrador(tx);
    await s.organismos('05001');
    const cia = await s.cia();
    const placa = placaNueva();
    const [v] = await tx`INSERT INTO vehicles (plate, vin) VALUES (${placa}, ${`VINAV${placa}`}) RETURNING id`;
    const [soat] = await tx`INSERT INTO flito_soat (vin, vehiculo_id, compania_id, organismo_codigo, estado, origen)
      VALUES (${`VINAV${placa}`}, ${v!.id}, ${cia}, '05001', 'pendiente', 'tramite') RETURNING id`;
    const u = await usuario();
    await tx`INSERT INTO flito_avisos_usuario (usuario_id, tipo, concepto, registro_id, tramite_id, motivo)
      VALUES (${u}, 'solicitud_retirada', 'soat', ${soat!.id}, NULL, 'anulado')`;
    const r = await listarAvisosNoVistos(u);
    expect(r.avisos[0]).toMatchObject({ placa, idFlit: null });
  });

  it('RN-AV3: marca la lista exacta; ajeno e inexistente se ignoran sin pistas; repetir es idempotente', async () => {
    const a = await usuario();
    const b = await usuario();
    const a1 = await aviso({ usuarioId: a });
    const a2 = await aviso({ usuarioId: a });
    const a3 = await aviso({ usuarioId: a }); // no está en la lista mostrada: sigue sin ver
    const deB = await aviso({ usuarioId: b });
    const inexistente = '00000000-0000-4000-8000-000000000001';

    const r = await request(app).post('/api/flito/avisos/visto').set('x-usuario', String(a)).send({ ids: [a1, a2, deB, inexistente] });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ marcados: 2 });
    expect(auditMock).toHaveBeenCalledTimes(1);
    const primero = await vistoEn(a1);
    expect(primero).not.toBeNull();
    expect(await vistoEn(a3)).toBeNull();
    expect(await vistoEn(deB)).toBeNull(); // el ajeno no cambia

    // Un id SOLO ajeno: misma respuesta que uno inexistente (no es oráculo de pertenencia).
    const soloAjeno = await request(app).post('/api/flito/avisos/visto').set('x-usuario', String(a)).send({ ids: [deB] });
    const soloInexistente = await request(app).post('/api/flito/avisos/visto').set('x-usuario', String(a)).send({ ids: [inexistente] });
    expect(soloAjeno.status).toBe(200);
    expect(soloAjeno.body).toEqual(soloInexistente.body);
    expect(soloAjeno.body).toEqual({ marcados: 0 });

    // Idempotencia: repetir no cambia `visto_en` ni cuenta de nuevo.
    expect(await marcarAvisosVistos(a, [a1, a2], new Date('2035-12-31T00:00:00Z'))).toBe(0);
    expect(await vistoEn(a1)).toBe(primero);
    expect((await listarAvisosNoVistos(a)).avisos.map((x) => x.id)).toEqual([a3]);
  });

  it('RN-AV4: purga vistos > 90 días y no vistos > 180 (frontera inclusiva); lo demás se queda', async () => {
    const u = await usuario();
    const ahora = new Date('2035-12-01T12:00:00Z');
    const dias = (d: number) => new Date(ahora.getTime() - d * 86_400_000).toISOString();
    const vistoViejo = await aviso({ usuarioId: u, creadoEn: dias(200), vistoEn: dias(90) }); // justo 90: se borra
    const vistoReciente = await aviso({ usuarioId: u, creadoEn: dias(200), vistoEn: dias(89) });
    const noVistoViejo = await aviso({ usuarioId: u, creadoEn: dias(180) }); // justo 180: se borra
    const noVistoReciente = await aviso({ usuarioId: u, creadoEn: dias(179) });

    const r = await purgarAvisos({ ahora });
    expect(r.vistos).toBeGreaterThanOrEqual(1);
    expect(r.noVistos).toBeGreaterThanOrEqual(1);
    expect(await vistoEn(vistoViejo)).toBe('BORRADO');
    expect(await vistoEn(noVistoViejo)).toBe('BORRADO');
    expect(await vistoEn(vistoReciente)).not.toBe('BORRADO');
    expect(await vistoEn(noVistoReciente)).toBeNull();

    // Segunda corrida: nada propio que borrar (idempotente).
    await purgarAvisos({ ahora });
    expect(await vistoEn(vistoReciente)).not.toBe('BORRADO');
  });
});
