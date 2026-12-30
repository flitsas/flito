// FLITO sync — adaptador HTTP del feed incremental de FLIT 2 (HU #13091, Feature #13059).
// Contrato: `docs/integraciones/flit2-api.md` v3.1 §3 (`GET /api/v1/external/tramites/sync`) y §4.
//
// - La base URL sale de `FLIT2_BASE_URL` (repo público: ningún host aquí). Sin ella → `no_configurado`.
// - La llamada va por `conPase` (RN-04 del pase: ante un 401 renueva el pase UNA vez).
// - `cursor` XOR `since`: nunca los dos (el contrato responde 400 `cursor_and_since_exclusive`).
// - Un sobre ≠ 200 o ilegible → `Flit2RespuestaError` con el estado y el código RFC 7807; el cuerpo de
//   FLIT 2 nunca se reenvía ni se loguea. La URL (lleva el cursor) tampoco va al log.
// - Cada ítem pasa por Zod: uno que no cumple el contrato se cuenta en `invalidos` y se salta, en vez
//   de envenenar la página entera.
// - HU #13095 `obtenerUrlAdjunto`: `GET …/tramites/{id}/adjuntos/{adjuntoId}/url`. Cualquier 404 → null.
//   `adjuntoId` vacío, `.` o `..` → null SIN llamar (no se recorren rutas del host de FLIT 2). Ni la
//   ruta pedida (lleva ids) ni la URL firmada de la respuesta van al log.
// - HU #13268 `enviarAdjunto`: `POST …/tramites/{id}/adjuntos` multipart (`tipo` + `file`). No lanza por
//   respuestas de FLIT 2: las clasifica con `clasificarRespuestaAdjunto` (`flit2-adjuntos.ts`). Al log
//   solo van `idFlit2`, `status` y `codigo`: nunca la URL, el cuerpo, `detail` ni el nombre de archivo.

import { createHash } from 'crypto';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';
import { motorYSerieParaVehiculo } from '../runt/vehiculo-motor-serie.js';
import { MAX_DATOS_VEHICULO } from './flit-http.adapter.js';
import { campoFlit } from './flit.port.js';
import { obtenerPase, conPase } from './flit2-pase.service.js';
import { Flit2Error, Flit2NoConfiguradoError, Flit2NoRespondeError, Flit2RespuestaError } from './flit2.errors.js';
import { rawSinPii } from './flit2-mapeo.js';
import { TIPO_LIQUIDACION_IMPUESTO, clasificarRespuestaAdjunto, leerProblema, urlDeEnvioAdjunto } from './flit2-adjuntos.js';
import type {
  ArchivoAdjuntoFlit2, CompradorFlit2, Flit2SyncPort, ItemFlit2, PaginaFlit2, PosicionLectura, ResultadoEnvioAdjunto,
  JerarquiaFlit2, UrlAdjuntoFlit2, VehiculoFlit2,
} from './flit2-sync.port.js';

const log = loggerFor('flito-sync-flit2');

const RUTA_SYNC = '/api/v1/external/tramites/sync';
const TIMEOUT_MS = 30_000;
/** HU #13268: el envío sube hasta 20 MB; más holgura que la lectura. */
const TIMEOUT_ENVIO_MS = 60_000;
/** Ancho de las columnas de `vehicles` que no cubre `MAX_DATOS_VEHICULO`. */
const MAX_VEHICULO = { vin: 17, placa: 10, marca: 50, linea: 50, clase: 50, capacidad: 10 } as const;
/** Bug #14491: año-modelo admitido para `vehicles.year`; fuera de rango → null. */
const RANGO_MODELO_ANO = { min: 1900, max: 2100 } as const;

const texto = z.string().nullish();
const compradorSchema = z.object({
  ordinal: z.number().int().nullish(),
  porcentajeParticipacion: z.number().nullish(),
  rolActor: texto,
  tipoPersona: texto,
  tipoDocumento: texto,
  numeroDocumento: texto,
  nombreCompleto: texto,
  direccion: texto,
  ciudad: texto,
  celular: texto,
  correo: texto,
}).passthrough();

