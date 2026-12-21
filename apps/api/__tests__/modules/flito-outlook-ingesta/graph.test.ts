// Épica #15147 (ADR-0066, PR 2) — el cliente de Graph/Entra: refresco con rotación, lectura paginada, adjuntos PDF y clasificación de
// errores. `fetch` va mockeado (nunca red real); la configuración de OAuth, también.
//
// Mutantes nombrados (cada uno tiene su `it`):
//   · G-M1 aceptar un itemAttachment/imagen como PDF            → «esAdjuntoPdfCandidato: matriz».
//   · G-M2 seguir un nextLink hacia otro host                    → «un nextLink fuera de graph.microsoft.com no se sigue».
//   · G-M3 tratar invalid_grant como transitorio                 → «invalid_grant → AUTH_REVOCADA».
//   · G-M4 pausar por 429/5xx                                    → «429 y 5xx → TRANSITORIO».
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.oauth.js', () => ({
  configOutlook: () => ({ clientId: 'cid', clientSecret: 'sec-super-secreto', tenantId: 'tenant-1', redirectUri: 'https://api.test/cb' }),
}));

const G = await import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.graph.js');

const json = (cuerpo: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json', ...headers } });

const fetchMock = vi.fn();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); });

const urlDe = (i: number): string => String(fetchMock.mock.calls[i]![0]);
const initDe = (i: number): RequestInit => fetchMock.mock.calls[i]![1] as RequestInit;
const falla = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as InstanceType<typeof G.GraphIngestaError>);

describe('refrescarTokens', () => {
  it('pide grant_type=refresh_token al host fijo de Entra con el mismo cliente y tenant, y devuelve el access token', async () => {
    fetchMock.mockResolvedValueOnce(json({ access_token: 'AT-1', refresh_token: 'RT-1' }));
    const r = await G.refrescarTokens('RT-1');
    expect(r).toEqual({ accessToken: 'AT-1', refreshTokenNuevo: null });
    expect(urlDe(0)).toBe('https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token');
    const cuerpo = new URLSearchParams(String(initDe(0).body));
    expect(Object.fromEntries(cuerpo)).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'RT-1', client_id: 'cid', client_secret: 'sec-super-secreto' });
  });

  it('rotación: un refresh token distinto se entrega para re-cifrarlo', async () => {
    fetchMock.mockResolvedValueOnce(json({ access_token: 'AT-2', refresh_token: 'RT-NUEVO' }));
    expect(await G.refrescarTokens('RT-VIEJO')).toEqual({ accessToken: 'AT-2', refreshTokenNuevo: 'RT-NUEVO' });
  });

  it('G-M3 · invalid_grant → AUTH_REVOCADA con el código corto, sin el cuerpo de Entra', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'invalid_grant', error_description: 'AADSTS70008: token de ana@empresa.com vencido' }, 400));
    const e = await falla(G.refrescarTokens('RT'));
    expect(e).toMatchObject({ clase: 'AUTH_REVOCADA', codigo: 'invalid_grant' });
    expect(`${e!.message}${e!.codigo}`).not.toMatch(/AADSTS|ana@empresa|RT/);
  });

  it('invalid_client (secreto vencido: del ambiente) NO pausa a nadie: TRANSITORIO', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'invalid_client' }, 401));
    expect(await falla(G.refrescarTokens('RT'))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'invalid_client' });
  });

  it('G-M4 · 429 (sin Retry-After usable) y 5xx → TRANSITORIO con el status', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 503));
    expect(await falla(G.refrescarTokens('RT'))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'http_503' });
    fetchMock.mockResolvedValueOnce(json({}, 429, { 'retry-after': '120' }));
    expect(await falla(G.refrescarTokens('RT'))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'http_429', retryAfterMs: 60_000 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('429 con Retry-After pequeño: espera y reintenta UNA vez', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 429, { 'retry-after': '0' })).mockResolvedValueOnce(json({ access_token: 'AT' }));
    expect((await G.refrescarTokens('RT')).accessToken).toBe('AT');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(json({}, 429, { 'retry-after': '0' }));
    expect(await falla(G.refrescarTokens('RT'))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'http_429' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('red caída y timeout → TRANSITORIO', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await falla(G.refrescarTokens('RT'))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'red' });
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('t'), { name: 'TimeoutError' }));
    expect(await falla(G.refrescarTokens('RT'))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'timeout' });
  });

  it('respuesta 200 sin access_token → TRANSITORIO', async () => {
    fetchMock.mockResolvedValueOnce(json({ refresh_token: 'x' }));
    expect(await falla(G.refrescarTokens('RT'))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'sin_access_token' });
  });
});

