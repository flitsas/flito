// FLITO — el ZIP de soportes de las tres superficies (Feature #11908, HU #11910).
//
// Tres pantallas —SOAT, Impuestos y Gestión de trámites— marcan registros y se llevan sus
// documentos en un solo archivo. Lo que cambia entre ellas es QUIÉN entra, QUÉ ids son y QUÉ tipos
// se pueden pedir; eso vive en cada módulo y no aquí. Lo que NO puede cambiar es cómo se resuelven
// las entradas, cómo se nombran, cómo se desempatan y cuándo se decide que no hay nada que entregar:
// tres copias de eso divergen en el primer cambio y el síntoma sería que el mismo botón produce
// nombres distintos según la pantalla.
//
// ── El orden es el contrato, y es lo que corrige el molde heredado ───────────────────────────────
//
// El zip anterior (`POST /flito/impuestos/facturas-venta/zip`, retirado por esta HU) escribía las
// cabeceras y hacía `pipe(res)` ANTES del bucle. Consecuencia: el archivo empezaba a salir sin saber
// si iba a contener algo, y una selección sin soportes producía un ZIP VÁLIDO Y VACÍO de 22 bytes
// que el usuario abre y no entiende. Aquí el orden está invertido y no es una preferencia de estilo:
//
//   1. resolver las entradas (consultas por LOTE, ninguna por id)
//   2. si no hay ninguna → 409 (AC6). Si la suma de bytes se pasa → 422
//   2b. (Trámites e Impuestos, HU #12817) consolidar un PDF por registro en disco temporal
//       (`soportes-zip-consolidar.ts`): 409 si nada es legible, 422 si los bytes REALES se pasan
//   3. rastro PII + bitácora
//   4. recién entonces cabeceras, `archiver` y `pipe`
//
// `resolverEntradasZip()` o devuelve entradas o lanza; quien escriba una ruta no puede invertirlo
// aunque quiera, porque `emitirZipSoportes()` necesita una lista que solo existe si el paso 2 pasó.
//
// ── Lo que NO vive aquí ──────────────────────────────────────────────────────────────────────────
//
// La FRONTERA. Cada módulo entrega una lista de registros YA AUTORIZADA (`RegistroZip[]`) porque las
// tres fronteras son distintas —proveedor, organismo, nada— y reimplementarlas fuera de
// `condicionesCola` / `condicionesColaImpuestos` es la vía por la que un gestor acaba descargando lo
// de otro. Este archivo no sabe quién pidió el ZIP y no recibe `req`.

import archiver from 'archiver';
import rateLimit from 'express-rate-limit';
import { Readable } from 'node:stream';
import type { Response } from 'express';
import { and, inArray } from 'drizzle-orm';
import {
  CABECERAS_ZIP_SOPORTES, CODIGO_ZIP_DEMASIADO_GRANDE, CODIGO_ZIP_DEMASIADOS_REGISTROS,
  CODIGO_ZIP_SIN_SOPORTES, ORDEN_TIPOS_SOPORTE_ZIP, TipoSoporte, TipoSoporteZip,
  ZIP_SOPORTES_MAX_REGISTROS, type TipoZipTorreCliente,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoSoportes } from '../../db/schema.js';
import { env } from '../../config/env.js';
import { loggerFor } from '../logger.js';
import { logPiiAccess } from '../pii-audit.js';
import { makeStore, userOrIpKey } from '../middleware/rateLimiter.js';
import { getEntityDocumentStream } from '../../services/storage.js';
import { getFlitAdapter } from '../../modules/flito-sync/flit.adapter.js';
import { TZ_COLOMBIA } from '../utils/fecha-rango.js';
import { soporteVigente } from './soporte-vigente.js';
import { TIPO_SOPORTE_DERECHO_TRAMITE } from './soportes-publicos.js';
import { CUPO_DOCUMENTO_LOGISTICA_BYTES, actasEntregaDeLote } from './soportes-zip-logistica.js';

const log = loggerFor('soportes-zip');

/**
 * Cuántos registros admite UNA petición de ZIP.
 *
 * No es el presupuesto —ese va en bytes, `FLITO_ZIP_SOPORTES_MAX_BYTES`— sino la forma del cuerpo:
 * un array sin cota se convierte en un `IN (…)` sin cota. El 422 por bytes decide si el lote CABE;
 * esto decide si la petición es razonable antes de tocar la base.
 *
 * El número vive en shared-types desde que la pantalla tiene que poder avisar antes de mandar nada;
 * aquí se reexporta con el nombre corto que ya usan las tres rutas.
 */
export const TOPE_IDS_ZIP = ZIP_SOPORTES_MAX_REGISTROS;

/**
 * Un registro YA AUTORIZADO por su módulo, con lo que hace falta para nombrar y para anclar.
 *
 * `placa` y los dos campos del organismo son lo que construye el nombre del AC5. Las tres anclas son
 * lo que dice DÓNDE están sus documentos; lo que venga en `null` simplemente no aporta entradas, y
 * eso es correcto y silencioso: el ZIP no responde por id (ver `resolverEntradasZip`).
 */
