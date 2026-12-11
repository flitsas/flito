// Épica #14783 (ADR-0052) — decisión del 2-dic-2026 (sustituye RN-R4 generalizada en lo de valores): la liquidación y el
// pago/recibo de caja de un impuesto deben coincidir, así que al REEMPLAZAR uno de ellos el valor del documento nuevo
// actualiza `valor_liquidado` (liquidación) o `valor_pagado` (pago, recibo de caja) SI el OCR lo leyó con confianza, y se
// re-evalúa `marcado_por_diferencia`. Aquí NO se bloquea: la alerta viaja en la respuesta (`avisoValor`).
// Bug #14908 (9-dic-2026): para la LIQUIDACIÓN y el PAGO la diferencia se evalúa SIEMPRE con la tolerancia de la compañía,
// sin el flag del organismo: reemplazar la liquidación con un valor distinto del pago se permite pero deja la marca y el
// aviso `diferencia` (hay que reemplazar también el pago); igual → limpia la marca. El pago distinto ya no llega aquí: lo
// rechaza antes `validarComprobantePorId` (`valor_no_coincide`). El recibo de caja conserva el flag (fuera del alcance).
// Este archivo no toca la bolsa: el ajuste por la diferencia del PAGO (D8, 2-dic) lo hace `recobrarAlReemplazarImpuesto` desde
// el adaptador del pago ANTES de llamar aquí (liquidación y recibo de caja no mueven la bolsa, P-32). Sin PII en la auditoría.
import { eq } from 'drizzle-orm';
import {
  CampoImpuesto, TipoSoporte, type AvisoValorCambio, type DocumentoValorCambio, type ExtraccionImpuesto,
} from '@operaciones/shared-types';
import { clients, flitoImpuestos, organismosTransitoConfig } from '../../db/schema.js';
import { registrarCambio } from '../../shared/historial/estado-historial.js';
import type { Tx } from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';
import type { ImpuestoCtx } from './flito-factura-venta.service.js';
import { auditEnTx, evaluarDiferencia } from './flito-recibos.service.js';

const DOCUMENTO: Readonly<Record<string, DocumentoValorCambio>> = {
  [TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA]: 'liquidacion',
  [TipoSoporte.RECIBO_IMPUESTO]: 'pago',
  [TipoSoporte.RECIBO_CAJA_IMPUESTO]: 'recibo_caja',
};

const aNum = (v: string | null | undefined): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** El valor total del documento si el OCR lo leyó CON confianza (mismo criterio que la carga normal); si no, null. */
export function valorConfiable(extraccion: ExtraccionImpuesto): string | null {
  const total = extraccion[CampoImpuesto.VALOR_TOTAL];
  if (!total?.confiable) return null;
  const v = total.valor;
  return v == null || v === '' || aNum(String(v)) === null ? null : String(v);
}

/** Aplica el valor del documento nuevo y re-evalúa la diferencia. `null` si el tipo no es de impuesto. */
export async function aplicarValorAlReemplazar(
  tx: Tx, tipo: string, impuestoId: string, extraccion: ExtraccionImpuesto, ctx: ImpuestoCtx,
): Promise<AvisoValorCambio | null> {
  const documento = DOCUMENTO[tipo];
  if (!documento) return null;
  const esLiquidacion = documento === 'liquidacion';
  const contraparte = esLiquidacion ? 'pago' as const : 'liquidacion' as const;

  const [f] = await tx.select({
    estado: flitoImpuestos.estado, valorLiquidado: flitoImpuestos.valorLiquidado, valorPagado: flitoImpuestos.valorPagado,
    marcado: flitoImpuestos.marcadoPorDiferencia, diferenciaActiva: organismosTransitoConfig.flitoDiferenciaValorActiva,
    tolerancia: clients.flitoToleranciaValorImpuesto,
  }).from(flitoImpuestos)
    .innerJoin(clients, eq(flitoImpuestos.companiaId, clients.id))
    .innerJoin(organismosTransitoConfig, eq(flitoImpuestos.organismoCodigo, organismosTransitoConfig.codigo))
    .where(eq(flitoImpuestos.id, impuestoId)).limit(1);
  if (!f) return null;

  const nuevo = valorConfiable(extraccion);
  const valorContraparte = aNum(esLiquidacion ? f.valorPagado : f.valorLiquidado);
  if (nuevo === null) return { tipo: 'valor_no_leido', documento, valorNuevo: null, valorContraparte, contraparte };

  const liquidado = esLiquidacion ? nuevo : f.valorLiquidado;
  const pagado = esLiquidacion ? f.valorPagado : nuevo;
  // Bug #14908: liquidación y pago comparan siempre (sin el flag del organismo); el recibo de caja sigue con el flag.
  const diferenciaActiva = documento === 'recibo_caja' ? f.diferenciaActiva : true;
  const marcado = evaluarDiferencia({ diferenciaActiva, valorLiquidado: liquidado, tolerancia: f.tolerancia }, pagado);
  const anterior = esLiquidacion ? f.valorLiquidado : f.valorPagado;

  await tx.update(flitoImpuestos).set({
    ...(esLiquidacion ? { valorLiquidado: nuevo } : { valorPagado: nuevo }), marcadoPorDiferencia: marcado, updatedAt: new Date(),
  }).where(eq(flitoImpuestos.id, impuestoId));

  const nota = marcado ? ' Queda MARCADO por diferencia de valor.' : f.marcado ? ' Se limpia la marca por diferencia (ahora coinciden).' : '';
  const texto = `Valor ${esLiquidacion ? 'liquidado' : 'pagado'} actualizado al reemplazar ${documento}: ${anterior ?? '—'} → ${nuevo}.${nota}`;
  await auditEnTx(tx, ctx, impuestoId, texto);
  await registrarCambio(tx, {
    concepto: 'impuesto', registroId: impuestoId, estadoAnterior: f.estado, estadoNuevo: f.estado,
    motivo: texto, usuarioId: ctx.userId, usuarioEmail: ctx.username,
  });
  return { tipo: marcado ? 'diferencia' : 'actualizado', documento, valorNuevo: aNum(nuevo), valorContraparte, contraparte };
}
