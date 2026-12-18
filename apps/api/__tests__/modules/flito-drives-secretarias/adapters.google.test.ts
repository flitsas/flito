// Épica #15149 (ADR-0067, bloque 2) — adaptador de Google Drive: filtro PDF, carpeta de la fila, credenciales propias en vez de la
// global, comprobación de que el archivo cuelga de la carpeta, traducción de errores SIN filtrar el mensaje del proveedor ni secretos,
// reintento acotado y `probar`. `services/googleDrive.js` se sustituye: no hay red ni credenciales reales.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const g = vi.hoisted(() => ({
  listFiles: vi.fn(), downloadFile: vi.fn(), getFileMeta: vi.fn(), crearCliente: vi.fn(),
}));
vi.mock('../../../src/services/googleDrive.js', () => ({
  listFiles: g.listFiles, downloadFile: g.downloadFile, getFileMeta: g.getFileMeta, crearClienteDriveConCredenciales: g.crearCliente,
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

describe('descargar', () => {
  it('baja el archivo si cuelga de la carpeta de la conexión', async () => {
    g.getFileMeta.mockResolvedValueOnce({ id: 'F1', name: 'a.pdf', mimeType: 'application/pdf', size: '10', parents: ['CARPETA'] });
    g.downloadFile.mockResolvedValueOnce({ buffer: Buffer.from('%PDF-1'), name: 'a.pdf', mimeType: 'application/pdf' });
    const d = await (await crearAdaptador(fila())).descargar('F1');
    expect(d.nombre).toBe('a.pdf');
    expect(d.buffer.toString()).toBe('%PDF-1');
  });
  it('un fileId de OTRA carpeta no se baja (carpeta_no_encontrada) y no se llega a descargar', async () => {
    g.getFileMeta.mockResolvedValueOnce({ id: 'F2', name: 'ajeno.pdf', mimeType: 'application/pdf', parents: ['OTRA'] });
    const e = await (await crearAdaptador(fila())).descargar('F2').catch((x) => x);
    expect([e.name, e.codigo]).toEqual(['DriveAccesoDenegadoError', 'carpeta_no_encontrada']);
    expect(g.downloadFile).not.toHaveBeenCalled();
  });
  it('un archivo por encima del tope → DriveArchivoDemasiadoGrandeError sin descargarlo', async () => {
    g.getFileMeta.mockResolvedValueOnce({ id: 'F3', name: 'g.pdf', mimeType: 'application/pdf', size: String(MAX_BYTES_PDF + 1), parents: ['CARPETA'] });
    await expect((await crearAdaptador(fila())).descargar('F3')).rejects.toBeInstanceOf(DriveArchivoDemasiadoGrandeError);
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
