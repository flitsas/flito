// Épica #15021, N2 (delta `docs/diseno/epica-15021-n2-b3u-delta.md` §3 y §6) — la API de FLIT,
// `/api/flito/logistica/flit`, con la app REAL (`createApp()`): el montaje antes del router principal de logística (su
// `GET /:id` capturaría `/flit`), 401 sin sesión, la frontera por enlace (compañía fuera de todo; proveedor fuera de las
// rutas `soloSinEnlace()`), la función de cada ruta, el Zod `.strict()` de cada escritura (400 `DATOS_INVALIDOS` con
// `campo`), los 404 de parámetro y la idempotencia. Los servicios de N2 son dobles: aquí se prueba que cada ruta llama
// al suyo con el cuerpo validado y el contexto (alcance incluido), el código HTTP, R7, `guardar: true` y `GET /actas`
// (G11). La lógica va en `tramos-auto.test.ts`, `tramos-sesion.test.ts` y `db/flito-logistica.flit.pg.test.ts`; aquí,
// además, `leerDocumentosEnFlit` (la regla `>=` de la alerta), R7 con su servicio real y G10 (el desglose de Finanzas:
// `incluido` y `sin_tarifa` visibles en `vigente`, Σ solo liquidables; un sello anterior se lee igual, R1), la lectura
// de «En camino» y de `GET /actas` en `pii_access_log` (AGENTS.md §16) y el reparto de la 0368 (solo `admin`). G14:
// `GET /mi-ruta` responde `completarRutaFlit(miRuta(ctx), ctx)` con sus registros de §16, y `completarRutaFlit` real
// con un `exec` doble (de quién es cada tarjeta, con y sin `operaAjenas`, y el `origen` de cada entrega).
//
// Doble de BD mínimo: la lectura de `users` (sesión y alcance del proveedor) devuelve una fila viva; lo demás, vacío.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { LineaTrasladoLogistica } from '@operaciones/shared-types';
import { testToken } from '../../helpers/auth.js';
import { repartoDeSql } from '../../helpers/permisos-seed-sql.js';

const h = vi.hoisted(() => {
  type Fn = (...a: unknown[]) => unknown;
  const proveedor = '15021000-0000-4000-8000-0000000000f0';
  const nombre = (t: unknown) => (t as Record<symbol, string>)[Symbol.for('drizzle:Name')];
  /** Cadena thenable de drizzle que resuelve a `filas`. */
  const cadena = (filas: unknown[]) => {
    const valor = Promise.resolve(filas);
    const c: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'leftJoin', 'innerJoin', 'limit', 'offset', 'orderBy', 'groupBy', 'returning', 'for',
      'values', 'set', 'onConflictDoNothing', 'onConflictDoUpdate']) c[m] = () => c;
    c.then = (ok: Fn, ko: Fn) => valor.then(ok, ko);
    c.catch = (ko: Fn) => valor.catch(ko);
    c.finally = (f: () => void) => valor.finally(f);
    return c;
  };
  const db: Record<string, unknown> = {
    select: vi.fn(() => ({
      from: (tabla: unknown) => cadena(nombre(tabla) === 'users' ? [{ s: null, deletedAt: null, c: null, p: proveedor }] : []),
    })),
    insert: vi.fn(() => cadena([])),
    update: vi.fn(() => cadena([])),
    delete: vi.fn(() => cadena([])),
    execute: vi.fn(async () => []),
  };
  db.transaction = vi.fn(async (fn: (t: unknown) => unknown) => fn(db));
  const svc = {
    enCamino: vi.fn(), enFlit: vi.fn(), mensajerosParaProgramar: vi.fn(), recibirDeMensajero: vi.fn(), aplicarTarifa: vi.fn(),
    entregadoPorTransportadora: vi.fn(), registrarLecturaEnFlit: vi.fn(), conTramoDeActa: vi.fn(), exigirDespachoDesdeFlitSinEnlace: vi.fn(),
    recibirPorCorreo: vi.fn(), programarEntrega: vi.fn(), registrarSalidaExterna: vi.fn(), registrarLecturaEnCamino: vi.fn(),
    completarRutaFlit: vi.fn(),
  };
  return {
    proveedor, db, buscar: vi.fn(), guardar: vi.fn(), svc, parametros: vi.fn(), festivos: vi.fn(), pii: vi.fn(), logPii: vi.fn(),
    miRuta: vi.fn(),
  };
});

vi.mock('../../../src/db/client.js', () => ({
  db: h.db,
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../../src/shared/middleware/rateLimiter.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/shared/middleware/rateLimiter.js')>();
  const pasa = (_req: unknown, _res: unknown, next: () => void) => next();
  return { ...actual, apiLimiter: pasa, authLimiter: pasa, qrPublicLimiter: pasa };
});
vi.mock('../../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../../src/shared/middleware/audit.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/shared/middleware/audit.js')>()), audit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../src/shared/historial/permisos-intentos-denegados.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/shared/historial/permisos-intentos-denegados.js')>()),
  registrarIntentoDenegado: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../src/modules/flito-logistica/flito-logistica.idempotencia.js', () => ({
  buscarIdempotencia: h.buscar, guardarIdempotencia: h.guardar,
}));
vi.mock('../../../src/modules/flito-logistica/flito-logistica-flit.service.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica-flit.service.js')>(),
  enCamino: h.svc.enCamino, enFlit: h.svc.enFlit, mensajerosParaProgramar: h.svc.mensajerosParaProgramar,
  recibirDeMensajero: h.svc.recibirDeMensajero, aplicarTarifa: h.svc.aplicarTarifa, entregadoPorTransportadora: h.svc.entregadoPorTransportadora,
  registrarLecturaEnFlit: h.svc.registrarLecturaEnFlit, conTramoDeActa: h.svc.conTramoDeActa,
  exigirDespachoDesdeFlitSinEnlace: h.svc.exigirDespachoDesdeFlitSinEnlace, registrarLecturaEnCamino: h.svc.registrarLecturaEnCamino,
  completarRutaFlit: h.svc.completarRutaFlit,
}));
// G14: la ruta de S1 (`miRuta`) es un doble; aquí se prueba lo que el handler hace con ella.
vi.mock('../../../src/modules/flito-logistica/flito-logistica.consulta.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica.consulta.js')>(), miRuta: h.miRuta,
}));
vi.mock('../../../src/modules/flito-logistica/flito-logistica-tramos-auto.service.js', () => ({
  recibirPorCorreo: h.svc.recibirPorCorreo, programarEntrega: h.svc.programarEntrega, registrarSalidaExterna: h.svc.registrarSalidaExterna,
}));
// `leerDocumentosEnFlit` real, con el umbral y los festivos como dobles.
vi.mock('../../../src/modules/flito-logistica/flito-logistica-recogida.service.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica-recogida.service.js')>(), leerParametros: h.parametros,
}));
vi.mock('../../../src/modules/flito-logistica/flito-logistica-recogida.ots.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica-recogida.ots.js')>(), festivosEntre: h.festivos,
}));
vi.mock('../../../src/modules/siigo/siigo.pii.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/siigo/siigo.pii.js')>(), registrarAccesoCliente: h.pii,
}));
vi.mock('../../../src/shared/pii-audit.js', async (orig) => ({
  ...await orig<typeof import('../../../src/shared/pii-audit.js')>(), logPiiAccess: h.logPii,
}));

const BASE = '/api/flito/logistica/flit';
const VER = 'logistica.consola.ver';
const RECIBIR = 'logistica.flit.recibir';
const REGISTRAR = 'logistica.traslado.registrar';
const ENTREGAR = 'logistica.actas.entregar';
const U = () => randomUUID();

