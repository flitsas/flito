// Épica #15147 (ADR-0066 D6) — OAuth contra Entra: URL con PKCE S256, `state` de un solo uso atado al usuario,
// intercambio de código y lectura del buzón. Redis y `fetch` simulados; ningún token ni cuerpo de Entra viaja en un error.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const redisFalso = vi.hoisted(() => {
  const datos = new Map<string, string>();
  const cliente = {
    set: vi.fn(async (k: string, v: string) => { datos.set(k, v); return 'OK'; }),
    // GET+DEL de MULTI: el DEL borra SOLO la clave que se le pasa (si el código no llama a `.del(clave)`, la clave sobrevive).
    multi: () => {
      let clave = '';
      let aBorrar: string | null = null;
      const cadena = {
        get(k: string) { clave = k; return cadena; },
        del(k: string) { aBorrar = k; return cadena; },
        async exec() {
          const v = datos.get(clave) ?? null;
          if (aBorrar !== null) datos.delete(aBorrar);
          return [[null, v], [null, aBorrar !== null && v ? 1 : 0]];
        },
      };
      return cadena;
    },
  };
  return { datos, cliente, activo: { valor: true as boolean } };
});
// El id de aplicación y el tenant viven en BD (`flito_outlook_config`, 0381): aquí, la lectura simulada.
const cfgBd = vi.hoisted(() => ({ valor: { clientId: null as string | null, tenantId: null as string | null } }));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.config.js', () => ({
  leerConfigGlobal: async () => ({ ...cfgBd.valor, ingestaActiva: false, actualizadoEn: null, actualizadoPorId: null }),
}));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => (redisFalso.activo.valor ? redisFalso.cliente : null) }));

import { env } from '../../../src/config/env.js';
import {
  OutlookIntercambioError, OutlookNoConfiguradoError, OutlookNoDisponibleError, OutlookStateInvalidoError,
} from '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.errors.js';
import {
  configOutlook, consumirState, crearUrlAutorizacion, intercambiarCodigo, leerBuzonUpn, STATE_TTL_SEGUNDOS,
} from '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.oauth.js';
const LLAVE_OUTLOOK_PRUEBA = '9e2b4d6f8a0c1e3a5b7d9f1c3e5a7b9d0f2c4e6a8b1d3f5c7e9a0b2d4f6c8e1a';

const claves = ['OUTLOOK_CLIENT_SECRET', 'OUTLOOK_REDIRECT_URI', 'OUTLOOK_ENC_KEY'] as const;
const guardado: Record<string, string | undefined> = {};
const e = env as unknown as Record<string, string | undefined>;

function configurar(): void {
  cfgBd.valor = { clientId: 'cliente-prueba', tenantId: 'tenant-prueba' };
  e.OUTLOOK_CLIENT_SECRET = 'secreto-prueba-no-real';
  e.OUTLOOK_REDIRECT_URI = 'https://api.ejemplo.test/api/flito/outlook/oauth/callback';
  e.OUTLOOK_ENC_KEY = LLAVE_OUTLOOK_PRUEBA;
}

const stateDe = (url: string): string => new URL(url).searchParams.get('state')!;
const respuestaJson = (cuerpo: unknown, status = 200): Response => new Response(JSON.stringify(cuerpo), { status });

beforeEach(() => {
  for (const k of claves) guardado[k] = e[k];
  configurar();
  redisFalso.datos.clear();
  redisFalso.activo.valor = true;
});
afterEach(() => {
  for (const k of claves) e[k] = guardado[k];
  vi.unstubAllGlobals();
});

