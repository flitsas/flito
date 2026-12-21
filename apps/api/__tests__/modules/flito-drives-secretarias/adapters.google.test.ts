// Épica #15149 (ADR-0067, bloque 2) — adaptador de Google Drive: filtro PDF, carpeta de la fila, credenciales propias en vez de la
// global, comprobación de que el archivo cuelga de la carpeta, traducción de errores SIN filtrar el mensaje del proveedor ni secretos,
// reintento acotado y `probar`. `services/googleDrive.js` se sustituye: no hay red ni credenciales reales.
// D14 (subcarpetas): `listarHijos` pagina con `pageToken`, separa carpetas y descarta atajos / `vnd.google-apps.*`; la guarda de
// `metaArchivo`/`descargar` es por la carpeta indicada, sin papelera ni nativos de Google.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const g = vi.hoisted(() => ({
  listFiles: vi.fn(), downloadFile: vi.fn(), getFileMeta: vi.fn(), crearCliente: vi.fn(), listarHijosPagina: vi.fn(), metaArchivoCompleta: vi.fn(),
}));
vi.mock('../../../src/services/googleDrive.js', () => ({
  listFiles: g.listFiles, downloadFile: g.downloadFile, getFileMeta: g.getFileMeta, crearClienteDriveConCredenciales: g.crearCliente,
  listarHijosPagina: g.listarHijosPagina, metaArchivoCompleta: g.metaArchivoCompleta,
}));