export interface RegistroZip {
  /** El id de la superficie (SOAT, impuesto o trámite). Ordena y desempata; no se publica. */
  registroId: string;
  placa: string | null;
  organismoAlias: string | null;
  organismoCodigo: string | null;
  /** Para el orden determinista entre registros. */
  createdAt: Date;
  /** Ancla de `factura_soat` (`flito_soportes.soat_id`). */
  soatId?: string | null;
  /** Ancla del recibo (`flito_soportes.impuesto_id`). */
  impuestoId?: string | null;
  /** Ancla de la factura de venta de FLIT (`flito_tramites.factura_venta_flit_id`, S3 de FLIT). */
  facturaVentaFlitId?: string | null;
  /** Bug #13230: `'flit2'` pide la factura al puerto de FLIT 2 con `idFlit2`; si no, FLIT 1. */
  fuente?: string | null;
  idFlit2?: string | null;
  /** Épica #14682 §13.7: ancla de `derecho_transito` (`flito_soportes.derecho_id` = `flito_derechos_tramite.id`). */
  derechoId?: string | null;
  /** Épica #14682 §13.7: ancla de `logistica_entrega` (actas vía `flito_logistica_documentos.tramite_id`); no es `registroId`. */
  tramiteId?: string | null;
}

/**
 * Todo desenlace del ZIP que la PANTALLA tiene que saber distinguir.
 *
 * Existe la clase base por un motivo concreto y ya vivido en este archivo: los tres códigos se
 * mapean a HTTP en el `catch` de CADA una de las tres rutas, y con `instanceof` uno por uno, añadir
 * un cuarto obligaba a acordarse en tres sitios. La consecuencia de olvidarse en uno no es un 500:
 * es que ese error cae en la rama genérica, sale SIN `codigo`, y la pantalla enseña «no se pudo
 * generar el archivo, avisa a soporte». Eso ya pasó —es el defecto que trae el tope de registros a
 * esta ronda—, y con un solo `instanceof ZipError` no puede volver a pasar.
 *
 * `status` y `codigo` son del error y no de la ruta: el mismo desenlace no puede ser 409 en SOAT y
 * 422 en Impuestos.
 */
export abstract class ZipError extends Error {
  abstract readonly codigo: string;
  abstract readonly status: number;
}

/**
 * Ninguno de los registros marcados tiene el tipo pedido (AC6).
 *
 * **409 y no 200 con un ZIP vacío**, que es lo que hacía el molde: un archivo válido de 22 bytes no
 * es una respuesta, es un usuario abriendo una carpeta vacía sin saber por qué. Y **no dice cuántos
 * quedaron fuera ni por qué**: publicar «3 de 40 no eran tuyos» convertiría el ZIP en un oráculo de
 * pertenencia. El mensaje es el mismo tanto si el registro no existe, como si no es de este actor,
 * como si simplemente no tiene ese documento.
 */
export class ZipSinSoportesError extends ZipError {
  readonly codigo = CODIGO_ZIP_SIN_SOPORTES;
  readonly status = 409;

  constructor() {
    super('Ninguno de los registros seleccionados tiene el documento que pediste. '
      + 'Revisa la selección o el tipo de documento y vuelve a intentarlo.');
    this.name = 'ZipSinSoportesError';
  }
}

/**
 * La suma de bytes del lote se pasa del presupuesto. Es el error **POR PESO**.
 *
 * Mismo gesto que `ExportColaDemasiadoGrandeError`: 422 porque la petición está bien formada y el
 * filtro es legítimo —lo que no cabe es el RESULTADO—, y el mensaje dice el TOPE y no cuánto pesaba
 * la selección, que sería un contador de bytes por filtro.
 *
 * ⚠️ **Distinto de {@link ZipDemasiadosRegistrosError}, y el mensaje lo dice.** Aquí el usuario puede
 * tener marcadas tres filas y chocar igual porque sus documentos son enormes; la salida es quitar
 * esos, no «marcar menos». Decirle «marca menos registros» sería mandarle a probar a ciegas.
 */
export class ZipDemasiadoGrandeError extends ZipError {
  readonly codigo = CODIGO_ZIP_DEMASIADO_GRANDE;
  readonly status = 422;

  constructor(topeBytes: number) {
    super(`Los documentos seleccionados pesan más de los ${Math.floor(topeBytes / 1024 / 1024)} MB `
      + 'que admite una descarga. Quita de la selección los registros con documentos más pesados '
      + 'y vuelve a intentarlo.');
    this.name = 'ZipDemasiadoGrandeError';
  }
}

/**
 * Se marcaron más registros de los que admite una petición. Es el error **POR CANTIDAD**.
 *
 * ── Por qué 400 y no 422 ─────────────────────────────────────────────────────────────────────────
 *
 * El 422 de arriba dice «tu petición es legítima y el resultado no cabe». Este dice «esta petición
 * no se debe intentar», que es el mismo criterio con el que `TOPE_LOTE_CERTIFICACION` eligió su 400.
 * La diferencia importa: el 422 se descubre después de consultar la base, y este se decide antes de
 * tocarla.
 *
 * ── Por qué no basta con el `.max()` de Zod ──────────────────────────────────────────────────────
 *
 * Porque un 400 de Zod sale sin `codigo` y la pantalla no puede distinguirlo de «el cuerpo está mal
 * formado»: el usuario que marca 120 filas —lo más fácil de hacer sin querer en una tabla con
 * «seleccionar todo»— recibía «no se pudo generar el archivo, avisa a soporte». El tope se
 * comprueba a mano justo después del parseo para poder responder con código y con el número dentro.
 *
 * El TOPE viaja en el mensaje para que el cliente lo haga eco sin estar compilado contra la misma
 * versión de shared-types. Lo que NO viaja es cuántos mandó: eso ya lo sabe él.
 */
export class ZipDemasiadosRegistrosError extends ZipError {
  readonly codigo = CODIGO_ZIP_DEMASIADOS_REGISTROS;
  readonly status = 400;