describe('configOutlook', () => {
  it('id y tenant salen de la BD; secreto, redirect y llave, del ambiente', async () => {
    expect(await configOutlook()).toEqual({
      clientId: 'cliente-prueba', tenantId: 'tenant-prueba', clientSecret: 'secreto-prueba-no-real', redirectUri: e.OUTLOOK_REDIRECT_URI,
    });
  });
  it('sin una variable del ambiente (o sin la llave) lanza OutlookNoConfiguradoError (503)', async () => {
    for (const k of claves) {
      configurar();
      e[k] = undefined;
      await expect(configOutlook(), k).rejects.toBeInstanceOf(OutlookNoConfiguradoError);
    }
  });
  it('sin id o sin tenant en BD lanza OutlookNoConfiguradoError aunque el ambiente esté completo (fail cerrado)', async () => {
    for (const vacio of [{ clientId: null, tenantId: 'tenant-prueba' }, { clientId: 'cliente-prueba', tenantId: null }, { clientId: null, tenantId: null }]) {
      cfgBd.valor = vacio;
      await expect(configOutlook()).rejects.toBeInstanceOf(OutlookNoConfiguradoError);
    }
  });
  it('IGNORA OUTLOOK_CLIENT_ID / OUTLOOK_TENANT_ID del ambiente: manda la BD', async () => {
    e.OUTLOOK_CLIENT_ID = 'del-entorno'; e.OUTLOOK_TENANT_ID = 'del-entorno';
    try {
      expect((await configOutlook()).clientId).toBe('cliente-prueba');
      cfgBd.valor = { clientId: null, tenantId: null };
      await expect(configOutlook()).rejects.toBeInstanceOf(OutlookNoConfiguradoError);
    } finally { delete e.OUTLOOK_CLIENT_ID; delete e.OUTLOOK_TENANT_ID; }
  });
});

describe('crearUrlAutorizacion', () => {
  it('apunta al host fijo de Entra con scopes, state y PKCE S256', async () => {
    const url = new URL(await crearUrlAutorizacion(7));
    expect(url.origin).toBe('https://login.microsoftonline.com');
    expect(url.pathname).toBe('/tenant-prueba/oauth2/v2.0/authorize');
    const p = url.searchParams;
    expect(p.get('client_id')).toBe('cliente-prueba');
    expect(p.get('response_type')).toBe('code');
    expect(p.get('scope')).toBe('Mail.Read offline_access openid profile');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get('redirect_uri')).toBe(e.OUTLOOK_REDIRECT_URI);
    expect(p.has('client_secret')).toBe(false);
  });

  it('guarda el state con TTL de 10 min, hasheado: la clave no contiene el state', async () => {
    const url = await crearUrlAutorizacion(7);
    expect(redisFalso.cliente.set).toHaveBeenCalledWith(expect.stringMatching(/^flito:outlook:oauth:state:[0-9a-f]{64}$/), expect.any(String), 'EX', STATE_TTL_SEGUNDOS);
    expect([...redisFalso.datos.keys()][0]).not.toContain(stateDe(url));
  });

  it('cada llamada genera un state distinto', async () => {
    expect(stateDe(await crearUrlAutorizacion(7))).not.toBe(stateDe(await crearUrlAutorizacion(7)));
  });

  it('sin configuración → 503 de configuración; sin Redis → no disponible', async () => {
    cfgBd.valor = { clientId: null, tenantId: null };
    await expect(crearUrlAutorizacion(7)).rejects.toBeInstanceOf(OutlookNoConfiguradoError);
    configurar();
    redisFalso.activo.valor = false;
    await expect(crearUrlAutorizacion(7)).rejects.toBeInstanceOf(OutlookNoDisponibleError);
  });
});

