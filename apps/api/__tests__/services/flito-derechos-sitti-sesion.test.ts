/**
 * Renovación sesión SITTI (Épica #15156) — sidecar mockeado; sin cookies reales ni Chromium.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const envMock = {
  SITTI_LOGIN_URL: undefined as string | undefined,
  SITTI_DRIVE_ID: 'drive-test',
  SITTI_FLIT_FOLDER_ITEM_ID: 'folder-flit',
  SITTI_BASE_SITE_URL: 'https://sitticol-my.sharepoint.com/personal/demo_sitti_com_co',
  SITTI_STORAGE_STATE_PATH: '/data/sitti_storage_state.json',
  SITTI_SESSION_URL: 'http://sitti-session.test:8080',
  SITTI_SESSION_INTERNAL_TOKEN: 'test-internal-token-32chars!!',
  SITTI_SESSION_TICKET_SECRET: 'test-ticket-secret-32chars!!!!!',
};

vi.mock('../../src/config/env.js', () => ({ env: envMock }));

const withLockMock = vi.fn(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
vi.mock('../../src/shared/utils/lock.js', () => ({
  withLock: (...args: unknown[]) => withLockMock(...args as [string, number, () => Promise<unknown>]),
}));

vi.mock('../../src/shared/logger.js', () => ({
  loggerFor: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

const {
  mintTicket,
  verifyTicket,
  iniciarSesion,
  estadoSesion,
  cancelarSesion,
  ticketFromRequest,
  assertTicketForVnc,
  SittiSesionError,
  PUBLIC_MSG,
  _resetSittiSesionStateForTests,
  LOCK_SITTI_SESSION,
} = await import('../../src/modules/flito-derechos/flito-derechos-sitti-sesion.service.js');

beforeEach(() => {
  _resetSittiSesionStateForTests();
  fetchMock.mockReset();
  withLockMock.mockReset();
  withLockMock.mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
  envMock.SITTI_SESSION_URL = 'http://sitti-session.test:8080';
  envMock.SITTI_SESSION_INTERNAL_TOKEN = 'test-internal-token-32chars!!';
  envMock.SITTI_SESSION_TICKET_SECRET = 'test-ticket-secret-32chars!!!!!';
  envMock.SITTI_BASE_SITE_URL = 'https://sitticol-my.sharepoint.com/personal/demo_sitti_com_co';
  envMock.SITTI_STORAGE_STATE_PATH = '/data/sitti_storage_state.json';
  envMock.SITTI_LOGIN_URL = undefined;
});

afterEach(() => {
  _resetSittiSesionStateForTests();
});

function jsonResponse(status: number, body: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  };
}

describe('flito-derechos-sitti-sesion — tickets HMAC', () => {
  it('mint + verify redondo; expira si exp pasó', () => {
    const secret = envMock.SITTI_SESSION_TICKET_SECRET;
    const token = mintTicket(
      { jobId: '11111111-1111-1111-1111-111111111111', sub: 7, exp: Math.floor(Date.now() / 1000) + 60, nonce: 'abc' },
      secret,
    );
    expect(verifyTicket(token, secret)?.sub).toBe(7);
    expect(verifyTicket(token, 'otra-clave-distinta-32ch!!!!')).toBeNull();
    const expired = mintTicket(
      { jobId: '11111111-1111-1111-1111-111111111111', sub: 7, exp: Math.floor(Date.now() / 1000) - 10, nonce: 'x' },
      secret,
    );
    expect(verifyTicket(expired, secret)).toBeNull();
  });
});

describe('flito-derechos-sitti-sesion — iniciar / estado / cancelar', () => {
  it('iniciar → 202 shape + cookie HttpOnly; llama sidecar con Bearer; withLock', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(201, {
      jobId: '22222222-2222-2222-2222-222222222222',
      status: 'starting',
    }));

    const r = await iniciarSesion(42);

    expect(r.jobId).toBe('22222222-2222-2222-2222-222222222222');
    expect(r.status).toBe('starting');
    // La iframe abre el visor directamente y el WebSocket cuelga del prefijo de la cookie.
    expect(r.novncPath).toBe(
      '/api/flito/derechos/drive/sesion/vnc/vnc.html?autoconnect=1&resize=scale&path=api/flito/derechos/drive/sesion/vnc/websockify',
    );
    expect(r.cookieHeader).toMatch(/HttpOnly/);
    expect(r.cookieHeader).toMatch(/SameSite=Strict/);
    expect(r.cookieHeader).not.toMatch(/FedAuth|rtFa|storage_state/i);
    expect(withLockMock).toHaveBeenCalledWith(LOCK_SITTI_SESSION, expect.any(Number), expect.any(Function));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://sitti-session.test:8080/v1/jobs');
    expect((init.headers as Record<string, string>).authorization).toBe(
      `Bearer ${envMock.SITTI_SESSION_INTERNAL_TOKEN}`,
    );
    const body = JSON.parse(String(init.body));
    expect(body.loginUrl).toContain('sharepoint.com');
    expect(body.storageStatePath).toBe('/data/sitti_storage_state.json');
  });

  it('sidecar 409 → SittiSesionBusy sin filtrar paths', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(409, { error: 'busy', code: 'BUSY' }));
    await expect(iniciarSesion(1)).rejects.toMatchObject({
      status: 409,
      message: PUBLIC_MSG.MSG_BUSY,
    });
    expect(PUBLIC_MSG.MSG_BUSY).not.toMatch(/SITTI_|FedAuth|storage_state|\.json/);
  });

  it('sidecar caído → 503 genérico', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(iniciarSesion(1)).rejects.toMatchObject({
      status: 503,
      message: PUBLIC_MSG.MSG_SIDECAR,
    });
    expect(PUBLIC_MSG.MSG_SIDECAR).not.toMatch(/SITTI_|FedAuth|storage_state|8080/);
  });

  it('lock ocupado → 409', async () => {
    withLockMock.mockResolvedValueOnce(null);
    await expect(iniciarSesion(1)).rejects.toMatchObject({ status: 409 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sin config de sidecar → 503 config genérico', async () => {
    envMock.SITTI_SESSION_URL = '';
    await expect(iniciarSesion(1)).rejects.toMatchObject({
      status: 503,
      message: PUBLIC_MSG.MSG_CONFIG,
    });
    expect(PUBLIC_MSG.MSG_CONFIG).not.toMatch(/SITTI_/);
  });

  it('estado idle sin job; tras iniciar refleja awaiting_login del sidecar', async () => {
    expect(await estadoSesion()).toEqual({ status: 'idle' });

    fetchMock
      .mockResolvedValueOnce(jsonResponse(201, { jobId: '33333333-3333-3333-3333-333333333333', status: 'starting' }))
      .mockResolvedValueOnce(jsonResponse(200, { jobId: '33333333-3333-3333-3333-333333333333', status: 'awaiting_login' }));

    await iniciarSesion(9);
    const st = await estadoSesion();
    expect(st.status).toBe('awaiting_login');
    expect(st.jobId).toBe('33333333-3333-3333-3333-333333333333');
    expect(st.message).toBeTruthy();
    expect(st.message!).not.toMatch(/FedAuth|storage_state|SITTI_/);
  });

  it('cancelar llama sidecar y limpia job', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(201, { jobId: '44444444-4444-4444-4444-444444444444', status: 'starting' }))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'cancelled' }));

    await iniciarSesion(3);
    await expect(cancelarSesion()).resolves.toEqual({ status: 'cancelled' });
    expect(fetchMock.mock.calls[1][0]).toContain('/v1/jobs/44444444-4444-4444-4444-444444444444/cancel');
    expect(await estadoSesion()).toEqual({ status: 'idle' });
  });

  it('cancelar sin job en memoria pide al sidecar el job en curso (API reiniciada)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { status: 'cancelled' }));
    await expect(cancelarSesion()).resolves.toEqual({ status: 'cancelled' });
    expect(fetchMock.mock.calls[0][0]).toBe('http://sitti-session.test:8080/v1/jobs/current/cancel');
  });

  it('cancelar sin job ni en la API ni en el sidecar → 404', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(404, {}));
    await expect(cancelarSesion()).rejects.toMatchObject({ status: 404 });
  });
});

describe('flito-derechos-sitti-sesion — URL de login, verificación y permiso', () => {
  const job = { jobId: '77777777-7777-7777-7777-777777777777', status: 'starting' };
  const enviado = () => JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));

  it('sin SITTI_LOGIN_URL abre la base y manda la consulta de la carpeta como verificación', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(201, job));
    await iniciarSesion(1);
    expect(enviado().loginUrl).toBe(envMock.SITTI_BASE_SITE_URL);
    expect(enviado().verifyUrl).toBe(
      `${envMock.SITTI_BASE_SITE_URL}/_api/v2.0/drives/drive-test/items/folder-flit/children?$top=1`,
    );
  });

  it('con SITTI_LOGIN_URL abre esa URL y la verificación sigue sobre la base', async () => {
    envMock.SITTI_LOGIN_URL = 'https://sitticol-my.sharepoint.com/personal/demo_sitti_com_co/Documents/FLIT';
    fetchMock.mockResolvedValueOnce(jsonResponse(201, job));
    await iniciarSesion(1);
    expect(enviado().loginUrl).toBe(envMock.SITTI_LOGIN_URL);
    expect(enviado().verifyUrl).toContain(`${envMock.SITTI_BASE_SITE_URL}/_api/`);
  });

  it.each([
    'https://otro.sharepoint.com/carpeta',
    'http://sitticol-my.sharepoint.com/carpeta',
  ])('SITTI_LOGIN_URL %s → 503 de configuración sin llamar al sidecar', async (url) => {
    envMock.SITTI_LOGIN_URL = url;
    await expect(iniciarSesion(1)).rejects.toMatchObject({ status: 503, message: PUBLIC_MSG.MSG_CONFIG });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('job NO_ACCESS → mensaje de permiso, no de sesión', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(201, job))
      .mockResolvedValueOnce(jsonResponse(200, { status: 'failed', errorCode: 'NO_ACCESS' }));
    await iniciarSesion(1);
    expect(await estadoSesion()).toMatchObject({ status: 'failed', message: PUBLIC_MSG.MSG_NO_ACCESS });
  });
});

describe('flito-derechos-sitti-sesion — ticket en request', () => {
  it('lee cookie HttpOnly o query ticket', () => {
    expect(ticketFromRequest({
      query: {},
      headers: { cookie: `sitti_novnc_ticket=abc.def; other=1` },
    } as never)).toBe('abc.def');

    expect(ticketFromRequest({
      query: { ticket: 'from-query' },
      headers: {},
    } as never)).toBe('from-query');
  });

  it('assertTicketForVnc exige ticket válido del job activo', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(201, {
      jobId: '55555555-5555-5555-5555-555555555555',
      status: 'starting',
    }));
    const started = await iniciarSesion(11);

    expect(() => assertTicketForVnc({
      query: {},
      headers: { cookie: `sitti_novnc_ticket=${started.ticket}` },
      user: { sub: 11 },
    } as never)).not.toThrow();

    expect(() => assertTicketForVnc({
      query: {},
      headers: {},
      user: { sub: 11 },
    } as never)).toThrow(SittiSesionError);
  });

  it('el ticket de un job anterior no vale con otro job activo', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(201, { jobId: '88888888-8888-8888-8888-888888888888', status: 'starting' }))
      .mockResolvedValueOnce(jsonResponse(201, { jobId: '99999999-9999-9999-9999-999999999999', status: 'starting' }));
    const anterior = await iniciarSesion(11);
    _resetSittiSesionStateForTests();
    await iniciarSesion(12);

    expect(() => assertTicketForVnc({
      query: {},
      headers: { cookie: `sitti_novnc_ticket=${anterior.ticket}` },
    } as never)).toThrow(expect.objectContaining({ code: 'SittiTicketStale' }));
  });

  it('un ticket bien firmado no vale sin job activo (cancelado o API reiniciada)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(201, {
      jobId: '66666666-6666-6666-6666-666666666666',
      status: 'starting',
    }));
    const started = await iniciarSesion(11);
    _resetSittiSesionStateForTests();

    expect(() => assertTicketForVnc({
      query: {},
      headers: { cookie: `sitti_novnc_ticket=${started.ticket}` },
    } as never)).toThrow(SittiSesionError);
  });
});

describe('mensajes públicos — sin fugas ops', () => {
  it('constantes públicas no mencionan secretos ni paths', () => {
    const joined = Object.values(PUBLIC_MSG).join(' ');
    expect(joined).not.toMatch(/FedAuth|rtFa|storage_state|SITTI_|\/data\/|\.json|Bearer/i);
  });
});
