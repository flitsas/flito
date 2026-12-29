// Épica #15149 (ADR-0067, bloque 2) — adaptador de OneDrive/SharePoint (Graph, `fetch` nativo): paginación por `@odata.nextLink`
// (solo al host de Graph), filtro SOLO PDF, token client-credentials cacheado con expiración, identidad global vs propia, descarga
// que exige que el archivo cuelgue de la carpeta, traducción de errores sin filtrar secretos, reintento acotado y resolver enlace.
// `fetch` se sustituye: no hay red ni credenciales reales.
// D14 (subcarpetas): `listarHijos` separa carpetas/PDF y descarta `remoteItem`; una subcarpeta vale solo si su ruta está DENTRO de
// la de la raíz (la hermana `/Raiz2` no), con UN refresco de la ruta raíz; la guarda exige mismo `driveId`, padre y ruta.
// La comparación es por SEGMENTOS decodificados uno a uno: la hermana `Raiz%2Fx` no pasa y un segmento mal codificado rechaza.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
vi.stubGlobal('fetch', fetchMock);

import { env } from '../../../src/config/env.js';
import {
  ajustesAdaptadores, crearAdaptador, MAX_BYTES_PDF, rutaDentroDeRaiz, segmentosDeRuta,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.js';
import { cifrarCredenciales } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.cifrado.js';
import {
  DriveAccesoDenegadoError, DriveArchivoDemasiadoGrandeError, DriveDatosInvalidosError, DriveSecretariasNoConfiguradoError,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.errors.js';
import {
  credencialesGlobalesOnedrive, normalizarUrlOnedriveParaResolver, resolverEnlaceOnedrive, tokenDeEnlace,
  vaciarCacheTokensOnedrive,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.onedrive.js';

const LLAVE = '4d7a1c9e2b5f8031a6c4e7b0d3f6a9c2e5b8d1f4a7c0e3b6d9f2a5c8e1b4d7a0';
const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const SECRETO_GLOBAL = 'secreto-global-entra-que-no-sale';
const SECRETO_PROPIO = 'secreto-propio-de-la-secretaria';
const original = { t: env.ONEDRIVE_TENANT_ID, c: env.ONEDRIVE_CLIENT_ID, s: env.ONEDRIVE_CLIENT_SECRET, enc: env.DRIVES_ENC_KEY };

const fila = (extra: Record<string, unknown> = {}) => ({
  id: ID, proveedor: 'onedrive', modoAcceso: 'identidad_flito', credencialesCifradas: null, googleFolderId: null,
  onedriveDriveId: 'DRIVE1', onedriveItemId: 'CARPETA1', ...extra,
}) as never;
const json = (cuerpo: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const token = (expires_in = 3600) => json({ access_token: 'TOKEN-A', expires_in });
const item = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, size: 100, lastModifiedDateTime: '2035-03-01T10:00:00Z', lastModifiedBy: { user: { displayName: 'Ana' } },
  file: { mimeType: 'application/pdf' }, parentReference: { id: 'CARPETA1', driveId: 'DRIVE1' }, ...extra,
});
const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  fetchMock.mockReset();
  vaciarCacheTokensOnedrive();
  env.ONEDRIVE_TENANT_ID = 'tenant-flit'; env.ONEDRIVE_CLIENT_ID = 'client-flit'; env.ONEDRIVE_CLIENT_SECRET = SECRETO_GLOBAL;
  env.DRIVES_ENC_KEY = LLAVE;
  ajustesAdaptadores.esperaReintentoMs = 0;
});
afterEach(() => {
  env.ONEDRIVE_TENANT_ID = original.t; env.ONEDRIVE_CLIENT_ID = original.c; env.ONEDRIVE_CLIENT_SECRET = original.s; env.DRIVES_ENC_KEY = original.enc;
  vi.useRealTimers();
});