describe('consumirState', () => {
  it('devuelve el usuario que inició el flujo (no el de ninguna otra sesión) y el verificador', async () => {
    const state = stateDe(await crearUrlAutorizacion(42));
    const r = await consumirState(state);
    expect(r.userId).toBe(42);
    expect(r.verificador).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('es de un solo uso: la segunda vez es inválido', async () => {
    const state = stateDe(await crearUrlAutorizacion(42));
    await consumirState(state);
    await expect(consumirState(state)).rejects.toBeInstanceOf(OutlookStateInvalidoError);
  });

  it('expirado (ya no está en Redis), inventado, vacío o con forma rara → inválido', async () => {
    await expect(consumirState('A'.repeat(43))).rejects.toBeInstanceOf(OutlookStateInvalidoError);
    await expect(consumirState(undefined)).rejects.toBeInstanceOf(OutlookStateInvalidoError);
    await expect(consumirState('')).rejects.toBeInstanceOf(OutlookStateInvalidoError);
    await expect(consumirState('corto')).rejects.toBeInstanceOf(OutlookStateInvalidoError);
    await expect(consumirState(`${'A'.repeat(42)}/`)).rejects.toBeInstanceOf(OutlookStateInvalidoError);
  });

  it('un valor corrupto en Redis es inválido, no un error 500', async () => {
    const state = stateDe(await crearUrlAutorizacion(42));
    const clave = [...redisFalso.datos.keys()][0];
    redisFalso.datos.set(clave, '{"u":"no-es-numero","v":1}');
    await expect(consumirState(state)).rejects.toBeInstanceOf(OutlookStateInvalidoError);
  });

  it('sin Redis → no disponible', async () => {
    redisFalso.activo.valor = false;
    await expect(consumirState('A'.repeat(43))).rejects.toBeInstanceOf(OutlookNoDisponibleError);
  });
});

describe('intercambiarCodigo', () => {
  it('envía code, verificador y secreto al host fijo y devuelve ambos tokens', async () => {
    const fetchMock = vi.fn(async () => respuestaJson({ access_token: 'AT-1', refresh_token: 'RT-1' }));
    vi.stubGlobal('fetch', fetchMock);
    const t = await intercambiarCodigo('codigo-abc', 'verificador-xyz');
    expect(t).toEqual({ accessToken: 'AT-1', refreshToken: 'RT-1' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://login.microsoftonline.com/tenant-prueba/oauth2/v2.0/token');
    const cuerpo = new URLSearchParams(init.body as string);
    expect(cuerpo.get('grant_type')).toBe('authorization_code');
    expect(cuerpo.get('code')).toBe('codigo-abc');
    expect(cuerpo.get('code_verifier')).toBe('verificador-xyz');
    expect(cuerpo.get('client_secret')).toBe('secreto-prueba-no-real');
  });

  it('invalid_grant: el error conserva solo el código corto, no el cuerpo de Entra', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuestaJson({ error: 'invalid_grant', error_description: 'AADSTS70008 detalle sensible', trace_id: 'x' }, 400)));
    const err = await intercambiarCodigo('c', 'v').catch((x: unknown) => x);
    expect(err).toBeInstanceOf(OutlookIntercambioError);
    expect((err as OutlookIntercambioError).codigo).toBe('intercambio_fallido');
    expect((err as OutlookIntercambioError).codigoEntra).toBe('invalid_grant');
    expect(JSON.stringify({ m: (err as Error).message })).not.toContain('AADSTS');
  });

  it('un código de error con forma sospechosa no se conserva', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuestaJson({ error: 'Texto Libre <script> con espacios' }, 400)));
    const err = (await intercambiarCodigo('c', 'v').catch((x: unknown) => x)) as OutlookIntercambioError;
    expect(err.codigoEntra ?? null).toBeNull();
  });

  it('sin refresh_token (falta offline_access) → sin_refresh', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respuestaJson({ access_token: 'AT-1' })));
    const err = (await intercambiarCodigo('c', 'v').catch((x: unknown) => x)) as OutlookIntercambioError;
    expect(err.codigo).toBe('sin_refresh');
  });

  it('fallo de red o cuerpo ilegible → intercambio_fallido sin filtrar el motivo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNRESET con secreto-prueba-no-real'); }));
    const e1 = (await intercambiarCodigo('c', 'v').catch((x: unknown) => x)) as OutlookIntercambioError;
    expect(e1.codigo).toBe('intercambio_fallido');
    expect(e1.message).not.toContain('secreto');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>no json</html>', { status: 200 })));
    const e2 = (await intercambiarCodigo('c', 'v').catch((x: unknown) => x)) as OutlookIntercambioError;
    expect(e2.codigo).toBe('intercambio_fallido');
  });

  it('sin configuración no llama a la red', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    cfgBd.valor = { clientId: 'cliente-prueba', tenantId: null };
    await expect(intercambiarCodigo('c', 'v')).rejects.toBeInstanceOf(OutlookNoConfiguradoError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('leerBuzonUpn', () => {
  it('lee el UPN de /me (host fijo de Graph) en minúsculas y recortado', async () => {
    const fetchMock = vi.fn(async () => respuestaJson({ userPrincipalName: '  Ana.Perez@Empresa.com ' }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await leerBuzonUpn('AT-1')).toBe('ana.perez@empresa.com');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.startsWith('https://graph.microsoft.com/v1.0/me')).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer AT-1');
  });

  it('Graph con error, sin UPN o con UPN absurdo → buzon_ilegible', async () => {
    for (const r of [() => respuestaJson({}, 401), () => respuestaJson({}), () => respuestaJson({ userPrincipalName: 'a'.repeat(400) })]) {
      vi.stubGlobal('fetch', vi.fn(async () => r()));
      const err = (await leerBuzonUpn('AT').catch((x: unknown) => x)) as OutlookIntercambioError;
      expect(err).toBeInstanceOf(OutlookIntercambioError);
      expect(err.codigo).toBe('buzon_ilegible');
    }
  });
});
