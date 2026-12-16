// FLITO torre de control por cliente — servicio del enlace sin login (Épica #14682, ADR-0058).
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.1 (contrato admin), §6 (modelo) y §7 (seguridad).
//
// Reglas de negocio:
//   RN-1   Un enlace por cliente (`uq_flito_torre_cliente_enlaces_cliente`). Activar un enlace que ya existe conserva el
//          mismo token: la url que el cliente ya tiene sigue sirviendo.
//   RN-2   El token es un secreto de 256 bits (`randomBytes(32)` en base64url). Se guarda cifrado con `encryptSecret`
//          (AES-256-GCM, clave `RNDC_ENC_KEY`, igual que `rndc_credenciales`) para que el admin pueda volver a ver la url,
//          y su SHA-256 en hex para el lookup de la vista pública. Regenerar emite un token nuevo y el anterior deja de
//          resolver de inmediato.
//   RN-12  Inactivar NO borra el enlace: solo apaga `activa`. Reactivar devuelve la misma url.
//
// ADR-0058: la vista pública (B2) resuelve el enlace con `resolverEnlacePorToken`, SIN caché (activar, inactivar y
// regenerar tienen efecto inmediato). Un cliente desactivado (`clients.active=false`) sigue siendo gestionable por el admin
// y la vista pública lo muestra como «inactiva» (`clienteActivo`); un cliente borrado da 404.
//
// Ley 1581 / secretos: ni el token, ni su hash, ni la url salen en logs, `audit()` ni mensajes de error. Este archivo no
// loguea nada; la ruta audita con `{ clienteId, enlaceId }` (ver `eventoAuditoria`).
import crypto from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { EnlaceTorreClienteDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoTorreClienteEnlaces as t } from '../../db/schema.js';
import { env } from '../../config/env.js';
import { decryptSecret, encryptSecret, newUuid, type AadParts } from '../../shared/utils/crypto.js';
import { ClienteNoEncontradoError, obtenerFicha } from '../flito-jerarquia/flito-jerarquia.service.js';

export { ClienteNoEncontradoError };

/** 409: se pidió regenerar un enlace que nunca se activó. */
export class EnlaceInexistenteError extends Error {
  readonly status = 409;
  readonly codigo = 'ENLACE_INEXISTENTE';
  constructor() {
    super('El cliente aún no tiene enlace de torre.');
    this.name = 'EnlaceInexistenteError';
  }
}

/** 32 bytes en base64url sin relleno: siempre 43 caracteres de `[A-Za-z0-9_-]`. */
const BYTES_TOKEN = 32;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const AAD_TABLA = 'flito_torre_cliente_enlaces';
const AAD_COLUMNA = 'token';

export type FilaEnlace = typeof t.$inferSelect;
type NuevaFila = typeof t.$inferInsert;
type CambiosFila = Partial<Pick<NuevaFila,
  'activa' | 'tokenHash' | 'tokenCipher' | 'tokenIv' | 'tokenAuthTag' | 'aadNonce' | 'keyVersion' | 'actualizadoPor' | 'actualizadoEn' | 'regeneradoEn'>>;

export type EventoEnlace = 'crear' | 'activar' | 'inactivar' | 'regenerar';

/** Resultado de una mutación: el DTO para la respuesta y, si se escribió una fila, el evento para `audit()`. */
export interface ResultadoMutacion {
  dto: EnlaceTorreClienteDto;
  evento: { tipo: EventoEnlace; enlaceId: string } | null;
}

/** Lo que B2 necesita para servir la vista pública. Sin el token ni su hash. */
export interface EnlaceResuelto {
  enlaceId: string;
  clienteId: number;
  activa: boolean;
  clienteActivo: boolean;
}

/**
 * Acceso a datos. Es un objeto (no funciones sueltas) para que los tests puedan sustituirlo con `vi.spyOn` sin
 * reemplazar la lógica del servicio. Solo Drizzle con parámetros.
 */
