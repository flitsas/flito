// FLITO — backfill de los pagos cargados por los MÓDULOS DUEÑOS que no descontaron la bolsa (Bug #14815,
// Épica #13412, ADR-0053; diseño `docs/diseno/bug-14815-bolsas-descuento-y-multibolsa.md` Parte C).
//
// Hasta el Bug #14815 solo el comprobante universal descontaba la bolsa: un impuesto pagado por la carga masiva,
// el recibo de caja o la carga por fase, un SOAT pagado con su factura y un derecho registrado en su módulo no
// movían ninguna bolsa (caso WYO847). Desde el corte, este script cobra lo que quedó sin cobrar con el MISMO
// gancho del módulo (`descontarPagoDeItem`, `{ backfill: true }`): mismas llaves por ítem, mismas omisiones
// (`autogestionado`, `sin_bolsa`, `inactiva`, `cubierto_por_liquidacion`, …), idempotente.
//
// Reglas (patrón del backfill de la HU #13910, `flito-bolsas-backfill-comprobantes.ts`):
//   RN-B1 Sin corte registrado (`flito_bolsas_corte` vacío) termina con error ANTES de leer nada.
//   RN-B2 Candidatos, por concepto, el ítem pagado DESDE el corte (instantes) SIN salida viva de compañía:
//           impuesto  `flito_impuestos.estado = 'pagado' AND pagado_en >= corte`, sin `salida:%` viva del trámite;
//           soat      `flito_soat.estado = 'pagado' AND pagado_en >= corte`, sin `salida:soat:<id>`;
//           derecho   `flito_derechos_tramite.created_at >= corte` (el derecho no tiene estado: registrado = pagado),
//                     sin `salida:%` viva del trámite.
//   RN-B3 Una transacción POR ítem con el orden de locks del gancho (trámite → bolsa compañía → bolsa tránsito).
//         Un fallo deshace solo ese ítem y detiene el proceso; al volver a ejecutar sigue sin duplicar.
//   RN-B4 DECISIÓN HUMANA (Bug #14815): el movimiento se fecha el DÍA REAL DEL PAGO (`pagado_en` / `created_at`,
//         día de Colombia), no el de ejecución; si ese mes está cerrado, `periodoImputable` lo corre al primero
//         abierto. Autor = `--usuario`; observación `NOTA_BACKFILL_PAGOS`.
//   RN-B5 Simulación por defecto: el MISMO camino en una tx que se deshace. `--apply` hace commit.
//   RN-B6 Ley 1581: reporte y logs solo con ids (ítem, trámite, bolsa, movimiento), concepto, valor y motivo.
//         Nunca placa, VIN, NIT ni nombres.
//
//   npx tsx src/scripts/flito-bolsas-backfill-pagos-modulo.ts --usuario=<id>           → simulación
//   npx tsx src/scripts/flito-bolsas-backfill-pagos-modulo.ts --usuario=<id> --apply   → aplica
//
// Runbook: docs/arquitectura/runbook-bug-14815-backfill-pagos-modulo.md.