const itemSchema = z.object({
  id: z.string().guid(),
  radicado: z.string().trim().min(1).max(60),
  syncVersion: z.number().int().nonnegative().safe(),
  eliminado: z.boolean().default(false),
  estado: texto,
  tramite: z.object({ familia: texto }).passthrough().nullish(),
  fechaCreacion: texto,
  fechaAprobacion: texto,
  vehiculo: z.object({
    vin: texto,
    placa: texto,
    marca: texto,
    linea: texto,
    carroceria: texto,
    cilindraje: z.number().nullish(),
    cilindrajeTexto: texto,
    numeroMotor: texto,
    numeroSerie: texto,
    tipoServicio: z.object({ codigo: texto, nombre: texto }).passthrough().nullish(),
    // Bug #14491: `unknown` y no tipados a propósito — antes no se validaban, y un tipo inesperado en
    // uno de estos tres volvería inválido un ítem que hoy se acepta. Se normalizan en `aVehiculo`.
    clase: z.unknown().optional(),
    modeloAno: z.unknown().optional(),
    capacidad: z.unknown().optional(),
  }).passthrough().nullish(),
  organismo: z.object({ codigoSecretaria: texto, ciudad: texto, nombre: texto }).passthrough().nullish(),
  compradores: z.array(compradorSchema).nullish(),
  factura: z.object({ adjuntoId: texto }).passthrough().nullish(),
  // Épica #14821 (v3.5): `tipo`, `parentTenantId` y `parentNit` van como `unknown` a propósito: un valor
  // inesperado en ellos NUNCA invalida el ítem; se normalizan en `aJerarquiaFlit2` (mal formado → null).
  companiaGestora: z.object({
    nit: texto, tipo: z.unknown().optional(), parentTenantId: z.unknown().optional(), parentNit: z.unknown().optional(),
  }).passthrough().nullish(),
  // Por confirmar con FLIT 2 (docs/integraciones/flit2-api.md): campos planos opcionales.
  nombreGestor: texto,
  correoGestor: texto,
  // Épica #15142 (v3.6): boolean opcional — ausente no invalida el ítem (feed v3.5).
  tienePrenda: z.boolean().optional(),
  prenda: z.object({ referencia: texto, acreedor: texto }).passthrough().nullish(),
}).passthrough();

/** HU #13095: respuesta 200 del endpoint de la URL del adjunto. */
const urlAdjuntoSchema = z.object({
  url: z.string().url().max(4096),
  expiraEn: texto,
  nombreArchivo: texto,
  contentType: texto,
}).passthrough();

const sobreSchema = z.object({
  items: z.array(z.unknown()),
  nextCursor: z.string().min(1).max(2000),
  hasMore: z.boolean(),
}).passthrough();

const s = (v: string | null | undefined): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/**
 * `campoFlit()` (tres estados, Épica #14713: ausente → `undefined`, vacío → `null`, texto) + tope: lo que no
 * cabe se descarta a `undefined` (misma regla que FLIT 1: truncar cambia el dato, y un dato inválido no borra).
 */
function acotado(v: unknown, max: number, idFlit2: string, campo: string): string | null | undefined {
  const valor = campoFlit(v);
  if (!valor || valor.length <= max) return valor;
  log.warn({ idFlit2, campo, longitud: valor.length, max }, 'valor de FLIT 2 más largo que su columna: se descarta');
  return undefined;
}

/** Entero del contrato (`2026` o `"2026"`); cualquier otra cosa → null. */
function entero(v: unknown): number | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) ? v : null;
  if (typeof v === 'string' && /^\d{1,9}$/.test(v.trim())) return Number(v.trim());
  return null;
}

/** ¿Vacío explícito? `null`, `''` o solo espacios (Épica #14713: limpia la columna). */
const vacioExplicito = (v: unknown): boolean => v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Bug #14491 + Épica #14713: `vehiculo.modeloAno` → `vehicles.year` en tres estados. Ausente → `undefined`;
 * vacío explícito → `null`; entero en rango → el año; no entero o fuera de rango → `undefined` (dato inválido:
 * no borra el guardado).
 */
export function modeloAnoFlit2(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (vacioExplicito(v)) return null;
  const n = entero(v);
  return n !== null && n >= RANGO_MODELO_ANO.min && n <= RANGO_MODELO_ANO.max ? n : undefined;
}

