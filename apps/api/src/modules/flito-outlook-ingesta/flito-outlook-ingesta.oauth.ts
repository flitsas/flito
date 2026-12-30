/**
 * Épica #15147 (ADR-0066 D6) — OAuth 2.0 «Authorization Code» delegado contra Entra ID, con `client_secret` (cliente
 * confidencial, redirect por el API) y PKCE S256. Sin SDK de Azure ni MSAL: `fetch` nativo contra dos hosts FIJOS
 * (`login.microsoftonline.com` y `graph.microsoft.com`), así que ningún dato del cliente decide a dónde se llama.
 *
 * `state`: 32 bytes aleatorios en base64url, guardados en Redis con TTL de 10 min bajo el SHA-256 del `state` y ATADOS
 * al usuario que inició el flujo (más el verificador PKCE). Se consume una sola vez (GET+DEL atómico): reutilizarlo,
 * adivinarlo o llegar tarde da {@link OutlookStateInvalidoError}. El callback no lleva JWT.
 *
 * RN-OUT-S · El `state` además está ATADO AL NAVEGADOR: la URL de Entra no la entrega `iniciar`, sino el salto
 * `POST /oauth/arrancar`, que el navegador hace contra el host del `redirect_uri` (el mismo del callback, no el de la web)
 * con el `Origin` de la SPA. Ese salto pone un nonce en una cookie HttpOnly/Secure/SameSite=Lax y el callback la exige:
 * enviar a otra persona el enlace de Microsoft no le conecta su buzón, porque su navegador no tiene la cookie. El salto
 * no sirve como enlace (es POST) ni desde una página ajena (el `Origin` no es el de la SPA).
 *
 * Ley 1581 y credenciales: ni los tokens, ni el `code`, ni el cuerpo de las respuestas de Entra/Graph se registran ni
 * viajan en un error; de Entra solo se conserva, como mucho, su código corto de error (`invalid_grant`).
 */
import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { getRedis } from '../../shared/redis.js';
import { SCOPES_OUTLOOK } from '@operaciones/shared-types';
import { llaveOutlookDisponible } from './flito-outlook-ingesta.cifrado.js';
import { leerConfigGlobal } from './flito-outlook-ingesta.config.js';
import {
  OutlookIntercambioError, OutlookNoConfiguradoError, OutlookNoDisponibleError, OutlookStateInvalidoError,
} from './flito-outlook-ingesta.errors.js';

const HOST_LOGIN = 'https://login.microsoftonline.com';
const URL_GRAPH_ME = 'https://graph.microsoft.com/v1.0/me?$select=userPrincipalName';
/** Vida del `state` en Redis. */
export const STATE_TTL_SEGUNDOS = 600;
const TIMEOUT_MS = 10_000;
const RE_STATE = /^[A-Za-z0-9_-]{43}$/;
const RE_CODIGO_ENTRA = /^[a-z_]{1,40}$/;
const sha256Hex = (v: string): string => crypto.createHash('sha256').update(v).digest('hex');

export interface ConfigOutlook {
  clientId: string;
  clientSecret: string;
  tenantId: string;
  redirectUri: string;
}

/**
 * La configuración completa, o {@link OutlookNoConfiguradoError} (503) si falta algo: el id y el tenant se leen de BD
 * (`flito_outlook_config`, los captura un administrador); el secreto, el redirect y la llave, del ambiente. Fail cerrado.
 */
export async function configOutlook(): Promise<ConfigOutlook> {
  const { OUTLOOK_CLIENT_SECRET: clientSecret, OUTLOOK_REDIRECT_URI: redirectUri } = env;
  if (!clientSecret || !redirectUri || !llaveOutlookDisponible()) throw new OutlookNoConfiguradoError();
  const { clientId, tenantId } = await leerConfigGlobal();
  if (!clientId || !tenantId) throw new OutlookNoConfiguradoError();
  return { clientId, clientSecret, tenantId, redirectUri };
}

const claveState = (state: string): string => `flito:outlook:oauth:state:${sha256Hex(state)}`;
const base64url = (b: Buffer): string => b.toString('base64url');

