// Épica #15021, bloque 2 (F0 contract-first; delta §2, §7 y §8) — Rutas de la ruta del mensajero en
// `/api/flito/logistica/recogida`, todavía sin servicio: guardas REALES por enlace y función, 404/400 de forma (el Zod del
// contrato), 501 `RUTA_NO_IMPLEMENTADA` con un cuerpo válido, `no-store` en las dos lecturas y que un 501 no quede
// guardado bajo la `Idempotency-Key` (G8: solo un 2xx). Cuando B2a cablee los servicios, el 501 se cambia por sus casos.
import 'express-async-errors';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { MAX_CAMBIOS_A_FLIT, MAX_MOTIVO_RECOGIDA } from '@operaciones/shared-types';
import { chain } from '../helpers/db.js';
import { conAlcance } from '../helpers/frontera.js';
import { testToken } from '../helpers/auth.js';

const selectMock = vi.fn().mockImplementation(() => chain([]));
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, selectDistinct: selectMock, insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
const idem = vi.hoisted(() => ({ buscarIdempotencia: vi.fn(), guardarIdempotencia: vi.fn() }));
vi.mock('../../src/modules/flito-logistica/flito-logistica.idempotencia.js', () => idem);

const { default: recogidaRoutes, CODIGO_RUTA_NO_IMPLEMENTADA } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.routes.js');
const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');

const BASE = '/api/flito/logistica/recogida';
const ID = '15021000-0000-4000-8000-0000000000b2';
const PROV = '15021000-0000-4000-8000-000000000001';
const MOTIVO = '15021000-0000-4000-8000-0000000000c1';
const FUNCIONES = ['logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.confirmar', 'logistica.documento.escanear'];
// Sin datos de personas reales: el firmante y la firma son de relleno.
const FIRMANTE = { nombre: 'Funcionario de prueba', firma: 'data:image/png;base64,AAAA' };
const CIERRE = { firmante: FIRMANTE, cambiosAFlit: [], pendientesComoNoEstaba: false };

type Metodo = 'get' | 'post';
type Ruta = readonly [Metodo, string, object?];
type Quien = 'admin' | 'proveedor' | 'compania';

const app = express();
app.use(express.json());
app.use(BASE, conAlcance('logistica', recogidaRoutes));
app.use(errorHandler);

const tokens = new Map<Quien, string>();
async function token(quien: Quien): Promise<string> {
  if (!tokens.has(quien)) {
    const opts = {
      admin: { role: 'admin', sub: 1, funciones: FUNCIONES },
      proveedor: { role: 'proveedor_x', sub: 77, tipoEnlace: 'proveedor', flitoProveedorId: PROV, funciones: FUNCIONES },
      compania: { role: 'cliente', sub: 88, tipoEnlace: 'compania', funciones: FUNCIONES },
    }[quien];
    tokens.set(quien, await testToken(opts as never));
  }
  return tokens.get(quien)!;
}

async function llamar(quien: Quien | string, [metodo, ruta, cuerpo]: Ruta, cabeceras: Record<string, string> = {}) {
  const bearer = quien === 'admin' || quien === 'proveedor' || quien === 'compania' ? await token(quien) : quien;
  let r = request(app)[metodo](`${BASE}${ruta}`).set('Authorization', `Bearer ${bearer}`);
  for (const [k, v] of Object.entries(cabeceras)) r = r.set(k, v);
  return cuerpo === undefined ? r : r.send(cuerpo);
}

// Lo del mensajero y las dos lecturas (`soloSinEnlaceOProveedor`), y lo de Operaciones (`soloSinEnlace`).
const MENSAJERO: Ruta[] = [
  ['post', `/items/${ID}/marcar`, { resultado: 'recogido' }],
  ['post', `/ots/${ID}/extras`, { placa: 'ABC123' }],
  ['post', `/ots/${ID}/cerrar`, CIERRE],
];
const LECTURAS: Ruta[] = [['get', '/novedades'], ['get', `/ots/${ID}/items`]];
const RESOLVER: Ruta = ['post', `/novedades/${ID}/resolver`, { resolucion: 'sin_accion' }];
const TODAS: Ruta[] = [...MENSAJERO, ...LECTURAS, RESOLVER];

function esNoImplementada(r: { status: number; body: { codigo?: string } }): void {
  expect([r.status, r.body.codigo]).toEqual([501, CODIGO_RUTA_NO_IMPLEMENTADA]);
}