  constructor(tope: number) {
    super(`Solo se pueden descargar los documentos de ${tope} registros a la vez. `
      + 'Marca menos filas y vuelve a intentarlo.');
    this.name = 'ZipDemasiadosRegistrosError';
  }
}

/**
 * El tope de registros, comprobado en un solo sitio para las tres rutas.
 *
 * Se llama desde la ruta y no desde `resolverEntradasZip` a propósito: tiene que decidir **antes de
 * la consulta de frontera**, que es la primera que toca la base. Metido dentro del resolutor, un
 * lote de 100 000 ids ya habría emitido su `IN (…)`.
 */
export function comprobarTopeRegistrosZip(ids: readonly unknown[]): void {
  if (ids.length > TOPE_IDS_ZIP) throw new ZipDemasiadosRegistrosError(TOPE_IDS_ZIP);
}

/** Un documento listo para entrar en el archivo, con su nombre ya desempatado. */
export interface EntradaZip {
  /**
   * `PLACA`, ya con el sufijo `-2`/`-3` si hubo colisión. **Sin extensión**: la de la
   * factura de FLIT no se sabe hasta abrir la respuesta, y el desempate no puede depender de eso.
   */
  nombreBase: string;
  /**
   * La placa normalizada SIN sufijo (`nombrePorPlaca`). Es la clave con la que la consolidación
   * (HU #12817) vuelve a nombrar: allí el desempate es entre REGISTROS, no entre documentos.
   */
  nombreRegistro: string;
  /** `consolidado` solo lo usan las entradas que arma `soportes-zip-consolidar.ts` (un PDF por registro). */
  /** `TipoZipTorreCliente`: los dos tipos propios del ZIP público (RN-TC-T12), que no son `TipoSoporteZip`. */
  tipo: TipoSoporteZip | TipoZipTorreCliente | 'consolidado';
  /**
   * De QUÉ registro marcado salió este documento.
   *
   * No se publica en el archivo: sirve para contar cuántos de los marcados aportaron algo, que es la
   * cifra honesta del aviso parcial. Contar documentos daría «6 de 5» en el ZIP mixto de Trámites,
   * donde un trámite aporta hasta tres (ver `CABECERAS_ZIP_SOPORTES`).
   */
  registroId: string;
  /** Lo que se presupuestó para este documento. Ver `FLITO_ZIP_FACTURA_CUPO_BYTES` para la factura. */
  bytes: number;
  /**
   * Abre el contenido EN STREAMING. En SOAT no se llama hasta que le toca su turno en el archivo; en
   * Trámites e Impuestos lo llama la consolidación (HU #12817) ANTES del primer byte.
   */
  abrir: () => Promise<{ stream: Readable; extension: string }>;
}

// ── El nombre (AC5) ──────────────────────────────────────────────────────────────────────────────

/**
 * Mayúsculas, sin tildes y sin nada que no sea A-Z0-9.
 *
 * El `normalize('NFD')` + el rango de diacríticos combinantes es el mismo gesto de
 * `certificacion-runt.ts:normalizarTexto`, y aquí hace falta por dos motivos distintos: `Medellín`
 * tiene que dar `MEDELLIN` (AC5, y una tilde dentro del nombre de una entrada de ZIP se ve distinta
 * según quién lo descomprima) y el resultado va a un nombre de fichero, así que los separadores de
 * ruta, las comillas y los saltos de línea no pueden sobrevivir.
 */
