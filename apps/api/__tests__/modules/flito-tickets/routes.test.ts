// Épica #15202 (ADR-0069) — `/api/flito/tickets` sobre `createApp()`: sesión y función de cada ruta, frontera de los usuarios con
// enlace, validación, traducción de errores y rastro de lecturas. Los servicios se sustituyen: su lógica se prueba contra
// PostgreSQL en `__tests__/db/flito-tickets.pg.test.ts`.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm';
import express from 'express';
import request from 'supertest';
import { soloEstas, registrarUsuarioDePrueba, testToken } from '../../helpers/auth.js';
import { RUTAS_RECONDUCIDAS } from '../../fixtures/permisos-rutas-reconducidas.js';

vi.mock('../../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
/** Todo lo que recibe el logger de verdad (pino), antes de serializar ni redactar. */
const log = vi.hoisted(() => ({ recibido: [] as unknown[][] }));
vi.mock('../../../src/shared/logger.js', async (original) => {
  const { default: pino } = await import('pino');
  const logger = pino({ level: 'trace', hooks: { logMethod(args) { log.recibido.push(args); } } });
  return { ...await original<object>(), logger, loggerFor: (component: string) => logger.child({ component }) };
});
const h = vi.hoisted(() => ({ audit: vi.fn(), pii: vi.fn(), servicio: vi.fn() }));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: h.audit }));
vi.mock('../../../src/shared/pii-audit.js', async (o) => ({ ...await o<object>(), logPiiAccess: h.pii }));

