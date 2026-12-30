// Épica #15202 (§6.1, §6.4) — «Pedir soporte» sobre `createApp()`, y emisión de credenciales, con la base en memoria. Quién es, de qué
// compañía y de quién es cada solicitud lo decide el WHERE que evalúa la base simulada: quitarlo cambia el resultado.
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { dbEnMemoria } from '../../helpers/db-en-memoria.js';
import { registrarUsuarioDePrueba, soloEstas, testToken } from '../../helpers/auth.js';
import * as t from '../../../src/db/schema.js';

vi.mock('../../../src/db/client.js', async () => {
  const mundo = (await import('../../helpers/db-en-memoria.js')).dbEnMemoria();
  return { mundo, db: mundo.db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }) };
});
vi.mock('../../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const h = vi.hoisted(() => ({ audit: vi.fn(), pii: vi.fn(), subir: vi.fn(), abrir: vi.fn() }));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: h.audit }));
vi.mock('../../../src/shared/pii-audit.js', async (o) => ({ ...await o<object>(), logPiiAccess: h.pii }));
vi.mock('../../../src/services/storage.js', async (o) => ({
  ...await o<object>(), uploadEntityDocument: h.subir, removeEntityDocument: vi.fn(), getEntityDocumentStream: h.abrir,
}));

const { mundo } = await import('../../../src/db/client.js') as unknown as { mundo: ReturnType<typeof dbEnMemoria> };
const { env } = await import('../../../src/config/env.js');
const { nombreSeguro } = await import('../../../src/modules/flito-tickets/flito-tickets.adjuntos.js');
const C = await import('../../../src/modules/flito-tickets/flito-tickets.credenciales.js');
const { createApp } = await import('../../../src/app.js');
const app = createApp();

const MARCA = 'MARCA-PRIVADA';
const pdf = (n: number | string) => Buffer.from(`%PDF-1.4\n% archivo ${n}\n%%EOF`);
const cuerpo = (cambios: object = {}) => ({
  claveIdempotencia: 'clave-0001', titulo: `No abre ${MARCA}`, detalle: `Sale un error al abrir ${MARCA}.`, ...cambios,
});
let sub = 9700;
/** Cada persona es nueva: el tope de cinco por hora vive en memoria. */
async function persona(tipoEnlace = 'ninguno', cambios: object = {}, funciones: string[] = []) {
  const id = ++sub;
  mundo.sembrar(t.users, { id, name: `Persona ${id}`, email: `persona${id}@ejemplo.co`, companiaId: null, ...cambios });
  const token = await testToken({ role: 'compliance', sub: id });
  await registrarUsuarioDePrueba(id, { rol: 'compliance', tipoEnlace, ...soloEstas(funciones) } as never);
  const con = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);
  return {
    id,
    token,
    pedir: (c: object = cuerpo()) => con(request(app).post('/api/flito/tickets/solicitudes')).send(c),
    adjuntar: (ticket: string, archivo = pdf(1), ruta = '/solicitudes') =>
      con(request(app).post(`/api/flito/tickets${ruta}/${ticket}/adjuntos`)).attach('archivo', archivo, { filename: `${MARCA}.pdf`, contentType: 'application/pdf' }),
    leer: (ruta: string) => con(request(app).get(`/api/flito/tickets${ruta}`)),
  };
}
const tickets = () => mundo.filas(t.flitoTickets);

let flito: string;
beforeEach(() => {
  mundo.vaciar();
  for (const f of Object.values(h)) f.mockReset();
  h.subir.mockImplementation(async () => `flito-tickets/${randomUUID()}`);
  mundo.sembrar(t.flitoTicketPrioridades, { codigo: 'media', nombre: 'Media', horasAns: 24, porDefecto: true });
  flito = mundo.sembrar(t.flitoTicketSistemas, { codigo: 'flito', nombre: 'FLITO' })[0]!.id as string;
});

