// FLITO Logística. Verifica el dominio del modelo v2: la LT nace del ESCANEO del PDF417 (match
// placa+VIN contra un trámite aprobado → recogida/novedad/sin_match), novedad con motivo (RN-04),
// cierre de lote siempre parcial (HU #13936), firma del receptor obligatoria (RN-03) y las
// fronteras de rol de las rutas. Las funciones transaccionales corren sobre un `tx` mockeado.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';
import { EstadoDocumentoLogistica } from '@operaciones/shared-types';

const selectMock = vi.fn();
const insertMock = vi.fn();
const updateMock = vi.fn();
const deleteMock = vi.fn();
const transactionMock = vi.fn();

vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: deleteMock, transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/services/storage.js', () => ({
  uploadEntityDocument: vi.fn().mockResolvedValue('storage/key'),
  presignedGetEntityDocument: vi.fn().mockResolvedValue('http://signed'),
  getEntityDocumentStream: vi.fn().mockResolvedValue([]),
}));

const tarifaDeMock = vi.fn();
vi.mock('../../src/modules/flito-parametrizacion/flito-tarifas.service.js', () => ({
  tarifaDe: (...a: unknown[]) => tarifaDeMock(...a),
}));
const proveedorDeCompaniaMock = vi.fn();
vi.mock('../../src/modules/flito-parametrizacion/flito-logistica-proveedor-compania.service.js', () => ({
  proveedorDeCompania: (...a: unknown[]) => proveedorDeCompaniaMock(...a),
}));
// Épica #15021 (B2a, regla 16): espías que conservan el comportamiento real, para contar en `GET /mi-ruta` la lectura de
// la dirección de entrega (`logPiiAccess`) y fijar la ruta que devuelve `miRuta` en esos tests.
vi.mock('../../src/shared/pii-audit.js', async (original) => {
  const m = await original<typeof import('../../src/shared/pii-audit.js')>();
  return { ...m, logPiiAccess: vi.fn(m.logPiiAccess) };
});
vi.mock('../../src/modules/flito-logistica/flito-logistica.consulta.js', async (original) => {
  const m = await original<typeof import('../../src/modules/flito-logistica/flito-logistica.consulta.js')>();
  return { ...m, miRuta: vi.fn(m.miRuta) };
});
// Épica #15021, N2 (G14): `completarRutaFlit` lee la BD (tarjetas «Recoger en FLIT» y el origen de cada entrega). Aquí
// devuelve la ruta tal cual, para que estos tests sigan fijando la salida de `miRuta` y el registro de B2a. G14 se
// prueba en `flito-logistica/en-flit.test.ts` y en `db/flito-logistica.flit.pg.test.ts`.
vi.mock('../../src/modules/flito-logistica/flito-logistica-flit.service.js', async (original) => {
  const m = await original<typeof import('../../src/modules/flito-logistica/flito-logistica-flit.service.js')>();
  return { ...m, completarRutaFlit: vi.fn(async (ruta: unknown) => ruta) };
});

const svc = await import('../../src/modules/flito-logistica/flito-logistica.service.js');
const { default: logisticaRoutes } = await import('../../src/modules/flito-logistica/flito-logistica.routes.js');
const { flitoLogisticaTraslados, flitoLogisticaTrasladoLts, flitoLogisticaActas } = await import('../../src/db/schema.js');
const { logPiiAccess } = await import('../../src/shared/pii-audit.js');
const consulta = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');

const ctx = { userId: 1, username: 'op', role: 'admin', operaAjenas: true, alcance: { enlace: 'ninguno' } as const };
const txObj = { select: selectMock, insert: insertMock, update: updateMock, delete: deleteMock, execute: vi.fn().mockResolvedValue([]) };

// PDF417 de ejemplo (rawValue real de BarcodeDetector): licencia, C.C., propietario, dirección,
// foto JPEG (/9j/…), placa QOX858, VIN, chasis, motor, combustible.
const RAW = '10038156339 C.C. 1053786950 MUÑOZ GOMEZ EMMANUEL DAVID CLL 112 N 47A 08 MANIZALES 7 /9j/4AAQSkZJRgABAQEA QOX858 LRWYGCFJ0TC496126 LRWYGCFJ0TC496126 352026000097934 ELECTRICO';

