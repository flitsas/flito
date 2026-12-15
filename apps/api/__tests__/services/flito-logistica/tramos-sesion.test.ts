// Épica #15021 (N1, ADR-0062 (e), AC8) — confirmar con la sesión, sin trazo: el despacho sin `firmaEntrega` y la llegada
// a FLIT dejan su firma `modo = 'sesion'` (usuario, sin imagen); quién, cuándo e IP quedan en `audit()`. El acta
// imprime «Confirmado en FLITO por <usuario>, <fecha>».
// N2 (delta `docs/diseno/epica-15021-n2-b3u-delta.md`): la recepción del mensajero en FLIT (G2) y «La transportadora
// entregó» (G8) cierran con esa firma; P14 (lo que sale de FLIT lo despacha solo personal de FLIT, por las dos rutas de
// despacho) y P15 (con sesión, el `entregaNombre` del cuerpo no cuenta) (G12).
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
const { auditMock, uploadMock, avisoMock } = vi.hoisted(() => ({ auditMock: vi.fn(), uploadMock: vi.fn(), avisoMock: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../../src/services/storage.js', () => ({
  uploadEntityDocument: uploadMock, presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
// Los destinatarios del aviso se prueban en `avisos-push-despacho.test.ts` y en la BD (`db/flito-logistica.flit.pg.test.ts`).
vi.mock('../../../src/modules/flito-avisos/flito-avisos.escritura.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-avisos/flito-avisos.escritura.js')>(), encolarAvisoLogistica: avisoMock,
}));
// R14 se prueba en `db/flito-logistica.mensajero-asignable.pg.test.ts`.
vi.mock('../../../src/modules/flito-logistica/flito-logistica.mensajeros.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica.mensajeros.js')>(),
  exigirMensajeroAsignable: vi.fn().mockResolvedValue(undefined),
}));

const ciclo = await import('../../../src/modules/flito-logistica/flito-logistica-traslados-ciclo.service.js');
const { generarActaPdf } = await import('../../../src/modules/flito-logistica/flito-logistica.acta-pdf.js');
const { default: logisticaRoutes } = await import('../../../src/modules/flito-logistica/flito-logistica.routes.js');
const flit = await import('../../../src/modules/flito-logistica/flito-logistica-flit.service.js');
const { conAlcance } = await import('../../../src/shared/middleware/frontera-enlace.js');
const {
  flitoLogisticaActaFirmas, flitoLogisticaActas, flitoLogisticaTrasladoLts, flitoLogisticaTraslados, users,
} = await import('../../../src/db/schema.js');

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
  avisoMock.mockReset().mockResolvedValue({ creados: 1, pushPendientes: 0 });
});

