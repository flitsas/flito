// Comprobantes — RECLASIFICAR el concepto de comprobantes YA APLICADOS (Bug #15068).
//
// Un pago aplicado con el concepto equivocado (p. ej. un derecho de tránsito aplicado como otro tipo) no descontó de la
// bolsa. Antes solo se corregía desaplicando y reaplicando uno a uno; aquí es UNA operación (ids 1..100, la individual
// es la de un id), con vista previa que no escribe.
//
// Por comprobante, UNA transacción propia (secuencial; el que falla no tumba a los demás) con el orden de locks RN-C9
// comprobante → trámite → bolsas:
//   1. `FOR UPDATE` del comprobante y revalidación bajo el lock (aplicado, pago, concepto distinto, mes en curso).
//   2. `bloquearTramiteVivo`.
//   3. `desaplicarEnTx` (destino `pendiente`, dueño `pendiente`): las MISMAS guardas y reversas de desaplicar
//      (derecho pagado → `dueno_no_reversible`, honorario liquidado, `periodo_cerrado`, servicio no reversible).
//   4. `prepararAplicacion` + `enTx` con `sinGuardaPrevia` y el ejecutor = esta tx, sobre el MISMO trámite, el MISMO soporte
//      (se retipa, sin S3) y con el concepto nuevo, el `valor` YA GUARDADO del
//      comprobante (lo cobrado/documentado, también si se tipeó a mano; la extracción solo de respaldo si la columna es
//      nula), `esPago` = true y la fecha de pago de su extracción: la guarda del
//      dueño, el índice único trámite × concepto y el gancho `descontarComprobante` son los de aplicar (nada se duplica).
//   Cualquier fallo → rollback de ese comprobante: sigue aplicado con su concepto de antes.
// Decisión (SOAT / derecho como concepto NUEVO): su pago se escribe TRAS el commit (D1 de `duenos.ts`), igual que en
// `reemplazar`. Se admiten porque el derecho de tránsito es el caso que motiva la HU; si el dueño rechaza después, el
// comprobante queda `pendiente` con la bolsa revertida y la fila sale `fallido` diciéndolo.
// Solo pagos (`es_pago`): la documentación no descuenta de ninguna bolsa. Servicios adicionales como destino se omite
// (exige elegir el servicio: corrígelo uno a uno).
// Preview: la misma ruta dentro de una tx que SIEMPRE se deshace (nada se escribe, el SOAT/derecho no se paga).
// Logs: solo ids y conteos, nunca placa/VIN/NIT.
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  CodigoErrorComprobante, CONCEPTOS_COSTO, ConceptoCosto, EstadoComprobante, ResultadoFilaReclasificar, TOPE_COMPROBANTES_MASIVO,
  type BolsaDestinoReclasificarDto, type DescuentoBolsaDto, type FilaReclasificarDto, type FilaReclasificarPreviewDto,
  type ReclasificarPreviewDto, type ResultadoReclasificarDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoBolsasUnicas, flitoComprobantes, flitoTramites, vehicles } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { bloquearTramiteVivo, TramiteNoEncontradoError, type Tx } from '../finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js';
import { diaColombia } from '../flito-bolsas/flito-bolsas.descuento.js';
import { TramiteNoVigenteError } from '../../shared/tramite-vigente.js';
import { prepararAplicacion, type AplicacionPreparada } from './flito-comprobantes.aplicar.js';
import { desaplicarEnTx, traducirChoqueLlaveBolsa } from './flito-comprobantes.desaplicar.js';
import { columnasDeLectura, ComprobanteError, type ComprobanteCtx } from './flito-comprobantes.service.js';

const log = loggerFor('flito-comprobantes-reclasificar');

export const reclasificarSchema = z.object({
  ids: z.array(z.string().guid()).min(1, 'Elige al menos un comprobante')
    .max(TOPE_COMPROBANTES_MASIVO, `Máximo ${TOPE_COMPROBANTES_MASIVO} comprobantes por operación`),
  concepto: z.enum(CONCEPTOS_COSTO as [ConceptoCosto, ...ConceptoCosto[]]),
});

const SIN_VALOR = 'Este comprobante no tiene un valor registrado; aplíquelo de nuevo desde el detalle.';