export const repoEnlaces = {
  async buscarPorCliente(clienteId: number): Promise<FilaEnlace | null> {
    const [fila] = await db.select().from(t).where(eq(t.clienteId, clienteId)).limit(1);
    return fila ?? null;
  },
  /** INSERT … ON CONFLICT (cliente_id): si otra petición lo creó a la vez, gana la fila existente y solo se activa (RN-1). */
  async insertarOActivar(valores: NuevaFila): Promise<FilaEnlace> {
    const [fila] = await db.insert(t).values(valores)
      .onConflictDoUpdate({
        target: t.clienteId,
        set: { activa: true, actualizadoPor: valores.actualizadoPor ?? null, actualizadoEn: new Date() },
      })
      .returning();
    return fila;
  },
  async actualizar(id: string, cambios: CambiosFila): Promise<FilaEnlace> {
    const [fila] = await db.update(t).set(cambios).where(eq(t.id, id)).returning();
    return fila;
  },
  async buscarPorHash(tokenHash: string): Promise<EnlaceResuelto | null> {
    const [fila] = await db.select({ enlaceId: t.id, clienteId: t.clienteId, activa: t.activa, clienteActivo: clients.active })
      .from(t)
      .innerJoin(clients, eq(clients.id, t.clienteId))
      .where(and(eq(t.tokenHash, tokenHash), isNull(clients.deletedAt)))
      .limit(1);
    if (!fila) return null;
    return { enlaceId: fila.enlaceId, clienteId: fila.clienteId, activa: fila.activa, clienteActivo: fila.clienteActivo !== false };
  },
};

const aad = (clienteId: number, aadNonce: string): AadParts => ({
  table: AAD_TABLA, column: AAD_COLUMNA, empresaNit: `cliente:${clienteId}`, aadNonce,
});

const hashToken = (token: string): string => crypto.createHash('sha256').update(token, 'utf8').digest('hex');

/** Token nuevo con su hash y su cifrado (aad_nonce nuevo en cada emisión). */
function emitirToken(clienteId: number) {
  const token = crypto.randomBytes(BYTES_TOKEN).toString('base64url');
  const aadNonce = newUuid();
  const bundle = encryptSecret(token, aad(clienteId, aadNonce));
  return {
    tokenHash: hashToken(token),
    tokenCipher: bundle.cipher,
    tokenIv: bundle.iv,
    tokenAuthTag: bundle.authTag,
    aadNonce,
    keyVersion: bundle.keyVersion,
  };
}

function urlDe(fila: FilaEnlace): string {
  const token = decryptSecret(
    { cipher: fila.tokenCipher, iv: fila.tokenIv, authTag: fila.tokenAuthTag, keyVersion: fila.keyVersion },
    aad(fila.clienteId, fila.aadNonce),
  );
  return `${env.PUBLIC_URL.replace(/\/+$/, '')}/torre-cliente#${token}`;
}

/**
 * Alcance informativo (ADR-0054): una cabeza de concesión incluye a sus hijas vinculadas. Sale de la ficha de
 * `flito-jerarquia` (no se reescribe SQL de concesión). Lanza `ClienteNoEncontradoError` si el cliente no existe o está
 * borrado, por eso cada operación lo resuelve primero.
 */
async function alcanceDe(clienteId: number): Promise<EnlaceTorreClienteDto['alcance']> {
  const ficha = await obtenerFicha(clienteId);
  const esCabeza = ficha.posicion === 'cabeza';
  return { esCabeza, companias: esCabeza ? 1 + ficha.hijos.length : 1 };
}

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

function aDto(clienteId: number, fila: FilaEnlace | null, alcance: EnlaceTorreClienteDto['alcance']): EnlaceTorreClienteDto {
  if (!fila) {
    return { clienteId, existe: false, activa: false, url: null, creadoEn: null, actualizadoEn: null, regeneradoEn: null, alcance };
  }
  return {
    clienteId,
    existe: true,
    activa: fila.activa,
    url: urlDe(fila),
    creadoEn: iso(fila.creadoEn),
    actualizadoEn: iso(fila.actualizadoEn),
    regeneradoEn: iso(fila.regeneradoEn),
    alcance,
  };
}