describe('«Pedir soporte»', () => {
  it('sin ninguna función basta la sesión; nombre, correo y compañía salen de la cuenta', async () => {
    const yo = await persona('ninguno', { companiaId: 41 });
    const r = await yo.pedir();
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ id: expect.any(String), numero: 100001, repetido: false });
    expect(tickets()[0]).toMatchObject({
      canal: 'flito', origenId: flito, sistemaId: flito, creadoPorId: yo.id, companiaId: 41, credencialId: null,
      reportanteNombre: `Persona ${yo.id}`, reportanteCorreo: `persona${yo.id}@ejemplo.co`,
    });
    expect(JSON.stringify(h.audit.mock.calls.map((c) => c[1]))).not.toContain(MARCA);
    expect((await request(app).post('/api/flito/tickets/solicitudes').send(cuerpo())).status).toBe(401);
  });
  it('no admite decir quién es ni de qué compañía; el correo de respuesta sí', async () => {
    const yo = await persona();
    for (const extra of [{ companiaId: 9 }, { usuarioId: 9 }, { reportante: { nombre: 'Otra', correo: 'otra@ejemplo.co' } }, { prioridad: 'alta' }]) {
      expect((await yo.pedir(cuerpo(extra))).status, JSON.stringify(extra)).toBe(400);
    }
    expect((await yo.pedir(cuerpo({ correo: 'otro@ejemplo.co' }))).status).toBe(201);
    expect(tickets()).toMatchObject([{ creadoPorId: yo.id, reportanteCorreo: 'otro@ejemplo.co' }]);
    const sinCorreo = await persona('ninguno', { email: null });
    expect(await sinCorreo.pedir()).toMatchObject({ status: 400, body: { campos: [{ campo: 'correo' }] } });
  });
  it.each(['compania', 'proveedor', 'organismos_transito', 'publico_companias'])('centinela: con enlace «%s» entra aquí y a nada más del módulo', async (enlace) => {
    const yo = await persona(enlace, {}, ['tickets.consola.ver', 'tickets.consola.crear', 'tickets.credenciales.administrar']);
    const { status, body } = await yo.pedir();
    expect(status).toBe(201);
    expect((await yo.adjuntar(body.id)).status).toBe(201);
    for (const ruta of [`/${body.id}`, `/numero/${body.numero}`, `/${body.id}/adjuntos/${mundo.filas(t.flitoTicketAdjuntos)[0]!.id}`, '/sistemas', '/opciones']) {
      expect((await yo.leer(ruta)).status, ruta).toBe(403);
    }
    expect((await yo.adjuntar(body.id, pdf(2), '')).status).toBe(403);
  });
  it('dos personas con la misma clave crean dos tickets; la misma persona, uno, también a la vez', async () => {
    const [a, b] = [await persona(), await persona()];
    const rs = await Promise.all([a.pedir(), a.pedir(), b.pedir()]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 201, 201]);
    expect(tickets().map((x) => x.creadoPorId).sort()).toEqual([a.id, b.id]);
    expect(await a.pedir(cuerpo({ titulo: 'Otra cosa' }))).toMatchObject({ status: 409, body: { codigo: 'clave_reutilizada' } });
    expect(h.audit).toHaveBeenCalledTimes(2);
  });
  it('cinco por hora y persona: la sexta es 429 y otra persona sigue', async () => {
    const yo = await persona();
    for (let i = 0; i < 5; i++) expect((await yo.pedir(cuerpo({ claveIdempotencia: `clave-000${i}` }))).status).toBe(201);
    expect(await yo.pedir(cuerpo({ claveIdempotencia: 'clave-0006' }))).toMatchObject({ status: 429, body: { codigo: 'limite_superado' } });
    expect((await (await persona()).pedir()).status).toBe(201);
  });
  it('cortar antes de la respuesta también gasta cupo: seis solicitudes cortadas dejan cinco tickets', async () => {
    const yo = await persona();
    // La respuesta espera a la auditoría, que va después de crear: el corte llega siempre con el ticket creado y sin responder.
    let responder!: () => void;
    h.audit.mockReturnValue(new Promise<void>((r) => { responder = r; }));
    const servidor = app.listen(0, '127.0.0.1');
    await new Promise((r) => { servidor.once('listening', r); });
    const estados: (number | 'cortada')[] = [];
    try {
      for (let i = 1; i <= 6; i++) {
        const cerrada = new Promise((r) => { servidor.once('connection', (s) => { s.once('close', r); }); });
        const cliente = http.request({ port: (servidor.address() as AddressInfo).port, host: '127.0.0.1', method: 'POST', path: '/api/flito/tickets/solicitudes',
          agent: false, headers: { Authorization: `Bearer ${yo.token}`, 'Content-Type': 'application/json' } });
        cliente.on('error', () => undefined);
        const estado = new Promise<number>((r) => { cliente.on('response', (res) => { res.resume(); r(res.statusCode!); }); });
        cliente.end(JSON.stringify(cuerpo({ claveIdempotencia: `clave-000${i}` })));
        const creada = vi.waitFor(() => { expect(h.audit).toHaveBeenCalledTimes(i); return 'cortada' as const; });
        estados.push(await Promise.race([estado, creada]));
        creada.catch(() => undefined);
        cliente.destroy();
        await cerrada;
        await new Promise(setImmediate);
      }
    } finally { responder(); servidor.closeAllConnections(); servidor.close(); }
    expect(estados).toEqual(['cortada', 'cortada', 'cortada', 'cortada', 'cortada', 429]);
    expect(tickets()).toHaveLength(5);
  });
  it('un cuerpo inválido no gasta cupo', async () => {
    const yo = await persona();
    for (let i = 0; i < 8; i++) expect((await yo.pedir({ titulo: 'x' })).status).toBe(400);
    expect((await yo.pedir()).status).toBe(201);
  });
  it('nadie adjunta a la solicitud de otro, ni a un ticket que creó en la consola: el mismo 404 que uno inexistente', async () => {
    const [yo, otra] = [await persona(), await persona()];
    const { body: { id } } = await yo.pedir();
    const base = { origenId: flito, sistemaId: flito, prioridad: 'media', titulo: 'Otro', detalle: 'Otro' };
    const [deConsola] = mundo.sembrar(t.flitoTickets, { ...base, canal: 'consola', creadoPorId: yo.id, claveIdempotencia: 'consola:x' });
    const rs = [await otra.adjuntar(id), await yo.adjuntar(deConsola!.id as string), await yo.adjuntar(randomUUID())];
    expect(rs.map((r) => [r.status, r.body])).toEqual(Array(3).fill([404, rs[2]!.body]));
    expect(h.subir).not.toHaveBeenCalled();
    expect((await yo.adjuntar(id)).status).toBe(201);
    expect(mundo.filas(t.flitoTicketAdjuntos)).toMatchObject([{ ticketId: id, origen: 'flito' }]);
  });
  it('dos subidas a la vez por persona: la tercera es 429 y no llega al almacenamiento', async () => {
    const yo = await persona();
    const { body: { id } } = await yo.pedir();
    let soltar!: () => void;
    const espera = new Promise<void>((r) => { soltar = r; });
    h.subir.mockImplementation(async () => { await espera; return `flito-tickets/${randomUUID()}`; });
    const lentas = [1, 2].map((n) => yo.adjuntar(id, pdf(n)).then((r) => r.status));
    await vi.waitFor(() => { expect(h.subir).toHaveBeenCalledTimes(2); });
    expect(await yo.adjuntar(id, pdf(3))).toMatchObject({ status: 429, body: { codigo: 'subidas_en_curso' }, headers: { 'retry-after': '5' } });
    soltar();
    expect(await Promise.all(lentas)).toEqual([201, 201]);
    expect((await yo.adjuntar(id, pdf(3))).status).toBe(201);
  });
});