describe('listarPdfs', () => {
  it('sigue @odata.nextLink, filtra SOLO PDF (mime o extensión), descarta carpetas y ordena del más reciente al más viejo', async () => {
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({
        value: [item('1', 'viejo.pdf', { lastModifiedDateTime: '2035-01-01T00:00:00Z' }), item('2', 'hoja.xlsx', { file: { mimeType: 'application/vnd.ms-excel' } }), item('3', 'sub', { folder: {}, file: undefined })],
        '@odata.nextLink': 'https://graph.microsoft.com/v1.0/drives/DRIVE1/items/CARPETA1/children?$skiptoken=abc',
      }))
      .mockResolvedValueOnce(json({ value: [item('4', 'nuevo.PDF', { file: { mimeType: 'application/octet-stream' } }), item('5', 'foto.png', { file: { mimeType: 'image/png' } })] }));
    const r = await (await crearAdaptador(fila())).listarPdfs(50);
    expect(r.map((a) => a.fileId)).toEqual(['4', '1']);
    expect(r[0]).toMatchObject({ nombre: 'nuevo.PDF', tamanoBytes: 100, modificadoPor: 'Ana' });
    const u = urls();
    expect(u[1]).toContain('/drives/DRIVE1/items/CARPETA1/children');
    expect(u[2]).toContain('$skiptoken=abc');
  });
  it('un @odata.nextLink fuera del host de Graph NO se sigue (el token no viaja a otro host) → respuesta_invalida', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ value: [], '@odata.nextLink': 'https://evil.example.com/robo?x=1' }));
    const e = await (await crearAdaptador(fila())).listarPdfs().catch((x) => x);
    expect(e).toBeInstanceOf(DriveAccesoDenegadoError);
    expect(e.codigo).toBe('respuesta_invalida');
    expect(urls().some((x) => x.includes('evil.example.com'))).toBe(false);
  });
  it('los ids se codifican en la URL (sin inyectar segmentos)', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ value: [] }));
    await (await crearAdaptador(fila({ onedriveDriveId: 'b!a/b', onedriveItemId: '01X?Y' }))).listarPdfs();
    expect(urls()[1]).toContain('/drives/b!a%2Fb/items/01X%3FY/children');
  });
});

describe('token client-credentials', () => {
  it('se pide UNA vez y se reutiliza mientras no expire; el secreto va al endpoint de Entra, nunca a Graph', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockImplementation(() => Promise.resolve(json({ value: [] })));
    const a = await crearAdaptador(fila());
    await a.listarPdfs(); await a.listarPdfs();
    const llamadasToken = fetchMock.mock.calls.filter((c) => String(c[0]).includes('login.microsoftonline.com'));
    expect(llamadasToken).toHaveLength(1);
    expect(String(llamadasToken[0]![0])).toBe('https://login.microsoftonline.com/tenant-flit/oauth2/v2.0/token');
    expect(String((llamadasToken[0]![1] as RequestInit).body)).toContain('grant_type=client_credentials');
    const graph = fetchMock.mock.calls.filter((c) => String(c[0]).includes('graph.microsoft.com'));
    expect(graph.every((c) => !String((c[1] as RequestInit).body ?? '').includes(SECRETO_GLOBAL))).toBe(true);
    expect(((graph[0]![1] as RequestInit).headers as Record<string, string>).Authorization).toBe('Bearer TOKEN-A');
  });
  it('al expirar se renueva', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2035-03-01T10:00:00Z'));
    fetchMock.mockResolvedValueOnce(token(3600)).mockResolvedValueOnce(json({ value: [] }))
      .mockResolvedValueOnce(json({ access_token: 'TOKEN-B', expires_in: 3600 })).mockResolvedValueOnce(json({ value: [] }));
    const a = await crearAdaptador(fila());
    await a.listarPdfs();
    vi.setSystemTime(new Date('2035-03-01T11:05:00Z'));
    await a.listarPdfs();
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('login.microsoftonline.com'))).toHaveLength(2);
    expect(((fetchMock.mock.calls[3]![1] as RequestInit).headers as Record<string, string>).Authorization).toBe('Bearer TOKEN-B');
  });
  it('un 401 de Graph renueva el token UNA vez y reintenta la misma llamada', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({ access_token: 'TOKEN-B', expires_in: 3600 })).mockResolvedValueOnce(json({ value: [item('1', 'a.pdf')] }));
    expect(await (await crearAdaptador(fila())).listarPdfs()).toHaveLength(1);
  });
  it('Entra rechaza el cliente (400/401) → credenciales_invalidas, sin eco del cuerpo ni del secreto', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'invalid_client', error_description: `AADSTS7000215 ${SECRETO_GLOBAL}` }, 401));
    const e = await (await crearAdaptador(fila())).listarPdfs().catch((x) => x);
    expect(e.codigo).toBe('credenciales_invalidas');
    expect(JSON.stringify({ m: e.message, c: e.codigo })).not.toContain(SECRETO_GLOBAL);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('identidad', () => {
  it('identidad_flito sin ONEDRIVE_* → DriveSecretariasNoConfiguradoError (503) y sin llamar a la red', async () => {
    env.ONEDRIVE_CLIENT_SECRET = undefined;
    await expect(crearAdaptador(fila())).rejects.toBeInstanceOf(DriveSecretariasNoConfiguradoError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('credenciales_propias: pide el token al tenant de la secretaría con SU client_id/secret (no las globales)', async () => {
    const blob = cifrarCredenciales(JSON.stringify({ tenant_id: 'tenant-secretaria', client_id: 'client-sec', client_secret: SECRETO_PROPIO }), ID, 'onedrive');
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ value: [] }));
    await (await crearAdaptador(fila({ modoAcceso: 'credenciales_propias', credencialesCifradas: blob }))).listarPdfs();
    expect(String(fetchMock.mock.calls[0]![0])).toBe('https://login.microsoftonline.com/tenant-secretaria/oauth2/v2.0/token');
    const cuerpo = String((fetchMock.mock.calls[0]![1] as RequestInit).body);
    expect(cuerpo).toContain('client_id=client-sec');
    expect(cuerpo).toContain(SECRETO_PROPIO);
    expect(cuerpo).not.toContain(SECRETO_GLOBAL);
  });
  it('credenciales propias incompletas o con un tenant que no es un nombre válido → credenciales_invalidas', async () => {
    for (const malo of [{ tenant_id: 't', client_id: 'c' }, { tenant_id: '../x', client_id: 'c', client_secret: 's' }]) {
      const blob = cifrarCredenciales(JSON.stringify(malo), ID, 'onedrive');
      const e = await crearAdaptador(fila({ modoAcceso: 'credenciales_propias', credencialesCifradas: blob })).catch((x) => x);
      expect([e.name, e.codigo]).toEqual(['DriveAccesoDenegadoError', 'credenciales_invalidas']);
    }
  });
});

