// Épica #15202 (§6.2, §6.3) — `/api/integracion/tickets/v1` de punta a punta sobre `createApp()`, con la base en memoria: credencial,
// alcance, límites, contrato de errores, pertenencia y concurrencia. Aquí muere quien quite una condición; el CI no tiene PostgreSQL.
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm';
import request from 'supertest';
import type { dbEnMemoria } from '../../helpers/db-en-memoria.js';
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
const almacen = vi.hoisted(() => ({ subir: vi.fn(), borrar: vi.fn() }));
vi.mock('../../../src/services/storage.js', async (o) => ({
  ...await o<object>(), uploadEntityDocument: almacen.subir, removeEntityDocument: almacen.borrar,
}));

const { mundo } = await import('../../../src/db/client.js') as unknown as { mundo: ReturnType<typeof dbEnMemoria> };
const { hashSecreto } = await import('../../../src/modules/flito-tickets/flito-tickets.credenciales.js');
const { tomarCupo } = await import('../../../src/modules/flito-tickets/flito-tickets.adjuntos.js');
const { createApp } = await import('../../../src/app.js');
const app = createApp();
const RAIZ = '/api/integracion/tickets/v1';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const pdf = (n: number | string) => Buffer.from(`%PDF-1.4\n% archivo ${n}\n%%EOF`);
const MARCA = 'MARCA-PRIVADA';
const CUERPO = {
  titulo: `No abre el SOAT ${MARCA}`, detalle: `Sale un error al abrir la pantalla ${MARCA}.`,
  reportante: { nombre: `Persona ${MARCA}`, correo: 'marca@privada.co', telefono: '3000000000' },
};
const TODOS = ['tickets:crear', 'tickets:consultar', 'adjuntos:subir'];
const DIA = 86_400_000;

const sistema = (cambios: object = {}) => mundo.sembrar(t.flitoTicketSistemas, { codigo: `s-${randomUUID().slice(0, 8)}`, nombre: 'Producto', ...cambios })[0]!.id as string;
/** Los secretos se generan al correr: no hay ninguno escrito en el repo. */
function credencial(sistemaId: string, cambios: object = {}): string {
  const secreto = `flk_dev_${randomBytes(32).toString('base64url')}`;
  mundo.sembrar(t.flitoTicketCredenciales, {
    sistemaId, etiqueta: 'Prueba', pista: secreto.slice(-4), secretoHash: hashSecreto(secreto), alcances: TODOS,
    venceEn: new Date(Date.now() + DIA), creadaPorId: 1, ...cambios,
  });
  return secreto;
}
let ip = 0;
/** Cada prueba sale por su propia IP: los límites viven en memoria y se comparten en el proceso. */
let desde = '';
const crear = (secreto: string, cuerpo: object | string = CUERPO, clave: string = randomUUID()) => request(app).post(`${RAIZ}/tickets`)
  .set({ Authorization: `Bearer ${secreto}`, 'Idempotency-Key': clave, 'X-Forwarded-For': desde, 'Content-Type': 'application/json' }).send(cuerpo as object);
const consultar = (secreto: string, numero: number | string) => request(app).get(`${RAIZ}/tickets/${numero}`)
  .set({ Authorization: `Bearer ${secreto}`, 'X-Forwarded-For': desde });
const adjuntar = (secreto: string, numero: number, archivo: Buffer, tipo = 'application/pdf', nombre = 'factura.pdf') =>
  request(app).post(`${RAIZ}/tickets/${numero}/adjuntos`).set({ Authorization: `Bearer ${secreto}`, 'X-Forwarded-For': desde })
    .attach('archivo', archivo, { filename: nombre, contentType: tipo });
const enElLog = () => inspect(log.recibido, { depth: Infinity, showHidden: true });

let producto: string;
let clave: string;
beforeEach(() => {
  mundo.vaciar();
  log.recibido.length = 0;
  almacen.subir.mockReset().mockImplementation(async () => `flito-tickets/${randomUUID()}`);
  almacen.borrar.mockReset().mockResolvedValue(undefined);
  desde = `203.0.113.${++ip}`;
  mundo.sembrar(t.flitoTicketPrioridades, { codigo: 'media', nombre: 'Media', horasAns: 24, porDefecto: true });
  mundo.sembrar(t.flitoTicketTipos, { codigo: 'incidente', nombre: 'Incidente' });
  producto = sistema();
  clave = credencial(producto);
});