beforeEach(() => {
  vi.clearAllMocks();
  idem.buscarIdempotencia.mockResolvedValue(null);
  idem.guardarIdempotencia.mockResolvedValue(undefined);
});

describe('Épica #15021 bloque 2 — ruta del mensajero: guardas (§7)', () => {
  it.each(TODAS)('la compañía no alcanza %s %s: 403, aunque tenga la función', async (...ruta) => {
    const r = await llamar('compania', ruta as unknown as Ruta);
    expect([r.status, r.body]).toEqual([403, { error: 'Sin permisos' }]);
  });

  it('el proveedor no resuelve novedades (solo Operaciones): 403 antes de validar', async () => {
    const r = await llamar('proveedor', RESOLVER);
    expect([r.status, r.body]).toEqual([403, { error: 'Sin permisos' }]);
  });

  it.each([...MENSAJERO, ...LECTURAS])('el proveedor pasa las guardas de %s %s (el alcance lo pone el servicio)', async (...ruta) => {
    esNoImplementada(await llamar('proveedor', ruta as unknown as Ruta));
  });

  it.each(TODAS)('Operaciones pasa las guardas de %s %s', async (...ruta) => {
    esNoImplementada(await llamar('admin', ruta as unknown as Ruta));
  });

  it.each([
    ['logistica.recogida.confirmar', MENSAJERO[0]], ['logistica.documento.escanear', MENSAJERO[1]],
    ['logistica.recogida.confirmar', MENSAJERO[2]], ['logistica.recogida.ver', LECTURAS[0]],
    ['logistica.recogida.ver', LECTURAS[1]], ['logistica.recogida.operar', RESOLVER],
  ] as const)('sin `%s` → 403 en %s, y el 403 nombra esa función', async (funcion, ruta) => {
    // Rol interno sin enlace cuya partida no trae la logística: la guarda de la ruta es la que nombra el 403.
    const sinFuncion = await testToken({ role: 'financiera', sub: 215, funciones: [] } as never);
    const r = await llamar(sinFuncion, ruta);
    expect([r.status, r.body.funcion]).toEqual([403, funcion]);
  });

  it('sin token → 401', async () => {
    expect((await request(app).get(`${BASE}/novedades`)).status).toBe(401);
  });
});