const RAIZ = '/drives/DRIVE1/root:/Raiz';
const enSub = (extra: Record<string, unknown> = {}) => ({ parentReference: { id: 'SUB', driveId: 'DRIVE1', path: `${RAIZ}/2026` }, ...extra });

describe('listarHijos (D14)', () => {
  it('raíz: separa subcarpetas y PDF, descarta `remoteItem` (archivo o carpeta) y aprende la ruta de la raíz sin llamada extra', async () => {
    const padre = { parentReference: { id: 'CARPETA1', driveId: 'DRIVE1', path: RAIZ } };
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ value: [
      item('1', 'a.pdf', padre), item('C1', '2026', { ...padre, folder: {}, file: undefined }),
      item('R1', 'atajo', { ...padre, folder: {}, file: undefined, remoteItem: { id: 'X' } }), item('R2', 'compartido.pdf', { ...padre, remoteItem: { id: 'Y' } }),
    ] }));
    const a = await crearAdaptador(fila());
    const r = await a.listarHijos('CARPETA1', { maxElementos: 2000 });
    expect(r.pdfs.map((x) => x.fileId)).toEqual(['1']);
    expect(r.carpetas.map((x) => x.carpetaId)).toEqual(['C1']);
    expect(r).toMatchObject({ truncado: false, paginas: 1, fueraDeRaiz: false });
    expect(a.rutaRaizConocida()).toBe(RAIZ);
    expect(urls()[1]).toContain('remoteItem');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('subcarpeta dentro de la raíz (ruta del registro): sin llamada extra', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ value: [item('1', 'a.pdf', enSub())] }));
    const r = await (await crearAdaptador(fila(), { rutaRaiz: RAIZ })).listarHijos('SUB', { maxElementos: 2000 });
    expect(r.fueraDeRaiz).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('carpeta HERMANA (`/Raiz2`): refresca la ruta de la raíz UNA vez y queda fuera de la raíz', async () => {
    fetchMock.mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ value: [item('1', 'a.pdf', { parentReference: { id: 'SUB', driveId: 'DRIVE1', path: '/drives/DRIVE1/root:/Raiz2' } })] }))
      .mockResolvedValueOnce(json({ id: 'CARPETA1', name: 'Raiz', parentReference: { path: '/drives/DRIVE1/root:' } }));
    const r = await (await crearAdaptador(fila(), { rutaRaiz: RAIZ })).listarHijos('SUB', { maxElementos: 2000 });
    expect(r.fueraDeRaiz).toBe(true);
    expect(urls().filter((u) => u.includes('/items/CARPETA1?'))).toHaveLength(1);
  });
  it('raíz renombrada: el refresco único la encuentra dentro y actualiza la ruta conocida', async () => {
    fetchMock.mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ value: [item('1', 'a.pdf', { parentReference: { id: 'SUB', driveId: 'DRIVE1', path: '/drives/DRIVE1/root:/Nuevo%20nombre/2026' } })] }))
      .mockResolvedValueOnce(json({ id: 'CARPETA1', name: 'Nuevo nombre', parentReference: { path: '/drives/DRIVE1/root:' } }));
    const a = await crearAdaptador(fila(), { rutaRaiz: RAIZ });
    expect((await a.listarHijos('SUB', { maxElementos: 2000 })).fueraDeRaiz).toBe(false);
    // La ruta se guarda CRUDA (el nombre codificado como el `path` de Graph); se compara por segmentos decodificados.
    expect(a.rutaRaizConocida()).toBe('/drives/DRIVE1/root:/Nuevo%20nombre');
  });
  it('carpeta HERMANA con barra codificada (`Raiz%2Fx`): un solo segmento «Raiz/x» ≠ «Raiz» → fuera de la raíz', async () => {
    fetchMock.mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ value: [item('1', 'a.pdf', { parentReference: { id: 'SUB', driveId: 'DRIVE1', path: '/drives/DRIVE1/root:/Raiz%2Fx' } })] }))
      .mockResolvedValueOnce(json({ id: 'CARPETA1', name: 'Raiz', parentReference: { path: '/drives/DRIVE1/root:' } }));
    const r = await (await crearAdaptador(fila(), { rutaRaiz: RAIZ })).listarHijos('SUB', { maxElementos: 2000 });
    expect(r.fueraDeRaiz).toBe(true);
    expect(urls().filter((u) => u.includes('/items/CARPETA1?'))).toHaveLength(1);
  });
  it('subcarpeta legítima con espacios y tildes codificados (raíz guardada sin codificar): dentro, sin llamada extra', async () => {
    const hijo = { parentReference: { id: 'SUB', driveId: 'DRIVE1', path: '/drives/DRIVE1/root:/Secretar%C3%ADa%20Tr%C3%A1nsito/2026%20Diciembre' } };
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ value: [item('1', 'a.pdf', hijo)] }));
    const r = await (await crearAdaptador(fila(), { rutaRaiz: '/drives/DRIVE1/root:/Secretaría Tránsito' })).listarHijos('SUB', { maxElementos: 2000 });
    expect(r.fueraDeRaiz).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('segmento mal codificado (`%E0%A4%A`) en la ruta de la subcarpeta → fuera de la raíz (falla cerrada)', async () => {
    fetchMock.mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ value: [item('1', 'a.pdf', { parentReference: { id: 'SUB', driveId: 'DRIVE1', path: `${RAIZ}/%E0%A4%A` } })] }))
      .mockResolvedValueOnce(json({ id: 'CARPETA1', name: 'Raiz', parentReference: { path: '/drives/DRIVE1/root:' } }));
    expect((await (await crearAdaptador(fila(), { rutaRaiz: RAIZ })).listarHijos('SUB', { maxElementos: 2000 })).fueraDeRaiz).toBe(true);
  });
  it('subcarpeta vacía: la ruta sale de UN `GET item` de la carpeta', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ value: [] }))
      .mockResolvedValueOnce(json({ id: 'SUB', name: '2026', parentReference: { path: RAIZ } }));
    const r = await (await crearAdaptador(fila(), { rutaRaiz: RAIZ })).listarHijos('SUB', { maxElementos: 2000 });
    expect(r.fueraDeRaiz).toBe(false);
    expect(urls()[2]).toContain('/items/SUB?');
  });
  it('tope de elementos: 10 páginas de 200 para 2000 y `truncado` si quedan más', async () => {
    fetchMock.mockResolvedValueOnce(token());
    for (let i = 0; i < 10; i++) {
      fetchMock.mockResolvedValueOnce(json({ value: [item(`f${i}`, `${i}.pdf`)], '@odata.nextLink': `https://graph.microsoft.com/v1.0/x?p=${i}` }));
    }
    const r = await (await crearAdaptador(fila())).listarHijos('CARPETA1', { maxElementos: 2000 });
    expect(r).toMatchObject({ truncado: true, paginas: 10 });
  });
});