/** Cada función del servicio llama a `h.servicio(nombre, ...args)`. */
const espiar = (...nombres: string[]) => Object.fromEntries(nombres.map((n) => [n, (...a: unknown[]) => h.servicio(n, ...a)]));
const M = '../../../src/modules/flito-tickets/flito-tickets';
vi.mock('../../../src/modules/flito-tickets/flito-tickets.service.js', () => espiar('buscarTickets', 'crearDesdeConsola', 'leerBitacora', 'leerTicket', 'exigirCompania', 'buscarCompanias'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.gestion.js', () => espiar('anotarTicket', 'asignarTicket', 'cambiarEstadoTicket', 'clasificarTicket', 'reabrirTicket', 'reenviarEnlace', 'resolverTicket', 'responderTicket', 'revocarEnlace'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.correos.js', () => espiar('leerAjustesCorreo', 'editarAjustesCorreo'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.correos.consulta.js', () => espiar('vistaDelCorreo'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.asignado.js', () => espiar('abrirEnlace'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.catalogos.js', () => espiar('leerOpciones', 'leerCatalogos', 'crearEnCatalogo', 'editarCatalogo', 'editarPrioridad', 'fijarReglaArea', 'listarReglasArea', 'quitarReglaArea'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.credenciales.js', () => espiar('listarSistemas', 'crearSistema', 'editarSistema', 'emitirCredencial', 'rotarCredencial', 'revocarCredencial'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.adjuntos.js', () => ({
  ...espiar('ticketDeConsola', 'guardarAdjunto', 'abrirAdjunto'),
  conArchivo: (_req: unknown, _res: unknown, _quien: string, guardar: (f: object) => unknown) => guardar({}),
}));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.modulos.js', () => espiar('opcionesDeModulo', 'listarModulos', 'editarModulo', 'fusionarModulo'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.directorio.js', () => espiar('opcionesAsignables', 'buscarAsignables', 'buscarCuentas', 'crearAsignable', 'editarAsignable', 'vincularAsignable'));

const E = await import(`${M}.errors.js`) as typeof import('../../../src/modules/flito-tickets/flito-tickets.errors.js');
const { createApp } = await import('../../../src/app.js');
const { ruta } = await import(`${M}.http.js`) as typeof import('../../../src/modules/flito-tickets/flito-tickets.http.js');
const { errorHandler } = await import('../../../src/shared/middleware/errorHandler.js');
const app = createApp();

const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const OTRO = '1c9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e22';
const F = {
  ver: 'tickets.consola.ver', crear: 'tickets.consola.crear', operar: 'tickets.gestion.operar', resolver: 'tickets.gestion.resolver',
  configurar: 'tickets.configuracion.administrar', credenciales: 'tickets.credenciales.administrar',
};
const MARCA = 'MARCA-PRIVADA';
const ALTA = {
  claveIdempotencia: 'clave-0001', sistemaId: ID, titulo: `Falla ${MARCA}`, detalle: `Detalle largo ${MARCA}`,
  reportante: { nombre: MARCA, correo: 'marca@privada.co' },
};
const SECRETO = `secreto-${MARCA}`;
const CREDENCIAL = { id: ID, sistemaId: OTRO, alcances: ['tickets:crear'], venceEn: '2027-01-01T00:00:00.000Z' };
const MUTADO = { id: ID, numero: 100042, estado: 'en_gestion', motivoEspera: null, asignableId: null, version: 2 };

/** [método, ruta, cuerpo, función, estado HTTP si va bien] */
const RUTAS: [string, string, object | undefined, string, number][] = [
  ['get', '/opciones', undefined, F.ver, 200],
  ['get', `/opciones/modulos?sistemaId=${ID}`, undefined, F.ver, 200],
  ['post', '/opciones/companias/buscar', { texto: MARCA }, F.operar, 200],
  ['get', '/asignables', undefined, F.operar, 200],
  ['post', '/', ALTA, F.crear, 201],
  ['post', '/buscar', {}, F.ver, 200],
  ['get', '/numero/100042', undefined, F.ver, 200],
  ['get', `/${ID}`, undefined, F.ver, 200],
  ['get', `/${ID}/eventos`, undefined, F.ver, 200],
  ['post', `/${ID}/adjuntos`, {}, F.crear, 201],
  ['get', `/${ID}/adjuntos/${ID}`, undefined, F.ver, 200],
  ['post', `/${ID}/estado`, { version: 1, estado: 'en_gestion' }, F.operar, 200],
  ['post', `/${ID}/clasificacion`, { version: 1, tipoId: OTRO }, F.operar, 200],
  ['post', `/${ID}/asignar`, { version: 1, aMi: true }, F.operar, 200],
  ['post', `/${ID}/notas`, { nota: MARCA }, F.operar, 201],
  ['post', `/${ID}/respuestas`, { version: 1, mensajePublico: MARCA }, F.operar, 201],
  ['post', `/${ID}/respuestas/vista`, { plantilla: 'avance', mensajePublico: MARCA }, F.operar, 200],
  ['post', `/${ID}/resolver`, { version: 1, mensajePublico: MARCA, notaInterna: MARCA }, F.resolver, 200],
  ['post', `/${ID}/reabrir`, { version: 1, motivo: MARCA }, F.resolver, 200],
  ['post', `/${ID}/enlace/reenviar`, undefined, F.operar, 202],
  ['post', `/${ID}/enlace/revocar`, undefined, F.operar, 200],
  ['get', '/correo', undefined, F.configurar, 200],
  ['put', '/correo', { remitente: 'marca@privada.co' }, F.configurar, 200],
  ['get', '/catalogos', undefined, F.configurar, 200],
  ['post', '/catalogos/tipos', { nombre: 'Otro' }, F.configurar, 201],
  ['patch', `/catalogos/tipos/${ID}`, { activo: false }, F.configurar, 200],
  ['post', '/catalogos/areas', { nombre: 'Otra' }, F.configurar, 201],
  ['patch', `/catalogos/areas/${ID}`, { nombre: 'Otra' }, F.configurar, 200],
  ['patch', '/catalogos/prioridades/alta', { horasAns: 2 }, F.configurar, 200],
  ['get', '/catalogos/modulos?pagina=2', undefined, F.configurar, 200],
  ['patch', `/catalogos/modulos/${ID}`, { estado: 'aprobado' }, F.configurar, 200],
  ['post', `/catalogos/modulos/${ID}/fusionar`, { destinoId: OTRO }, F.configurar, 200],
  ['get', '/reglas/areas', undefined, F.configurar, 200],
  ['put', '/reglas/areas', { sistemaId: ID, moduloId: null, areaId: OTRO }, F.configurar, 200],
  ['delete', `/reglas/areas/${ID}`, undefined, F.configurar, 204],
  ['post', '/directorio/buscar', { texto: MARCA }, F.configurar, 200],
  ['post', '/directorio/cuentas/buscar', { texto: MARCA }, F.configurar, 200],
  ['post', '/directorio', { nombre: MARCA, correo: 'marca@privada.co' }, F.configurar, 201],
  ['patch', `/directorio/${ID}`, { nombre: MARCA }, F.configurar, 200],
  ['post', `/directorio/${ID}/vincular`, { usuarioId: 7 }, F.configurar, 200],
  ['get', '/sistemas', undefined, F.credenciales, 200],
  ['post', '/sistemas', { codigo: 'mia', nombre: 'Mía', esCanal: true, destinoIds: [OTRO] }, F.credenciales, 201],
  ['patch', `/sistemas/${ID}`, { activo: false }, F.credenciales, 200],
  ['post', `/sistemas/${ID}/credenciales`, { etiqueta: 'Producción', alcances: ['tickets:crear'] }, F.credenciales, 201],
  ['post', `/credenciales/${ID}/rotar`, {}, F.credenciales, 201],
  ['post', `/credenciales/${ID}/revocar`, undefined, F.credenciales, 200],
];
const LECTURAS_CON_PII = new Set(['/asignables', '/opciones/companias/buscar', `/${ID}/respuestas/vista`, '/buscar', '/numero/100042', `/${ID}`, `/${ID}/eventos`, `/${ID}/adjuntos/${ID}`, '/directorio/buscar', '/directorio/cuentas/buscar']);

const llamar = (t: string | null, metodo: string, ruta: string, cuerpo?: object) => {
  const r = (request(app) as unknown as Record<string, (u: string) => request.Test>)[metodo]!(`/api/flito/tickets${ruta}`);
  if (t) r.set('Authorization', `Bearer ${t}`);
  return cuerpo === undefined ? r : r.send(cuerpo);
};
/** Un usuario con EXACTAMENTE esas operaciones. */
async function tokenCon(sub: number, funciones: string[], tipoEnlace = 'ninguno') {
  const t = await testToken({ role: 'compliance', sub });
  await registrarUsuarioDePrueba(sub, { rol: 'compliance', tipoEnlace, ...soloEstas(funciones) } as never);
  return t;
}
let todo: string;

beforeEach(async () => {
  for (const f of Object.values(h)) f.mockReset();
  log.recibido.length = 0;
  h.audit.mockResolvedValue(undefined);
  h.pii.mockResolvedValue(undefined);
  h.servicio.mockImplementation(async (nombre: string) => {
    if (nombre === 'buscarTickets' || nombre === 'buscarAsignables') return { filas: [{}, {}], total: 2, pagina: 1, tamano: 25 };
    if (nombre === 'leerBitacora') return { numero: 100042, eventos: [], siguiente: null };
    if (nombre === 'vistaDelCorreo') return { numero: 100042, para: 'marca@privada.co', asunto: 'Avance', texto: MARCA, impedimento: null };
    if (nombre === 'buscarCompanias' || nombre === 'opcionesAsignables' || nombre === 'buscarCuentas') return [{ id: 1, nombre: 'X' }];
    if (nombre === 'crearDesdeConsola') return { id: ID, numero: 100042, estado: 'nuevo', repetido: false, avisos: [] };
    if (nombre === 'ticketDeConsola') return { id: ID, numero: 100042 };
    if (nombre === 'guardarAdjunto') return { id: OTRO, repetido: false };
    if (nombre === 'abrirAdjunto') {
      return { numero: 100042, nombre: `factura ${MARCA}.pdf`, mime: 'application/pdf', bytes: 4, stream: Readable.from([Buffer.from('%PDF')]) };
    }
    if (nombre === 'emitirCredencial' || nombre === 'rotarCredencial') return { credencial: CREDENCIAL, secreto: SECRETO };
    if (nombre === 'revocarCredencial') return CREDENCIAL;
    if (nombre === 'fijarReglaArea') return { id: ID, area: { id: OTRO, nombre: 'Soporte' } };
    return { ...MUTADO, codigo: 'alta' };
  });
  todo = await tokenCon(9201, Object.values(F));
});

describe('guardas', () => {
  it('la lista de este fichero cubre todas las rutas declaradas', () => {
    const plantilla = (r: string) => r.split('?')[0]!.replace(/\/(100042|alta)$/, '/:p').replaceAll(ID, ':p');
    const declaradas = RUTAS_RECONDUCIDAS.filter((r) => r.fichero.startsWith('flito-tickets/') && !r.condicion)
      .map((r) => `${r.metodo} ${r.ruta.replace(/:\w+/g, ':p')} ${r.codigo}`);
    expect(RUTAS.map(([m, r, , f]) => `${m.toUpperCase()} ${plantilla(r)} ${f}`).sort()).toEqual(declaradas.sort());
  });
  it('sin sesión → 401', async () => {
    for (const [m, r, c] of RUTAS) expect((await llamar(null, m, r, c)).status, `${m} ${r}`).toBe(401);
    expect(h.servicio).not.toHaveBeenCalled();
  });
  it('cada ruta exige SU función: con todas las demás → 403; solo con ella → pasa', async () => {
    let sub = 9300;
    for (const f of Object.values(F)) {
      const sin = await tokenCon(sub++, Object.values(F).filter((x) => x !== f));
      const con = await tokenCon(sub++, [f]);
      for (const [m, r, c, , ok] of RUTAS.filter((x) => x[3] === f)) {
        h.servicio.mockClear();
        expect((await llamar(sin, m, r, c)).status, `sin ${f}: ${m} ${r}`).toBe(403);
        expect(h.servicio).not.toHaveBeenCalled();
        expect((await llamar(con, m, r, c)).status, `con ${f}: ${m} ${r}`).toBe(ok);
      }
    }
  });
  it('crear con responsable exige además «Gestionar»: sin ella, 403 y no se crea nada', async () => {
    const conResponsable = { ...ALTA, asignableId: OTRO };
    const soloCrear = await tokenCon(9500, [F.crear]);
    const r = await llamar(soloCrear, 'post', '/', conResponsable);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ error: expect.any(String), funcion: F.operar, motivo: 'sin_funcion' });
    expect(h.servicio).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
    expect((await llamar(soloCrear, 'post', '/', ALTA)).status).toBe(201);
    expect((await llamar(await tokenCon(9501, [F.crear, F.operar]), 'post', '/', conResponsable)).status).toBe(201);
  });
  it.each(['compania', 'proveedor', 'organismos_transito', 'publico_companias'])(
    'centinela: un usuario con enlace «%s» no entra a ninguna, aunque tenga todas las funciones', async (enlace) => {
      const t = await tokenCon(9400, Object.values(F), enlace);
      for (const [m, r, c] of RUTAS) expect((await llamar(t, m, r, c)).status, `${m} ${r}`).toBe(403);
      expect(h.servicio).not.toHaveBeenCalled();
    });
});

