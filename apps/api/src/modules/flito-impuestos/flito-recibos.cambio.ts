// Épica #14783 (ADR-0052) — adaptadores del núcleo de cambio de soportes para los tres comprobantes del impuesto:
// liquidación (`recibo_impuesto_sin_marca_agua`), pago (`recibo_impuesto`) y recibo de caja (`recibo_caja_impuesto`).
// Diseño: docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«Eliminar con cambio de estado», §«Cancelación del
// envío pendiente a FLIT», §«Devolución a la bolsa (R5)». Se registran al cargarse (los importa el router del núcleo).
//
// Reemplazar (RN-R4 generalizada): cambia el documento; `pagado_en`/`liquidado_en` no se tocan. Excepción de valores
// (decisión 2-dic-2026, `flito-impuestos.valor-cambio.ts`): el valor leído con confianza del documento nuevo actualiza
// `valor_liquidado`/`valor_pagado`, se re-evalúa la diferencia liquidación↔pago y la respuesta trae `avisoValor`. Mismas
// validaciones que la carga desde el impuesto (hash entre vigentes, OCR, placa, sello/fase, número de recibo). Con el
// impuesto `pagado`, el comprobante elegido para FLIT se reprograma (`reprogramarEnvioComprobante`; P-29: el nuevo se
// reenvía aunque el anterior ya hubiera salido, salvo `ya_cargado_gestor`).
// Eliminar: pago/caja que sostenía `pagado` → cancela el envío pendiente (ya salió: no-op, D2) y vuelve a `solicitado`
// con la devolución a la bolsa de 14815; si queda otro (P-24) el estado no cambia y el outbox pasa al que queda si
// apuntaba al retirado. Única liquidación de un `solicitado` → `pierde_liquidacion`.
// Bolsa (R5): `antesDeBloquearPadre` bloquea las bolsas del ítem (409 `periodo_cerrado` antes de escribir) cuando el
// cambio mueve dinero; RN-R5 (`recobrarAlReemplazarImpuesto`; neto cero, o la diferencia si el valor del pago cambia — D8) vive en `aplicar` del PAGO.
import { createHash } from 'crypto';
import { eq } from 'drizzle-orm';
import {
  CampoImpuesto, CodigoErrorCambioSoporte, EstadoImpuesto, FaseRecibo, TipoSoporte, type EfectoEliminar, type EnvioComprobante, type ExtraccionImpuesto,
} from '@operaciones/shared-types';
import { flitoImpuestoEnviosFlit2, flitoImpuestos, flitoSoportes, flitoTramites } from '../../db/schema.js';
import type { Lector, RegistroSoporte } from '../../shared/soportes/soportes-cambiabilidad.js';
import {
  descuentoVivoDeItem, exigirDescuentoDeItemReversible, itemDeRegistro, recobrarAlReemplazarImpuesto,
} from '../flito-bolsas/flito-bolsas.descuento-pago.js';
import { extraerReciboCaja, OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import {
  CambioSoporteError, registrarAdaptador,
  type ActorCambio, type AdaptadorSoporte, type CodigoRechazoSoporte, type ResultadoPreparar, type SoporteNuevo, type Tx,
} from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';
import type { ArchivoSubido, ImpuestoCtx } from './flito-factura-venta.service.js';
import { bloquearEnvioEnTx, cancelarEnvioPendienteEnTx } from './flito-impuestos.envio-cancelacion.js';
import { elegirComprobante, envioDesdeFila } from './flito-impuestos.envio-comun.js';
import { aplicarValorAlReemplazar, valorConfiable } from './flito-impuestos.valor-cambio.js';
import { reprogramarEnvioComprobante } from './flito-impuestos.envio-flit2.service.js';
import { devolverImpuestoASolicitadoEnTx, limpiarLiquidacionEnTx } from './flito-impuestos.soporte-retiro.js';
import {
  abrirLote, archivar, candidatoPorImpuestoId, DETALLE_CARGA_POR_FASE, docDe, hashReciboYaCargado, insertarSoporte,
  normalizarLlave, remarcarConfiable, umbralDelCandidato, validarComprobantePorId, type Candidato, type Guardado,
} from './flito-recibos.service.js';

/**
 * RN-R5 (Bug #14815) al Reemplazar con el impuesto `pagado`: devolver lo cobrado y volver a cobrar hoy (neto cero).
 * P-32 (ratificada por David, 1-dic): la caja NO recobra, solo el pago. Si un día cambia, añadir RECIBO_CAJA_IMPUESTO aquí.
 */
const RECOBRA_AL_REEMPLAZAR: ReadonlySet<string> = new Set([TipoSoporte.RECIBO_IMPUESTO]);

/** Los rechazos de `validarComprobantePorId` en el vocabulario del núcleo. */
const CODIGO_RECHAZO: Readonly<Record<string, CodigoRechazoSoporte>> = {
  placa_no_coincide: 'placa_no_coincide', fase_no_coincide: 'tipo_distinto', duplicado: 'duplicado',
  // Bug #14908: el pago nuevo no cuadra con la liquidación (o no se leyó su valor) → 422 del núcleo, sin escribir.
  valor_no_coincide: 'valor_no_coincide', valor_no_legible: 'valor_no_legible',
};

interface DatosPreparados { archivo: ArchivoSubido; guardado: Guardado; extraccion: ExtraccionImpuesto }

/** El `ImpuestoCtx` del actor: el del envoltorio de `reemplazar-pago` si lo trae; si no, sin enlace (rutas del núcleo). */
function ctxDe(actor: ActorCambio): ImpuestoCtx {
  return (actor.ctxModulo as ImpuestoCtx | undefined)
    ?? { userId: actor.userId, username: actor.username, role: actor.role, organismos: [], alcance: { enlace: null } };
}

async function estadoDe(lector: Lector, impuestoId: string): Promise<string | null> {
  const [f] = await lector.select({ estado: flitoImpuestos.estado }).from(flitoImpuestos).where(eq(flitoImpuestos.id, impuestoId)).limit(1);
  return f?.estado ?? null;
}

/** El envío del comprobante leído DENTRO de la tx (lo que pinta el detalle tras el cambio). */
async function envioEnTx(tx: Tx, impuestoId: string): Promise<EnvioComprobante | null> {
  const T = flitoImpuestoEnviosFlit2;
  const [f] = await tx.select({
    fuente: flitoTramites.fuente, destino: T.destino, estado: T.estado, intentos: T.intentos, ultimoIntentoEn: T.ultimoIntentoEn,
  }).from(flitoImpuestos)
    .innerJoin(flitoTramites, eq(flitoTramites.id, flitoImpuestos.tramiteId))
    .leftJoin(T, eq(T.impuestoId, flitoImpuestos.id))
    .where(eq(flitoImpuestos.id, impuestoId)).limit(1);
  return envioDesdeFila(f);
}

/** Recibo de caja: OCR propio y placa (el sello de pago no aplica a la caja). */
async function validarCaja(
  cand: Candidato, archivo: ArchivoSubido, ctx: ImpuestoCtx,
): Promise<{ codigo: CodigoRechazoSoporte } | { codigo: null; extraccion: ExtraccionImpuesto }> {
  const lote = await abrirLote(ctx);
  const extraido = await extraerReciboCaja(docDe(archivo, lote.porDefecto));
  const extraccion = remarcarConfiable(extraido, umbralDelCandidato(lote, cand.organismoCodigo));
  if (Object.keys(extraccion).length === 0) return { codigo: 'ilegible' };
  const placa = extraccion[CampoImpuesto.PLACA];
  if (placa?.confiable && placa.valor && cand.placa && normalizarLlave(placa.valor) !== normalizarLlave(cand.placa)) return { codigo: 'placa_no_coincide' };
  return { codigo: null, extraccion };
}

/** Reemplazar, fuera de la tx: dedup entre vigentes → OCR y validación → archivo en storage. */
async function preparar(tipo: string, impuestoId: string, archivo: ArchivoSubido, ctx: ImpuestoCtx, hash: string): Promise<ResultadoPreparar> {
  if (await hashReciboYaCargado(hash)) return { ok: false, codigo: 'duplicado', detalle: DETALLE_CARGA_POR_FASE.ARCHIVO_REPETIDO };
  const cand = await candidatoPorImpuestoId(impuestoId);
  if (!cand) throw new CambioSoporteError(404, CodigoErrorCambioSoporte.NO_ENCONTRADO, 'El impuesto no existe');
  let extraccion: ExtraccionImpuesto;
  try {
    if (tipo === TipoSoporte.RECIBO_CAJA_IMPUESTO) {
      const v = await validarCaja(cand, archivo, ctx);
      if (v.codigo) return { ok: false, codigo: v.codigo, detalle: v.codigo === 'ilegible' ? 'No se pudo leer el recibo de caja' : DETALLE_CARGA_POR_FASE.PLACA_DISTINTA };
      extraccion = v.extraccion;
    } else {
      const fase = tipo === TipoSoporte.RECIBO_IMPUESTO ? FaseRecibo.PAGO : FaseRecibo.LIQUIDACION;
      const v = await validarComprobantePorId(cand, fase, archivo, ctx);
      if (v.rechazo) return { ok: false, codigo: CODIGO_RECHAZO[v.rechazo.resultado] ?? 'ilegible', detalle: v.rechazo.detalle };
      extraccion = v.extraccion;
    }
  } catch (e) {
    if (e instanceof OcrNoDisponibleError) throw new CambioSoporteError(503, CodigoErrorCambioSoporte.OCR_NO_DISPONIBLE, e.message);
    throw e;
  }
  const guardado = await archivar(cand, archivo);
  const datos: DatosPreparados = { archivo, guardado, extraccion };
  return { ok: true, preparado: { nombreArchivo: archivo.originalname, contentType: archivo.mimetype, storageKey: guardado.storageKey, hash, datos } };
}

async function soporteNuevo(tx: Tx, id: string): Promise<SoporteNuevo> {
  const [s] = await tx.select({
    id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo, storageKey: flitoSoportes.storageKey,
    subidoEn: flitoSoportes.subidoEn,
  }).from(flitoSoportes).where(eq(flitoSoportes.id, id)).limit(1);
  return s!;
}

/** ¿El cambio mueve dinero de la bolsa? Eliminar que devuelve a `solicitado`; Reemplazar con RN-R5 sobre un `pagado`. */
async function mueveDinero(tipo: string, lector: Lector, registro: RegistroSoporte, efecto: EfectoEliminar | null, accion: string): Promise<boolean> {
  if (accion === 'eliminar') return efecto === 'vuelve_a_solicitado';
  return RECOBRA_AL_REEMPLAZAR.has(tipo) && (await estadoDe(lector, registro.id)) === EstadoImpuesto.PAGADO;
}

/** Pago o caja: comparten papel (P-24) y el envío a FLIT. */
function adaptadorComprobante(tipo: typeof TipoSoporte.RECIBO_IMPUESTO | typeof TipoSoporte.RECIBO_CAJA_IMPUESTO): AdaptadorSoporte {
  return {
    tipos: [tipo],
    preparar: (e) => preparar(tipo, e.registro.id, e.archivo, ctxDe(e.actor), hashDe(e.archivo.buffer)),
    async aplicar(tx, e) {
      const ctx = ctxDe(e.actor);
      const impuestoId = e.registro.id;
      const pagado = (await estadoDe(tx, impuestoId)) === EstadoImpuesto.PAGADO;
      // RN-R5 + D8 (2-dic): devuelve lo cobrado y cobra el valor NUEVO si el OCR lo leyó con confianza (neto = diferencia);
      // periodo cerrado → PeriodoCerradoError ANTES de escribir el valor. Va antes de `aplicarValorAlReemplazar`.
      const d = e.preparado.datos as DatosPreparados;
      if (pagado && RECOBRA_AL_REEMPLAZAR.has(tipo)) await recobrarAlReemplazarImpuesto(tx, impuestoId, ctx, valorConfiable(d.extraccion));
      const id = await insertarSoporte(tx, impuestoId, d.archivo, tipo, ctx, d.guardado, e.preparado.hash);
      if (pagado && (await elegirComprobante(tx, impuestoId)) === id) await reprogramarEnvioComprobante(tx, impuestoId, id, ctx);
      const avisoValor = await aplicarValorAlReemplazar(tx, tipo, impuestoId, d.extraccion, ctx) ?? undefined;
      return { nuevo: await soporteNuevo(tx, id), envio: await envioEnTx(tx, impuestoId), avisoValor };
    },
    async antesDeEscribir(tx, e) {
      if (e.accion === 'eliminar') await bloquearEnvioEnTx(tx, e.registro.id); // 409 envio_en_curso si está en vuelo
    },
    async alRetirar(tx, e) {
      const ctx = ctxDe(e.actor);
      const impuestoId = e.registro.id;
      if (e.efecto === 'vuelve_a_solicitado') {
        await cancelarEnvioPendienteEnTx(tx, impuestoId, ctx); // ya salió → no-op (D2)
        const [imp] = await tx.select({ id: flitoImpuestos.id, estado: flitoImpuestos.estado }).from(flitoImpuestos)
          .where(eq(flitoImpuestos.id, impuestoId)).limit(1);
        await devolverImpuestoASolicitadoEnTx(tx, imp!, e.motivoTexto, ctx);
        return { envio: await envioEnTx(tx, impuestoId) };
      }
      if ((await estadoDe(tx, impuestoId)) !== EstadoImpuesto.PAGADO) return;
      // P-24: queda otro vigente; el outbox pasa al que queda si apuntaba al retirado.
      const [fila] = await tx.select({ soporteId: flitoImpuestoEnviosFlit2.soporteId }).from(flitoImpuestoEnviosFlit2)
        .where(eq(flitoImpuestoEnviosFlit2.impuestoId, impuestoId)).limit(1);
      const elegido = await elegirComprobante(tx, impuestoId);
      if (elegido && fila?.soporteId === e.anterior.id) await reprogramarEnvioComprobante(tx, impuestoId, elegido, ctx);
      return { envio: await envioEnTx(tx, impuestoId) };
    },
    async antesDeBloquearPadre(tx, registro, efecto, accion) {
      if (!(await mueveDinero(tipo, tx, registro, efecto, accion))) return;
      const item = await itemDeRegistro(tx, { tipo: 'impuesto', id: registro.id });
      if (item) await exigirDescuentoDeItemReversible(tx, item); // PeriodoCerradoError → 409 periodo_cerrado
    },
    async devolucionBolsa(lector, registro) {
      const item = await itemDeRegistro(lector, { tipo: 'impuesto', id: registro.id });
      const valor = item ? await descuentoVivoDeItem(lector, item) : null;
      return valor === null ? null : { valor };
    },
  };
}

const hashDe = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

/** Liquidación: no cobra bolsa ni va a FLIT; Eliminar la única de un `solicitado` limpia `liquidado_en`. */
export const adaptadorLiquidacion: AdaptadorSoporte = {
  tipos: [TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA],
  preparar: (e) => preparar(TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, e.registro.id, e.archivo, ctxDe(e.actor), hashDe(e.archivo.buffer)),
  async aplicar(tx, e) {
    const d = e.preparado.datos as DatosPreparados;
    const ctx = ctxDe(e.actor);
    const id = await insertarSoporte(tx, e.registro.id, d.archivo, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, ctx, d.guardado, e.preparado.hash);
    const avisoValor = await aplicarValorAlReemplazar(tx, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, e.registro.id, d.extraccion, ctx) ?? undefined;
    return { nuevo: await soporteNuevo(tx, id), avisoValor };
  },
  async alRetirar(tx, e) {
    if (e.efecto === 'pierde_liquidacion') await limpiarLiquidacionEnTx(tx, e.registro.id, e.actor);
  },
};

export const adaptadorPago = adaptadorComprobante(TipoSoporte.RECIBO_IMPUESTO);
export const adaptadorCaja = adaptadorComprobante(TipoSoporte.RECIBO_CAJA_IMPUESTO);

registrarAdaptador(adaptadorLiquidacion);
registrarAdaptador(adaptadorPago);
registrarAdaptador(adaptadorCaja);