function normalizar(valor: string): string {
  return valor
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * `PLACA` (HU #12817, AC6), sin extensión. **Solo la placa, en las tres superficies.**
 *
 * Hasta la HU #12817 el nombre era `PLACA-ORGANISMO` (HU #11910). Operaciones concilia por placa y el
 * organismo alargaba el nombre sin desempatar nada que la placa no desempatara ya; se retira sin rama
 * condicional: no hay superficie que conserve el formato viejo.
 *
 * Sin placa sale `SIN-PLACA`, **nunca `null` ni la cadena `"null"`**: el documento SALE igual, porque
 * un soporte que existe no puede desaparecer del archivo porque le falte un campo al vehículo.
 */
export function nombrePorPlaca(placa: string | null): string {
  return normalizar(placa ?? '') || 'SIN-PLACA';
}

/**
 * El desempate `-2`, `-3`… sobre un nombre base, con memoria de lo ya repartido.
 *
 * Es UNA instancia por archivo: el orden en que se le piden nombres es el orden de servidor
 * (registro por `createdAt, id`), así que el mismo lote da siempre los mismos nombres. Lo usan el
 * resolutor (una entrada por documento, SOAT) y la consolidación (una entrada por registro).
 */
export function desempatador(): (base: string) => string {
  const vistos = new Map<string, number>();
  return (base: string): string => {
    const n = (vistos.get(base) ?? 0) + 1;
    vistos.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };
}

// ── La extensión ─────────────────────────────────────────────────────────────────────────────────

/** Extensión por MIME, para el soporte cuyo `nombre_archivo` llegó sin ella. */
const EXTENSION_POR_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/zip': 'zip',
  'application/xml': 'xml',
  'text/xml': 'xml',
};

/** La extensión de un soporte de MinIO: la de su nombre, o la que se deduzca de su content-type. */
function extensionDeSoporte(nombreArchivo: string, contentType: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(nombreArchivo.trim());
  if (m) return m[1]!.toLowerCase();
  return EXTENSION_POR_MIME[contentType.toLowerCase()] ?? 'bin';
}

/**
 * Qué es realmente un fichero, mirando sus primeros bytes.
 *
 * Vive aquí —y no en el router de Impuestos, de donde viene— porque ahora lo usan los DOS caminos de
 * la factura de venta de FLIT: la descarga individual (que bufferiza) y el ZIP (que va en
 * streaming). Se mira el contenido y no la cabecera del origen porque S3 rotula todo como
 * octet-stream. El default es PDF: es lo que FLIT emite, y ante la duda vale más un `.pdf` que un
 * archivo sin extensión que no abre con doble clic.
 */
export function tipoPorBytes(buf: Buffer): { contentType: string; extension: string } {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { contentType: 'application/pdf', extension: 'pdf' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { contentType: 'image/jpeg', extension: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { contentType: 'image/png', extension: 'png' };
  }
  return { contentType: 'application/pdf', extension: 'pdf' };
}

/**
 * Qué es un documento por sus bytes, **sin** la caída a PDF de {@link tipoPorBytes}.
 *
 * La consolidación (HU #12817, AC5) necesita distinguir «no es nada que se pueda meter en un PDF»:
 * con la caída, un fichero basura se rotularía PDF y solo se descubriría tarde, al cargarlo.
 */
export function clasificarBytes(buf: Buffer): 'pdf' | 'jpg' | 'png' | null {
  if (buf.length < 5) return null;
  const t = tipoPorBytes(buf);
  if (t.extension !== 'pdf') return t.extension as 'jpg' | 'png';
  return buf.subarray(0, 5).toString('latin1') === '%PDF-' ? 'pdf' : null;
}

/**
 * El primer trozo de un stream, DEVUELTO AL STREAM (`unshift`) para poder mirarlo sin consumirlo.
 *
 * Es lo que permite seguir decidiendo la extensión por los bytes —como hace la descarga individual—
 * sin volver a hacer `arrayBuffer()`, que traería el archivo entero al heap y anularía el motivo de
 * pasar a streaming. Un stream que termina sin datos devuelve `null` y la extensión cae al default.
 */
export function asomarse(s: Readable): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const limpiar = (): void => {
      s.off('readable', enReadable); s.off('end', enEnd); s.off('error', enError);
    };
    const enReadable = (): void => {
      const c = s.read() as Buffer | null;
      if (c === null) return; // aún no hay bytes; 'readable' vuelve a saltar
      limpiar(); s.unshift(c); resolve(c);
    };
    const enEnd = (): void => { limpiar(); resolve(null); };
    const enError = (e: unknown): void => { limpiar(); reject(e); };
    s.on('readable', enReadable); s.on('end', enEnd); s.on('error', enError);
  });
}

// ── Resolución de las entradas ───────────────────────────────────────────────────────────────────

/**
 * Los tipos de `flito_soportes` que resuelven cada tipo del catálogo del ZIP.
 *
 * Las dos fases de la HU #12590 son DOS tipos del ZIP, cada uno con SU documento y sin caída
 * cruzada (Bug #14532): la **liquidación del impuesto** (`recibo_impuesto_sin_marca_agua`, el
 * documento de la hacienda sin marca, que deja `liquidado_en`) y el **pago** (`recibo_impuesto`, el
 * mismo documento con el sello PAGADO, la única vía a `pagado`). Antes había un único
 * `recibo_impuesto` que prefería la liquidación y solo caía al pago si no existía: en un impuesto
 * liquidado y pagado el soporte pagado no salía nunca. Un registro sin el documento del tipo pedido
 * se omite (cuenta en omitidos), igual que cualquier otro tipo.
 *
 * `FACTURA_VENTA` no está: no vive en `flito_soportes`.
 */
const TIPOS_BD_POR_TIPO_ZIP: Record<string, readonly string[]> = {
  [TipoSoporteZip.LIQUIDACION_IMPUESTO]: [TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA],
  [TipoSoporteZip.PAGO_IMPUESTO]: [TipoSoporte.RECIBO_IMPUESTO],
  [TipoSoporteZip.FACTURA_SOAT]: [TipoSoporte.FACTURA_SOAT],
  // Épica #14682 §13.7: solo el recibo del derecho; un `comprobante_pago` con `derecho_id` no entra (recorte en la consulta).
  [TipoSoporteZip.DERECHO_TRANSITO]: [TIPO_SOPORTE_DERECHO_TRAMITE],
};

/** Una fila de `flito_soportes` proyectada a lo que el ZIP necesita. */
interface SoporteZip {
  id: string;
  ancla: string;
  tipo: string;
  nombreArchivo: string;
  contentType: string;
  storageKey: string;
  tamanoBytes: number;
  subidoEn: Date;
}

/**
 * Los soportes de un LOTE de anclas, en UNA consulta.
 *
 * `inArray` y no una consulta por id: el zip anterior llamaba a `buscarConAcceso` id a id (N×2
 * consultas para 100 ids), y en el ZIP mixto de Trámites eso serían tres rondas de cien.
 *
 * El recorte por `tipo` va **en la consulta** y no en un filtro posterior, por lo mismo que
 * `soportes-consulta.ts`: no se lee lo que no se va a devolver. Es además lo que sostiene el AC2 de
 * forma comprobable —un `where tipo = 'factura_soat'` no puede traer un `comprobante_pse`— sin
 * añadir un filtro defensivo redundante: el CHECK `flito_soportes_factura_excluyente_chk` ya obliga
 * a que un soporte con `conciliacion_boleta_id` tenga `soat_id` NULL, así que el PSE tampoco entra
 * por el ancla.
 */
