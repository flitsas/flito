// Épica #14713, bloque 2 — `GET /api/flito/tramites/:id/factura-venta`: la factura de venta de FLIT
// vista desde el trámite, con o sin impuesto.
//
// - Guardas: 401 sin token, 403 sin `tramites.tramite.ver_soportes`, 404 fuera de alcance o id no uuid.
// - Referencia leída de `flito_tramites` en cada petición (RN-21): sin referencia → 404 propio.
// - Descarga compartida con la ruta del impuesto: FLIT ya no la sirve → 404; descarga fallida → 502;
//   nunca el error crudo ni la URL firmada. 200 FLIT 1 y FLIT 2 con `PLACA.<ext>`.
// - `logPiiAccess` en la lectura servida (la factura lleva datos del comprador).
import 'express-async-errors';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';

const entorno = vi.hoisted(() => ({ hosts: ['almacen.ejemplo.test'] as string[] }));
vi.mock('../../src/config/env.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/config/env.js')>();
  return {
    ...actual,
    env: new Proxy(actual.env as Record<string, unknown>, {
      get(target, prop) {
        if (prop === 'FLIT2_ADJUNTOS_HOSTS') return entorno.hosts;
        return target[prop as string];
      },
    }),
  };
});
const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));

const selectMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
const pii = vi.hoisted(() => ({ logPiiAccess: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/pii-audit.js', () => pii);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

// Frontera: el alcance y el predicado del trámite se dobles; lo que se prueba es que la ruta los CONSULTA.
const frontera = vi.hoisted(() => ({
  alcanceDe: vi.fn(), tramiteEnAlcance: vi.fn(),
}));
vi.mock('../../src/shared/middleware/frontera-enlace.js', async (orig) => ({
  ...(await orig<typeof import('../../src/shared/middleware/frontera-enlace.js')>()),
  alcanceDe: frontera.alcanceDe,
}));
vi.mock('../../src/modules/flito-tramites/flito-tramites.alcance.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-tramites/flito-tramites.alcance.js')>()),
  tramiteEnAlcance: frontera.tramiteEnAlcance,
}));

const obtenerUrlFactura = vi.hoisted(() => vi.fn());
const obtenerUrlAdjunto = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/flito-sync/flit.adapter.js', () => ({
  getFlitAdapter: () => ({ obtenerUrlFactura, obtenerTramites: vi.fn(), marcarEntregado: vi.fn() }),
}));
vi.mock('../../src/modules/flito-sync/flit2-sync.adapter.js', () => ({ getFlit2SyncAdapter: () => ({ obtenerUrlAdjunto }) }));

const { default: tramitesRoutes } = await import('../../src/modules/flito-tramites/flito-tramites.routes.js');
const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');

const app = express();
app.use(express.json());
app.use('/api/flito/tramites', tramitesRoutes);
app.use(errorHandler);

const T1 = '00000000-0000-0000-0000-0000000014a1';
const ID2 = '0192b7c4-5e6a-7d10-9f21-000000000001';
const ADJ = '0192b7c4-9a1b-7c2d-8e3f-4a5b6c7d8e9f';
const FIRMADA = 'https://almacen.ejemplo.test/f/factura.pdf?X-Amz-Signature=secreta-14713';
const FIRMADA_FLIT1 = 'https://s3.ejemplo.test/fv/FV-1?X-Amz-Signature=secreta-14713';
const SECRETOS = /secreta-14713|almacen\.ejemplo|s3\.ejemplo|X-Amz/;
const PDF = '%PDF-1.7 factura del tramite';
const URL_RUTA = `/api/flito/tramites/${T1}/factura-venta`;

/** La lectura del trámite (una sola `select`); el doble no filtra columnas. */
function mockTramite(t: { facturaVentaFlitId: string | null; fuente?: string | null; idFlit2?: string | null; placa?: string | null }) {
  selectMock.mockReturnValueOnce(chain([{
    facturaVentaFlitId: t.facturaVentaFlitId, fuente: t.fuente ?? 'flit', idFlit2: t.idFlit2 ?? null,
    placa: t.placa === undefined ? 'qtq100' : t.placa,
  }]));
}

const fetchMock = vi.fn();
let sub = 47_130;
const conFuncion = async () => `Bearer ${await testToken({
  sub: ++sub, role: 'xyz_sin_nada' as never, funciones: ['tramites.tramite.ver_soportes'],
})}`;
const sinFuncion = async () => `Bearer ${await testToken({
  sub: ++sub, role: 'xyz_sin_nada' as never, funciones: ['tramites.cola.ver'],
})}`;
const pedirBytes = async (auth: string, url = URL_RUTA) => request(app).get(url).set('Authorization', auth)
  .buffer(true).parse((r, cb) => {
    const partes: Buffer[] = [];
    r.on('data', (d: Buffer) => partes.push(d));
    r.on('end', () => cb(null, Buffer.concat(partes)));
  });
