// FLITO Impuestos — reemplazo del comprobante de pago de un impuesto pagado y reenvío a FLIT 2 o FLIT 1
// (HU #13269, Feature #13267, Épica #12741, ADR-0020; diseño `docs/diseno/feature-13267-…` §12;
// destino FLIT 1 desde la HU #13311, ADR-0021, `docs/diseno/feature-13309-…` §12).
//
// RN-R1 Solo sobre un impuesto `pagado` con comprobante de pago (`recibo_impuesto`) VIGENTE. Sin él →
//   409 `sin_comprobante_vigente`: se usa la carga normal (AC4). El recibo de caja no se reemplaza aquí.
// RN-R2 Mismas validaciones que la carga desde el impuesto (HU #13208): MIME real y tamaño en la ruta
//   (helpers compartidos con flito-impuestos.recibo-fase.routes.ts), y hash, OCR, placa, sello y
//   número de recibo (adaptador del pago, `flito-recibos.cambio.ts`). Un rechazo no escribe nada
//   (salvo la auditoría del rechazo): el comprobante anterior sigue vigente y no se envía nada (AC3).
// RN-R3 Épica #14783 (ADR-0052): esta ruta es un ENVOLTORIO del núcleo de cambio de soportes
//   (`cambiarSoporte`, acción `reemplazar`): una transacción con el orden de locks trámite → bolsa → impuesto →
//   soporte, el anterior RETIRADO a evidencia (ya no `descartado`), el nuevo insertado, `audit_logs` y
//   `reprogramarEnvioComprobante` con esa tx. La respuesta conserva su forma (`envio` y `envioFlit2`).
//   Desde el 2-dic-2026 se reemplaza en CUALQUIER estado del trámite (ya no hay 409 `TRAMITE_NO_VIVO` por estado; solo
//   impuesto `descartado`). Con un trámite Aprobado o Entregado el `motivo` es obligatorio (422 `motivo_requerido`, antes de
//   archivar el archivo nuevo). Si otro cambio se llevó el vigente → 409 sin escribir.
// RN-R4 Solo cambia el documento (`pagado_en` no se toca). Decisión 2-dic-2026 (D9): `valor_pagado` se actualiza con el
//   valor leído con confianza del comprobante nuevo (`aplicarValorAlReemplazar`, vía el núcleo) y la respuesta trae `avisoValor`.
// RN-R5 (Bug #14815, decisión 3) La bolsa se trata igual que en el universal: devuelve lo cobrado y vuelve a cobrar
//   hoy (neto cero). Épica #14783: vive en el `aplicar` del adaptador del PAGO (`flito-recibos.cambio.ts`): una sola
//   llamada, por esta ruta y por la nueva; las bolsas se bloquean antes del impuesto (`antesDeBloquearPadre`).
//   Periodo cerrado → `PeriodoCerradoError` (409 en la ruta), sin escribir.

import { and, desc, eq } from 'drizzle-orm';
import {
  CODIGO_TRAMITE_NO_VIVO, CodigoErrorCambioSoporte, CodigoErrorReemplazoComprobante, EstadoImpuesto, TipoSoporte,
  type EnvioComprobante, type ReprogramacionEnvioComprobante, type RespuestaReemplazoComprobante,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoSoportes } from '../../db/schema.js';
import { soporteVigente } from '../../shared/soportes/soporte-vigente.js';
import { exigirImpuestoVigente } from '../../shared/tramite-vigente.js';
import { CambioSoporteError } from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';
import { cambiarSoporte } from '../flito-soportes-cambio/flito-soportes-cambio.service.js';
import { buscarConAcceso } from './flito-impuestos.service.js';
import { exigirCompaniaPropia } from './flito-impuestos.alcance.js';
import { destinoDeFuente, fuenteDelImpuesto } from './flito-impuestos.envio-comun.js';
import { aReprogramacionFlit2 } from './flito-impuestos.envio-flit2.service.js';
import './flito-recibos.cambio.js'; // registra los adaptadores del impuesto en el núcleo
import type { ArchivoSubido, ImpuestoCtx } from './flito-factura-venta.service.js';

/** Error de negocio del reemplazo: lleva `codigo` porque la pantalla decide por él. */
export class ReemplazoComprobanteError extends Error {
  constructor(public status: number, public codigo: CodigoErrorReemplazoComprobante | typeof CODIGO_TRAMITE_NO_VIVO, message: string) {
    super(message);
  }
}

export const MENSAJE_SIN_COMPROBANTE_VIGENTE =
  'Este impuesto no tiene un comprobante de pago cargado que reemplazar. Usa la carga normal del comprobante.';

/** El comprobante de pago vigente más reciente (el que `elegirComprobante` enviaría a FLIT). */
async function pagoVigente(impuestoId: string): Promise<string | null> {
  const [f] = await db.select({ id: flitoSoportes.id }).from(flitoSoportes).where(and(
    eq(flitoSoportes.impuestoId, impuestoId), eq(flitoSoportes.tipo, TipoSoporte.RECIBO_IMPUESTO), soporteVigente(),
  )).orderBy(desc(flitoSoportes.subidoEn)).limit(1);
  return f?.id ?? null;
}

