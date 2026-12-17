// FLITO Trámites unificado (Fase 5 P3). Verifica que NO duplica lógica: delega el envío en
// SOAT/Impuestos y la entrega en Compuerta. Prueba la dedup por SOAT (RN-01), la clasificación de
// impuestos por estado, la captura de no-habilitados en la entrega en lote, y las fronteras de rol.
// decidir() (compuerta) se mantiene REAL; el resto de lo delegado se mockea.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';
import { EstadoImpuesto } from '@operaciones/shared-types';
import { sql as sqlTag, type SQL } from 'drizzle-orm';
import { flitoTramites, vehicles } from '../../src/db/schema.js';
import { renderizar } from '../helpers/sql-ligado.js';

const selectMock = vi.fn();

vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const enviarSoatMock = vi.fn().mockResolvedValue({ enviados: [], yaEnviados: [] });
const enviarImpuestosMock = vi.fn().mockResolvedValue({ enviados: [], yaEnviados: [], excluidos: [] });
vi.mock('../../src/modules/flito-soat/flito-soat.service.js', () => ({ enviarAlGestor: enviarSoatMock }));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.service.js', () => ({ enviarAlGestor: enviarImpuestosMock }));

const { listar, solicitarSoat, solicitarImpuestos } = await import('../../src/modules/flito-tramites/flito-tramites.service.js');
const { default: tramitesRoutes } = await import('../../src/modules/flito-tramites/flito-tramites.routes.js');
const dbMock = (await import('../../src/db/client.js')).db as unknown as {
  insert: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; transaction: ReturnType<typeof vi.fn>;
};

const ctx = { userId: 1, username: 'op', role: 'admin', alcance: { enlace: 'ninguno' as const } };

beforeEach(() => {
  selectMock.mockReset();
  dbMock.insert.mockReset();
  dbMock.update.mockReset();
  // `crearEmpresaDesdeTramite` corre en `db.transaction` (Bug #14414): el callback recibe el mismo mock como `tx`.
  dbMock.transaction.mockReset().mockImplementation((fn: (tx: unknown) => unknown) => fn(dbMock));
  enviarSoatMock.mockClear().mockResolvedValue({ enviados: [], yaEnviados: [] });
  enviarImpuestosMock.mockClear().mockResolvedValue({ enviados: [], yaEnviados: [] });
});

// ───────────────────────────── solicitarSoat — dedup + clasificación ─────────

describe('solicitarSoat — deduplica por SOAT (RN-01) y clasifica', () => {
  it('dos trámites del mismo VIN comparten soatId → se envía una vez', async () => {
    selectMock.mockReturnValueOnce(chain([
      { flitEstado: 'Asignado', soatId: 'soat-A', soatAutogestionable: false },
      { flitEstado: 'Asignado', soatId: 'soat-A', soatAutogestionable: false },
      { flitEstado: 'Asignado', soatId: 'soat-B', soatAutogestionable: false },
    ]));
    enviarSoatMock.mockResolvedValueOnce({ enviados: ['soat-A', 'soat-B'], yaEnviados: [] });
    const r = await solicitarSoat(['t1', 't2', 't3'], 'prov1', ctx);
    const idsEnviados = enviarSoatMock.mock.calls[0][0] as string[];
    expect(idsEnviados.sort()).toEqual(['soat-A', 'soat-B']);
    expect(r.enviados).toBe(2);
  });

  it('cuenta autogestionados y sin registro sin mandarlos al gestor', async () => {
    selectMock.mockReturnValueOnce(chain([
      { flitEstado: 'Asignado', soatId: null, soatAutogestionable: true },
      { flitEstado: 'Asignado', soatId: null, soatAutogestionable: false },
      { flitEstado: 'Asignado', soatId: 'soat-C', soatAutogestionable: false },
    ]));
    enviarSoatMock.mockResolvedValueOnce({ enviados: ['soat-C'], yaEnviados: [] });
    const r = await solicitarSoat(['t1', 't2', 't3'], 'prov1', ctx);
    expect(r).toMatchObject({ autogestionados: 1, sinRegistro: 1, enviados: 1 });
    expect(enviarSoatMock.mock.calls[0][0]).toEqual(['soat-C']);
    // El destino pasó de string a objeto con la HU #11152 (proveedor | Operaciones). Desde Gestión
    // Trámites el proveedor sigue siendo obligatorio y nunca se marca contingencia.
    expect(enviarSoatMock.mock.calls[0][2]).toEqual({ proveedorSoatId: 'prov1' });
  });
});

