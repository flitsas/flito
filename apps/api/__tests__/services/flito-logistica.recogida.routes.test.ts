// Épica #15021 (ADR-0062, bloque 1; diseño §7.1 y §8) — Rutas de la recogida del día (`/api/flito/logistica/recogida`):
// guardas por enlace y función (también `/devoluciones` y `/ots/:otId/liberar`), 400/403/404 de forma, motivo
// obligatorio, par repetido en `asignaciones`, errores de dominio → HTTP, `no-store`, `Idempotency-Key`, un solo `audit()`
// por escritura sin el texto libre del motivo, y ninguna PII leída de la query.
//
// Servicios simulados: la lógica la cubren `db/flito-logistica.recogida-*.pg.test.ts` contra PostgreSQL de verdad.
import 'express-async-errors';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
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

const svc = vi.hoisted(() => ({
  poolHoy: vi.fn(), aplicarAccionDocumentos: vi.fn(), cambiarMensajero: vi.fn(), mensajerosDeProveedor: vi.fn(),
  devolverDocumentos: vi.fn(), liberarOt: vi.fn(), enviarRecogida: vi.fn(),
  borrarFestivo: vi.fn(), cambiarOrganismoEnRuta: vi.fn(), crearFestivo: vi.fn(), guardarParametros: vi.fn(), leerParametros: vi.fn(),
  listarFestivos: vi.fn(), listarOrganismosRuta: vi.fn(), reabrirCierreHistorico: vi.fn(), buscarIdempotencia: vi.fn(),
  guardarIdempotencia: vi.fn(),
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js', () => ({ poolHoy: svc.poolHoy }));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.acciones.js', () => ({ aplicarAccionDocumentos: svc.aplicarAccionDocumentos }));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.asignacion.js', () => ({
  cambiarMensajero: svc.cambiarMensajero, mensajerosDeProveedor: svc.mensajerosDeProveedor,
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.devolucion.js', () => ({ devolverDocumentos: svc.devolverDocumentos, liberarOt: svc.liberarOt }));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.envio.js', () => ({ enviarRecogida: svc.enviarRecogida }));
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.service.js', () => ({
  borrarFestivo: svc.borrarFestivo, cambiarOrganismoEnRuta: svc.cambiarOrganismoEnRuta, crearFestivo: svc.crearFestivo,
  guardarParametros: svc.guardarParametros, leerParametros: svc.leerParametros, listarFestivos: svc.listarFestivos,
  listarOrganismosRuta: svc.listarOrganismosRuta, reabrirCierreHistorico: svc.reabrirCierreHistorico,
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica.idempotencia.js', () => ({
  buscarIdempotencia: svc.buscarIdempotencia, guardarIdempotencia: svc.guardarIdempotencia,
}));

const { default: recogidaRoutes } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.routes.js');
const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');
const { audit } = await import('../../src/shared/middleware/audit.js');
const { AlcanceAjenoError } = await import('../../src/shared/alcance-filas.js');
const { DocumentosNoEnviablesError, OtIniciadaError } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.errors.js');
const { MensajeroDeOtroProveedorError } = await import('../../src/modules/flito-logistica/flito-logistica.mensajeros.js');

const BASE = '/api/flito/logistica/recogida';
const ID = '15021000-0000-4000-8000-0000000000aa';
const PROV = '15021000-0000-4000-8000-000000000001';
const FUNCIONES = ['logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.asignar'];
const LLAVE = { tramiteId: ID, tipoDocumento: 'licencia_transito' };
const ASIGNACION = { organismoCodigo: '05001', proveedorLogisticaId: PROV, mensajeroId: 7 };
const ENVIO = { documentos: [LLAVE], asignaciones: [ASIGNACION] };
const DEVOLUCION = { devueltos: 1, otsLiberadas: [ID], recogidasAnuladas: [] };
const ORGANISMOS = [{ codigo: '05001', nombre: 'Medellín', enRuta: true }, { codigo: '05002', nombre: null, enRuta: false }];
const PARAMETROS = { diasAlertaSinRecoger: 3, diasAlertaEnFlit: 3, tiposTramiteConPlaca: [] };