import { env } from '../../../src/config/env.js';
import { ajustesAdaptadores, crearAdaptador, MAX_BYTES_PDF } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.js';
import { cifrarCredenciales } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.cifrado.js';
import {
  DriveAccesoDenegadoError, DriveArchivoDemasiadoGrandeError, DriveSecretariasNoConfiguradoError,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.errors.js';
import { traducirErrorGoogle } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.google.js';

const LLAVE = '4d7a1c9e2b5f8031a6c4e7b0d3f6a9c2e5b8d1f4a7c0e3b6d9f2a5c8e1b4d7a0';
const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const SECRETO = 'PRIVATE-KEY-que-jamas-debe-salir';
const SA = JSON.stringify({ type: 'service_account', client_email: 'sa@p.iam.gserviceaccount.com', private_key: SECRETO });
const original = { ruta: env.GOOGLE_DRIVE_KEY_PATH, enc: env.DRIVES_ENC_KEY };

const fila = (extra: Record<string, unknown> = {}) => ({
  id: ID, proveedor: 'google', modoAcceso: 'identidad_flito', credencialesCifradas: null, googleFolderId: 'CARPETA',
  onedriveDriveId: null, onedriveItemId: null, ...extra,
}) as never;
const archivo = (id: string, name: string, mimeType = 'application/pdf', extra: Record<string, unknown> = {}) => ({
  id, name, mimeType, size: '2048', modifiedTime: '2035-03-01T10:00:00Z', lastModifyingUser: { displayName: 'Ana' }, ...extra,
});
const errorHttp = (status: number, message = 'detalle interno del proveedor con SECRETO') =>
  Object.assign(new Error(message), { response: { status }, code: status });

beforeEach(() => {
  for (const f of Object.values(g)) f.mockReset();
  env.GOOGLE_DRIVE_KEY_PATH = `${process.cwd()}/package.json`; // existe: la identidad global «está configurada»
  env.DRIVES_ENC_KEY = LLAVE;
  ajustesAdaptadores.esperaReintentoMs = 0;
});
afterEach(() => { env.GOOGLE_DRIVE_KEY_PATH = original.ruta; env.DRIVES_ENC_KEY = original.enc; });

describe('listarPdfs', () => {
  it('usa la carpeta de LA FILA y deja solo los PDF (por mime o por extensión), sin carpetas ni hojas', async () => {
    g.listFiles.mockResolvedValueOnce([
      archivo('1', 'a.pdf'), archivo('2', 'b.xlsx', 'application/vnd.ms-excel'), archivo('3', 'sin-mime.PDF', 'application/octet-stream'),
      archivo('4', 'sub.pdf', 'application/vnd.google-apps.folder'), archivo('5', 'otro', 'application/pdf', { lastModifyingUser: { emailAddress: 'x@y.co' } }),
    ]);
    const r = await (await crearAdaptador(fila())).listarPdfs(50);
    expect(g.listFiles).toHaveBeenCalledWith('CARPETA', 100);
    expect(r.map((a) => a.fileId)).toEqual(['1', '3', '5']);
    expect(r[0]).toMatchObject({ nombre: 'a.pdf', tamanoBytes: 2048, modificadoPor: 'Ana' });
    expect(r[2]!.modificadoPor).toBe('x@y.co');
  });
  it('respeta el límite pedido', async () => {
    g.listFiles.mockResolvedValueOnce(Array.from({ length: 10 }, (_, i) => archivo(String(i), `${i}.pdf`)));
    expect(await (await crearAdaptador(fila())).listarPdfs(3)).toHaveLength(3);
  });
});

describe('identidad: global o propia', () => {
  it('identidad_flito sin GOOGLE_DRIVE_KEY_PATH → DriveSecretariasNoConfiguradoError (503)', async () => {
    env.GOOGLE_DRIVE_KEY_PATH = undefined;
    await expect(crearAdaptador(fila())).rejects.toBeInstanceOf(DriveSecretariasNoConfiguradoError);
    env.GOOGLE_DRIVE_KEY_PATH = '/ruta/que/no/existe.json';
    await expect(crearAdaptador(fila())).rejects.toBeInstanceOf(DriveSecretariasNoConfiguradoError);
  });
  it('credenciales_propias: usa el JSON descifrado de la fila (cliente propio) y NO exige la identidad global', async () => {
    env.GOOGLE_DRIVE_KEY_PATH = undefined;
    const cliente = { propio: true };
    g.crearCliente.mockReturnValueOnce(cliente);
    g.listFiles.mockResolvedValueOnce([archivo('1', 'a.pdf')]);
    const blob = cifrarCredenciales(SA, ID, 'google');
    await (await crearAdaptador(fila({ modoAcceso: 'credenciales_propias', credencialesCifradas: blob }))).listarPdfs(10);
    expect(g.crearCliente).toHaveBeenCalledWith(expect.objectContaining({ client_email: 'sa@p.iam.gserviceaccount.com' }));
    expect(g.listFiles).toHaveBeenCalledWith('CARPETA', 20, cliente);
  });
  it('un blob que no descifra o un JSON ilegible → credenciales_invalidas / error de llave, sin filtrar el contenido', async () => {
    const malo = cifrarCredenciales('esto no es json', ID, 'google');
    const e = await crearAdaptador(fila({ modoAcceso: 'credenciales_propias', credencialesCifradas: malo })).catch((x) => x);
    expect(e).toBeInstanceOf(DriveAccesoDenegadoError);
    expect(e.codigo).toBe('credenciales_invalidas');
    env.DRIVES_ENC_KEY = undefined;
    const sinLlave = await crearAdaptador(fila({ modoAcceso: 'credenciales_propias', credencialesCifradas: malo })).catch((x) => x);
    expect(sinLlave.name).toBe('DrivesEncKeyError');
  });
});

describe('listarHijos (D14)', () => {
  it('pagina con pageToken, separa subcarpetas y PDF, y descarta atajos y nativos de Google aunque se llamen «.pdf»', async () => {
    g.listarHijosPagina
      .mockResolvedValueOnce({ files: [archivo('1', 'a.pdf'), archivo('C1', '2026', 'application/vnd.google-apps.folder')], nextPageToken: 'T2' })
      .mockResolvedValueOnce({
        files: [
          archivo('2', 'atajo.pdf', 'application/vnd.google-apps.shortcut'), archivo('3', 'doc.pdf', 'application/vnd.google-apps.document'),
          archivo('4', 'b.PDF', 'application/octet-stream', { modifiedTime: '2035-04-01T10:00:00Z' }),
        ],
        nextPageToken: null,
      });
    const r = await (await crearAdaptador(fila())).listarHijos('SUB', { maxElementos: 2000 });
    expect(g.listarHijosPagina).toHaveBeenNthCalledWith(1, 'SUB', { pageToken: undefined, pageSize: 1000 });
    expect(g.listarHijosPagina).toHaveBeenNthCalledWith(2, 'SUB', { pageToken: 'T2', pageSize: 1000 });
    expect(r.pdfs.map((a) => a.fileId)).toEqual(['4', '1']); // más recientes primero
    expect(r.carpetas).toEqual([{ carpetaId: 'C1', nombre: '2026', modificadoEn: '2035-03-01T10:00:00Z' }]);
    expect(r).toMatchObject({ truncado: false, paginas: 2, fueraDeRaiz: false });
  });
  it('al llegar al tope de elementos con más páginas pendientes → truncado', async () => {
    g.listarHijosPagina.mockResolvedValue({ files: Array.from({ length: 1000 }, (_, i) => archivo(String(i), `${i}.pdf`)), nextPageToken: 'MAS' });
    const r = await (await crearAdaptador(fila())).listarHijos('SUB', { maxElementos: 2000 });
    expect(g.listarHijosPagina).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ truncado: true, paginas: 2 });
  });
});