/** Salida controlada de la tx de un comprobante: no se escribe nada de él. */
class Omitir extends Error {}
/** La simulación (preview) terminó bien: deshace la tx devolviendo lo que habría pasado. */
class Simulado extends Error { constructor(public salida: Salida) { super('simulado'); } }

interface Salida { conceptoAnterior: ConceptoCosto; tramiteId: string; valor: number | null; plan: AplicacionPreparada; bolsa: DescuentoBolsaDto | null }

/** Códigos de ComprobanteError que son «no aplica» (nada cambió y es esperable) y no un fallo. */
const FALLO_REAL: ReadonlySet<string> = new Set([CodigoErrorComprobante.DESCUENTO_EN_CONFLICTO]);

const unicos = (ids: string[]): string[] => [...new Set(ids)];
const mes = (d: Date): string => diaColombia(d).slice(0, 7);
const aNumero = (v: string | null): number | null => (v === null ? null : Number(v));

type Salio = { ok: true; s: Salida } | { ok: false; resultado: 'omitido' | 'fallido'; motivo: string; conceptoAnterior: ConceptoCosto | null };

/** Todo el trabajo de UN comprobante dentro de su tx (comprobante → trámite → bolsas). */
async function enTransaccion(tx: Tx, id: string, nuevo: ConceptoCosto, ctx: ComprobanteCtx, ref: { plan?: AplicacionPreparada; anterior?: ConceptoCosto }): Promise<Salida> {
  const [c] = await tx.select({
    estado: flitoComprobantes.estado, concepto: flitoComprobantes.concepto, esPago: flitoComprobantes.esPago, tramiteId: flitoComprobantes.tramiteId,
    aplicadoEn: flitoComprobantes.aplicadoEn, valor: flitoComprobantes.valor, soporteId: flitoComprobantes.soporteId,
    soporteAplicadoId: flitoComprobantes.soporteAplicadoId, servicioTipoId: flitoComprobantes.servicioTipoId,
    extraccion: flitoComprobantes.extraccion, extraccionDestino: flitoComprobantes.extraccionDestino,
  }).from(flitoComprobantes).where(eq(flitoComprobantes.id, id)).for('update').limit(1);
  if (!c) throw new Omitir('El comprobante no existe.');
  if (c.estado !== EstadoComprobante.APLICADO || !c.tramiteId || !c.concepto) throw new Omitir('No está aplicado: solo se reclasifican comprobantes aplicados.');
  if (c.concepto === nuevo) throw new Omitir('Ya tiene ese concepto.');
  if (c.esPago !== true) throw new Omitir('Solo se reclasifican pagos; la documentación adjunta no descuenta de ninguna bolsa.');
  if (!c.aplicadoEn || mes(c.aplicadoEn) !== mes(new Date())) throw new Omitir('Periodo anterior: no se reclasifica.');
  if (nuevo === ConceptoCosto.SERVICIOS_ADICIONALES) throw new Omitir('Un pago de servicios adicionales exige elegir el servicio: aplícalo uno a uno.');
  // El valor se decide ANTES de desaplicar (que lo limpia): la columna manda; la extracción, solo si la columna es nula.
  const valorGuardado = c.valor ?? columnasDeLectura({ extraccion: c.extraccion as never, extraccionDestino: c.extraccionDestino as never, tipoDestino: null }).valor;
  if (!valorGuardado) throw new Omitir(SIN_VALOR);
  const anterior = c.concepto as ConceptoCosto;
  ref.anterior = anterior;
  try {
    await bloquearTramiteVivo(tx, c.tramiteId);
  } catch (e) {
    if (e instanceof TramiteNoEncontradoError) throw new Omitir('El trámite no existe.');
    if (e instanceof TramiteNoVigenteError) throw new Omitir('El trámite está anulado: no se reclasifica.');
    throw e;
  }
  const motivo = `Reclasificado de ${anterior} a ${nuevo}`;
  await desaplicarEnTx(tx, id, { destino: 'pendiente', motivo, duenoA: 'pendiente' }, ctx);
  const plan = await prepararAplicacion(id, { tramiteId: c.tramiteId, concepto: nuevo, esPago: true, campos: {}, motivo }, ctx, {
    sinGuardaPrevia: true, ejecutor: tx, reutilizarSoporteAplicadoId: c.soporteAplicadoId ?? c.soporteId, valor: valorGuardado,
  });
  ref.plan = plan;
  await plan.enTx(tx);
  return { conceptoAnterior: anterior, tramiteId: c.tramiteId, valor: aNumero(c.valor), plan, bolsa: plan.descuentoBolsa() };
}