/** Lo que hizo el núcleo con el envío, en la forma de la HU #13311 (la de `reprogramarEnvioComprobante`). */
async function reprogramacionDe(impuestoId: string, envio: EnvioComprobante | null | undefined): Promise<ReprogramacionEnvioComprobante> {
  if (envio) {
    return envio.estado === 'ya_cargado_gestor'
      ? { destino: envio.destino, reenviado: false, motivo: 'ya_cargado_gestor' }
      : { destino: envio.destino, reenviado: true };
  }
  const destino = destinoDeFuente(await fuenteDelImpuesto(db, impuestoId));
  return destino ? { destino, reenviado: false, motivo: 'sin_envio_previo' } : { destino: null, reenviado: false, motivo: 'no_aplica' };
}

/** Rechazos del documento del núcleo → la respuesta 200 de siempre (mismos textos). */
type RechazoReemplazo = Extract<RespuestaReemplazoComprobante, { detalle: string }>['resultado'];
const RECHAZO: Readonly<Partial<Record<string, RechazoReemplazo>>> = {
  [CodigoErrorCambioSoporte.DUPLICADO]: 'duplicado',
  [CodigoErrorCambioSoporte.TIPO_DISTINTO]: 'fase_no_coincide',
  [CodigoErrorCambioSoporte.PLACA_NO_COINCIDE]: 'placa_no_coincide',
  // Bug #14908: el pago nuevo no cuadra con la liquidación (o no se leyó su valor). Nada escrito.
  [CodigoErrorCambioSoporte.VALOR_NO_COINCIDE]: 'valor_no_coincide',
  [CodigoErrorCambioSoporte.VALOR_NO_LEGIBLE]: 'valor_no_legible',
};

/**
 * Reemplaza el comprobante de pago del impuesto `impuestoId` por `archivo` (MIME y tamaño ya validados
 * por la ruta). Orden de decisión —cada paso corta—:
 *   404 no_encontrado → id inexistente o fuera de la frontera (`buscarConAcceso`)
 *   409 estado_no_permitido → el impuesto no está `pagado`
 *   409 sin_comprobante_vigente → no hay comprobante de pago vigente (AC4)
 *   422 motivo_requerido → trámite Aprobado/Entregado sin `motivo` (2-dic-2026; lo lanza el núcleo, la ruta lo traduce)
 *   duplicado / placa_no_coincide / fase_no_coincide / 503 → `preparar` del adaptador del pago (AC3)
 *   valor_no_coincide / valor_no_legible → el pago nuevo no cuadra con `valor_liquidado` (Bug #14908), sin escribir
 *   reemplazado → RN-R3 (AC1, AC5, AC6)
 */
export async function reemplazarComprobantePago(
  impuestoId: string, archivo: ArchivoSubido, ctx: ImpuestoCtx, motivo?: string,
): Promise<RespuestaReemplazoComprobante> {
  await exigirCompaniaPropia([impuestoId], ctx); // HU #13426 (AC3)
  const imp = await buscarConAcceso(impuestoId, ctx);
  if (!imp) throw new ReemplazoComprobanteError(404, CodigoErrorReemplazoComprobante.NO_ENCONTRADO, 'El impuesto no existe');
  exigirImpuestoVigente(imp); // Épica #14707 (I): un impuesto `descartado` no admite acciones de avance (409).
  if (imp.estado !== EstadoImpuesto.PAGADO) {
    throw new ReemplazoComprobanteError(409, CodigoErrorReemplazoComprobante.ESTADO_NO_PERMITIDO,
      'El comprobante de pago solo se reemplaza en un impuesto pagado.');
  }
  const soporteId = await pagoVigente(impuestoId);
  if (!soporteId) {
    throw new ReemplazoComprobanteError(409, CodigoErrorReemplazoComprobante.SIN_COMPROBANTE_VIGENTE, MENSAJE_SIN_COMPROBANTE_VIGENTE);
  }
  try {
    const r = await cambiarSoporte({
      accion: 'reemplazar', entrada: { contexto: 'impuesto', id: impuestoId }, soporteId, archivo, motivo,
      actor: { userId: ctx.userId, username: ctx.username, role: ctx.role, ctxModulo: ctx },
    });
    const envio = await reprogramacionDe(impuestoId, r.envio);
    return {
      resultado: 'reemplazado', soporteId: r.soporteVigente!.id, soportesDescartados: [r.soporteAnteriorId],
      envioFlit2: aReprogramacionFlit2(envio), envio,
      ...(r.avisoValor ? { avisoValor: r.avisoValor } : {}), // D9 (2-dic): misma regla de valor que la ruta nueva
    };
  } catch (e) {
    if (!(e instanceof CambioSoporteError)) throw e;
    const rechazo = e.status === 422 ? RECHAZO[e.codigo] : undefined;
    if (rechazo) return { resultado: rechazo, detalle: e.message };
    if (e.codigo === CODIGO_TRAMITE_NO_VIVO) throw new ReemplazoComprobanteError(409, CODIGO_TRAMITE_NO_VIVO, e.message);
    if (e.codigo === CodigoErrorCambioSoporte.SOPORTE_YA_CAMBIADO) {
      throw new ReemplazoComprobanteError(409, CodigoErrorReemplazoComprobante.SIN_COMPROBANTE_VIGENTE, MENSAJE_SIN_COMPROBANTE_VIGENTE);
    }
    if (e.codigo === CodigoErrorCambioSoporte.NO_ENCONTRADO) {
      throw new ReemplazoComprobanteError(404, CodigoErrorReemplazoComprobante.NO_ENCONTRADO, 'El impuesto no existe');
    }
    throw e;
  }
}