type Metodo = 'get' | 'post' | 'put' | 'delete';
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

async function llamar(quien: Quien, [metodo, ruta, cuerpo]: Ruta, cabeceras: Record<string, string> = {}) {
  let r = request(app)[metodo](`${BASE}${ruta}`).set('Authorization', `Bearer ${await token(quien)}`);
  for (const [k, v] of Object.entries(cabeceras)) r = r.set(k, v);
  return cuerpo === undefined ? r : r.send(cuerpo);
}

const VER: Ruta[] = [
  ['get', '/hoy'], ['post', '/hoy/buscar', {}], ['get', `/proveedores/${PROV}/mensajeros`], ['get', '/parametros'], ['get', '/festivos?anio=2026'],
  ['get', '/organismos'],
];
const ASIGNAR: Ruta[] = [['put', `/ots/${ID}/mensajero`, { mensajeroId: 7, version: 0 }]];
const OPERAR: Ruta[] = [
  ['post', '/documentos/acciones', { accion: 'in_house', documentos: [LLAVE], motivo: 'Lo trae el cliente' }],
  ['post', '/envios', ENVIO],
  ['post', '/devoluciones', { documentos: [LLAVE] }],
  ['post', `/ots/${ID}/liberar`, { motivo: 'Sin mensajero' }],
  ['put', '/parametros', PARAMETROS],
  ['post', '/festivos', { fecha: '2026-12-08', nombre: 'Inmaculada Concepción' }],
  ['delete', '/festivos/2026-12-08'],
  ['put', '/organismos/05001/en-ruta', { enRuta: false }],
  ['post', `/cierres-historicos/${ID}/reabrir`, { motivo: 'Sí estaba pendiente' }],
];
const servicios = Object.entries(svc).filter(([k]) => !k.includes('Idempotencia')).map(([, f]) => f);

beforeEach(() => {
  vi.clearAllMocks();
  svc.poolHoy.mockResolvedValue({ hoy: '2026-12-10', documentos: [] });
  svc.aplicarAccionDocumentos.mockResolvedValue({ aplicados: 1, omitidos: [] });
  svc.mensajerosDeProveedor.mockResolvedValue({ proveedor: { id: PROV, nombre: 'P' }, mensajeros: [], ultimo: null });
  svc.enviarRecogida.mockResolvedValue({ recogidaId: ID, numero: 4, enviadaEn: '2026-12-10T15:00:00.000Z', enviados: 1, ots: [{ id: ID }] });
  svc.cambiarMensajero.mockResolvedValue({ id: ID, version: 1 });
  svc.devolverDocumentos.mockResolvedValue(DEVOLUCION);
  svc.liberarOt.mockResolvedValue(DEVOLUCION);
  svc.leerParametros.mockResolvedValue(PARAMETROS);
  svc.guardarParametros.mockResolvedValue(PARAMETROS);
  svc.listarFestivos.mockResolvedValue([]);
  svc.crearFestivo.mockResolvedValue({ fecha: '2026-12-08', nombre: 'Inmaculada Concepción' });
  svc.borrarFestivo.mockResolvedValue({ fecha: '2026-12-08', nombre: 'Inmaculada Concepción' });
  svc.cambiarOrganismoEnRuta.mockResolvedValue({ codigo: '05001', enRuta: false });
  svc.listarOrganismosRuta.mockResolvedValue(ORGANISMOS);
  svc.reabrirCierreHistorico.mockResolvedValue({ reabierto: true });
  svc.buscarIdempotencia.mockResolvedValue(null);
  svc.guardarIdempotencia.mockResolvedValue(undefined);
});