describe('rutaDentroDeRaiz (segmentos decodificados uno a uno)', () => {
  it.each([
    ['la propia raíz', RAIZ, true],
    ['subcarpeta', `${RAIZ}/2026/Dic`, true],
    ['subcarpeta con espacios y tildes codificados', `${RAIZ}/Tr%C3%A1mites%20SOAT`, true],
    ['barra final en la raíz', `${RAIZ}/2026`, true],
    ['hermana `/Raiz2`', '/drives/DRIVE1/root:/Raiz2', false],
    ['hermana con barra codificada `Raiz%2Fx`', '/drives/DRIVE1/root:/Raiz%2Fx', false],
    ['hermana con barra codificada en minúscula `Raiz%2fx`', '/drives/DRIVE1/root:/Raiz%2fx/y', false],
    ['el padre de la raíz', '/drives/DRIVE1/root:', false],
    ['otro drive', '/drives/DRIVE2/root:/Raiz/2026', false],
    ['segmento mal codificado', `${RAIZ}/100%`, false],
    ['vacía', '', false],
  ])('%s → %s', (_n, ruta, esperado) => {
    expect(rutaDentroDeRaiz(ruta, _n === 'barra final en la raíz' ? `${RAIZ}/` : RAIZ)).toBe(esperado);
  });
  it('raíz mal codificada → nada está dentro; la raíz codificada y la cruda comparan igual', () => {
    expect(rutaDentroDeRaiz(`${RAIZ}/x`, '/drives/DRIVE1/root:/Ra%iz')).toBe(false);
    expect(rutaDentroDeRaiz('/drives/DRIVE1/root:/Mi%20Carpeta/x', '/drives/DRIVE1/root:/Mi Carpeta')).toBe(true);
  });
  it('segmentosDeRuta: parte ANTES de decodificar; `null` si un segmento no decodifica', () => {
    expect(segmentosDeRuta('/a/Raiz%2Fx/')).toEqual(['', 'a', 'Raiz/x']);
    expect(segmentosDeRuta('/a/%ZZ')).toBeNull();
  });
});