describe('listarMensajes', () => {
  const msg = (id: string, t: string, de = 'Ana@Empresa.com') => ({
    id, subject: `Asunto ${id}`, receivedDateTime: t, hasAttachments: true, from: { emailAddress: { address: de } },
  });

  it('pide la Inbox con $select mínimo, filtro por fecha y orden ascendente; normaliza el remitente a minúsculas', async () => {
    fetchMock.mockResolvedValueOnce(json({ value: [msg('m1', '2026-12-01T10:00:00Z')] }));
    const r = await G.listarMensajes('AT', new Date('2026-12-01T09:58:00Z'));
    expect(r.truncado).toBe(false);
    expect(r.mensajes).toEqual([{ id: 'm1', remitente: 'ana@empresa.com', asunto: 'Asunto m1', recibidoEn: '2026-12-01T10:00:00Z', tieneAdjuntos: true }]);
    const u = new URL(urlDe(0));
    expect(u.origin + u.pathname).toBe('https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages');
    expect(u.searchParams.get('$select')).toBe('id,subject,from,receivedDateTime,hasAttachments');
    expect(u.searchParams.get('$filter')).toBe('receivedDateTime ge 2026-12-01T09:58:00.000Z');
    expect(u.searchParams.get('$orderby')).toBe('receivedDateTime asc');
    expect((initDe(0).headers as Record<string, string>).Authorization).toBe('Bearer AT');
  });

  it('sigue @odata.nextLink y respeta el tope de páginas (truncado)', async () => {
    for (let i = 0; i < G.MAX_PAGINAS_POR_TICK + 2; i++) {
      fetchMock.mockResolvedValueOnce(json({ value: [msg(`m${i}`, `2026-12-01T10:0${i}:00Z`)], '@odata.nextLink': `https://graph.microsoft.com/v1.0/p${i + 1}` }));
    }
    const r = await G.listarMensajes('AT', new Date(0));
    expect(fetchMock).toHaveBeenCalledTimes(G.MAX_PAGINAS_POR_TICK);
    expect(r.mensajes).toHaveLength(G.MAX_PAGINAS_POR_TICK);
    expect(r.truncado).toBe(true);
  });

  it('el tope de mensajes corta la lista y la marca truncada solo si quedaban más páginas', async () => {
    const pagina = (n: number, sig: boolean) => ({
      value: Array.from({ length: 50 }, (_, i) => msg(`p${n}-${i}`, '2026-12-01T10:00:00Z')),
      ...(sig ? { '@odata.nextLink': `https://graph.microsoft.com/v1.0/p${n + 1}` } : {}),
    });
    fetchMock.mockResolvedValueOnce(json(pagina(0, true))).mockResolvedValueOnce(json(pagina(1, true)))
      .mockResolvedValueOnce(json(pagina(2, true))).mockResolvedValueOnce(json(pagina(3, false)));
    const r = await G.listarMensajes('AT', new Date(0));
    expect(r.mensajes).toHaveLength(G.MAX_MENSAJES_POR_TICK);
    expect(r.truncado).toBe(false);
  });

  it('G-M2 · un nextLink fuera de graph.microsoft.com (o http) no se sigue: error TRANSITORIO y el token no sale', async () => {
    fetchMock.mockResolvedValueOnce(json({ value: [], '@odata.nextLink': 'https://evil.example.com/steal' }));
    expect(await falla(G.listarMensajes('AT', new Date(0)))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'url_no_graph' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(G.esUrlDeGraph('http://graph.microsoft.com/v1.0/x')).toBe(false);
    expect(G.esUrlDeGraph('https://graph.microsoft.com.evil.com/x')).toBe(false);
    expect(G.esUrlDeGraph('https://u:p@graph.microsoft.com/x')).toBe(false);
    expect(G.esUrlDeGraph('https://graph.microsoft.com/v1.0/me')).toBe(true);
  });

  it('401 → AUTH_REVOCADA; 403 → AUTH_REVOCADA (acceso_denegado); 429 y 5xx → TRANSITORIO', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { message: 'cuerpo con asunto secreto' } }, 401));
    const e401 = await falla(G.listarMensajes('AT', new Date(0)));
    expect(e401).toMatchObject({ clase: 'AUTH_REVOCADA', codigo: 'auth_revocada' });
    expect(e401!.message).not.toMatch(/secreto/);
    fetchMock.mockResolvedValueOnce(json({}, 403));
    expect(await falla(G.listarMensajes('AT', new Date(0)))).toMatchObject({ clase: 'AUTH_REVOCADA', codigo: 'acceso_denegado' });
    fetchMock.mockResolvedValueOnce(json({}, 500));
    expect(await falla(G.listarMensajes('AT', new Date(0)))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'http_500' });
    fetchMock.mockResolvedValueOnce(json({}, 429, { 'retry-after': '90' }));
    expect(await falla(G.listarMensajes('AT', new Date(0)))).toMatchObject({ clase: 'TRANSITORIO', codigo: 'http_429', retryAfterMs: 60_000 });
  });

  it('descarta mensajes sin id o con fecha inválida', async () => {
    fetchMock.mockResolvedValueOnce(json({ value: [{ subject: 'x' }, { id: 'a', receivedDateTime: 'no-fecha' }, msg('ok', '2026-12-01T10:00:00Z')] }));
    expect((await G.listarMensajes('AT', new Date(0))).mensajes.map((m) => m.id)).toEqual(['ok']);
  });
});