beforeEach(() => {
  selectMock.mockReset().mockReturnValue(chain([]));
  insertMock.mockReset().mockReturnValue(chain([]));
  updateMock.mockReset().mockReturnValue(chain([]));
  deleteMock.mockReset().mockReturnValue(chain([]));
  transactionMock.mockReset().mockImplementation(async (fn: (tx: unknown) => unknown) => fn(txObj));
  tarifaDeMock.mockReset().mockResolvedValue({ valor: 15000, origen: 'generica', vigenciaId: 'vig-1' });
  proveedorDeCompaniaMock.mockReset().mockResolvedValue('prov1');
});

// ───────────────────────── escanearLt — match placa+VIN (CA-02/CA-03) ─────

describe('escanearLt — recogida por escaneo del PDF417', () => {
  const tramite = (over: Record<string, unknown> = {}) => ({
    tramiteId: 't1', idFlit: 'F1', organismoCodigo: '05001', companiaId: 5, companiaNit: '900',
    vehiculoId: 9, vin: 'LRWYGCFJ0TC496126', companiaNombre: 'ACME', docId: null, ...over,
  });

  it('sin trámite aprobado con esa placa → sin_match, no persiste', async () => {
    selectMock.mockReturnValueOnce(chain([])); // numeroLicencia no registrado
    selectMock.mockReturnValueOnce(chain([])); // trámites del vehículo: vacío
    const r = await svc.escanearLt(RAW, 'LT-001', {}, ctx);
    expect(r.resultado).toBe('sin_match');
    expect(r.placa).toBe('QOX858');
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it('placa+VIN coinciden → recogida + clasificación automática (CA-03)', async () => {
    selectMock.mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([tramite()])); // [numeroLicencia, trámites]
    insertMock.mockReturnValueOnce(chain([{ id: 'd1' }])); // insert de la LT (creado)
    const r = await svc.escanearLt(RAW, 'LT-001', {}, ctx);
    expect(r.resultado).toBe('recogido');
    expect(r).toMatchObject({ placa: 'QOX858', vin: 'LRWYGCFJ0TC496126', idFlit: 'F1', numeroLicencia: '10038156339' });
    expect(updateMock).toHaveBeenCalled(); // transición a clasificado
  });

  it('placa coincide pero el VIN no → novedad con motivo (RN-04)', async () => {
    selectMock.mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([tramite({ vin: 'LRWYGCFJ0TC499999' })])); // [numeroLicencia, trámites]
    insertMock.mockReturnValueOnce(chain([{ id: 'd1' }]));
    const r = await svc.escanearLt(RAW, null, {}, ctx);
    expect(r.resultado).toBe('novedad');
    expect(r.motivo).toMatch(/VIN/i);
  });

  it('código ilegible → error de negocio', async () => {
    await expect(svc.escanearLt('texto que no es una LT', null, {}, ctx)).rejects.toThrow(/no se pudo leer/i);
    expect(selectMock).not.toHaveBeenCalled();
  });
});

// ───────────────────────── novedad — motivo obligatorio (RN-04) ─────

describe('registrarNovedad — motivo obligatorio', () => {
  it('rechaza sin motivo', async () => {
    await expect(svc.registrarNovedad('d1', '  ', ctx)).rejects.toThrow(/motivo/i);
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it('con motivo, pasa la LT a novedad', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 'd1', estado: EstadoDocumentoLogistica.CLASIFICADO }]));
    await svc.registrarNovedad('d1', 'Licencia dañada', ctx);
    expect(updateMock).toHaveBeenCalled(); // set estado=novedad
    expect(insertMock).toHaveBeenCalled(); // evento
  });
});

// ───────────────────────── cerrarLote — entregas parciales siempre (HU #13936) ─────