describe('descargar', () => {
  it('se busca por el ticket Y el adjunto: el de otro ticket y uno retirado son 404 y no se abren', async () => {
    const yo = await persona('ninguno', {}, ['tickets.consola.ver']);
    const base = { origenId: flito, sistemaId: flito, prioridad: 'media', canal: 'consola', creadoPorId: yo.id };
    const [a, b] = mundo.sembrar(t.flitoTickets, { ...base, claveIdempotencia: 'a' }, { ...base, claveIdempotencia: 'b' }) as { id: string }[];
    const archivo = { origen: 'consola', nombre: `${MARCA}.pdf`, mime: 'application/pdf', bytes: 4, sha256: 'x', storageKey: 'flito-tickets/uno' };
    const [vivo, retirado] = mundo.sembrar(t.flitoTicketAdjuntos, { ...archivo, ticketId: a!.id }, { ...archivo, ticketId: a!.id, retiradoEn: new Date() }) as { id: string }[];
    h.abrir.mockImplementation(async () => (await import('node:stream')).Readable.from([Buffer.from('%PDF')]));
    for (const ruta of [`/${b!.id}/adjuntos/${vivo!.id}`, `/${a!.id}/adjuntos/${retirado!.id}`]) expect((await yo.leer(ruta)).status, ruta).toBe(404);
    expect(h.abrir).not.toHaveBeenCalled();
    expect(h.pii).not.toHaveBeenCalled();
    expect((await yo.leer(`/${a!.id}/adjuntos/${vivo!.id}`)).status).toBe(200);
    expect(h.pii).toHaveBeenCalledTimes(1);
  });
  it('el nombre queda en una línea, sin rutas, comillas ni marcas que escondan la extensión', () => {
    expect(nombreSeguro('../../etc/pass"wd\r\nX: 1.pdf')).toBe('_.._etc_pass_wd_X_ 1.pdf');
    expect(nombreSeguro('factura\u202efdp.exe')).toBe('factura_fdp.exe');
    expect(nombreSeguro('  ...  ')).toBe('archivo');
    expect(nombreSeguro(`${'a'.repeat(300)}.pdf`)).toMatch(/^a{196}\.pdf$/);
  });
});

