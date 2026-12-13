// Épica #15021 (N1, ADR-0062 (e), AC8) — confirmar con la sesión, sin trazo: el despacho sin `firmaEntrega` y la llegada
// a FLIT dejan su firma `modo = 'sesion'` (usuario, sin imagen); quién, cuándo e IP quedan en `audit()`. El acta
// imprime «Confirmado en FLITO por <usuario>, <fecha>».
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { PDFPage } from 'pdf-lib';
import { chain } from '../../helpers/db.js';
import { testToken } from '../../helpers/auth.js';

const selectMock = vi.fn();
const insertMock = vi.fn();
const updateMock = vi.fn();
const transactionMock = vi.fn();
const { auditMock, uploadMock } = vi.hoisted(() => ({ auditMock: vi.fn(), uploadMock: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../../src/services/storage.js', () => ({
  uploadEntityDocument: uploadMock, presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
// R14 se prueba en `db/flito-logistica.mensajero-asignable.pg.test.ts`.
vi.mock('../../../src/modules/flito-logistica/flito-logistica.mensajeros.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica.mensajeros.js')>(),
  exigirMensajeroAsignable: vi.fn().mockResolvedValue(undefined),
}));

const ciclo = await import('../../../src/modules/flito-logistica/flito-logistica-traslados-ciclo.service.js');
const { generarActaPdf } = await import('../../../src/modules/flito-logistica/flito-logistica.acta-pdf.js');
const { default: logisticaRoutes } = await import('../../../src/modules/flito-logistica/flito-logistica.routes.js');
const { flitoLogisticaActaFirmas, flitoLogisticaActas } = await import('../../../src/db/schema.js');

const TR = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ACTA = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const DOC = '00000001-1111-4111-8111-111111111111';
const ctx = { userId: 7, username: 'op.sesion', role: 'admin', operaAjenas: true, alcance: { enlace: 'ninguno' } as const };

type Op = { tabla: unknown; valores: Record<string, unknown> };
let inserts: Op[];
let sets: Op[];
const firmas = () => inserts.filter((i) => i.tabla === flitoLogisticaActaFirmas).map((i) => i.valores);
const actaEscrita = () => sets.find((s) => s.tabla === flitoLogisticaActas)?.valores;

beforeEach(() => {
  inserts = [];
  sets = [];
  selectMock.mockReset().mockReturnValue(chain([]));
  insertMock.mockReset().mockImplementation((tabla: unknown) => ({
    values: (valores: Record<string, unknown>) => { inserts.push({ tabla, valores }); return chain([]); },
  }));
  updateMock.mockReset().mockImplementation((tabla: unknown) => ({
    set: (valores: Record<string, unknown>) => { sets.push({ tabla, valores }); return chain([]); },
  }));
  transactionMock.mockReset().mockImplementation(async (fn: (t: unknown) => unknown) => fn({ select: selectMock, insert: insertMock, update: updateMock }));
  auditMock.mockReset().mockResolvedValue(undefined);
  uploadMock.mockReset().mockResolvedValue('storage/firma.png');
});

function cola(...filas: unknown[][]) { for (const f of filas) selectMock.mockReturnValueOnce(chain(f)); }

/** Selects del despacho: traslado, acta, líneas, documentos. */
function colaDespacho() {
  cola(
    [{ id: TR, companiaId: 5, destino: 'cliente', origen: 'organismo', estado: 'registrado', mensajeroId: null }],
    [{ id: ACTA, estado: 'generada', mensajeroId: null, proveedorId: 'prov-1' }],
    [{ id: 'lin-1', documentoId: DOC, estado: 'registrado', precio: '18500.00', motivoLlegadaId: null }],
    [{ id: DOC, estado: 'en_acta' }],
  );
}