function aVehiculo(v: z.infer<typeof itemSchema>['vehiculo'], idFlit2: string): VehiculoFlit2 | null {
  if (!v) return null;
  // Bug #15288: VIN vacío, blanco o >17 → `vin: null`; el bloque se conserva. El alta stub (sin bloque)
  // la hace `aplicarItem`, no el adaptador. `acotado` ya avisa longitud sin loguear el valor.
  const vin = acotado(v.vin, MAX_VEHICULO.vin, idFlit2, 'vin') ?? null;
  // Épica #14713 (decisión 8): tres estados por campo — ausente → `undefined` (conserva), vacío → `null`
  // (limpia), valor → se escribe. La placa no: `null` = no vino y NO borra la conocida (RN-04).
  const motor = campoFlit(v.numeroMotor);
  const serie = campoFlit(v.numeroSerie);
  const ms = motorYSerieParaVehiculo({ numMotor: motor ?? null, numSerie: serie ?? null }, log);
  return {
    vin,
    placa: acotado(v.placa, MAX_VEHICULO.placa, idFlit2, 'placa') ?? null,
    marca: acotado(v.marca, MAX_VEHICULO.marca, idFlit2, 'marca'),
    linea: acotado(v.linea, MAX_VEHICULO.linea, idFlit2, 'linea'),
    cilindraje: cilindrajeFlit2(v, idFlit2),
    carroceria: acotado(v.carroceria, MAX_DATOS_VEHICULO.carroceria, idFlit2, 'carroceria'),
    // `tipoServicio: null` es vacío explícito; un objeto sin `nombre` no dice nada y conserva.
    tipoServicio: v.tipoServicio === null
      ? null : acotado(v.tipoServicio?.nombre, MAX_DATOS_VEHICULO.tipoServicio, idFlit2, 'tipoServicio'),
    numMotor: motor === undefined ? undefined : ms.numMotor ?? null,
    numSerie: serie === undefined ? undefined : ms.numSerie ?? null,
    clase: acotado(v.clase, MAX_VEHICULO.clase, idFlit2, 'clase'),
    modeloAno: modeloAnoFlit2(v.modeloAno),
    capacidad: capacidadFlit2(v.capacidad, idFlit2),
  };
}

/**
 * Cilindraje: el número manda; si no viene número, el texto. Tres estados (Épica #14713): las dos claves
 * ausentes → `undefined`; vacío explícito (`cilindraje: null` sin texto, o texto vacío) → `null`.
 */
function cilindrajeFlit2(v: NonNullable<z.infer<typeof itemSchema>['vehiculo']>, idFlit2: string): string | null | undefined {
  if (typeof v.cilindraje === 'number') {
    return Number.isFinite(v.cilindraje)
      ? acotado(String(v.cilindraje), MAX_DATOS_VEHICULO.cilindraje, idFlit2, 'cilindraje')
      : undefined;
  }
  if (v.cilindrajeTexto !== undefined) return acotado(v.cilindrajeTexto, MAX_DATOS_VEHICULO.cilindraje, idFlit2, 'cilindraje');
  return v.cilindraje === null ? null : undefined;
}

/**
 * Bug #14491 + Épica #14713: `vehiculo.capacidad` (entero ≥ 0) → texto de `vehicles.pasajeros_sentados`, en tres
 * estados: ausente → `undefined`; vacío explícito → `null`; inválido (negativo, no entero, no cabe) → `undefined`.
 */
function capacidadFlit2(v: unknown, idFlit2: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (vacioExplicito(v)) return null;
  const n = entero(v);
  return n === null || n < 0 ? undefined : acotado(String(n), MAX_VEHICULO.capacidad, idFlit2, 'capacidad');
}

function aComprador(c: z.infer<typeof compradorSchema>, i: number): CompradorFlit2 {
  return {
    ordinal: c.ordinal ?? i + 1,
    porcentajeParticipacion: c.porcentajeParticipacion ?? null,
    rolActor: c.rolActor ?? 'comprador',
    tipoPersona: c.tipoPersona ?? null,
    tipoDocumento: c.tipoDocumento ?? null,
    numeroDocumento: c.numeroDocumento ?? null,
    nombreCompleto: c.nombreCompleto ?? null,
    direccion: c.direccion ?? null,
    ciudad: c.ciudad ?? null,
    celular: c.celular ?? null,
    correo: c.correo ?? null,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidONull = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v.trim()) ? v.trim().toLowerCase() : null);
const tieneClave = (o: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Épica #14821 (RN-JER-3). `companiaGestora` crudo → jerarquía, o null si el feed no la informa (v3.4: sin la
 * clave `parentTenantId` ni `tipo`) o el tenant no trae uuid válido. NUNCA lanza ni invalida el ítem: un valor
 * mal formado se normaliza a null. Clave `parentTenantId` presente con `null` = sin padre (informa); presente
 * con un valor que no es uuid = no se puede fiar de él, no informa (no desvincula por un dato feo). Exportada para el test.
 */