/** Cuerpos válidos. */
const VALIDOS = {
  recepcion: () => ({ mensajeroId: 7, trasladoIds: [U()], excepciones: [{ documentoId: U(), motivo: 'Se quedó en el organismo' }] }),
  correo: () => ({
    transportadora: 'Servientrega', guia: 'G-0001',
    porCompania: [{ companiaId: 5, costo: 12000.5, documentos: [{ tramiteId: U(), tipoDocumento: 'licencia_transito' }] }],
  }),
  programar: () => ({ companiaId: 5, documentoIds: [U()], mensajeroId: 7, direccion: null }),
  paqueteria: () => ({
    medio: 'paqueteria', companiaId: 5, documentoIds: [U()], transportadora: 'Interrapidísimo', guia: 'ABC123', costo: 15000,
    direccion: { direccionId: U() },
  }),
  tercero: () => ({
    medio: 'tercero', companiaId: 5, documentoIds: [U()],
    receptor: { nombre: 'Persona Demo', firma: 'data:image/png;base64,iVBORw0KGgo=' },
  }),
  tarifa: () => ({ lineaIds: [U(), U()] }),
};

type Servicio = keyof typeof h.svc;
type Ruta = {
  metodo: 'get' | 'post'; ruta: string; cuerpo?: () => object; funcion: string; frontera: 'sinEnlace' | 'sinEnlaceOProveedor';
  servicio: Servicio; status: 200 | 201;
};
const RUTAS: Ruta[] = [
  { metodo: 'get', ruta: '/en-camino', funcion: VER, frontera: 'sinEnlaceOProveedor', servicio: 'enCamino', status: 200 },
  { metodo: 'get', ruta: '/en-flit', funcion: VER, frontera: 'sinEnlaceOProveedor', servicio: 'enFlit', status: 200 },
  { metodo: 'get', ruta: '/companias/5/mensajeros', funcion: REGISTRAR, frontera: 'sinEnlaceOProveedor', servicio: 'mensajerosParaProgramar', status: 200 },
  { metodo: 'post', ruta: '/recepciones', cuerpo: VALIDOS.recepcion, funcion: RECIBIR, frontera: 'sinEnlace', servicio: 'recibirDeMensajero', status: 200 },
  { metodo: 'post', ruta: '/recepciones/correo', cuerpo: VALIDOS.correo, funcion: RECIBIR, frontera: 'sinEnlace', servicio: 'recibirPorCorreo', status: 200 },
  { metodo: 'post', ruta: '/entregas-programadas', cuerpo: VALIDOS.programar, funcion: REGISTRAR, frontera: 'sinEnlaceOProveedor', servicio: 'programarEntrega', status: 201 },
  { metodo: 'post', ruta: '/salidas-externas', cuerpo: VALIDOS.paqueteria, funcion: REGISTRAR, frontera: 'sinEnlace', servicio: 'registrarSalidaExterna', status: 201 },
  { metodo: 'post', ruta: '/lineas/aplicar-tarifa', cuerpo: VALIDOS.tarifa, funcion: REGISTRAR, frontera: 'sinEnlace', servicio: 'aplicarTarifa', status: 200 },
  { metodo: 'post', ruta: `/traslados/${U()}/entregado-transportadora`, cuerpo: () => ({}), funcion: ENTREGAR, frontera: 'sinEnlace', servicio: 'entregadoPorTransportadora', status: 200 },
];
/** El servicio real de FLIT (el doble de arriba solo reemplaza lo que llaman las rutas). */
const servicioReal = () => vi.importActual<typeof import('../../../src/modules/flito-logistica/flito-logistica-flit.service.js')>(
  '../../../src/modules/flito-logistica/flito-logistica-flit.service.js');
/** Lo que responde cada doble: la ruta lo devuelve tal cual. */
const RESPUESTA: Record<Servicio, unknown> = {
  enCamino: { generadoEn: '2026-12-13T12:00:00.000Z', grupos: [], porCorreo: [] },
  enFlit: { generadoEn: '2026-12-13T12:00:00.000Z', umbralAlerta: 3, grupos: [{ compania: { id: 5, nombre: 'ACME' } }] },
  mensajerosParaProgramar: { companiaId: 5, proveedor: null, mensajeros: [{ id: 9, nombre: 'Mensajero', proveedor: null }] },
  recibirDeMensajero: { recibidos: 1, excepciones: 1, trasladoIds: ['t-1'] },
  recibirPorCorreo: { recibidos: 1, excepciones: 0, trasladoIds: ['t-2'] },
  programarEntrega: { trasladoId: 't-3', actaId: 'a-3', documentos: 1, sinTarifa: false },
  registrarSalidaExterna: { trasladoId: 't-4', actaId: 'a-4', documentos: 1, sinTarifa: false },
  aplicarTarifa: { aplicadas: 2, sinVigencia: [], omitidas: [] },
  entregadoPorTransportadora: { trasladoId: 't-5', entregadoEn: '2026-12-13T12:00:00.000Z', documentos: 1 },
  registrarLecturaEnFlit: undefined, conTramoDeActa: undefined, exigirDespachoDesdeFlitSinEnlace: undefined,
  registrarLecturaEnCamino: undefined, completarRutaFlit: undefined,
};
const nombreDe = (r: Ruta) => `${r.metodo.toUpperCase()} ${r.ruta}`;

type Quien = 'admin' | 'proveedor' | 'compania' | 'auditor' | 'sinFuncion';
const tokens = new Map<Quien, string>();
async function token(quien: Quien): Promise<string> {
  if (!tokens.has(quien)) {
    const todas = [VER, RECIBIR, REGISTRAR, ENTREGAR];
    const opts = {
      admin: { role: 'admin', sub: 1, funciones: [...todas, 'logistica.direcciones.gestionar'] },
      proveedor: { role: 'proveedor_x', sub: 77, tipoEnlace: 'proveedor', flitoProveedorId: h.proveedor, funciones: todas },
      compania: { role: 'cliente', sub: 88, tipoEnlace: 'compania', funciones: todas },
      auditor: { role: 'auditor', sub: 3 },
      // Un rol que la foto no conoce no recibe ninguna función de partida (`helpers/auth.ts`); el auditor sí tiene
      // `logistica.consola.ver` (observa), así que no serviría para las lecturas.
      sinFuncion: { role: 'rol_sin_funciones', sub: 2 },
    }[quien];
    tokens.set(quien, await testToken(opts as never));
  }
  return tokens.get(quien)!;
}

// La app entera, importada al cargar el archivo (tras los dobles): en un `beforeAll` su import (todos los routers)
// puede pasar del `hookTimeout` de 10 s cuando corre junto a otros archivos.
const { createApp } = await import('../../../src/app.js');
const app = createApp();

beforeEach(() => {
  vi.clearAllMocks();
  h.buscar.mockResolvedValue(null);
  h.guardar.mockResolvedValue(undefined);
  for (const [k, v] of Object.entries(RESPUESTA)) h.svc[k as Servicio].mockResolvedValue(v);
  h.svc.conTramoDeActa.mockImplementation(async (filas: unknown[]) => filas.map((f) => ({ ...(f as object), tramo: null })));
  h.pii.mockResolvedValue(undefined);
  h.logPii.mockResolvedValue(undefined);
});

async function llamar(quien: Quien | null, metodo: 'get' | 'post', ruta: string, cuerpo?: unknown, cabeceras: Record<string, string> = {}) {
  let r = request(app)[metodo](`${BASE}${ruta}`);
  if (quien) r = r.set('Authorization', `Bearer ${await token(quien)}`);
  for (const [k, v] of Object.entries(cabeceras)) r = r.set(k, v);
  return cuerpo === undefined ? r : r.send(cuerpo as object);
}
const llamarRuta = (quien: Quien | null, r: Ruta) => llamar(quien, r.metodo, r.ruta, r.cuerpo?.());

