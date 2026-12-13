// Épica #15021, N2 — paso F0 (contract-first; delta `docs/diseno/epica-15021-n2-b3u-delta.md` §3 y §6) de la API de
// FLIT, `/api/flito/logistica/flit`, con la app REAL (`createApp()`): el montaje antes del router principal de logística
// (su `GET /:id` capturaría `/flit`), 401 sin sesión, la frontera por enlace (compañía fuera de todo; proveedor fuera de
// las rutas `soloSinEnlace()`), la función de cada ruta, el Zod `.strict()` de cada escritura (400 `DATOS_INVALIDOS`
// con `campo`), los 404 de parámetro y el stub 501 `NO_IMPLEMENTADO`, que la idempotencia NO guarda (es un error: el
// reintento con la misma clave vuelve a pasar). El paso de servicios cambia aquí los 501 por sus respuestas.
//
// Doble de BD mínimo: la lectura de `users` (sesión y alcance del proveedor) devuelve una fila viva; lo demás, vacío.
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { testToken } from '../../helpers/auth.js';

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
  return { proveedor, db, buscar: vi.fn(), guardar: vi.fn() };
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

const BASE = '/api/flito/logistica/flit';
const VER = 'logistica.consola.ver';
const RECIBIR = 'logistica.flit.recibir';
const REGISTRAR = 'logistica.traslado.registrar';
const ENTREGAR = 'logistica.actas.entregar';
const U = () => randomUUID();

/** Cuerpos válidos (el stub responde 501 tras validarlos). */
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

type Ruta = { metodo: 'get' | 'post'; ruta: string; cuerpo?: () => object; funcion: string; frontera: 'sinEnlace' | 'sinEnlaceOProveedor' };
const RUTAS: Ruta[] = [
  { metodo: 'get', ruta: '/en-camino', funcion: VER, frontera: 'sinEnlaceOProveedor' },
  { metodo: 'get', ruta: '/en-flit', funcion: VER, frontera: 'sinEnlaceOProveedor' },
  { metodo: 'get', ruta: '/companias/5/mensajeros', funcion: REGISTRAR, frontera: 'sinEnlaceOProveedor' },
  { metodo: 'post', ruta: '/recepciones', cuerpo: VALIDOS.recepcion, funcion: RECIBIR, frontera: 'sinEnlace' },
  { metodo: 'post', ruta: '/recepciones/correo', cuerpo: VALIDOS.correo, funcion: RECIBIR, frontera: 'sinEnlace' },
  { metodo: 'post', ruta: '/entregas-programadas', cuerpo: VALIDOS.programar, funcion: REGISTRAR, frontera: 'sinEnlaceOProveedor' },
  { metodo: 'post', ruta: '/salidas-externas', cuerpo: VALIDOS.paqueteria, funcion: REGISTRAR, frontera: 'sinEnlace' },
  { metodo: 'post', ruta: '/lineas/aplicar-tarifa', cuerpo: VALIDOS.tarifa, funcion: REGISTRAR, frontera: 'sinEnlace' },
  { metodo: 'post', ruta: `/traslados/${U()}/entregado-transportadora`, cuerpo: () => ({}), funcion: ENTREGAR, frontera: 'sinEnlace' },
];
const nombreDe = (r: Ruta) => `${r.metodo.toUpperCase()} ${r.ruta}`;