describe('entrada y errores', () => {
  it('400 con los campos y sin repetir lo recibido; el servicio no se llama', async () => {
    const r = await llamar(todo, 'post', '/', { ...ALTA, titulo: 'x', reportante: { nombre: 'A', correo: MARCA } });
    expect(r.status).toBe(400);
    expect(r.body.codigo).toBe('datos_invalidos');
    expect(r.body.campos.map((c: { campo: string }) => c.campo).sort()).toEqual(['reportante.correo', 'titulo']);
    expect(r.text).not.toContain(MARCA);
    for (const [m, ruta, c] of [['get', '/no-es-uuid', undefined], ['get', '/numero/abc', undefined], ['post', `/${ID}/notas`, {}],
      ['get', '/opciones/modulos', undefined], ['get', `/${ID}/eventos?limite=201`, undefined]] as const) {
      expect((await llamar(todo, m, ruta, c)).status, ruta).toBe(400);
    }
    expect(h.servicio).not.toHaveBeenCalled();
  });
  it('un catálogo desconocido no cae en `/:id`', async () => {
    expect((await llamar(todo, 'patch', `/catalogos/sistemas/${ID}`, { nombre: 'X' })).status).toBe(404);
  });
  it('409 `ticket_cambio` lleva el estado y la versión actuales', async () => {
    h.servicio.mockRejectedValue(new E.TicketCambioError('en_espera', 7));
    const r = await llamar(todo, 'post', `/${ID}/resolver`, { version: 1, mensajePublico: 'Listo' });
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: expect.any(String), codigo: 'ticket_cambio', estado: 'en_espera', version: 7 });
    expect(h.audit).not.toHaveBeenCalled();
  });
  it('404, referencia inválida, conflicto y error interno', async () => {
    const con = async (e: Error) => {
      h.servicio.mockRejectedValue(e);
      return llamar(todo, 'post', `/${ID}/asignar`, { version: 1, asignableId: OTRO });
    };
    expect(await con(new E.TicketNoEncontradoError())).toMatchObject({ status: 404, body: { codigo: 'no_encontrado' } });
    expect(await con(new E.TicketReferenciaError('asignableId', 'No está.')))
      .toMatchObject({ status: 400, body: { codigo: 'referencia_invalida', campos: [{ campo: 'asignableId', mensaje: 'No está.' }] } });
    expect(await con(new E.TicketConflictoError('asignable_inactivo', 'Inactiva.'))).toMatchObject({ status: 409, body: { codigo: 'asignable_inactivo' } });
    const interno = await con(new Error(`fallo con ${MARCA}`));
    expect(interno.status).toBe(500);
    expect(interno.text).not.toContain(MARCA);
  });
  it('`resueltosDesde`: fuera de 2000–2099 es 400; PostgreSQL no llega a verla', async () => {
    const con = async (resueltosDesde: string) => (await llamar(todo, 'post', '/buscar', { resueltosDesde })).status;
    for (const f of ['0000-01-01T00:00:00Z', '1999-12-31T23:59:59Z', '2100-01-01T00:00:00Z', '9999-12-31T23:59:59-23:59', '2026-02-30T00:00:00Z', 'ayer']) {
      expect(await con(f), f).toBe(400);
    }
    expect(h.servicio).not.toHaveBeenCalled();
    for (const f of ['2000-01-01T00:00:00Z', '2026-12-30T08:00:00-05:00', '2099-12-31T23:59:59Z']) expect(await con(f), f).toBe(200);
  });
  it('la vista del correo sale tal cual, sin el número; el cuerpo no admite otra plantilla ni la versión', async () => {
    const r = await llamar(todo, 'post', `/${ID}/respuestas/vista`, { plantilla: 'resuelto', mensajePublico: ' Ya quedó ' });
    expect(r.body).toEqual({ para: 'marca@privada.co', asunto: 'Avance', texto: MARCA, impedimento: null });
    expect(h.servicio).toHaveBeenCalledWith('vistaDelCorreo', ID, { plantilla: 'resuelto', mensajePublico: 'Ya quedó' });
    h.servicio.mockClear();
    for (const c of [{ plantilla: 'creado', mensajePublico: 'x' }, { plantilla: 'avance' }, { plantilla: 'avance', mensajePublico: ' ' },
      { plantilla: 'avance', mensajePublico: 'x', version: 1 }]) {
      expect((await llamar(todo, 'post', `/${ID}/respuestas/vista`, c)).status, JSON.stringify(c)).toBe(400);
    }
    expect(h.servicio).not.toHaveBeenCalled();
  });
  it('crear: 201 con auditoría; repetido, 200 sin ella', async () => {
    expect((await llamar(todo, 'post', '/', ALTA)).status).toBe(201);
    expect(h.audit).toHaveBeenCalledTimes(1);
    h.servicio.mockResolvedValue({ id: ID, numero: 100042, estado: 'nuevo', repetido: true, avisos: [] });
    expect((await llamar(todo, 'post', '/', ALTA)).status).toBe(200);
    expect(h.audit).toHaveBeenCalledTimes(1);
  });
});