async function soportesDeLote(
  columna: typeof flitoSoportes.soatId | typeof flitoSoportes.impuestoId | typeof flitoSoportes.derechoId,
  anclas: string[],
  tiposBd: readonly string[],
): Promise<SoporteZip[]> {
  if (anclas.length === 0) return [];
  const filas = await db.select({
    id: flitoSoportes.id,
    ancla: columna,
    tipo: flitoSoportes.tipo,
    nombreArchivo: flitoSoportes.nombreArchivo,
    contentType: flitoSoportes.contentType,
    storageKey: flitoSoportes.storageKey,
    tamanoBytes: flitoSoportes.tamanoBytes,
    subidoEn: flitoSoportes.subidoEn,
  }).from(flitoSoportes).where(and(
    inArray(columna, anclas),
    inArray(flitoSoportes.tipo, [...tiposBd]),
    // Un soporte descartado en la cola de revisión no es evidencia de nada.
    soporteVigente(),
  ));
  return filas as SoporteZip[];
}

/**
 * Dentro de un registro y un tipo, el orden es `subido_en ASC, id ASC`.
 *
 * **El `id` no es adorno.** `subido_en` empata de verdad: la carga masiva de recibos inserta varios
 * en la misma transacción y `defaultNow()` les da el mismo instante. Sin el segundo criterio, quién
 * se lleva el nombre limpio y quién el `-2` lo decidiría PostgreSQL, y dos descargas del mismo lote
 * podrían repartirlo al revés.
 */
function ordenarSoportes(a: SoporteZip, b: SoporteZip): number {
  return (a.subidoEn.getTime() - b.subidoEn.getTime()) || a.id.localeCompare(b.id);
}

/**
 * Las entradas del ZIP, o el 409/422. **No entrega nunca una lista vacía.**
 *
 * ── El orden de iteración es de SERVIDOR, no el del array que mandó la pantalla ───────────────────
 *
 * Los ids llegan en el orden en que el usuario fue haciendo clic. Iterar por ahí haría que el mismo
 * lote, marcado en otro orden, repartiera los sufijos `-2`/`-3` de otra manera —dos ZIP distintos
 * del mismo contenido—. El orden es: registro por `createdAt ASC, registroId ASC`; dentro de un
 * registro, tipo por {@link ORDEN_TIPOS_SOPORTE_ZIP}; dentro de un tipo, `subido_en ASC, id ASC`.
 *
 * ── Las colisiones son el caso NORMAL, no el raro ────────────────────────────────────────────────
 *
 * Todas las entradas de un registro se llaman `PLACA`, así que en el ZIP mixto de Trámites
 * (factura + recibo + comprobante del mismo trámite) se llega a `-3` sin que pase nada anormal. Y
 * `flito_soportes` solo tiene índice único de `factura_venta` sobre `soat_id`: dos `factura_soat`
 * vivos del mismo SOAT son posibles y colisionan igual.
 *
 * @throws ZipSinSoportesError  ninguno de los registros tiene el tipo pedido (AC6).
 * @throws ZipDemasiadoGrandeError  la suma de bytes se pasa del presupuesto.
 */