describe('montaje (app.ts)', () => {
  it('GET /en-camino llega al router de FLIT (no-store), no al `GET /:id` del router principal', async () => {
    const r = await llamar('admin', 'get', '/en-camino');
    expect(r.status).toBe(200);
    expect(r.body).toEqual(RESPUESTA.enCamino);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(h.svc.enCamino).toHaveBeenCalledWith({ enlace: 'ninguno' });
  });

  it('cada ruta llama a SU servicio y responde lo que devuelve, con su código (201 al crear un tramo)', async () => {
    for (const ruta of RUTAS) {
      const r = await llamarRuta('admin', ruta);
      expect(r.status, nombreDe(ruta)).toBe(ruta.status);
      expect(r.body, nombreDe(ruta)).toEqual(RESPUESTA[ruta.servicio]);
      expect(h.svc[ruta.servicio], nombreDe(ruta)).toHaveBeenCalledOnce();
    }
  });

  it('las escrituras reciben el cuerpo validado y el contexto de la sesión (sin operar ajenas, alcance resuelto, la petición)', async () => {
    const cuerpo = VALIDOS.recepcion();
    await llamar('admin', 'post', '/recepciones', cuerpo);
    const [recibido, ctx] = h.svc.recibirDeMensajero.mock.calls[0]! as [unknown, Record<string, unknown>];
    expect(recibido).toEqual(cuerpo);
    expect(ctx).toMatchObject({ userId: 1, role: 'admin', operaAjenas: false, alcance: { enlace: 'ninguno' } });
    expect(ctx.req).toBeDefined();
    const id = U();
    await llamar('admin', 'post', `/traslados/${id}/entregado-transportadora`, {});
    expect(h.svc.entregadoPorTransportadora).toHaveBeenCalledWith(id, expect.objectContaining({ userId: 1 }));
    await llamar('admin', 'get', '/companias/5/mensajeros');
    expect(h.svc.mensajerosParaProgramar).toHaveBeenCalledWith(5, { enlace: 'ninguno' });
  });

  it('un error de negocio del servicio sale con su estado y `{ error, codigo, detalle }`; lo demás es 500 sin traza', async () => {
    const { DocumentoEnOtError } = await import('../../../src/modules/flito-logistica/flito-logistica-traslados.errors.js');
    const llaves = [{ tramiteId: U(), tipoDocumento: 'licencia_transito' as const }];
    h.svc.recibirPorCorreo.mockRejectedValueOnce(new DocumentoEnOtError(llaves));
    const r = await llamar('admin', 'post', '/recepciones/correo', VALIDOS.correo());
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ codigo: 'DOCUMENTO_EN_OT', detalle: { documentos: llaves } });
    h.svc.enFlit.mockRejectedValueOnce(new Error('select roto: columna x'));
    const e = await llamar('admin', 'get', '/en-flit');
    expect(e.status).toBe(500);
    expect(JSON.stringify(e.body)).not.toContain('columna x');
  });
});

describe('R7 y la libreta (B4)', () => {
  it('GET /en-flit registra la lectura de la ficha (`registrarLecturaEnFlit`) con la respuesta que entrega', async () => {
    const r = await llamar('admin', 'get', '/en-flit');
    expect(r.status).toBe(200);
    expect(h.svc.registrarLecturaEnFlit).toHaveBeenCalledWith(expect.anything(), RESPUESTA.enFlit);
  });

  it('`registrarLecturaEnFlit` (real): `search` con nombre, dirección y municipio, una fila por compañía; sin grupos no registra', async () => {
    const real = await servicioReal();
    const req = {} as never;
    await real.registrarLecturaEnFlit(req, { generadoEn: '', umbralAlerta: 3, grupos: [{}, {}] as never });
    expect(h.pii).toHaveBeenCalledWith(req, { accion: 'search', campos: ['name', 'address', 'city'], filas: 2 });
    h.pii.mockClear();
    await real.registrarLecturaEnFlit(req, { generadoEn: '', umbralAlerta: 3, grupos: [] });
    expect(h.pii).not.toHaveBeenCalled();
  });

  it('GET /en-camino registra la lectura (`registrarLecturaEnCamino`) con la respuesta que entrega', async () => {
    const r = await llamar('admin', 'get', '/en-camino');
    expect(r.status).toBe(200);
    expect(h.svc.registrarLecturaEnCamino).toHaveBeenCalledWith(expect.anything(), RESPUESTA.enCamino);
  });

  it('`registrarLecturaEnCamino` (real): `search` con el nombre, una fila por compañía distinta (grupos y correo); sin documentos no registra', async () => {
    const real = await servicioReal();
    const req = {} as never;
    const doc = (id: number) => ({ compania: { id, nombre: `Compañía ${id}` } });
    await real.registrarLecturaEnCamino(req, {
      generadoEn: '', grupos: [{ documentos: [doc(5), doc(6)] }, { documentos: [doc(5)] }], porCorreo: [doc(7), doc(6)],
    } as never);
    expect(h.pii).toHaveBeenCalledWith(req, { accion: 'search', campos: ['name'], filas: 3 });
    h.pii.mockClear();
    await real.registrarLecturaEnCamino(req, { generadoEn: '', grupos: [{ documentos: [] }], porCorreo: [] } as never);
    expect(h.pii).not.toHaveBeenCalled();
  });

  it('`guardar: true` sin `logistica.direcciones.gestionar`: 403 antes del servicio; con la función, 201', async () => {
    const libre = { direccion: 'Calle 1 # 2-3', municipio: 'Loma Verde', alias: 'Bodega' };
    const programar = { ...VALIDOS.programar(), direccion: { libre, guardar: true } };
    const r = await llamar('proveedor', 'post', '/entregas-programadas', programar);
    expect(r.status).toBe(403);
    expect(r.body.error).toMatch(/guardar direcciones/);
    expect(h.svc.programarEntrega).not.toHaveBeenCalled();
    expect(h.guardar).not.toHaveBeenCalled();
    // Sin `guardar`, el proveedor programa (lo suyo lo decide el servicio).
    expect((await llamar('proveedor', 'post', '/entregas-programadas', { ...programar, direccion: { libre, guardar: false } })).status).toBe(201);
    expect(h.svc.programarEntrega).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ alcance: { enlace: 'proveedor', proveedorId: h.proveedor } }));
    expect((await llamar('admin', 'post', '/entregas-programadas', programar)).status).toBe(201);
    expect((await llamar('admin', 'post', '/salidas-externas', { ...VALIDOS.paqueteria(), direccion: { libre, guardar: true } })).status).toBe(201);
  });
});

describe('GET /actas (G11)', () => {
  it('cada fila pasa por `conTramoDeActa` (el tramo de cada acta, una consulta)', async () => {
    const r = await request(app).get('/api/flito/logistica/actas').set('Authorization', `Bearer ${await token('admin')}`);
    expect(r.status).toBe(200);
    expect(h.svc.conTramoDeActa).toHaveBeenCalledOnce();
    expect(r.body).toEqual([]);
    expect(h.logPii).not.toHaveBeenCalled();
  });

  it('§16: si alguna fila trae `tramo.direccionEntrega`, la lectura queda en `pii_access_log` (`search`, una vez); sin ella, no', async () => {
    const leer = async () => request(app).get('/api/flito/logistica/actas').set('Authorization', `Bearer ${await token('admin')}`);
    h.svc.conTramoDeActa.mockResolvedValueOnce([
      { id: 'a-1', trasladoId: 't-1', tramo: { direccionEntrega: { direccion: 'Calle Demo 1', municipio: 'Loma Verde' } } },
      { id: 'a-2', trasladoId: 't-2', tramo: { direccionEntrega: null } },
      { id: 'a-3', trasladoId: null, tramo: null },
      { id: 'a-4', trasladoId: 't-4', tramo: { direccionEntrega: null, direccionMunicipio: 'Loma Verde' } },
    ]);
    expect((await leer()).status).toBe(200);
    expect(h.logPii).toHaveBeenCalledOnce();
    expect(h.logPii).toHaveBeenCalledWith(expect.anything(), {
      resourceTipo: 'flito_logistica_acta', accion: 'search', camposAccedidos: ['direccion_entrega', 'direccion_municipio'], motivo: 'filas=2',
    });
    h.logPii.mockClear();
    h.svc.conTramoDeActa.mockResolvedValueOnce([{ id: 'a-2', trasladoId: 't-2', tramo: { direccionEntrega: null } }]);
    expect((await leer()).status).toBe(200);
    expect(h.logPii).not.toHaveBeenCalled();
  });
});

