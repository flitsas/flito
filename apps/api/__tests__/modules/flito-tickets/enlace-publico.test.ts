// Épica #15202, PR 3 (§6.5, §9.2) — `/api/public/tickets/asignado` de punta a punta sobre `createApp()`, con la base en memoria: token,
// respuestas idénticas, límites, rastro obligatorio, cortes de conexión y qué ve el asignado. Las carreras están en `correos-carrera.test.ts`.
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { dbEnMemoria } from '../../helpers/db-en-memoria.js';
import { ANA, escena } from '../../helpers/tickets-escena.js';
import * as t from '../../../src/db/schema.js';

vi.mock('../../../src/db/client.js', async () => {
  const mundo = (await import('../../helpers/db-en-memoria.js')).dbEnMemoria();
  return { mundo, db: mundo.db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }) };
});
vi.mock('../../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
/** Todo lo que recibe el logger, antes de serializar ni redactar. */
const log = vi.hoisted(() => ({ recibido: [] as unknown[][] }));
vi.mock('../../../src/shared/logger.js', async (original) => {
  const { default: pino } = await import('pino');
  const logger = pino({ level: 'trace', hooks: { logMethod(args) { log.recibido.push(args); } } });
  return { ...await original<object>(), logger, loggerFor: (component: string) => logger.child({ component }) };
});
const h = vi.hoisted(() => ({ pii: vi.fn(), subir: vi.fn(), abrir: vi.fn() }));
vi.mock('../../../src/shared/pii-audit.js', async (o) => ({ ...await o<object>(), logPiiAccessOrThrow: h.pii }));
vi.mock('../../../src/shared/permisos-efectivos.js', async (o) => ({ ...await o<object>(), usuariosConFuncion: async () => [1, 2] }));
vi.mock('../../../src/services/storage.js', async (o) => ({
  ...await o<object>(), uploadEntityDocument: h.subir, removeEntityDocument: vi.fn(async () => undefined), getEntityDocumentStream: h.abrir,
}));

const { mundo } = await import('../../../src/db/client.js') as unknown as { mundo: ReturnType<typeof dbEnMemoria> };
const { PiiAccessLogError } = await import('../../../src/shared/pii-audit.js');
const { createApp } = await import('../../../src/app.js');
const app = createApp();
const RAIZ = '/api/public/tickets/asignado';
const NO_VALIDO = { error: 'Este enlace no sirve.', codigo: 'enlace_no_valido' };
const MARCA = 'MARCA-PRIVADA';
const PDF = Buffer.from('%PDF-1.4\n%%EOF');

let e: ReturnType<typeof escena>;
let x: ReturnType<ReturnType<typeof escena>['asignado']>;
let ip = 0;
/** Cada prueba sale por su propia IP: los límites viven en memoria. */
let desde = '';
const pedir = (ruta: string, cuerpo: object) => request(app).post(`${RAIZ}/${ruta}`).set('X-Forwarded-For', desde).send(cuerpo);
const adjuntar = (token: string | null, respuestaId: string, archivo = PDF, tipo = 'application/pdf') => {
  const r = request(app).post(`${RAIZ}/adjuntar?respuestaId=${respuestaId}`).set('X-Forwarded-For', desde);
  if (token) r.set('x-ticket-token', token);
  return r.attach('archivo', archivo, { filename: 'a.pdf', contentType: tipo });
};
const responder = async (token = x.token): Promise<string> => (await pedir('responder', { token, mensaje: `Listo ${MARCA}` })).body.respuestaId;
const archivo = (cambios: object) => mundo.sembrar(t.flitoTicketAdjuntos, {
  ticketId: x.id, origen: 'consola', visibilidad: 'interna', nombre: 'a.pdf', storageKey: 'k', mime: 'application/pdf', bytes: 4, sha256: randomUUID(), ...cambios,
})[0]!.id as string;

beforeEach(() => {
  e = escena(mundo);
  x = e.asignado();
  log.recibido.length = 0;
  h.pii.mockReset().mockResolvedValue(undefined);
  h.subir.mockReset().mockImplementation(async () => `flito-tickets/${randomUUID()}`);
  h.abrir.mockReset().mockImplementation(async () => Readable.from([Buffer.from('%PDF')]));
  desde = `198.51.100.${++ip}`;
});

describe('token', () => {
  it('inexistente, mal escrito, reasignado, resuelto, de alguien inactivo, revocado o enviado a un correo que ya no es el suyo: el mismo 404 en todas las rutas', async () => {
    const respuestaId = await responder();
    const reasignado = e.asignado();
    Object.assign(mundo.filas(t.flitoTickets).find((f) => f.id === reasignado.id)!, { asignableId: e.pia });
    const resuelto = e.asignado();
    Object.assign(mundo.filas(t.flitoTickets).find((f) => f.id === resuelto.id)!, { estado: 'resuelto' });
    const corregida = e.persona('Corregida');
    const aLaAnterior = e.asignado(corregida);
    const aLaAnteriorVencido = e.asignado(corregida, { venceEn: new Date(0) });
    Object.assign(mundo.filas(t.flitoTicketAsignables).find((f) => f.id === corregida)!, { correo: 'nueva@taller.test' });
    // Tiene cuenta, sin permiso: su correo se cambia en Usuarios.
    const [cuenta] = mundo.sembrar(t.users, { id: 3, name: 'Caro', email: 'caro@flit.test', role: 'admin', active: true, deletedAt: null });
    const deLaCuenta = e.asignado(e.persona('Caro', { usuarioId: 3, correo: null }));
    cuenta!.email = 'caro.nueva@flit.test';
    const malos = [
      aLaAnterior.token, aLaAnteriorVencido.token, deLaCuenta.token,
      randomBytes(32).toString('base64url'), 'corto', '', reasignado.token, resuelto.token, e.asignado(e.persona('Inactiva', { activo: false })).token,
      e.asignado(e.oscar, { revocadoEn: new Date(), motivoRevocacion: 'manual' }).token,
      // Vencido Y revocado: no dice que existió.
      e.asignado(e.oscar, { venceEn: new Date(0), revocadoEn: new Date(), motivoRevocacion: 'manual' }).token,
    ];
    for (const [i, token] of malos.entries()) {
      desde = `198.51.101.${i}`;
      const rs = [
        await pedir('consultar', { token }), await pedir('responder', { token, mensaje: 'Hola' }), await pedir('adjunto', { token, adjuntoId: randomUUID() }),
        await pedir('renovar', { token }), await adjuntar(token, respuestaId),
      ];
      for (const r of rs) expect([r.status, r.body], `caso ${i}`).toEqual([404, NO_VALIDO]);
    }
    expect(h.pii).not.toHaveBeenCalled();
    expect(h.subir).not.toHaveBeenCalled();
    expect(mundo.filas(t.flitoTicketTextos)).toHaveLength(1);
  });
  it('410 solo si venció por tiempo; ahí renovar es 202 y no dice a qué correo', async () => {
    const vencido = e.asignado(e.oscar, { venceEn: new Date(Date.now() - 1000) });
    for (const r of [await pedir('consultar', { token: vencido.token }), await pedir('responder', { token: vencido.token, mensaje: 'Hola' })]) {
      expect(r).toMatchObject({ status: 410, body: { codigo: 'enlace_vencido' } });
      expect(Object.keys(r.body).sort()).toEqual(['codigo', 'error']);
    }
    const r = await pedir('renovar', { token: vencido.token });
    expect([r.status, r.body]).toEqual([202, { ok: true }]);
    expect(mundo.filas(t.flitoTicketCorreos)).toMatchObject([{ plantilla: 'renovacion', asignableId: e.oscar, enlaceId: vencido.enlaceId }]);
    expect((await pedir('renovar', { token: vencido.token, correo: 'otro@ajeno.test' })).status).toBe(400);
    expect(await pedir('renovar', { token: x.token })).toMatchObject({ status: 409, body: { codigo: 'enlace_vigente' } });
  });
  it('no se acepta en la URL, y no llega al log ni a los encabezados de caché', async () => {
    expect((await request(app).post(`${RAIZ}/consultar?token=${x.token}`).set('X-Forwarded-For', desde).send({})).status).toBe(400);
    expect((await request(app).get(`${RAIZ}/consultar`).set('X-Forwarded-For', desde)).status).toBe(404);
    log.recibido.length = 0;
    const r = await pedir('consultar', { token: x.token });
    expect(r.headers).toMatchObject({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' });
    await adjuntar(x.token, await responder());
    h.pii.mockRejectedValue(new Error(`fallo ${MARCA}`));
    expect((await pedir('consultar', { token: x.token })).status).toBe(500);
    const visto = inspect(log.recibido.map((a) => a.map((v) => (v && typeof v === 'object' && 'err' in v ? (v as { err: unknown }).err : v))), { depth: 3 });
    expect(visto).not.toContain(x.token);
    expect(visto).not.toContain(MARCA);
  });
});

describe('consultar', () => {
  it('trae el caso y solo lo que puede ver; queda el rastro', async () => {
    for (const [tipo, visibilidad, extra] of [
      ['nota_interna', 'interna', { actorTipo: 'usuario', actorUsuarioId: ANA }], ['nota_interna', 'interna', { actorTipo: 'asignable', actorAsignableId: e.pia }],
      ['reabierto', 'interna', { actorTipo: 'usuario', actorUsuarioId: ANA }], ['respuesta_publica', 'publica', { actorTipo: 'usuario', actorUsuarioId: ANA }],
    ] as const) {
      const [texto] = mundo.sembrar(t.flitoTicketTextos, { ticketId: x.id, cuerpo: visibilidad === 'publica' ? 'Lo vemos' : MARCA });
      mundo.sembrar(t.flitoTicketEventos, { ticketId: x.id, tipo, visibilidad, textoId: texto!.id, ...extra });
    }
    const ocultos = [archivo({}), archivo({ origen: 'asignado', visibilidad: 'asignado', asignableId: e.pia }), archivo({ origen: 'api', retiradoEn: new Date() })];
    const visibles = [archivo({ origen: 'api' }), archivo({ origen: 'asignado', visibilidad: 'asignado', asignableId: e.oscar })];
    await responder();
    const r = await pedir('consultar', { token: x.token });
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['adjuntos', 'creadoEn', 'detalle', 'estado', 'instruccion', 'modulo', 'numero', 'prioridad',
      'respuestas', 'sistema', 'submodulo', 'titulo', 'venceEn']);
    expect(r.body.adjuntos.map((a: { id: string }) => a.id).sort()).toEqual([...visibles].sort());
    expect(r.body.respuestas.map((a: { de: string }) => a.de)).toEqual(['equipo', 'usted']);
    expect(r.text).not.toMatch(/Persona Cliente|persona@cliente|Ana|Pia/);
    expect(r.text.match(/MARCA/g)).toHaveLength(1); // La suya.
    expect(h.pii.mock.calls[0]![1]).toMatchObject({ resourceTipo: 'flito_ticket', resourceId: x.numero, accion: 'read' });
    expect(JSON.stringify(h.pii.mock.calls[0]![1])).not.toContain(MARCA);
    for (const id of ocultos) expect(await pedir('adjunto', { token: x.token, adjuntoId: id })).toMatchObject({ status: 404, body: NO_VALIDO });
    expect(h.abrir).not.toHaveBeenCalled();
    const ajeno = archivo({ ticketId: e.asignado().id, origen: 'api' });
    expect((await pedir('adjunto', { token: x.token, adjuntoId: ajeno })).status).toBe(404);
  });
  it('si el acceso no se puede registrar: 503 sin datos, y el archivo abierto se cierra', async () => {
    const adjuntoId = archivo({ origen: 'api' });
    const stream = new Readable({ read() { /* solo se cierra si alguien lo cierra */ } });
    h.abrir.mockResolvedValue(stream);
    h.pii.mockRejectedValue(new PiiAccessLogError('sin rastro'));
    for (const r of [await pedir('consultar', { token: x.token }), await pedir('adjunto', { token: x.token, adjuntoId })]) {
      expect(r).toMatchObject({ status: 503, body: { codigo: 'no_disponible' } });
      expect(Object.keys(r.body).sort()).toEqual(['codigo', 'error']);
    }
    expect(stream.destroyed).toBe(true);
  });
});

describe('archivos', () => {
  it('descarga: siempre como adjunto, sin que el navegador adivine el tipo', async () => {
    const r = await pedir('adjunto', { token: x.token, adjuntoId: archivo({ origen: 'cliente' }) });
    expect(r.status).toBe(200);
    expect(r.headers).toMatchObject({ 'content-type': 'application/pdf', 'x-content-type-options': 'nosniff', 'content-disposition': expect.stringMatching(/^attachment; /) });
    expect(h.pii.mock.calls[0]![1]).toMatchObject({ accion: 'export', resourceId: x.numero });
  });
  /** Descarga y deja a la prueba decidir qué pasa mientras se registra el acceso. */
  async function descargar(durante: (cliente: http.ClientRequest, cerrada: Promise<unknown>) => Promise<unknown>) {
    const stream = new Readable({ read() { /* no entrega nada */ } });
    h.abrir.mockResolvedValue(stream);
    let registrar!: () => void;
    h.pii.mockReturnValue(new Promise<void>((r) => { registrar = r; }));
    const cuerpo = JSON.stringify({ token: x.token, adjuntoId: archivo({ origen: 'api' }) });
    const servidor = app.listen(0, '127.0.0.1');
    await new Promise((r) => { servidor.once('listening', r); });
    const cerrada = new Promise((r) => { servidor.once('connection', (s) => { s.once('close', r); }); });
    const cliente = http.request({ port: (servidor.address() as AddressInfo).port, host: '127.0.0.1', path: `${RAIZ}/adjunto`, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(cuerpo), 'X-Forwarded-For': desde } });
    cliente.on('error', () => undefined);
    cliente.end(cuerpo);
    try {
      await vi.waitFor(() => { expect(h.pii).toHaveBeenCalled(); });
      await durante(cliente, cerrada);
      registrar();
      await vi.waitFor(() => { expect(stream.destroyed).toBe(true); });
    } finally { servidor.closeAllConnections(); servidor.close(); }
    return { stream, cerrada };
  }
  it('si el cliente corta mientras se registra el acceso, el archivo se cierra', () => descargar(async (cliente, cerrada) => {
    cliente.destroy();
    await cerrada;
    await new Promise(setImmediate);
  }));
  it('si el almacenamiento falla mientras se registra el acceso, el proceso sigue y la conexión se cierra', async () => {
    const { cerrada } = await descargar(async () => {
      (await h.abrir.mock.results[0]!.value as Readable).destroy(new Error('se cayó'));
      await new Promise(setImmediate);
    });
    await cerrada;
  });
  it('201 sin decir el id; repetido, 200; otro distinto, 409. Queda ligado a su respuesta y solo lo ve él', async () => {
    const respuestaId = await responder();
    const r = await adjuntar(x.token, respuestaId);
    expect([r.status, r.body]).toEqual([201, { repetido: false }]);
    expect((await adjuntar(x.token, respuestaId)).status).toBe(200);
    expect(await adjuntar(x.token, respuestaId, Buffer.from('%PDF-1.4\n% otro'))).toMatchObject({ status: 409, body: { codigo: 'respuesta_con_archivo' } });
    expect(mundo.filas(t.flitoTicketAdjuntos)).toMatchObject([{ origen: 'asignado', visibilidad: 'asignado', asignableId: e.oscar, eventoId: respuestaId }]);
    expect(await adjuntar(x.token, await responder(), PDF, 'image/png')).toMatchObject({ status: 415, body: { codigo: 'archivo_no_valido' } });
  });
  it('solo a una respuesta suya de este ticket', async () => {
    const ajena = await responder(e.asignado().token);
    const [nota] = mundo.sembrar(t.flitoTicketEventos, { ticketId: x.id, tipo: 'nota_interna', visibilidad: 'interna', actorTipo: 'usuario', actorUsuarioId: ANA });
    for (const id of [ajena, nota!.id as string, randomUUID()]) expect(await adjuntar(x.token, id)).toMatchObject({ status: 404, body: NO_VALIDO });
    expect(h.subir).not.toHaveBeenCalled();
  });
  it('con un token que no sirve se responde sin esperar el archivo: 10 MB anunciados y sin enviar', async () => {
    const servidor = app.listen(0, '127.0.0.1');
    await new Promise((r) => { servidor.once('listening', r); });
    try {
      const status = await new Promise((ok, no) => {
        const r = http.request({ port: (servidor.address() as AddressInfo).port, host: '127.0.0.1', method: 'POST', path: `${RAIZ}/adjuntar?respuestaId=${randomUUID()}`,
          headers: { 'Content-Type': 'multipart/form-data; boundary=L', 'Content-Length': 10_000_000, 'X-Forwarded-For': desde, 'x-ticket-token': randomBytes(32).toString('base64url') } },
        (res) => { ok(res.statusCode); r.destroy(); });
        r.on('error', no);
        r.write('--L\r\nContent-Disposition: form-data; name="archivo"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF');
        setTimeout(ok, 1500, 'esperó el archivo').unref();
      });
      expect(status).toBe(404);
    } finally { servidor.closeAllConnections(); servidor.close(); }
  });
});

describe('límites por IP y minuto', () => {
  it.each([['consultar', 30], ['responder', 5], ['adjunto', 20], ['renovar', 5], ['adjuntar', 5]] as const)('%s: %i; cuenta también los tokens que no sirven', async (ruta, max) => {
    const token = randomBytes(32).toString('base64url');
    const uno = () => (ruta === 'adjuntar' ? adjuntar(token, randomUUID())
      : pedir(ruta, { token, ...ruta === 'responder' ? { mensaje: 'Hola' } : ruta === 'adjunto' ? { adjuntoId: randomUUID() } : {} }));
    for (let i = 0; i < 3; i++) expect((await pedir(ruta, { mal: 'formado' })).status, 'mal formado').toBeGreaterThanOrEqual(400); // No gasta cupo.
    for (let i = 0; i < max; i++) expect((await uno()).status, `${i}`).toBe(404);
    expect(await uno()).toMatchObject({ status: 429, body: { codigo: 'limite_superado' } });
    desde = '198.51.102.250';
    expect((await uno()).status).toBe(404);
  });
});