const todoElLog = () => JSON.stringify(Object.values(logMock).flatMap((m) => m.mock.calls));

beforeEach(() => {
  selectMock.mockReset(); obtenerUrlFactura.mockReset(); obtenerUrlAdjunto.mockReset(); fetchMock.mockReset();
  pii.logPiiAccess.mockClear();
  Object.values(logMock).forEach((m) => m.mockReset());
  frontera.alcanceDe.mockReset().mockResolvedValue({ enlace: 'ninguno' });
  frontera.tramiteEnAlcance.mockReset().mockResolvedValue(true);
  entorno.hosts = ['almacen.ejemplo.test'];
  vi.unstubAllGlobals();
  vi.stubGlobal('fetch', fetchMock);
});

describe('Épica #14713 — GET /tramites/:id/factura-venta: guardas', () => {
  it('sin token → 401, sin leer nada', async () => {
    const res = await request(app).get(URL_RUTA);
    expect(res.status).toBe(401);
    expect(selectMock).not.toHaveBeenCalled();
  });

  it('sin `tramites.tramite.ver_soportes` → 403, sin leer nada', async () => {
    const res = await request(app).get(URL_RUTA).set('Authorization', await sinFuncion());
    expect(res.status).toBe(403);
    expect(selectMock).not.toHaveBeenCalled();
    expect(obtenerUrlFactura).not.toHaveBeenCalled();
  });

  it('fuera del alcance → 404 «El trámite no existe», con el alcance del usuario y sin ir a FLIT', async () => {
    frontera.alcanceDe.mockResolvedValue({ enlace: 'compania', companiaId: 7 });
    frontera.tramiteEnAlcance.mockResolvedValue(false);
    const res = await request(app).get(URL_RUTA).set('Authorization', await conFuncion());
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'El trámite no existe' });
    expect(frontera.tramiteEnAlcance).toHaveBeenCalledWith(T1, { enlace: 'compania', companiaId: 7 });
    expect(selectMock).not.toHaveBeenCalled();
    expect(obtenerUrlFactura).not.toHaveBeenCalled();
    expect(pii.logPiiAccess).not.toHaveBeenCalled();
  });

  it('id que no es uuid → el mismo 404, sin consultar la frontera', async () => {
    const res = await request(app).get('/api/flito/tramites/no-es-uuid/factura-venta').set('Authorization', await conFuncion());
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'El trámite no existe' });
    expect(frontera.tramiteEnAlcance).not.toHaveBeenCalled();
  });
});

