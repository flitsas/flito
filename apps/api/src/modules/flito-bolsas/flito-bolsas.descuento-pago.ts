// FLITO — descuento de bolsa cuando un ítem queda PAGADO por su MÓDULO DUEÑO (Bug #14815, Épica #13412,
// ADR-0053; diseño `docs/diseno/bug-14815-bolsas-descuento-y-multibolsa.md` Partes A y B).
//
// Antes de este Bug solo descontaba el comprobante universal (`flito-comprobantes.aplicar.ts`). El pago se
// cobra ahora POR ÍTEM, venga de donde venga:
//   - impuesto: `conciliar` (carga masiva, recibo de caja, por fase) y la revisión resuelta a mano;
//   - SOAT: `pagarEnTx` (factura directa, revisión, el universal tras su commit);
//   - derecho: `registrar` (carga manual, Drive, el universal tras su commit);
//   - y la reversa manual de Operaciones HACIA `pagado`.
//
// Reglas (las RN-C* de `flito-bolsas.descuento.ts` y RN-T* de `flito-bolsas.descuento-transito.ts`, con estas
// precisiones):
//   RN-P1 `aplicadoEn` = el instante en que el ítem quedó pagado EN EL SISTEMA (`new Date()` del embudo), no la
//         fecha impresa en el recibo: «corte» significa lo mismo que en el universal (RN-C2). El backfill
//         (`{ backfill: true }`) pasa el instante real del pago y el movimiento se fecha ESE día (decisión
//         humana del Bug #14815); si su mes está cerrado, `periodoImputable` lo corre al primero abierto.
//   RN-P2 `valor`: SOAT `valor_pagado`, impuesto `valor_pagado`, derecho `valor`. Sin valor > 0 no hay asiento.
//   RN-P3 Sin doble cobro entre vías (ADR-0006): impuesto/derecho `salida:<concepto>:<tramiteId>` y
//         `consumo:<concepto>:<tramiteId>`; SOAT `salida:soat:<soatId>` / `consumo:soat:<soatId>`. La llave la
//         comparte el universal; una salida viva previa con `…comprobante:<id>` del mismo ítem se reconoce por
//         chequeo semántico. Ya cobrado por un comprobante (universal u otro módulo) → idempotente.
//   RN-P4 Orden de locks (RN-C9 extendido): cada embudo llama a este archivo ANTES de escribir su propia fila;
//         aquí se bloquea el trámite (impuesto/derecho) → bolsa compañía → bolsa tránsito. El SOAT no bloquea
//         trámite: puede no tenerlo (o servir a varios) y el universal del SOAT corre en otra tx (tras su commit).
//   RN-P5 El movimiento va con `origen='comprobante'`, `comprobante_id` NULL y `soporte_id` NULL: atar el
//         soporte impediría reemplazarlo/eliminarlo (FK RESTRICT; Épica #14783). El vínculo es trámite/SOAT +
//         concepto + llave.
//   RN-P6 Reversión (Parte B): sacar el ítem de `pagado` (reversa manual) o reemplazar el comprobante de pago
//         del impuesto revierte las salidas VIVAS del ítem (de cualquier vía) con entrada enlazada; periodo
//         cerrado → `PeriodoCerradoError` ANTES de escribir nada (la ruta lo traduce a 409 `periodo_cerrado`).
//   RN-P7 Ley 1581: los logs llevan solo ids.

import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { CodigoErrorBolsa, ConceptoCosto, EstadoImpuesto, EstadoSoat, type DescuentoBolsaDto } from '@operaciones/shared-types';
import { clients, flitoBolsasUnicasMovimientos, flitoImpuestos, flitoSoat, flitoTramites } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { bloquearTramite } from '../finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js';
import {
  cobrarCompania, contextoTramite, corteVigente, diaColombia, exigirSalidasReversibles, gestionaConcepto, omitido,
  omitidoAmbos, PeriodoCerradoError, REGLAS, revertirSalidas, salidasVivasDe, unir, vacio, type OpcionesDescuento,
} from './flito-bolsas.descuento.js';
import type { db } from '../../db/client.js';
import { descontarTransito } from './flito-bolsas.descuento-transito.js';
import { type CtxUsuario, num, PREFIJO_SALIDA, type Tx } from './flito-bolsas.libro.js';
import { PREFIJO_CONSUMO } from './flito-bolsas-transito.service.js';

const log = loggerFor('flito-bolsas-descuento-pago');

export type ConceptoPagoItem = typeof ConceptoCosto.SOAT | typeof ConceptoCosto.IMPUESTO | typeof ConceptoCosto.DERECHO;