/** Estado del enlace del cliente. `existe:false` y `url:null` si nunca se activó. 404 si el cliente no existe o está borrado. */
export async function obtenerEnlace(clienteId: number): Promise<EnlaceTorreClienteDto> {
  const alcance = await alcanceDe(clienteId);
  return aDto(clienteId, await repoEnlaces.buscarPorCliente(clienteId), alcance);
}

/**
 * Activa o inactiva el enlace. El primer `activa:true` lo crea (lazy); si ya existe solo cambia `activa` y el token se
 * conserva (RN-1, RN-12). `activa:false` sin enlace es idempotente: no crea nada y no hay evento.
 */
export async function cambiarEstadoEnlace(clienteId: number, activa: boolean, actorUserId: number): Promise<ResultadoMutacion> {
  const alcance = await alcanceDe(clienteId);
  const actual = await repoEnlaces.buscarPorCliente(clienteId);

  if (!actual) {
    if (!activa) return { dto: aDto(clienteId, null, alcance), evento: null };
    const emitido = emitirToken(clienteId);
    const fila = await repoEnlaces.insertarOActivar({
      clienteId, activa: true, ...emitido, creadoPor: actorUserId, actualizadoPor: actorUserId,
    });
    // Si otra petición lo creó a la vez, la fila devuelta conserva SU token: para la auditoría es una activación.
    const tipo: EventoEnlace = fila.tokenHash === emitido.tokenHash ? 'crear' : 'activar';
    return { dto: aDto(clienteId, fila, alcance), evento: { tipo, enlaceId: fila.id } };
  }

  const fila = await repoEnlaces.actualizar(actual.id, { activa, actualizadoPor: actorUserId, actualizadoEn: new Date() });
  return { dto: aDto(clienteId, fila, alcance), evento: { tipo: activa ? 'activar' : 'inactivar', enlaceId: fila.id } };
}

/**
 * Emite un token nuevo y marca `regenerado_en`; el anterior deja de resolver. No cambia `activa`.
 * `EnlaceInexistenteError` (409) si el enlace nunca se activó.
 */
export async function regenerarEnlace(clienteId: number, actorUserId: number): Promise<ResultadoMutacion> {
  const alcance = await alcanceDe(clienteId);
  const actual = await repoEnlaces.buscarPorCliente(clienteId);
  if (!actual) throw new EnlaceInexistenteError();
  const ahora = new Date();
  const fila = await repoEnlaces.actualizar(actual.id, {
    ...emitirToken(clienteId), actualizadoPor: actorUserId, actualizadoEn: ahora, regeneradoEn: ahora,
  });
  return { dto: aDto(clienteId, fila, alcance), evento: { tipo: 'regenerar', enlaceId: fila.id } };
}

/**
 * Lookup de la vista pública (B2), sin caché. Un token con forma distinta a la emitida devuelve null sin consultar la BD.
 * null también si no hay enlace con ese hash o su cliente está borrado. La decisión de mostrar «inactiva» (enlace
 * inactivo o `clienteActivo:false`) es de quien llama.
 */
export async function resolverEnlacePorToken(token: unknown): Promise<EnlaceResuelto | null> {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
  return repoEnlaces.buscarPorHash(hashToken(token));
}

/** Detalle de `audit()`: solo ids, nunca el token, su hash ni la url. */
export function eventoAuditoria(clienteId: number, evento: { tipo: EventoEnlace; enlaceId: string }) {
  return {
    action: evento.tipo === 'crear' ? ('create' as const) : ('update' as const),
    resource: 'torre_cliente.enlace',
    resourceId: evento.enlaceId,
    detail: JSON.stringify({ evento: `torre_cliente.enlace.${evento.tipo}`, clienteId, enlaceId: evento.enlaceId }),
  };
}
