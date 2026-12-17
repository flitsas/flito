// FLITO — Bug #15068: «Recuperar movimientos» de una bolsa (tránsito o compañía).
//
// Cuando se activa una secretaría/concepto en una bolsa, los comprobantes de pago YA aplicados en el mes
// calendario en curso (hora Colombia) no la descontaron (la bolsa no los cubría al aplicarse). Esta acción
// los pasa por el MISMO gancho (`descontarComprobante`, `{ backfill: true }`), restringido al lado de ESTA bolsa.
//
// Reglas:
//   RN-R1 Candidatos: comprobantes `aplicado`, `es_pago`, con trámite, concepto y valor > 0, `aplicado_en` dentro
//         del mes calendario actual (Colombia), que cubriría la bolsa —**todos** los conceptos de su cobertura/
//         conceptos (impuesto, soat, derecho, …; Bug #15068 residual: no solo derecho)— (tránsito: secretaría +
//         concepto; compañía: compañía del trámite + concepto) y sin movimiento vivo (`salida:%` / `consumo:%`,
//         no reversado) de ese trámite × concepto o de ese comprobante en la bolsa. Un impuesto aplicado en
//         organismo autogestionado (alta vía comprobantes, sin solicitud) entra igual si la bolsa lo cubre.
//   RN-R2 La vista previa decide con el gancho real dentro de una tx que se deshace (lo que ve es lo que aplica).
//   RN-R3 Aplicar: UNA tx por comprobante (locks comprobante → trámite → bolsas, como el gancho). Idempotente por
//         llave: reintentar no duplica. Un fallo deshace solo ese comprobante y se informa; los demás siguen.
//   RN-R4 El movimiento se fecha HOY y no se imputa a meses cerrados (`periodoImputable`, lo hace el gancho).
//   RN-R5 Si el gancho tocara otra bolsa distinta de la pedida (otra bolsa activa del concepto), se deshace
//         y se omite con `otra_bolsa`.
//   RN-R6 Ley 1581: logs y auditoría llevan solo ids y conteos.
import { and, eq, sql } from 'drizzle-orm';
import {
  EstadoComprobante, TOPE_CANDIDATOS_RECUPERACION, type ConceptoCosto, type RecuperacionAplicarDto, type RecuperacionAplicarFilaDto,
  type RecuperacionFilaDto, type RecuperacionPreviewDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoBolsasUnicasMovimientos, flitoComprobantes, flitoTramites } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { diaColombia, descontarComprobante } from './flito-bolsas.descuento.js';
import type { CtxUsuario, Tx } from './flito-bolsas.libro.js';
import { type BolsaGuarda } from './flito-bolsas.catalogo.service.js';

const log = loggerFor('flito-bolsas-recuperar');

export const NOTA_RECUPERACION = 'Recuperación de movimientos de la bolsa (Bug #15068)';

type Candidato = {
  id: string; tramite_id: string; id_flit: string | null; placa: string | null; concepto: string;
  valor: string; aplicado_en: Date | string;
};

/** Ventana [inicio, fin) del mes calendario en curso en Colombia (UTC-5, sin horario de verano). */
export function ventanaMesActual(ahora = new Date()): { periodo: string; inicio: Date; fin: Date } {
  const periodo = diaColombia(ahora).slice(0, 7);
  const [a, m] = periodo.split('-').map(Number) as [number, number];
  const siguiente = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
  return { periodo, inicio: new Date(`${periodo}-01T00:00:00-05:00`), fin: new Date(`${siguiente}-01T00:00:00-05:00`) };
}