describe('un error de la base no lleva datos personales al log', () => {
  const deLaBase = () => new DrizzleQueryError(`insert into flito_tickets values ($1) -- ${MARCA}`, [MARCA, 'marca@privada.co'],
    Object.assign(new Error(`detalle ${MARCA}`), { code: '22008', detail: MARCA }));
  /** Mensaje, stack, `cause` y propiedades no enumerables. */
  const enElLog = () => inspect(log.recibido, { depth: Infinity, showHidden: true });
  const comprobar = () => {
    expect(enElLog().match(/MARCA|marca@privada/g) ?? []).toEqual([]);
    expect(enElLog()).toContain('DrizzleQueryError (22008)');
  };

  it('crear: 500 sin mensaje interno; al log llegan la clase y el SQLSTATE', async () => {
    h.servicio.mockRejectedValue(deLaBase());
    const r = await llamar(todo, 'post', '/', ALTA);
    expect(r.status).toBe(500);
    expect(r.text).not.toContain(MARCA);
    comprobar();
  });
  it('también con la respuesta ya enviada', async () => {
    const otra = express();
    otra.get('/x', ruta(async (_req, res) => { res.json({ ok: true }); throw deLaBase(); }));
    otra.use(errorHandler);
    expect((await request(otra).get('/x')).status).toBe(200);
    comprobar();
  });
  it('conserva el estado HTTP que ya trajera el error', async () => {
    h.servicio.mockRejectedValue(Object.assign(new Error(MARCA), { status: 413 }));
    expect((await llamar(todo, 'post', '/', ALTA)).status).toBe(413);
    expect(enElLog()).not.toContain(MARCA);
  });
});

