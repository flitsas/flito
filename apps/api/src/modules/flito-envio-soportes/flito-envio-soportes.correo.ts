// Épica #14712 (ADR-0060 + delta D5) — armado del correo: plantilla y adjuntos POR STREAM desde S3 (nunca un Buffer
// de 25 MB). Al abrir cada adjunto se comprueba que sus primeros bytes son del formato que dice el registro (Q3: PDF,
// JPEG o PNG; el MIME real, no solo la columna). Un contador por adjunto corta el stream si el total real pasa el tope
// (el tamaño de BD es la primera barrera; este, la segunda). Deja dicho si el fallo fue de formato, tope o S3.
import { Transform, type Readable, type TransformCallback } from 'node:stream';
import { ETIQUETA_TIPO_SOPORTE_ENVIO, type VariableAsuntoEnvioSoportes } from '@operaciones/shared-types';
import { escapeHtml, type SendAttachment } from '../../services/email.js';
import { getEntityDocumentStream } from '../../services/storage.js';
import { relojBogota } from '../../shared/utils/reloj-bogota.js';
import type { SoporteParaEnviar } from './flito-envio-soportes.elegibilidad.js';
import {
  FORMATOS_ADJUNTO_ENVIO_SOPORTES, MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES, PREFIJO_ASUNTO_PRUEBA, formatoAdjunto,
  type ContentTypeAdjunto, type TipoSoporteEnvio,
} from './flito-envio-soportes.tipos.js';

/** Fecha del envío en Bogotá, `DD/MM/AAAA`. */
export function fechaAsuntoBogota(ahora: Date): string {
  const [a, m, d] = relojBogota(ahora).dia.split('-');
  return `${d}/${m}/${a}`;
}

/** Datos del trámite que se envía, uno por variable del asunto (`VARIABLES_ASUNTO_ENVIO_SOPORTES`). */
export type DatosAsunto = Record<VariableAsuntoEnvioSoportes, string | null>;

/**
 * `{placa}`, `{tramite}`, `{compania}`, `{tipoTramite}` y la forma antigua `{{placa}}` (compatibilidad con plantillas
 * guardadas antes de las cuatro variables; el PUT ya no la acepta). Una sola pasada: un valor que contenga `{placa}`
 * (p. ej. el nombre de la compañía) no se vuelve a sustituir.
 */
const VARIABLE_ASUNTO = /\{\{(placa)\}\}|\{(placa|tramite|compania|tipoTramite)\}/g;

/**
 * Asunto: plantilla de la fila con sus variables + « - DD/MM/AAAA» (fecha Bogotá del envío); sin saltos de línea
 * (cabecera), ≤ 200; en prueba con «[PRUEBA] » delante. Lo único configurable del correo es esta plantilla. Un dato
 * ausente (trámite sin placa, sin compañía) se deja vacío, no literal.
 */
export function renderAsunto(plantilla: string, datos: DatosAsunto, prueba: boolean, ahora: Date = new Date()): string {
  const base = plantilla
    .replace(VARIABLE_ASUNTO, (_m, antigua: string | undefined, nueva: string | undefined) =>
      datos[(antigua ?? nueva) as VariableAsuntoEnvioSoportes] ?? '')
    .replace(/[\r\n]+/g, ' ').trim();
  const fecha = ` - ${fechaAsuntoBogota(ahora)}`;
  return `${prueba ? PREFIJO_ASUNTO_PRUEBA : ''}${base}`.slice(0, 200 - fecha.length) + fecha;
}

/**
 * Cuerpo FIJO de FLITO (decisión D3: no es editable por compañía). En español, sin más dato personal que la placa
 * (escapada) y la lista de soportes adjuntos (tipo + nombre del adjunto, que solo lleva placa y tipo). En prueba
 * avisa de que no salió al cliente.
 */