describe('Épica #15021 bloque 2 — ruta del mensajero: forma del contrato (400/404)', () => {
  it.each([
    ['post', '/items/no-es-uuid/marcar', { resultado: 'recogido' }, 'ITEM_NO_ENCONTRADO'],
    ['post', '/ots/no-es-uuid/extras', { placa: 'ABC123' }, 'OT_NO_ENCONTRADA'],
    ['post', '/ots/no-es-uuid/cerrar', CIERRE, 'OT_NO_ENCONTRADA'],
    ['get', '/ots/no-es-uuid/items', undefined, 'OT_NO_ENCONTRADA'],
    ['post', '/novedades/no-es-uuid/resolver', { resolucion: 'sin_accion' }, 'NOVEDAD_NO_ENCONTRADA'],
  ] as const)('%s %s con un id que no es uuid → 404', async (metodo, ruta, cuerpo, codigo) => {
    const r = await llamar('admin', [metodo, ruta, cuerpo]);
    expect([r.status, r.body.codigo]).toEqual([404, codigo]);
  });

  it.each([
    ['marcar: resultado fuera del catálogo', `/items/${ID}/marcar`, { resultado: 'perdido' }, 'resultado'],
    ['marcar: el escaneo no deja pendiente a mano', `/items/${ID}/marcar`, { resultado: 'recogido', escaneo: { rawValue: 'LT', dejarPendiente: true } }, 'escaneo.dejarPendiente'],
    ['marcar: numeroLt vacío', `/items/${ID}/marcar`, { resultado: 'recogido', numeroLt: '  ' }, 'numeroLt'],
    ['extra: sin escaneo ni placa', `/ots/${ID}/extras`, {}, ''],
    ['extra: escaneo y placa a la vez', `/ots/${ID}/extras`, { escaneo: { rawValue: 'LT' }, placa: 'ABC123' }, ''],
    ['extra: placa con guion', `/ots/${ID}/extras`, { placa: 'AB-123' }, 'placa'],
    ['cerrar: sin pendientesComoNoEstaba', `/ots/${ID}/cerrar`, { cambiosAFlit: [] }, 'pendientesComoNoEstaba'],
    ['cerrar: nombre del firmante con números', `/ots/${ID}/cerrar`, { ...CIERRE, firmante: { ...FIRMANTE, nombre: 'Funcionario 1' } }, 'firmante.nombre'],
    ['cerrar: la misma compañía dos veces', `/ots/${ID}/cerrar`, { ...CIERRE, cambiosAFlit: [{ companiaId: 9, motivoLlegadaId: MOTIVO }, { companiaId: 9, motivoLlegadaId: MOTIVO }] }, 'cambiosAFlit.1.companiaId'],
    ['cerrar: más compañías a FLIT que el tope', `/ots/${ID}/cerrar`, { ...CIERRE, cambiosAFlit: Array.from({ length: MAX_CAMBIOS_A_FLIT + 1 }, (_, i) => ({ companiaId: i + 1, motivoLlegadaId: MOTIVO })) }, 'cambiosAFlit'],
    ['cerrar: latitud fuera de rango', `/ots/${ID}/cerrar`, { ...CIERRE, lat: 91 }, 'lat'],
    ['resolver: una resolución que no es manual', `/novedades/${ID}/resolver`, { resolucion: 'asignado_tramite' }, 'resolucion'],
    ['resolver: nota más larga que el tope', `/novedades/${ID}/resolver`, { resolucion: 'sin_accion', nota: 'x'.repeat(MAX_MOTIVO_RECOGIDA + 1) }, 'nota'],
  ] as const)('%s → 400 DATOS_INVALIDOS en «%s»', async (_caso, ruta, cuerpo, campo) => {
    const r = await llamar('admin', ['post', ruta, cuerpo]);
    expect([r.status, r.body.codigo, r.body.campo]).toEqual([400, 'DATOS_INVALIDOS', campo]);
    expect(idem.buscarIdempotencia).not.toHaveBeenCalled();
  });

  it.each([
    ['la placa a mano se recorta y pasa a mayúsculas', `/ots/${ID}/extras`, { placa: ' abc123 ' }],
    ['el extra por escaneo', `/ots/${ID}/extras`, { escaneo: { rawValue: 'LT' } }],
    ['marcar «no estaba» con el número de la LT', `/items/${ID}/marcar`, { resultado: 'no_estaba', numeroLt: 'LT-1' }],
    ['cerrar con una compañía a FLIT y coordenadas', `/ots/${ID}/cerrar`, { ...CIERRE, cambiosAFlit: [{ companiaId: 9, motivoLlegadaId: MOTIVO, motivoNota: '' }], lat: 6.25, lng: -75.56 }],
    ['cerrar sin firmante (la firma la exige el servicio si hay recogidos)', `/ots/${ID}/cerrar`, { cambiosAFlit: [], pendientesComoNoEstaba: true }],
    ['resolver con la nota en blanco (cuenta como ausente)', `/novedades/${ID}/resolver`, { resolucion: 'devuelto', nota: '   ' }],
  ] as const)('cuerpo válido: %s → 501 hasta B2a', async (_caso, ruta, cuerpo) => {
    esNoImplementada(await llamar('admin', ['post', ruta, cuerpo]));
  });

  it.each(LECTURAS)('%s %s responde `no-store`', async (...ruta) => {
    const r = await llamar('admin', ruta as unknown as Ruta);
    expect(r.headers['cache-control']).toBe('no-store');
  });
});

describe('Épica #15021 bloque 2 — ruta del mensajero: `Idempotency-Key` (G8)', () => {
  it.each(MENSAJERO)('%s %s: la clave lleva usuario, ruta e id, y un 501 no queda guardado', async (...ruta) => {
    const r = await llamar('admin', ruta as unknown as Ruta, { 'Idempotency-Key': 'k-15021' });
    esNoImplementada(r);
    const [, path] = ruta as unknown as Ruta;
    const prefijo = path.startsWith('/items') ? 'recogida-marcar' : path.endsWith('/extras') ? 'recogida-extras' : 'recogida-cerrar';
    expect(idem.buscarIdempotencia).toHaveBeenCalledWith(`1:${prefijo}:${ID}:k-15021`);
    expect(idem.guardarIdempotencia).not.toHaveBeenCalled();
  });

  it('con la misma clave de un 2xx previo, responde la réplica sin ejecutar', async () => {
    idem.buscarIdempotencia.mockResolvedValueOnce({ status: 200, body: { otId: ID, replica: true } });
    const r = await llamar('admin', MENSAJERO[2], { 'Idempotency-Key': 'k-15021' });
    expect([r.status, r.body]).toEqual([200, { otId: ID, replica: true }]);
  });
});