export async function resolverEntradasZip(
  registros: RegistroZip[],
  tipos: readonly TipoSoporteZip[],
): Promise<EntradaZip[]> {
  const pedidos = ORDEN_TIPOS_SOPORTE_ZIP.filter((t) => tipos.includes(t));

  const ordenados = [...registros].sort(
    (a, b) => (a.createdAt.getTime() - b.createdAt.getTime()) || a.registroId.localeCompare(b.registroId),
  );

  // Un ancla puede repetirse entre registros (varios trámites comparten un SOAT por VIN), así que
  // se deduplica antes del `IN`.
  const anclas = (leer: (r: RegistroZip) => string | null | undefined): string[] =>
    [...new Set(ordenados.map(leer).filter((v): v is string => !!v))];

  // Los tipos de BD del recibo que se pidieron (liquidación, pago o ambos), en UNA consulta.
  const tiposBdRecibo = pedidos
    .filter((t) => t === TipoSoporteZip.LIQUIDACION_IMPUESTO || t === TipoSoporteZip.PAGO_IMPUESTO)
    .flatMap((t) => TIPOS_BD_POR_TIPO_ZIP[t]!);
  const quiereSoat = pedidos.includes(TipoSoporteZip.FACTURA_SOAT);
  const quiereDerecho = pedidos.includes(TipoSoporteZip.DERECHO_TRANSITO);
  const quiereLogistica = pedidos.includes(TipoSoporteZip.LOGISTICA_ENTREGA);

  const [recibos, comprobantes, derechos, logistica] = await Promise.all([
    tiposBdRecibo.length > 0
      ? soportesDeLote(flitoSoportes.impuestoId, anclas((r) => r.impuestoId), tiposBdRecibo)
      : Promise.resolve([] as SoporteZip[]),
    quiereSoat
      ? soportesDeLote(flitoSoportes.soatId, anclas((r) => r.soatId),
        TIPOS_BD_POR_TIPO_ZIP[TipoSoporteZip.FACTURA_SOAT]!)
      : Promise.resolve([] as SoporteZip[]),
    quiereDerecho
      ? soportesDeLote(flitoSoportes.derechoId, anclas((r) => r.derechoId),
        TIPOS_BD_POR_TIPO_ZIP[TipoSoporteZip.DERECHO_TRANSITO]!)
      : Promise.resolve([] as SoporteZip[]),
    quiereLogistica ? actasEntregaDeLote(anclas((r) => r.tramiteId)) : Promise.resolve(new Map()),
  ]);

  const porAncla = (filas: SoporteZip[]): Map<string, SoporteZip[]> => {
    const m = new Map<string, SoporteZip[]>();
    for (const f of filas) {
      const arr = m.get(f.ancla) ?? [];
      arr.push(f); m.set(f.ancla, arr);
    }
    return m;
  };
  const recibosPorImpuesto = porAncla(recibos);
  const comprobantesPorSoat = porAncla(comprobantes);
  const recibosPorDerecho = porAncla(derechos);

  /** Los soportes de UN registro para UN tipo del ZIP, en orden `subido_en, id`. Sin caída cruzada. */
  const soportesDe = (reg: RegistroZip, tipo: TipoSoporteZip): SoporteZip[] => {
    if (tipo === TipoSoporteZip.FACTURA_SOAT) {
      return reg.soatId ? [...(comprobantesPorSoat.get(reg.soatId) ?? [])].sort(ordenarSoportes) : [];
    }
    if (tipo === TipoSoporteZip.DERECHO_TRANSITO) {
      return reg.derechoId ? [...(recibosPorDerecho.get(reg.derechoId) ?? [])].sort(ordenarSoportes) : [];
    }
    if (!reg.impuestoId) return [];
    const tiposBd = TIPOS_BD_POR_TIPO_ZIP[tipo] ?? [];
    return (recibosPorImpuesto.get(reg.impuestoId) ?? [])
      .filter((s) => tiposBd.includes(s.tipo)).sort(ordenarSoportes);
  };

  const cupoFactura = env.FLITO_ZIP_FACTURA_CUPO_BYTES;
  const entradas: EntradaZip[] = [];
  const nombrar = desempatador();

  for (const reg of ordenados) {
    const base = nombrePorPlaca(reg.placa);

    for (const tipo of pedidos) {
      if (tipo === TipoSoporteZip.FACTURA_VENTA) {
        if (!reg.facturaVentaFlitId) continue;
        const facturaId = reg.facturaVentaFlitId;
        entradas.push({
          nombreBase: nombrar(base),
          nombreRegistro: base,
          tipo,
          registroId: reg.registroId,
          // Cupo declarado: el tamaño real de la factura de FLIT no se conoce sin ir a buscarla, y
          // para cuando llega el 422 ya no se podría emitir (ver `FLITO_ZIP_FACTURA_CUPO_BYTES`).
          bytes: cupoFactura,
          abrir: () => (reg.fuente === 'flit2'
            ? abrirFacturaFlit2(reg.impuestoId ?? reg.registroId, reg.idFlit2 ?? null, facturaId)
            : abrirFacturaFlit(facturaId)),
        });
        continue;
      }

      if (tipo === TipoSoporteZip.LOGISTICA_ENTREGA) {
        // §13.7: el acta de entrega al cliente (PDF que genera FLITO), ya deduplicada y en orden.
        for (const a of (reg.tramiteId ? logistica.get(reg.tramiteId) : undefined) ?? []) {
          entradas.push({
            nombreBase: nombrar(base), nombreRegistro: base, tipo, registroId: reg.registroId,
            bytes: CUPO_DOCUMENTO_LOGISTICA_BYTES,
            abrir: async () => ({ stream: await getEntityDocumentStream(a.storageKey) as unknown as Readable, extension: 'pdf' }),
          });
        }
        continue;
      }

      for (const s of soportesDe(reg, tipo)) {
        entradas.push({
          nombreBase: nombrar(base),
          nombreRegistro: base,
          tipo,
          registroId: reg.registroId,
          bytes: Number(s.tamanoBytes) || 0,
          abrir: async () => ({
            stream: await getEntityDocumentStream(s.storageKey) as unknown as Readable,
            extension: extensionDeSoporte(s.nombreArchivo, s.contentType),
          }),
        });
      }
    }
  }

  // AC6: el 409 se decide AQUÍ, con la respuesta todavía sin empezar.
  if (entradas.length === 0) throw new ZipSinSoportesError();

  const topeBytes = env.FLITO_ZIP_SOPORTES_MAX_BYTES;
  const total = entradas.reduce((t, e) => t + e.bytes, 0);
  if (total > topeBytes) throw new ZipDemasiadoGrandeError(topeBytes);

  return entradas;
}

/**
 * La factura de venta de FLIT, EN STREAMING.
 *
 * Antes se hacía `arrayBuffer()` y se metía un `Buffer` en el archivo, o sea el fichero entero en el
 * heap por cada factura del lote. `Readable.fromWeb` la pasa por la misma vía que los soportes de
 * MinIO; la extensión se sigue decidiendo por los bytes, pero mirando solo el primer trozo
 * (`asomarse`) en vez de traerlo todo.
 */
async function abrirFacturaFlit(facturaId: string): Promise<{ stream: Readable; extension: string }> {
  const url = await getFlitAdapter().obtenerUrlFactura(facturaId);
  if (!url) throw new Error('La factura de venta no está disponible en FLIT');
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`FLIT respondió ${r.status} al pedir la factura de venta`);
  const stream = Readable.fromWeb(r.body as Parameters<typeof Readable.fromWeb>[0]);
  const cabeza = await asomarse(stream);
  return { stream, extension: tipoPorBytes(cabeza ?? Buffer.alloc(0)).extension };
}