describe('metaArchivo / descargar (guarda por carpeta)', () => {
  const meta = (extra: Record<string, unknown> = {}) => ({
    id: 'F1', name: 'a.pdf', mimeType: 'application/pdf', size: '10', parents: ['SUB'], modifiedTime: '2035-03-01T10:00:00Z',
    lastModifyingUser: { displayName: 'Ana' }, ...extra,
  });
  it('baja el archivo si cuelga de la carpeta indicada y devuelve su meta (autor y fecha sin listar)', async () => {
    g.metaArchivoCompleta.mockResolvedValueOnce(meta());
    g.downloadFile.mockResolvedValueOnce({ buffer: Buffer.from('%PDF-1'), name: 'a.pdf', mimeType: 'application/pdf' });
    const d = await (await crearAdaptador(fila())).descargar('F1', 'SUB');
    expect(d.nombre).toBe('a.pdf');
    expect(d.buffer.toString()).toBe('%PDF-1');
    expect(d.meta).toMatchObject({ fileId: 'F1', modificadoPor: 'Ana', modificadoEn: '2035-03-01T10:00:00Z' });
    expect(g.listFiles).not.toHaveBeenCalled();
  });
  it.each([
    ['otro padre', { parents: ['OTRA'] }],
    ['en la papelera', { trashed: true }],
    ['un atajo', { mimeType: 'application/vnd.google-apps.shortcut' }],
  ])('%s → carpeta_no_encontrada y no se descarga', async (_n, extra) => {
    g.metaArchivoCompleta.mockResolvedValueOnce(meta(extra));
    const e = await (await crearAdaptador(fila())).descargar('F1', 'SUB').catch((x) => x);
    expect([e.name, e.codigo]).toEqual(['DriveAccesoDenegadoError', 'carpeta_no_encontrada']);
    expect(g.downloadFile).not.toHaveBeenCalled();
  });
  it('metaArchivo rechaza un archivo de otra carpeta aunque exista', async () => {
    g.metaArchivoCompleta.mockResolvedValueOnce(meta({ parents: ['CARPETA'] }));
    expect((await (await crearAdaptador(fila())).metaArchivo('F1', 'SUB').catch((x) => x)).codigo).toBe('carpeta_no_encontrada');
  });
  it('un archivo por encima del tope → DriveArchivoDemasiadoGrandeError sin descargarlo', async () => {
    g.metaArchivoCompleta.mockResolvedValueOnce(meta({ size: String(MAX_BYTES_PDF + 1) }));
    await expect((await crearAdaptador(fila())).descargar('F1', 'SUB')).rejects.toBeInstanceOf(DriveArchivoDemasiadoGrandeError);
    expect(g.downloadFile).not.toHaveBeenCalled();
  });
});