// Bug #15126: SOAT e impuestos solo se solicitan con el trámite en «Asignado». Fuera de él el trámite se OMITE (sin 409)
// y se cuenta en `fueraDeAsignado`, como subconjunto de `sinRegistro` / `noEnviables` (igual que `noVigentes`).
describe('Bug #15126 — solicitar solo en Asignado: el resto se omite y se cuenta', () => {
  it('solicitarSoat: Entregado/Aprobado/null no van al gestor; cuentan en fueraDeAsignado y en sinRegistro', async () => {
    selectMock.mockReturnValueOnce(chain([
      { flitEstado: 'Asignado', soatId: 'soat-A', soatAutogestionable: false },
      { flitEstado: 'Entregado', soatId: 'soat-B', soatAutogestionable: false },
      { flitEstado: ' aprobado ', soatId: 'soat-C', soatAutogestionable: false },
      { flitEstado: null, soatId: 'soat-D', soatAutogestionable: false },
    ]));
    enviarSoatMock.mockResolvedValueOnce({ enviados: ['soat-A'], yaEnviados: [] });
    const r = await solicitarSoat(['t1', 't2', 't3', 't4'], 'prov1', ctx);
    expect(enviarSoatMock.mock.calls[0][0]).toEqual(['soat-A']);
    expect(r).toEqual({ enviados: 1, yaEnviados: 0, autogestionados: 0, sinRegistro: 3, noVigentes: 0, fueraDeAsignado: 3 });
  });

  it('solicitarSoat: el fuera-de-Asignado gana sobre autogestionado y un muerto se cuenta como no vigente, no como fuera de Asignado', async () => {
    selectMock.mockReturnValueOnce(chain([
      { flitEstado: 'Entregado', soatId: 'soat-A', soatAutogestionable: true },
      { flitEstado: 'Anulado', estado: 'anulado', soatId: 'soat-B', soatAutogestionable: false },
    ]));
    const r = await solicitarSoat(['t1', 't2'], 'prov1', ctx);
    expect(r).toMatchObject({ autogestionados: 0, sinRegistro: 2, noVigentes: 1, fueraDeAsignado: 1, enviados: 0 });
  });

  it('solicitarImpuestos: Entregado/Aprobado no van al gestor; cuentan en fueraDeAsignado y en noEnviables', async () => {
    selectMock.mockReturnValueOnce(chain([
      { flitEstado: 'Asignado', tramiteId: 't1', idFlit: 'F1', placa: 'AAA111', impuestoId: 'i1', impuestoEstado: EstadoImpuesto.PENDIENTE },
      { flitEstado: 'Entregado', tramiteId: 't2', idFlit: 'F2', placa: 'BBB222', impuestoId: 'i2', impuestoEstado: EstadoImpuesto.PENDIENTE },
      { flitEstado: 'Aprobado', tramiteId: 't3', idFlit: 'F3', placa: 'CCC333', impuestoId: 'i3', impuestoEstado: EstadoImpuesto.PENDIENTE },
      { flitEstado: 'Anulado', estado: 'anulado', tramiteId: 't4', idFlit: 'F4', placa: 'DDD444', impuestoId: 'i4', impuestoEstado: EstadoImpuesto.DESCARTADO },
    ]));
    enviarImpuestosMock.mockResolvedValueOnce({ enviados: ['i1'], yaEnviados: [], excluidos: [], fueraDeAsignado: [] });
    const r = await solicitarImpuestos(['t1', 't2', 't3', 't4'], ctx);
    expect(enviarImpuestosMock.mock.calls[0][0]).toEqual(['i1']);
    expect(r).toMatchObject({ enviados: 1, noEnviables: 3, noVigentes: 1, fueraDeAsignado: 2 });
  });
});