function cola(...filas: unknown[][]) { for (const f of filas) selectMock.mockReturnValueOnce(chain(f)); }
/** Un caso que falla a mitad deja filas en la cola: el siguiente empieza de cero. */
function colaNueva(...filas: unknown[][]) { selectMock.mockReset().mockReturnValue(chain([])); cola(...filas); }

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

  it('HTTP (P15, G12; Nota N2 de william): sin trazo, un `entregaNombre` en el body no cuenta; el acta y la firma llevan el usuario de la sesión', async () => {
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

describe('G2 — recepción del mensajero en FLIT (N2)', () => {
  const DOC2 = '00000002-2222-4222-8222-222222222222';
  const req = { headers: { 'x-forwarded-for': '198.51.100.4' }, ip: '10.0.0.1' } as unknown as express.Request;
  const deTabla = (tabla: unknown) => sets.filter((x) => x.tabla === tabla).map((x) => x.valores);
  /** Selects de la recepción, en el orden de bloqueo (RN-FL2): compañías, su bloqueo, tramos, actas, líneas, documentos. */
  function colaRecepcion(o: { estado?: string; docs?: string[] } = {}) {
    colaNueva(
      [{ c: 5 }],
      [{ id: 5 }],
      [{ id: TR, estado: o.estado ?? 'en_ruta', destino: 'flit', companiaId: 5, mensajeroId: 9 }],
      [{ id: ACTA, trasladoId: TR, mensajeroId: 9, proveedorId: 'prov-1' }],
      [
        { id: 'lin-1', trasladoId: TR, documentoId: DOC, estado: 'en_ruta', motivoLlegadaId: 'm-1' },
        { id: 'lin-2', trasladoId: TR, documentoId: DOC2, estado: 'en_ruta', motivoLlegadaId: 'm-1' },
      ],
      (o.docs ?? [DOC, DOC2]).map((id) => ({ id, estado: 'despachado' })),
    );
  }

  it('con «No llegó»: recibe lo demás, marca la línea pendiente y el tramo sigue abierto (sin firma); avisa al proveedor del acta', async () => {
    colaRecepcion({ docs: [DOC] });
    const r = await flit.recibirDeMensajero({
      mensajeroId: 9, trasladoIds: [TR.toUpperCase()], excepciones: [{ documentoId: DOC2.toUpperCase(), motivo: '  Se quedó en el organismo ' }],
    }, { ...ctx, req });
    expect(r).toEqual({ recibidos: 1, excepciones: 1, trasladoIds: [TR] });
    expect(deTabla(flitoLogisticaTrasladoLts)).toEqual([
      { noLlegoMotivo: 'Se quedó en el organismo', noLlegoPorId: 7, noLlegoEn: expect.any(Date) },
      { estado: 'entregado' },
    ]);
    expect(deTabla(flitoLogisticaTraslados)).toEqual([]);
    expect(firmas()).toEqual([]);
    expect(avisoMock).toHaveBeenCalledOnce();
    expect(avisoMock.mock.calls[0]![1]).toEqual({
      tipo: 'llegada_flit', clave: expect.stringMatching(new RegExp(`^llegada_flit:${TR}:[0-9a-f-]{36}$`)), proveedorLogisticaId: 'prov-1',
      ref: { tipo: 'traslado', id: TR }, companiaId: 5, cantidad: 1,
    });
    const [auditado, entrada] = auditMock.mock.calls[0]! as [unknown, { detail: string; resource: string }];
    expect(auditado).toBe(req);
    expect(entrada).toMatchObject({ action: 'update', resource: 'flito_logistica_traslado', resourceId: TR });
    expect(entrada.detail).toContain('1 recibido(s), 1 «No llegó»');
    expect(entrada.detail).not.toContain('Se quedó'); // el motivo no va a `audit()` (RN-FL3)
  });

  it('todo recibido: cierra el tramo y el acta con la firma `recibe` de la sesión (usuario, sin imagen ni cédula)', async () => {
    colaRecepcion();
    const r = await flit.recibirDeMensajero({ mensajeroId: 9, trasladoIds: [TR], excepciones: [] }, { ...ctx, req });
    expect(r).toEqual({ recibidos: 2, excepciones: 0, trasladoIds: [TR] });
    expect(deTabla(flitoLogisticaTraslados)).toEqual([expect.objectContaining({ estado: 'entregado' })]);
    expect(deTabla(flitoLogisticaActas)).toEqual([expect.objectContaining({ estado: 'entregada', entregadoEn: expect.any(Date) })]);
    expect(firmas()).toEqual([expect.objectContaining({
      actaId: ACTA, rol: 'recibe', modo: 'sesion', usuarioId: 7, nombre: 'op.sesion', firmaStorageKey: null, documentoCifrado: null,
    })]);
    expect(uploadMock).not.toHaveBeenCalled();
    expect(avisoMock.mock.calls[0]![1]).toMatchObject({ cantidad: 2 });
  });

  it('409 si el tramo ya no está en ruta o es de otro mensajero; 422 si un «No llegó» no es de la recepción o no queda nada; nada se escribe', async () => {
    colaRecepcion({ estado: 'entregado' });
    await expect(flit.recibirDeMensajero({ mensajeroId: 9, trasladoIds: [TR], excepciones: [] }, ctx))
      .rejects.toMatchObject({ status: 409, codigo: 'TRASLADO_NO_EN_RUTA', extra: { trasladoIds: [TR] } });
    colaRecepcion();
    await expect(flit.recibirDeMensajero({ mensajeroId: 8, trasladoIds: [TR], excepciones: [] }, ctx))
      .rejects.toMatchObject({ status: 409, codigo: 'TRASLADO_NO_EN_RUTA' });
    const ajeno = '00000003-3333-4333-8333-333333333333';
    colaRecepcion();
    await expect(flit.recibirDeMensajero({ mensajeroId: 9, trasladoIds: [TR], excepciones: [{ documentoId: ajeno, motivo: 'x' }] }, ctx))
      .rejects.toMatchObject({ status: 422, codigo: 'EXCEPCION_FUERA_DE_RECEPCION', extra: { documentoIds: [ajeno] } });
    colaRecepcion();
    await expect(flit.recibirDeMensajero({
      mensajeroId: 9, trasladoIds: [TR], excepciones: [{ documentoId: DOC, motivo: 'x' }, { documentoId: DOC2, motivo: 'y' }],
    }, ctx)).rejects.toMatchObject({ status: 422, codigo: 'RECEPCION_VACIA' });
    expect(sets).toEqual([]);
    expect(inserts).toEqual([]);
    expect(avisoMock).not.toHaveBeenCalled();
  });
});

describe('G8 — «La transportadora entregó» (N2)', () => {
  const req = { headers: {}, ip: '10.0.0.1' } as unknown as express.Request;
  /** Selects en el orden de bloqueo (RN-FL2): la compañía del tramo (sin bloqueo), la compañía, el tramo, el acta… */
  function colaTransportadora(tramo: Record<string, unknown> = {}) {
    colaNueva(
      [{ companiaId: 5 }],
      [{ proveedorId: null, autogestionable: false }],
      [{ id: TR, companiaId: 5, estado: 'en_ruta', medio: 'paqueteria', ...tramo }],
      [{ id: ACTA }],
      [{ id: 'lin-1', documentoId: DOC }],
      [{ id: DOC, estado: 'despachado' }],
    );
  }

  it('cierra lo que está en tránsito con la firma `recibe` de la sesión, sin imagen; `audit()` sin nombres', async () => {
    colaTransportadora();
    const r = await flit.entregadoPorTransportadora(TR, { ...ctx, req });
    expect(r).toEqual({ trasladoId: TR, entregadoEn: expect.any(String), documentos: 1 });
    expect(sets.filter((x) => x.tabla === flitoLogisticaTrasladoLts).map((x) => x.valores)).toEqual([{ estado: 'entregado' }]);
    expect(sets.find((x) => x.tabla === flitoLogisticaTraslados)?.valores).toMatchObject({ estado: 'entregado' });
    expect(actaEscrita()).toMatchObject({ estado: 'entregada', entregadoEn: expect.any(Date) });
    expect(firmas()).toEqual([expect.objectContaining({ actaId: ACTA, rol: 'recibe', modo: 'sesion', usuarioId: 7, firmaStorageKey: null })]);
    expect(uploadMock).not.toHaveBeenCalled();
    expect(auditMock).toHaveBeenCalledWith(req, expect.objectContaining({
      action: 'update', resource: 'flito_logistica_traslado', resourceId: TR, detail: 'La transportadora entregó: 1 documento(s), confirmado con la sesión',
    }));
  });

  it('409 si no es paquetería en tránsito (mensajero, ya entregado); 404 si no existe o el id no es uuid', async () => {
    colaTransportadora({ medio: 'mensajero' });
    await expect(flit.entregadoPorTransportadora(TR, ctx)).rejects.toMatchObject({ status: 409, codigo: 'TRASLADO_NO_EN_TRANSITO' });
    colaTransportadora({ estado: 'entregado' });
    await expect(flit.entregadoPorTransportadora(TR, ctx)).rejects.toMatchObject({ status: 409, codigo: 'TRASLADO_NO_EN_TRANSITO' });
    colaNueva([]);
    await expect(flit.entregadoPorTransportadora(TR, ctx)).rejects.toMatchObject({ status: 404, codigo: 'TRASLADO_NO_ENCONTRADO' });
    selectMock.mockClear();
    await expect(flit.entregadoPorTransportadora('no-es-uuid', ctx)).rejects.toMatchObject({ status: 404 });
    expect(selectMock).not.toHaveBeenCalled();
    expect(firmas()).toEqual([]);
  });
});

describe('G12 — P14 y P15 en los dos despachar (N2)', () => {
  const PROV = '15021000-0000-4000-8000-0000000000f0';
  // Montado como en `app.ts`: sin `conAlcance`, la frontera no deja pasar al proveedor.
  const app = express();
  app.use(express.json());
  app.use('/api/flito/logistica', conAlcance('logistica', logisticaRoutes));
  const tokenProveedor = () => testToken({
    role: 'proveedor_x', sub: 77, username: 'prov.op', tipoEnlace: 'proveedor', flitoProveedorId: PROV, funciones: ['logistica.actas.despachar'],
  } as never);
  /** La sesión del proveedor (`users`: alcance) se lee de su tabla; el resto, en orden. */
  function colaProveedor(...filas: unknown[][]) {
    const resto = [...filas];
    selectMock.mockImplementation(() => ({ from: (tabla: unknown) => chain(tabla === users ? [{ c: null, p: PROV }] : resto.shift() ?? []) }));
  }

  it('`exigirDespachoDesdeFlitSinEnlace`: sin enlace ni lee; al proveedor, 403 `DESPACHO_SOLO_FLIT` solo si el tramo sale de FLIT', async () => {
    await flit.exigirDespachoDesdeFlitSinEnlace({ trasladoId: TR }, { enlace: 'ninguno' });
    await flit.exigirDespachoDesdeFlitSinEnlace({ actaId: 'no-es-uuid' }, { enlace: 'proveedor', proveedorId: PROV });
    expect(selectMock).not.toHaveBeenCalled();
    const proveedor = { enlace: 'proveedor', proveedorId: PROV } as const;
    cola([{ origen: 'organismo' }], [], [{ origen: 'flit' }]);
    await expect(flit.exigirDespachoDesdeFlitSinEnlace({ trasladoId: TR }, proveedor)).resolves.toBeUndefined();
    await expect(flit.exigirDespachoDesdeFlitSinEnlace({ actaId: ACTA }, proveedor)).resolves.toBeUndefined(); // acta legada, sin tramo
    await expect(flit.exigirDespachoDesdeFlitSinEnlace({ actaId: ACTA }, proveedor))
      .rejects.toMatchObject({ status: 403, codigo: 'DESPACHO_SOLO_FLIT' });
  });

  it('proveedor: 403 `DESPACHO_SOLO_FLIT` por `POST /traslados/:id/despachar` y por `POST /actas/:id/despachar` en un tramo desde FLIT', async () => {
    colaProveedor([{ id: TR }], [{ origen: 'flit' }]);
    const porTramo = await request(app).post(`/api/flito/logistica/traslados/${TR}/despachar`)
      .set('Authorization', `Bearer ${await tokenProveedor()}`).send({ mensajeroId: 9 });
    expect(porTramo.status).toBe(403);
    expect(porTramo.body).toEqual({ error: 'Lo que sale de FLIT lo despacha el personal de FLIT', codigo: 'DESPACHO_SOLO_FLIT' });
    colaProveedor([{ id: ACTA }], [{ origen: 'flit' }]);
    const porActa = await request(app).post(`/api/flito/logistica/actas/${ACTA}/despachar`)
      .set('Authorization', `Bearer ${await tokenProveedor()}`).send({ mensajeroId: 9, firmaEntrega: 'iVBORw0KGgo=' });
    expect(porActa.status).toBe(403);
    expect(porActa.body).toMatchObject({ codigo: 'DESPACHO_SOLO_FLIT' });
    expect([sets, inserts, auditMock.mock.calls]).toEqual([[], [], []]);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('proveedor: despacha lo suyo que sale del organismo (las guardas de ruta no cambian)', async () => {
    colaProveedor(
      [{ id: TR }], [{ origen: 'organismo' }],
      [{ id: TR, companiaId: 5, destino: 'cliente', origen: 'organismo', estado: 'registrado', mensajeroId: null }],
      [{ id: ACTA, estado: 'generada', mensajeroId: null, proveedorId: PROV }],
      [{ id: 'lin-1', documentoId: DOC, estado: 'registrado', precio: '18500.00', motivoLlegadaId: null }],
      [{ id: DOC, estado: 'en_acta' }],
    );
    const res = await request(app).post(`/api/flito/logistica/traslados/${TR}/despachar`)
      .set('Authorization', `Bearer ${await tokenProveedor()}`).send({ mensajeroId: 9 });
    expect(res.status).toBe(200);
    expect(firmas()).toEqual([expect.objectContaining({ rol: 'entrega', modo: 'sesion', usuarioId: 77, nombre: 'prov.op' })]);
  });

  it('P15 con trazo (la cola vieja): el `entregaNombre` del cuerpo se conserva por HTTP', async () => {
    colaDespacho();
    const res = await request(app).post(`/api/flito/logistica/traslados/${TR}/despachar`)
      .set('Authorization', `Bearer ${await testToken({ role: 'admin', sub: 7, username: 'op.sesion' })}`)
      .send({ mensajeroId: 9, firmaEntrega: 'iVBORw0KGgo=', entregaNombre: 'Otra Persona' });
    expect(res.status).toBe(200);
    expect(actaEscrita()).toMatchObject({ entregaNombre: 'Otra Persona', firmaEntregaStorageKey: 'storage/firma.png' });
  });
});