describe('errores del proveedor: código corto, nunca su mensaje', () => {
  it.each([[401, 'acceso_denegado'], [403, 'acceso_denegado'], [404, 'carpeta_no_encontrada'], [400, 'solicitud_invalida']])('HTTP %i → %s', async (status, codigo) => {
    g.listFiles.mockRejectedValueOnce(errorHttp(status));
    const e = await (await crearAdaptador(fila())).listarPdfs().catch((x) => x);
    expect(e).toBeInstanceOf(DriveAccesoDenegadoError);
    expect(e.codigo).toBe(codigo);
    expect(g.listFiles).toHaveBeenCalledTimes(1); // no transitorio: sin reintento
    expect(JSON.stringify({ m: e.message, c: e.codigo })).not.toContain('SECRETO');
    expect(e.message).not.toContain('detalle interno');
  });
  it('un 503 se reintenta UNA vez y si se recupera, no hay error', async () => {
    g.listFiles.mockRejectedValueOnce(errorHttp(503)).mockResolvedValueOnce([archivo('1', 'a.pdf')]);
    expect(await (await crearAdaptador(fila())).listarPdfs()).toHaveLength(1);
    expect(g.listFiles).toHaveBeenCalledTimes(2);
  });
  it('un 503 persistente: 2 intentos y luego proveedor_no_disponible', async () => {
    g.listFiles.mockRejectedValue(errorHttp(503));
    const e = await (await crearAdaptador(fila())).listarPdfs().catch((x) => x);
    expect(e.codigo).toBe('proveedor_no_disponible');
    expect(g.listFiles).toHaveBeenCalledTimes(2);
  });
  it('un timeout se traduce a timeout (transitorio)', async () => {
    ajustesAdaptadores.timeoutListaMs = 5;
    g.listFiles.mockImplementation(() => new Promise(() => { /* nunca responde */ }));
    const e = await (await crearAdaptador(fila())).listarPdfs().catch((x) => x);
    ajustesAdaptadores.timeoutListaMs = 20_000;
    expect(e.codigo).toBe('timeout');
  });
  it('traducirErrorGoogle: llave rota → credenciales_invalidas; red → transitorio; rate limit → transitorio', () => {
    expect(traducirErrorGoogle(new Error('invalid_grant: Invalid JWT Signature')).codigo).toBe('credenciales_invalidas');
    expect(traducirErrorGoogle(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toMatchObject({ codigo: 'proveedor_no_disponible', transitoria: true });
    expect(traducirErrorGoogle(Object.assign(new Error('x'), { response: { status: 403 }, errors: [{ reason: 'rateLimitExceeded' }] })).transitoria).toBe(true);
  });
});

describe('probar', () => {
  it('ok: cuenta los PDF y da una muestra; no lanza', async () => {
    g.listFiles.mockResolvedValueOnce([archivo('1', 'a.pdf'), archivo('2', 'b.pdf')]);
    expect(await (await crearAdaptador(fila())).probar()).toEqual({ ok: true, archivosPdf: 2, muestra: ['a.pdf', 'b.pdf'], errorCodigo: null });
  });
  it('falla del proveedor: ok=false con el código, sin lanzar y sin texto del proveedor', async () => {
    g.listFiles.mockRejectedValueOnce(errorHttp(403));
    const r = await (await crearAdaptador(fila())).probar();
    expect(r).toEqual({ ok: false, archivosPdf: 0, muestra: [], errorCodigo: 'acceso_denegado' });
  });
});