// ───────────────────────────── solicitarImpuestos — clasificación ───────────

describe('solicitarImpuestos — solo los Pendientes van al gestor; el resto se reporta', () => {
  it('solo Pendiente es enviable; el resto (ya solicitado/pagado/exento) es no enviable', async () => {
    selectMock.mockReturnValueOnce(chain([
      { flitEstado: 'Asignado', tramiteId: 't1', idFlit: 'F1', placa: 'AAA111', impuestoId: 'i1', impuestoEstado: EstadoImpuesto.PENDIENTE },
      { flitEstado: 'Asignado', tramiteId: 't2', idFlit: 'F2', placa: 'BBB222', impuestoId: 'i2', impuestoEstado: EstadoImpuesto.SOLICITADO },
      { flitEstado: 'Asignado', tramiteId: 't3', idFlit: 'F3', placa: 'CCC333', impuestoId: 'i3', impuestoEstado: EstadoImpuesto.PAGADO },
      { flitEstado: 'Asignado', tramiteId: 't4', idFlit: 'F4', placa: 'DDD444', impuestoId: null, impuestoEstado: null }, // exento: sin registro
    ]));
    enviarImpuestosMock.mockResolvedValueOnce({ enviados: ['i1'], yaEnviados: [], excluidos: [] });
    const r = await solicitarImpuestos(['t1', 't2', 't3', 't4'], ctx);
    expect(enviarImpuestosMock.mock.calls[0][0]).toEqual(['i1']);
    expect(r.enviados).toBe(1);
    expect(r.noEnviables).toBe(3);
  });

  // Épica #14713 (ADR-0056 §5): la condición la decide `enviarAlGestor`; aquí solo se cuentan sus `excluidos` y su
  // id se traduce al del TRÁMITE. Los tres grupos NO entran en `noEnviables`.
  it('cuenta noAplica/verificar/sinFactura desde los excluidos de enviarAlGestor y devuelve el id del trámite', async () => {
    selectMock.mockReturnValueOnce(chain([
      { flitEstado: 'Asignado', tramiteId: 't1', idFlit: 'F1', placa: 'AAA111', impuestoId: 'i1', impuestoEstado: EstadoImpuesto.PENDIENTE },
      { flitEstado: 'Asignado', tramiteId: 't2', idFlit: 'F2', placa: 'BBB222', impuestoId: 'i2', impuestoEstado: EstadoImpuesto.PENDIENTE },
      { flitEstado: 'Asignado', tramiteId: 't3', idFlit: 'F3', placa: 'CCC333', impuestoId: 'i3', impuestoEstado: EstadoImpuesto.PENDIENTE },
      { flitEstado: 'Asignado', tramiteId: 't4', idFlit: 'F4', placa: 'DDD444', impuestoId: 'i4', impuestoEstado: EstadoImpuesto.PENDIENTE },
      { flitEstado: 'Asignado', tramiteId: 't5', idFlit: 'F5', placa: 'EEE555', impuestoId: 'i5', impuestoEstado: EstadoImpuesto.PENDIENTE },
      { flitEstado: 'Asignado', tramiteId: 't6', idFlit: 'F6', placa: 'FFF666', impuestoId: 'i6', impuestoEstado: EstadoImpuesto.PAGADO },
    ]));
    enviarImpuestosMock.mockResolvedValueOnce({
      enviados: ['i1'], yaEnviados: [],
      excluidos: [
        { id: 'i2', condicion: 'no_aplica', motivo: 'bajo_cilindraje' },
        { id: 'i3', condicion: 'no_aplica', motivo: 'servicio_publico' },
        { id: 'i4', condicion: 'verificar', motivo: 'cilindraje_sin_dato' },
        { id: 'i5', condicion: 'sin_factura', motivo: 'sin_factura' },
      ],
    });
    const r = await solicitarImpuestos(['t1', 't2', 't3', 't4', 't5', 't6'], ctx);
    expect(enviarImpuestosMock.mock.calls[0][0]).toEqual(['i1', 'i2', 'i3', 'i4', 'i5']);
    expect(r).toEqual({
      enviados: 1, yaEnviados: 0, noEnviables: 1, noVigentes: 0, fueraDeAsignado: 0, noAplica: 2, verificar: 1, sinFactura: 1,
      excluidos: [
        { id: 't2', condicion: 'no_aplica', motivo: 'bajo_cilindraje' },
        { id: 't3', condicion: 'no_aplica', motivo: 'servicio_publico' },
        { id: 't4', condicion: 'verificar', motivo: 'cilindraje_sin_dato' },
        { id: 't5', condicion: 'sin_factura', motivo: 'sin_factura' },
      ],
    });
  });
});