describe('Épica #14713 — GET /tramites/:id/factura-venta: desenlaces', () => {
  it('sin referencia de factura → 404 «El trámite no tiene factura de venta», sin ir a FLIT ni dejar rastro PII', async () => {
    mockTramite({ facturaVentaFlitId: null });
    const res = await request(app).get(URL_RUTA).set('Authorization', await conFuncion());
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'El trámite no tiene factura de venta' });
    expect(obtenerUrlFactura).not.toHaveBeenCalled();
    expect(pii.logPiiAccess).not.toHaveBeenCalled();
  });

  it('la referencia se lee del TRÁMITE en cada petición (RN-21): dos peticiones, dos lecturas, dos ids', async () => {
    mockTramite({ facturaVentaFlitId: 'FV-1' });
    mockTramite({ facturaVentaFlitId: 'FV-2' });
    obtenerUrlFactura.mockResolvedValue(FIRMADA_FLIT1);
    fetchMock.mockImplementation(async () => new Response(PDF, { status: 200 }));
    const auth = await conFuncion();
    await pedirBytes(auth);
    await pedirBytes(auth);
    expect(selectMock).toHaveBeenCalledTimes(2);
    expect(obtenerUrlFactura.mock.calls.map((c) => c[0])).toEqual(['FV-1', 'FV-2']);
    expect(Object.keys(selectMock.mock.calls[0]?.[0] ?? {})).toEqual(
      expect.arrayContaining(['facturaVentaFlitId', 'fuente', 'idFlit2', 'placa']),
    );
  });

  it('FLIT 1 ya no la sirve (sin URL) → 404 «La factura ya no está disponible en FLIT»', async () => {
    mockTramite({ facturaVentaFlitId: 'FV-1' });
    obtenerUrlFactura.mockResolvedValue(null);
    const res = await request(app).get(URL_RUTA).set('Authorization', await conFuncion());
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'La factura ya no está disponible en FLIT' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pii.logPiiAccess).not.toHaveBeenCalled();
  });

  it('FLIT 2 sin URL (sin `idFlit2`) → el mismo 404', async () => {
    mockTramite({ facturaVentaFlitId: ADJ, fuente: 'flit2', idFlit2: null });
    const res = await request(app).get(URL_RUTA).set('Authorization', await conFuncion());
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'La factura ya no está disponible en FLIT' });
  });

  it('descarga de FLIT 1 fallida → 502 genérico, sin la URL firmada en el cuerpo', async () => {
    mockTramite({ facturaVentaFlitId: 'FV-1' });
    obtenerUrlFactura.mockResolvedValue(FIRMADA_FLIT1);
    fetchMock.mockResolvedValue(new Response('denegado', { status: 403 }));
    const res = await request(app).get(URL_RUTA).set('Authorization', await conFuncion());
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: 'No se pudo descargar la factura de venta desde FLIT' });
    expect(JSON.stringify(res.body)).not.toMatch(SECRETOS);
    expect(pii.logPiiAccess).not.toHaveBeenCalled();
  });

  it('FLIT 2 con host fuera de la allowlist → 502, sin la URL ni en el cuerpo ni en el log', async () => {
    mockTramite({ facturaVentaFlitId: ADJ, fuente: 'flit2', idFlit2: ID2 });
    entorno.hosts = ['otro.ejemplo.test'];
    obtenerUrlAdjunto.mockResolvedValue({ url: FIRMADA, contentType: 'application/pdf', nombreArchivo: 'FV.pdf', expiraEn: '2026-12-03T15:10:00Z' });
    const res = await request(app).get(URL_RUTA).set('Authorization', await conFuncion());
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: 'No se pudo descargar la factura de venta desde FLIT' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.stringify(res.body)).not.toMatch(SECRETOS);
    expect(todoElLog()).not.toMatch(SECRETOS);
  });

  it('FLIT 1 → 200 con los bytes, `PLACA.pdf`, `no-store` y fila en `pii_access_log`', async () => {
    mockTramite({ facturaVentaFlitId: 'FV-1', placa: 'qtq100' });
    obtenerUrlFactura.mockResolvedValue(FIRMADA_FLIT1);
    fetchMock.mockResolvedValue(new Response(PDF, { status: 200, headers: { 'content-type': 'binary/octet-stream' } }));
    const res = await pedirBytes(await conFuncion());
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toBe('inline; filename="QTQ100.pdf"');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Buffer.from(res.body as Buffer).toString()).toBe(PDF);
    expect(obtenerUrlFactura).toHaveBeenCalledWith('FV-1');
    expect(pii.logPiiAccess).toHaveBeenCalledTimes(1);
    expect(pii.logPiiAccess.mock.calls[0]?.[1]).toMatchObject({
      resourceTipo: 'flito_tramite', accion: 'read', camposAccedidos: ['factura_venta'],
    });
    // Habeas Data: la fila dice QUÉ trámite se leyó (convención de `/:id/detalle`).
    expect(pii.logPiiAccess.mock.calls[0]?.[1]?.motivo).toMatch(/tramite=[0-9a-f-]{36}$/);
  });

  it('FLIT 2 → 200 por el puerto de FLIT 2 (no FLIT 1), `PLACA.<ext>` según los bytes', async () => {
    mockTramite({ facturaVentaFlitId: ADJ, fuente: 'flit2', idFlit2: ID2, placa: 'ab-123c' });
    obtenerUrlAdjunto.mockResolvedValue({ url: FIRMADA, contentType: 'application/pdf', nombreArchivo: 'FV.pdf', expiraEn: '2026-12-03T15:10:00Z' });
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    fetchMock.mockResolvedValue(new Response(PNG, { status: 200 }));
    const res = await pedirBytes(await conFuncion());
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(res.headers['content-disposition']).toBe('inline; filename="AB123C.png"');
    expect(obtenerUrlAdjunto).toHaveBeenCalledWith(ID2, ADJ);
    expect(obtenerUrlFactura).not.toHaveBeenCalled();
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.redirect).toBe('error');
    expect(pii.logPiiAccess).toHaveBeenCalledTimes(1);
  });

  it('sin placa en el vehículo → se sirve igual, con `SIN-PLACA`', async () => {
    mockTramite({ facturaVentaFlitId: 'FV-1', placa: null });
    obtenerUrlFactura.mockResolvedValue(FIRMADA_FLIT1);
    fetchMock.mockResolvedValue(new Response(PDF, { status: 200 }));
    const res = await pedirBytes(await conFuncion());
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^inline; filename="SIN-PLACA\.pdf"$/);
  });
});