/** Un comprobante: tx propia; con `simular` la tx siempre se deshace y no se paga ningún dueño. */
async function procesar(id: string, nuevo: ConceptoCosto, ctx: ComprobanteCtx, simular: boolean): Promise<Salio> {
  let salida: Salida | null = null;
  let anterior: ConceptoCosto | null = null;
  const ref: { plan?: AplicacionPreparada; anterior?: ConceptoCosto } = {};
  try {
    await db.transaction(async (tx) => {
      const s = await enTransaccion(tx, id, nuevo, ctx, ref);
      anterior = s.conceptoAnterior;
      if (simular) throw new Simulado(s);
      salida = s;
    });
  } catch (e) {
    if (e instanceof Simulado) return { ok: true, s: e.salida };
    if (e instanceof Omitir) return { ok: false, resultado: 'omitido', motivo: e.message, conceptoAnterior: ref.anterior ?? null };
    return clasificar(e, id, nuevo, ref.anterior ?? null, ref.plan);
  }
  if (!salida) return { ok: false, resultado: 'fallido', motivo: 'Error interno al procesar este comprobante.', conceptoAnterior: anterior };
  const s = salida as Salida;
  try {
    await s.plan.trasCommit(); // el pago de SOAT / derecho se escribe aquí (ver cabecera)
  } catch (e) {
    const msg = e instanceof ComprobanteError ? e.message : 'El dueño rechazó el pago.';
    log.error({ comprobanteId: id, concepto: nuevo }, 'El dueño rechazó el pago tras reclasificar; el comprobante quedó pendiente');
    return { ok: false, resultado: 'fallido', motivo: `${msg} El comprobante quedó pendiente: vuelve a aplicarlo.`, conceptoAnterior: s.conceptoAnterior };
  }
  return { ok: true, s };
}

async function clasificar(e0: unknown, id: string, nuevo: ConceptoCosto, anterior: ConceptoCosto | null, plan?: AplicacionPreparada): Promise<Salio> {
  const base = traducirChoqueLlaveBolsa(e0);
  // El 23505 del índice único trámite × concepto (honorarios): «ese trámite ya tiene un comprobante de X».
  const e = base !== e0 ? base : plan ? await plan.traducirError(e0) : e0;
  if (e instanceof ComprobanteError) {
    const fallo = FALLO_REAL.has(e.codigo);
    return { ok: false, resultado: fallo ? 'fallido' : 'omitido', motivo: mensajeDe(e, nuevo), conceptoAnterior: anterior };
  }
  log.error({ comprobanteId: id, err: e instanceof Error ? e.name : 'desconocido' }, 'Fallo inesperado al reclasificar un comprobante');
  return { ok: false, resultado: 'fallido', motivo: 'Error interno al procesar este comprobante. Inténtalo de nuevo.', conceptoAnterior: anterior };
}

/** `valor_ya_documentado` (índice único parcial) en el copy pedido; el resto, el mensaje del error. */
function mensajeDe(e: ComprobanteError, nuevo: ConceptoCosto): string {
  if (e.codigo === CodigoErrorComprobante.VALOR_YA_DOCUMENTADO) return `Ese trámite ya tiene un comprobante de ${nuevo}.`;
  const d = e.extra?.detalle;
  return d && !e.message.includes(d) ? `${e.message}. ${d}` : e.message;
}

interface Contexto { idFlit: string | null; placa: string | null; tramiteId: string | null; concepto: ConceptoCosto | null; valor: number | null }