// ───────────────────────────── listar — mapeo ───────────────────────────────

describe('listar — arma la fila con veredicto real y compradores', () => {
  it('mapea vehículo, organismo (alias) y ordena compradores por orden', async () => {
    const fila = {
      tramiteId: 't1', idFlit: 'F1', estadoTramite: 'asignado', placa: 'QTQ100', companiaNombre: 'ACME',
      soatAutogestionable: true, impuestosAutogestionable: false,
      soatEstado: null, soatValorPagado: null, soatExtraccion: null,
      impuestoEstado: null, impuestoValorPagado: null, impuestoMarcadoPorDiferencia: false, impuestoExtraccion: null,
      sincronizadoEn: new Date('2026-07-01T00:00:00Z'), organismoAlias: 'Tránsito X', organismoCodigo: '11001',
      fechaCreacionFlit: new Date('2026-06-20T10:00:00Z'), creadoEn: new Date('2026-07-01T00:00:00Z'),
      vin: 'VIN123', marca: 'Renault', linea: 'Logan', tipoVehiculo: 'automovil',
      soatId: null, soatProveedorId: null, soatProveedorNombre: null, soatSlaHoras: null, soatEnviadoEn: null,
      soatPagadoEn: null, soatMotivoRechazo: null,
      impuestoId: null, impuestoFacturaVentaSoporteId: null, impuestoExtraccionFacturaVenta: null,
      impuestoValorLiquidado: null, impuestoEnviadoEn: null, impuestoPagadoEn: null, impuestoSlaHoras: null,
      impuestoMotivoRechazo: null,
    };
    selectMock
      .mockReturnValueOnce(chain([{ total: 1 }]))  // count (paginación)
      .mockReturnValueOnce(chain([fila]))  // proyeccion (página)
      .mockReturnValueOnce(chain([         // compradores
        { tramiteId: 't1', nombreCompleto: 'B', numeroDocumento: '2', correo: null, celular: null, direccion: null, orden: 1, porcentajeParticipacion: null },
        { tramiteId: 't1', nombreCompleto: 'A', numeroDocumento: '1', correo: null, celular: null, direccion: null, orden: 0, porcentajeParticipacion: null },
      ]))
      .mockReturnValueOnce(chain([]));   // excepciones de autogestión (HU #10980)
    const { items: [f] } = await listar();
    expect(f.organismoNombre).toBe('Tránsito X');
    expect(f.vehiculo).toMatchObject({ marca: 'Renault', linea: 'Logan' });
    expect(f.compradorPrincipal?.numeroDocumento).toBe('1'); // orden 0 primero
    expect(f.soatAutogestionado).toBe(true);
    // compañía autogestiona SOAT + impuesto exento (sin registro) + asignado ⇒ listo para entregar
    expect(f.listoParaEntregar).toBe(true);
  });

  // ── El tipo de documento del comprador (HU #11947) ─────────────────────────────────────────────

  /** La fila del trámite, con el `tipo` del payload ya extraído por la expresión `->>`. */
  const filaConTipo = (tipoTitularFlit: unknown) => ({
    tramiteId: 't1', idFlit: 'F1', estadoTramite: 'asignado', placa: 'QTQ100', companiaNombre: 'ACME',
    soatAutogestionable: false, impuestosAutogestionable: false,
    soatEstado: null, soatValorPagado: null, soatExtraccion: null,
    impuestoEstado: null, impuestoValorPagado: null, impuestoMarcadoPorDiferencia: false, impuestoExtraccion: null,
    sincronizadoEn: new Date('2026-07-01T00:00:00Z'), organismoAlias: 'Tránsito X', organismoCodigo: '11001',
    fechaCreacionFlit: new Date('2026-06-20T10:00:00Z'), creadoEn: new Date('2026-07-01T00:00:00Z'),
    vin: 'VIN123', marca: 'Renault', linea: 'Logan', tipoVehiculo: 'automovil',
    soatId: null, soatProveedorId: null, soatProveedorNombre: null, soatSlaHoras: null, soatEnviadoEn: null,
    soatPagadoEn: null, soatMotivoRechazo: null,
    impuestoId: null, impuestoFacturaVentaSoporteId: null, impuestoExtraccionFacturaVenta: null,
    impuestoValorLiquidado: null, impuestoEnviadoEn: null, impuestoPagadoEn: null, impuestoSlaHoras: null,
    impuestoMotivoRechazo: null,
    tipoTitularFlit,
  });

  /**
   * Los dos compradores del trámite. La columna `tipo_documento` de `flito_compradores` va a un
   * valor CONTRADICTORIO a propósito: está a 0 de 7 052 para las filas del sync, y ponerla al revés
   * es lo único que deja ver cuál de las dos fuentes manda.
   */
  const dosCompradores = () => [
    { tramiteId: 't1', nombreCompleto: 'B', numeroDocumento: '2', tipoDocumento: 'CC', correo: null, celular: null, direccion: null, orden: 1, porcentajeParticipacion: null },
    { tramiteId: 't1', nombreCompleto: 'A', numeroDocumento: '1', tipoDocumento: 'CC', correo: null, celular: null, direccion: null, orden: 0, porcentajeParticipacion: null },
  ];

  const listarCon = async (tipoTitularFlit: unknown) => {
    selectMock
      .mockReturnValueOnce(chain([{ total: 1 }]))
      .mockReturnValueOnce(chain([filaConTipo(tipoTitularFlit)]))
      .mockReturnValueOnce(chain(dosCompradores()))
      .mockReturnValueOnce(chain([]));
    const { items: [f] } = await listar();
    return f;
  };

  it('**el tipo sale del `flit_raw` del TRÁMITE, no de `flito_compradores.tipo_documento`**', async () => {
    // El payload dice `n` y la columna dice `CC`: gana el payload, y el código sale RESUELTO
    // (`NIT`), no crudo — la tabla que traduce tiene UNA sola copia en el repo (AC6).
    const f = await listarCon('n');

    expect(f.compradorPrincipal?.tipoDocumento).toBe('NIT');
    // A TODOS los compradores del trámite, no solo al principal: el `tipo` es del titular del
    // trámite y ellos cuelgan de él.
    expect(f.compradores.map((c) => c.tipoDocumento)).toEqual(['NIT', 'NIT']);
    expect(JSON.stringify(f)).not.toContain('"n"');
  });

  it('`cc` → `CC`, `ps` → `PP`, `ce` → `CE`, `otro` → `null`', async () => {
    // `PP` y NUNCA `PAS`: el catálogo del RUNT es otro vocabulario y el AC8 lo deja intacto.
    for (const [tipo, esperado] of [['cc', 'CC'], ['ps', 'PP'], ['ce', 'CE'], ['otro', null]] as const) {
      selectMock.mockReset();
      const f = await listarCon(tipo);
      expect(f.compradorPrincipal?.tipoDocumento, `tipo=${tipo}`).toBe(esperado);
    }
  });

  it('**`c`, desconocido y ausente → `null`**, y el comprador sigue saliendo entero', async () => {
    // La rama por defecto (AC5). El mutante: devolver `CC` en vez de `null` marcaría con cédula a
    // cada titular cuyo tipo el origen no afirma —y aquí la columna de la tabla dice `CC`, así que
    // un `??` mal puesto quedaría verde—. `c` está a propósito: la tabla acepta `cc` y no `c`.
    for (const tipo of ['c', 'xx', '', ' ', null, undefined]) {
      selectMock.mockReset();
      const f = await listarCon(tipo);
      expect(f.compradorPrincipal?.tipoDocumento, `tipo=${JSON.stringify(tipo)}`).toBeNull();
      expect(f.compradorPrincipal?.numeroDocumento).toBe('1');
      expect(f.compradores).toHaveLength(2);
    }
  });
});

