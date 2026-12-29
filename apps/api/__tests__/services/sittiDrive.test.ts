// Conector SITTI (Épica #15156) — fetch mockeado; nunca llama a SharePoint real ni lee secretos.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

vi.mock('../../src/config/env.js', () => ({
  env: {
    SITTI_BASE_SITE_URL: 'https://sitticol-my.sharepoint.com/personal/demo_sitti_com_co',
    SITTI_DRIVE_ID: 'drive-test',
    SITTI_FLIT_FOLDER_ITEM_ID: 'folder-flit',
    SITTI_STORAGE_STATE_PATH: '', // se fija en beforeEach
    SITTI_MESES_LISTADO: 2,
  },
}));

const {
  buildCookieHeader,
  validateSameOriginUrl,
  validatePdfBytes,
  listSittiPdfs,
  downloadSittiPdf,
  SessionExpiredError,
  SittiNoAccessError,
  InvalidPdfDownloadError,
} = await import('../../src/services/sittiDrive.js');
const { env } = await import('../../src/config/env.js');

describe('sittiDrive — utilidades puras', () => {
  it('validateSameOriginUrl acepta mismo host https', () => {
    const base = 'https://sitticol-my.sharepoint.com/personal/x';
    expect(validateSameOriginUrl(
      'https://sitticol-my.sharepoint.com/_api/v2.0/drives/d/items/i/children?$skiptoken=1',
      base,
    )).toContain('skiptoken');
  });

  it('validateSameOriginUrl rechaza otro host', () => {
    expect(() => validateSameOriginUrl(
      'https://evil.example/_api/v2.0/children',
      'https://sitticol-my.sharepoint.com/personal/x',
    )).toThrow(/origen no confiable/);
  });

  it('validatePdfBytes exige magic %PDF', () => {
    expect(() => validatePdfBytes(Buffer.from('not-a-pdf'), 'x.pdf')).toThrow(InvalidPdfDownloadError);
    expect(() => validatePdfBytes(Buffer.from('%PDF-1.4\n…'))).not.toThrow();
  });

  it('buildCookieHeader exige FedAuth/rtFa y no incluye cookies de otro dominio', () => {
    const header = buildCookieHeader({
      cookies: [
        { name: 'FedAuth', value: 'aaa', domain: '.sharepoint.com' },
        { name: 'rtFa', value: 'bbb', domain: 'sitticol-my.sharepoint.com' },
        { name: 'tracking', value: 'zzz', domain: 'evil.example' },
      ],
    }, 'https://sitticol-my.sharepoint.com/personal/x');

    expect(header).toContain('FedAuth=aaa');
    expect(header).toContain('rtFa=bbb');
    expect(header).not.toContain('zzz');
  });

  it('buildCookieHeader sin cookies SP → SessionExpiredError', () => {
    expect(() => buildCookieHeader(
      { cookies: [{ name: 'foo', value: '1', domain: '.sharepoint.com' }] },
      'https://sitticol-my.sharepoint.com/personal/x',
    )).toThrow(SessionExpiredError);
  });

  it('mensajes al cliente no exponen env, paths ni jerga de cookies', () => {
    let sessionMsg = '';
    try {
      buildCookieHeader(
        { cookies: [{ name: 'foo', value: '1', domain: '.sharepoint.com' }] },
        'https://sitticol-my.sharepoint.com/personal/x',
      );
    } catch (e) {
      sessionMsg = e instanceof Error ? e.message : '';
    }
    let pdfMsg = '';
    try {
      validatePdfBytes(Buffer.from('not-a-pdf'), '/secret/path/x.pdf');
    } catch (e) {
      pdfMsg = e instanceof Error ? e.message : '';
    }
    for (const msg of [sessionMsg, pdfMsg]) {
      expect(msg).toMatch(/OneDrive SITTI|operaciones/i);
      expect(msg).not.toMatch(/SITTI_/);
      expect(msg).not.toMatch(/FedAuth|rtFa|storage_state|capture_session/i);
      expect(msg).not.toMatch(/\/secret\//);
    }
  });
});

describe('sittiDrive — listado y descarga (fetch mock)', () => {
  let stateDir: string;
  let statePath: string;

  beforeEach(async () => {
    stateDir = join(tmpdir(), `sitti-test-${Date.now()}`);
    await mkdir(stateDir, { recursive: true });
    statePath = join(stateDir, 'state.json');
    await writeFile(statePath, JSON.stringify({
      cookies: [
        { name: 'FedAuth', value: 'tok', domain: '.sharepoint.com', path: '/' },
        { name: 'rtFa', value: 'tok2', domain: '.sharepoint.com', path: '/' },
      ],
    }));
    (env as { SITTI_STORAGE_STATE_PATH: string }).SITTI_STORAGE_STATE_PATH = statePath;
  });

  afterEach(async () => {
    await rm(stateDir, { recursive: true, force: true });
  });

  it('listSittiPdfs aplana PDFs de carpetas mensuales y ignora no-PDF', async () => {
    const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/items/folder-flit/children')) {
        return jsonResp({
          value: [
            { id: 'm1', name: '2026-12 Diciembre', folder: { childCount: 2 } },
            { id: 'm0', name: '2026-11 Noviembre', folder: { childCount: 1 } },
            { id: 'root-xlsx', name: 'control.xlsx', size: 10 },
          ],
        });
      }
      if (u.includes('/items/m1/children')) {
        return jsonResp({
          value: [
            {
              id: 'pdf-1', name: 'FLIT 17-12-2026.pdf', size: 100,
              lastModifiedDateTime: '2026-12-17T10:00:00Z',
              lastModifiedBy: { user: { displayName: 'Alejandra' } },
            },
            { id: 'note', name: 'readme.txt', size: 1 },
          ],
        });
      }
      if (u.includes('/items/m0/children')) {
        return jsonResp({
          value: [{
            id: 'pdf-2', name: 'FLIT 01-11-2026.pdf', size: 50,
            lastModifiedDateTime: '2026-11-01T08:00:00Z',
          }],
        });
      }
      return jsonResp({ value: [] }, 404);
    });

    const out = await listSittiPdfs({ fetchImpl: fetchImpl as never });

    expect(out.map((f) => f.id)).toEqual(['pdf-1', 'pdf-2']);
    expect(out[0].modificadoPor).toBe('Alejandra');
    expect(out.every((f) => f.name.endsWith('.pdf'))).toBe(true);
    // Sin identificarse como navegador, SharePoint responde 403 (Épica #15156).
    for (const [, init] of fetchImpl.mock.calls) {
      expect((init?.headers as Record<string, string>)['User-Agent']).toMatch(/^Mozilla\/5\.0 /);
    }
  });

  it('listSittiPdfs con 401 → SessionExpiredError', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 401 }));
    await expect(listSittiPdfs({ fetchImpl: fetchImpl as never })).rejects.toThrow(SessionExpiredError);
  });

  it('listSittiPdfs con 403 → SittiNoAccessError (no es sesión caducada)', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 403 }));
    const error = await listSittiPdfs({ fetchImpl: fetchImpl as never }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(SittiNoAccessError);
    expect((error as Error).name).toBe('SittiNoAccessError');
    expect((error as Error).message).toMatch(/no tiene permiso/);
  });

  it('listSittiPdfs redirigido a login → SessionExpiredError', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 302 }));
    await expect(listSittiPdfs({ fetchImpl: fetchImpl as never })).rejects.toThrow(SessionExpiredError);
  });

  it.each([
    ['metadatos', undefined],
    ['contenido', 'x.pdf'],
  ])('downloadSittiPdf con 403 en %s → SittiNoAccessError', async (_fase, name) => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 403 }));
    await expect(downloadSittiPdf('file-1', { fetchImpl: fetchImpl as never, name }))
      .rejects.toThrow(SittiNoAccessError);
  });

  it('metadatos y contenido se piden identificados como navegador', async () => {
    const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => (String(url).includes('/content')
      ? new Response(Buffer.from('%PDF-1.4'), { status: 200 })
      : jsonResp({ name: 'x.pdf' })));
    await downloadSittiPdf('pdf-ua', { fetchImpl: fetchImpl as never });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchImpl.mock.calls) {
      expect((init?.headers as Record<string, string>)['User-Agent']).toMatch(/^Mozilla\/5\.0 /);
    }
  });

  it('downloadSittiPdf valida %PDF y usa content URL', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      const u = String(url);
      if (u.endsWith('/items/pdf-1') && !u.includes('/content')) {
        return jsonResp({ name: 'FLIT 17-12-2026.pdf' });
      }
      if (u.includes('/content')) {
        return new Response(Buffer.from('%PDF-1.4 fake'), { status: 200 });
      }
      return new Response('', { status: 404 });
    });

    const { buffer, name } = await downloadSittiPdf('pdf-1', { fetchImpl: fetchImpl as never });
    expect(name).toBe('FLIT 17-12-2026.pdf');
    expect(buffer.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('downloadSittiPdf con cuerpo no-PDF → InvalidPdfDownloadError', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes('/content')) {
        return new Response(Buffer.from('<html>login</html>'), { status: 200 });
      }
      return jsonResp({ name: 'x.pdf' });
    });
    await expect(downloadSittiPdf('pdf-x', { fetchImpl: fetchImpl as never, name: 'x.pdf' }))
      .rejects.toThrow(InvalidPdfDownloadError);
  });

  it('las tres peticiones conservan Cookie, Accept y redirect junto al User-Agent', async () => {
    const vistos: RequestInit[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      vistos.push(init!);
      if (url.includes('/children')) return jsonResp({ value: [] });
      return url.includes('/content') ? new Response(Buffer.from('%PDF-1.4'), { status: 200 }) : jsonResp({ name: 'x.pdf' });
    });
    await listSittiPdfs({ fetchImpl: fetchImpl as never });
    await downloadSittiPdf('pdf-ua', { fetchImpl: fetchImpl as never });
    const ua = expect.stringMatching(/^Mozilla\/5\.0 /);
    const cookie = expect.stringContaining('FedAuth=tok');
    expect(vistos.map((i) => [i.headers, i.redirect])).toEqual([
      [{ 'User-Agent': ua, Cookie: cookie, Accept: 'application/json' }, 'manual'],
      [{ 'User-Agent': ua, Cookie: cookie, Accept: 'application/json' }, 'manual'],
      [{ 'User-Agent': ua, Cookie: cookie }, 'follow'],
    ]);
  });
});

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