describe('cerrarLote — adaptador de registrarTraslado (HU #14114)', () => {
  const lt = (id: string) => ({
    id, estado: EstadoDocumentoLogistica.CLASIFICADO, companiaId: 5, actaOrganismoPendiente: true, proveedorId: 'prov-1',
  });
  const clasificados = [lt('d1'), lt('d2'), lt('d3')];

  function txOk() {
    selectMock
      .mockReturnValueOnce(chain(clasificados.map((d) => ({ id: d.id })))) // idsClasificadosDe
      .mockReturnValueOnce(chain([{ id: 5, nombre: 'ACME', autogestionable: false, direccion: 'Calle 1', contactoDoc: '900', proveedorId: 'prov-1' }])) // cliente FOR SHARE
      .mockReturnValueOnce(chain(clasificados)) // FOR UPDATE
      .mockReturnValueOnce(chain([])) // exigirTramiteResuelto
      .mockReturnValueOnce(chain([])); // viajes vivos
    insertMock.mockImplementation((tabla: unknown) => ({
      values: (valores: unknown) => {
        if (tabla === flitoLogisticaTraslados) return chain([{ id: 'tr1' }]);
        if (tabla === flitoLogisticaTrasladoLts) {
          const filas = valores as Array<{ documentoId: string }>;
          return chain(filas.map((f, i) => ({ id: `lin${i + 1}`, documentoId: f.documentoId })));
        }
        if (tabla === flitoLogisticaActas) return chain([{ id: 'acta1' }]);
        return chain([]);
      },
    }));
  }

  it('AC1: 3 clasificadas (las de novedad no entran) → acta de cliente con las 3', async () => {
    txOk();
    const r = await svc.cerrarLote(5, ctx);
    expect(r).toEqual({ actaId: 'acta1', documentos: 3 });
    expect(tarifaDeMock).toHaveBeenCalled();
  });

  it('compañía autogestionada sin LT clasificadas → 409 (FLITO no gestiona su logística)', async () => {
    selectMock
      .mockReturnValueOnce(chain([])) // idsClasificadosDe
      .mockReturnValueOnce(chain([{ id: 5, autogestionable: true }]));
    await expect(svc.cerrarLote(5, ctx)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/autogestionada/i) });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('sin LT clasificadas → 400 "No hay LT clasificadas para esta empresa"', async () => {
    selectMock
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ id: 5, autogestionable: false }]));
    await expect(svc.cerrarLote(5, ctx)).rejects.toMatchObject({ status: 400, message: 'No hay LT clasificadas para esta empresa' });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('HU #14143: una LT pendiente de trámite entre las listas → 409 LT_PENDIENTE_DE_TRAMITE y no se crea el acta', async () => {
    selectMock
      .mockReturnValueOnce(chain(clasificados.map((d) => ({ id: d.id }))))
      .mockReturnValueOnce(chain([{ id: 5, autogestionable: false, proveedorId: 'prov-1' }]))
      .mockReturnValueOnce(chain(clasificados))
      .mockReturnValueOnce(chain([{ id: 'd2' }]));
    await expect(svc.cerrarLote(5, ctx)).rejects.toMatchObject({ status: 409, codigo: 'LT_PENDIENTE_DE_TRAMITE', extra: { documentoIds: ['d2'] } });
    expect(insertMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });
});

// ───────────────────────── despachar — firma de Operaciones (entrega) ─────

describe('despachar — firma de Operaciones opcional (ADR-0030 N4)', () => {
  it('sin imagen de firma no rechaza en el servicio: resuelve el acta (404 si no existe)', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    await expect(svc.despachar('acta1', { mensajeroId: 9, firmaEntrega: '' }, ctx)).rejects.toMatchObject({ status: 404 });
  });
});

// ───────────────────────── entregar — firma del receptor (RN-03) ─────

describe('entregar — RN-03', () => {
  it('rechaza la entrega sin firma del receptor', async () => {
    await expect(svc.entregar('acta1', { receptorNombre: 'Ana', receptorDocumento: '123' }, ctx)).rejects.toThrow(/firma/i);
  });
  it('rechaza la entrega sin datos del receptor', async () => {
    await expect(svc.entregar('acta1', { receptorNombre: '', receptorDocumento: '', firma: 'x' }, ctx)).rejects.toThrow(/receptor/i);
  });
});

// ───────────────────────── actaDetalle — filas del acta + bitácora (CA-13) ─────