async function contextos(ids: string[]): Promise<Map<string, Contexto>> {
  const filas = await db.select({
    id: flitoComprobantes.id, tramiteId: flitoComprobantes.tramiteId, concepto: flitoComprobantes.concepto, valor: flitoComprobantes.valor,
    idFlit: flitoTramites.idFlit, placa: vehicles.plate,
  }).from(flitoComprobantes)
    .leftJoin(flitoTramites, eq(flitoTramites.id, flitoComprobantes.tramiteId))
    .leftJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .where(inArray(flitoComprobantes.id, ids));
  return new Map(filas.map((f) => [f.id, {
    idFlit: f.idFlit ?? null, placa: f.placa ?? null, tramiteId: f.tramiteId ?? null,
    concepto: (f.concepto as ConceptoCosto | null) ?? null, valor: aNumero(f.valor),
  }]));
}

async function bolsasDe(movs: DescuentoBolsaDto['movimientos']): Promise<BolsaDestinoReclasificarDto[]> {
  if (movs.length === 0) return [];
  const bolsas = await db.select({ id: flitoBolsasUnicas.id, nombre: flitoBolsasUnicas.nombre }).from(flitoBolsasUnicas)
    .where(inArray(flitoBolsasUnicas.id, movs.map((m) => m.bolsaId)));
  const nombre = new Map(bolsas.map((b) => [b.id, b.nombre]));
  return movs.map((m) => ({ bolsaId: m.bolsaId, nombre: nombre.get(m.bolsaId) ?? '', alcance: m.alcance, valor: m.valor }));
}

/** `POST /reclasificar-preview`: la simulación completa (guardas, reversa, reaplicación, descuento) que se deshace. */
export async function previewReclasificar(idsEntrada: string[], nuevo: ConceptoCosto, ctx: ComprobanteCtx): Promise<ReclasificarPreviewDto> {
  const ids = unicos(idsEntrada);
  const ctxs = await contextos(ids);
  const filas: FilaReclasificarPreviewDto[] = [];
  for (const id of ids) {
    const k = ctxs.get(id);
    const base = {
      id, tramiteId: k?.tramiteId ?? null, idFlit: k?.idFlit ?? null, placa: k?.placa ?? null,
      conceptoActual: k?.concepto ?? null, conceptoNuevo: nuevo, valor: k?.valor ?? null,
    };
    const r = await procesar(id, nuevo, ctx, true);
    if (r.ok) filas.push({ ...base, resultado: 'reclasificable', motivo: null, bolsaDestino: await bolsasDe(r.s.bolsa?.movimientos ?? []) });
    else filas.push({ ...base, resultado: 'omitido', motivo: r.motivo, bolsaDestino: [] });
  }
  const buenas = filas.filter((f) => f.resultado === 'reclasificable');
  const valorADescontar = Math.round(buenas.flatMap((f) => f.bolsaDestino).reduce((a, b) => a + b.valor, 0) * 100) / 100;
  return {
    resumen: { solicitados: ids.length, reclasificables: buenas.length, omitidos: filas.length - buenas.length, valorADescontar },
    filas,
  };
}

/** `POST /reclasificar`: secuencial, una tx por comprobante, resultado PARCIAL. */
export async function reclasificar(idsEntrada: string[], nuevo: ConceptoCosto, ctx: ComprobanteCtx): Promise<ResultadoReclasificarDto> {
  const ids = unicos(idsEntrada);
  const filas: FilaReclasificarDto[] = [];
  for (const id of ids) {
    const r = await procesar(id, nuevo, ctx, false);
    if (r.ok) {
      filas.push({
        id, resultado: ResultadoFilaReclasificar.RECLASIFICADO, motivo: null, conceptoAnterior: r.s.conceptoAnterior,
        descuentos: r.s.bolsa?.movimientos ?? [], descuentosOmitidos: r.s.bolsa?.omitidos ?? [],
      });
    } else {
      filas.push({ id, resultado: r.resultado, motivo: r.motivo, conceptoAnterior: r.conceptoAnterior, descuentos: [], descuentosOmitidos: [] });
    }
  }
  const n = (x: ResultadoFilaReclasificar) => filas.filter((f) => f.resultado === x).length;
  const resumen = {
    solicitados: ids.length, reclasificados: n(ResultadoFilaReclasificar.RECLASIFICADO),
    omitidos: n(ResultadoFilaReclasificar.OMITIDO), fallidos: n(ResultadoFilaReclasificar.FALLIDO),
  };
  log.info({ por: ctx.userId, concepto: nuevo, ...resumen }, 'Reclasificación de comprobantes');
  return { resumen, filas };
}