describe('GET /mi-ruta (G14)', () => {
  const doc = { id: 'd-1', placa: 'ABC123', idFlit: 'F-1', numeroLt: 'LT-1' };
  /** B4-UI: «Dónde entregar» (copia del acta) de una entrega; `null` salvo lo que se pase. */
  type Donde = Partial<Record<'direccionEntrega' | 'direccionMunicipio' | 'direccionIndicaciones' | 'contactoNombre' | 'contactoTelefono', string>>;
  const entrega = (actaId: string, donde: Donde = {}) => ({
    actaId, companiaNombre: 'ACME', direccionEntrega: null, direccionMunicipio: null, direccionIndicaciones: null,
    contactoNombre: null, contactoTelefono: null, ...donde, documentos: [doc], destino: 'cliente', trasladoId: null, origen: null,
  });
  const rutaS1 = {
    generadoEn: '2026-12-13T12:00:00.000Z', paradas: [], motivosLlegada: [],
    entregas: [{ ...entrega('a-1', { direccionEntrega: 'Calle Demo 1' }), trasladoId: 't-1' }],
  };
  const tarjeta = (trasladoId: string, direccionEntrega: string | null, direccionMunicipio: string | null = null) => ({
    trasladoId, actaId: `a-${trasladoId}`, companiaNombre: 'ACME', direccionEntrega, direccionMunicipio,
    programadaEn: '2026-12-13T11:00:00.000Z', documentos: [doc],
  });
  const completa = (recogerEnFlit: unknown[], direccionEntrega: string | null = 'Calle Demo 1') => ({
    ...rutaS1, entregas: [{ ...rutaS1.entregas[0]!, direccionEntrega, origen: 'flit' }], recogerEnFlit,
  });
  const pedir = async () => request(app).get('/api/flito/logistica/mi-ruta')
    .set('Authorization', `Bearer ${await testToken({ role: 'mensajero', sub: 9 })}`);

  it('responde `completarRutaFlit(miRuta(ctx), ctx)`: viajan `recogerEnFlit` y `entregas[].origen`, con no-store', async () => {
    const r = completa([tarjeta('t-2', null)]);
    h.miRuta.mockResolvedValueOnce(rutaS1);
    h.svc.completarRutaFlit.mockResolvedValueOnce(r);
    const res = await pedir();
    expect([res.status, res.headers['cache-control']]).toEqual([200, 'no-store']);
    expect(res.body).toEqual(r);
    expect(h.miRuta).toHaveBeenCalledWith(expect.objectContaining({ userId: 9 }));
    expect(h.svc.completarRutaFlit).toHaveBeenCalledWith(rutaS1, h.miRuta.mock.calls[0]![0]);
  });

  it('§16: la dirección de una tarjeta cuenta en la misma fila de `logPiiAccess`; el nombre de su compañía, una fila por tarjeta', async () => {
    h.miRuta.mockResolvedValueOnce(rutaS1);
    h.svc.completarRutaFlit.mockResolvedValueOnce(completa([tarjeta('t-2', 'Carrera Demo 2'), tarjeta('t-3', null)]));
    expect((await pedir()).status).toBe(200);
    expect(h.logPii).toHaveBeenCalledOnce();
    expect(h.logPii).toHaveBeenCalledWith(expect.anything(), {
      resourceTipo: 'flito_logistica_acta', accion: 'read', camposAccedidos: ['direccion_entrega'], motivo: 'mi-ruta:entregas=1,recoger_en_flit=1',
    });
    expect(h.pii).toHaveBeenCalledOnce();
    expect(h.pii).toHaveBeenCalledWith(expect.anything(), { accion: 'search', campos: ['name'], filas: 2 });
  });

  it('sin tarjetas queda el registro de B2a; sin direcciones ni tarjetas, ninguna fila', async () => {
    h.miRuta.mockResolvedValueOnce(rutaS1);
    h.svc.completarRutaFlit.mockResolvedValueOnce(completa([]));
    expect((await pedir()).status).toBe(200);
    expect(h.logPii).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ motivo: 'mi-ruta:entregas=1' }));
    expect(h.pii).not.toHaveBeenCalled();
    h.logPii.mockClear();
    h.miRuta.mockResolvedValueOnce(rutaS1);
    h.svc.completarRutaFlit.mockResolvedValueOnce(completa([], null));
    expect((await pedir()).status).toBe(200);
    expect(h.logPii).not.toHaveBeenCalled();
    expect(h.pii).not.toHaveBeenCalled();
  });

  it('B4-UI §16 (a): «Dónde entregar» de las entregas y el municipio de una tarjeta van en UNA fila, columnas en orden fijo', async () => {
    const r = {
      ...rutaS1,
      entregas: [entrega('a-1', { direccionEntrega: 'Calle Demo 1', contactoNombre: 'Contacto Demo', contactoTelefono: '3000000000' }), entrega('a-2')],
      recogerEnFlit: [tarjeta('t-2', null, 'Loma Verde'), tarjeta('t-3', null)],
    };
    h.miRuta.mockResolvedValueOnce(rutaS1);
    h.svc.completarRutaFlit.mockResolvedValueOnce(r);
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(res.body).toEqual(r); // la respuesta lleva la copia del acta tal cual
    expect(h.logPii).toHaveBeenCalledOnce();
    expect(h.logPii).toHaveBeenCalledWith(expect.anything(), {
      resourceTipo: 'flito_logistica_acta', accion: 'read',
      camposAccedidos: ['direccion_entrega', 'direccion_municipio', 'contacto_nombre', 'contacto_telefono'],
      motivo: 'mi-ruta:entregas=1,recoger_en_flit=1',
    });
    expect(h.pii).toHaveBeenCalledWith(expect.anything(), { accion: 'search', campos: ['name'], filas: 2 }); // sin cambios
  });

  it('B4-UI §16 (b): solo teléfono o contacto, sin dirección, también deja la fila (antes de B4-UI no la dejaba)', async () => {
    h.miRuta.mockResolvedValueOnce(rutaS1);
    h.svc.completarRutaFlit.mockResolvedValueOnce({
      ...rutaS1, entregas: [entrega('a-1', { contactoTelefono: '3000000000' }), entrega('a-2', { contactoNombre: 'Contacto Demo' })], recogerEnFlit: [],
    });
    expect((await pedir()).status).toBe(200);
    expect(h.logPii).toHaveBeenCalledOnce();
    expect(h.logPii).toHaveBeenCalledWith(expect.anything(), {
      resourceTipo: 'flito_logistica_acta', accion: 'read', camposAccedidos: ['contacto_nombre', 'contacto_telefono'], motivo: 'mi-ruta:entregas=2',
    });
  });

  it('B4-UI §16 (c): nada personal (entregas todo `null`, tarjeta sin dirección ni municipio): ninguna fila de `logPiiAccess`', async () => {
    h.miRuta.mockResolvedValueOnce(rutaS1);
    h.svc.completarRutaFlit.mockResolvedValueOnce({ ...rutaS1, entregas: [entrega('a-1'), entrega('a-2')], recogerEnFlit: [tarjeta('t-2', null)] });
    expect((await pedir()).status).toBe(200);
    expect(h.logPii).not.toHaveBeenCalled();
    expect(h.pii).toHaveBeenCalledOnce(); // el nombre de la compañía de la tarjeta sigue en `registrarAccesoCliente`
  });
});