/** RN-R1: candidatos de la bolsa, en orden de aplicación. Pide uno más que el tope para saber si se truncó. */
async function candidatos(bolsa: BolsaGuarda): Promise<{ filas: Candidato[]; truncado: boolean }> {
  const { inicio, fin } = ventanaMesActual();
  const cubre = bolsa.alcance === 'transito'
    ? sql`EXISTS (SELECT 1 FROM flito_bolsas_unicas_cobertura cob WHERE cob.bolsa_id = ${bolsa.id} AND cob.concepto = c.concepto
        AND cob.organismo_codigo = CASE WHEN c.concepto = 'soat' THEN so.organismo_codigo ELSE t.organismo_codigo END)`
    : sql`t.compania_id = ${bolsa.companiaId} AND EXISTS (SELECT 1 FROM flito_bolsas_unicas_conceptos bc
        WHERE bc.bolsa_id = ${bolsa.id} AND bc.concepto = c.concepto)`;
  const filas = await db.execute<Candidato>(sql`
    SELECT c.id, c.tramite_id, t.id_flit, v.plate AS placa, c.concepto, c.valor, c.aplicado_en
    FROM flito_comprobantes c
    JOIN flito_tramites t ON t.id = c.tramite_id
    LEFT JOIN flito_soat so ON so.id = t.soat_id
    LEFT JOIN vehicles v ON v.id = t.vehiculo_id
    WHERE c.estado = ${EstadoComprobante.APLICADO} AND c.es_pago = true AND c.concepto IS NOT NULL AND c.valor > 0
      AND c.aplicado_en >= ${inicio.toISOString()}::timestamptz AND c.aplicado_en < ${fin.toISOString()}::timestamptz
      AND ${cubre}
      AND NOT EXISTS (SELECT 1 FROM flito_bolsas_unicas_movimientos m
        WHERE m.bolsa_id = ${bolsa.id} AND m.tipo = 'salida' AND m.origen = 'comprobante'
          AND (m.llave_idempotencia LIKE 'salida:%' OR m.llave_idempotencia LIKE 'consumo:%')
          AND (m.comprobante_id = c.id OR (m.tramite_id = c.tramite_id AND m.concepto = c.concepto)))
    ORDER BY c.aplicado_en, c.id
    LIMIT ${TOPE_CANDIDATOS_RECUPERACION + 1}`);
  const lista = [...filas];
  return { filas: lista.slice(0, TOPE_CANDIDATOS_RECUPERACION), truncado: lista.length > TOPE_CANDIDATOS_RECUPERACION };
}

class Deshacer extends Error { constructor(public motivo: string) { super(motivo); } }

type Intento =
  | { resultado: 'aplicado'; movimientoId: string; valor: number }
  | { resultado: 'omitido'; motivo: string };

/** Un comprobante contra esta bolsa, dentro de `tx`. Lanza `Deshacer` si no hay que dejar nada escrito. */
async function intentar(tx: Tx, c: Candidato, bolsa: BolsaGuarda, ctx: CtxUsuario): Promise<Intento> {
  const C = flitoComprobantes;
  const [fila] = await tx.select({ estado: C.estado, esPago: C.esPago, valor: C.valor, aplicadoEn: C.aplicadoEn, tramiteId: C.tramiteId, concepto: C.concepto })
    .from(C).where(eq(C.id, c.id)).for('update').limit(1);
  if (!fila || fila.estado !== EstadoComprobante.APLICADO || !fila.esPago || !fila.tramiteId || !fila.concepto || !fila.aplicadoEn) {
    return { resultado: 'omitido', motivo: 'ya_no_es_candidato' };
  }
  await tx.select({ id: flitoTramites.id }).from(flitoTramites).where(eq(flitoTramites.id, fila.tramiteId)).for('update').limit(1);
  const previos = new Set((await tx.select({ id: flitoBolsasUnicasMovimientos.id }).from(flitoBolsasUnicasMovimientos)
    .where(and(eq(flitoBolsasUnicasMovimientos.comprobanteId, c.id), eq(flitoBolsasUnicasMovimientos.bolsaId, bolsa.id)))).map((m) => m.id));
  const r = await descontarComprobante(tx, {
    comprobanteId: c.id, tramiteId: fila.tramiteId, concepto: fila.concepto as ConceptoCosto, esPago: true, valor: fila.valor, aplicadoEn: fila.aplicadoEn,
  }, ctx, { backfill: true, observacion: NOTA_RECUPERACION, soloAlcance: bolsa.alcance === 'transito' ? 'transito' : 'compania' });
  if (r === null) return { resultado: 'omitido', motivo: 'sin_corte' };
  const propio = r.movimientos.find((m) => m.bolsaId === bolsa.id);
  if (!propio && r.movimientos.length > 0) throw new Deshacer('otra_bolsa'); // RN-R5
  if (propio) {
    if (previos.has(propio.movimientoId)) return { resultado: 'omitido', motivo: 'ya_tiene_movimiento' };
    return { resultado: 'aplicado', movimientoId: propio.movimientoId, valor: propio.valor };
  }
  return { resultado: 'omitido', motivo: r.omitidos[0]?.motivo ?? 'sin_movimiento' };
}

const aNumero = (v: string): number => Math.round(Number(v) * 100) / 100;
const aIsoFecha = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();