/**
 * Bug #13230. La factura de un trámite de FLIT 2 por la MISMA vía que la extracción de impuestos
 * (allowlist de hosts, sin `Authorization`, `redirect: 'error'`, tope y un reintento). Llega en
 * memoria con el tope de esa vía. Si no se obtiene LANZA, igual que `abrirFacturaFlit`: el ZIP la
 * cuenta como omitida. Import diferido: el módulo de extracción importa `tipoPorBytes` de aquí.
 */
async function abrirFacturaFlit2(
  impuestoId: string, idFlit2: string | null, adjuntoId: string,
): Promise<{ stream: Readable; extension: string }> {
  const { descargarFacturaVentaFlit2 } = await import('../../modules/flito-impuestos/flito-impuestos.extraccion.js');
  const { bytes } = await descargarFacturaVentaFlit2(impuestoId, idFlit2, adjuntoId);
  return { stream: Readable.from([bytes], { objectMode: false }), extension: tipoPorBytes(bytes).extension };
}

// ── El archivo ───────────────────────────────────────────────────────────────────────────────────

const FORMATO_SELLO = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ_COLOMBIA,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/**
 * `soportes_YYYYMMDD-HHmm.zip`, en hora de Colombia.
 *
 * **El nombre EXTERNO no lleva la placa**, y es deliberado: es la misma razón por la que el `.xlsx`
 * de la HU #11909 tampoco lleva nada del filtro. El nombre de un fichero descargado acaba en el
 * sistema de archivos de quien descarga, en el historial del navegador y en cualquier adjunto que
 * reenvíe. La placa va DENTRO, en los nombres de las entradas, que es exactamente lo que pide el AC5.
 */
// `prefijo` (HU #13205): el ZIP de certificados RUNT reutiliza el sello en hora de Colombia.
export function nombreArchivoZipSoportes(ahora: Date = new Date(), prefijo = 'soportes'): string {
  const p: Record<string, string> = {};
  for (const parte of FORMATO_SELLO.formatToParts(ahora)) p[parte.type] = parte.value;
  return `${prefijo}_${p.year}${p.month}${p.day}-${p.hour}${p.minute}.zip`;
}

/**
 * Añade UNA entrada y espera a que el archivador la haya consumido.
 *
 * `archive.append()` **encola**: devuelve al momento y el trabajo se hace después. El bucle del zip
 * anterior parecía ir a un archivo por vuelta, pero solo se pacía porque esperaba a la red en cada
 * iteración —efecto colateral, no backpressure—. Con los soportes de MinIO abriéndose en microsegundos
 * ese freno desaparece y las 300 entradas del ZIP mixto se encolarían de golpe. Esperar el evento
 * `entry` mantiene exactamente una entrada en vuelo.
 */
function anexar(archive: archiver.Archiver, stream: Readable, name: string): Promise<void> {
  const consumida = new Promise<void>((resolve, reject) => {
    const limpiar = (): void => { archive.off('entry', ok); archive.off('error', fallo); };
    const ok = (): void => { limpiar(); resolve(); };
    const fallo = (e: unknown): void => { limpiar(); reject(e); };
    archive.once('entry', ok);
    archive.once('error', fallo);
  });
  archive.append(stream, { name });
  return consumida;
}

/**
 * Escribe el ZIP en la respuesta. **Solo se llama con entradas ya resueltas** (ver la cabecera).
 *
 * Un documento que falle al abrirse se omite y **se registra en el log**: el molde heredado tenía un
 * `catch {}` mudo, así que un soporte que no llegaba desaparecía del archivo sin dejar rastro en
 * ninguna parte y nadie podía saber por qué el ZIP traía nueve de diez.
 *
 * @returns cuántas entradas entraron DE VERDAD.
 */
export async function emitirZipSoportes(
  res: Response, entradas: EntradaZip[], ahora: Date = new Date(),
  aviso?: { incluidos: number; omitidos: number },
  /** Nombre ya saneado por quien llama (ADR-0046: ZIP de un solo trámite); sin él, el sellado de siempre. */
  nombreArchivo?: string,
): Promise<number> {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo ?? nombreArchivoZipSoportes(ahora)}"`);

  // ── Las cifras del aviso parcial ───────────────────────────────────────────────────────────────
  //
  // «Marqué 5 y solo 2 tenían soporte» se descarga y SE AVISA CON CIFRAS. El cuerpo es el archivo,
  // así que la cabecera es el único sitio donde caben. **Poder ponerlas aquí es consecuencia directa
  // del orden invertido del AC6**: `entradas` ya está resuelto antes del primer byte, así que no hay
  // que adivinar nada ni usar trailers.
  //
  // Van las DOS porque no significan lo mismo y la pantalla necesita la segunda: `incluidos` cuenta
  // DOCUMENTOS y `registros` cuenta REGISTROS que aportaron al menos uno. Componer «2 de las 5 que
  // marcaste» con la primera daría «6 de 5» en el ZIP mixto de Trámites, donde un trámite aporta
  // hasta tres documentos — una cifra falsa con aspecto de cierta.
  //
  // Ninguna dice POR QUÉ los otros no aportaron: no existe, no es de este actor y no tiene ese
  // documento son el mismo silencio, igual que en el 409 (ver `ZipSinSoportesError`).
  //
  // Con `aviso` (Trámites e Impuestos desde la HU #12817) cada entrada es un PDF consolidado, así que
  // `incluidos` sale de la consolidación —documentos LEGIBLES metidos dentro— y no de `entradas`, y
  // `omitidos` dice cuántos se leyeron y no se pudieron meter. Las dos cifras son exactas porque la
  // consolidación terminó antes de esta línea.
  res.setHeader(CABECERAS_ZIP_SOPORTES.incluidos, String(aviso ? aviso.incluidos : entradas.length));
  if (aviso) res.setHeader(CABECERAS_ZIP_SOPORTES.omitidos, String(aviso.omitidos));
  res.setHeader(CABECERAS_ZIP_SOPORTES.registros, String(new Set(entradas.map((e) => e.registroId)).size));

  // Store (level 0): PDF/JPG ya vienen comprimidos; level 9 solo quema CPU sin reducir el ZIP.
  const archive = archiver('zip', { zlib: { level: 0 } });
  archive.on('error', (e) => {
    log.error({ err: (e as Error).message }, 'fallo del archivador; se corta la respuesta a medias');
    try { res.destroy(); } catch { /* ya cerrado */ }
  });
  archive.pipe(res);

  let incluidas = 0;
  for (const e of entradas) {
    try {
      const { stream, extension } = await e.abrir();
      await anexar(archive, stream, `${e.nombreBase}.${extension}`);
      incluidas += 1;
    } catch (err) {
      // Sin la placa ni el nombre de la entrada: este log no es sitio para un dato personal.
      log.error({ err: (err as Error).message, tipo: e.tipo }, 'documento omitido del zip');
    }
  }

  await archive.finalize();
  return incluidas;
}