describe('Épica #15021 — recogida: guardas (§8)', () => {
  it.each([...VER, ...ASIGNAR, ...OPERAR])('la compañía no alcanza %s %s: 403, aunque tenga la función', async (...ruta) => {
    const r = await llamar('compania', ruta as unknown as Ruta);
    expect([r.status, r.body]).toEqual([403, { error: 'Sin permisos' }]);
  });

  it.each(OPERAR)('el proveedor no opera %s %s (envío, lote, devolución, «Liberar OT», configuración): 403 antes de validar', async (...ruta) => {
    const r = await llamar('proveedor', ruta as unknown as Ruta);
    expect([r.status, r.body]).toEqual([403, { error: 'Sin permisos' }]);
    for (const f of servicios) expect(f).not.toHaveBeenCalled();
  });

  it.each([...VER, ...ASIGNAR])('el proveedor ve y asigna: %s %s → 200 con su alcance', async (...ruta) => {
    const r = await llamar('proveedor', ruta as unknown as Ruta);
    expect(r.status).toBe(200);
  });

  it.each([...VER, ...ASIGNAR, ...OPERAR])('Operaciones alcanza %s %s', async (...ruta) => {
    const r = await llamar('admin', ruta as unknown as Ruta);
    expect([200, 201, 204]).toContain(r.status);
  });

  it('sin token → 401', async () => {
    expect((await request(app).get(`${BASE}/hoy`)).status).toBe(401);
  });
});

describe('Épica #15021 — recogida: `GET /organismos`, la lectura de «Organismos en ruta» (§7.1)', () => {
  it('sin token → 401, sin llamar al servicio', async () => {
    const r = await request(app).get(`${BASE}/organismos`);
    expect(r.status).toBe(401);
    expect(svc.listarOrganismosRuta).not.toHaveBeenCalled();
  });

  it('sin la función `logistica.recogida.ver` → 403, aunque tenga las otras dos', async () => {
    // Rol interno (sin enlace) cuya partida no trae la recogida: la función de lectura la decide la base, no el token.
    const sinVer = await testToken({ role: 'financiera', sub: 2, funciones: FUNCIONES.filter((f) => f !== 'logistica.recogida.ver') } as never);
    const r = await request(app).get(`${BASE}/organismos`).set('Authorization', `Bearer ${sinVer}`);
    expect([r.status, r.body.funcion]).toEqual([403, 'logistica.recogida.ver']);
    expect(svc.listarOrganismosRuta).not.toHaveBeenCalled();
  });

  it('responde la lista del servicio tal cual: `{ codigo, nombre, enRuta }`, `nombre` nulo si no hay alias', async () => {
    for (const quien of ['admin', 'proveedor'] as const) {
      const r = await llamar(quien, ['get', '/organismos']);
      expect([r.status, r.body]).toEqual([200, ORGANISMOS]);
    }
    expect(svc.listarOrganismosRuta).toHaveBeenCalledTimes(2);
    expect(svc.listarOrganismosRuta).toHaveBeenCalledWith();
  });
});

describe('Épica #15021 — recogida: «Hoy» sin PII en la query', () => {
  it('`GET /hoy` no lee la query (ni placa ni cédula) y responde `no-store`', async () => {
    const r = await llamar('admin', ['get', '/hoy?placa=ABC123&cedula=1032456789&companiaIds=5']);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(svc.poolHoy).toHaveBeenCalledWith({}, { enlace: 'ninguno' });
  });

  it('`POST /hoy/buscar` lleva los filtros en el body (`.strict()`), con `no-store`; al proveedor, con su alcance', async () => {
    const filtros = { companiaIds: [5], situaciones: ['in_house'], conAlerta: true, tramiteCreadoDesde: '2026-12-01' };
    const r = await llamar('admin', ['post', '/hoy/buscar', filtros]);
    expect([r.status, r.headers['cache-control']]).toEqual([200, 'no-store']);
    expect(svc.poolHoy).toHaveBeenLastCalledWith(filtros, { enlace: 'ninguno' });
    await llamar('proveedor', ['post', '/hoy/buscar', {}]);
    expect(svc.poolHoy).toHaveBeenLastCalledWith({}, expect.objectContaining({ enlace: 'proveedor' }));
  });

  it.each([
    ['un campo que no es filtro (la placa no viaja así)', { placa: 'ABC123' }],
    ['una fecha que no existe', { tramiteCreadoDesde: '2026-02-30' }],
    ['desde posterior a hasta', { tramiteCreadoDesde: '2026-12-10', tramiteCreadoHasta: '2026-12-01' }],
    ['una situación desconocida', { situaciones: ['perdido'] }],
  ])('`POST /hoy/buscar` con %s → 400', async (_n, cuerpo) => {
    const r = await llamar('admin', ['post', '/hoy/buscar', cuerpo]);
    expect([r.status, r.body.codigo]).toEqual([400, 'DATOS_INVALIDOS']);
    expect(svc.poolHoy).not.toHaveBeenCalled();
  });
});