describe('rastro', () => {
  it('toda lectura con datos personales queda registrada y ningún rastro lleva lo escrito; toda mutación se audita', async () => {
    for (const [m, r, c] of RUTAS) {
      h.audit.mockClear();
      h.pii.mockClear();
      const res = await llamar(todo, m, r, c);
      expect(res.headers['cache-control'], r).toBe('no-store');
      const lectura = m === 'get' || /\/(buscar|vista)$/.test(r);
      expect(h.pii.mock.calls.length, `pii ${m} ${r}`).toBe(LECTURAS_CON_PII.has(r) ? 1 : 0);
      expect(h.audit.mock.calls.length, `audit ${m} ${r}`).toBe(lectura ? 0 : 1);
      const rastro = JSON.stringify([...h.pii.mock.calls.map((x) => x[1]), ...h.audit.mock.calls.map((x) => x[1])]);
      expect(rastro, r).not.toMatch(/MARCA|marca@privada/);
    }
  });
  it('la bandeja registra solo cuántas filas salieron; el detalle, el número del ticket', async () => {
    await llamar(todo, 'post', '/buscar', { texto: MARCA });
    expect(h.pii.mock.calls[0]![1]).toMatchObject({ resourceTipo: 'flito_ticket', resourceId: null, accion: 'search', motivo: 'Bandeja · 2 filas' });
    await llamar(todo, 'get', `/${ID}`);
    expect(h.pii.mock.calls[1]![1]).toMatchObject({ resourceTipo: 'flito_ticket', resourceId: 100042, accion: 'read', camposAccedidos: expect.arrayContaining(['reportante_correo', 'responsable']) });
  });
});