export function aJerarquiaFlit2(cg: unknown): JerarquiaFlit2 | null {
  if (!cg || typeof cg !== 'object' || Array.isArray(cg)) return null;
  const o = cg as Record<string, unknown>;
  const clavePadre = tieneClave(o, 'parentTenantId');
  if (!clavePadre && !tieneClave(o, 'tipo')) return null;
  const tenantId = uuidONull(o.tenantId);
  if (!tenantId) return null;
  const str = (v: unknown): string | null => (typeof v === 'string' ? s(v) : null);
  const parentTenantId = uuidONull(o.parentTenantId);
  const padreInformado = clavePadre && (o.parentTenantId === null || parentTenantId !== null);
  return {
    tenantId,
    nit: str(o.nit),
    nombre: str(o.nombre),
    tipo: str(o.tipo),
    padreInformado,
    parentTenantId: padreInformado ? parentTenantId : null,
    parentNit: padreInformado && parentTenantId ? str(o.parentNit) : null,
  };
}

/** Ítem crudo → `ItemFlit2`, o null si no cumple el contrato (se cuenta como inválido). */
export function aItemFlit2(crudo: unknown): ItemFlit2 | null {
  const p = itemSchema.safeParse(crudo);
  if (!p.success) return null;
  const it = p.data;
  const org = it.organismo;
  return {
    idFlit2: it.id.toLowerCase(),
    radicado: it.radicado,
    syncVersion: it.syncVersion,
    eliminado: it.eliminado,
    estado: it.estado ?? '',
    familia: it.tramite?.familia ?? null,
    fechaCreacion: it.fechaCreacion ?? null,
    fechaAprobacion: it.fechaAprobacion ?? null,
    vehiculo: aVehiculo(it.vehiculo, it.id),
    organismo: org ? { codigoSecretaria: s(org.codigoSecretaria), ciudad: s(org.ciudad), nombre: s(org.nombre) } : null,
    companiaNit: s(it.companiaGestora?.nit),
    companiaGestora: aJerarquiaFlit2((crudo as Record<string, unknown>).companiaGestora),
    nombreGestor: campoFlit(it.nombreGestor),
    correoGestor: campoFlit(it.correoGestor),
    tienePrenda: it.tienePrenda,
    prenda: it.tienePrenda === true
      ? { referencia: s(it.prenda?.referencia), acreedor: s(it.prenda?.acreedor) }
      : it.tienePrenda === false ? null : undefined,
    facturaAdjuntoId: s(it.factura?.adjuntoId),
    compradores: (it.compradores ?? []).map(aComprador),
    raw: rawSinPii(crudo as Record<string, unknown>),
  };
}

/** Código RFC 7807 de FLIT 2, solo si tiene forma de código (mismo criterio que el pase). */
async function codigoDeProblema(res: Response): Promise<string | null> {
  try {
    const cuerpo = await res.json() as Record<string, unknown>;
    for (const campo of ['code', 'error', 'type', 'title']) {
      const valor = cuerpo?.[campo];
      if (typeof valor !== 'string') continue;
      const codigo = valor.split('/').pop() ?? '';
      if (/^[a-z_]{1,40}$/.test(codigo)) return codigo;
    }
  } catch { /* cuerpo vacío o no JSON: manda el estado HTTP */ }
  return null;
}

/**
 * `Retry-After` en segundos enteros (el contrato v3.1 lo manda así) o como fecha HTTP; null si falta o
 * no se entiende. Exportada para el test. Quien la usa decide el valor por defecto (HU #13092, AC4).
 */
export function segundosRetryAfter(cabecera: string | null, ahora: Date = new Date()): number | null {
  if (!cabecera || !cabecera.trim()) return null;
  const n = Number(cabecera.trim());
  const segundos = Number.isFinite(n) ? n : Math.ceil((Date.parse(cabecera) - ahora.getTime()) / 1000);
  return Number.isFinite(segundos) && segundos >= 0 ? Math.ceil(segundos) : null;
}

