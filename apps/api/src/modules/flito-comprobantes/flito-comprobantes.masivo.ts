// Comprobantes — aplicar / descartar en MASIVO (Bug #15068, Ítem 6).
//
// Orquestador SECUENCIAL (no paralelo: no pelea locks) sobre las funciones unitarias de siempre:
//   · aplicar    → `aplicar()` de `flito-comprobantes.aplicar.ts` con el cruce que el sistema ya resolvió
//                  (`tramite_id` + `concepto` + `es_pago` de la fila). Mismas guardas y orden de locks
//                  comprobante → trámite → bolsas (RN-C9): aquí no se duplica ninguna regla.
//                  Lo que `causasDeMotivo` no deja aplicar sin explicarlo se omite con su razón (Bug #15217).
//   · descartar  → `descartar()` de la misma ruta unitaria, con un motivo común.
// Cada comprobante va en su propia transacción: el que falla no tumba a los demás (resultado PARCIAL).
// Solo PENDIENTES: los aplicados y descartados se omiten (decisión de negocio: un procesado no se
// descarta en masa porque se perderían los costos). Tope de `TOPE_COMPROBANTES_MASIVO` por operación.
// Logs: solo ids y conteos, nunca contenido leído.
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  causasDeMotivo, CodigoErrorComprobante, CONCEPTOS_COSTO, ConceptoCosto, EstadoComprobante, ResultadoFilaMasivo, TOPE_COMPROBANTES_MASIVO,
  type CausaMotivo, type FilaMasivoComprobanteDto, type ResultadoMasivoComprobantesDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoComprobantes, flitoTramites, vehicles } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { aplicar, descartar, motivoSchema } from './flito-comprobantes.aplicar.js';
import { lecturaSeguraDe, type FilaLeida } from './flito-comprobantes.motivo.js';
import { ComprobanteError, type ComprobanteCtx } from './flito-comprobantes.service.js';

const log = loggerFor('flito-comprobantes-masivo');

const idsSchema = z.array(z.string().guid()).min(1, 'Elige al menos un comprobante')
  .max(TOPE_COMPROBANTES_MASIVO, `Máximo ${TOPE_COMPROBANTES_MASIVO} comprobantes por operación`);

/**
 * `concepto` (opcional): sobreescribe el concepto de TODOS los ids del lote (para pendientes mal clasificados por
 * el OCR). Sin él se usa el de cada fila, como siempre. Pasa por las mismas guardas de `aplicar`.
 */
export const aplicarMasivoSchema = z.object({ ids: idsSchema, concepto: z.enum(CONCEPTOS_COSTO as [ConceptoCosto, ...ConceptoCosto[]]).optional() });
export const descartarMasivoSchema = z.object({ ids: idsSchema, motivo: motivoSchema.shape.motivo });

/** Quita repetidos conservando el orden (un id repetido no se procesa dos veces). */
const unicos = (ids: string[]): string[] => [...new Set(ids)];

type Fila = FilaLeida & { id: string; estado: string; tramiteId: string | null; placaTramite: string | null };

async function leer(ids: string[]): Promise<Map<string, Fila>> {
  const rows = await db.select({
    id: flitoComprobantes.id, estado: flitoComprobantes.estado, tramiteId: flitoComprobantes.tramiteId,
    concepto: flitoComprobantes.concepto, esPago: flitoComprobantes.esPago, tipoDocumento: flitoComprobantes.tipoDocumento,
    extraccion: flitoComprobantes.extraccion, extraccionDestino: flitoComprobantes.extraccionDestino, evidencia: flitoComprobantes.evidencia,
    placaTramite: vehicles.plate,
  }).from(flitoComprobantes)
    .leftJoin(flitoTramites, eq(flitoTramites.id, flitoComprobantes.tramiteId)).leftJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .where(inArray(flitoComprobantes.id, ids));
  return new Map(rows.map((r) => [r.id, r as Fila]));
}

function resumir(filas: FilaMasivoComprobanteDto[], solicitados: number): ResultadoMasivoComprobantesDto {
  const n = (r: ResultadoFilaMasivo) => filas.filter((f) => f.resultado === r).length;
  return {
    resumen: {
      solicitados, aplicados: n(ResultadoFilaMasivo.APLICADO), descartados: n(ResultadoFilaMasivo.DESCARTADO),
      omitidos: n(ResultadoFilaMasivo.OMITIDO), fallidos: n(ResultadoFilaMasivo.FALLIDO),
    },
    filas,
  };
}

/** Por qué no se tocó una fila que no está pendiente (o no existe), en copy claro. */
function motivoNoPendiente(f: Fila | undefined): string | null {
  if (!f) return 'El comprobante no existe.';
  if (f.estado === EstadoComprobante.APLICADO) return 'Ya está aplicado; no se toca en masivo.';
  if (f.estado === EstadoComprobante.DESCARTADO) return 'Ya está descartado.';
  if (f.estado !== EstadoComprobante.PENDIENTE) return 'No está pendiente.';
  return null;
}

/** Errores de `aplicar` que no son un fallo: la fila cambió mientras corría el lote. */
const OMITIBLES: readonly CodigoErrorComprobante[] = [CodigoErrorComprobante.YA_RESUELTO, CodigoErrorComprobante.NO_ENCONTRADO, CodigoErrorComprobante.MOTIVO_REQUERIDO];