describe('`filaPiiMiRuta` (B4-UI, real): la única fila de `pii_access_log` de `GET /mi-ruta`', () => {
  const base = { generadoEn: '2026-12-13T12:00:00.000Z', paradas: [], motivosLlegada: [] };
  const vacia = { actaId: 'a-0', companiaNombre: 'ACME', direccionEntrega: null, documentos: [], destino: 'cliente', trasladoId: null };

  it('las cinco columnas salen en orden fijo, sin importar en qué entrega o tarjeta llegaron; el motivo solo cuenta', async () => {
    const { filaPiiMiRuta } = await servicioReal();
    const fila = filaPiiMiRuta({
      ...base,
      entregas: [
        { ...vacia, contactoTelefono: '3000000000' }, { ...vacia, direccionIndicaciones: 'Portería norte' },
        { ...vacia, direccionMunicipio: 'Loma Verde', contactoNombre: 'Contacto Demo' }, vacia,
      ],
      recogerEnFlit: [{ trasladoId: 't-1', actaId: 'a-1', companiaNombre: 'ACME', direccionEntrega: 'Calle Demo 1', direccionMunicipio: null, programadaEn: '', documentos: [] }],
    } as never);
    expect(fila).toEqual({
      resourceTipo: 'flito_logistica_acta', accion: 'read',
      camposAccedidos: ['direccion_entrega', 'direccion_municipio', 'direccion_indicaciones', 'contacto_nombre', 'contacto_telefono'],
      motivo: 'mi-ruta:entregas=3,recoger_en_flit=1',
    });
    expect(fila!.motivo).not.toMatch(/a-\d|t-\d|Calle|Loma|Contacto|3000/); // sin ids ni PII
  });

  it('solo tarjetas: `entregas=0`; sin nada personal (o una ruta de antes de B4-UI sin las claves), `null`', async () => {
    const { filaPiiMiRuta } = await servicioReal();
    const tarjeta = { trasladoId: 't-1', actaId: 'a-1', companiaNombre: 'ACME', direccionEntrega: null, direccionMunicipio: 'Loma Verde', programadaEn: '', documentos: [] };
    expect(filaPiiMiRuta({ ...base, entregas: [vacia], recogerEnFlit: [tarjeta] } as never)).toEqual({
      resourceTipo: 'flito_logistica_acta', accion: 'read', camposAccedidos: ['direccion_municipio'], motivo: 'mi-ruta:entregas=0,recoger_en_flit=1',
    });
    expect(filaPiiMiRuta({ ...base, entregas: [vacia], recogerEnFlit: [{ ...tarjeta, direccionMunicipio: null }] } as never)).toBeNull();
    expect(filaPiiMiRuta({ ...base, entregas: [] } as never)).toBeNull();
  });
});

describe('`completarRutaFlit` (G14, real): de quién es cada tarjeta y el `origen` de cada entrega', () => {
  /** `exec` doble: cada `select` resuelve a la siguiente tanda de filas y guarda sus campos y su `where`. */
  function exec(...tandas: unknown[][]) {
    const wheres: unknown[] = [];
    const campos: string[][] = [];
    const doble = {
      select: (sel?: Record<string, unknown>) => {
        campos.push(Object.keys(sel ?? {}));
        const filas = tandas.shift() ?? [];
        const c: Record<string, unknown> = {};
        for (const m of ['from', 'innerJoin', 'leftJoin', 'orderBy']) c[m] = () => c;
        c.where = (w: unknown) => { wheres.push(w); return c; };
        c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(filas).then(ok, ko);
        return c;
      },
    };
    return { doble, wheres, campos };
  }
  const sqlDe = (w: unknown) => new PgDialect().sqlToQuery(w as SQL);
  const ctxMensajero = { userId: 9, username: 'm', role: 'mensajero', operaAjenas: false, alcance: { enlace: 'ninguno' } };
  const rutaSin = { generadoEn: '2026-12-13T12:00:00.000Z', paradas: [], motivosLlegada: [], entregas: [] };

  it('propio: tramos `registrado` FLIT → cliente programados, con su acta `generada` del usuario; con `operaAjenas`, sin ese filtro', async () => {
    const real = await servicioReal();
    const propio = exec([]);
    expect(await real.completarRutaFlit(rutaSin as never, ctxMensajero as never, propio.doble as never)).toEqual({ ...rutaSin, recogerEnFlit: [] });
    const q = sqlDe(propio.wheres[0]);
    expect(q.sql).toContain('"flito_logistica_actas"."mensajero_id" = $');
    expect(q.params).toEqual(expect.arrayContaining(['registrado', 'flit', 'entrega_programada', 'generada', 9]));
    const ajeno = exec([]);
    await real.completarRutaFlit(rutaSin as never, { ...ctxMensajero, operaAjenas: true } as never, ajeno.doble as never);
    expect(sqlDe(ajeno.wheres[0]).sql).not.toContain('mensajero_id');
    expect(propio.wheres).toHaveLength(1); // sin tarjetas ni entregas con tramo, no hay más consultas
  });

  it('arma cada tarjeta con sus documentos, la dirección y el municipio del acta (B4-UI; sin contacto ni teléfono) y pone el `origen` de cada entrega; null sin traslado o sin tramo', async () => {
    const real = await servicioReal();
    const registradoEn = new Date('2026-12-13T11:00:00.000Z');
    const { doble, campos } = exec(
      [{ trasladoId: 't-1', actaId: 'a-1', companiaNombre: 'ACME', direccionEntrega: 'Calle Demo 1', direccionMunicipio: 'Loma Verde', registradoEn },
        { trasladoId: 't-2', actaId: 'a-2', companiaNombre: null, direccionEntrega: null, direccionMunicipio: null, registradoEn }],
      [{ trasladoId: 't-1', id: 'd-1', placa: 'AAA111', idFlit: 'F-1', numeroLt: 'LT-1' },
        { trasladoId: 't-1', id: 'd-2', placa: 'AAA111', idFlit: 'F-1', numeroLt: null }],
      [{ id: 't-9', origen: 'flit' }],
    );
    const entrega = (trasladoId: string | null) => ({ actaId: `a-${trasladoId}`, companiaNombre: 'ACME', direccionEntrega: null, documentos: [], destino: 'cliente', trasladoId });
    const r = await real.completarRutaFlit({ ...rutaSin, entregas: [entrega('t-9'), entrega(null), entrega('t-8')] } as never, ctxMensajero as never, doble as never);
    expect(r.entregas.map((e) => e.origen)).toEqual(['flit', null, null]);
    expect(r.recogerEnFlit).toEqual([
      { trasladoId: 't-1', actaId: 'a-1', companiaNombre: 'ACME', direccionEntrega: 'Calle Demo 1', direccionMunicipio: 'Loma Verde',
        programadaEn: registradoEn.toISOString(),
        documentos: [{ id: 'd-1', placa: 'AAA111', idFlit: 'F-1', numeroLt: 'LT-1' }, { id: 'd-2', placa: 'AAA111', idFlit: 'F-1', numeroLt: null }] },
      { trasladoId: 't-2', actaId: 'a-2', companiaNombre: null, direccionEntrega: null, direccionMunicipio: null, programadaEn: registradoEn.toISOString(), documentos: [] },
    ]);
    // La consulta de las tarjetas proyecta dirección y municipio del acta; ni contacto, ni teléfono, ni indicaciones, ni cédula.
    expect(campos[0]).toEqual(expect.arrayContaining(['direccionEntrega', 'direccionMunicipio']));
    for (const k of ['contactoNombre', 'contactoTelefono', 'contactoDocumento', 'direccionIndicaciones']) expect(campos[0]).not.toContain(k);
  });
});

describe('0368: el reparto de «Recibir en FLIT»', () => {
  it('`logistica.flit.recibir` lo reparte solo `admin` (ni proveedor ni mensajero)', () => {
    const dir = fileURLToPath(new URL('../../../src/db/migrations/', import.meta.url));
    const archivo = readdirSync(dir).find((f) => /^\d{4}_flito_logistica_flit\.sql$/.test(f));
    expect(archivo).toBeDefined();
    const reparto = repartoDeSql([readFileSync(path.join(dir, archivo!), 'utf8')], archivo);
    expect([...reparto].filter(([, codigos]) => codigos.has(RECIBIR)).map(([rol]) => rol)).toEqual(['admin']);
  });
});