/** URL de la página: `cursor` XOR `since`. Exportada para el test. */
export function urlDePagina(base: string, pos: PosicionLectura, pageSize: number): URL {
  const url = new URL(RUTA_SYNC, base);
  if ('cursor' in pos) url.searchParams.set('cursor', pos.cursor);
  else url.searchParams.set('since', pos.since.toISOString());
  url.searchParams.set('pageSize', String(pageSize));
  return url;
}

/**
 * HU #13095. URL del endpoint del adjunto, o null si `adjuntoId` no es un segmento seguro (vacío, `.`
 * o `..`: `encodeURIComponent` no escapa el punto y `new URL` normalizaría `..`). Exportada para el test.
 */
export function urlDeAdjunto(base: string, idFlit2: string, adjuntoId: string): URL | null {
  const adj = adjuntoId.trim();
  const id = idFlit2.trim();
  if (!adj || adj === '.' || adj === '..' || !id || id === '.' || id === '..') return null;
  return new URL(`/api/v1/external/tramites/${encodeURIComponent(id)}/adjuntos/${encodeURIComponent(adj)}/url`, base);
}

export function crearFlit2SyncHttp(): Flit2SyncPort {
  const base = (): string => {
    if (!env.FLIT2_BASE_URL) throw new Flit2NoConfiguradoError();
    return env.FLIT2_BASE_URL;
  };

  return {
    async verificarAcceso() {
      base();
      const pase = await obtenerPase();
      return { conPii: pase.conPii };
    },

    async leerPagina(pos, pageSize): Promise<PaginaFlit2> {
      const url = urlDePagina(base(), pos, pageSize);
      let res: Response;
      // HU #13094: el scope del pase con que salió ESTA página (un pase renovado a mitad puede traer otro).
      let conPii: boolean | undefined;
      try {
        res = await conPase((pase) => { conPii = pase.conPii; return fetch(url, {
          headers: { Authorization: pase.authorization.unwrap(), Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }); });
      } catch (e) {
        // Sin acceso, rechazado, bloqueado…: los lanza el pase y se propagan tal cual.
        if (e instanceof Flit2Error) throw e;
        // Solo el nombre del fallo: el mensaje podría arrastrar la URL con el cursor.
        log.warn({ causa: e instanceof Error ? e.name : typeof e }, 'FLIT 2 no respondió a la lectura de trámites');
        throw new Flit2NoRespondeError();
      }

      if (res.status !== 200) {
        const codigo = await codigoDeProblema(res);
        const reintentarEnS = res.status === 429 ? segundosRetryAfter(res.headers.get('retry-after')) : null;
        log.warn({ status: res.status, codigo, reintentarEnS }, 'FLIT 2 rechazó la lectura de trámites');
        throw new Flit2RespuestaError(res.status, codigo, reintentarEnS);
      }

      let cuerpo: unknown;
      try {
        cuerpo = await res.json();
      } catch {
        log.warn('FLIT 2 respondió 200 a la lectura con un cuerpo que no es JSON');
        throw new Flit2RespuestaError(200, null);
      }
      const sobre = sobreSchema.safeParse(cuerpo);
      if (!sobre.success) {
        log.warn('FLIT 2 respondió 200 a la lectura con un sobre que no cumple el contrato');
        throw new Flit2RespuestaError(200, null);
      }

      const items: ItemFlit2[] = [];
      let invalidos = 0;
      for (const crudo of sobre.data.items) {
        const item = aItemFlit2(crudo);
        if (item) items.push(item);
        else invalidos += 1;
      }
      if (invalidos > 0) log.warn({ invalidos }, 'ítems de FLIT 2 que no cumplen el contrato: se saltan');
      return { items, invalidos, nextCursor: sobre.data.nextCursor, hasMore: sobre.data.hasMore, conPii };
    },

    async obtenerUrlAdjunto(idFlit2, adjuntoId): Promise<UrlAdjuntoFlit2 | null> {
      const url = urlDeAdjunto(base(), idFlit2, adjuntoId);
      if (!url) {
        log.warn({ idFlit2 }, 'adjunto de FLIT 2 con identificador no válido: no se pide');
        return null;
      }
      let res: Response;
      try {
        res = await conPase((pase) => fetch(url, {
          headers: { Authorization: pase.authorization.unwrap(), Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }));
      } catch (e) {
        if (e instanceof Flit2Error) throw e;
        // Solo el nombre: el mensaje de fetch puede arrastrar la ruta con los ids.
        log.warn({ idFlit2, causa: e instanceof Error ? e.name : typeof e }, 'FLIT 2 no respondió a la URL del adjunto');
        throw new Flit2NoRespondeError();
      }

      if (res.status === 404) {
        // Cualquier 404 (trámite, adjunto o de otro trámite): no disponible. No se ramifica por `code`.
        const codigo = await codigoDeProblema(res);
        log.warn({ idFlit2, status: 404, codigo }, 'FLIT 2 no tiene el adjunto pedido');
        return null;
      }
      if (res.status !== 200) {
        const codigo = await codigoDeProblema(res);
        const reintentarEnS = res.status === 429 ? segundosRetryAfter(res.headers.get('retry-after')) : null;
        log.warn({ idFlit2, status: res.status, codigo, reintentarEnS }, 'FLIT 2 rechazó la URL del adjunto');
        throw new Flit2RespuestaError(res.status, codigo, reintentarEnS);
      }

      let cuerpo: unknown;
      try {
        cuerpo = await res.json();
      } catch {
        log.warn({ idFlit2 }, 'FLIT 2 respondió 200 a la URL del adjunto con un cuerpo que no es JSON');
        throw new Flit2RespuestaError(200, null);
      }
      const r = urlAdjuntoSchema.safeParse(cuerpo);
      if (!r.success) {
        log.warn({ idFlit2 }, 'FLIT 2 respondió 200 a la URL del adjunto fuera de contrato');
        throw new Flit2RespuestaError(200, null);
      }
      return {
        url: r.data.url,
        contentType: s(r.data.contentType),
        nombreArchivo: s(r.data.nombreArchivo),
        expiraEn: s(r.data.expiraEn),
      };
    },

    async enviarAdjunto(idFlit2: string, archivo: ArchivoAdjuntoFlit2): Promise<ResultadoEnvioAdjunto> {
      const url = urlDeEnvioAdjunto(base(), idFlit2);
      if (!url) {
        log.warn({ idFlit2 }, 'trámite de FLIT 2 con identificador no válido: el adjunto no se envía');
        return { tipo: 'definitivo', motivo: 'procedure_not_found', status: null };
      }
      const sha256Local = createHash('sha256').update(archivo.bytes).digest('hex');
      let res: Response;
      try {
        // El cuerpo se arma en cada llamada: `conPase` puede repetirla una vez tras renovar ante 401.
        res = await conPase((pase) => {
          const form = new FormData();
          form.append('tipo', TIPO_LIQUIDACION_IMPUESTO);
          form.append('file', new Blob([new Uint8Array(archivo.bytes)], { type: archivo.contentType }), archivo.nombreArchivo);
          return fetch(url, {
            method: 'POST',
            headers: { Authorization: pase.authorization.unwrap(), Accept: 'application/json' },
            body: form,
            redirect: 'error',
            signal: AbortSignal.timeout(TIMEOUT_ENVIO_MS),
          });
        });
      } catch (e) {
        // Errores del pase (sin acceso, rechazado, bloqueado…): los trata el cron como pausa global.
        if (e instanceof Flit2Error) throw e;
        log.warn({ idFlit2, causa: e instanceof Error ? e.name : typeof e }, 'FLIT 2 no respondió al envío del adjunto');
        return { tipo: 'reintentable', codigo: 'red', status: null };
      }

      let resultado: ResultadoEnvioAdjunto;
      if (res.status === 200 || res.status === 201) {
        let cuerpo: unknown = null;
        try { cuerpo = await res.json(); } catch { /* ilegible: lo clasifica como respuesta_invalida */ }
        resultado = clasificarRespuestaAdjunto(res.status, null, null, { cuerpo, sha256Local });
      } else {
        const problema = await leerProblema(res);
        const retryAfter = res.status === 429 ? segundosRetryAfter(res.headers.get('retry-after')) : null;
        resultado = clasificarRespuestaAdjunto(res.status, problema, retryAfter);
      }
      const codigo = resultado.tipo === 'reintentable' || resultado.tipo === 'pausa' ? resultado.codigo
        : resultado.tipo === 'definitivo' ? resultado.motivo : resultado.tipo;
      if (resultado.tipo === 'enviado') log.info({ idFlit2, status: res.status, codigo }, 'adjunto enviado a FLIT 2');
      else log.warn({ idFlit2, status: res.status, codigo }, 'FLIT 2 no aceptó el adjunto');
      return resultado;
    },
  };
}