/** Bug #15217: lo que solo puede aplicar una persona explicando por qué, comprobante a comprobante. */
function motivoUnoAUno(causa: CausaMotivo, selloNegado: boolean): string | null {
  switch (causa) {
    case 'placa_contradice': return 'La placa leída no es la del trámite: aplícalo uno a uno y escribe el motivo.';
    case 'sin_sello': return `${selloNegado ? 'No tiene sello de pago' : 'No vimos el sello de pago'}: aplícalo uno a uno y escribe el motivo.`;
    case 'cambia_tipo': return 'Se leyó como un documento que no es un pago: aplícalo uno a uno y escribe el motivo.';
    default: return null;
  }
}

/** Fallo de una fila → resultado con copy claro. Lo inesperado se registra (id) y no filtra detalle al cliente. */
function deFallo(id: string, e: unknown): FilaMasivoComprobanteDto {
  if (e instanceof ComprobanteError) {
    const resultado = OMITIBLES.includes(e.codigo)
      ? ResultadoFilaMasivo.OMITIDO : ResultadoFilaMasivo.FALLIDO;
    return { id, resultado, motivo: e.message };
  }
  log.error({ comprobanteId: id, err: e instanceof Error ? e.name : 'desconocido' }, 'Fallo inesperado en operación masiva de comprobantes');
  return { id, resultado: ResultadoFilaMasivo.FALLIDO, motivo: 'Error interno al procesar este comprobante. Inténtalo de nuevo.' };
}

export async function aplicarMasivo(idsEntrada: string[], ctx: ComprobanteCtx, conceptoForzado?: ConceptoCosto): Promise<ResultadoMasivoComprobantesDto> {
  const ids = unicos(idsEntrada);
  const filasDb = await leer(ids);
  const filas: FilaMasivoComprobanteDto[] = [];
  for (const id of ids) {
    const f = filasDb.get(id);
    const noPend = motivoNoPendiente(f);
    if (noPend) { filas.push({ id, resultado: ResultadoFilaMasivo.OMITIDO, motivo: noPend }); continue; }
    const c = f!;
    if (!c.tramiteId) { filas.push({ id, resultado: ResultadoFilaMasivo.OMITIDO, motivo: 'Sin trámite asociado: elígelo y aplícalo uno a uno.' }); continue; }
    const concepto = conceptoForzado ?? c.concepto;
    if (!concepto) { filas.push({ id, resultado: ResultadoFilaMasivo.OMITIDO, motivo: 'No se pudo determinar el concepto del pago: aplícalo uno a uno.' }); continue; }
    if (c.esPago === null) { filas.push({ id, resultado: ResultadoFilaMasivo.OMITIDO, motivo: 'No está claro si es un pago: confírmalo y aplícalo uno a uno.' }); continue; }
    if (concepto === ConceptoCosto.SERVICIOS_ADICIONALES && c.esPago) {
      filas.push({ id, resultado: ResultadoFilaMasivo.OMITIDO, motivo: 'Un pago de servicios adicionales exige elegir el servicio: aplícalo uno a uno.' }); continue;
    }
    const seguro = lecturaSeguraDe(c);
    const causas = causasDeMotivo(seguro, { placa: c.placaTramite, concepto: concepto as ConceptoCosto, esPago: c.esPago, cambiaDato: false });
    const omitir = causas.map((causa) => motivoUnoAUno(causa, seguro.selloNegado)).find((m) => m !== null);
    if (omitir) { filas.push({ id, resultado: ResultadoFilaMasivo.OMITIDO, motivo: omitir }); continue; }
    // El concepto lo eligió la persona para todo el lote: esa es la explicación, como en reclasificar.
    const motivo = causas.includes('cambia_concepto') ? { motivo: `Concepto cambiado en masa a ${concepto}` } : {};
    try {
      await aplicar(id, { tramiteId: c.tramiteId, concepto, esPago: c.esPago, campos: {}, ...motivo }, ctx);
      filas.push({ id, resultado: ResultadoFilaMasivo.APLICADO, motivo: null });
    } catch (e) { filas.push(deFallo(id, e)); }
  }
  const r = resumir(filas, ids.length);
  log.info({ por: ctx.userId, conceptoForzado: conceptoForzado ?? null, ...r.resumen }, 'Aplicación masiva de comprobantes');
  return r;
}

export async function descartarMasivo(idsEntrada: string[], motivo: string, ctx: ComprobanteCtx): Promise<ResultadoMasivoComprobantesDto> {
  const ids = unicos(idsEntrada);
  const filasDb = await leer(ids);
  const filas: FilaMasivoComprobanteDto[] = [];
  for (const id of ids) {
    const noPend = motivoNoPendiente(filasDb.get(id));
    if (noPend) { filas.push({ id, resultado: ResultadoFilaMasivo.OMITIDO, motivo: noPend }); continue; }
    try {
      await descartar(id, motivo, ctx);
      filas.push({ id, resultado: ResultadoFilaMasivo.DESCARTADO, motivo: null });
    } catch (e) { filas.push(deFallo(id, e)); }
  }
  const r = resumir(filas, ids.length);
  log.info({ por: ctx.userId, ...r.resumen }, 'Descarte masivo de comprobantes');
  return r;
}
