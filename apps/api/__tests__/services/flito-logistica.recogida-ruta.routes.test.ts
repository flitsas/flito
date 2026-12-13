// Épica #15021, bloque 2 (B2a; delta §2, §7 y §8) — Rutas de la ruta del mensajero en `/api/flito/logistica/recogida`, con
// los SERVICIOS SIMULADOS (su lógica la prueban los `*.pg.test.ts` contra PostgreSQL): guardas REALES por enlace y
// función, 404/400 de forma (el Zod del contrato), lo que llega al servicio (cuerpo normalizado, contexto, clave de
// idempotencia), el cuerpo `ErrorRutaDto` (ids en la raíz) de sus 409, el 403 de `AlcanceAjenoError`, que una réplica
// no vuelve a auditar y `no-store` en las dos lecturas.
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
const sv = vi.hoisted(() => ({
  marcarItem: vi.fn(), itemsDeOt: vi.fn(), agregarExtra: vi.fn(), cerrarOt: vi.fn(), listarNovedades: vi.fn(), resolverNovedad: vi.fn(),
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js', async (original) => ({
  ...(await original<object>()), marcarItem: sv.marcarItem, itemsDeOt: sv.itemsDeOt,
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.extras.js', async (original) => ({
  ...(await original<object>()), agregarExtra: sv.agregarExtra,
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.cierre.js', async (original) => ({
  ...(await original<object>()), cerrarOt: sv.cerrarOt,
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.novedades.js', async (original) => ({
  ...(await original<object>()), listarNovedades: sv.listarNovedades, resolverNovedad: sv.resolverNovedad,
}));

const { default: recogidaRoutes } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.routes.js');
const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');
const { audit } = await import('../../src/shared/middleware/audit.js');
const { AlcanceAjenoError } = await import('../../src/shared/alcance-filas.js');
const {
  DocumentoYaRecogidoError, FirmaRequeridaError, ItemDevueltoError, LicenciaNoEncontradaError, MotivoLlegadaInvalidoError,
  NovedadResueltaError, OtNoEncontradaError, OtReasignadaError, ResolucionNoPermitidaError,
} = await import('../../src/modules/flito-logistica/flito-logistica-recogida.errors.js');

const BASE = '/api/flito/logistica/recogida';
const ID = '15021000-0000-4000-8000-0000000000b2';
const ITEM = '15021000-0000-4000-8000-0000000000b3';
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

// Respuestas mínimas de los servicios simulados (la forma completa la prueban los `*.pg.test.ts`).
const ITEM_DTO = { itemId: ITEM, estado: 'recogido' };
const EXTRA_DTO = { resultado: 'enlazado', previo: null, item: ITEM_DTO, novedadId: null };
const CIERRE_DTO = { otId: ID, recogidos: 1, noEstaba: 0, lotes: [{ companiaId: 9, destino: 'flit', trasladoId: ID, documentos: 1 }] };
const NOVEDAD_DTO = { id: ID, tipo: 'duplicado' };
const hecho = <T>(body: T, replica = false) => ({ status: 200, body, replica });

/** El servicio que atiende cada ruta, para afirmar que el cuerpo inválido no llega a ninguno. */
const servicioDe = (ruta: string) => (ruta.endsWith('/marcar') ? sv.marcarItem : ruta.endsWith('/extras') ? sv.agregarExtra
  : ruta.endsWith('/cerrar') ? sv.cerrarOt : ruta.endsWith('/resolver') ? sv.resolverNovedad : ruta.endsWith('/items') ? sv.itemsDeOt : sv.listarNovedades);

function esExito(r: { status: number }): void {
  expect(r.status).toBe(200);
}