describe('actaDetalle — arma cabecera, filas y bitácora', () => {
  it('devuelve la cabecera del acta con sus licencias y eventos', async () => {
    selectMock
      .mockReturnValueOnce(chain([{ // cabecera
        id: 'acta1', companiaId: 5, companiaNombre: 'ACME', estado: 'despachada', mensajeroId: 9, mensajeroNombre: 'Msj',
        receptorNombre: null, entregadoEn: null, creadoEn: new Date('2026-07-21T08:00:00Z'), pdfStorageKey: 'k/acta.pdf',
        firmaEntregaKey: 'k/entrega.png', entregaNombre: 'Operaciones FLIT', firmaRecibeKey: null,
      }]))
      .mockReturnValueOnce(chain([{ id: 'd1', estado: 'despachado', placa: 'QOX858', secretaria: 'STT', propietario: 'EMMANUEL', numeroLicencia: '100', numeroLt: 'LT-1', idFlit: 'F1' }]))
      .mockReturnValueOnce(chain([{ id: 'e1', documentoId: 'd1', placa: 'QOX858', estadoAnterior: 'en_acta', estadoNuevo: 'despachado', actorNombre: 'Op', motivo: null, origen: 'usuario', creadoEn: new Date('2026-07-21T09:00:00Z') }]));
    const r = await svc.actaDetalle('acta1');
    expect(r.acta).toMatchObject({ id: 'acta1', estado: 'despachada', documentos: 1 });
    expect(r.tienePdf).toBe(true);
    expect(r.firmaEntrega).toBe(true);
    expect(r.firmaRecibe).toBe(false);
    expect(r.documentos[0]).toMatchObject({ placa: 'QOX858', numeroLt: 'LT-1', secretaria: 'STT' });
    expect(r.bitacora[0]).toMatchObject({ estadoNuevo: 'despachado', actorNombre: 'Op' });
  });

  it('acta inexistente → 404', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    await expect(svc.actaDetalle('nope')).rejects.toMatchObject({ status: 404 });
  });
});

// ───────────────────────── rutas — fronteras de rol ─────