export function renderCuerpo(
  placa: string | null,
  adjuntos: ReadonlyArray<{ tipo: TipoSoporteEnvio; nombre: string }>,
  prueba: boolean,
): string {
  const placaHtml = placa ? ` del vehículo de placa <strong>${escapeHtml(placa)}</strong>` : '';
  const items = adjuntos
    .map((a) => `<li>${escapeHtml(ETIQUETA_TIPO_SOPORTE_ENVIO[a.tipo] ?? a.tipo)}: ${escapeHtml(a.nombre)}</li>`)
    .join('');
  const avisoPrueba = prueba
    ? '<p><strong>Envío de prueba:</strong> este correo no se ha enviado al cliente.</p>'
    : '';
  return [
    avisoPrueba,
    '<p>Buen día:</p>',
    `<p>Adjuntamos los soportes del trámite${placaHtml}:</p>`,
    `<ul>${items}</ul>`,
    '<p>Este correo se envía automáticamente desde FLITO; por favor no responda a esta dirección.</p>',
  ].filter(Boolean).join('\n');
}

/** Cuerpo cuando un solo correo lleva soportes de varios trámites (envío manual agrupado). */
export function renderCuerpoVariosTramites(
  bloques: ReadonlyArray<{
    placa: string | null;
    adjuntos: ReadonlyArray<{ tipo: TipoSoporteEnvio; nombre: string }>;
  }>,
  prueba: boolean,
): string {
  const avisoPrueba = prueba
    ? '<p><strong>Envío de prueba:</strong> este correo no se ha enviado al cliente.</p>'
    : '';
  const secciones = bloques.map((b) => {
    const placaHtml = b.placa ? ` del vehículo de placa <strong>${escapeHtml(b.placa)}</strong>` : '';
    const items = b.adjuntos
      .map((a) => `<li>${escapeHtml(ETIQUETA_TIPO_SOPORTE_ENVIO[a.tipo] ?? a.tipo)}: ${escapeHtml(a.nombre)}</li>`)
      .join('');
    return `<p>Adjuntamos los soportes del trámite${placaHtml}:</p><ul>${items}</ul>`;
  }).join('\n');
  return [
    avisoPrueba,
    '<p>Buen día:</p>',
    secciones,
    '<p>Este correo se envía automáticamente desde FLITO; por favor no responda a esta dirección.</p>',
  ].filter(Boolean).join('\n');
}

export interface EstadoAdjuntos {
  excedeTope: boolean;
  errorS3: boolean;
  formatoInvalido: boolean;
}

/** Cuenta el tope agregado de todos los adjuntos del correo y corta el stream que lo pasa. */
class ContadorTope extends Transform {
  constructor(private readonly presupuesto: { restante: number }, private readonly estado: EstadoAdjuntos) {
    super();
  }

  override _transform(chunk: Buffer, _enc: BufferEncoding, cb: TransformCallback): void {
    this.presupuesto.restante -= chunk.length;
    if (this.presupuesto.restante < 0) {
      this.estado.excedeTope = true;
      cb(new Error('excede_tope'));
      return;
    }
    cb(null, chunk);
  }
}

/** Lee al menos `n` bytes del inicio sin consumirlos (los devuelve al stream con `unshift`). Menos = el objeto acabó. */
async function asomarCabecera(origen: Readable, n: number): Promise<Buffer> {
  const partes: Buffer[] = [];
  let total = 0;
  while (total < n) {
    const chunk = origen.read() as Buffer | null;
    if (chunk) {
      partes.push(Buffer.from(chunk));
      total += chunk.length;
      continue;
    }
    if (origen.readableEnded || origen.destroyed) break;
    await new Promise<void>((resolve, reject) => {
      const seguir = () => { limpiar(); resolve(); };
      const fallar = (e: Error) => { limpiar(); reject(e); };
      const limpiar = () => {
        origen.off('readable', seguir);
        origen.off('end', seguir);
        origen.off('error', fallar);
      };
      origen.once('readable', seguir);
      origen.once('end', seguir);
      origen.once('error', fallar);
    });
  }
  const cabecera = Buffer.concat(partes);
  if (cabecera.length > 0 && !origen.readableEnded) origen.unshift(cabecera);
  return cabecera;
}