describe('credencial', () => {
  it('inexistente, vencida, revocada, de un sistema suspendido, mal formada y ausente: el mismo 401, sin leer el cuerpo', async () => {
    const malas = [
      `Bearer flk_dev_${randomBytes(32).toString('base64url')}`,
      `Bearer ${credencial(producto, { venceEn: new Date(Date.now() - 1000) })}`,
      `Bearer ${credencial(producto, { revocadaEn: new Date(), revocadaPorId: 1 })}`,
      `Bearer ${credencial(sistema({ activo: false }))}`,
      'Bearer algo', `Basic ${clave}`, undefined,
    ];
    for (const [i, cabecera] of malas.entries()) {
      const r = request(app).post(`${RAIZ}/tickets`).set({ 'X-Forwarded-For': desde, 'Content-Type': 'application/json' });
      if (cabecera) r.set('Authorization', cabecera);
      const res = await r.send('{ esto no es json');
      expect(res.status, `caso ${i}`).toBe(401);
      expect(res.body, `caso ${i}`).toEqual({ error: 'La credencial no es válida.', codigo: 'credencial_invalida' });
      expect(res.headers['www-authenticate']).toBe('Bearer');
    }
    expect(mundo.filas(t.flitoTickets)).toEqual([]);
  });
  it('revocar tiene efecto en la petición siguiente', async () => {
    expect((await crear(clave)).status).toBe(201);
    Object.assign(mundo.filas(t.flitoTicketCredenciales)[0]!, { revocadaEn: new Date(), revocadaPorId: 1 });
    expect((await crear(clave)).status).toBe(401);
  });
  it('una sesión de usuario no sirve aquí, ni una credencial de sistema en la consola', async () => {
    expect((await consultar('sesion.de.usuario', 1)).status).toBe(401);
    expect((await request(app).post('/api/flito/tickets/buscar').set('Authorization', `Bearer ${clave}`).send({})).status).toBe(401);
  });
  it('cada operación exige su alcance: con los otros dos, 403', async () => {
    const { body: { numero } } = await crear(clave);
    const con = (alcance: string) => credencial(producto, { alcances: TODOS.filter((a) => a !== alcance) });
    const respuestas = [
      await crear(con('tickets:crear')), await consultar(con('tickets:consultar'), numero), await adjuntar(con('adjuntos:subir'), numero, PNG, 'image/png'),
    ];
    for (const r of respuestas) expect(r).toMatchObject({ status: 403, body: { codigo: 'alcance_insuficiente' } });
    expect(mundo.filas(t.flitoTickets)).toHaveLength(1);
    expect(almacen.subir).not.toHaveBeenCalled();
  });
  it('el último uso se anota como mucho una vez por hora', async () => {
    const fila = mundo.filas(t.flitoTicketCredenciales)[0]!;
    await consultar(clave, 1);
    const primero = fila.ultimoUsoEn;
    expect(primero).toBeInstanceOf(Date);
    await consultar(clave, 1);
    expect(fila.ultimoUsoEn).toBe(primero);
    fila.ultimoUsoEn = new Date(Date.now() - 2 * 3_600_000);
    await consultar(clave, 1);
    expect((fila.ultimoUsoEn as Date).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });
});

describe('límites', () => {
  it('por sistema, no por credencial: dos claves vigentes no lo duplican, y otro sistema no lo gasta', async () => {
    const id = sistema({ limitePorMinuto: 3 });
    const [a, b] = [credencial(id), credencial(id)];
    expect([(await crear(a)).status, (await crear(b)).status, (await crear(a)).status]).toEqual([201, 201, 201]);
    for (const k of [a, b]) expect(await crear(k)).toMatchObject({ status: 429, body: { codigo: 'limite_superado' }, headers: { 'retry-after': expect.any(String) } });
    expect((await crear(clave)).status).toBe(201);
  });
  it('20 fallos por minuto e IP; el 21 es 429 y una credencial válida de esa misma IP sigue entrando', async () => {
    const mala = `flk_dev_${randomBytes(32).toString('base64url')}`;
    for (let i = 0; i < 20; i++) expect((await consultar(mala, 1)).status).toBe(401);
    expect(await consultar(mala, 1)).toMatchObject({ status: 429, body: { codigo: 'limite_superado' } });
    expect((await crear(clave)).status).toBe(201);
  });
  it('50 creaciones válidas simultáneas por la misma IP entran todas, con números distintos', async () => {
    const rs = await Promise.all(Array.from({ length: 50 }, () => crear(clave)));
    expect(rs.map((r) => r.status)).toEqual(Array(50).fill(201));
    expect(new Set(rs.map((r) => r.body.numero)).size).toBe(50);
  });
  it('el tope de 500 por IP del resto de la API no se aplica aquí', async () => {
    const otra = credencial(sistema());
    for (let i = 0; i < 26; i++) {
      const rs = await Promise.all(Array.from({ length: 20 }, (_x, j) => consultar(j % 2 ? clave : otra, 1)));
      expect(rs.map((r) => r.status)).toEqual(Array(20).fill(404));
    }
  });
});

describe('crear', () => {
  it('201 con lo que dice el contrato; origen, sistema, canal y credencial salen de la credencial', async () => {
    const r = await crear(clave, CUERPO, 'pedido-0001');
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ numero: 100001, estado: 'recibido', creadoEn: expect.any(String), repetido: false, avisos: [] });
    expect(mundo.filas(t.flitoTickets)[0]).toMatchObject({
      origenId: producto, sistemaId: producto, canal: 'api', creadoPorId: null, credencialId: mundo.filas(t.flitoTicketCredenciales)[0]!.id,
      claveIdempotencia: 'api:pedido-0001', prioridad: 'media',
    });
    expect(mundo.filas(t.flitoTicketEventos)).toMatchObject([{ tipo: 'creado', actorTipo: 'sistema' }]);
  });
  it('devuelve el `x-request-id` recibido si es un UUID; si no, uno propio', async () => {
    const id = randomUUID();
    expect((await crear(clave).set('X-Request-Id', id)).headers['x-request-id']).toBe(id);
    const propio = (await crear(clave).set('X-Request-Id', MARCA)).headers['x-request-id'];
    expect(propio).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('la misma clave devuelve el mismo ticket; con otro contenido, 409; otro sistema puede usar la misma', async () => {
    const { body: { numero } } = await crear(clave, CUERPO, 'pedido-0001');
    expect(await crear(clave, CUERPO, 'pedido-0001')).toMatchObject({ status: 200, body: { numero, repetido: true } });
    expect(await crear(clave, { ...CUERPO, tipo: 'incidente' }, 'pedido-0001')).toMatchObject({ status: 409, body: { codigo: 'clave_reutilizada' } });
    expect((await crear(credencial(sistema()), CUERPO, 'pedido-0001')).status).toBe(201);
    expect(mundo.filas(t.flitoTickets)).toHaveLength(2);
  });
  it('dos creaciones simultáneas con la misma clave dejan un solo ticket', async () => {
    const rs = await Promise.all([crear(clave, CUERPO, 'pedido-0001'), crear(clave, CUERPO, 'pedido-0001')]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(rs[0]!.body.numero).toBe(rs[1]!.body.numero);
    expect(mundo.filas(t.flitoTickets)).toHaveLength(1);
    expect(mundo.filas(t.flitoTicketEventos)).toHaveLength(1);
  });
  it('un tipo desconocido entra con aviso; uno conocido queda clasificado', async () => {
    expect((await crear(clave, { ...CUERPO, tipo: 'Algo raro' })).body.avisos).toEqual(['tipo_desconocido']);
    expect((await crear(clave, { ...CUERPO, tipo: 'Incidente' })).body.avisos).toEqual([]);
    expect(mundo.filas(t.flitoTickets).map((x) => x.tipoId)).toEqual([null, mundo.filas(t.flitoTicketTipos)[0]!.id]);
  });
  it('el NIT enlaza una compañía vigente; una eliminada o desconocida se ignora', async () => {
    mundo.sembrar(t.clients, { id: 41, document: '900123456', deletedAt: null }, { id: 42, document: '900999999', deletedAt: new Date() });
    for (const clienteNit of ['900.123.456', '900999999', '1']) expect((await crear(clave, { ...CUERPO, clienteNit })).status).toBe(201);
    expect(mundo.filas(t.flitoTickets).map((x) => x.companiaId)).toEqual([41, null, null]);
  });
  it('400: `prioridad` y otros campos de más, clave ausente o inválida, datos cortos. Nunca se repite lo recibido', async () => {
    for (const extra of [{ prioridad: 'alta' }, { origenId: producto }, { [MARCA]: 1 }]) {
      const r = await crear(clave, { ...CUERPO, ...extra });
      expect(r).toMatchObject({ status: 400, body: { codigo: 'campo_invalido', error: 'La solicitud trae campos que no se admiten.' } });
      expect(r.text).not.toContain(MARCA);
    }
    const corto = await crear(clave, { ...CUERPO, reportante: { nombre: MARCA, correo: MARCA } });
    expect(corto).toMatchObject({ status: 400, body: { campo: 'reportante.correo' } });
    expect(corto.text).not.toContain(MARCA);
    expect(await crear(clave, CUERPO, 'corta')).toMatchObject({ status: 400, body: { campo: 'Idempotency-Key' } });
    expect((await request(app).post(`${RAIZ}/tickets`).set({ Authorization: `Bearer ${clave}`, 'X-Forwarded-For': desde }).send(CUERPO)).body.campo).toBe('Idempotency-Key');
    expect(mundo.filas(t.flitoTickets)).toEqual([]);
  });
  it('400 si no es JSON, 413 por encima de 64 KB, 415 con otro tipo', async () => {
    const roto = await crear(clave, `{ "titulo": "${MARCA}`);
    expect(roto).toMatchObject({ status: 400, body: { codigo: 'campo_invalido' } });
    expect(roto.text).not.toContain(MARCA);
    expect(await crear(clave, { ...CUERPO, detalle: 'x'.repeat(66_000) })).toMatchObject({ status: 413, body: { codigo: 'cuerpo_muy_grande' } });
    expect(await crear(clave, 'a=1').set('Content-Type', 'text/plain')).toMatchObject({ status: 415, body: { codigo: 'tipo_no_admitido' } });
  });
});

describe('canal', () => {
  it('solo reporta sobre sus sistemas autorizados y activos; los demás no indican sistema', async () => {
    const canal = sistema({ esCanal: true });
    const [suyo, ajeno, inactivo] = [sistema({ codigo: 'suyo' }), sistema({ codigo: 'ajeno' }), sistema({ codigo: 'inactivo', activo: false })];
    mundo.sembrar(t.flitoTicketSistemaDestinos, { canalId: canal, sistemaId: suyo }, { canalId: canal, sistemaId: inactivo }, { canalId: producto, sistemaId: ajeno });
    const k = credencial(canal);
    expect((await crear(k, { ...CUERPO, sistema: 'suyo' })).status).toBe(201);
    expect(mundo.filas(t.flitoTickets)[0]).toMatchObject({ origenId: canal, sistemaId: suyo });
    for (const s of ['ajeno', 'inactivo', 'no-existe']) {
      expect(await crear(k, { ...CUERPO, sistema: s })).toMatchObject({ status: 400, body: { campo: 'sistema', error: 'Ese sistema no está entre los autorizados para esta credencial.' } });
    }
    expect((await crear(k)).body.campo).toBe('sistema');
    expect((await crear(clave, { ...CUERPO, sistema: 'suyo' })).body.campo).toBe('sistema');
    expect(mundo.filas(t.flitoTickets)).toHaveLength(1);
  });
});

describe('consultar', () => {
  it('cuatro campos y ninguno más', async () => {
    const { body: { numero } } = await crear(clave);
    const r = await consultar(clave, numero);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ numero, estado: 'recibido', creadoEn: expect.any(String), resueltoEn: null });
  });
  it('el de otro sistema responde lo mismo que uno que no existe, al consultar y al adjuntar', async () => {
    const { body: { numero } } = await crear(clave);
    const otra = credencial(sistema());
    const [ajeno, inexistente, malEscrito] = [await consultar(otra, numero), await consultar(otra, 999_999), await consultar(otra, 'abc')];
    expect(ajeno.status).toBe(404);
    expect(ajeno.body).toEqual(inexistente.body);
    expect(malEscrito.body).toEqual(inexistente.body);
    const alAdjuntar = [await adjuntar(otra, numero, PNG, 'image/png'), await adjuntar(otra, 999_999, PNG, 'image/png')];
    expect(alAdjuntar.map((r) => [r.status, r.body])).toEqual([[404, inexistente.body], [404, inexistente.body]]);
    expect(almacen.subir).not.toHaveBeenCalled();
  });
  it('una ruta que no existe es 404 del contrato, y sin credencial, 401', async () => {
    const r = await request(app).get(`${RAIZ}/otra`).set({ Authorization: `Bearer ${clave}`, 'X-Forwarded-For': desde });
    expect(r).toMatchObject({ status: 404, body: { codigo: 'no_encontrado' } });
    expect((await request(app).get(`${RAIZ}/otra`).set('X-Forwarded-For', desde)).status).toBe(401);
  });
});