describe('vista previa del correo', () => {
  it('queda registrada como lectura del ticket, sin el mensaje ni la dirección; un fallo no lleva el mensaje al log', async () => {
    await llamar(todo, 'post', `/${ID}/respuestas/vista`, { plantilla: 'avance', mensajePublico: MARCA });
    expect(h.pii.mock.calls[0]![1]).toEqual({
      resourceTipo: 'flito_ticket', resourceId: 100042, accion: 'read', motivo: 'Vista previa del correo', camposAccedidos: ['titulo', 'reportante_correo'],
    });
    h.servicio.mockRejectedValue(new DrizzleQueryError(`select -- ${MARCA}`, [MARCA], Object.assign(new Error(MARCA), { code: '08006' })));
    const r = await llamar(todo, 'post', `/${ID}/respuestas/vista`, { plantilla: 'avance', mensajePublico: MARCA });
    expect(r.status).toBe(500);
    expect(r.text + inspect(log.recibido, { depth: Infinity, showHidden: true })).not.toContain(MARCA);
  });
});

describe('descarga de un adjunto', () => {
  it('siempre como descarga, con el tipo guardado y sin que el navegador lo adivine; el rastro no lleva el nombre', async () => {
    const r = await llamar(todo, 'get', `/${ID}/adjuntos/${OTRO}`);
    expect(r.headers).toMatchObject({
      'content-type': 'application/pdf', 'x-content-type-options': 'nosniff', 'content-length': '4', 'cache-control': 'no-store',
      'content-disposition': expect.stringMatching(/^attachment; /),
    });
    expect(h.servicio).toHaveBeenCalledWith('abrirAdjunto', ID, OTRO);
    expect(h.pii.mock.calls[0]![1]).toMatchObject({ resourceTipo: 'flito_ticket', resourceId: 100042, accion: 'export' });
    expect(JSON.stringify(h.pii.mock.calls[0]![1])).not.toContain(MARCA);
  });
  it('si el cliente corta mientras se registra el acceso, el archivo del almacenamiento se cierra', async () => {
    const stream = new Readable({ read() { /* no entrega nada: solo se cierra si alguien lo cierra */ } });
    h.servicio.mockResolvedValue({ numero: 100042, nombre: 'a.pdf', mime: 'application/pdf', bytes: 4, stream });
    let registrar!: () => void;
    h.pii.mockReturnValue(new Promise<void>((r) => { registrar = r; }));
    const servidor = app.listen(0, '127.0.0.1');
    await new Promise((r) => { servidor.once('listening', r); });
    const cerrada = new Promise((r) => { servidor.once('connection', (s) => { s.once('close', r); }); });
    try {
      const cliente = http.get({ port: (servidor.address() as AddressInfo).port, host: '127.0.0.1', path: `/api/flito/tickets/${ID}/adjuntos/${OTRO}`,
        headers: { Authorization: `Bearer ${todo}` } });
      cliente.on('error', () => undefined);
      await vi.waitFor(() => { expect(h.pii).toHaveBeenCalled(); });
      cliente.destroy();
      await cerrada;
      await new Promise(setImmediate);
      expect(stream.destroyed).toBe(false);
      registrar();
      await vi.waitFor(() => { expect(stream.destroyed).toBe(true); });
    } finally { servidor.closeAllConnections(); servidor.close(); }
  });
});