/** Intenta en un savepoint de `tx` y lo deshace siempre (simulación). */
async function simular(tx: Tx, c: Candidato, bolsa: BolsaGuarda, ctx: CtxUsuario): Promise<Intento> {
  let out: Intento = { resultado: 'omitido', motivo: 'sin_movimiento' };
  try {
    await tx.transaction(async (sp) => {
      out = await intentar(sp, c, bolsa, ctx);
      throw new Deshacer('simulacion');
    });
  } catch (e) {
    if (e instanceof Deshacer) { if (e.motivo !== 'simulacion') out = { resultado: 'omitido', motivo: e.motivo }; } else throw e;
  }
  return out;
}

class FinSimulacion extends Error {}

/** Vista previa (RN-R2): conteo, suma y lista paginada (aplicables primero). No escribe nada. */
export async function previewRecuperacion(
  bolsa: BolsaGuarda, ctx: CtxUsuario, pagina = 1, limite = 50,
): Promise<RecuperacionPreviewDto> {
  const { periodo } = ventanaMesActual();
  const alcance = bolsa.alcance === 'transito' ? 'transito' : 'compania';
  const { filas: cands, truncado } = await candidatos(bolsa);
  const todas: RecuperacionFilaDto[] = [];
  try {
    await db.transaction(async (tx) => {
      for (const c of cands) {
        const r = await simular(tx, c, bolsa, ctx);
        todas.push({
          comprobanteId: c.id, tramiteId: c.tramite_id, idFlit: c.id_flit, placa: c.placa, concepto: c.concepto,
          valor: aNumero(c.valor), aplicadoEn: aIsoFecha(c.aplicado_en),
          resultado: r.resultado === 'aplicado' ? 'aplicable' : 'omitido', motivo: r.resultado === 'omitido' ? r.motivo : null,
        });
      }
      throw new FinSimulacion();
    });
  } catch (e) { if (!(e instanceof FinSimulacion)) throw e; }
  const aplicables = todas.filter((f) => f.resultado === 'aplicable');
  const ordenadas = [...aplicables, ...todas.filter((f) => f.resultado === 'omitido')];
  const desde = (pagina - 1) * limite;
  return {
    bolsaId: bolsa.id, alcance, periodo, bolsaActiva: bolsa.activa, candidatos: cands.length,
    aplicables: aplicables.length, valorAplicable: Math.round(aplicables.reduce((a, f) => a + f.valor, 0) * 100) / 100,
    omitidos: todas.length - aplicables.length, truncado, pagina, limite, filas: ordenadas.slice(desde, desde + limite),
  };
}

/** Aplicar (RN-R3): procesa hasta `limite` descuentos nuevos; reintentable. */
export async function aplicarRecuperacion(bolsa: BolsaGuarda, ctx: CtxUsuario, limite = 100): Promise<RecuperacionAplicarDto> {
  const alcance = bolsa.alcance === 'transito' ? 'transito' : 'compania';
  const { filas: cands } = await candidatos(bolsa);
  const filas: RecuperacionAplicarFilaDto[] = [];
  let aplicados = 0; let omitidos = 0; let errores = 0; let valorAplicado = 0; let procesados = 0;
  for (const c of cands) {
    if (aplicados + errores >= limite) break;
    procesados += 1;
    const base = { comprobanteId: c.id, tramiteId: c.tramite_id, concepto: c.concepto, valor: aNumero(c.valor) };
    try {
      const r = await db.transaction((tx) => intentar(tx, c, bolsa, ctx));
      if (r.resultado === 'aplicado') {
        aplicados += 1; valorAplicado += r.valor;
        filas.push({ ...base, valor: r.valor, resultado: 'aplicado', motivo: null, movimientoId: r.movimientoId });
      } else {
        omitidos += 1;
        filas.push({ ...base, resultado: 'omitido', motivo: r.motivo, movimientoId: null });
      }
    } catch (e) {
      if (e instanceof Deshacer) {
        omitidos += 1; filas.push({ ...base, resultado: 'omitido', motivo: e.motivo, movimientoId: null });
      } else {
        errores += 1;
        log.error({ comprobanteId: c.id, bolsaId: bolsa.id, err: e instanceof Error ? e.message : String(e) }, 'Recuperar movimientos: falló un comprobante (deshecho)');
        filas.push({ ...base, resultado: 'error', motivo: 'error_interno', movimientoId: null });
      }
    }
  }
  log.info({ bolsaId: bolsa.id, procesados, aplicados, omitidos, errores }, 'Recuperar movimientos: fin');
  return {
    bolsaId: bolsa.id, alcance, procesados, aplicados, omitidos, errores,
    valorAplicado: Math.round(valorAplicado * 100) / 100, pendientes: cands.length - procesados, filas,
  };
}