describe('metaArchivo / descargar (guarda por carpeta)', () => {
  it('raíz: verifica que cuelga de la carpeta y baja por /content', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(item('F1', 'a.pdf')))
      .mockResolvedValueOnce(new Response(Buffer.from('%PDF-1.7 contenido'), { status: 200 }));
    const d = await (await crearAdaptador(fila())).descargar('F1', 'CARPETA1');
    expect(d.nombre).toBe('a.pdf');
    expect(d.buffer.toString()).toBe('%PDF-1.7 contenido');
    expect(d.meta).toMatchObject({ fileId: 'F1', modificadoPor: 'Ana' });
    expect(urls()[2]).toContain('/drives/DRIVE1/items/F1/content');
  });
  it('subcarpeta dentro de la raíz: se baja', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(item('F1', 'a.pdf', enSub())))
      .mockResolvedValueOnce(new Response(Buffer.from('%PDF-1'), { status: 200 }));
    expect((await (await crearAdaptador(fila(), { rutaRaiz: RAIZ })).descargar('F1', 'SUB')).nombre).toBe('a.pdf');
  });
  it.each([
    ['otra carpeta', item('F2', 'x.pdf', { parentReference: { id: 'OTRA', driveId: 'DRIVE1' } }), 'CARPETA1'],
    ['una carpeta', item('F3', 'sub', { file: undefined, folder: {} }), 'CARPETA1'],
    ['otro drive', item('F4', 'x.pdf', { parentReference: { id: 'CARPETA1', driveId: 'DRIVE2' } }), 'CARPETA1'],
    ['un elemento remoto', item('F5', 'x.pdf', { remoteItem: { id: 'R' } }), 'CARPETA1'],
  ])('%s → carpeta_no_encontrada sin descargar', async (_n, meta, carpeta) => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(meta));
    expect((await (await crearAdaptador(fila())).descargar('F', carpeta).catch((x) => x)).codigo).toBe('carpeta_no_encontrada');
    expect(urls().some((x) => x.endsWith('/content'))).toBe(false);
  });
  it('subcarpeta cuya ruta es la hermana `/Raiz2` → carpeta_no_encontrada (tras un refresco)', async () => {
    fetchMock.mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json(item('F1', 'a.pdf', { parentReference: { id: 'SUB', driveId: 'DRIVE1', path: '/drives/DRIVE1/root:/Raiz2' } })))
      .mockResolvedValueOnce(json({ id: 'CARPETA1', name: 'Raiz', parentReference: { path: '/drives/DRIVE1/root:' } }));
    const e = await (await crearAdaptador(fila(), { rutaRaiz: RAIZ })).metaArchivo('F1', 'SUB').catch((x) => x);
    expect([e.name, e.codigo]).toEqual(['DriveAccesoDenegadoError', 'carpeta_no_encontrada']);
  });
  it('por encima del tope → DriveArchivoDemasiadoGrandeError antes de descargar', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(item('F4', 'g.pdf', { size: MAX_BYTES_PDF + 1 })));
    await expect((await crearAdaptador(fila())).descargar('F4', 'CARPETA1')).rejects.toBeInstanceOf(DriveArchivoDemasiadoGrandeError);
  });
});