/** Error de formato (Q3): los bytes no son del MIME que dice el registro, o el registro no es adjuntable. */
export class FormatoAdjuntoInvalidoError extends Error {
  constructor() {
    super('formato_invalido');
    this.name = 'FormatoAdjuntoInvalidoError';
  }
}

/**
 * Nombre del adjunto (Q3): `<PLACA>-<tipo>.<ext>` con la extensión del formato real; sin placa, `<tipo>.<ext>`. El
 * tipo va en kebab-case (`derecho_transito` → `derecho-transito`).
 */
export function nombreAdjunto(tipo: string, contentType: ContentTypeAdjunto, placa: string | null): string {
  const ext = FORMATOS_ADJUNTO_ENVIO_SOPORTES[contentType].extension;
  const placaLimpia = (placa ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const tipoArchivo = tipo.replace(/_/g, '-');
  return placaLimpia ? `${placaLimpia}-${tipoArchivo}.${ext}` : `${tipoArchivo}.${ext}`;
}

/**
 * Abre un stream por soporte (en orden de tipo). Antes de entregarlo comprueba el MIME REAL (Q3): los primeros bytes
 * del objeto deben ser los del formato del registro; si no, cierra lo abierto, marca `formatoInvalido` y lanza
 * `FormatoAdjuntoInvalidoError` (no se llega al SMTP). Cada stream va encadenado al contador del tope agregado. Si S3
 * falla al abrir, cierra lo abierto, marca `errorS3` y relanza. `cerrar()` destruye los streams no consumidos.
 */
export async function abrirAdjuntos(
  soportes: readonly SoporteParaEnviar[],
  placa: string | null,
  topeBytes: number = MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES,
): Promise<{ adjuntos: SendAttachment[]; estado: EstadoAdjuntos; cerrar: () => void }> {
  const estado: EstadoAdjuntos = { excedeTope: false, errorS3: false, formatoInvalido: false };
  const presupuesto = { restante: topeBytes };
  const abiertos: Readable[] = [];
  const cerrar = () => { for (const s of abiertos) s.destroy(); };
  const invalido = () => {
    estado.formatoInvalido = true;
    cerrar();
    return new FormatoAdjuntoInvalidoError();
  };
  const adjuntos: SendAttachment[] = [];
  for (const s of soportes) {
    const formato = formatoAdjunto(s.contentType);
    if (!formato) throw invalido();
    const firma = FORMATOS_ADJUNTO_ENVIO_SOPORTES[formato].firma;
    let origen: Readable;
    let cabecera: Buffer;
    try {
      origen = await getEntityDocumentStream(s.storageKey) as Readable;
      abiertos.push(origen);
      cabecera = await asomarCabecera(origen, firma.length);
    } catch (e) {
      estado.errorS3 = true;
      cerrar();
      throw e;
    }
    if (cabecera.length < firma.length || !firma.every((byte, i) => cabecera[i] === byte)) throw invalido();
    const contador = new ContadorTope(presupuesto, estado);
    origen.on('error', (e) => {
      estado.errorS3 = true;
      contador.destroy(e);
    });
    // El corte queda en `estado`; quien consume el stream recibe el error al leerlo. Sin este oyente, un corte antes
    // de que el SMTP empiece a leer ese adjunto sería un 'error' sin manejar en el proceso.
    contador.on('error', () => {});
    abiertos.push(contador);
    adjuntos.push({ filename: nombreAdjunto(s.tipo, formato, s.placa !== undefined ? s.placa : placa), content: origen.pipe(contador), contentType: formato });
  }
  return { adjuntos, estado, cerrar };
}