describe('rutas — lectura admin/auditor; campo admin/mensajero; operaciones solo admin', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/flito/logistica', logisticaRoutes);
  const UUID = '00000000-0000-0000-0000-000000000001';

  it('auditor lee el listado (200)', async () => {
    selectMock.mockReturnValue(chain([]));
    const token = await testToken({ role: 'auditor' });
    const res = await request(app).get('/api/flito/logistica').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  it('auditor NO puede escanear (403: no es rol de campo)', async () => {
    const token = await testToken({ role: 'auditor' });
    const res = await request(app).post('/api/flito/logistica/escanear')
      .set('Authorization', `Bearer ${token}`).send({ rawValue: RAW });
    expect(res.status).toBe(403);
  });

  it('mensajero SÍ puede escanear (rol de campo)', async () => {
    selectMock.mockReturnValue(chain([])); // búsqueda de trámite vacía → sin_match
    const token = await testToken({ role: 'mensajero' });
    const res = await request(app).post('/api/flito/logistica/escanear')
      .set('Authorization', `Bearer ${token}`).send({ rawValue: RAW });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ resultado: 'sin_match' });
  });

  it('mensajero NO puede cerrar lote (solo Operaciones) → 403', async () => {
    const token = await testToken({ role: 'mensajero' });
    const res = await request(app).post('/api/flito/logistica/cerrar-lote')
      .set('Authorization', `Bearer ${token}`).send({ companiaId: 5 });
    expect(res.status).toBe(403);
  });

  it('admin con body inválido en cerrar-lote → 400', async () => {
    const token = await testToken({ role: 'admin' });
    const res = await request(app).post('/api/flito/logistica/cerrar-lote')
      .set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(400);
  });

  it('despachar sin firma de entrega → 400', async () => {
    const token = await testToken({ role: 'admin' });
    const res = await request(app).post(`/api/flito/logistica/actas/${UUID}/despachar`)
      .set('Authorization', `Bearer ${token}`).send({ mensajeroId: 9 });
    expect(res.status).toBe(400);
  });

  it('novedad sin motivo → 400', async () => {
    const token = await testToken({ role: 'admin' });
    const res = await request(app).post(`/api/flito/logistica/documentos/${UUID}/novedad`)
      .set('Authorization', `Bearer ${token}`).send({ motivo: '' });
    expect(res.status).toBe(400);
  });

  it('mensajero ve su ruta (GET /mi-ruta → 200)', async () => {
    selectMock.mockReturnValue(chain([])); // actas vacías
    const token = await testToken({ role: 'mensajero' });
    const res = await request(app).get('/api/flito/logistica/mi-ruta').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ entregas: [] });
  });

  it('auditor NO accede a la ruta del mensajero (403: no es rol de campo)', async () => {
    const token = await testToken({ role: 'auditor' });
    const res = await request(app).get('/api/flito/logistica/mi-ruta').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  // Épica #15021 (B2a, regla 16): la dirección de entrega del acta es dato personal; su lectura queda en `pii_access_log`.
  // B4-UI: el resto de «Dónde entregar» viaja siempre (aquí `null`); los casos con contacto o municipio, en `en-flit.test.ts`.
  const entrega = (actaId: string, direccionEntrega: string | null) => ({
    actaId, companiaNombre: 'Compañía de prueba', direccionEntrega, direccionMunicipio: null, direccionIndicaciones: null,
    contactoNombre: null, contactoTelefono: null, documentos: [], destino: 'cliente' as const, trasladoId: null,
  });
  const rutaCon = (entregas: Array<ReturnType<typeof entrega>>) => ({ generadoEn: '2026-12-13T12:00:00.000Z', paradas: [], entregas, motivosLlegada: [] });
  const pedirRuta = async () => request(app).get('/api/flito/logistica/mi-ruta').set('Authorization', `Bearer ${await testToken({ role: 'mensajero' })}`);

  it('GET /mi-ruta con entregas con dirección: UNA fila de `logPiiAccess` con el conteo, sin ids ni PII; la respuesta no cambia', async () => {
    const ruta = rutaCon([
      entrega('00000000-0000-4000-8000-00000000000a', 'Dirección de prueba 1'),
      entrega('00000000-0000-4000-8000-00000000000b', null),
      entrega('00000000-0000-4000-8000-00000000000c', 'Dirección de prueba 2'),
    ]);
    vi.mocked(consulta.miRuta).mockResolvedValueOnce(ruta);
    vi.mocked(logPiiAccess).mockClear();
    const res = await pedirRuta();
    expect([res.status, res.headers['cache-control']]).toEqual([200, 'no-store']);
    expect(res.body).toEqual(ruta);
    expect(logPiiAccess).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logPiiAccess).mock.calls[0]![1]).toEqual({
      resourceTipo: 'flito_logistica_acta', accion: 'read', camposAccedidos: ['direccion_entrega'], motivo: 'mi-ruta:entregas=2',
    });
  });

  it('GET /mi-ruta sin dirección en ninguna entrega, o sin entregas: ninguna fila; la respuesta no cambia', async () => {
    for (const ruta of [rutaCon([entrega('00000000-0000-4000-8000-00000000000d', null)]), rutaCon([])]) {
      vi.mocked(consulta.miRuta).mockResolvedValueOnce(ruta);
      vi.mocked(logPiiAccess).mockClear();
      const res = await pedirRuta();
      expect([res.status, res.headers['cache-control']]).toEqual([200, 'no-store']);
      expect(res.body).toEqual(ruta);
      expect(logPiiAccess).not.toHaveBeenCalled();
    }
  });

  it('idempotencia (RN-06): un reenvío con la misma clave devuelve la respuesta guardada sin re-ejecutar', async () => {
    selectMock.mockReturnValueOnce(chain([{ status: 200, response: { resultado: 'recogido', placa: 'QOX858' } }]));
    const token = await testToken({ role: 'mensajero' });
    const res = await request(app).post('/api/flito/logistica/escanear')
      .set('Authorization', `Bearer ${token}`).set('Idempotency-Key', 'k-repetida')
      .send({ rawValue: RAW });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ resultado: 'recogido', placa: 'QOX858' });
  });
});