describe('errores de Graph: código corto, nunca su cuerpo', () => {
  it.each([[403, 'acceso_denegado'], [404, 'carpeta_no_encontrada'], [400, 'solicitud_invalida']])('HTTP %i → %s (sin reintento)', async (status, codigo) => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ error: { message: 'detalle interno SECRETO' } }, status));
    const e = await (await crearAdaptador(fila())).listarPdfs().catch((x) => x);
    expect(e.codigo).toBe(codigo);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(e.message).not.toContain('SECRETO');
  });
  it('429/503 se reintenta UNA vez; si se recupera, ok', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({}, 429)).mockResolvedValueOnce(json({ value: [item('1', 'a.pdf')] }));
    expect(await (await crearAdaptador(fila())).listarPdfs()).toHaveLength(1);
  });
  it('503 persistente: 2 intentos y proveedor_no_disponible', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValue(json({}, 503));
    const e = await (await crearAdaptador(fila())).listarPdfs().catch((x) => x);
    expect(e.codigo).toBe('proveedor_no_disponible');
    expect(fetchMock).toHaveBeenCalledTimes(3); // 1 token + 2 intentos
  });
  it('caída de red → proveedor_no_disponible, sin el mensaje de la excepción', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockRejectedValue(new Error('getaddrinfo ENOTFOUND graph.microsoft.com SECRETO'));
    const e = await (await crearAdaptador(fila())).listarPdfs().catch((x) => x);
    expect(e.codigo).toBe('proveedor_no_disponible');
    expect(e.message).not.toContain('SECRETO');
  });
});

describe('probar', () => {
  it('ok y falla traducida (sin lanzar)', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ value: [item('1', 'a.pdf')] }));
    const a = await crearAdaptador(fila());
    expect(await a.probar()).toEqual({ ok: true, archivosPdf: 1, muestra: ['a.pdf'], errorCodigo: null });
    fetchMock.mockResolvedValueOnce(json({}, 403));
    expect(await a.probar()).toEqual({ ok: false, archivosPdf: 0, muestra: [], errorCodigo: 'acceso_denegado' });
  });
});