import { and, asc, eq, gte, inArray, like, notExists, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { ConceptoCosto, EstadoImpuesto, EstadoSoat, type DescuentoBolsaDto } from '@operaciones/shared-types';
import { db } from '../db/client.js';
import { flitoBolsasUnicasMovimientos, flitoDerechosTramite, flitoImpuestos, flitoSoat, users } from '../db/schema.js';
import { loggerFor } from '../shared/logger.js';
import { bloquearTramite } from '../modules/finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js';
import { corteVigente } from '../modules/flito-bolsas/flito-bolsas.descuento.js';
import { descontarPagoDeItem, type ConceptoPagoItem, type PagoItem } from '../modules/flito-bolsas/flito-bolsas.descuento-pago.js';
import { type CtxUsuario, PREFIJO_SALIDA, type Tx } from '../modules/flito-bolsas/flito-bolsas.libro.js';
import { SinCorteError, UsuarioInvalidoError } from './flito-bolsas-backfill-comprobantes.js';

export { SinCorteError, UsuarioInvalidoError };

const log = loggerFor('flito-bolsas-backfill-pagos-modulo');

export const NOTA_BACKFILL_PAGOS = 'Backfill pagos por módulo (Bug #14815)';

/** Un ítem candidato (RN-B2). `aplicadoEn` = instante real del pago (RN-B4). */
export type Candidato = Omit<PagoItem, 'valor'> & { valor: string | null };

/** Una línea del reporte: un alcance de un ítem. Solo ids, concepto, valor y motivo (RN-B6). */
export interface LineaReporte {
  concepto: ConceptoPagoItem;
  registroId: string;
  tramiteId: string | null;
  alcance: string;
  bolsaId: string | null;
  valor: number;
  /** `descontado` = movimiento nuevo (o que se crearía en simulación); `ya_descontado` = existía. */
  resultado: 'descontado' | 'ya_descontado' | 'omitido';
  motivo: string | null;
  movimientoId: string | null;
  negativo: boolean;
}

export interface ReporteBackfillPagos {
  corte: string;
  apply: boolean;
  items: number;
  lineas: LineaReporte[];
}

export interface OpcionesBackfillPagos {
  apply: boolean;
  usuarioId: number;
  /** Acota el recorrido a estos ítems (`flito_impuestos.id`, `flito_soat.id`, `flito_derechos_tramite.id`). */
  registroIds?: string[];
}

class Simulacion extends Error {
  constructor() { super('simulación: se deshace'); }
}

const M = flitoBolsasUnicasMovimientos;
const SIN_IDS = ['00000000-0000-0000-0000-000000000000'];

/** Salida VIVA de compañía del trámite × concepto, con cualquier llave (`salida:%`; las `rev:` no cuentan). */
const salidaVivaDeTramite = (tramiteId: AnyPgColumn, concepto: string) => db.select({ id: M.id }).from(M)
  .where(and(eq(M.tramiteId, tramiteId), eq(M.concepto, concepto), eq(M.tipo, 'salida'), like(M.llaveIdempotencia, `${PREFIJO_SALIDA}%`)));

/** RN-B2: candidatos de los tres conceptos, cada uno en orden de pago (determinista para poder retomar). */
export async function candidatosPagos(corte: Date, ids?: string[]): Promise<Candidato[]> {
  const filtro = (col: AnyPgColumn) => (ids ? inArray(col, ids.length > 0 ? ids : SIN_IDS) : undefined);
  const I = flitoImpuestos;
  const impuestos = await db.select({ id: I.id, tramiteId: I.tramiteId, valor: I.valorPagado, en: I.pagadoEn }).from(I).where(and(
    eq(I.estado, EstadoImpuesto.PAGADO), gte(I.pagadoEn, corte), filtro(I.id),
    notExists(salidaVivaDeTramite(I.tramiteId, ConceptoCosto.IMPUESTO)),
  )).orderBy(asc(I.pagadoEn), asc(I.id));
  const S = flitoSoat;
  const soats = await db.select({ id: S.id, valor: S.valorPagado, en: S.pagadoEn }).from(S).where(and(
    eq(S.estado, EstadoSoat.PAGADO), gte(S.pagadoEn, corte), filtro(S.id),
    notExists(db.select({ id: M.id }).from(M).where(sql`${M.llaveIdempotencia} = 'salida:soat:' || ${S.id}::text`)),
  )).orderBy(asc(S.pagadoEn), asc(S.id));
  const D = flitoDerechosTramite;
  const derechos = await db.select({ id: D.id, tramiteId: D.tramiteId, valor: D.valor, en: D.createdAt }).from(D).where(and(
    gte(D.createdAt, corte), filtro(D.id),
    notExists(salidaVivaDeTramite(D.tramiteId, ConceptoCosto.DERECHO)),
  )).orderBy(asc(D.createdAt), asc(D.id));
  return [
    ...impuestos.map((f): Candidato => ({ concepto: ConceptoCosto.IMPUESTO, registroId: f.id, tramiteId: f.tramiteId, valor: f.valor, aplicadoEn: f.en! })),
    ...soats.map((f): Candidato => ({ concepto: ConceptoCosto.SOAT, registroId: f.id, tramiteId: null, valor: f.valor, aplicadoEn: f.en! })),
    ...derechos.map((f): Candidato => ({ concepto: ConceptoCosto.DERECHO, registroId: f.id, tramiteId: f.tramiteId, valor: f.valor, aplicadoEn: f.en })),
  ];
}

async function ctxDe(usuarioId: number): Promise<CtxUsuario> {
  if (!Number.isInteger(usuarioId) || usuarioId <= 0) throw new UsuarioInvalidoError();
  const [u] = await db.select({ id: users.id, username: users.username }).from(users).where(eq(users.id, usuarioId)).limit(1);
  if (!u) throw new UsuarioInvalidoError();
  return { userId: u.id, nombre: u.username };
}

/** Los movimientos que ya existían para el ítem (para distinguir `descontado` de `ya_descontado`). */
async function previosDe(tx: Tx, c: Candidato): Promise<Set<string>> {
  const filtro = c.concepto === ConceptoCosto.SOAT
    ? or(eq(M.llaveIdempotencia, `${PREFIJO_SALIDA}soat:${c.registroId}`), eq(M.llaveIdempotencia, `consumo:soat:${c.registroId}`))
    : and(eq(M.tramiteId, c.tramiteId!), eq(M.concepto, c.concepto));
  return new Set((await tx.select({ id: M.id }).from(M).where(filtro)).map((m) => m.id));
}

interface Procesado { resultado: DescuentoBolsaDto | null; previos: Set<string> }

/** RN-B3: un ítem en su tx; impuesto/derecho bloquean el trámite antes del gancho (RN-P4). */
async function procesar(c: Candidato, ctx: CtxUsuario, apply: boolean): Promise<Procesado> {
  const ejecutar = async (tx: Tx): Promise<Procesado> => {
    if (c.tramiteId && c.concepto !== ConceptoCosto.SOAT) await bloquearTramite(tx, c.tramiteId);
    const previos = await previosDe(tx, c);
    const resultado = await descontarPagoDeItem(tx, c, ctx, { backfill: true, observacion: NOTA_BACKFILL_PAGOS });
    return { resultado, previos };
  };
  if (apply) return db.transaction(ejecutar);
  let r: Procesado | undefined;
  try {
    await db.transaction(async (tx) => { r = await ejecutar(tx); throw new Simulacion(); });
  } catch (e) {
    if (!(e instanceof Simulacion) || !r) throw e;
  }
  return r!;
}

function lineasDe(c: Candidato, p: Procesado): LineaReporte[] {
  const base = { concepto: c.concepto, registroId: c.registroId, tramiteId: c.tramiteId, valor: Number(c.valor ?? 0) };
  const r = p.resultado;
  if (!r) throw new SinCorteError(); // la fila del corte desapareció a mitad de ejecución
  if (r.movimientos.length === 0 && r.omitidos.length === 0) {
    return [{ ...base, alcance: '-', bolsaId: null, resultado: 'omitido', motivo: 'sin_valor', movimientoId: null, negativo: false }];
  }
  return [
    ...r.movimientos.map((m): LineaReporte => ({
      ...base, alcance: m.alcance, bolsaId: m.bolsaId, valor: m.valor,
      resultado: p.previos.has(m.movimientoId) ? 'ya_descontado' : 'descontado', motivo: null,
      movimientoId: m.movimientoId, negativo: m.saldoResultante < 0,
    })),
    ...r.omitidos.map((om): LineaReporte => ({
      ...base, alcance: om.alcance, bolsaId: null, resultado: 'omitido', motivo: om.motivo, movimientoId: null, negativo: false,
    })),
  ];
}

/** Recorre los candidatos y devuelve el reporte. Sin `apply` no escribe (RN-B5). Un error detiene (RN-B3). */
export async function ejecutarBackfillPagosModulo(o: OpcionesBackfillPagos): Promise<ReporteBackfillPagos> {
  const corte = await corteVigente();
  if (corte === null) throw new SinCorteError(); // RN-B1
  const ctx = await ctxDe(o.usuarioId);
  const items = await candidatosPagos(corte, o.registroIds);
  log.info({ corte: corte.toISOString(), apply: o.apply, candidatos: items.length }, 'Backfill de pagos por módulo: inicio');
  const reporte: ReporteBackfillPagos = { corte: corte.toISOString(), apply: o.apply, items: items.length, lineas: [] };
  for (const c of items) {
    let p: Procesado;
    try {
      p = await procesar(c, ctx, o.apply);
    } catch (e) {
      log.error({ concepto: c.concepto, registroId: c.registroId, err: e instanceof Error ? e.message : String(e) }, 'Backfill de pagos por módulo: falló un ítem (deshecho)');
      throw e;
    }
    const lineas = lineasDe(c, p);
    reporte.lineas.push(...lineas);
    for (const l of lineas) {
      if (l.resultado === 'descontado') {
        log.info({ concepto: l.concepto, registroId: l.registroId, bolsaId: l.bolsaId, movimientoId: o.apply ? l.movimientoId : null, apply: o.apply }, 'Backfill: descuento');
      }
    }
  }
  log.info({ corte: reporte.corte, apply: o.apply, lineas: reporte.lineas.length }, 'Backfill de pagos por módulo: fin');
  return reporte;
}

const pesos = (n: number): string => n.toLocaleString('es-CO', { maximumFractionDigits: 0 });

/** El texto del reporte (RN-B6: solo ids, concepto, valor y motivo). */
export function formatearReportePagos(r: ReporteBackfillPagos): string[] {
  const salida: string[] = [];
  const nuevos = r.lineas.filter((l) => l.resultado === 'descontado');
  salida.push(`Backfill de pagos por módulo desde el corte ${r.corte} — ${r.apply ? 'APLICANDO' : 'SIMULACIÓN (no escribe)'}`);
  salida.push('─'.repeat(78));
  salida.push(`Ítems candidatos: ${r.items}. Descuentos ${r.apply ? 'asentados' : 'que se asentarían'}: ${nuevos.length} por ${pesos(nuevos.reduce((a, l) => a + l.valor, 0))}`);
  for (const l of r.lineas) {
    const detalle = l.resultado === 'omitido' ? `omitido: ${l.motivo}` : `${l.resultado}${l.negativo ? ' (saldo negativo)' : ''}`;
    salida.push(`  · ${l.concepto} ${l.registroId} | trámite ${l.tramiteId ?? '-'} | ${l.alcance} | bolsa ${l.bolsaId ?? '-'} | ${pesos(l.valor)} | ${detalle}`);
  }
  if (r.lineas.length === 0) salida.push('Nada por descontar.');
  return salida;
}

function argUsuario(argv: string[]): number {
  const v = argv.find((a) => a.startsWith('--usuario='))?.split('=')[1];
  return v ? Number(v) : Number.NaN;
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const reporte = await ejecutarBackfillPagosModulo({ apply, usuarioId: argUsuario(process.argv) });
  for (const linea of formatearReportePagos(reporte)) console.log(linea);
  console.log(apply ? '\nBackfill aplicado.\n' : '\nSimulación. Revísela y vuelva a ejecutar con --apply para escribir.\n');
}

// Solo como script: importarlo desde un test no debe disparar el backfill ni `process.exit`.
if (process.argv[1]?.includes('flito-bolsas-backfill-pagos-modulo')) {
  main()
    .then(() => process.exit(0))
    .catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