// ───────────────────────────── rutas — fronteras de rol ─────────────────────

describe('rutas — lectura Operaciones/Auditoría; acciones solo Operaciones; gestores fuera', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/flito/tramites', tramitesRoutes);

  it('un gestor SOAT no ve la tabla (403)', async () => {
    const token = await testToken({ role: 'proveedor' });
    const res = await request(app).get('/api/flito/tramites').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it('Auditoría lee (200) pero no solicita SOAT (403)', async () => {
    selectMock.mockReturnValue(chain([]));
    const token = await testToken({ role: 'auditor' });
    const lee = await request(app).get('/api/flito/tramites').set('Authorization', `Bearer ${token}`);
    expect(lee.status).toBe(200);
    const solicita = await request(app).post('/api/flito/tramites/solicitar-soat')
      .set('Authorization', `Bearer ${token}`)
      .send({ tramiteIds: ['00000000-0000-0000-0000-000000000001'], proveedorSoatId: '00000000-0000-0000-0000-000000000002' });
    expect(solicita.status).toBe(403);
  });

  it('Épica #14782: «Entregar» se retiró — POST /entregar ya no existe (404), lo reemplaza el lote para FLIT 2', async () => {
    const token = await testToken({ role: 'admin' });
    const res = await request(app).post('/api/flito/tramites/entregar')
      .set('Authorization', `Bearer ${token}`).send({ tramiteIds: ['00000000-0000-0000-0000-000000000001'] });
    expect(res.status).toBe(404);
  });

  it('POST /crear-empresa → gestor (proveedor) recibe 403', async () => {
    const token = await testToken({ role: 'proveedor' });
    const res = await request(app).post('/api/flito/tramites/crear-empresa')
      .set('Authorization', `Bearer ${token}`).send({ nombre: 'ACME', nit: '900123' });
    expect(res.status).toBe(403);
  });

  it('POST /crear-empresa con body inválido (sin nombre) → 400', async () => {
    const token = await testToken({ role: 'admin' });
    const res = await request(app).post('/api/flito/tramites/crear-empresa')
      .set('Authorization', `Bearer ${token}`).send({ nit: '900123' });
    expect(res.status).toBe(400);
  });

  it('POST /crear-empresa → crea el cliente y reporta re-vinculados', async () => {
    selectMock
      .mockReturnValueOnce(chain([]))                 // no existe cliente con ese NIT
      .mockReturnValueOnce(chain([{ id: 't1' }, { id: 't2' }])) // trámites pendientes de ese NIT
      .mockReturnValueOnce(chain([{ id: 99, active: true }])); // compañía `for share` (sin flitEstado: no arrancan)
    dbMock.insert.mockReturnValue(chain([{ id: 99 }])); // clients.returning + historial
    dbMock.update.mockReturnValue(chain([]));
    const token = await testToken({ role: 'admin' });
    const res = await request(app).post('/api/flito/tramites/crear-empresa')
      .set('Authorization', `Bearer ${token}`).send({ nombre: 'ACME SAS', nit: '900123' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ companiaId: 99, yaExistia: false, revinculados: 2 });
    expect(dbMock.update).toHaveBeenCalledTimes(1);
  });

  // HU #13937 AC4: lo no enviado nace autogestionable (sin servicios FLITO); lo marcado sigue viajando.
  async function crearEmpresaCapturando(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    let valores: Record<string, unknown> = {};
    selectMock
      .mockReturnValueOnce(chain([]))   // no existe cliente con ese NIT
      .mockReturnValueOnce(chain([]));  // sin trámites pendientes
    dbMock.insert.mockReturnValueOnce({
      values: (v: Record<string, unknown>) => { valores = v; return chain([{ id: 77 }]); },
    });
    dbMock.update.mockReturnValue(chain([]));
    const token = await testToken({ role: 'admin' });
    const res = await request(app).post('/api/flito/tramites/crear-empresa')
      .set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(200);
    return valores;
  }

  it('POST /crear-empresa sin campos de autogestión → la compañía nace con las tres en true (HU #13937 AC4)', async () => {
    const v = await crearEmpresaCapturando({ nombre: 'NUEVA SAS', nit: '900555' });
    expect(v).toMatchObject({ soatAutogestionable: true, impuestosAutogestionable: true, logisticaAutogestionable: true });
  });

  it('POST /crear-empresa con soatAutogestionable:false explícito → soat false, el resto true (HU #13937 AC4)', async () => {
    const v = await crearEmpresaCapturando({ nombre: 'NUEVA SAS', nit: '900556', soatAutogestionable: false });
    expect(v).toMatchObject({ soatAutogestionable: false, impuestosAutogestionable: true, logisticaAutogestionable: true });
  });

  it('GET /:id/historial → mapea los cambios (auditor puede leer)', async () => {
    selectMock.mockReturnValueOnce(chain([
      { id: 'h1', campo: 'flit_estado', valorAnterior: 'Borrador', valorNuevo: 'Asignado', origen: 'api', usuarioNombre: null, creadoEn: new Date('2026-07-10T00:00:00Z') },
    ]));
    const token = await testToken({ role: 'auditor' });
    const res = await request(app).get('/api/flito/tramites/t1/historial').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ campo: 'flit_estado', valorAnterior: 'Borrador', valorNuevo: 'Asignado', origen: 'api' });
    expect(typeof res.body[0].creadoEn).toBe('string');
  });
});

