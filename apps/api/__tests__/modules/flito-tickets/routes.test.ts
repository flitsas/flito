// Épica #15202 (ADR-0069) — `/api/flito/tickets` sobre `createApp()`: sesión y función de cada ruta, frontera de los usuarios con
// enlace, validación, traducción de errores y rastro de lecturas. Los servicios se sustituyen: su lógica se prueba contra
// PostgreSQL en `__tests__/db/flito-tickets.pg.test.ts`.
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
const h = vi.hoisted(() => ({ audit: vi.fn(), pii: vi.fn(), servicio: vi.fn() }));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: h.audit }));
vi.mock('../../../src/shared/pii-audit.js', async (o) => ({ ...await o<object>(), logPiiAccess: h.pii }));

/** Cada función del servicio llama a `h.servicio(nombre, ...args)`. */
const espiar = (...nombres: string[]) => Object.fromEntries(nombres.map((n) => [n, (...a: unknown[]) => h.servicio(n, ...a)]));
const M = '../../../src/modules/flito-tickets/flito-tickets';
vi.mock('../../../src/modules/flito-tickets/flito-tickets.service.js', () => espiar('buscarTickets', 'crearDesdeConsola', 'leerBitacora', 'leerTicket', 'exigirCompania'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.gestion.js', () => espiar('anotarTicket', 'asignarTicket', 'cambiarEstadoTicket', 'clasificarTicket', 'reabrirTicket', 'resolverTicket', 'responderTicket'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.catalogos.js', () => espiar('leerOpciones', 'leerCatalogos', 'crearEnCatalogo', 'editarCatalogo', 'editarPrioridad', 'fijarReglaArea', 'listarReglasArea', 'quitarReglaArea'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.modulos.js', () => espiar('opcionesDeModulo', 'listarModulos', 'editarModulo', 'fusionarModulo'));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.directorio.js', () => espiar('opcionesAsignables', 'buscarAsignables', 'buscarCuentas', 'crearAsignable', 'editarAsignable', 'vincularAsignable'));

const E = await import(`${M}.errors.js`) as typeof import('../../../src/modules/flito-tickets/flito-tickets.errors.js');
const { createApp } = await import('../../../src/app.js');
const app = createApp();

const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const OTRO = '1c9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e22';
const F = {
  ver: 'tickets.consola.ver', crear: 'tickets.consola.crear', operar: 'tickets.gestion.operar', resolver: 'tickets.gestion.resolver',
  configurar: 'tickets.configuracion.administrar',
};
const MARCA = 'MARCA-PRIVADA';
const ALTA = {
  claveIdempotencia: 'clave-0001', sistemaId: ID, titulo: `Falla ${MARCA}`, detalle: `Detalle largo ${MARCA}`,
  reportante: { nombre: MARCA, correo: 'marca@privada.co' },
};
const MUTADO = { id: ID, numero: 100042, estado: 'en_gestion', motivoEspera: null, asignableId: null, version: 2 };

/** [método, ruta, cuerpo, función, estado HTTP si va bien] */
const RUTAS: [string, string, object | undefined, string, number][] = [
  ['get', '/opciones', undefined, F.ver, 200],
  ['get', `/opciones/modulos?sistemaId=${ID}`, undefined, F.ver, 200],
  ['get', '/asignables', undefined, F.operar, 200],
  ['post', '/', ALTA, F.crear, 201],
  ['post', '/buscar', {}, F.ver, 200],
  ['get', '/numero/100042', undefined, F.ver, 200],
  ['get', `/${ID}`, undefined, F.ver, 200],
  ['get', `/${ID}/eventos`, undefined, F.ver, 200],
  ['post', `/${ID}/estado`, { version: 1, estado: 'en_gestion' }, F.operar, 200],
  ['post', `/${ID}/clasificacion`, { version: 1, tipoId: OTRO }, F.operar, 200],
  ['post', `/${ID}/asignar`, { version: 1, aMi: true }, F.operar, 200],
  ['post', `/${ID}/notas`, { nota: MARCA }, F.operar, 201],
  ['post', `/${ID}/respuestas`, { version: 1, mensajePublico: MARCA }, F.operar, 201],
  ['post', `/${ID}/resolver`, { version: 1, mensajePublico: MARCA, notaInterna: MARCA }, F.resolver, 200],
  ['post', `/${ID}/reabrir`, { version: 1, motivo: MARCA }, F.resolver, 200],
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
];
const LECTURAS_CON_PII = new Set(['/asignables', '/buscar', '/numero/100042', `/${ID}`, `/${ID}/eventos`, '/directorio/buscar', '/directorio/cuentas/buscar']);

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
  h.audit.mockResolvedValue(undefined);
  h.pii.mockResolvedValue(undefined);
  h.servicio.mockImplementation(async (nombre: string) => {
    if (nombre === 'buscarTickets' || nombre === 'buscarAsignables') return { filas: [{}, {}], total: 2, pagina: 1, tamano: 25 };
    if (nombre === 'leerBitacora') return { numero: 100042, eventos: [], siguiente: null };
    if (nombre === 'opcionesAsignables' || nombre === 'buscarCuentas') return [{ id: 1, nombre: 'X' }];
    if (nombre === 'crearDesdeConsola') return { id: ID, numero: 100042, estado: 'nuevo', repetido: false, avisos: [] };
    if (nombre === 'fijarReglaArea') return { id: ID, area: { id: OTRO, nombre: 'Soporte' } };
    return { ...MUTADO, codigo: 'alta' };
  });
  todo = await tokenCon(9201, Object.values(F));
});

describe('guardas', () => {
  it('la lista de este fichero cubre todas las rutas declaradas', () => {
    const plantilla = (r: string) => r.split('?')[0]!.replace(/\/(100042|alta)$/, '/:p').replaceAll(ID, ':p');
    const declaradas = RUTAS_RECONDUCIDAS.filter((r) => r.fichero.startsWith('flito-tickets/'))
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
  it('crear: 201 con auditoría; repetido, 200 sin ella', async () => {
    expect((await llamar(todo, 'post', '/', ALTA)).status).toBe(201);
    expect(h.audit).toHaveBeenCalledTimes(1);
    h.servicio.mockResolvedValue({ id: ID, numero: 100042, estado: 'nuevo', repetido: true, avisos: [] });
    expect((await llamar(todo, 'post', '/', ALTA)).status).toBe(200);
    expect(h.audit).toHaveBeenCalledTimes(1);
  });
});

describe('rastro', () => {
  it('toda lectura con datos personales queda registrada y ningún rastro lleva lo escrito; toda mutación se audita', async () => {
    for (const [m, r, c] of RUTAS) {
      h.audit.mockClear();
      h.pii.mockClear();
      const res = await llamar(todo, m, r, c);
      expect(res.headers['cache-control'], r).toBe('no-store');
      const lectura = m === 'get' || r.endsWith('/buscar');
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
    expect(h.pii.mock.calls[1]![1]).toMatchObject({ resourceTipo: 'flito_ticket', resourceId: 100042, accion: 'read' });
  });
});