/** El ítem que quedó pagado por su módulo. */
export interface PagoItem {
  concepto: ConceptoPagoItem;
  /** `flito_soat.id`, `flito_impuestos.id` o `flito_derechos_tramite.id` (este último puede no existir aún). */
  registroId: string;
  /** Obligatorio para impuesto y derecho; en SOAT, el trámite si se conoce (si no, se busca uno). */
  tramiteId: string | null;
  valor: string | null;
  /** RN-P1. */
  aplicadoEn: Date;
}

/** Quien paga, tal como lo traen los contextos de los módulos dueños. */
export interface QuienPaga { userId: number | null; username?: string | null }

const usuario = (q: QuienPaga): CtxUsuario => ({ userId: q.userId, nombre: q.username ?? '' });

export { PeriodoCerradoError };

/** RN-P6: el cuerpo del 409 `periodo_cerrado` de las rutas de los módulos dueños — el mismo del universal. */
export function cuerpoPeriodoCerrado(e: PeriodoCerradoError) {
  return { error: e.message, codigo: CodigoErrorBolsa.PERIODO_CERRADO, bolsaId: e.bolsaId, bolsaNombre: e.bolsaNombre, periodo: e.periodo };
}

/** Lo que el lado compañía necesita de un SOAT (RN-C3/RN-C4), sin pasar por el trámite. */
async function contextoSoat(tx: Tx, soatId: string, tramiteId: string | null) {
  const [f] = await tx.select({
    companiaId: flitoSoat.companiaId, soatOrigen: flitoSoat.origen, soatExcepcion: flitoSoat.excepcionAutogestion,
    soatAutogestionable: clients.soatAutogestionable,
  }).from(flitoSoat).leftJoin(clients, eq(flitoSoat.companiaId, clients.id)).where(eq(flitoSoat.id, soatId)).limit(1);
  if (!f) return null;
  // El movimiento lleva un trámite si lo hay (el primero que usa el SOAT); un SOAT sin trámite asienta con NULL.
  const tramite = tramiteId ?? (await tx.select({ id: flitoTramites.id }).from(flitoTramites)
    .where(eq(flitoTramites.soatId, soatId)).orderBy(asc(flitoTramites.createdAt)).limit(1))[0]?.id ?? null;
  const gestiona = gestionaConcepto(ConceptoCosto.SOAT, {
    soatOrigen: f.soatOrigen, soatAutogestionable: f.soatAutogestionable, soatExcepcion: f.soatExcepcion,
  } as Parameters<typeof gestionaConcepto>[1]);
  return { companiaId: f.companiaId, tramiteId: tramite, gestiona };
}

/**
 * El gancho (Parte A). Dentro de la tx del embudo, ANTES de que escriba su fila (RN-P4). Nunca lanza por saldo
 * ni por negocio; sí por error de BD. Idempotente (RN-P3). `null` = corte apagado (RN-C2).
 */
export async function descontarPagoDeItem(
  tx: Tx, item: PagoItem, ctx: CtxUsuario, o: OpcionesDescuento = {},
): Promise<DescuentoBolsaDto | null> {
  const corte = await corteVigente(tx);
  if (corte === null) return null;
  if (o.backfill !== true && item.aplicadoEn.getTime() < corte.getTime()) return omitidoAmbos('antes_del_corte');
  const valor = num(item.valor);
  if (!(valor > 0)) return vacio();
  const fecha = diaColombia(item.aplicadoEn);
  const observacion = o.observacion ?? 'Descuento al cargar el pago en el módulo';

  let compania: DescuentoBolsaDto;
  let tramiteId = item.tramiteId;
  let soatId: string | null = null;
  if (item.concepto === ConceptoCosto.SOAT) {
    soatId = item.registroId;
    const f = await contextoSoat(tx, soatId, item.tramiteId);
    tramiteId = f?.tramiteId ?? null;
    compania = f ? await cobrarCompania(tx, { comprobanteId: null, tramiteId, soatId, companiaId: f.companiaId, concepto: item.concepto, gestiona: f.gestiona },
      valor, fecha, ctx, observacion) : omitido('sin_compania');
  } else {
    const f = tramiteId ? await contextoTramite(tx, tramiteId) : undefined;
    compania = f && f.companiaId !== null
      ? await cobrarCompania(tx, {
        comprobanteId: null, tramiteId, soatId: null, companiaId: f.companiaId, concepto: item.concepto, gestiona: gestionaConcepto(item.concepto, f),
      }, valor, fecha, ctx, observacion)
      : omitido('sin_compania');
  }
  // RN-C9: compañía primero (bloqueó su bolsa), después tránsito.
  const transito = await descontarTransito(tx, {
    comprobanteId: null, tramiteId, soatId, concepto: item.concepto, valor, fecha, observacion: o.observacion ?? 'Consumo al cargar el pago en el módulo',
  }, ctx, REGLAS);
  const r = unir(compania, transito);
  log.info({ concepto: item.concepto, registroId: item.registroId, tramiteId, movimientos: r.movimientos.map((m) => m.movimientoId), omitidos: r.omitidos.map((m) => m.motivo) },
    'Pago por módulo evaluado contra las bolsas');
  return r;
}

