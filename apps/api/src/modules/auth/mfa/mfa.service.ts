/**
 * Épica #14706 (ADR-0059) — lógica del doble factor TOTP: estado derivado, vinculación y rotación con confirmación,
 * verificación de códigos con anti-replay, desactivación, restablecimiento y exigencia del administrador.
 *
 * Estado derivado (D1): `activo` si `activado_en`; si no, `pendiente` si hay un secreto pendiente vigente (15 min);
 * si no, `inactivo`. Sin fila = inactivo y no exigido.
 *
 * Consumo atómico (D1): el TOTP avanza `ultimo_paso` con `UPDATE … WHERE ultimo_paso < $p RETURNING` (el mismo código
 * dos veces no entra) y un código de respaldo se gasta con `UPDATE … WHERE usado_en IS NULL RETURNING` (dos peticiones
 * a la vez: gana una). Nunca devuelve ni loguea el secreto ni los códigos salvo en la respuesta que los emite.
 */
import QRCode from 'qrcode';
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { EstadoMfa, EstadoMfaPropio, MfaResumenUsuario, VinculacionMfa } from '@operaciones/shared-types';
import { MFA_CODIGOS_RESPALDO } from '@operaciones/shared-types';
import { db } from '../../../db/client.js';
import { userMfa, userMfaCodigosRespaldo, users } from '../../../db/schema.js';
import {
  cifrarSecretoMfa, descifrarSecretoMfa, esFormatoRespaldo, esFormatoTotp, generarCodigoRespaldo, hashCodigoRespaldo,
  normalizarCodigo, type PaqueteMfa,
} from './mfa-cifrado.js';
import { base32Codificar, generarSecreto, otpauthUri, verificarTotp } from './totp.js';

/** Vigencia de una vinculación o rotación sin confirmar. */
export const PENDIENTE_VIGENCIA_MS = 15 * 60 * 1000;

export class MfaYaActivoError extends Error {
  constructor() { super('El doble factor ya está activo. Para cambiar de teléfono usa «Cambiar de dispositivo».'); this.name = 'MfaYaActivoError'; }
}
export class MfaInactivoError extends Error {
  constructor() { super('El doble factor no está activo.'); this.name = 'MfaInactivoError'; }
}
export class MfaSinPendienteError extends Error {
  constructor() { super('No hay una vinculación pendiente o ya venció. Vuelve a empezar.'); this.name = 'MfaSinPendienteError'; }
}
export class MfaCodigoInvalidoError extends Error {
  constructor() { super('Código incorrecto o vencido.'); this.name = 'MfaCodigoInvalidoError'; }
}

type FilaMfa = typeof userMfa.$inferSelect;

const SIN_MFA: MfaResumenUsuario = { estado: 'inactivo', exigido: false };

function pendienteVigente(f: Pick<FilaMfa, 'pendienteCreadoEn'>, ahora = Date.now()): boolean {
  return !!f.pendienteCreadoEn && ahora - new Date(f.pendienteCreadoEn).getTime() < PENDIENTE_VIGENCIA_MS;
}

function estadoDe(f: Pick<FilaMfa, 'activadoEn' | 'pendienteCreadoEn'> | undefined): EstadoMfa {
  if (!f) return 'inactivo';
  if (f.activadoEn) return 'activo';
  return pendienteVigente(f) ? 'pendiente' : 'inactivo';
}

async function leerFila(userId: number): Promise<FilaMfa | undefined> {
  const [f] = await db.select().from(userMfa).where(eq(userMfa.userId, userId)).limit(1);
  return f;
}

async function codigosRestantes(userId: number): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(userMfaCodigosRespaldo)
    .where(and(eq(userMfaCodigosRespaldo.userId, userId), isNull(userMfaCodigosRespaldo.usadoEn)));
  return Number(r?.n ?? 0);
}

/** Resumen para el login y el listado de usuarios. */
export async function resumenMfa(userId: number): Promise<MfaResumenUsuario> {
  return (await estadoMfaDeVarios([userId])).get(userId) ?? SIN_MFA;
}