describe('resolver enlace', () => {
  const URL_SP = 'https://flit.sharepoint.com/:f:/s/secretaria/Eabc?e=xyz';
  const URL_ALL = 'https://flit.sharepoint.com/sites/Secretaria/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FSecretaria%2FShared%20Documents%2FSoportes%2F2024';
  const CRED_PROPIAS = { tenantId: 'tenant-sec', clientId: 'client-sec', clientSecret: SECRETO_PROPIO };

  it('tokenDeEnlace: `u!` + base64url sin relleno', () => {
    const t = tokenDeEnlace(URL_SP);
    expect(t.startsWith('u!')).toBe(true);
    expect(t).not.toMatch(/[+/=]/);
    expect(Buffer.from(t.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()).toBe(URL_SP);
  });

  it('normalizarUrlOnedriveParaResolver: compartir → shares; AllItems?id= → ruta site+biblioteca', () => {
    expect(normalizarUrlOnedriveParaResolver(URL_SP)).toEqual({ tipo: 'shares', url: URL_SP });
    expect(normalizarUrlOnedriveParaResolver(URL_ALL)).toEqual({
      tipo: 'ruta', hostname: 'flit.sharepoint.com', sitePath: 'sites/Secretaria', pathRelativo: 'Soportes/2024',
    });
    const es = 'https://flit.sharepoint.com/teams/Ops/Documentos%20compartidos/Forms/AllItems.aspx?id=%2Fteams%2FOps%2FDocumentos%20compartidos%2FCarpeta';
    expect(normalizarUrlOnedriveParaResolver(es)).toEqual({
      tipo: 'ruta', hostname: 'flit.sharepoint.com', sitePath: 'teams/Ops', pathRelativo: 'Carpeta',
    });
    const raiz = 'https://flit.sharepoint.com/sites/X/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FX%2FShared%20Documents';
    expect(normalizarUrlOnedriveParaResolver(raiz)).toEqual({
      tipo: 'ruta', hostname: 'flit.sharepoint.com', sitePath: 'sites/X', pathRelativo: '',
    });
    expect(() => normalizarUrlOnedriveParaResolver('https://flit.sharepoint.com/sites/X/Forms/AllItems.aspx'))
      .toThrow(DriveDatosInvalidosError);
  });

  it('carpeta → site/drive/item; llama a /shares/{token}/driveItem', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({
      id: '01ITEM', name: 'Soportes', webUrl: URL_SP, folder: { childCount: 3 }, parentReference: { driveId: 'b!DRIVE', siteId: 'host,sid,wid' },
    }));
    const r = await resolverEnlaceOnedrive(URL_SP, credencialesGlobalesOnedrive());
    expect(r).toEqual({ siteId: 'host,sid,wid', driveId: 'b!DRIVE', itemId: '01ITEM', nombre: 'Soportes', webUrl: URL_SP });
    expect(urls()[1]).toContain(`/shares/${tokenDeEnlace(URL_SP)}/driveItem`);
  });

  it('AllItems.aspx?id= → Graph /sites/{host}:/{site}:/drive/root:/{path}; credenciales propias en Entra', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({
      id: '01ALL', name: '2024', webUrl: 'https://flit.sharepoint.com/sites/Secretaria/Shared%20Documents/Soportes/2024',
      folder: { childCount: 1 }, parentReference: { driveId: 'b!ALL', siteId: 'flit.sharepoint.com,sid,wid' },
    }));
    const r = await resolverEnlaceOnedrive(URL_ALL, CRED_PROPIAS);
    expect(r).toMatchObject({ driveId: 'b!ALL', itemId: '01ALL', nombre: '2024' });
    expect(String(fetchMock.mock.calls[0]![0])).toBe('https://login.microsoftonline.com/tenant-sec/oauth2/v2.0/token');
    expect(String((fetchMock.mock.calls[0]![1] as RequestInit).body)).toContain('client_id=client-sec');
    expect(String((fetchMock.mock.calls[0]![1] as RequestInit).body)).toContain(encodeURIComponent(SECRETO_PROPIO));
    expect(urls()[1]).toContain('/sites/flit.sharepoint.com:/sites/Secretaria:/drive/root:/Soportes/2024');
    expect(urls()[1]).not.toContain('/shares/');
    const graph = fetchMock.mock.calls.filter((c) => String(c[0]).includes('graph.microsoft.com'));
    expect(graph.every((c) => !String((c[1] as RequestInit).body ?? '').includes(SECRETO_PROPIO))).toBe(true);
  });

  it('un archivo (no carpeta) → 400 con el campo `url`; una respuesta sin drive → respuesta_invalida', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ id: 'X', name: 'a.pdf', file: {}, parentReference: { driveId: 'D' } }));
    const e = await resolverEnlaceOnedrive(URL_SP, credencialesGlobalesOnedrive()).catch((x) => x);
    expect(e).toBeInstanceOf(DriveDatosInvalidosError);
    expect(e.campos[0].campo).toBe('url');
    fetchMock.mockResolvedValueOnce(json({ id: 'X', name: 'c', folder: {} }));
    expect((await resolverEnlaceOnedrive(URL_SP, credencialesGlobalesOnedrive()).catch((x) => x)).codigo).toBe('respuesta_invalida');
  });
  it('403 de Graph (la app no ve el enlace) → acceso_denegado', async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({}, 403));
    expect((await resolverEnlaceOnedrive(URL_SP, credencialesGlobalesOnedrive()).catch((x) => x)).codigo).toBe('acceso_denegado');
  });
});