interface DatoState {
  userId: number;
  verificador: string;
  /** SHA-256 del nonce de la cookie; `null` hasta que el navegador pasa por `arrancar`. */
  nonceHash: string | null;
}

function leerDato(crudo: string | null): DatoState {
  if (!crudo) throw new OutlookStateInvalidoError();
  try {
    const dato = JSON.parse(crudo) as { u?: unknown; v?: unknown; n?: unknown };
    if (typeof dato.u !== 'number' || !Number.isInteger(dato.u) || typeof dato.v !== 'string') throw new Error('forma');
    return { userId: dato.u, verificador: dato.v, nonceHash: typeof dato.n === 'string' ? dato.n : null };
  } catch {
    throw new OutlookStateInvalidoError();
  }
}

/**
 * Guarda un `state` nuevo atado a `userId`. Devuelve la URL del salto (`…/oauth/arrancar`, hermana del `redirect_uri`
 * para que la cookie quede en el host que recibe el callback) y el `boleto` que el navegador le envía en el cuerpo.
 */
export async function crearBoleto(userId: number): Promise<{ url: string; boleto: string }> {
  const cfg = await configOutlook();
  const redis = getRedis();
  if (!redis) throw new OutlookNoDisponibleError();

  const state = base64url(crypto.randomBytes(32));
  const verificador = base64url(crypto.randomBytes(32));
  try {
    await redis.set(claveState(state), JSON.stringify({ u: userId, v: verificador }), 'EX', STATE_TTL_SEGUNDOS);
  } catch {
    throw new OutlookNoDisponibleError();
  }
  const salto = new URL('arrancar', cfg.redirectUri);
  return { url: salto.toString(), boleto: state };
}

/**
 * El salto del navegador (una sola vez por `state`): genera el nonce, guarda su hash junto al `state` (sin alargar su
 * TTL) y devuelve el nonce para la cookie y la URL de autorización de Entra.
 */
export async function atarNavegador(boleto: string | undefined): Promise<{ urlEntra: string; nonce: string }> {
  if (!boleto || !RE_STATE.test(boleto)) throw new OutlookStateInvalidoError();
  const cfg = await configOutlook();
  const redis = getRedis();
  if (!redis) throw new OutlookNoDisponibleError();

  const clave = claveState(boleto);
  let crudo: string | null;
  try {
    crudo = await redis.get(clave);
  } catch {
    throw new OutlookNoDisponibleError();
  }
  const dato = leerDato(crudo);
  if (dato.nonceHash) throw new OutlookStateInvalidoError();

  const nonce = base64url(crypto.randomBytes(32));
  let guardado: unknown;
  try {
    guardado = await redis.set(clave, JSON.stringify({ u: dato.userId, v: dato.verificador, n: sha256Hex(nonce) }), 'KEEPTTL', 'XX');
  } catch {
    throw new OutlookNoDisponibleError();
  }
  if (!guardado) throw new OutlookStateInvalidoError();

  const q = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    redirect_uri: cfg.redirectUri,
    response_mode: 'query',
    scope: SCOPES_OUTLOOK.join(' '),
    state: boleto,
    code_challenge: base64url(crypto.createHash('sha256').update(dato.verificador).digest()),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return { urlEntra: `${HOST_LOGIN}/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/authorize?${q.toString()}`, nonce };
}

// ── Cookie del nonce ────────────────────────────────────────────────────────────────────────────────────────────────
/** `__Host-` (solo https): un subdominio hermano no puede plantar la cookie. En local (http) el prefijo no aplica. */
function nombreCookie(): string {
  return env.OUTLOOK_REDIRECT_URI?.startsWith('https:') ? '__Host-flito_outlook_oauth' : 'flito_outlook_oauth';
}