describe('AC8 — despacho sin trazo', () => {
  it('crea la firma `entrega` de la sesión: modo sesion, usuario, sin imagen ni cédula; no sube nada', async () => {
    colaDespacho();
    await expect(ciclo.despacharTraslado(TR, { mensajeroId: 9 }, ctx)).resolves.toMatchObject({ estado: 'en_ruta' });
    expect(firmas()).toEqual([expect.objectContaining({
      actaId: ACTA, rol: 'entrega', modo: 'sesion', usuarioId: 7, nombre: 'op.sesion',
      firmaStorageKey: null, documentoCifrado: null, documentoUltimos: null,
    })]);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('con trazo sigue siendo la firma dibujada de siempre (el modo lo pone el default de la columna)', async () => {
    colaDespacho();
    await ciclo.despacharTraslado(TR, { mensajeroId: 9, firmaEntrega: 'iVBORw0KGgo=' }, ctx);
    expect(firmas()).toHaveLength(1);
    expect(firmas()[0]).toMatchObject({ rol: 'entrega', firmaStorageKey: 'storage/firma.png', usuarioId: 7 });
    expect(firmas()[0]).not.toHaveProperty('modo');
  });

  it('HTTP: el despacho deja `audit()` con la petición (usuario, hora e IP los toma `audit` de ella)', async () => {
    colaDespacho();
    const app = express();
    app.use(express.json());
    app.use('/api/flito/logistica', logisticaRoutes);
    const res = await request(app).post(`/api/flito/logistica/traslados/${TR}/despachar`)
      .set('Authorization', `Bearer ${await testToken({ role: 'admin', sub: 7, username: 'op.sesion' })}`)
      .set('X-Forwarded-For', '203.0.113.9')
      .send({ mensajeroId: 9 });
    expect(res.status).toBe(200);
    expect(firmas()[0]).toMatchObject({ modo: 'sesion', usuarioId: 7 });
    expect(auditMock).toHaveBeenCalledOnce();
    const [req, entrada] = auditMock.mock.calls[0]! as [express.Request, Record<string, unknown>];
    expect(entrada).toMatchObject({ action: 'update', resource: 'flito_logistica_traslado', resourceId: TR });
    expect(req.headers['x-forwarded-for']).toBe('203.0.113.9');
    expect(req.user?.sub).toBe(7);
  });

  it('HTTP (Nota N2 de william): sin trazo, un `entregaNombre` en el body no cuenta; el acta y la firma llevan el usuario de la sesión', async () => {
    colaDespacho();
    const app = express();
    app.use(express.json());
    app.use('/api/flito/logistica', logisticaRoutes);
    const res = await request(app).post(`/api/flito/logistica/traslados/${TR}/despachar`)
      .set('Authorization', `Bearer ${await testToken({ role: 'admin', sub: 7, username: 'op.sesion' })}`)
      .send({ mensajeroId: 9, entregaNombre: 'Otra Persona' });
    expect(res.status).toBe(200);
    expect(actaEscrita()).toMatchObject({ entregaNombre: 'op.sesion', firmaEntregaStorageKey: null });
    expect(firmas()).toEqual([expect.objectContaining({ rol: 'entrega', modo: 'sesion', nombre: 'op.sesion', usuarioId: 7 })]);
    expect(JSON.stringify([actaEscrita(), firmas()])).not.toContain('Otra Persona');
  });

  it('con trazo no cambia: el nombre del body acompaña la firma dibujada, en el acta y en la firma', async () => {
    colaDespacho();
    await ciclo.despacharTraslado(TR, { mensajeroId: 9, firmaEntrega: 'iVBORw0KGgo=', entregaNombre: 'Otra Persona' }, ctx);
    expect(actaEscrita()).toMatchObject({ entregaNombre: 'Otra Persona', firmaEntregaStorageKey: 'storage/firma.png' });
    expect(firmas()).toEqual([expect.objectContaining({ rol: 'entrega', nombre: 'Otra Persona', firmaStorageKey: 'storage/firma.png' })]);
  });
});

describe('llegada a FLIT confirmada con la sesión', () => {
  function colaLlegada() {
    cola(
      [{ id: TR, companiaId: 5, destino: 'flit', origen: 'organismo', estado: 'en_ruta', mensajeroId: 7 }],
      [{ proveedorId: null }],
      [{ id: ACTA, estado: 'despachada', mensajeroId: 7 }],
      [{ id: 'lin-1', documentoId: DOC, estado: 'en_ruta', precio: '9000.00', motivoLlegadaId: 'm-1' }],
      [{ id: DOC, estado: 'despachado' }],
    );
  }

  it('firma `recibe` de la sesión sin imagen, cierra el viaje y audita con la petición de ctx', async () => {
    colaLlegada();
    const req = { headers: { 'x-forwarded-for': '198.51.100.4' }, ip: '10.0.0.1' } as unknown as express.Request;
    const r = await ciclo.confirmarLlegadaFlitConSesion(TR, { lat: '4.6', lng: '-74.1' }, { ...ctx, req });
    expect(r).toMatchObject({ trasladoId: TR, estado: 'entregado', entregados: 1, firmaId: expect.any(String) });
    expect(firmas()).toEqual([expect.objectContaining({
      actaId: ACTA, rol: 'recibe', modo: 'sesion', usuarioId: 7, firmaStorageKey: null, documentoCifrado: null, lat: '4.6', lng: '-74.1',
    })]);
    expect(uploadMock).not.toHaveBeenCalled();
    expect(auditMock).toHaveBeenCalledWith(req, expect.objectContaining({ action: 'update', resource: 'flito_logistica_traslado', resourceId: TR }));
  });

  it('sin petición en ctx (llamada interna) no audita; la ruta vieja con trazo no cambia', async () => {
    colaLlegada();
    await ciclo.confirmarLlegadaFlitConSesion(TR, {}, ctx);
    expect(auditMock).not.toHaveBeenCalled();
    inserts = [];
    colaLlegada();
    await ciclo.firmarLlegadaFlit(TR, { firma: 'iVBORw0KGgo=' }, ctx);
    expect(firmas()[0]).toMatchObject({ rol: 'recibe', firmaStorageKey: 'storage/firma.png' });
    expect(firmas()[0]).not.toHaveProperty('modo');
  });
});

describe('PDF del acta (§13.6 y ADR-0062 (e))', () => {
  const textos = () => drawText.mock.calls.map((c) => String(c[0]));
  const drawText = vi.spyOn(PDFPage.prototype, 'drawText');
  const cab = (over: Record<string, unknown> = {}) => ({
    companiaNombre: 'ACME', direccion: null, contactoNombre: null, creadoEn: new Date('2026-12-10T14:00:00Z'),
    firmaEntregaKey: null, entregaNombre: 'op.sesion', firmaRecibeKey: null, receptorNombre: null, receptorDocumento: null,
    entregadoEn: null, punto: 'flit', firmanteId: null, recibeCifrado: null, recibeFirmaId: null, recibeNombre: null,
    recibeModo: null, recibeFirmadoEn: null, entregaModo: null, entregaFirmaNombre: null, entregaFirmadoEn: null, ...over,
  });
  const fila = (tipo: string, over: Record<string, unknown> = {}) => ({
    placa: 'ABC123', secretaria: 'Bogotá', organismoCodigo: '11001', propietario: 'Propietario', numeroLicencia: 'L-1', numeroLt: 'LT-1', tipo, ...over,
  });

  beforeEach(() => { drawText.mockClear(); });

  it('firmas de la sesión: «Confirmado en FLITO por <usuario>, <fecha>» en entrega y en recibe, sin «C.C.»', async () => {
    cola([cab({
      entregaModo: 'sesion', entregaFirmaNombre: 'op.sesion', entregaFirmadoEn: new Date('2026-12-10T15:30:00Z'),
      recibeModo: 'sesion', recibeNombre: 'op.flit', recibeFirmadoEn: new Date('2026-12-10T18:05:00Z'), entregadoEn: new Date('2026-12-10T18:05:00Z'),
    })], [fila('licencia_transito')]);
    await generarActaPdf(ACTA);
    expect(textos()).toContain('Confirmado en FLITO por op.sesion, 2026-12-10 15:30');
    expect(textos()).toContain('Confirmado en FLITO por op.flit, 2026-12-10 18:05');
    expect(textos()).toContain('op.flit');
    expect(textos().some((t) => t.includes('C.C.'))).toBe(false);
    expect(textos()).not.toContain('Pendiente de firma');
  });

  it('LT y placa del mismo vehículo: columna «Documento», la placa dice «No aplica» y no se repite en el encabezado', async () => {
    cola([cab()], [fila('licencia_transito'), fila('placa', { numeroLicencia: null, numeroLt: null })]);
    await generarActaPdf(ACTA);
    const t = textos();
    expect(t).toContain('Documento');
    expect(t).toEqual(expect.arrayContaining(['Licencia', 'Placa', 'L-1', 'LT-1']));
    expect(t.filter((x) => x === 'No aplica')).toHaveLength(2);
    expect(t).toContain('Placas: ABC123');
    expect(t).toContain('Acta de entrega de documentos de tránsito');
  });

  it('un acta solo de licencias se imprime como siempre (título y conteo)', async () => {
    cola([cab()], [fila('licencia_transito')]);
    await generarActaPdf(ACTA);
    expect(textos()).toContain('Acta de entrega de licencias de tránsito');
    expect(textos().some((t) => t.endsWith('1 licencia(s)'))).toBe(true);
    expect(textos()).toContain('Pendiente de firma');
  });
});
