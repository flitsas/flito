// Épica #15149 (ADR-0067, bloque 2) — servicio: probar (transiciones de estado sin PII), listar archivos (PDF del proveedor cruzados
// con el ledger → procesado/omitido/estado, paginado, con registro PII), resolver enlace y procesar a mano. Base y adaptadores simulados.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

const h = vi.hoisted(() => {
  const colas = { select: [] as unknown[], update: [] as unknown[] };
  const llamadas = { set: [] as Record<string, unknown>[] };
  const cadena = (resultado: unknown) => {
    const t: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'orderBy', 'limit', 'offset', 'returning']) t[m] = () => t;
    t.set = (v: Record<string, unknown>) => { llamadas.set.push(v); return t; };
    t.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resultado).then(ok, ko);
    return t;
  };
  const sacar = (cola: unknown[]) => cadena(cola.length > 0 ? cola.shift() : []);
  const db = { select: vi.fn(() => sacar(colas.select)), update: vi.fn(() => sacar(colas.update)), insert: vi.fn(() => cadena([])) };
  return { colas, llamadas, db, audit: vi.fn(), pii: vi.fn(), crear: vi.fn(), resolver: vi.fn(), procesarDeConexion: vi.fn(), ctx: vi.fn(), meta: vi.fn(),
    raiz: vi.fn(), filaCarpeta: vi.fn(), cadena: vi.fn() };
});

