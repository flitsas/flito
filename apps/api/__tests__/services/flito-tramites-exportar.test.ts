// Bug #15272 — `POST /api/flito/tramites/exportar`: Excel de la información base de los trámites.
// Router REAL montado como en `app.ts` (`conAlcance`) sobre el doble de drizzle que captura los `where`.
import 'express-async-errors';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { testToken } from '../helpers/auth.js';
import { conAlcance } from '../helpers/frontera.js';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { flitoTramites, vehicles } from '../../src/db/schema.js';
import type { crearCaptura } from '../helpers/alcance-captura.js';

const h = vi.hoisted(() => {
  process.env.FLITO_TRAMITES_EXPORT_MAX_FILAS = '3';
  return { cap: null as unknown as ReturnType<typeof crearCaptura> };
});
vi.mock('../../src/db/client.js', async () => {
  const { crearCaptura: crear } = await import('../helpers/alcance-captura.js');
  h.cap = crear();
  return { db: h.cap.db, getPoolStats: vi.fn() };
});
const pii = vi.hoisted(() => ({ logPiiAccess: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/pii-audit.js', () => pii);
const bit = vi.hoisted(() => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/middleware/audit.js', () => bit);
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/modules/flito-soat/flito-soat.service.js', () => ({ enviarAlGestor: vi.fn() }));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.service.js', () => ({ enviarAlGestor: vi.fn() }));
await import('../../src/db/client.js');

const URL = '/api/flito/tramites/exportar';
const T1 = '00000000-0000-0000-0000-0000000000b1';
const T2 = '00000000-0000-0000-0000-0000000000b2';
const T3 = '00000000-0000-0000-0000-0000000000b3';
const C = 42;

async function app() {
  const a = express();
  a.use(express.json());
  const { default: router } = await import('../../src/modules/flito-tramites/flito-tramites.routes.js');
  const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');
  a.use('/api/flito/tramites', conAlcance('tramites', router));
  a.use(errorHandler);
  return a;
}

let sub = 15272_000;
const admin = async () => `Bearer ${await testToken({ sub: ++sub, role: 'admin' })}`;
const deCompania = async () => `Bearer ${await testToken({
  sub: ++sub, role: 'xyz_renombrado' as never, tipoEnlace: 'compania', funciones: ['tramites.excel.exportar'],
})}`;

const fila = {
  tramiteId: T1, idFlit: 'FLIT-0132456', fuente: 'flit2', estadoTramite: 'anulado', flitEstado: 'Revocado',
  placa: 'QTQ100', vin: '9BWZZZ377VT004251', marca: 'MAZDA', linea: 'CX-30', tipoServicio: 'Particular',
  // Como llega de FLIT: la sincronización deja `tipo_vehiculo` (enum de flota) en null.
  tipoVehiculo: null,
  companiaId: C, companiaNombre: '=HYPERLINK("http://x","y")', companiaNit: '900123456', concesion: 'Concesión Norte',
  soatAutogestionable: false, impuestosAutogestionable: false,
  tipoTramite: 'Matrícula inicial', ciudad: 'Bogotá', transitoNombreFlit: 'STT Bogotá',
  fechaCreacionFlit: new Date('2026-10-01T15:00:00Z'), creadoEn: new Date('2026-10-02T10:00:00Z'),
  fechaAprobacion: null, derechoValor: '123456', soatValorPagado: '987654', tipoTitularFlit: 'CC',
  nombreGestor: 'Gestor Uno', correoGestor: 'gestor@correo.co',
  tienePrenda: true, prendaReferencia: 'REF-9', prendaAcreedor: 'Banco X',
  sincronizadoEn: new Date('2026-10-03T10:00:00Z'),
};
/** La fila de la consulta de datos de FLIT de un trámite que no trae ninguno. */
const sinDatosFlit = { tramiteId: T1, claseColumna: null, clase: null, marca: null, linea: null };
const compradores = [
  { tramiteId: T1, nombreCompleto: 'Luis Gómez', numeroDocumento: '222', correo: null, celular: '3002222222', direccion: null, orden: 2, porcentajeParticipacion: 50 },
  { tramiteId: T1, nombreCompleto: 'Ana Pérez', numeroDocumento: '111', correo: 'ana@correo.co', celular: '3001111111', direccion: 'Cra 1, casa 2', orden: 1, porcentajeParticipacion: 50 },
];

const wheres = () => h.cap.sqlDeWheres().filter((w) => !w.sql.includes('"users"'));

async function descargar(token: string, body: object = {}) {
  return request(await app()).post(URL).set('Authorization', token).send(body).buffer(true).parse((r, cb) => {
    const trozos: Buffer[] = [];
    r.on('data', (c: Buffer) => trozos.push(c));
    r.on('end', () => cb(null, Buffer.concat(trozos)));
  });
}

async function hoja(cuerpo: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(cuerpo as unknown as ArrayBuffer);
  const s = wb.worksheets[0]!;
  const cabeceras = (s.getRow(1).values as unknown[]).slice(1) as string[];
  return { s, cabeceras, celda: (nombre: string, f = 2) => s.getRow(f).getCell(cabeceras.indexOf(nombre) + 1) };
}

const error = (r: request.Response) => JSON.parse((r.body as Buffer).toString('utf8')) as Record<string, unknown>;

beforeEach(() => { h.cap.reset(); pii.logPiiAccess.mockClear(); bit.audit.mockClear(); });

describe('Bug #15272 · POST /exportar — permiso y body', () => {
  it('401 sin token', async () => {
    const r = await request(await app()).post(URL).send({});
    expect(r.status).toBe(401);
    expect(h.cap.consultas).toHaveLength(0);
  });

  it('403 con solo ver el listado: sin consulta ni rastro', async () => {
    const t = await testToken({ sub: ++sub, role: 'xyz_solo_ve' as never, funciones: ['tramites.cola.ver'] });
    const r = await request(await app()).post(URL).set('Authorization', `Bearer ${t}`).send({});
    expect(r.status).toBe(403);
    expect(wheres()).toHaveLength(0);
    expect(pii.logPiiAccess).not.toHaveBeenCalled();
  });

  it.each([
    ['campo extra', { page: 2 }],
    ['filtro que no es texto', { filtros: { estados: ['Aprobado'] } }],
    ['filtros que no es objeto', { filtros: 'x' }],
    ['concesión fuera de forma', { filtros: { concesiones: 'abc' } }],
  ])('400 %s, sin BD ni rastro', async (_n, body) => {
    const r = await request(await app()).post(URL).set('Authorization', await admin()).send(body);
    expect(r.status).toBe(400);
    expect(wheres()).toHaveLength(0);
    expect(pii.logPiiAccess).not.toHaveBeenCalled();
  });
});

describe('Bug #15272 · POST /exportar — archivo', () => {
  it('200: xlsx con las columnas base, sin valores, y anulados/revocados con su estado', async () => {
    h.cap.responder([fila], compradores);
    const r = await descargar(await admin());
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('spreadsheetml');
    expect(r.headers['content-disposition']).toMatch(/attachment; filename="tramites_\d{8}-\d{4}\.xlsx"/);
    expect(r.headers['cache-control']).toBe('no-store');

    const { s, cabeceras, celda } = await hoja(r.body as Buffer);
    expect(cabeceras).toEqual([
      'ID FLIT', 'Fuente', 'Estado FLIT', 'Vigencia', 'Tipo de trámite', 'Fecha de creación', 'Fecha de aprobación',
      'Empresa', 'NIT', 'Concesión', 'Organismo de tránsito', 'Ciudad', 'Placa', 'VIN', 'Marca', 'Línea',
      'Tipo de vehículo', 'Servicio', 'Comprador(es)', 'Documento comprador(es)', 'Correo comprador(es)',
      'Celular comprador(es)', 'Dirección comprador(es)', 'Gestor', 'Correo gestor', 'Tiene prenda',
      'Acreedor prenda', 'Referencia prenda',
    ]);
    expect(s.rowCount).toBe(2);
    expect(celda('Fuente').value).toBe('FLIT 2');
    expect(celda('Estado FLIT').value).toBe('Revocado');
    expect(celda('Vigencia').value).toBe('Revocado');
    expect(celda('Fecha de creación').value).toBe('2026-10-01 10:00');
    expect(celda('Comprador(es)').value).toBe('Ana Pérez | Luis Gómez');
    expect(celda('Documento comprador(es)').value).toBe('111 | 222');
    expect(celda('Correo comprador(es)').value).toBe('ana@correo.co | -');
    expect(celda('Dirección comprador(es)').value).toBe('Cra 1, casa 2 | -');
    expect(celda('Tiene prenda').value).toBe('Sí');
    expect(celda('Acreedor prenda').value).toBe('Banco X');
    const todo = JSON.stringify(s.getRow(2).values);
    expect(todo).not.toMatch(/123456,|987654|"123456"/);
  });

  // `columna` = lo que hay en `vehicles`; `crudo` = lo que extrae `expresionesFlitRaw` de `flit_raw`.
  it.each([
    ['Marca', 'solo la columna', { marca: 'MAZDA' }, {}, 'MAZDA'],
    ['Marca', 'solo flit_raw', { marca: null }, { marca: 'YAMAHA' }, 'YAMAHA'],
    ['Marca', 'ambos: manda la columna', { marca: 'MAZDA' }, { marca: 'YAMAHA' }, 'MAZDA'],
    ['Marca', 'ninguno: celda vacía', { marca: null }, { marca: ' ' }, null],
    ['Línea', 'solo la columna', { linea: 'CX-30' }, {}, 'CX-30'],
    ['Línea', 'solo flit_raw', { linea: null }, { linea: 'YCZ110' }, 'YCZ110'],
    ['Línea', 'ambos: manda la columna', { linea: 'CX-30' }, { linea: 'YCZ110' }, 'CX-30'],
    ['Línea', 'ninguno: celda vacía', { linea: null }, { linea: null }, null],
    ['Tipo de vehículo', 'solo la columna', {}, { claseColumna: 'CAMPERO' }, 'CAMPERO'],
    ['Tipo de vehículo', 'solo flit_raw', {}, { clase: 'MOTOCICLETA' }, 'MOTOCICLETA'],
    ['Tipo de vehículo', 'ambos: manda la columna', {}, { claseColumna: 'CAMPERO', clase: 'MOTOCICLETA' }, 'CAMPERO'],
    ['Tipo de vehículo', 'flit_raw antes que el tipo de flota', { tipoVehiculo: 'camioneta' }, { clase: 'MOTOCICLETA' }, 'MOTOCICLETA'],
    ['Tipo de vehículo', 'clase en blanco: respaldo del tipo de flota', { tipoVehiculo: 'camioneta' }, { claseColumna: '  ', clase: ' ' }, 'camioneta'],
    ['Tipo de vehículo', 'ninguno: celda vacía', {}, {}, null],
  ])('«%s» con %s', async (cabecera, _n, columna, crudo, esperado) => {
    h.cap.responder([{ ...fila, ...columna }], [], [{ ...sinDatosFlit, ...crudo }]);
    const { celda } = await hoja((await descargar(await admin())).body as Buffer);
    expect(celda(cabecera).value).toBe(esperado);
  });

  it('cada trámite recibe los datos de FLIT suyos, y sin ellos queda vacío', async () => {
    const vacia = { ...fila, marca: null };
    h.cap.responder([{ ...vacia }, { ...vacia, tramiteId: T2 }, { ...vacia, tramiteId: T3 }], [],
      [{ ...sinDatosFlit, tramiteId: T2, marca: 'YAMAHA' }, { ...sinDatosFlit, marca: 'SUZUKI' }]);
    const { celda } = await hoja((await descargar(await admin())).body as Buffer);
    expect([2, 3, 4].map((f) => celda('Marca', f).value)).toEqual(['SUZUKI', 'YAMAHA', null]);
  });

  // El doble de BD devuelve la fixture sin mirar la proyección: sin esto, pedir otra clave pasaría en verde.
  it('la consulta pide las claves correctas: la línea sale de `modelo`, nunca de `modeloAno`, y no trae `flit_raw` entera', async () => {
    const select = vi.spyOn(h.cap.db, 'select');
    try {
      h.cap.responder([fila], []);
      await descargar(await admin());
      const campos = (select.mock.calls as unknown[][]).map(([c]) => (c ?? {}) as Record<string, unknown>);
      const datos = campos.find((c) => 'claseColumna' in c) ?? {};
      expect(Object.keys(datos).sort()).toEqual(['clase', 'claseColumna', 'linea', 'marca', 'tramiteId']);
      expect(datos.claseColumna === vehicles.vehicleClass).toBe(true);
      const claves = (campo: string) => new Set(new PgDialect().sqlToQuery(datos[campo] as SQL).params);
      expect(claves('marca')).toEqual(new Set(['marca', 'vehiculo']));
      expect(claves('linea')).toEqual(new Set(['modelo', 'vehiculo', 'linea']));
      expect(claves('clase')).toEqual(new Set(['clase', 'vehiculo']));
      expect(campos.some((c) => Object.values(c).includes(flitoTramites.flitRaw))).toBe(false);
    } finally { select.mockRestore(); }
  });

  it('un texto que empieza por «=» queda como texto, no como fórmula', async () => {
    h.cap.responder([fila], []);
    const { celda } = await hoja((await descargar(await admin())).body as Buffer);
    expect(celda('Empresa').type).toBe(ExcelJS.ValueType.String);
    expect(celda('Empresa').formula).toBeUndefined();
  });

  it('rastro PII `export` con filas=N y audit; sin valores', async () => {
    h.cap.responder([], [fila], compradores); // la 1.ª es la subconsulta del filtro `buscar`
    await descargar(await admin(), { filtros: { buscar: 'QTQ100' } });
    expect(pii.logPiiAccess).toHaveBeenCalledTimes(1);
    const opts = pii.logPiiAccess.mock.calls[0]![1];
    expect(opts).toMatchObject({ resourceTipo: 'flito_tramite', accion: 'export', motivo: 'Export de trámites a Excel — filas=1' });
    expect(opts.camposAccedidos).toEqual(expect.arrayContaining(['numero_documento', 'direccion', 'correo_gestor']));
    expect(JSON.stringify(opts)).not.toMatch(/QTQ100|Ana|111/);
    expect(bit.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'export', resource: 'flito_tramite' }));
  });

  it('el rastro PII queda escrito antes del primer byte del archivo', async () => {
    h.cap.responder([fila], compradores);
    let cabecerasEnviadas: boolean | undefined;
    pii.logPiiAccess.mockImplementationOnce(async (req: express.Request) => { cabecerasEnviadas = req.res!.headersSent; });
    expect((await descargar(await admin())).status).toBe(200);
    expect(cabecerasEnviadas).toBe(false);
  });

  it('aplica los filtros del listado y no filtra por estado si no se pide', async () => {
    h.cap.responder([]);
    await descargar(await admin(), { filtros: { fuente: 'flit2', ciudades: 'Bogotá,Cali' } });
    const [w] = wheres();
    expect(w!.params).toEqual(expect.arrayContaining(['flit2', 'Bogotá', 'Cali']));
    expect(w!.sql).not.toContain('"flit_estado"');
  });

  it('alcance: con enlace compañía la consulta lleva compania_id = C', async () => {
    h.cap.responder([{ c: C, p: null }], []);
    const r = await descargar(await deCompania());
    expect(r.status).toBe(200);
    const [w] = wheres().filter((x) => x.sql.includes('"flito_tramites"'));
    const m = /"flito_tramites"\."compania_id" = \$(\d+)/.exec(w!.sql);
    expect(m).not.toBeNull();
    expect(w!.params[Number(m![1]) - 1]).toBe(C);
  });

  it('exactamente el tope: genera', async () => {
    h.cap.responder([fila, fila, fila], []);
    expect((await descargar(await admin())).status).toBe(200);
  });

  it('tope + 1: 422 con codigo, sin archivo, rastro `search` filas=0 y sin audit', async () => {
    h.cap.responder([fila, fila, fila, fila]);
    const r = await descargar(await admin());
    expect(r.status).toBe(422);
    expect(error(r).codigo).toBe('export_demasiado_grande');
    expect(r.headers['content-disposition']).toBeUndefined();
    expect(pii.logPiiAccess).toHaveBeenCalledTimes(1);
    expect(pii.logPiiAccess.mock.calls[0]![1]).toMatchObject({ accion: 'search' });
    expect(bit.audit).not.toHaveBeenCalled();
  });
});