describe('`leerDocumentosEnFlit` (contrato con S1)', () => {
  /** Ejecutor con una sola lectura (los documentos), ya con su `llegoEn`. */
  const exec = (filas: unknown[]) => ({ select: () => ({ from: () => ({ where: () => Promise.resolve(filas) }) }) }) as never;
  const fila = (documentoId: string, llegoEn: string) => ({
    documentoId, tramiteId: `t-${documentoId}`, companiaId: 5, proveedorLogisticaId: documentoId === 'martes' ? 'prov-a' : null, llegoEn: new Date(llegoEn),
  });

  it('días hábiles con la regla de «Hoy» (0 = llegó hoy) y alerta con `>=` el umbral `dias_alerta_en_flit`', async () => {
    const real = await servicioReal();
    h.parametros.mockResolvedValue({ diasAlertaEnFlit: 3 });
    h.festivos.mockResolvedValue(new Set<string>());
    // Viernes 2026-12-11 en Bogotá. Martes 8 → 3 hábiles; miércoles 9 → 2; hoy → 0.
    const r = await real.leerDocumentosEnFlit(exec([
      fila('martes', '2026-12-08T15:00:00Z'), fila('miercoles', '2026-12-09T15:00:00Z'), fila('hoy', '2026-12-11T14:00:00Z'),
    ]), { alcance: { enlace: 'ninguno' }, hoy: '2026-12-11' });
    expect(r.umbralAlerta).toBe(3);
    expect(r.documentos.map((d) => [d.documentoId, d.dias, d.alerta])).toEqual([['martes', 3, true], ['miercoles', 2, false], ['hoy', 0, false]]);
    expect(r.documentos[0]).toEqual({
      documentoId: 'martes', tramiteId: 't-martes', companiaId: 5, proveedorLogisticaId: 'prov-a', llegoEn: new Date('2026-12-08T15:00:00Z'), dias: 3, alerta: true,
    });
    expect(r.documentos[1]!.proveedorLogisticaId).toBeNull();
    expect(h.festivos).toHaveBeenCalledWith(expect.anything(), '2026-12-08', '2026-12-11');
  });

  it('un festivo no cuenta; `companiaIds` vacío no lee nada', async () => {
    const real = await servicioReal();
    h.parametros.mockResolvedValue({ diasAlertaEnFlit: 3 });
    h.festivos.mockResolvedValue(new Set(['2026-12-10']));
    const r = await real.leerDocumentosEnFlit(exec([fila('martes', '2026-12-08T15:00:00Z')]), { alcance: { enlace: 'ninguno' }, hoy: '2026-12-11' });
    expect(r.documentos[0]).toMatchObject({ dias: 2, alerta: false });
    const vacio = await real.leerDocumentosEnFlit({ select: () => { throw new Error('no debía leer'); } } as never,
      { alcance: { enlace: 'ninguno' }, companiaIds: [] });
    expect(vacio).toEqual({ umbralAlerta: 3, documentos: [] });
  });
});

describe('guardas (§3)', () => {
  it('sin token: 401 en las nueve rutas', async () => {
    for (const ruta of RUTAS) expect((await llamarRuta(null, ruta)).status, nombreDe(ruta)).toBe(401);
  });

  it('enlace compañía: 403 en las nueve rutas, sin llegar a la idempotencia', async () => {
    for (const ruta of RUTAS) expect((await llamarRuta('compania', ruta)).status, nombreDe(ruta)).toBe(403);
    expect(h.buscar).not.toHaveBeenCalled();
  });

  it('proveedor: 403 en cada ruta `soloSinEnlace()` (personal de FLIT), sin validar ni tocar la idempotencia', async () => {
    const soloFlit = RUTAS.filter((r) => r.frontera === 'sinEnlace');
    expect(soloFlit.map((r) => r.ruta.replace(/[0-9a-f-]{36}/, ':id'))).toEqual([
      '/recepciones', '/recepciones/correo', '/salidas-externas', '/lineas/aplicar-tarifa', '/traslados/:id/entregado-transportadora',
    ]);
    for (const ruta of soloFlit) {
      const r = await llamarRuta('proveedor', ruta);
      expect(r.status, nombreDe(ruta)).toBe(403);
      expect(r.body.codigo, nombreDe(ruta)).toBeUndefined();
    }
    // Ni con un cuerpo inválido: la frontera va antes que Zod.
    expect((await llamar('proveedor', 'post', '/salidas-externas', { medio: 'avion' })).status).toBe(403);
    expect(h.buscar).not.toHaveBeenCalled();
  });

  it('proveedor: pasa la frontera en las rutas `soloSinEnlaceOProveedor()` y el servicio recibe SU alcance', async () => {
    for (const ruta of RUTAS.filter((r) => r.frontera === 'sinEnlaceOProveedor')) {
      const r = await llamarRuta('proveedor', ruta);
      expect(r.status, nombreDe(ruta)).toBe(ruta.status);
    }
    const alcance = { enlace: 'proveedor', proveedorId: h.proveedor };
    expect(h.svc.enCamino).toHaveBeenCalledWith(alcance);
    expect(h.svc.enFlit).toHaveBeenCalledWith(alcance);
    expect(h.svc.mensajerosParaProgramar).toHaveBeenCalledWith(5, alcance);
    expect(h.svc.programarEntrega).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: 77, alcance }));
  });

  it('auditor (observa): lee «En camino» y «En FLIT» (foto: admin y auditor); no escribe ni ve los mensajeros', async () => {
    for (const ruta of RUTAS) {
      const r = await llamarRuta('auditor', ruta);
      expect(r.status, nombreDe(ruta)).toBe(ruta.funcion === VER ? 200 : 403);
    }
  });

  it('sin la función de la ruta: 403 que nombra esa función', async () => {
    for (const ruta of RUTAS) {
      const r = await llamarRuta('sinFuncion', ruta);
      expect(r.status, nombreDe(ruta)).toBe(403);
      expect(r.body.funcion, nombreDe(ruta)).toBe(ruta.funcion);
    }
  });
});