vi.mock('../../../src/db/client.js', () => ({ db: h.db }));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: h.audit }));
vi.mock('../../../src/shared/pii-audit.js', () => ({ logPiiAccess: h.pii }));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.js', () => ({ crearAdaptador: h.crear }));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.onedrive.js', () => ({
  resolverEnlaceOnedrive: h.resolver, credencialesGlobalesOnedrive: () => ({ tenantId: 't', clientId: 'c', clientSecret: 's' }),
  credencialesDeConexionOnedrive: () => ({ tenantId: 'tp', clientId: 'cp', clientSecret: 'sp' }),
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.procesar.js', () => ({
  procesarArchivoDeConexion: h.procesarDeConexion, esErrorDeAcceso: (e: unknown) => (e as Error)?.name === 'DriveAccesoDenegadoError',
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.carpetas.js', () => ({
  asegurarRaiz: h.raiz, filaDeCarpeta: h.filaCarpeta, cadenaDeCarpeta: h.cadena,
  rutaDeCadena: (c: Array<{ nombre: string }>) => (c.length <= 1 ? null : c.map((e) => e.nombre).join(' › ')),
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.contexto.js', () => ({ contextoDeRequest: h.ctx }));

import {
  DriveAccesoDenegadoError, DriveCarpetaNoEncontradaError, DriveDatosInvalidosError, DriveProcesandoError, DriveSecretariasNoConfiguradoError,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.errors.js';
import { procesarArchivoManual } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.manual.js';
import {
  listarArchivosConexion, probarConexion, resolverEnlaceDeConexion, resolverEnlaceLibre,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.service.js';

const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const req = {} as Request;
const AHORA = new Date('2035-03-01T10:00:00.000Z');
const fila = (extra: Record<string, unknown> = {}) => ({
  id: ID, etiqueta: 'Medellín', organismoCodigo: '05001', proveedor: 'google', modoAcceso: 'identidad_flito', credencialesCifradas: null,
  estado: 'activa', googleFolderId: 'carpetaG', onedriveSiteId: null, onedriveDriveId: null, onedriveItemId: null, onedriveWebUrl: null,
  automatico: false, autoModo: null, autoHora: null, autoIntervaloMinutos: null, autoArrancadoEn: null, lastPollAt: null,
  lastErrorCode: null, creadoPorId: 7, actualizadoPorId: 7, creadoEn: AHORA, actualizadoEn: AHORA, ...extra,
});
const meta = (id: string, nombre = `${id}.pdf`) => ({ fileId: id, nombre, tamanoBytes: 10, modificadoEn: AHORA.toISOString(), modificadoPor: 'Ana' });
const adaptador = (extra: Record<string, unknown> = {}) => ({ listarPdfs: vi.fn(), descargar: vi.fn(), probar: vi.fn(), ...extra });

beforeEach(() => {
  h.colas.select.length = 0; h.colas.update.length = 0; h.llamadas.set.length = 0;
  for (const f of [h.db.select, h.db.update, h.audit, h.pii, h.crear, h.resolver, h.procesarDeConexion, h.ctx, h.meta, h.raiz, h.filaCarpeta, h.cadena]) f.mockReset();
  h.db.select.mockImplementation(() => { const c = h.colas.select; return ({ from: () => ({ where: () => ({ limit: async () => (c.length ? c.shift() : []), then: (ok: (v: unknown) => unknown) => Promise.resolve(c.length ? c.shift() : []).then(ok) }) }) }); });
  h.db.update.mockImplementation(() => ({ set: (v: Record<string, unknown>) => { h.llamadas.set.push(v); return { where: async () => undefined }; } }));
});

describe('probarConexion — transiciones de estado', () => {
  it('ok desde error_acceso → vuelve a `activa` y limpia el código; el DTO lleva la muestra', async () => {
    h.colas.select.push([fila({ estado: 'error_acceso', lastErrorCode: 'acceso_denegado' })]);
    h.crear.mockResolvedValue(adaptador({ probar: vi.fn().mockResolvedValue({ ok: true, archivosPdf: 2, muestra: ['a.pdf', 'b.pdf'], errorCodigo: null }) }));
    const r = await probarConexion(ID);
    expect(r).toEqual({ ok: true, archivosPdf: 2, muestra: ['a.pdf', 'b.pdf'], errorCodigo: null, detalle: null });
    expect(h.llamadas.set[0]).toEqual({ lastErrorCode: null, estado: 'activa' });
  });
  it('ok sobre una conexión activa o pausada NO cambia el estado', async () => {
    for (const estado of ['activa', 'pausada']) {
      h.llamadas.set.length = 0;
      h.colas.select.push([fila({ estado })]);
      h.crear.mockResolvedValue(adaptador({ probar: vi.fn().mockResolvedValue({ ok: true, archivosPdf: 0, muestra: [], errorCodigo: null }) }));
      await probarConexion(ID);
      expect(h.llamadas.set[0], estado).toEqual({ lastErrorCode: null });
    }
  });
  it('falla del proveedor → `error_acceso` + código corto sin PII y un detalle apto para la persona', async () => {
    h.colas.select.push([fila()]);
    h.crear.mockResolvedValue(adaptador({ probar: vi.fn().mockResolvedValue({ ok: false, archivosPdf: 0, muestra: [], errorCodigo: 'carpeta_no_encontrada' }) }));
    const r = await probarConexion(ID);
    expect(r).toMatchObject({ ok: false, errorCodigo: 'carpeta_no_encontrada', archivosPdf: 0 });
    expect(r.detalle).toContain('No se encontró la carpeta');
    expect(h.llamadas.set[0]).toEqual({ lastErrorCode: 'carpeta_no_encontrada', estado: 'error_acceso' });
  });
  it('credenciales propias ilegibles al armar el adaptador → también es `error_acceso` (no un 500)', async () => {
    h.colas.select.push([fila()]);
    h.crear.mockRejectedValue(new DriveAccesoDenegadoError('credenciales_invalidas'));
    const r = await probarConexion(ID);
    expect(r).toMatchObject({ ok: false, errorCodigo: 'credenciales_invalidas' });
    expect(h.llamadas.set[0]).toMatchObject({ estado: 'error_acceso', lastErrorCode: 'credenciales_invalidas' });
  });
  it('una conexión PAUSADA que falla conserva su pausa (solo anota el código)', async () => {
    h.colas.select.push([fila({ estado: 'pausada' })]);
    h.crear.mockResolvedValue(adaptador({ probar: vi.fn().mockResolvedValue({ ok: false, archivosPdf: 0, muestra: [], errorCodigo: 'timeout' }) }));
    await probarConexion(ID);
    expect(h.llamadas.set[0]).toEqual({ lastErrorCode: 'timeout' });
  });
  it('identidad global sin configurar → 503 (se relanza) y NO toca el estado: el defecto es del ambiente', async () => {
    h.colas.select.push([fila()]);
    h.crear.mockRejectedValue(new DriveSecretariasNoConfiguradoError());
    await expect(probarConexion(ID)).rejects.toBeInstanceOf(DriveSecretariasNoConfiguradoError);
    expect(h.llamadas.set).toHaveLength(0);
  });
  it('conexión inexistente → DriveConexionNoEncontradaError', async () => {
    await expect(probarConexion(ID)).rejects.toMatchObject({ name: 'DriveConexionNoEncontradaError' });
  });
});

describe('listarArchivosConexion', () => {
  it('cruza con el ledger: procesado = completado, omitido, estado; página pedida; total = lo visto; deja registro PII', async () => {
    h.colas.select.push([fila()], [
      { id: 'L-b', fileId: 'b', estado: 'completado' }, { id: 'L-c', fileId: 'c', estado: 'omitido' }, { id: 'L-d', fileId: 'd', estado: 'error' },
    ]);
    const ad = adaptador({ listarPdfs: vi.fn().mockResolvedValue(['a', 'b', 'c', 'd', 'e'].map((i) => meta(i))) });
    h.crear.mockResolvedValue(ad);
    const r = await listarArchivosConexion(ID, { limite: 3, desde: 1 }, req);
    expect(ad.listarPdfs).toHaveBeenCalledWith(4);
    expect(r.total).toBe(5);
    expect(r.archivos.map((a) => [a.fileId, a.procesado, a.omitido, a.estado, a.archivoId])).toEqual([
      ['b', true, false, 'completado', 'L-b'], ['c', false, true, 'omitido', 'L-c'], ['d', false, false, 'error', 'L-d'],
    ]);
    expect(h.pii).toHaveBeenCalledWith(req, expect.objectContaining({ camposAccedidos: ['nombre_archivo', 'modificado_por'] }));
  });
  it('un archivo nuevo (sin fila en el ledger) sale sin marcas; carpeta vacía no consulta el ledger', async () => {
    h.colas.select.push([fila()], []);
    h.crear.mockResolvedValue(adaptador({ listarPdfs: vi.fn().mockResolvedValue([meta('a')]) }));
    expect((await listarArchivosConexion(ID, { limite: 100, desde: 0 }, req)).archivos[0]).toMatchObject({ procesado: false, omitido: false, estado: null, archivoId: null });
    h.colas.select.push([fila()]);
    h.crear.mockResolvedValue(adaptador({ listarPdfs: vi.fn().mockResolvedValue([]) }));
    const selectsAntes = h.db.select.mock.calls.length;
    expect(await listarArchivosConexion(ID, { limite: 100, desde: 0 }, req)).toEqual({ archivos: [], total: 0 });
    expect(h.db.select.mock.calls.length - selectsAntes).toBe(1);
  });
  it('un fallo del proveedor se propaga (la ruta responde 502) y no se registra acceso PII', async () => {
    h.colas.select.push([fila()]);
    h.crear.mockResolvedValue(adaptador({ listarPdfs: vi.fn().mockRejectedValue(new DriveAccesoDenegadoError('acceso_denegado')) }));
    await expect(listarArchivosConexion(ID, { limite: 10, desde: 0 }, req)).rejects.toBeInstanceOf(DriveAccesoDenegadoError);
    expect(h.pii).not.toHaveBeenCalled();
  });
});

describe('resolver enlace', () => {
  it('sin conexión: con la identidad global; con conexión: con la de ESA conexión; una conexión de Google → 400 campo `url`', async () => {
    h.resolver.mockResolvedValue({ siteId: null, driveId: 'D', itemId: 'I', nombre: 'c', webUrl: 'https://x.sharepoint.com/a' });
    await resolverEnlaceLibre('https://x.sharepoint.com/a');
    expect(h.resolver).toHaveBeenLastCalledWith('https://x.sharepoint.com/a', expect.objectContaining({ clientId: 'c' }));
    h.colas.select.push([fila({ proveedor: 'onedrive' })]);
    await resolverEnlaceDeConexion(ID, 'https://x.sharepoint.com/a');
    expect(h.resolver).toHaveBeenLastCalledWith('https://x.sharepoint.com/a', expect.objectContaining({ clientId: 'cp' }));
    h.colas.select.push([fila({ proveedor: 'google' })]);
    const e = await resolverEnlaceDeConexion(ID, 'https://x.sharepoint.com/a').catch((x) => x);
    expect(e).toBeInstanceOf(DriveDatosInvalidosError);
    expect(e.campos[0].campo).toBe('url');
  });
  it('sin conexión con credenciales propias → esas credenciales (no las globales)', async () => {
    h.resolver.mockResolvedValue({ siteId: null, driveId: 'D', itemId: 'I', nombre: 'c', webUrl: 'https://x.sharepoint.com/a' });
    const propias = { tenantId: 't-sec', clientId: 'c-sec', clientSecret: 's-sec' };
    await resolverEnlaceLibre('https://x.sharepoint.com/a', propias);
    expect(h.resolver).toHaveBeenLastCalledWith('https://x.sharepoint.com/a', propias);
  });
});

describe('procesarArchivoManual', () => {
  const ctx = { derechos: {}, impuestos: {} };
  beforeEach(() => {
    h.colas.select.push([fila()]);
    h.crear.mockResolvedValue(adaptador());
    h.ctx.mockResolvedValue(ctx);
    h.raiz.mockResolvedValue({ id: 'R0', proveedorCarpetaId: 'carpetaG', profundidad: 0, rutaProveedor: null });
  });
  it('procesa con el contexto del usuario y el concepto pedido desde la RAÍZ (sin listar la carpeta); audita SIN nombres de archivo; no expone el detalle de derechos', async () => {
    h.procesarDeConexion.mockResolvedValue({ archivoId: 'A1', estado: 'completado', clasificacion: 'derechos', numTramites: 3, derechos: { secreto: 1 } });
    const r = await procesarArchivoManual(ID, { fileId: 'F1', concepto: 'derechos' }, req);
    expect(r).toEqual({ archivoId: 'A1', estado: 'completado', clasificacion: 'derechos', numTramites: 3 });
    expect(h.procesarDeConexion).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'F1', {
      ctx, concepto: 'derechos', carpeta: { proveedorId: 'carpetaG', id: 'R0', ruta: null },
    });
    expect(h.filaCarpeta).not.toHaveBeenCalled();
    expect(h.audit).toHaveBeenCalledWith(req, expect.objectContaining({ resource: 'flito_drive_archivos_procesados', resourceId: 'A1' }));
    expect(JSON.stringify(h.audit.mock.calls)).not.toContain('F1.pdf');
  });
  it('con `carpetaId`: procesa desde ESA carpeta del registro (id del proveedor para la guarda, ruta para el ledger)', async () => {
    h.filaCarpeta.mockResolvedValue({ id: 'CARP-1', proveedorCarpetaId: 'P-SUB', profundidad: 1 });
    h.cadena.mockResolvedValue([{ id: 'R0', nombre: 'Raíz' }, { id: 'CARP-1', nombre: '2026' }]);
    h.procesarDeConexion.mockResolvedValue({ archivoId: 'A1', estado: 'completado', clasificacion: 'derechos', numTramites: 1 });
    await procesarArchivoManual(ID, { fileId: 'F1', carpetaId: 'c0a8f4f0-6f0a-4a39-9d5c-6f2a8c1b7e22' }, req);
    expect(h.filaCarpeta).toHaveBeenCalledWith(ID, 'c0a8f4f0-6f0a-4a39-9d5c-6f2a8c1b7e22');
    expect(h.procesarDeConexion.mock.calls[0]![3]).toMatchObject({ carpeta: { proveedorId: 'P-SUB', id: 'CARP-1', ruta: 'Raíz › 2026' } });
  });
  it('`carpetaId` de otra conexión → 404 CARPETA_NO_ENCONTRADA, sin procesar', async () => {
    h.filaCarpeta.mockRejectedValue(new DriveCarpetaNoEncontradaError());
    await expect(procesarArchivoManual(ID, { fileId: 'F1', carpetaId: 'c0a8f4f0-6f0a-4a39-9d5c-6f2a8c1b7e22' }, req)).rejects.toBeInstanceOf(DriveCarpetaNoEncontradaError);
    expect(h.procesarDeConexion).not.toHaveBeenCalled();
  });
  it('un fallo DEL ARCHIVO (OCR, PDF ilegible) se devuelve como estado `error` con el id del asiento, no como 500', async () => {
    h.procesarDeConexion.mockRejectedValue(new Error('OCR caído'));
    h.colas.select.push([{ id: 'A9', clasificacion: 'impuestos_suelto' }]);
    expect(await procesarArchivoManual(ID, { fileId: 'F1' }, req)).toEqual({ archivoId: 'A9', estado: 'error', clasificacion: 'impuestos_suelto', numTramites: 0 });
  });
  it('los errores de acceso/Drive (en proceso, sin acceso) se propagan para su código HTTP', async () => {
    h.procesarDeConexion.mockRejectedValueOnce(new DriveProcesandoError());
    await expect(procesarArchivoManual(ID, { fileId: 'F1' }, req)).rejects.toBeInstanceOf(DriveProcesandoError);
    h.colas.select.push([fila()]);
    h.procesarDeConexion.mockRejectedValueOnce(new DriveAccesoDenegadoError('acceso_denegado'));
    await expect(procesarArchivoManual(ID, { fileId: 'F1' }, req)).rejects.toBeInstanceOf(DriveAccesoDenegadoError);
  });
  it('reproceso permitido: un archivo ya `completado` se procesa otra vez (no hay corte por estado)', async () => {
    h.procesarDeConexion.mockResolvedValue({ archivoId: 'A1', estado: 'completado', clasificacion: 'impuestos_suelto', numTramites: 1 });
    await procesarArchivoManual(ID, { fileId: 'F1' }, req);
    h.colas.select.push([fila()]);
    await procesarArchivoManual(ID, { fileId: 'F1' }, req);
    expect(h.procesarDeConexion).toHaveBeenCalledTimes(2);
  });
});