/** RN-P6: las salidas vivas del ítem (de cualquier vía), como predicado sobre el libro. */
function delItem(item: Pick<PagoItem, 'concepto' | 'registroId' | 'tramiteId'>): SQL | undefined {
  const M = flitoBolsasUnicasMovimientos;
  if (item.concepto === ConceptoCosto.SOAT) {
    return inArray(M.llaveIdempotencia, [`${PREFIJO_SALIDA}soat:${item.registroId}`, `${PREFIJO_CONSUMO}soat:${item.registroId}`]);
  }
  if (!item.tramiteId) return sql`false`;
  return and(eq(M.tramiteId, item.tramiteId), eq(M.concepto, item.concepto));
}

/** D14 por ítem: lanza `PeriodoCerradoError` si alguna salida viva del ítem cayó en un periodo cerrado. */
export async function exigirDescuentoDeItemReversible(tx: Tx, item: Pick<PagoItem, 'concepto' | 'registroId' | 'tramiteId'>): Promise<void> {
  await exigirSalidasReversibles(tx, delItem(item));
}

/** Épica #14783 (R5): el ítem de bolsa de un registro, el mismo de los embudos (impuesto con su trámite; SOAT sin él, RN-P4). */
export async function itemDeRegistro(
  lector: Tx | typeof db, r: { tipo: 'soat' | 'impuesto'; id: string },
): Promise<Pick<PagoItem, 'concepto' | 'registroId' | 'tramiteId'> | null> {
  if (r.tipo === 'soat') return { concepto: ConceptoCosto.SOAT, registroId: r.id, tramiteId: null };
  const [f] = await lector.select({ tramiteId: flitoImpuestos.tramiteId }).from(flitoImpuestos).where(eq(flitoImpuestos.id, r.id)).limit(1);
  return f ? { concepto: ConceptoCosto.IMPUESTO, registroId: r.id, tramiteId: f.tramiteId } : null;
}

/** Épica #14783 (R5): lo que `revertirDescuentoDeItem` devolvería hoy (mismo predicado). null = no hay salidas vivas. */
export async function descuentoVivoDeItem(
  lector: Tx | typeof db, item: Pick<PagoItem, 'concepto' | 'registroId' | 'tramiteId'>,
): Promise<number | null> {
  const salidas = await salidasVivasDe(lector, delItem(item));
  return salidas.length === 0 ? null : salidas.reduce((a, s) => a + num(s.valor), 0);
}

/** Entrada enlazada por cada salida viva del ítem; libera su llave (`rev:`). Segunda llamada = no-op. */
export async function revertirDescuentoDeItem(
  tx: Tx, item: Pick<PagoItem, 'concepto' | 'registroId' | 'tramiteId'>, ctx: CtxUsuario, o: { motivo: string; compensacion?: boolean },
) {
  return revertirSalidas(tx, delItem(item), ctx, o);
}

// ─────────────────── Llamadas de una línea desde los embudos (techo de max-lines) ───────────────────

/** Impuesto: el trámite (1:1, `UNIQUE tramite_id`) y su valor pagado actual. */
async function impuesto(tx: Tx, impuestoId: string) {
  const [f] = await tx.select({ tramiteId: flitoImpuestos.tramiteId, valorPagado: flitoImpuestos.valorPagado })
    .from(flitoImpuestos).where(eq(flitoImpuestos.id, impuestoId)).limit(1);
  return f;
}

/** `conciliar` y la revisión resuelta a mano: bloquea el trámite y cobra, ANTES de escribir `pagado`. */
export async function cobrarPagoImpuesto(tx: Tx, impuestoId: string, valor: string | null, quien: QuienPaga): Promise<DescuentoBolsaDto | null> {
  const f = await impuesto(tx, impuestoId);
  if (!f) return null;
  await bloquearTramite(tx, f.tramiteId);
  return descontarPagoDeItem(tx, { concepto: ConceptoCosto.IMPUESTO, registroId: impuestoId, tramiteId: f.tramiteId, valor, aplicadoEn: new Date() }, usuario(quien));
}

/** `pagarEnTx` del SOAT, antes de escribir `pagado` (RN-P4: sin lock de trámite). */
export async function cobrarPagoSoat(tx: Tx, soatId: string, valor: string | null, quien: QuienPaga): Promise<DescuentoBolsaDto | null> {
  return descontarPagoDeItem(tx, { concepto: ConceptoCosto.SOAT, registroId: soatId, tramiteId: null, valor, aplicadoEn: new Date() }, usuario(quien));
}