describe('Zod `.strict()`: 400 DATOS_INVALIDOS con `campo`', () => {
  type Caso = [string, string, unknown, string, string | RegExp];
  const CASOS: Caso[] = [
    // G2 — recepciones
    ['recepción sin mensajero', '/recepciones', { trasladoIds: [U()], excepciones: [] }, 'mensajeroId', 'El mensajero no es válido'],
    ['recepción con viajes repetidos', '/recepciones', (() => { const id = U(); return { mensajeroId: 7, trasladoIds: [id, id.toUpperCase()], excepciones: [] }; })(), 'trasladoIds', 'Hay viajes repetidos'],
    ['recepción sin la lista de «No llegó»', '/recepciones', { mensajeroId: 7, trasladoIds: [U()] }, 'excepciones', /excepciones es obligatorio/],
    ['«No llegó» con motivo corto', '/recepciones', { mensajeroId: 7, trasladoIds: [U()], excepciones: [{ documentoId: U(), motivo: 'no' }] }, 'excepciones.0.motivo', /al menos 3/],
    ['«No llegó» con motivo de 301 caracteres', '/recepciones', { mensajeroId: 7, trasladoIds: [U()], excepciones: [{ documentoId: U(), motivo: 'x'.repeat(301) }] }, 'excepciones.0.motivo', 'El motivo de «No llegó» admite máximo 300 caracteres'],
    ['recepción con un campo de más', '/recepciones', { ...VALIDOS.recepcion(), sede: 'Norte' }, 'sede', 'Campo no admitido: sede'],
    // G3 — correo
    ['correo con transportadora corta', '/recepciones/correo', { ...VALIDOS.correo(), transportadora: 'A' }, 'transportadora', /al menos 2/],
    ['correo con costo de 3 decimales', '/recepciones/correo', (() => { const c = VALIDOS.correo(); c.porCompania[0].costo = 10.123; return c; })(), 'porCompania.0.costo', 'El costo admite máximo 2 decimales'],
    ['correo con compañías repetidas', '/recepciones/correo', (() => { const c = VALIDOS.correo(); return { ...c, porCompania: [c.porCompania[0], { ...c.porCompania[0], documentos: [{ tramiteId: U(), tipoDocumento: 'placa' }] }] }; })(), 'porCompania', 'Hay compañías repetidas'],
    ['correo con la misma llave en dos compañías', '/recepciones/correo', (() => { const d = { tramiteId: U(), tipoDocumento: 'placa' }; return { transportadora: 'Servientrega', porCompania: [{ companiaId: 5, costo: 0, documentos: [d] }, { companiaId: 6, costo: 0, documentos: [d] }] }; })(), 'porCompania', 'Hay documentos repetidos'],
    // Épica #15055 (ADR-0063): la clave es la del catálogo (`RE_CLAVE_DOCUMENTO`); que esté activa lo decide el servicio.
    ['correo con tipo de documento con forma inválida', '/recepciones/correo', (() => { const c = VALIDOS.correo(); return { ...c, porCompania: [{ ...c.porCompania[0], documentos: [{ tramiteId: U(), tipoDocumento: 'SOAT-2026' }] }] }; })(), 'porCompania.0.documentos.0.tipoDocumento', /clave de un documento del catálogo/],
    // G6 — programar (la dirección es la de B4 y es obligatoria: `null` = sin dirección)
    ['programar sin documentos', '/entregas-programadas', { ...VALIDOS.programar(), documentoIds: [] }, 'documentoIds', 'Seleccione al menos un documento'],
    ['programar sin la clave `direccion`', '/entregas-programadas', { companiaId: 5, documentoIds: [U()], mensajeroId: 7 }, 'direccion', 'La dirección de entrega es obligatoria (null si va sin dirección)'],
    ['paquetería sin la clave `direccion`', '/salidas-externas', (() => { const { direccion: _d, ...resto } = VALIDOS.paqueteria(); return resto; })(), 'direccion', 'La dirección de entrega es obligatoria (null si va sin dirección)'],
    ['programar con dirección guardada y escrita a la vez', '/entregas-programadas', { ...VALIDOS.programar(), direccion: { direccionId: U(), libre: { direccion: 'Calle 1 # 2-3', municipio: 'Loma Verde' }, guardar: false } }, 'direccion.libre', /no las dos/],
    ['programar con compañía decimal', '/entregas-programadas', { ...VALIDOS.programar(), companiaId: 5.5 }, 'companiaId', 'La compañía no es válida'],
    // G7 — salida externa
    ['salida con medio desconocido', '/salidas-externas', { ...VALIDOS.tercero(), medio: 'avion' }, 'medio', 'El medio debe ser paqueteria o tercero'],
    ['paquetería sin guía', '/salidas-externas', (() => { const { guia: _g, ...resto } = VALIDOS.paqueteria(); return resto; })(), 'guia', 'La guía es obligatoria'],
    ['paquetería con costo negativo', '/salidas-externas', { ...VALIDOS.paqueteria(), costo: -1 }, 'costo', 'El costo no puede ser negativo'],
    ['tercero sin firma', '/salidas-externas', { ...VALIDOS.tercero(), receptor: { nombre: 'Persona Demo' } }, 'receptor.firma', 'La firma de quien recoge es obligatoria'],
    ['tercero con cédula (no se pide: D8)', '/salidas-externas', { ...VALIDOS.tercero(), receptor: { nombre: 'Persona Demo', firma: 'data:image/png;base64,AA==', cedula: '1000000001' } }, 'receptor.cedula', 'Campo no admitido: cedula'],
    ['tercero con dirección (solo paquetería)', '/salidas-externas', { ...VALIDOS.tercero(), direccion: null }, 'direccion', 'Campo no admitido: direccion'],
    // G9 — aplicar tarifa
    ['aplicar tarifa sin líneas', '/lineas/aplicar-tarifa', {}, 'lineaIds', 'lineaIds es obligatorio'],
    ['aplicar tarifa con una línea que no es uuid', '/lineas/aplicar-tarifa', { lineaIds: ['17'] }, 'lineaIds.0', 'Cada línea debe ser un identificador válido'],
    // G8 — «La transportadora entregó»: cuerpo vacío
    ['entregado con un campo', `/traslados/${U()}/entregado-transportadora`, { guia: 'ABC123' }, 'guia', 'Campo no admitido: guia'],
  ];

  it.each(CASOS)('%s → 400 `%s`', async (_titulo, ruta, cuerpo, campo, mensaje) => {
    const r = await llamar('admin', 'post', ruta, cuerpo);
    expect(r.status).toBe(400);
    expect(r.body.codigo).toBe('DATOS_INVALIDOS');
    expect(r.body.campo).toBe(campo);
    if (typeof mensaje === 'string') expect(r.body.error).toBe(mensaje);
    else expect(r.body.error).toMatch(mensaje);
    expect(h.buscar).not.toHaveBeenCalled();
  });

  it('cada POST rechaza un cuerpo que no es un objeto', async () => {
    for (const ruta of RUTAS.filter((r) => r.metodo === 'post')) {
      const r = await llamar('admin', 'post', ruta.ruta, [1, 2]);
      expect(r.status, nombreDe(ruta)).toBe(400);
      expect(r.body, nombreDe(ruta)).toMatchObject({ codigo: 'DATOS_INVALIDOS', campo: '' });
    }
  });

  it('las variantes válidas de cada cuerpo pasan Zod y llegan al servicio', async () => {
    const variantes: Array<[string, unknown]> = [
      ['/recepciones', { mensajeroId: 7, trasladoIds: [U()], excepciones: [] }],
      ['/recepciones/correo', { ...VALIDOS.correo(), guia: undefined }],
      ['/entregas-programadas', { ...VALIDOS.programar(), direccion: { direccionId: U() } }],
      ['/entregas-programadas', { ...VALIDOS.programar(), direccion: { libre: { direccion: 'Calle 1 # 2-3', municipio: 'Loma Verde', alias: 'Bodega' }, guardar: true } }],
      ['/entregas-programadas', { ...VALIDOS.programar(), direccion: { libre: { direccion: 'Calle 1 # 2-3', municipio: 'Loma Verde' }, guardar: false } }],
      ['/salidas-externas', VALIDOS.tercero()],
      ['/salidas-externas', { ...VALIDOS.paqueteria(), direccion: null, costo: 0 }],
    ];
    for (const [ruta, cuerpo] of variantes) {
      const r = await llamar('admin', 'post', ruta, cuerpo);
      expect(r.status, `${ruta} ${JSON.stringify(cuerpo)}`).toBe(RUTAS.find((x) => x.ruta === ruta)!.status);
    }
  });
});

describe('parámetros de ruta', () => {
  it('`companiaId` que no es un id entero positivo: 404 COMPANIA_NO_ENCONTRADA', async () => {
    for (const id of ['abc', '0', '-3', '2147483648']) {
      const r = await llamar('admin', 'get', `/companias/${id}/mensajeros`);
      expect(r.status, id).toBe(404);
      expect(r.body.codigo, id).toBe('COMPANIA_NO_ENCONTRADA');
    }
  });

  it('`:id` del viaje que no es uuid: 404 TRASLADO_NO_ENCONTRADO', async () => {
    const r = await llamar('admin', 'post', '/traslados/123/entregado-transportadora', {});
    expect(r.status).toBe(404);
    expect(r.body.codigo).toBe('TRASLADO_NO_ENCONTRADO');
  });
});

describe('Idempotency-Key', () => {
  it('la clave se prefija con el usuario y la ruta; la respuesta se guarda y la réplica la devuelve sin re-ejecutar', async () => {
    const clave = U();
    const r = await llamar('admin', 'post', '/entregas-programadas', VALIDOS.programar(), { 'Idempotency-Key': clave });
    expect(r.status).toBe(201);
    expect(h.buscar).toHaveBeenCalledWith(`1:flit-entregas-programadas:${clave}`);
    expect(h.guardar).toHaveBeenCalledWith(`1:flit-entregas-programadas:${clave}`, 201, RESPUESTA.programarEntrega);
    h.buscar.mockResolvedValueOnce({ status: 201, body: RESPUESTA.programarEntrega });
    const replica = await llamar('admin', 'post', '/entregas-programadas', VALIDOS.programar(), { 'Idempotency-Key': clave });
    expect(replica.status).toBe(201);
    expect(replica.body).toEqual(RESPUESTA.programarEntrega);
    expect(h.svc.programarEntrega).toHaveBeenCalledOnce();
  });

  it('un error no se guarda: el reintento con la misma clave vuelve a ejecutar', async () => {
    const { RecepcionVaciaError } = await import('../../../src/modules/flito-logistica/flito-logistica-traslados.errors.js');
    h.svc.recibirDeMensajero.mockRejectedValueOnce(new RecepcionVaciaError());
    const clave = U();
    expect((await llamar('admin', 'post', '/recepciones', VALIDOS.recepcion(), { 'Idempotency-Key': clave })).status).toBe(422);
    expect((await llamar('admin', 'post', '/recepciones', VALIDOS.recepcion(), { 'Idempotency-Key': clave })).status).toBe(200);
    expect(h.guardar).toHaveBeenCalledOnce();
  });
});