/** `GET /api/users`: UNA consulta para toda la página (sin N+1). Los ids sin fila no salen en el mapa. */
export async function estadoMfaDeVarios(ids: number[]): Promise<Map<number, MfaResumenUsuario>> {
  const mapa = new Map<number, MfaResumenUsuario>();
  if (ids.length === 0) return mapa;
  const filas = await db.select({
    userId: userMfa.userId, exigido: userMfa.exigido, activadoEn: userMfa.activadoEn, pendienteCreadoEn: userMfa.pendienteCreadoEn,
  }).from(userMfa).where(inArray(userMfa.userId, ids));
  for (const f of filas) mapa.set(f.userId, { estado: estadoDe(f), exigido: f.exigido });
  return mapa;
}

/** `GET /api/auth/mfa`: estado del propio usuario. */
export async function estadoMfa(userId: number): Promise<EstadoMfaPropio> {
  const f = await leerFila(userId);
  const estado = estadoDe(f);
  return {
    estado,
    exigido: f?.exigido ?? false,
    activadoEn: f?.activadoEn ? new Date(f.activadoEn).toISOString() : null,
    codigosRespaldoRestantes: estado === 'activo' ? await codigosRestantes(userId) : 0,
  };
}

function paqueteVigente(f: FilaMfa): PaqueteMfa | null {
  if (!f.secretoCipher || !f.secretoIv || !f.secretoAuthTag || !f.secretoAadNonce || f.secretoKeyVersion == null) return null;
  return { cipher: f.secretoCipher, iv: f.secretoIv, authTag: f.secretoAuthTag, aadNonce: f.secretoAadNonce, keyVersion: f.secretoKeyVersion };
}

function paquetePendiente(f: FilaMfa): PaqueteMfa | null {
  if (!f.pendienteCipher || !f.pendienteIv || !f.pendienteAuthTag || !f.pendienteAadNonce || f.pendienteKeyVersion == null) return null;
  return { cipher: f.pendienteCipher, iv: f.pendienteIv, authTag: f.pendienteAuthTag, aadNonce: f.pendienteAadNonce, keyVersion: f.pendienteKeyVersion };
}

/**
 * Genera un secreto nuevo y lo guarda como PENDIENTE (el vigente, si existe, no se toca hasta confirmar — D6).
 * `vincular` exige MFA no activo; `rotar` exige MFA activo. Sin `MFA_ENC_KEY` → `MfaEncKeyError` antes de escribir.
 */
export async function iniciarVinculacion(userId: number, username: string, modo: 'vincular' | 'rotar'): Promise<VinculacionMfa> {
  const f = await leerFila(userId);
  const activo = estadoDe(f) === 'activo';
  if (modo === 'vincular' && activo) throw new MfaYaActivoError();
  if (modo === 'rotar' && !activo) throw new MfaInactivoError();

  const secreto = generarSecreto();
  const p = cifrarSecretoMfa(secreto, userId);
  const pendiente = {
    pendienteCipher: p.cipher, pendienteIv: p.iv, pendienteAuthTag: p.authTag, pendienteAadNonce: p.aadNonce,
    pendienteKeyVersion: p.keyVersion, pendienteCreadoEn: new Date(), actualizadoEn: new Date(),
  };
  await db.insert(userMfa).values({ userId, ...pendiente })
    .onConflictDoUpdate({ target: userMfa.userId, set: pendiente });

  const clave = base32Codificar(secreto);
  const uri = otpauthUri(username, clave);
  const qrDataUrl = await QRCode.toDataURL(uri, { errorCorrectionLevel: 'M', margin: 1, width: 240 });
  return { otpauthUri: uri, qrDataUrl, clave };
}

/**
 * Confirma la vinculación o rotación con el primer código del secreto pendiente: lo vuelve vigente, fija `ultimo_paso`
 * y reemplaza los códigos de respaldo por 10 nuevos, que se devuelven en claro UNA vez. Todo en una transacción y
 * condicionado al mismo pendiente leído (`pendiente_aad_nonce`): dos confirmaciones a la vez no pisan nada.
 */