type Quien = 'admin' | 'proveedor' | 'compania' | 'auditor' | 'sinFuncion';
const tokens = new Map<Quien, string>();
async function token(quien: Quien): Promise<string> {
  if (!tokens.has(quien)) {
    const todas = [VER, RECIBIR, REGISTRAR, ENTREGAR];
    const opts = {
      admin: { role: 'admin', sub: 1, funciones: todas },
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
});

async function llamar(quien: Quien | null, metodo: 'get' | 'post', ruta: string, cuerpo?: unknown, cabeceras: Record<string, string> = {}) {
  let r = request(app)[metodo](`${BASE}${ruta}`);
  if (quien) r = r.set('Authorization', `Bearer ${await token(quien)}`);
  for (const [k, v] of Object.entries(cabeceras)) r = r.set(k, v);
  return cuerpo === undefined ? r : r.send(cuerpo as object);
}
const llamarRuta = (quien: Quien | null, r: Ruta) => llamar(quien, r.metodo, r.ruta, r.cuerpo?.());

describe('montaje (app.ts)', () => {
  it('GET /en-camino llega al router de FLIT (501 del stub, no-store), no al `GET /:id` del router principal', async () => {
    const r = await llamar('admin', 'get', '/en-camino');
    expect(r.status).toBe(501);
    expect(r.body).toEqual({ error: 'Esta operación todavía no está disponible', codigo: 'NO_IMPLEMENTADO' });
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('cada ruta del contrato existe: con sesión de Operaciones y cuerpo válido, 501 del stub', async () => {
    for (const ruta of RUTAS) {
      const r = await llamarRuta('admin', ruta);
      expect(r.status, nombreDe(ruta)).toBe(501);
      expect(r.body.codigo, nombreDe(ruta)).toBe('NO_IMPLEMENTADO');
    }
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

  it('proveedor: pasa la frontera en las rutas `soloSinEnlaceOProveedor()` (lo suyo lo filtra el servicio)', async () => {
    for (const ruta of RUTAS.filter((r) => r.frontera === 'sinEnlaceOProveedor')) {
      const r = await llamarRuta('proveedor', ruta);
      expect(r.status, nombreDe(ruta)).toBe(501);
    }
  });

  it('auditor (observa): lee «En camino» y «En FLIT» (foto: admin y auditor); no escribe ni ve los mensajeros', async () => {
    for (const ruta of RUTAS) {
      const r = await llamarRuta('auditor', ruta);
      expect(r.status, nombreDe(ruta)).toBe(ruta.funcion === VER ? 501 : 403);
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
    ['recepción con un campo de más', '/recepciones', { ...VALIDOS.recepcion(), sede: 'Norte' }, 'sede', 'Campo no admitido: sede'],
    // G3 — correo
    ['correo con transportadora corta', '/recepciones/correo', { ...VALIDOS.correo(), transportadora: 'A' }, 'transportadora', /al menos 2/],
    ['correo con costo de 3 decimales', '/recepciones/correo', (() => { const c = VALIDOS.correo(); c.porCompania[0].costo = 10.123; return c; })(), 'porCompania.0.costo', 'El costo admite máximo 2 decimales'],
    ['correo con compañías repetidas', '/recepciones/correo', (() => { const c = VALIDOS.correo(); return { ...c, porCompania: [c.porCompania[0], { ...c.porCompania[0], documentos: [{ tramiteId: U(), tipoDocumento: 'placa' }] }] }; })(), 'porCompania', 'Hay compañías repetidas'],
    ['correo con la misma llave en dos compañías', '/recepciones/correo', (() => { const d = { tramiteId: U(), tipoDocumento: 'placa' }; return { transportadora: 'Servientrega', porCompania: [{ companiaId: 5, costo: 0, documentos: [d] }, { companiaId: 6, costo: 0, documentos: [d] }] }; })(), 'porCompania', 'Hay documentos repetidos'],
    ['correo con tipo de documento ajeno', '/recepciones/correo', (() => { const c = VALIDOS.correo(); return { ...c, porCompania: [{ ...c.porCompania[0], documentos: [{ tramiteId: U(), tipoDocumento: 'soat' }] }] }; })(), 'porCompania.0.documentos.0.tipoDocumento', /licencia_transito o placa/],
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

  it('las variantes válidas de cada cuerpo pasan Zod (501 del stub)', async () => {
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
      expect(r.status, `${ruta} ${JSON.stringify(cuerpo)}`).toBe(501);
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
  it('la clave se prefija con el usuario y la ruta, y el 501 del stub no se guarda (el reintento vuelve a pasar)', async () => {
    const clave = U();
    for (let i = 0; i < 2; i++) {
      const r = await llamar('admin', 'post', '/recepciones', VALIDOS.recepcion(), { 'Idempotency-Key': clave });
      expect(r.status).toBe(501);
    }
    expect(h.buscar).toHaveBeenCalledTimes(2);
    expect(h.buscar).toHaveBeenNthCalledWith(1, `1:flit-recepciones:${clave}`);
    expect(h.guardar).not.toHaveBeenCalled();
  });
});
