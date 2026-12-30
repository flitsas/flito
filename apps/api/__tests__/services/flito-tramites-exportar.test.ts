// Bug #15272 — `POST /api/flito/tramites/exportar`: Excel de la información base de los trámites.
// Router REAL montado como en `app.ts` (`conAlcance`) sobre el doble de drizzle que captura los `where`.
import 'express-async-errors';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { testToken } from '../helpers/auth.js';
import { conAlcance } from '../helpers/frontera.js';
import { vehicles } from '../../src/db/schema.js';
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
  // Como llega de FLIT: la sincronización escribe `vehicle_class` y deja `tipo_vehiculo` (enum de flota) en null.
  tipoVehiculo: null, claseFlit: 'AUTOMOVIL',
  companiaId: C, companiaNombre: '=HYPERLINK("http://x","y")', companiaNit: '900123456', concesion: 'Concesión Norte',
  soatAutogestionable: false, impuestosAutogestionable: false,
  tipoTramite: 'Matrícula inicial', ciudad: 'Bogotá', transitoNombreFlit: 'STT Bogotá',
  fechaCreacionFlit: new Date('2026-10-01T15:00:00Z'), creadoEn: new Date('2026-10-02T10:00:00Z'),
  fechaAprobacion: null, derechoValor: '123456', soatValorPagado: '987654', tipoTitularFlit: 'CC',
  nombreGestor: 'Gestor Uno', correoGestor: 'gestor@correo.co',
  tienePrenda: true, prendaReferencia: 'REF-9', prendaAcreedor: 'Banco X',
  sincronizadoEn: new Date('2026-10-03T10:00:00Z'),
};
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

  it.each([
    ['solo la clase sincronizada de FLIT', null, 'MOTOCICLETA', 'MOTOCICLETA'],
    ['los dos: manda la clase de FLIT', 'camioneta', 'CAMPERO', 'CAMPERO'],
    ['solo el tipo de flota: es el respaldo', 'camioneta', null, 'camioneta'],
    ['ninguno: celda vacía', null, null, null],
    ['clase en blanco: celda vacía', null, '  ', null],
  ])('«Tipo de vehículo» con %s', async (_n, tipoVehiculo, claseFlit, esperado) => {
    h.cap.responder([{ ...fila, tipoVehiculo, claseFlit }], []);
    const { celda } = await hoja((await descargar(await admin())).body as Buffer);
    expect(celda('Tipo de vehículo').value).toBe(esperado);
  });

  // El doble de BD devuelve la fixture sin mirar la proyección: sin esto, no pedir la columna pasaría en verde.
  it('la consulta pide `vehicles.vehicle_class` para «Tipo de vehículo»', async () => {
    const select = vi.spyOn(h.cap.db, 'select');
    try {
      h.cap.responder([fila], []);
      await descargar(await admin());
      const campos = (select.mock.calls as unknown[][]).map(([c]) => c as Record<string, unknown> | undefined);
      const pedida = campos.find((c) => c && 'idFlit' in c)?.claseFlit;
      expect(pedida === vehicles.vehicleClass).toBe(true);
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