/**
 * La cuota del ZIP de soportes: 5 por minuto y usuario, en UNA bolsa para las TRES rutas.
 *
 * ── Por qué es propia y NO `exportColaLimiter` ───────────────────────────────────────────────────
 *
 * Aquella raciona heap: `sendExcel` construye el workbook ENTERO en memoria y ADR-0004 midió que
 * cinco exports simultáneos suman +239 MB de los 262 que hay hasta el `max_memory_restart`. Esto
 * raciona otra cosa: I/O de MinIO y de FLIT más compresión síncrona en el mismo hilo, con los
 * archivos pasando en streaming y sin quedarse en el heap. Meterlas en la misma bolsa haría que
 * descargar comprobantes consumiera el presupuesto de un recurso que este endpoint no toca —y al
 * revés—, y ninguna de las dos mediciones diría ya nada sobre la otra.
 *
 * Hasta esta HU el zip de facturas no tenía limitador NINGUNO, así que esto no relaja nada.
 *
 * ── Por qué es UNA INSTANCIA y no tres `rateLimit()` con la misma llave ──────────────────────────
 *
 * Es el mismo hecho que corrigió el eslabón anterior: `makeStore` devuelve `undefined` cuando no hay
 * Redis (desarrollo, CI, tests) y entonces `express-rate-limit` crea un `MemoryStore` **por
 * llamada**. Tres llamadas con el mismo `keyGenerator` compartirían el nombre de la llave y NO el
 * contador: el código se leería idéntico y el freno valdría el triple. Por eso se construye aquí una
 * vez y los tres routers importan el MISMO objeto.
 *
 * `userOrIpKey` y no la IP pelada: varios usuarios de Operaciones salen por la misma IP corporativa.
 */
export const zipSoportesLimiter = rateLimit({
  windowMs: 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-soportes-zip'),
  message: { error: 'Demasiadas descargas seguidas, espera 1 minuto' },
  store: makeStore('rl:flito-soportes-zip:'),
});

/**
 * Campos personales que el ZIP entrega, con el nombre que tienen en la BASE (Ley 1581 art. 17).
 *
 * Es una lista CORTA a propósito y describe lo que este archivo publica: la PLACA viaja en el nombre
 * de cada entrada, y el contenido de los documentos lleva el nombre y el documento del titular
 * —están impresos en el recibo del organismo y en la factura—. No están `correo`, `celular` ni
 * `direccion`: eso es del `.xlsx`, no de aquí, y declarar de más hace que `campos_accedidos` deje de
 * decir la verdad, que es lo único que ese registro tiene que hacer.
 */
export const CAMPOS_PII_ZIP_SOPORTES = ['placa', 'nombre_completo', 'numero_documento'] as const;

/**
 * Deja constancia del ZIP de **Gestión de trámites** (Ley 1581 art. 17).
 *
 * SOAT e Impuestos registran cada uno con el suyo (`flito-soat.pii.ts`, `flito-impuestos.pii.ts`,
 * que dejó listos la HU #11909). Trámites no tiene módulo de PII propio y **no se le inventa uno
 * entero para una línea**; tampoco se le hace pasar por los de las otras dos colas, que escribirían
 * un `resource_tipo` que no es el suyo —o dos filas para una sola lectura—.
 *
 * `flito_tramite` es el MISMO literal con el que `audit()` anota las escrituras de ese router, que es
 * lo que permite cruzar las dos tablas. Y `accion: 'export'` y no `search`: los agregados de
 * `/api/privacy/pii-access/stats` distinguen «alguien miró una pantalla» de «alguien se llevó
 * archivos fuera del perímetro», y esto es lo segundo.
 *
 * `resourceId` va en `null` por lo mismo que en los otros dos módulos: la columna es `integer` y los
 * ids de FLITO son uuid. No se ponen los ids en el motivo —son hasta cien— ni la placa, que es justo
 * uno de los campos que este registro protege.
 */
export async function registrarAccesoZipTramites(
  req: import('express').Request, entradas: number,
): Promise<void> {
  await logPiiAccess(req, {
    resourceTipo: 'flito_tramite',
    resourceId: null,
    accion: 'export',
    camposAccedidos: [...CAMPOS_PII_ZIP_SOPORTES],
    motivo: `Lectura de trámites — archivo=zip_soportes · filas=${entradas}`,
  });
}