describe('credenciales', () => {
  it('el secreto sale una vez, en la respuesta de emitir y de rotar; ni la auditoría ni el log lo ven', async () => {
    for (const ruta of [`/sistemas/${ID}/credenciales`, `/credenciales/${ID}/rotar`]) {
      const r = await llamar(todo, 'post', ruta, ruta.endsWith('rotar') ? {} : { etiqueta: 'Uno', alcances: ['tickets:crear'] });
      expect(r.body.secreto).toBe(SECRETO);
      expect(r.headers['cache-control']).toBe('no-store');
    }
    expect(h.audit).toHaveBeenCalledTimes(2);
    expect(inspect([h.audit.mock.calls.map((c) => c[1]), log.recibido], { depth: Infinity })).not.toContain(SECRETO);
  });
  it('400: alcance desconocido o vacío, vencimiento pasado o a más de 24 meses, código con mayúsculas', async () => {
    const emitir = (cambios: object) => llamar(todo, 'post', `/sistemas/${ID}/credenciales`, { etiqueta: 'Uno', alcances: ['tickets:crear'], ...cambios });
    for (const c of [{ alcances: [] }, { alcances: ['*'] }, { venceEn: '2020-01-01T00:00:00Z' }, { venceEn: '2099-01-01T00:00:00Z' }, { secreto: 'x' }]) {
      expect((await emitir(c)).status, JSON.stringify(c)).toBe(400);
    }
    expect((await llamar(todo, 'post', '/sistemas', { codigo: 'Mía', nombre: 'Mía' })).status).toBe(400);
    expect(h.servicio).not.toHaveBeenCalled();
  });
});