describe('adjuntos', () => {
  let numero: number;
  beforeEach(async () => { numero = (await crear(clave)).body.numero; });

  it('201 y evento; el mismo archivo, 200 con el mismo id y sin volver a subirlo', async () => {
    const r = await adjuntar(clave, numero, PNG, 'image/png', 'pantalla.png');
    expect(r).toMatchObject({ status: 201, body: { repetido: false } });
    expect(mundo.filas(t.flitoTicketAdjuntos)).toMatchObject([{ origen: 'api', mime: 'image/png', visibilidad: 'interna', bytes: PNG.length }]);
    expect(mundo.filas(t.flitoTicketEventos).at(-1)).toMatchObject({ tipo: 'adjunto', valorNuevo: r.body.id });
    expect(await adjuntar(clave, numero, PNG, 'image/png', 'otra.png')).toMatchObject({ status: 200, body: { id: r.body.id, repetido: true } });
    expect(almacen.subir).toHaveBeenCalledTimes(1);
  });
  it('415: el tipo se decide por los bytes y tiene que ser el declarado', async () => {
    for (const [archivo, tipo] of [[PNG, 'application/pdf'], [Buffer.from('MZ ejecutable'), 'application/pdf'], [Buffer.from('<svg/>'), 'image/svg+xml'], [Buffer.alloc(0), 'image/png']] as const) {
      expect(await adjuntar(clave, numero, archivo, tipo)).toMatchObject({ status: 415, body: { codigo: 'tipo_no_admitido' } });
    }
    expect(almacen.subir).not.toHaveBeenCalled();
  });
  it('413 por encima de 10 MB; 400 sin archivo, con dos o en otra parte', async () => {
    expect(await adjuntar(clave, numero, Buffer.concat([pdf(1), Buffer.alloc(10 * 1024 * 1024)]))).toMatchObject({ status: 413, body: { codigo: 'archivo_muy_grande' } });
    const con = () => request(app).post(`${RAIZ}/tickets/${numero}/adjuntos`).set({ Authorization: `Bearer ${clave}`, 'X-Forwarded-For': desde });
    const opciones = { filename: `${MARCA}.pdf`, contentType: 'application/pdf' };
    for (const r of [await con(), await con().attach('otra', pdf(1), opciones), await con().attach('archivo', pdf(1), opciones).attach('archivo', pdf(2), opciones)]) {
      expect(r).toMatchObject({ status: 400, body: { codigo: 'campo_invalido', campo: 'archivo' } });
      expect(r.text).not.toContain(MARCA);
    }
    expect(almacen.subir).not.toHaveBeenCalled();
  });
  it('con cuatro, dos cargas simultáneas de archivos distintos dejan cinco: la que pierde es 409 y su objeto se borra', async () => {
    for (let i = 0; i < 4; i++) expect((await adjuntar(clave, numero, pdf(i))).status).toBe(201);
    // Las dos leen «hay cuatro» antes de que ninguna escriba: solo el bloqueo del ticket evita la sexta.
    let juntas!: () => void;
    const ambas = new Promise<void>((r) => { juntas = r; });
    let van = 0;
    almacen.subir.mockImplementation(async () => { const k = `flito-tickets/carrera-${++van}`; if (van === 2) juntas(); await ambas; return k; });
    const rs = await Promise.all([adjuntar(clave, numero, pdf('a')), adjuntar(clave, numero, pdf('b'))]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(rs.find((r) => r.status === 409)!.body.codigo).toBe('adjuntos_completos');
    const guardados = mundo.filas(t.flitoTicketAdjuntos);
    expect(guardados).toHaveLength(5);
    const suelta = ['flito-tickets/carrera-1', 'flito-tickets/carrera-2'].find((k) => !guardados.some((g) => g.storageKey === k));
    expect(almacen.borrar.mock.calls).toEqual([[suelta]]);
    expect(mundo.filas(t.flitoStorageBorradosPendientes)).toMatchObject([{ storageKey: null, origen: 'flito-tickets', resueltoEn: expect.any(Date) }]);
    // Lleno, repetir uno sigue devolviendo el que está; otro ni se sube.
    almacen.subir.mockClear();
    expect((await adjuntar(clave, numero, pdf(0))).status).toBe(200);
    expect((await adjuntar(clave, numero, pdf('c'))).status).toBe(409);
    expect(almacen.subir).not.toHaveBeenCalled();
  });
  it('si el ticket se resuelve mientras sube, 409 y el objeto se borra', async () => {
    almacen.subir.mockImplementation(async () => { mundo.filas(t.flitoTickets)[0]!.estado = 'resuelto'; return 'flito-tickets/tarde'; });
    expect(await adjuntar(clave, numero, PNG, 'image/png')).toMatchObject({ status: 409, body: { codigo: 'ticket_resuelto' } });
    expect(mundo.filas(t.flitoTicketAdjuntos)).toEqual([]);
    expect(almacen.borrar).toHaveBeenCalledWith('flito-tickets/tarde');
    // Ya resuelto, ni se lee el archivo.
    almacen.subir.mockClear();
    expect((await adjuntar(clave, numero, PNG, 'image/png')).status).toBe(409);
    expect(almacen.subir).not.toHaveBeenCalled();
  });
  it('si el almacenamiento falla, 500 sin dejar fila; el estado HTTP y el mensaje del proveedor no salen', async () => {
    almacen.subir.mockRejectedValue(Object.assign(new Error(MARCA), { status: 403, code: 'AccessDenied' }));
    const r = await adjuntar(clave, numero, PNG, 'image/png');
    expect(r).toMatchObject({ status: 500, body: { codigo: 'error_interno' } });
    expect(r.text + enElLog()).not.toContain(MARCA);
    expect([mundo.filas(t.flitoTicketAdjuntos), mundo.filas(t.flitoStorageBorradosPendientes)]).toEqual([[], []]);
    almacen.subir.mockResolvedValue('flito-tickets/otra');
    expect((await adjuntar(clave, numero, PNG, 'image/png')).status).toBe(201);
  });
  it('con un error incierto de la base el objeto se encola y NO se borra: puede estar referenciado', async () => {
    const original = mundo.db.transaction;
    mundo.db.transaction = (() => Promise.reject(new DrizzleQueryError(`insert ${MARCA}`, [MARCA, 'marca@privada.co'], new Error(MARCA)))) as never;
    try {
      const r = await adjuntar(clave, numero, PNG, 'image/png', `${MARCA}.png`);
      expect(r).toMatchObject({ status: 500, body: { error: 'No se pudo completar. Intente de nuevo.', codigo: 'error_interno' } });
    } finally { mundo.db.transaction = original; }
    expect(almacen.borrar).not.toHaveBeenCalled();
    expect(mundo.filas(t.flitoStorageBorradosPendientes)).toMatchObject([{ resueltoEn: null }]);
    expect(enElLog()).not.toMatch(/MARCA|marca@privada/);
  });
});

describe('sin leer el cuerpo', () => {
  let servidor: http.Server;
  const abiertas: http.ClientRequest[] = [];
  beforeAll(async () => { servidor = app.listen(0, '127.0.0.1'); await new Promise((r) => { servidor.once('listening', r); }); });
  afterAll(async () => { for (const r of abiertas) r.destroy(); servidor.closeAllConnections(); await new Promise((r) => { servidor.close(r); }); });

  /** Anuncia 5 MB y manda solo el principio: quien espere el cuerpo completo no responde. */
  function anunciar(ruta: string, secreto: string, tipo: string) {
    const r = http.request({
      port: (servidor.address() as AddressInfo).port, host: '127.0.0.1', method: 'POST', path: `${RAIZ}${ruta}`,
      headers: { Authorization: `Bearer ${secreto}`, 'X-Forwarded-For': desde, 'Idempotency-Key': randomUUID(), 'Content-Type': tipo, 'Content-Length': 5_000_000 },
    });
    abiertas.push(r);
    r.on('error', () => { /* se cortan al terminar */ });
    r.write('--limite\r\nContent-Disposition: form-data; name="archivo"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4');
    return { r, estado: new Promise<number>((ok) => { r.on('response', (res) => { res.resume(); ok(res.statusCode!); }); }) };
  }
  const MULTIPART = 'multipart/form-data; boundary=limite';
  const lleno = (quien: string) => { const s = tomarCupo(quien); s?.(); return s === null; };

  it('con dos subidas lentas abiertas, la tercera es 429; al cortarse las otras, el cupo vuelve', async () => {
    const { body: { numero } } = await crear(clave);
    const lentas = [1, 2].map(() => anunciar(`/tickets/${numero}/adjuntos`, clave, MULTIPART));
    await vi.waitFor(() => { expect(lleno(`sistema:${producto}`)).toBe(true); });
    expect(await anunciar(`/tickets/${numero}/adjuntos`, credencial(producto), MULTIPART).estado).toBe(429);
    for (const { r } of lentas) r.destroy();
    await vi.waitFor(() => { expect(lleno(`sistema:${producto}`)).toBe(false); });
    expect((await adjuntar(clave, numero, PNG, 'image/png')).status).toBe(201);
  });
  it('401, 403, 429 por límite y 404 responden antes de recibirlo', async () => {
    const mala = `flk_dev_${randomBytes(32).toString('base64url')}`;
    const id = sistema({ limitePorMinuto: 1 });
    const unica = credencial(id);
    await crear(unica);
    expect(await anunciar('/tickets', mala, 'application/json').estado).toBe(401);
    expect(await anunciar('/tickets', credencial(producto, { alcances: ['tickets:consultar'] }), 'application/json').estado).toBe(403);
    expect(await anunciar('/tickets', unica, 'application/json').estado).toBe(429);
    expect(await anunciar('/tickets/999999/adjuntos', clave, MULTIPART).estado).toBe(404);
  });
});

describe('el log', () => {
  it('ni el secreto, ni su hash, ni los datos de quien reporta llegan al log, tampoco en un error interno', async () => {
    const mala = `flk_dev_${randomBytes(32).toString('base64url')}`;
    const { body: { numero } } = await crear(clave);
    await crear(mala);
    await crear(clave, { ...CUERPO, prioridad: 'alta' });
    await crear(clave, `{ "titulo": "${MARCA}`);
    await adjuntar(clave, numero, PNG, 'image/png', `${MARCA}.png`);
    const original = mundo.db.transaction;
    mundo.db.transaction = (() => Promise.reject(new DrizzleQueryError(`insert ${MARCA}`, [MARCA, 'marca@privada.co'], Object.assign(new Error(MARCA), { code: '22008' })))) as never;
    try {
      const r = await crear(clave);
      expect(r).toMatchObject({ status: 500, body: { codigo: 'error_interno' } });
      expect(r.text).not.toContain(MARCA);
    } finally { mundo.db.transaction = original; }
    const texto = enElLog();
    for (const x of [clave, mala, clave.slice(8), mala.slice(8), hashSecreto(clave), MARCA, 'marca@privada']) expect(texto.includes(x)).toBe(false);
    expect(texto).toContain('DrizzleQueryError (22008)');
    expect(texto).toContain('credencial de tickets rechazada');
  });
});