describe('adjuntos', () => {
  const base = { id: 'a1', nombre: 'Factura.PDF', contentType: 'application/pdf', size: 1000, tipo: '#microsoft.graph.fileAttachment' };

  it('G-M1 · esAdjuntoPdfCandidato: solo fileAttachment .pdf (pdf/octet-stream) dentro del tope', () => {
    expect(G.esAdjuntoPdfCandidato(base)).toBe(true);
    expect(G.esAdjuntoPdfCandidato({ ...base, contentType: 'application/octet-stream' })).toBe(true);
    expect(G.esAdjuntoPdfCandidato({ ...base, nombre: 'foto.jpg', contentType: 'image/jpeg' })).toBe(false);
    expect(G.esAdjuntoPdfCandidato({ ...base, contentType: 'image/png' })).toBe(false);
    expect(G.esAdjuntoPdfCandidato({ ...base, nombre: 'doc.docx' })).toBe(false);
    expect(G.esAdjuntoPdfCandidato({ ...base, tipo: '#microsoft.graph.itemAttachment' })).toBe(false);
    expect(G.esAdjuntoPdfCandidato({ ...base, tipo: '#microsoft.graph.referenceAttachment' })).toBe(false);
    expect(G.esAdjuntoPdfCandidato({ ...base, size: G.MAX_BYTES_ADJUNTO + 1 })).toBe(false);
    expect(G.esAdjuntoPdfCandidato({ ...base, size: G.MAX_BYTES_ADJUNTO })).toBe(true);
    expect(G.esAdjuntoPdfCandidato({ ...base, size: 0 })).toBe(false);
  });

  it('esPdfValido: cabecera real %PDF- y tope de 15 MiB', () => {
    expect(G.esPdfValido(Buffer.from('%PDF-1.7\nx'))).toBe(true);
    expect(G.esPdfValido(Buffer.from('<html>%PDF-</html>'))).toBe(false);
    expect(G.esPdfValido(Buffer.from('%PDF'))).toBe(false);
    expect(G.esPdfValido(Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(G.MAX_BYTES_ADJUNTO)]))).toBe(false);
  });

  it('listarAdjuntos: metadatos sin bytes ($select), ids codificados en la URL', async () => {
    fetchMock.mockResolvedValueOnce(json({ value: [{ id: 'x1', name: 'a.pdf', contentType: 'Application/PDF', size: 10, '@odata.type': '#microsoft.graph.fileAttachment' }, { name: 'sin-id' }] }));
    const r = await G.listarAdjuntos('AT', 'AAMk/ab=');
    expect(r).toEqual([{ id: 'x1', nombre: 'a.pdf', contentType: 'application/pdf', size: 10, tipo: '#microsoft.graph.fileAttachment' }]);
    expect(urlDe(0)).toContain('/me/messages/AAMk%2Fab%3D/attachments?');
    expect(new URL(urlDe(0)).searchParams.get('$select')).toBe('id,name,contentType,size');
  });

  it('descargarAdjunto decodifica contentBytes (base64); sin contentBytes → null; base64 desmesurado → null', async () => {
    fetchMock.mockResolvedValueOnce(json({ contentBytes: Buffer.from('%PDF-1.4 hola').toString('base64') }));
    expect((await G.descargarAdjunto('AT', 'm', 'a'))!.toString()).toBe('%PDF-1.4 hola');
    fetchMock.mockResolvedValueOnce(json({ '@odata.type': '#microsoft.graph.itemAttachment' }));
    expect(await G.descargarAdjunto('AT', 'm', 'a')).toBeNull();
    fetchMock.mockResolvedValueOnce(json({ contentBytes: 'A'.repeat(Math.ceil(G.MAX_BYTES_ADJUNTO * 4 / 3) + 100) }));
    expect(await G.descargarAdjunto('AT', 'm', 'a')).toBeNull();
  });
});