describe('Épica #15021 — recogida: 400 de forma y motivo obligatorio', () => {
  it.each([
    ['par repetido en asignaciones', '/envios', { ...ENVIO, asignaciones: [ASIGNACION, { ...ASIGNACION, mensajeroId: 8 }] }, 'asignaciones.1'],
    ['sin documentos', '/envios', { ...ENVIO, documentos: [] }, 'documentos'],
    ['sin asignaciones', '/envios', { ...ENVIO, asignaciones: [] }, 'asignaciones'],
    ['un tramiteId que no es uuid', '/devoluciones', { documentos: [{ ...LLAVE, tramiteId: 'ABC123' }] }, 'documentos.0.tramiteId'],
    // Épica #15055 (ADR-0063): el Zod solo exige la FORMA de clave del catálogo; que la clave exista y esté activa lo valida el servicio.
    ['un tipo de documento con forma de clave inválida', '/documentos/acciones', { accion: 'por_correo', documentos: [{ ...LLAVE, tipoDocumento: 'Soat!' }], motivo: 'x' }, 'documentos.0.tipoDocumento'],
    ['una acción desconocida', '/documentos/acciones', { accion: 'quitar_de_hoy', documentos: [LLAVE] }, 'accion'],
    ['un campo de más', '/devoluciones', { documentos: [LLAVE], placa: 'ABC123' }, ''],
  ])('`POST %s` con %s → 400 con el campo', async (_n, ruta, cuerpo, campo) => {
    const r = await llamar('admin', ['post', ruta, cuerpo]);
    expect([r.status, r.body.codigo, r.body.campo]).toEqual([400, 'DATOS_INVALIDOS', campo]);
    for (const f of servicios) expect(f).not.toHaveBeenCalled();
  });

  it.each([
    ['«Lo gestiona el cliente» sin motivo', '/documentos/acciones', { accion: 'in_house', documentos: [LLAVE] }],
    ['«Llega por correo» con motivo en blanco', '/documentos/acciones', { accion: 'por_correo', documentos: [LLAVE], motivo: '   ' }],
    ['«Liberar OT» sin motivo', `/ots/${ID}/liberar`, {}],
    ['«Liberar OT» con motivo en blanco', `/ots/${ID}/liberar`, { motivo: ' ' }],
    ['reabrir un cierre sin motivo', `/cierres-historicos/${ID}/reabrir`, {}],
  ])('%s → 400 `MOTIVO_REQUERIDO`', async (_n, ruta, cuerpo) => {
    const r = await llamar('admin', ['post', ruta, cuerpo]);
    expect([r.status, r.body.codigo, r.body.campo]).toEqual([400, 'MOTIVO_REQUERIDO', 'motivo']);
    for (const f of servicios) expect(f).not.toHaveBeenCalled();
  });

  it('«Volver a pendientes» y la devolución suelta no exigen motivo', async () => {
    expect((await llamar('admin', ['post', '/documentos/acciones', { accion: 'volver_a_pendientes', documentos: [LLAVE] }])).status).toBe(200);
    expect((await llamar('admin', ['post', '/devoluciones', { documentos: [LLAVE] }])).status).toBe(200);
    expect(svc.devolverDocumentos).toHaveBeenCalledWith({ documentos: [LLAVE] }, expect.objectContaining({ userId: 1 }));
  });

  it.each([
    ['put', '/parametros', { ...PARAMETROS, diasAlertaSinRecoger: 0 }],
    ['post', '/festivos', { fecha: '2026-02-30', nombre: 'No existe' }],
    ['get', '/festivos'],
    ['put', '/organismos/05001/en-ruta', { enRuta: 'no' }],
    ['put', `/ots/${ID}/mensajero`, { mensajeroId: 7, version: -1 }],
  ] as Ruta[])('%s %s con datos no válidos → 400', async (...ruta) => {
    const r = await llamar('admin', ruta as unknown as Ruta);
    expect([r.status, r.body.codigo]).toEqual([400, 'DATOS_INVALIDOS']);
  });
});