describe('G10 — desglose de Finanzas: en `vigente` también `incluido` y `sin_tarifa`; Σ solo liquidables (R1)', () => {
  const BASE = { tramiteId: 'tramite-g10', idFlit: 'FLIT-0001', placa: 'ABC123' };
  const T0 = '2026-09-15T15:00:00.000Z';
  const linea = (o: Partial<LineaTrasladoLogistica> = {}): LineaTrasladoLogistica => ({
    id: 'l1', documentoId: 'd1', trasladoId: 'tr1', destino: 'cliente', conceptoPrecio: 'logistica_cliente', precio: 15000,
    tarifaVigenciaId: 'vig-1', ...o,
  });
  const COBRA = linea();
  const INCLUIDO = linea({ id: 'l2', documentoId: 'd2', conceptoPrecio: 'incluido', precio: 0, tarifaVigenciaId: null, cobraEnLineaId: 'l1' });
  const SIN_TARIFA = linea({ id: 'l3', documentoId: 'd3', trasladoId: 'tr2', conceptoPrecio: 'sin_tarifa', precio: null, tarifaVigenciaId: null });
  /** `.logistica` de `calcular` (vigente) o de `liquidacionDe` (sellado): `traslados` son las que cobran. */
  const logistica = (o: Record<string, unknown> = {}) => ({
    valor: 15000, origen: 'Tarifa', bloquea: false, tarifa: 35000, viajes: [], totalViajes: 1, traslados: [COBRA], ...o,
  }) as never;
  const finanzas = () => import('../../../src/modules/finanzas/finanzas.viajes-logistica.js');

  it('vigente: `traslados` trae las tres; `totalTraslados` y la regla de cobro cuentan solo la que cobra', async () => {
    const { desgloseDe } = await finanzas();
    const d = desgloseDe(BASE, logistica(), null, [COBRA, INCLUIDO, SIN_TARIFA]);
    expect(d).toMatchObject({ origen: 'vigente', liquidado: false, gestionaLogistica: true, totalLogistica: 15000 });
    expect(d.traslados).toEqual([COBRA, INCLUIDO, SIN_TARIFA]);
    expect(d.totalTraslados).toBe(15000);
    // valor = Σ liquidables + adicionales → la tarifa base no se cobra (no la descuadran `incluido` ni `sin_tarifa`).
    expect(d.tarifa).toBeNull();
    expect(d.totalViajes).toBe(0);
  });

  it('`sumaLiquidable`: `incluido`, `sin_tarifa` y un precio null no suman; los liquidables (costo externo incluido) sí', async () => {
    const { sumaLiquidable } = await finanzas();
    expect(sumaLiquidable([COBRA, INCLUIDO, SIN_TARIFA, linea({ id: 'l4', conceptoPrecio: 'costo_externo', precio: 3334.5 })])).toBe(18334.5);
    expect(sumaLiquidable([INCLUIDO, SIN_TARIFA])).toBe(0);
  });

  it('R1: un sello anterior (sin los campos de P10) se lee igual, y lo sellado no mira las visibles', async () => {
    const { desgloseDe } = await finanzas();
    const viejo = [
      { id: 'l1', documentoId: 'd1', trasladoId: 'tr1', destino: 'flit', conceptoPrecio: 'logistica_flit', precio: 10000, tarifaVigenciaId: null },
      { id: 'l2', documentoId: 'd1', trasladoId: 'tr1', destino: 'cliente', conceptoPrecio: 'logistica_cliente', precio: 0, tarifaVigenciaId: 'vig-1' },
    ] as LineaTrasladoLogistica[];
    const copia = structuredClone(viejo);
    const d = desgloseDe(BASE, logistica({ valor: 90000, viajes: [], totalViajes: 1, traslados: viejo }), T0, [COBRA, INCLUIDO, SIN_TARIFA]);
    expect(d.origen).toBe('sellado');
    expect(d.traslados).toEqual(copia);
    expect(d.traslados!.map((l) => Object.keys(l).sort())).toEqual(copia.map((l) => Object.keys(l).sort()));
    expect(d.totalTraslados).toBe(10000);
    expect(d.totalLogistica).toBe(90000);
    // Un sello sin la clave sigue siendo null (no se sabe), no `[]`.
    expect(desgloseDe(BASE, logistica({ traslados: null }), T0).traslados).toBeNull();
  });

  it('`lineasVisiblesDe` y `trasladosDe`: visibles = las que cobran + `incluido` y `sin_tarifa` entregadas, con los campos del tramo', async () => {
    const { lineasVisiblesDe, trasladosDe } = await import('../../../src/modules/flito-logistica/flito-logistica-traslados-liquidacion.js');
    const T = 'tramite-g10';
    const fila = (id: string, o: Record<string, unknown> = {}) => ({
      id, documentoId: `doc-${id}`, trasladoId: 'tr1', destino: 'cliente', estado: 'entregado', conceptoPrecio: 'logistica_cliente',
      precio: '15000.00', tarifaVigenciaId: 'vig-1', createdAt: '2026-12-01T10:00:00Z', tramiteId: T, legado: false,
      origen: 'flit', medio: 'paqueteria', transportadora: 'Interrapidísimo', guia: 'G-1', registradoEn: '2026-12-01T10:00:00Z',
      tipoDocumento: 'licencia_transito', cobraEnLineaId: null, ...o,
    });
    const filas = [
      fila('b-incluido', { conceptoPrecio: 'incluido', precio: '0.00', tipoDocumento: 'placa', nombreDocumento: 'Placa', cobraEnLineaId: 'a-cobra', createdAt: '2026-12-01T10:00:01Z' }),
      fila('a-cobra'),
      fila('c-sin-tarifa', { conceptoPrecio: 'sin_tarifa', precio: null, tarifaVigenciaId: null, createdAt: '2026-12-02T10:00:00Z' }),
      fila('d-en-ruta', { estado: 'en_ruta' }),
      fila('e-legado', { legado: true }),
      fila('f-otro-tramite', { tramiteId: 'otro' }),
    ];
    const exec = { select: () => ({ from: () => ({ innerJoin: () => ({ innerJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve(filas) }) }) }) }) }) } as never;
    const visibles = await lineasVisiblesDe(exec, T);
    expect(visibles.map((l) => [l.id, l.conceptoPrecio, l.precio])).toEqual([
      ['a-cobra', 'logistica_cliente', 15000], ['b-incluido', 'incluido', 0], ['c-sin-tarifa', 'sin_tarifa', null],
    ]);
    expect(visibles[1]).toEqual({
      id: 'b-incluido', documentoId: 'doc-b-incluido', trasladoId: 'tr1', destino: 'cliente', conceptoPrecio: 'incluido', precio: 0,
      tarifaVigenciaId: 'vig-1', origen: 'flit', medio: 'paqueteria', transportadora: 'Interrapidísimo', guia: 'G-1',
      fecha: '2026-12-01T10:00:00.000Z', tipoDocumento: 'placa', nombreDocumento: 'Placa', cobraEnLineaId: 'a-cobra',
    });
    expect((await trasladosDe(exec, T)).map((l) => l.id)).toEqual(['a-cobra']);
  });
});