describe('credenciales', () => {
  const EMITIR = { etiqueta: 'Producción', alcances: ['tickets:crear'] as ['tickets:crear'] };
  let producto: string;
  beforeEach(() => {
    env.DEPLOY_ENVIRONMENT = 'QA';
    producto = mundo.sembrar(t.flitoTicketSistemas, { codigo: 'flit2', nombre: 'FLIT 2' })[0]!.id as string;
  });
  const claves = () => mundo.filas(t.flitoTicketCredenciales);

  it('el prefijo lleva el ambiente; se guarda el hash y los cuatro últimos, nunca el secreto', async () => {
    const { credencial, secreto } = await C.emitirCredencial(producto, EMITIR, 1);
    expect(secreto).toMatch(/^flk_qa_[A-Za-z0-9_-]{43}$/);
    expect(claves()).toMatchObject([{ secretoHash: C.hashSecreto(secreto), pista: secreto.slice(-4), creadaPorId: 1 }]);
    expect(inspect([claves(), credencial, await C.listarSistemas()], { depth: null })).not.toContain(secreto.slice(7));
    expect(JSON.stringify([credencial, await C.listarSistemas()])).not.toContain(C.hashSecreto(secreto));
  });
  it('sin `DEPLOY_ENVIRONMENT` no se emite', async () => {
    env.DEPLOY_ENVIRONMENT = undefined;
    await expect(C.emitirCredencial(producto, EMITIR, 1)).rejects.toMatchObject({ codigo: 'ambiente_sin_configurar' });
    expect(claves()).toEqual([]);
  });
  it('con una vigente, dos emisiones simultáneas dejan dos: la fila del sistema las pone en fila', async () => {
    await C.emitirCredencial(producto, EMITIR, 1);
    const rs = await Promise.allSettled([C.emitirCredencial(producto, EMITIR, 1), C.emitirCredencial(producto, EMITIR, 1)]);
    expect(rs.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((rs.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ codigo: 'limite_credenciales' });
    expect(claves()).toHaveLength(2);
  });
  it('las vencidas, las revocadas y las de otro sistema no cuentan', async () => {
    const [otro] = mundo.sembrar(t.flitoTicketSistemas, { codigo: 'otro', nombre: 'Otro' });
    const fila = { sistemaId: producto, etiqueta: 'x', pista: 'xxxx', alcances: [], creadaPorId: 1, venceEn: new Date(Date.now() + 1e8) };
    mundo.sembrar(t.flitoTicketCredenciales, { ...fila, venceEn: new Date(0) }, { ...fila, revocadaEn: new Date() }, { ...fila, sistemaId: otro!.id }, { ...fila, sistemaId: otro!.id });
    await C.emitirCredencial(producto, EMITIR, 1);
    await C.emitirCredencial(producto, EMITIR, 1);
    await expect(C.emitirCredencial(producto, EMITIR, 1)).rejects.toMatchObject({ codigo: 'limite_credenciales' });
  });
  it('rotar emite otra con los mismos permisos y deja la anterior; revocar dos veces conserva la primera fecha', async () => {
    const a = await C.emitirCredencial(producto, EMITIR, 1);
    const b = await C.rotarCredencial(a.credencial.id, {}, 2);
    expect(b.secreto).not.toBe(a.secreto);
    expect(b.credencial).toMatchObject({ etiqueta: 'Producción', alcances: ['tickets:crear'], estado: 'vigente' });
    const uno = await C.revocarCredencial(a.credencial.id, 1);
    expect(uno.estado).toBe('revocada');
    expect((await C.revocarCredencial(a.credencial.id, 2)).revocadaEn).toBe(uno.revocadaEn);
    expect(claves().map((x) => x.revocadaPorId)).toEqual([1, null]);
    await expect(C.revocarCredencial(randomUUID(), 1)).rejects.toMatchObject({ codigo: 'no_encontrado' });
  });
  it('FLITO no usa claves ni se suspende; un sistema suspendido no emite', async () => {
    await expect(C.emitirCredencial(flito, EMITIR, 1)).rejects.toMatchObject({ codigo: 'en_uso' });
    await expect(C.editarSistema(flito, { activo: false })).rejects.toMatchObject({ codigo: 'en_uso' });
    mundo.filas(t.flitoTicketSistemas).find((x) => x.id === producto)!.activo = false;
    await expect(C.emitirCredencial(producto, EMITIR, 1)).rejects.toMatchObject({ codigo: 'sistema_inactivo' });
  });
});