describe('Épica #15021 — recogida: 404 de parámetros mal formados, sin llamar al servicio', () => {
  it.each([
    ['put', '/ots/no-es-uuid/mensajero', { mensajeroId: 7, version: 0 }, 'OT_NO_ENCONTRADA'],
    ['post', '/ots/no-es-uuid/liberar', { motivo: 'x' }, 'OT_NO_ENCONTRADA'],
    ['get', '/proveedores/no-es-uuid/mensajeros', undefined, 'PROVEEDOR_NO_ENCONTRADO'],
    ['delete', '/festivos/2026-02-30', undefined, 'FESTIVO_NO_ENCONTRADO'],
    ['put', '/organismos/123456/en-ruta', { enRuta: true }, 'ORGANISMO_NO_ENCONTRADO'],
    ['post', '/cierres-historicos/no-es-uuid/reabrir', { motivo: 'x' }, 'CIERRE_HISTORICO_NO_ENCONTRADO'],
  ] as const)('%s %s → 404 %s', async (metodo, ruta, cuerpo, codigo) => {
    const r = await llamar('admin', [metodo, ruta, cuerpo]);
    expect([r.status, r.body.codigo]).toEqual([404, codigo]);
    for (const f of servicios) expect(f).not.toHaveBeenCalled();
  });
});

describe('Épica #15021 — recogida: errores de dominio → HTTP', () => {
  it('409 del envío con `{ error, codigo, detalle }` y la lista de ids; 422 de proveedor con su lista', async () => {
    const lista = [{ ...LLAVE, motivo: 'en_ot' as const }];
    svc.enviarRecogida.mockRejectedValueOnce(new DocumentosNoEnviablesError(lista));
    const r409 = await llamar('admin', ['post', '/envios', ENVIO]);
    expect([r409.status, r409.body.codigo, r409.body.detalle]).toEqual([409, 'DOCUMENTOS_NO_ENVIABLES', { documentos: lista }]);
    expect(typeof r409.body.error).toBe('string');

    const conflictos = [{ ...LLAVE, proveedorLogisticaId: PROV }];
    svc.enviarRecogida.mockRejectedValueOnce(new MensajeroDeOtroProveedorError(conflictos));
    const r422 = await llamar('admin', ['post', '/envios', ENVIO]);
    expect([r422.status, r422.body.codigo, r422.body.detalle]).toEqual([422, 'MENSAJERO_DE_OTRO_PROVEEDOR', { documentos: conflictos }]);
    expect(audit).not.toHaveBeenCalled();
  });

  it('escritura fuera del alcance → 403 `Sin permisos`; OT ya empezada → 409 `OT_INICIADA`; error interno → 500 sin el mensaje', async () => {
    svc.cambiarMensajero.mockRejectedValueOnce(new AlcanceAjenoError());
    const ajena = await llamar('proveedor', ASIGNAR[0]!);
    expect([ajena.status, ajena.body]).toEqual([403, { error: 'Sin permisos' }]);

    svc.liberarOt.mockRejectedValueOnce(new OtIniciadaError());
    const iniciada = await llamar('admin', ['post', `/ots/${ID}/liberar`, { motivo: 'x' }]);
    expect([iniciada.status, iniciada.body.codigo]).toEqual([409, 'OT_INICIADA']);

    svc.devolverDocumentos.mockRejectedValueOnce(new Error('detalle interno secreto'));
    const interno = await llamar('admin', ['post', '/devoluciones', { documentos: [LLAVE] }]);
    expect(interno.status).toBe(500);
    expect(JSON.stringify(interno.body)).not.toContain('secreto');
  });
});