beforeEach(() => {
  vi.clearAllMocks();
  idem.buscarIdempotencia.mockResolvedValue(null);
  idem.guardarIdempotencia.mockResolvedValue(undefined);
  sv.marcarItem.mockResolvedValue(hecho(ITEM_DTO));
  sv.agregarExtra.mockResolvedValue(hecho(EXTRA_DTO));
  sv.cerrarOt.mockResolvedValue(hecho(CIERRE_DTO));
  sv.itemsDeOt.mockResolvedValue([]);
  sv.listarNovedades.mockResolvedValue([]);
  sv.resolverNovedad.mockResolvedValue(NOVEDAD_DTO);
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
    const r = await llamar('proveedor', ruta as unknown as Ruta);
    esExito(r);
    expect(servicioDe((ruta as unknown as Ruta)[1])).toHaveBeenCalledOnce();
  });

  it.each(TODAS)('Operaciones pasa las guardas de %s %s', async (...ruta) => {
    esExito(await llamar('admin', ruta as unknown as Ruta));
    expect(servicioDe((ruta as unknown as Ruta)[1])).toHaveBeenCalledOnce();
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
    expect(servicioDe(ruta)).not.toHaveBeenCalled();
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
    expect(servicioDe(ruta)).not.toHaveBeenCalled();
  });

  it.each([
    ['la placa a mano se recorta y pasa a mayúsculas', `/ots/${ID}/extras`, { placa: ' abc123 ' }, sv.agregarExtra, { placa: 'ABC123' }],
    ['el extra por escaneo', `/ots/${ID}/extras`, { escaneo: { rawValue: 'LT' } }, sv.agregarExtra, { escaneo: { rawValue: 'LT' } }],
    ['marcar «no estaba» con el número de la LT', `/items/${ID}/marcar`, { resultado: 'no_estaba', numeroLt: ' LT-1 ' }, sv.marcarItem, { resultado: 'no_estaba', numeroLt: 'LT-1' }],
    ['cerrar con una compañía a FLIT y coordenadas (la nota vacía cuenta como ausente)', `/ots/${ID}/cerrar`,
      { ...CIERRE, cambiosAFlit: [{ companiaId: 9, motivoLlegadaId: MOTIVO, motivoNota: '' }], lat: 6.25, lng: -75.56 }, sv.cerrarOt,
      { ...CIERRE, cambiosAFlit: [{ companiaId: 9, motivoLlegadaId: MOTIVO, motivoNota: undefined }], lat: 6.25, lng: -75.56 }],
    ['cerrar sin firmante (la firma la exige el servicio si hay recogidos)', `/ots/${ID}/cerrar`, { cambiosAFlit: [], pendientesComoNoEstaba: true }, sv.cerrarOt,
      { cambiosAFlit: [], pendientesComoNoEstaba: true }],
    ['resolver con la nota en blanco (cuenta como ausente)', `/novedades/${ID}/resolver`, { resolucion: 'devuelto', nota: '   ' }, sv.resolverNovedad,
      { resolucion: 'devuelto', nota: undefined }],
  ] as const)('cuerpo válido: %s → llega normalizado al servicio', async (_caso, ruta, cuerpo, servicio, normalizado) => {
    esExito(await llamar('admin', ['post', ruta, cuerpo]));
    expect(servicio).toHaveBeenCalledOnce();
    expect(servicio.mock.calls[0]![0]).toBe(ID);
    expect(servicio.mock.calls[0]![1]).toEqual(normalizado);
  });

  it.each(LECTURAS)('%s %s responde `no-store`', async (...ruta) => {
    const r = await llamar('admin', ruta as unknown as Ruta);
    expect(r.headers['cache-control']).toBe('no-store');
  });
});

describe('Épica #15021 bloque 2 — ruta del mensajero: lo que llega al servicio y `Idempotency-Key` (G8)', () => {
  it.each(MENSAJERO)('%s %s: la clave lleva usuario, ruta e id, y viaja al servicio (él toma el candado y guarda solo un 2xx)', async (...ruta) => {
    esExito(await llamar('admin', ruta as unknown as Ruta, { 'Idempotency-Key': 'k-15021' }));
    const [, path] = ruta as unknown as Ruta;
    const prefijo = path.startsWith('/items') ? 'recogida-marcar' : path.endsWith('/extras') ? 'recogida-extras' : 'recogida-cerrar';
    const servicio = servicioDe(path);
    expect(servicio.mock.calls[0]![3]).toBe(`1:${prefijo}:${ID}:k-15021`);
    // La ruta ya no guarda nada por su cuenta: la idempotencia de estas tres vive en la transacción del servicio.
    expect(idem.buscarIdempotencia).not.toHaveBeenCalled();
    expect(idem.guardarIdempotencia).not.toHaveBeenCalled();
  });

  it.each(MENSAJERO)('%s %s: sin cabecera, la clave es null', async (...ruta) => {
    esExito(await llamar('admin', ruta as unknown as Ruta));
    expect(servicioDe((ruta as unknown as Ruta)[1]).mock.calls[0]![3]).toBeNull();
  });

  it('el contexto del mensajero lleva su usuario, su alcance de proveedor y `operaAjenas` = false sin la función', async () => {
    await llamar('proveedor', MENSAJERO[0]);
    expect(sv.marcarItem.mock.calls[0]![2]).toMatchObject({ userId: 77, operaAjenas: false, alcance: { enlace: 'proveedor' } });
  });

  it('una réplica (misma clave de un 2xx previo) responde lo guardado y no vuelve a auditar', async () => {
    sv.cerrarOt.mockResolvedValueOnce(hecho(CIERRE_DTO, true));
    const r = await llamar('admin', MENSAJERO[2], { 'Idempotency-Key': 'k-15021' });
    expect([r.status, r.body]).toEqual([200, CIERRE_DTO]);
    expect(audit).not.toHaveBeenCalled();
  });

  it('la primera ejecución sí audita, solo con ids y conteos', async () => {
    await llamar('admin', MENSAJERO[2], { 'Idempotency-Key': 'k-15021' });
    expect(audit).toHaveBeenCalledOnce();
    const detalle = (vi.mocked(audit).mock.calls[0]![1] as { detail: string }).detail;
    expect(detalle).toBe(`OT ${ID} cerrada: 1 recogidos, 0 no estaban, 1 lotes (${ID})`);
    expect(detalle).not.toContain(FIRMANTE.nombre);
  });

  it('resolver audita la resolución sin el texto de la nota', async () => {
    await llamar('admin', ['post', `/novedades/${ID}/resolver`, { resolucion: 'devuelto', nota: 'Texto libre de la nota' }]);
    expect((vi.mocked(audit).mock.calls[0]![1] as { detail: string }).detail).toBe(`Novedad ${ID} resuelta: devuelto`);
  });
});