export async function confirmarVinculacion(userId: number, codigo: string, ahoraMs = Date.now()): Promise<string[]> {
  const f = await leerFila(userId);
  const pendiente = f ? paquetePendiente(f) : null;
  if (!f || !pendiente || !pendienteVigente(f, ahoraMs)) throw new MfaSinPendienteError();
  const normalizado = normalizarCodigo(codigo);
  const paso = esFormatoTotp(normalizado) ? verificarTotp(descifrarSecretoMfa(pendiente, userId), normalizado, ahoraMs) : null;
  if (paso === null) throw new MfaCodigoInvalidoError();

  const codigos = Array.from({ length: MFA_CODIGOS_RESPALDO }, () => generarCodigoRespaldo());
  const hashes = codigos.map((c) => hashCodigoRespaldo(userId, c));
  const ok = await db.transaction(async (tx) => {
    const [fila] = await tx.update(userMfa).set({
      secretoCipher: pendiente.cipher, secretoIv: pendiente.iv, secretoAuthTag: pendiente.authTag,
      secretoAadNonce: pendiente.aadNonce, secretoKeyVersion: pendiente.keyVersion,
      pendienteCipher: null, pendienteIv: null, pendienteAuthTag: null, pendienteAadNonce: null,
      pendienteKeyVersion: null, pendienteCreadoEn: null,
      ultimoPaso: paso, activadoEn: new Date(), actualizadoEn: new Date(),
    }).where(and(eq(userMfa.userId, userId), eq(userMfa.pendienteAadNonce, pendiente.aadNonce)))
      .returning({ userId: userMfa.userId });
    if (!fila) return false;
    await tx.delete(userMfaCodigosRespaldo).where(eq(userMfaCodigosRespaldo.userId, userId));
    await tx.insert(userMfaCodigosRespaldo).values(hashes.map((codigoHash) => ({ userId, codigoHash })));
    return true;
  });
  if (!ok) throw new MfaSinPendienteError();
  return codigos;
}

export type CodigoVerificado = { tipo: 'totp' } | { tipo: 'respaldo'; restantes: number };

/**
 * Verifica un código del segundo factor VIGENTE (TOTP de 6 dígitos o de respaldo) y lo consume. `null` = inválido,
 * repetido (anti-replay) o MFA no activo. Sin `MFA_ENC_KEY` → `MfaEncKeyError`.
 */
export async function verificarCodigo(userId: number, codigo: string, ahoraMs = Date.now()): Promise<CodigoVerificado | null> {
  const normalizado = normalizarCodigo(codigo);
  if (esFormatoTotp(normalizado)) {
    const f = await leerFila(userId);
    const vigente = f?.activadoEn ? paqueteVigente(f) : null;
    if (!vigente) return null;
    const paso = verificarTotp(descifrarSecretoMfa(vigente, userId), normalizado, ahoraMs);
    if (paso === null) return null;
    const [avanzado] = await db.update(userMfa).set({ ultimoPaso: paso, actualizadoEn: new Date() })
      .where(and(eq(userMfa.userId, userId), isNotNull(userMfa.activadoEn),
        or(isNull(userMfa.ultimoPaso), lt(userMfa.ultimoPaso, paso))))
      .returning({ userId: userMfa.userId });
    return avanzado ? { tipo: 'totp' } : null;
  }
  if (esFormatoRespaldo(normalizado)) {
    const hash = hashCodigoRespaldo(userId, normalizado);
    const [usado] = await db.update(userMfaCodigosRespaldo).set({ usadoEn: new Date() })
      .where(and(eq(userMfaCodigosRespaldo.userId, userId), eq(userMfaCodigosRespaldo.codigoHash, hash),
        isNull(userMfaCodigosRespaldo.usadoEn),
        sql`exists (select 1 from ${userMfa} where ${userMfa.userId} = ${userId} and ${userMfa.activadoEn} is not null)`))
      .returning({ id: userMfaCodigosRespaldo.id });
    return usado ? { tipo: 'respaldo', restantes: await codigosRestantes(userId) } : null;
  }
  return null;
}