describe('Épica #15021 — recogida: `Idempotency-Key` del envío', () => {
  it('la primera vez ejecuta, guarda la respuesta con la clave prefijada por usuario y ruta, y responde 201', async () => {
    const r = await llamar('admin', ['post', '/envios', ENVIO], { 'Idempotency-Key': 'k-1' });
    expect(r.status).toBe(201);
    expect(svc.buscarIdempotencia).toHaveBeenCalledWith('1:recogida-envios:k-1');
    expect(svc.guardarIdempotencia).toHaveBeenCalledWith('1:recogida-envios:k-1', 201, r.body);
  });

  it('una clave ya usada devuelve la misma respuesta sin volver a enviar ni auditar', async () => {
    svc.buscarIdempotencia.mockResolvedValueOnce({ status: 201, body: { recogidaId: ID, numero: 4 } });
    const r = await llamar('admin', ['post', '/envios', ENVIO], { 'Idempotency-Key': 'k-1' });
    expect([r.status, r.body]).toEqual([201, { recogidaId: ID, numero: 4 }]);
    expect(svc.enviarRecogida).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('un error no se guarda (el reintento vuelve a validar); sin clave no se guarda nada', async () => {
    svc.enviarRecogida.mockRejectedValueOnce(new DocumentosNoEnviablesError([{ ...LLAVE, motivo: 'en_ot' }]));
    expect((await llamar('admin', ['post', '/envios', ENVIO], { 'Idempotency-Key': 'k-2' })).status).toBe(409);
    expect((await llamar('admin', ['post', '/envios', ENVIO])).status).toBe(201);
    expect(svc.guardarIdempotencia).not.toHaveBeenCalled();
  });
});

describe('Épica #15021 — recogida: un `audit()` por escritura, con conteos e ids y sin el texto del motivo', () => {
  it('envío: número de la recogida, documentos y OT', async () => {
    await llamar('admin', ['post', '/envios', ENVIO]);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledWith(expect.anything(), {
      action: 'create', resource: 'flito_logistica_recogida', resourceId: ID, detail: `Recogida 4 enviada: 1 documentos en 1 OT (${ID})`,
    });
  });

  it('devolución, «Liberar OT» y lote: conteos e ids, nunca el motivo escrito', async () => {
    const motivo = 'El cliente llamó al 3001234567';
    await llamar('admin', ['post', '/devoluciones', { documentos: [LLAVE], motivo }]);
    await llamar('admin', ['post', `/ots/${ID}/liberar`, { motivo }]);
    await llamar('admin', ['post', '/documentos/acciones', { accion: 'in_house', documentos: [LLAVE, LLAVE], motivo }]);
    expect(audit).toHaveBeenCalledTimes(3);
    const detalles = vi.mocked(audit).mock.calls.map(([, e]) => e.detail);
    expect(detalles).toEqual([
      `Devolución a pendientes: 1 documentos; OT liberadas: ${ID}`,
      `Liberar OT: 1 documentos; OT liberadas: ${ID}`,
      'Lote in_house: 1 aplicados, 0 omitidos de 2 pedidos',
    ]);
    expect(detalles.some((d) => d?.includes('3001234567'))).toBe(false);
  });

  it('borrar un festivo → 204 sin cuerpo y su `audit()` de borrado', async () => {
    const r = await llamar('admin', ['delete', '/festivos/2026-12-08']);
    expect([r.status, r.text]).toEqual([204, '']);
    expect(svc.borrarFestivo).toHaveBeenCalledWith('2026-12-08');
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'delete', resource: 'flito_logistica_festivo', resourceId: '2026-12-08' }));
  });
});