const atributosCookie = (maxAge: number): string => `Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
export const cabeceraCookieNonce = (nonce: string): string => `${nombreCookie()}=${nonce}; ${atributosCookie(STATE_TTL_SEGUNDOS)}`;
export const cabeceraBorrarCookieNonce = (): string => `${nombreCookie()}=; ${atributosCookie(0)}`;

/** El nonce de la cabecera `Cookie`, si viene. */
export function leerCookieNonce(cabecera: string | undefined): string | undefined {
  const prefijo = `${nombreCookie()}=`;
  return cabecera?.split(';').map((c) => c.trim()).find((c) => c.startsWith(prefijo))?.slice(prefijo.length) || undefined;
}

/** ¿El `Origin` del salto es el de la SPA (`PUBLIC_URL`)? Sin cabecera o `null`, no. */
export function origenDeLaWeb(origin: string | undefined): boolean {
  return Boolean(origin) && origin === new URL(env.PUBLIC_URL).origin;
}

/**
 * Consume el `state` (una sola vez) y devuelve a quién pertenece y su verificador PKCE, solo si `nonce` (la cookie) es
 * el del navegador que hizo el salto. Sin cookie, con otra o sin salto, el `state` se quema igual y es inválido.
 */
export async function consumirState(state: string | undefined, nonce: string | undefined): Promise<{ userId: number; verificador: string }> {
  if (!state || !RE_STATE.test(state)) throw new OutlookStateInvalidoError();
  const redis = getRedis();
  if (!redis) throw new OutlookNoDisponibleError();

  let crudo: string | null;
  try {
    const clave = claveState(state);
    const res = await redis.multi().get(clave).del(clave).exec();
    const leido = res?.[0];
    if (!leido || leido[0]) throw new Error('redis');
    crudo = (leido[1] as string | null) ?? null;
  } catch {
    throw new OutlookNoDisponibleError();
  }
  const dato = leerDato(crudo);
  // Ambos lados son SHA-256 en hex: misma longitud, comparación en tiempo constante.
  if (!nonce || !dato.nonceHash || dato.nonceHash.length !== 64
    || !crypto.timingSafeEqual(Buffer.from(sha256Hex(nonce)), Buffer.from(dato.nonceHash))) {
    throw new OutlookStateInvalidoError();
  }
  return { userId: dato.userId, verificador: dato.verificador };
}

export interface TokensOutlook {
  accessToken: string;
  refreshToken: string;
}

/** Cambia el `code` por los tokens. Solo conserva el código corto de error de Entra; jamás su cuerpo. */
export async function intercambiarCodigo(code: string, verificador: string): Promise<TokensOutlook> {
  const cfg = await configOutlook();
  let respuesta: Response;
  try {
    respuesta = await fetch(`${HOST_LOGIN}/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: cfg.redirectUri,
        code_verifier: verificador,
        scope: SCOPES_OUTLOOK.join(' '),
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new OutlookIntercambioError('intercambio_fallido');
  }

  let cuerpo: { access_token?: unknown; refresh_token?: unknown; error?: unknown } = {};
  try {
    cuerpo = (await respuesta.json()) as typeof cuerpo;
  } catch {
    /* cuerpo ilegible: se trata abajo como fallo */
  }
  if (!respuesta.ok) {
    const codigoEntra = typeof cuerpo.error === 'string' && RE_CODIGO_ENTRA.test(cuerpo.error) ? cuerpo.error : null;
    throw new OutlookIntercambioError('intercambio_fallido', codigoEntra);
  }
  if (typeof cuerpo.access_token !== 'string' || !cuerpo.access_token) throw new OutlookIntercambioError('intercambio_fallido');
  if (typeof cuerpo.refresh_token !== 'string' || !cuerpo.refresh_token) throw new OutlookIntercambioError('sin_refresh');
  return { accessToken: cuerpo.access_token, refreshToken: cuerpo.refresh_token };
}

/** `GET /me` de Graph, solo para leer el UPN del buzón conectado. Nada más se lee ni se guarda. */
export async function leerBuzonUpn(accessToken: string): Promise<string> {
  let respuesta: Response;
  try {
    respuesta = await fetch(URL_GRAPH_ME, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new OutlookIntercambioError('buzon_ilegible');
  }
  if (!respuesta.ok) throw new OutlookIntercambioError('buzon_ilegible');
  try {
    const { userPrincipalName } = (await respuesta.json()) as { userPrincipalName?: unknown };
    if (typeof userPrincipalName !== 'string' || userPrincipalName.length === 0 || userPrincipalName.length > 320) {
      throw new Error('upn');
    }
    return userPrincipalName.trim().toLowerCase();
  } catch {
    throw new OutlookIntercambioError('buzon_ilegible');
  }
}