/** `registrar` del derecho, antes del INSERT: bloquea el trámite y cobra. */
export async function cobrarPagoDerecho(tx: Tx, tramiteId: string, valor: string | null, quien: QuienPaga): Promise<DescuentoBolsaDto | null> {
  await bloquearTramite(tx, tramiteId);
  return descontarPagoDeItem(tx, { concepto: ConceptoCosto.DERECHO, registroId: tramiteId, tramiteId, valor, aplicadoEn: new Date() }, usuario(quien));
}

/**
 * Reversa manual del impuesto (`reversarEnTx`), ANTES de su UPDATE. Desde `pagado` a otro estado: exige el periodo
 * abierto y revierte (RN-P6; `PeriodoCerradoError` sin escribir nada). Hacia `pagado`: cobra como cualquier pago.
 */
export async function bolsaAlReversarImpuesto(
  tx: Tx, impuestoId: string, desde: string, hacia: string, motivo: string, quien: QuienPaga,
): Promise<void> {
  if ((desde === EstadoImpuesto.PAGADO) === (hacia === EstadoImpuesto.PAGADO)) return;
  const f = await impuesto(tx, impuestoId);
  if (!f) return;
  await bloquearTramite(tx, f.tramiteId);
  const item = { concepto: ConceptoCosto.IMPUESTO, registroId: impuestoId, tramiteId: f.tramiteId } as const;
  if (hacia === EstadoImpuesto.PAGADO) {
    await descontarPagoDeItem(tx, { ...item, valor: f.valorPagado, aplicadoEn: new Date() }, usuario(quien));
    return;
  }
  await exigirDescuentoDeItemReversible(tx, item);
  await revertirDescuentoDeItem(tx, item, usuario(quien), { motivo: `Reversa del impuesto: ${motivo.trim()}` });
}

/** Reversa manual del SOAT (`reversarEnTx`), ANTES de su UPDATE. Mismas reglas que el impuesto. */
export async function bolsaAlReversarSoat(
  tx: Tx, soatId: string, desde: string, hacia: string, motivo: string, quien: QuienPaga,
): Promise<void> {
  if ((desde === EstadoSoat.PAGADO) === (hacia === EstadoSoat.PAGADO)) return;
  const item = { concepto: ConceptoCosto.SOAT, registroId: soatId, tramiteId: null } as const;
  if (hacia === EstadoSoat.PAGADO) {
    const [f] = await tx.select({ valor: flitoSoat.valorPagado }).from(flitoSoat).where(eq(flitoSoat.id, soatId)).limit(1);
    await descontarPagoDeItem(tx, { ...item, valor: f?.valor ?? null, aplicadoEn: new Date() }, usuario(quien));
    return;
  }
  await exigirDescuentoDeItemReversible(tx, item);
  await revertirDescuentoDeItem(tx, item, usuario(quien), { motivo: `Reversa del SOAT: ${motivo.trim()}` });
}

/**
 * Reemplazo del comprobante de pago del impuesto (`flito-recibos.reemplazo.ts`), dentro de su tx y ANTES del
 * `FOR UPDATE` del impuesto (orden trámite → bolsa → impuesto, RN-R5): revierte lo cobrado y vuelve a cobrar hoy
 * (neto cero si el valor no cambia). Épica #14783 (D8, 2-dic-2026): con `valorNuevo` (el valor del pago nuevo leído CON
 * confianza) vuelve a cobrar ESE valor: el efecto neto en la bolsa es la diferencia (nuevo − anterior), con el mismo
 * manejo de saldo/cobertura que `cobrarPagoImpuesto` (es `descontarPagoDeItem`). Sin `valorNuevo` cobra el vigente.
 * Periodo cerrado → `PeriodoCerradoError` y nada se escribe (decisión 3 del Bug #14815: igual que el universal).
 */
export async function recobrarAlReemplazarImpuesto(tx: Tx, impuestoId: string, quien: QuienPaga, valorNuevo?: string | null): Promise<void> {
  const f = await impuesto(tx, impuestoId);
  if (!f) return;
  await bloquearTramite(tx, f.tramiteId);
  const item = { concepto: ConceptoCosto.IMPUESTO, registroId: impuestoId, tramiteId: f.tramiteId } as const;
  await exigirDescuentoDeItemReversible(tx, item);
  const devueltas = await revertirDescuentoDeItem(tx, item, usuario(quien), { motivo: 'Reemplazo del comprobante de pago del impuesto' });
  // Solo se vuelve a cobrar lo que se devolvió: si no había cobro (antes del corte, autogestionado…) nada cambia.
  if (devueltas.length > 0) await descontarPagoDeItem(tx, { ...item, valor: valorNuevo ?? f.valorPagado, aplicadoEn: new Date() }, usuario(quien));
}