/**
 * Desactivación por el propio usuario (tras reautenticarse). La decide el permiso `perfil.mfa.gestionar` de la ruta, no
 * `exigido` (ADR-0059, addendum 2026-12-11 (b)): con el MFA activo se borra el factor y se retira la exigencia
 * (`exigido=false`), igual que `desactivarPorAdmin`, para que el siguiente login no pida vincular. Conserva la fila.
 */
export async function desactivar(userId: number): Promise<void> {
  const f = await leerFila(userId);
  if (estadoDe(f) !== 'activo') throw new MfaInactivoError();
  await borrarFactor(userId, { retirarExigencia: true });
}

const SIN_FACTOR = {
  secretoCipher: null, secretoIv: null, secretoAuthTag: null, secretoAadNonce: null, secretoKeyVersion: null,
  pendienteCipher: null, pendienteIv: null, pendienteAuthTag: null, pendienteAadNonce: null, pendienteKeyVersion: null,
  pendienteCreadoEn: null, ultimoPaso: null, activadoEn: null,
} as const;

async function borrarFactor(userId: number, opts: { retirarExigencia?: boolean } = {}): Promise<void> {
  await db.transaction(async (tx) => {
    const exigencia = opts.retirarExigencia ? { exigido: false } : {};
    await tx.update(userMfa).set({ ...SIN_FACTOR, ...exigencia, actualizadoEn: new Date() }).where(eq(userMfa.userId, userId));
    await tx.delete(userMfaCodigosRespaldo).where(eq(userMfaCodigosRespaldo.userId, userId));
  });
}

/**
 * Restablecimiento por el administrador (D7; ADR-0059, addendum 2026-12-11 (b)): borra secreto vigente y pendiente,
 * `ultimo_paso` y todos los códigos, cierra las sesiones (`session_invalidated_at`) y deja `exigido=true` SIEMPRE
 * (también si el MFA era autogestionado o no había fila): el siguiente login pide `mfa_vincular`. Upsert en la misma
 * transacción que el cierre de sesiones. `false` si el usuario no existe o está de baja.
 */
export async function restablecer(userId: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [u] = await tx.update(users).set({ sessionInvalidatedAt: new Date() })
      .where(and(eq(users.id, userId), isNull(users.deletedAt))).returning({ id: users.id });
    if (!u) return false;
    const reseteo = { ...SIN_FACTOR, exigido: true, actualizadoEn: new Date() };
    await tx.insert(userMfa).values({ userId, ...reseteo })
      .onConflictDoUpdate({ target: userMfa.userId, set: reseteo });
    await tx.delete(userMfaCodigosRespaldo).where(eq(userMfaCodigosRespaldo.userId, userId));
    return true;
  });
}

/**
 * Desactivación por el administrador (Épica #14706: «usuario o admin puede desactivar»): borra secreto vigente y
 * pendiente, `ultimo_paso` y todos los códigos, y retira la exigencia (`exigido=false`). NO cierra sesiones (decisión
 * humana: desactivar no cierra; restablecer sí). `false` si el usuario no existe o está de baja.
 */
export async function desactivarPorAdmin(userId: number): Promise<boolean> {
  const [u] = await db.select({ id: users.id }).from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt))).limit(1);
  if (!u) return false;
  await db.transaction(async (tx) => {
    await tx.update(userMfa).set({ ...SIN_FACTOR, exigido: false, actualizadoEn: new Date() }).where(eq(userMfa.userId, userId));
    await tx.delete(userMfaCodigosRespaldo).where(eq(userMfaCodigosRespaldo.userId, userId));
  });
  return true;
}

/** Exigencia del administrador (D7). No cierra sesiones: aplica en el próximo login. */
export async function fijarExigencia(userId: number, exigido: boolean): Promise<void> {
  await db.insert(userMfa).values({ userId, exigido })
    .onConflictDoUpdate({ target: userMfa.userId, set: { exigido, actualizadoEn: new Date() } });
}