// ── Bug #13585 (retrabajo 2) · RN-13585-P: la placa es la del TRÁMITE ───────────────────────────
// Dos trámites del mismo VIN comparten `vehiculo_id`: uno anulado sin placa (FLIT 1 nunca se la dio)
// y uno aprobado con placa. La bandeja leía `vehicles.plate` y pintaba la placa en los dos. Con el
// `db` mockeado el `chain` devuelve la fila que se le dé, así que el aserto va sobre lo que el
// servicio PIDE (la columna proyectada y el WHERE renderizado), no sobre la fila que vuelve.
describe('Bug #13585 · listar — la placa sale de flito_tramites.plate_complete, no del vehículo', () => {
  const filaBase = {
    soatAutogestionable: false, impuestosAutogestionable: false, companiaNombre: 'ACME',
    soatEstado: null, soatValorPagado: null, soatExtraccion: null,
    impuestoEstado: null, impuestoValorPagado: null, impuestoMarcadoPorDiferencia: false, impuestoExtraccion: null,
    sincronizadoEn: new Date('2026-07-01T00:00:00Z'), organismoAlias: null, organismoCodigo: null, fechaCreacionFlit: null,
    creadoEn: new Date('2026-07-01T00:00:00Z'), vin: 'VIN-COMPARTIDO', marca: null, linea: null, tipoVehiculo: null,
  };

  /** Chain que además guarda la condición que recibió `.where()`. */
  const chainQueGuardaWhere = (rows: unknown[], guardar: (c: SQL) => void) => {
    const c = chain(rows) as unknown as Record<string, unknown>;
    c.where = (cond: SQL) => { guardar(cond); return c; };
    return c;
  };

  const mockListado = (filas: unknown[], guardarWhere: (c: SQL) => void = () => {}) => {
    selectMock
      .mockReturnValueOnce(chainQueGuardaWhere([{ total: filas.length }], guardarWhere)) // count
      .mockReturnValueOnce(chain(filas))   // proyeccion (página)
      .mockReturnValueOnce(chain([]))      // compradores
      .mockReturnValueOnce(chain([]));     // excepciones de autogestión
  };

  it('la proyección lee plate_complete y ninguna columna del listado es vehicles.plate', async () => {
    mockListado([
      { ...filaBase, tramiteId: 'tA', idFlit: 'F-ANU', estadoTramite: 'anulado', placa: null },
      { ...filaBase, tramiteId: 'tB', idFlit: 'F-APR', estadoTramite: 'aprobado', placa: 'QTQ100' },
    ]);
    const { items } = await listar();
    const proyeccion = selectMock.mock.calls[1][0] as Record<string, unknown>;
    expect(proyeccion.placa).toBe(flitoTramites.plateComplete);
    // Un vigente con plate_complete null y vehículo con placa muestra null: el vehículo no entra.
    expect(Object.values(proyeccion)).not.toContain(vehicles.plate);
    expect(items.map((i) => [i.idFlit, i.vehiculo.placa])).toEqual([['F-ANU', null], ['F-APR', 'QTQ100']]);
  });

  it('Épica #14713: `impuestosAutogestionadoOrganismo` sale de la vigencia del organismo y no pisa la autogestión de la compañía', async () => {
    mockListado([
      { ...filaBase, tramiteId: 'tA', idFlit: 'F-ORG', estadoTramite: 'activo', placa: null, impuestosAutogestionadoOrganismo: true },
      { ...filaBase, tramiteId: 'tB', idFlit: 'F-GES', estadoTramite: 'activo', placa: null, impuestosAutogestionadoOrganismo: false },
    ]);
    const { items } = await listar();
    const proyeccion = selectMock.mock.calls[1][0] as Record<string, unknown>;
    const { sql: texto, params } = renderizar(proyeccion.impuestosAutogestionadoOrganismo as SQL);
    expect(texto).toContain('"flito_tramites"."organismo_codigo" IS NOT NULL AND NOT EXISTS');
    expect(params).toContain('requiere_gestion');
    expect(items.map((i) => [i.idFlit, i.impuestosAutogestionadoOrganismo, i.impuestosAutogestionado]))
      .toEqual([['F-ORG', true, false], ['F-GES', false, false]]);
  });

  it('buscar por placa compara contra plate_complete (el anulado del mismo VIN no sale)', async () => {
    let where: SQL | undefined;
    // `buscar` arma primero la subconsulta de compradores; se sustituye por un SQL real para que el
    // WHERE completo se pueda renderizar.
    selectMock.mockReturnValueOnce({ from: () => ({ where: () => sqlTag`(select 'sub')` }) });
    mockListado([], (c) => { where = c; });
    await listar({ buscar: 'qtq-100' });
    const { sql: texto, params } = renderizar(where!);
    expect(texto).toMatch(/UPPER\(REPLACE\("flito_tramites"\."plate_complete", '-', ''\)\) LIKE \$\d+/);
    expect(texto).not.toContain('"vehicles"."plate"');
    const n = Number(texto.match(/"plate_complete", '-', ''\)\) LIKE \$(\d+)/)![1]);
    expect(params[n - 1]).toBe('%QTQ100%');
  });
});
