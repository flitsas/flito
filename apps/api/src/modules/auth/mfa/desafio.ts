/**
 * Épica #14706 (ADR-0059 D3) — desafío de login: JWT de corta vida que NO es una sesión.
 *
 * Firmado con `HKDF(JWT_SECRET, 'flito:auth:desafio:v1')`, no con `JWT_SECRET`: `authMiddleware` (que no se toca) lo
 * rechaza por firma, y un JWT de sesión tampoco sirve aquí. Cabecera `typ: 'flito-desafio'`, `aud: 'flito:desafio-login'`,
 * `jti` aleatorio, TTL 5 min (10 min si falta vincular la app). Uso único: cada paso exitoso lo pone en la blacklist
 * existente y emite otro con lo que falte, o la sesión.
 */
import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { PendienteDesafio } from '@operaciones/shared-types';
import { env } from '../../../config/env.js';
import { blacklistToken, isBlacklisted } from '../../../shared/middleware/auth.js';

const AUDIENCIA = 'flito:desafio-login';
const TIPO = 'flito-desafio';
const TTL_SEG = 5 * 60;
const TTL_VINCULAR_SEG = 10 * 60;
const PENDIENTES_VALIDOS: readonly PendienteDesafio[] = ['mfa', 'mfa_vincular', 'correo'];

const llave = new Uint8Array(crypto.hkdfSync('sha256', env.JWT_SECRET, Buffer.alloc(0), 'flito:auth:desafio:v1', 32));

/** Desafío ausente, mal firmado, de otro tipo o audiencia, vencido o ya usado. Siempre 401, sin detalle. */
export class DesafioInvalidoError extends Error {
  constructor() {
    super('El inicio de sesión venció. Vuelve a ingresar tu usuario y contraseña.');
    this.name = 'DesafioInvalidoError';
  }
}

export interface DesafioFirmado {
  desafio: string;
  pendiente: PendienteDesafio[];
  expiraEn: string;
}

export interface DesafioVerificado {
  userId: number;
  pendiente: PendienteDesafio[];
  token: string;
}

export async function firmarDesafio(userId: number, pendiente: PendienteDesafio[]): Promise<DesafioFirmado> {
  const ttl = pendiente.includes('mfa_vincular') ? TTL_VINCULAR_SEG : TTL_SEG;
  const ahora = Math.floor(Date.now() / 1000);
  const desafio = await new SignJWT({ pen: pendiente })
    .setProtectedHeader({ alg: 'HS256', typ: TIPO })
    .setSubject(String(userId))
    .setAudience(AUDIENCIA)
    .setJti(crypto.randomUUID())
    .setIssuedAt(ahora)
    .setExpirationTime(ahora + ttl)
    .sign(llave);
  return { desafio, pendiente, expiraEn: new Date((ahora + ttl) * 1000).toISOString() };
}

export async function verificarDesafio(token: string): Promise<DesafioVerificado> {
  let payload;
  try {
    ({ payload } = await jwtVerify(token, llave, { algorithms: ['HS256'], audience: AUDIENCIA, typ: TIPO }));
  } catch {
    throw new DesafioInvalidoError();
  }
  const userId = Number(payload.sub);
  const pen = payload.pen;
  if (!Number.isInteger(userId) || userId <= 0 || typeof payload.jti !== 'string' || !Array.isArray(pen)
    || pen.length === 0 || !pen.every((p) => (PENDIENTES_VALIDOS as readonly unknown[]).includes(p))) {
    throw new DesafioInvalidoError();
  }
  if (await isBlacklisted(token)) throw new DesafioInvalidoError();
  return { userId, pendiente: pen as PendienteDesafio[], token };
}

/** Uso único: el desafío no vale más tras un paso exitoso. */
export async function consumirDesafio(token: string): Promise<void> {
  await blacklistToken(token);
}