describe('Épica #15021 bloque 2 — ruta del mensajero: errores (`ErrorRutaDto`, R9/PT5)', () => {
  it.each([
    ['OT_REASIGNADA', MENSAJERO[0], sv.marcarItem, new OtReasignadaError(ID), 409, { otId: ID }],
    ['ITEM_DEVUELTO', MENSAJERO[0], sv.marcarItem, new ItemDevueltoError(ID, ITEM), 409, { otId: ID, itemId: ITEM }],
    ['DOCUMENTO_YA_RECOGIDO', MENSAJERO[0], sv.marcarItem, new DocumentoYaRecogidoError(ID, ITEM), 409, { otId: ID, itemId: ITEM }],
    ['LICENCIA_NO_ENCONTRADA', MENSAJERO[1], sv.agregarExtra, new LicenciaNoEncontradaError(ID), 422, { otId: ID }],
    ['FIRMA_REQUERIDA', MENSAJERO[2], sv.cerrarOt, new FirmaRequeridaError(ID), 400, { otId: ID }],
    ['MOTIVO_LLEGADA_INVALIDO', MENSAJERO[2], sv.cerrarOt, new MotivoLlegadaInvalidoError(ID), 422, { otId: ID }],
  ] as const)('%s → su estado, con los ids en la raíz y sin auditar', async (codigo, ruta, servicio, error, status, ids) => {
    servicio.mockRejectedValueOnce(error);
    const r = await llamar('proveedor', ruta);
    expect(r.status).toBe(status);
    expect(r.body).toEqual({ error: error.message, codigo, ...ids });
    expect(audit).not.toHaveBeenCalled();
  });

  it('DOCUMENTO_YA_RECOGIDO que dejó la novedad `duplicado` confirmada → se audita la novedad; su id no viaja en el 409', async () => {
    const NOVEDAD = '15021000-0000-4000-8000-0000000000d1';
    sv.marcarItem.mockRejectedValueOnce(new DocumentoYaRecogidoError(ID, ITEM, NOVEDAD));
    const r = await llamar('proveedor', MENSAJERO[0]);
    expect([r.status, r.body]).toEqual([409, { error: 'Esta licencia ya salió en otra recogida.', codigo: 'DOCUMENTO_YA_RECOGIDO', otId: ID, itemId: ITEM }]);
    expect(vi.mocked(audit)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(audit).mock.calls[0]![1]).toEqual({
      action: 'create', resource: 'flito_logistica_recogida_novedad', resourceId: NOVEDAD, detail: `Novedad duplicado al marcar el ítem ${ID}`,
    });
  });

  it('OT inexistente en la escritura → 404 con su código (LogisticaError, cuerpo de siempre)', async () => {
    sv.cerrarOt.mockRejectedValueOnce(new OtNoEncontradaError());
    const r = await llamar('admin', MENSAJERO[2]);
    expect([r.status, r.body]).toEqual([404, { error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }]);
  });

  it.each(MENSAJERO)('%s %s: fuera del alcance (`AlcanceAjenoError`) → 403 «Sin permisos», el mismo cuerpo que la frontera', async (...ruta) => {
    servicioDe((ruta as unknown as Ruta)[1]).mockRejectedValueOnce(new AlcanceAjenoError());
    const r = await llamar('proveedor', ruta as unknown as Ruta);
    expect([r.status, r.body]).toEqual([403, { error: 'Sin permisos' }]);
  });

  it('un error inesperado del servicio → 500 sin traza', async () => {
    sv.marcarItem.mockRejectedValueOnce(new Error('detalle interno que no debe salir'));
    const r = await llamar('admin', MENSAJERO[0]);
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain('detalle interno');
  });

  it.each([
    ['ya resuelta → 409', new NovedadResueltaError(), 409],
    ['resolución que no aplica al tipo → 422', new ResolucionNoPermitidaError(), 422],
  ] as const)('resolver: %s', async (_caso, error, status) => {
    sv.resolverNovedad.mockRejectedValueOnce(error);
    const r = await llamar('admin', RESOLVER);
    expect(r.status).toBe(status);
    expect(audit).not.toHaveBeenCalled();
  });

  it('«Ver documentos» de una OT fuera del alcance → 404 (no revela que existe)', async () => {
    sv.itemsDeOt.mockRejectedValueOnce(new OtNoEncontradaError());
    const r = await llamar('proveedor', LECTURAS[1]);
    expect([r.status, r.body.codigo]).toEqual([404, 'OT_NO_ENCONTRADA']);
  });
});
