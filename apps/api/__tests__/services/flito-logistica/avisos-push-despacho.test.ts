/**
 * Épica #15021 (ADR-0062 (f) W1, diseño §4.2, §7.5, §13.1 y §13.4) — web push de avisos: suscripciones, anti-SSRF,
 * payload sin PII y despacho con FOR UPDATE SKIP LOCKED + arrendamiento + reintentos a 1, 5 y 15 min.
 *
 * `web-push` va simulado (nunca sale una petición): `sendNotification` resuelve o rechaza como el real (un
 * `WebPushError` con `statusCode` y el endpoint dentro). El `db` de la aplicación es el `dbProxy` de
 * `flito-torre/torre-pg.ts`: una conexión con BEGIN abierto que cada test deshace con ROLLBACK. Sin `TEST_DATABASE_URL`
 * los describe de base se SALTAN (el CI no levanta Postgres); lo puro y la validación HTTP corren siempre.
 *
 * Aislamiento de la cola compartida: los avisos de prueba nacen con `push_proximo_en` en 2001 y el despacho se llama
 * con `ahora` en 2001, así que ninguna fila real (con fechas de hoy) entra en la toma.
 * Datos sintéticos: endpoints y claves de mentira, ningún dato real.
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { URL_BASE, dbProxy, abrirTx, cerrarTx, cerrarBase } from '../flito-torre/torre-pg.js';

// Push ENCENDIDO en este archivo: las tres variables antes de que se evalúe `env.ts` (valores de mentira; `web-push`
// va simulado y no los valida).
vi.hoisted(() => {
  process.env.WEB_PUSH_VAPID_PUBLIC_KEY = 'clave-publica-de-prueba';
  process.env.WEB_PUSH_VAPID_PRIVATE_KEY = 'clave-privada-de-prueba';
  process.env.WEB_PUSH_SUBJECT = 'mailto:pruebas@example.com';
});
const webPush = vi.hoisted(() => {
  class WebPushError extends Error {
    statusCode: number;
    endpoint: string;
    constructor(mensaje: string, statusCode: number, endpoint: string) {
      super(mensaje);
      this.name = 'WebPushError';
      this.statusCode = statusCode;
      this.endpoint = endpoint;
    }
  }
  return { sendNotification: vi.fn(), setVapidDetails: vi.fn(), WebPushError };
});
vi.mock('web-push', () => webPush);
vi.mock('../../../src/db/client.js', () => ({ db: dbProxy, getPoolStats: vi.fn() }));
const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const auditMock = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../../src/shared/middleware/auth.js', () => ({
  authMiddleware: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const u = req.headers['x-usuario'];
    if (!u) { res.status(401).json({ error: 'sin sesión' }); return; }
    req.user = { sub: Number(u), username: `u${u}`, role: 'mensajero' } as never;
    next();
  },
}));

const push = await import('../../../src/modules/flito-avisos/flito-avisos-push.service.js');
const despacho = await import('../../../src/modules/flito-avisos/flito-avisos-push.despacho.js');
const { default: rutasPush } = await import('../../../src/modules/flito-avisos/flito-avisos-push.routes.js');

const app = express();
app.use(express.json());
app.use('/api/flito/avisos/push', rutasPush);

const FCM = 'https://fcm.googleapis.com/fcm/send/prueba-endpoint-fcm-0001';
const MOZ = 'https://updates.push.services.mozilla.com/wpush/v2/prueba-endpoint-moz-0002';
const APPLE = 'https://web.push.apple.com/prueba-endpoint-apple-0003';
const P256 = 'BPruebaClaveP256dhDeMentira_0123456789-abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUV';
const AUTH = 'PruebaAuthDeMentira_01';
const T0 = new Date('2001-02-03T10:00:00.000Z');
const MIN = 60_000;
const ORG = 'ZQ901';

const describeDb = URL_BASE ? describe : describe.skip;
type Tx = Awaited<ReturnType<typeof abrirTx>>;
let tx: Tx;

afterAll(async () => { if (URL_BASE) await cerrarBase(); });

describe('anti-SSRF del endpoint (RN-PU2, sin base)', () => {
  it.each([FCM, MOZ, APPLE, 'https://wns2-par02p.notify.windows.com/w/?token=prueba', 'https://fcm.googleapis.com:443/fcm/send/x'])(
    'permitido: %s', (endpoint) => { expect(push.endpointPushPermitido(endpoint)).toBe(true); });

  it.each([
    'http://fcm.googleapis.com/fcm/send/x', // sin https
    'https://fcm.googleapis.com:8443/fcm/send/x', // puerto propio
    'https://usuario:clave@fcm.googleapis.com/fcm/send/x', // credenciales en la URL
    'https://fcm.googleapis.com.evil.example/x', // sufijo engañoso
    'https://evilpush.apple.com/x', // sin el punto de frontera
    'https://push.apple.com/x', // el sufijo solo no es un host de servicio
    'https://169.254.169.254/latest/meta-data', // metadatos de la nube
    'https://localhost/x',
    'no-es-una-url',
    `https://fcm.googleapis.com/${'x'.repeat(2100)}`, // más largo que el tope
  ])('rechazado: %s', (endpoint) => { expect(push.endpointPushPermitido(endpoint)).toBe(false); });

  it('POST /suscripciones con host no permitido → 400 con código, sin tocar la base ni enviar nada', async () => {
    for (const endpoint of ['https://evil.example.com/push', 'http://fcm.googleapis.com/fcm/send/x', 'https://169.254.169.254/x']) {
      const r = await request(app).post('/api/flito/avisos/push/suscripciones').set('x-usuario', '7')
        .send({ endpoint, keys: { p256dh: P256, auth: AUTH } });
      // Sin transacción abierta, cualquier acceso a la base respondería 500: el 400 prueba que no se tocó.
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('ENDPOINT_PUSH_NO_PERMITIDO');
    }
    expect(webPush.sendNotification).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('cuerpo inválido → 400: sin claves, clave no base64url, plataforma fuera de lista, campo extra, sin sesión → 401', async () => {
    const malos = [
      {}, { endpoint: FCM }, { endpoint: FCM, keys: { p256dh: 'no base64!', auth: AUTH } },
      { endpoint: FCM, keys: { p256dh: P256, auth: AUTH }, plataforma: 'nevera' },
      { endpoint: FCM, keys: { p256dh: P256, auth: AUTH }, usuarioId: 1 },
    ];
    for (const body of malos) {
      expect((await request(app).post('/api/flito/avisos/push/suscripciones').set('x-usuario', '7').send(body)).status).toBe(400);
    }
    expect((await request(app).post('/api/flito/avisos/push/suscripciones/baja').set('x-usuario', '7').send({})).status).toBe(400);
    expect((await request(app).post('/api/flito/avisos/push/suscripciones').send({ endpoint: FCM })).status).toBe(401);
    expect((await request(app).get('/api/flito/avisos/push/clave-publica')).status).toBe(401);
  });

  it('GET /clave-publica: la pública del ambiente, sin caché (con las tres variables, push encendido)', async () => {
    const r = await request(app).get('/api/flito/avisos/push/clave-publica').set('x-usuario', '7');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toEqual({ clave: 'clave-publica-de-prueba' });
  });
});

describe('reglas puras: reintentos y payload (sin base)', () => {
  it('RN-PD2: reintentos a 1, 5 y 15 min; el cuarto fallo es `fallido`; éxito y sin suscripción son terminales', () => {
    expect(despacho.desenlacePush(1, 'fallo', T0)).toEqual({ estado: 'pendiente', proximoEn: new Date(T0.getTime() + 1 * MIN) });
    expect(despacho.desenlacePush(2, 'fallo', T0)).toEqual({ estado: 'pendiente', proximoEn: new Date(T0.getTime() + 5 * MIN) });
    expect(despacho.desenlacePush(3, 'fallo', T0)).toEqual({ estado: 'pendiente', proximoEn: new Date(T0.getTime() + 15 * MIN) });
    expect(despacho.desenlacePush(4, 'fallo', T0)).toEqual({ estado: 'fallido', proximoEn: null });
    expect(despacho.desenlacePush(9, 'fallo', T0)).toEqual({ estado: 'fallido', proximoEn: null });
    expect(despacho.desenlacePush(1, 'enviado', T0)).toEqual({ estado: 'enviado', proximoEn: null });
    expect(despacho.desenlacePush(1, 'sin_suscripcion', T0)).toEqual({ estado: 'sin_suscripcion', proximoEn: null });
    expect(despacho.MAX_INTENTOS_PUSH).toBe(4);
    expect(despacho.ARRENDAMIENTO_PUSH_MS).toBe(2 * MIN);
  });

  it('payload: claves EXACTAS (tipo, cantidad, nombre, ruta, tag); el organismo manda sobre la compañía', () => {
    const p = push.payloadPushAviso({
      id: '00000000-0000-4000-8000-0000000000aa', tipo: 'entrega_programada', cantidad: 3,
      organismoNombre: null, companiaNombre: 'Concesionario Prueba',
    });
    expect(Object.keys(p).sort()).toEqual(['cantidad', 'nombre', 'ruta', 'tag', 'tipo']);
    expect(p).toEqual({
      tipo: 'entrega_programada', cantidad: 3, nombre: 'Concesionario Prueba', ruta: '/flito/ruta',
      tag: 'aviso-00000000-0000-4000-8000-0000000000aa',
    });
    expect(push.payloadPushAviso({
      id: '00000000-0000-4000-8000-0000000000bb', tipo: 'ot_asignada', cantidad: null,
      organismoNombre: 'Tránsito de prueba', companiaNombre: 'Concesionario Prueba',
    }).nombre).toBe('Tránsito de prueba');
  });

  it('el error de `web-push` (que trae el endpoint) se reduce a su código: 404/410 caducada, el resto fallo', async () => {
    webPush.sendNotification.mockRejectedValueOnce(new webPush.WebPushError('Received unexpected response code', 410, FCM));
    expect(await push.enviarPush({ endpoint: FCM, p256dh: P256, auth: AUTH }, push.payloadPushAviso({
      id: 'x', tipo: 'ot_asignada', cantidad: 1, organismoNombre: null, companiaNombre: null,
    }))).toEqual({ resultado: 'caducada', status: 410 });
    webPush.sendNotification.mockRejectedValueOnce(new Error('socket hang up'));
    expect(await push.enviarPush({ endpoint: FCM, p256dh: P256, auth: AUTH }, push.payloadPushAviso({
      id: 'x', tipo: 'ot_asignada', cantidad: 1, organismoNombre: null, companiaNombre: null,
    }))).toEqual({ resultado: 'fallo', status: null });
  });
});

describeDb('despacho y suscripciones (PostgreSQL)', () => {
  beforeEach(async () => {
    tx = await abrirTx();
    webPush.sendNotification.mockReset();
    auditMock.mockClear();
    for (const f of Object.values(logMock)) f.mockClear();
    await tx`INSERT INTO organismos_transito_config (codigo, alias, activo) VALUES (${ORG}, 'Tránsito de prueba', true)
      ON CONFLICT (codigo) DO UPDATE SET alias = EXCLUDED.alias`;
  });
  afterEach(async () => { await cerrarTx(); });

  let n = 0;
  async function usuario(): Promise<number> {
    n += 1;
    const [u] = await tx`INSERT INTO users (username, name, password_hash, role)
      VALUES (${`push15021_${Date.now().toString(36)}_${n}`}, 'Mensajero Prueba Pérez', 'h', 'mensajero') RETURNING id`;
    return Number(u!.id);
  }
  async function suscripcion(usuarioId: number, endpoint: string, o: { fallos?: number; creadaEn?: string } = {}): Promise<string> {
    const [s] = await tx`INSERT INTO flito_push_suscripciones (usuario_id, endpoint, p256dh, auth, fallos_consecutivos, creada_en)
      VALUES (${usuarioId}, ${endpoint}, ${P256}, ${AUTH}, ${o.fallos ?? 0}, ${o.creadaEn ?? '2001-01-01T00:00:00Z'}) RETURNING id`;
    return String(s!.id);
  }
  async function avisoPendiente(o: { usuarioId: number; tipo?: string; organismo?: string | null; companiaId?: number | null;
    cantidad?: number | null; proximoEn?: Date }): Promise<string> {
    const [a] = await tx`INSERT INTO flito_avisos_usuario (usuario_id, tipo, organismo_codigo, compania_id, cantidad, clave,
        push_estado, push_proximo_en)
      VALUES (${o.usuarioId}, ${o.tipo ?? 'ot_asignada'}, ${o.organismo === undefined ? ORG : o.organismo}, ${o.companiaId ?? null},
        ${o.cantidad === undefined ? 3 : o.cantidad}, ${`${o.tipo ?? 'ot_asignada'}:${Math.random()}`}, 'pendiente',
        ${(o.proximoEn ?? T0).toISOString()})
      RETURNING id`;
    return String(a!.id);
  }
  async function estado(id: string) {
    const [f] = await tx`SELECT push_estado, push_intentos, push_proximo_en FROM flito_avisos_usuario WHERE id = ${id}`;
    return {
      estado: f!.push_estado as string, intentos: Number(f!.push_intentos),
      proximoEn: f!.push_proximo_en ? new Date(f!.push_proximo_en as string).toISOString() : null,
    };
  }
  async function sus(id: string) {
    const [f] = await tx`SELECT usuario_id, fallos_consecutivos, ultimo_exito_en FROM flito_push_suscripciones WHERE id = ${id}`;
    return f ? { usuarioId: Number(f.usuario_id), fallos: Number(f.fallos_consecutivos),
      ultimoExito: f.ultimo_exito_en ? new Date(f.ultimo_exito_en as string).toISOString() : null } : null;
  }
  const rechazo = (status: number, endpoint = FCM) => new webPush.WebPushError('Received unexpected response code', status, endpoint);

  it('envío simulado: payload exacto sin PII, TTL 12 h; aviso `enviado` y la suscripción al día', async () => {
    const u = await usuario();
    const s = await suscripcion(u, FCM, { fallos: 2 });
    const a = await avisoPendiente({ usuarioId: u, tipo: 'ot_asignada', cantidad: 3 });
    webPush.sendNotification.mockResolvedValue({ statusCode: 201, body: '', headers: {} });

    const r = await despacho.despacharLotePush({ ahora: T0 });
    expect(r).toEqual({ tomados: 1, enviados: 1, sinSuscripcion: 0, reintentos: 0, fallidos: 0, suscripcionesBorradas: 0, cierresPerdidos: 0 });
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
    const [destino, cuerpo, opciones] = webPush.sendNotification.mock.calls[0]!;
    expect(destino).toEqual({ endpoint: FCM, keys: { p256dh: P256, auth: AUTH } });
    expect(JSON.parse(cuerpo as string)).toEqual({
      tipo: 'ot_asignada', cantidad: 3, nombre: 'Tránsito de prueba', ruta: '/flito/ruta', tag: `aviso-${a}`,
    });
    expect(cuerpo as string).not.toContain('Pérez'); // ni el nombre del destinatario ni ningún otro dato de persona
    expect(opciones).toEqual({ TTL: 12 * 60 * 60, urgency: 'normal', timeout: 10_000 });
    expect(await estado(a)).toEqual({ estado: 'enviado', intentos: 1, proximoEn: null });
    expect(await sus(s)).toEqual({ usuarioId: u, fallos: 0, ultimoExito: T0.toISOString() });

    // Ya enviado: el barrido siguiente no lo vuelve a tomar.
    expect((await despacho.despacharLotePush({ ahora: new Date(T0.getTime() + 60 * MIN) })).tomados).toBe(0);
  });

  it('payload con compañía: su nombre (JOIN al leer); nunca la placa ni personas', async () => {
    const u = await usuario();
    await suscripcion(u, FCM);
    const [c] = await tx`INSERT INTO clients (name, document) VALUES ('Concesionario Prueba 15021', 'T15021') RETURNING id`;
    const a = await avisoPendiente({ usuarioId: u, tipo: 'entrega_programada', organismo: null, companiaId: Number(c!.id), cantidad: 2 });
    webPush.sendNotification.mockResolvedValue({ statusCode: 201 });
    await despacho.despacharLotePush({ ahora: T0 });
    const cuerpo = JSON.parse(webPush.sendNotification.mock.calls[0]![1] as string);
    expect(cuerpo).toEqual({ tipo: 'entrega_programada', cantidad: 2, nombre: 'Concesionario Prueba 15021', ruta: '/flito/ruta', tag: `aviso-${a}` });
  });

  it('410 → la suscripción se borra; sin otra suscripción, el aviso queda `sin_suscripcion`', async () => {
    const u = await usuario();
    const s = await suscripcion(u, MOZ);
    const a = await avisoPendiente({ usuarioId: u });
    webPush.sendNotification.mockRejectedValue(rechazo(410, MOZ));
    const r = await despacho.despacharLotePush({ ahora: T0 });
    expect(r).toMatchObject({ tomados: 1, sinSuscripcion: 1, suscripcionesBorradas: 1 });
    expect(await sus(s)).toBeNull();
    expect(await estado(a)).toEqual({ estado: 'sin_suscripcion', intentos: 1, proximoEn: null });
  });

  it('404 en una y éxito en otra: se borra la caducada y el aviso queda `enviado`', async () => {
    const u = await usuario();
    const caducada = await suscripcion(u, APPLE);
    const viva = await suscripcion(u, FCM);
    const a = await avisoPendiente({ usuarioId: u });
    webPush.sendNotification.mockImplementation(async (d: { endpoint: string }) => {
      if (d.endpoint === APPLE) throw rechazo(404, APPLE);
      return { statusCode: 201 };
    });
    await despacho.despacharLotePush({ ahora: T0 });
    expect(await sus(caducada)).toBeNull();
    expect((await sus(viva))?.ultimoExito).toBe(T0.toISOString());
    expect((await estado(a)).estado).toBe('enviado');
  });

  it('sin suscripciones → `sin_suscripcion` sin llamar a `web-push`', async () => {
    const u = await usuario();
    const a = await avisoPendiente({ usuarioId: u });
    const r = await despacho.despacharLotePush({ ahora: T0 });
    expect(r).toMatchObject({ tomados: 1, sinSuscripcion: 1 });
    expect(webPush.sendNotification).not.toHaveBeenCalled();
    expect((await estado(a)).estado).toBe('sin_suscripcion');
  });

  it('reintentos a 1, 5 y 15 min y `fallido` al cuarto fallo; `fallos_consecutivos` al día', async () => {
    const u = await usuario();
    const s = await suscripcion(u, FCM);
    const a = await avisoPendiente({ usuarioId: u });
    webPush.sendNotification.mockRejectedValue(rechazo(500));
    const en = (m: number) => new Date(T0.getTime() + m * MIN);

    expect((await despacho.despacharLotePush({ ahora: en(0) })).reintentos).toBe(1);
    expect(await estado(a)).toEqual({ estado: 'pendiente', intentos: 1, proximoEn: en(1).toISOString() });
    expect((await despacho.despacharLotePush({ ahora: new Date(en(1).getTime() - 1000) })).tomados).toBe(0); // aún no

    expect((await despacho.despacharLotePush({ ahora: en(1) })).reintentos).toBe(1);
    expect(await estado(a)).toEqual({ estado: 'pendiente', intentos: 2, proximoEn: en(6).toISOString() });

    expect((await despacho.despacharLotePush({ ahora: en(6) })).reintentos).toBe(1);
    expect(await estado(a)).toEqual({ estado: 'pendiente', intentos: 3, proximoEn: en(21).toISOString() });

    expect((await despacho.despacharLotePush({ ahora: en(21) })).fallidos).toBe(1);
    expect(await estado(a)).toEqual({ estado: 'fallido', intentos: 4, proximoEn: null });
    expect(webPush.sendNotification).toHaveBeenCalledTimes(4);
    expect((await sus(s))?.fallos).toBe(4);
    expect((await despacho.despacharLotePush({ ahora: en(24 * 60) })).tomados).toBe(0); // terminal
  });

  it('arrendamiento: una fila tomada no se repite antes de 2 min; vencido, otro tomador la envía', async () => {
    const u = await usuario();
    await suscripcion(u, FCM);
    const a = await avisoPendiente({ usuarioId: u });
    // Un tomador que «muere» a mitad: toma y nunca cierra.
    const { db } = await import('../../../src/db/client.js');
    await db.execute(despacho.sentenciaTomaPush({ limite: 25, ahora: T0, hasta: new Date(T0.getTime() + despacho.ARRENDAMIENTO_PUSH_MS) }));
    expect(await estado(a)).toEqual({ estado: 'pendiente', intentos: 1, proximoEn: new Date(T0.getTime() + 2 * MIN).toISOString() });

    webPush.sendNotification.mockResolvedValue({ statusCode: 201 });
    expect((await despacho.despacharLotePush({ ahora: new Date(T0.getTime() + MIN) })).tomados).toBe(0);
    const r = await despacho.despacharLotePush({ ahora: new Date(T0.getTime() + 2 * MIN) });
    expect(r).toMatchObject({ tomados: 1, enviados: 1 });
    expect(await estado(a)).toEqual({ estado: 'enviado', intentos: 2, proximoEn: null });
  });

  it('el endpoint y las claves NUNCA llegan al logger ni a la auditoría (spy)', async () => {
    const u = await usuario();
    await suscripcion(u, FCM);
    await suscripcion(u, MOZ);
    await avisoPendiente({ usuarioId: u });
    webPush.sendNotification.mockImplementation(async (d: { endpoint: string }) => {
      throw d.endpoint === MOZ ? rechazo(410, MOZ) : rechazo(503, FCM);
    });
    await despacho.despacharLotePush({ ahora: T0 });
    // Alta y baja por HTTP (también auditan).
    expect((await request(app).post('/api/flito/avisos/push/suscripciones').set('x-usuario', String(u))
      .send({ endpoint: APPLE, keys: { p256dh: P256, auth: AUTH }, plataforma: 'ios_pwa' })).status).toBe(201);
    expect((await request(app).post('/api/flito/avisos/push/suscripciones/baja').set('x-usuario', String(u))
      .send({ endpoint: APPLE })).status).toBe(200);

    expect(logMock.warn).toHaveBeenCalled(); // el 503 se registró…
    expect(auditMock).toHaveBeenCalledTimes(2);
    // De la auditoría cuenta lo que la ruta le pasa (`entry`); el `req` de Express trae el cuerpo y no se persiste.
    const registrado = JSON.stringify([logMock.info.mock.calls, logMock.warn.mock.calls, logMock.error.mock.calls,
      logMock.debug.mock.calls, auditMock.mock.calls.map((c) => (c as unknown[]).slice(1))]);
    for (const secreto of [FCM, MOZ, APPLE, 'prueba-endpoint', P256, AUTH]) expect(registrado).not.toContain(secreto);
    expect(registrado).toContain('"status":503'); // …con su código, que sí sirve para operar
  });

  it('suscribir: 201; el mismo navegador con otro usuario cambia de dueño; la baja solo borra las propias', async () => {
    const a = await usuario();
    const b = await usuario();
    const cuerpo = { endpoint: FCM, keys: { p256dh: P256, auth: AUTH }, plataforma: 'android', expirationTime: null };
    const r1 = await request(app).post('/api/flito/avisos/push/suscripciones').set('x-usuario', String(a)).send(cuerpo);
    expect(r1.status).toBe(201);
    expect(r1.body).toEqual({ ok: true });
    const r2 = await request(app).post('/api/flito/avisos/push/suscripciones').set('x-usuario', String(b)).send(cuerpo);
    expect(r2.status).toBe(201);
    const filas = await tx`SELECT usuario_id, plataforma FROM flito_push_suscripciones WHERE endpoint = ${FCM}`;
    expect(filas.map((f) => ({ u: Number(f.usuario_id), p: f.plataforma }))).toEqual([{ u: b, p: 'android' }]);

    // La baja de A (ya no es suya) responde igual y no borra nada; la de B sí.
    const bajaA = await request(app).post('/api/flito/avisos/push/suscripciones/baja').set('x-usuario', String(a)).send({ endpoint: FCM });
    expect(bajaA.status).toBe(200);
    expect(bajaA.body).toEqual({ ok: true });
    expect((await tx`SELECT 1 FROM flito_push_suscripciones WHERE endpoint = ${FCM}`).length).toBe(1);
    const bajaB = await request(app).post('/api/flito/avisos/push/suscripciones/baja').set('x-usuario', String(b)).send({ endpoint: FCM });
    expect(bajaB.body).toEqual(bajaA.body);
    expect((await tx`SELECT 1 FROM flito_push_suscripciones WHERE endpoint = ${FCM}`).length).toBe(0);
  });

  it('tope de suscripciones por usuario: al pasarlo sale la más vieja', async () => {
    const u = await usuario();
    const ids: string[] = [];
    for (let i = 0; i < push.MAX_SUSCRIPCIONES_PUSH_POR_USUARIO; i += 1) {
      ids.push(await suscripcion(u, `${FCM}-tope-${i}`, { creadaEn: new Date(Date.UTC(2001, 0, 1 + i)).toISOString() }));
    }
    await push.suscribirPush(u, { endpoint: `${FCM}-tope-nueva`, keys: { p256dh: P256, auth: AUTH } });
    const quedan = (await tx`SELECT id FROM flito_push_suscripciones WHERE usuario_id = ${u}`).map((f) => String(f.id));
    expect(quedan).toHaveLength(push.MAX_SUSCRIPCIONES_PUSH_POR_USUARIO);
    expect(quedan).not.toContain(ids[0]);
  });

  it('RN-PU6: la purga borra las suscripciones con 5 o más fallos seguidos; las demás se quedan', async () => {
    const u = await usuario();
    const cuatro = await suscripcion(u, `${FCM}-cuatro`, { fallos: 4 });
    const cinco = await suscripcion(u, `${FCM}-cinco`, { fallos: 5 });
    expect(await push.purgarSuscripcionesFallidas()).toBeGreaterThanOrEqual(1);
    expect(await sus(cinco)).toBeNull();
    expect(await sus(cuatro)).not.toBeNull();
  });
});
