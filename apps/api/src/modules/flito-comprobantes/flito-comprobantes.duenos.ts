// Comprobantes universales (Épica #12245, Feature #12606, ADR-0018 §4) — HU #12630: los DUEÑOS del pago.
//
// D1 («una verdad por concepto»): aplicar un comprobante como pago de SOAT, impuesto o derecho produce
// EXACTAMENTE lo mismo que resolver hoy la revisión OCR de ese concepto, porque escribe el mismo código:
//   · SOAT     → `aplicarFacturaSoat` de revisiones (que llama `marcarPagado`: historial, audit, RN-03).
//   · impuesto → `conciliar` de recibos (estado, valor_pagado, marcado_por_diferencia, historial).
//   · derecho  → `registrarDesdeRevision` de derechos (con `derechoDeTramite` ANTES, AC3).
// Aquí no se escribe `flito_soat.estado`, `flito_impuestos.estado` ni una fila de derecho: mutantes AC1..AC3.
//
// Las GUARDAS (AC4) leen el estado real del destino (no el `admite` cacheado del candidato) y responden
// 409 `ya_pagado` / `destino_no_admite` con `puedeAdjuntar` (D6) ANTES de que `aplicar` suba nada a S3.
//
// Transacciones: `conciliar` recibe la `tx` del comprobante y escribe DENTRO. `marcarPagado` y
// `registrar` (derechos) abren su propia `db.transaction` y necesitan VER el soporte ya atado (`soat_id`
// + `factura_soat`, o la fila del hijo), así que SOAT y derecho corren TRAS el commit de la tx del
// comprobante (patrón de `resolverSoat` / `resolverDerecho` en revisiones, que hacen exactamente eso).
//
// Bug #14815 (bolsa): el dueño descuenta la bolsa por su cuenta (`flito-bolsas.descuento-pago.ts`). En el impuesto
// `conciliar` corre DENTRO de la tx de `aplicar` y ANTES de su descuento, así que aquí se le pasa `'universal'`
// para que no cobre: lo cobra `aplicar` atado al comprobante. SOAT y derecho, tras el commit, ven la salida viva
// del universal (misma llave por ítem) y no vuelven a cobrar.
//
// Bug #15068 residual: si FLITO no gestiona el impuesto (organismo autogestionado y/o compañía; Épica #14713
// no crea fila), `guardaImpuesto` admite el apply y `pagarEnTx` pide el alta al dueño (`altaImpuestoAlAplicar`
// en flito-impuestos) → `conciliar` deja `pagado`. Comprobantes no escribe destinos (AC6). No abre solicitud
// ni registro manual (siguen bloqueados con AUTOGESTIONADO).
//
// Ningún log lleva contenido leído (Habeas Data).

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  CodigoErrorComprobante, ConceptoCosto, ESTADO_IMPUESTO_LABEL, ESTADO_SOAT_LABEL, EstadoImpuesto, EstadoSoat,
  ModalidadOrganismo, TipoDocumentoComprobante, TipoSoporte, flitoGestionaImpuesto,
  type CampoExtraido, type ExtraccionDerechoTramite, type ExtraccionImpuesto, type ExtraccionSoat,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoImpuestos, flitoSoat, flitoTramites, organismosTransitoConfig, vehicles,
} from '../../db/schema.js';
import { aplicarFacturaSoat } from '../flito-revisiones/flito-revisiones.service.js';
import {
  altaImpuestoAlAplicar, candidatoPorImpuestoId, conciliar, remarcarConfiable, type Candidato,
} from '../flito-impuestos/flito-recibos.service.js';
import { anioGravableEnCurso, impuestoBloqueantePorVehiculo } from '../flito-impuestos/impuesto-por-vehiculo.js';
import { derechoDeTramite, registrarDesdeRevision, TIPO_SOPORTE_DERECHO } from '../flito-derechos/flito-derechos.service.js';
import { modalidadVigente, umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import type { Tx } from '../finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js';
import { ComprobanteError, type ComprobanteCtx } from './flito-comprobantes.service.js';

/** `db` fuera de la tx (guarda previa a S3) o la `tx` (guarda bajo el bloqueo): ambos saben `select`. */
type Lector = Pick<typeof db, 'select'>;

export type ConceptoConDueno = typeof ConceptoCosto.SOAT | typeof ConceptoCosto.IMPUESTO | typeof ConceptoCosto.DERECHO;

/** Los conceptos cuyo pago tiene dueño en esta HU; los honorarios siguen por el eslabón hasta HU-3. */
export const CONCEPTOS_CON_DUENO: readonly ConceptoCosto[] = [ConceptoCosto.SOAT, ConceptoCosto.IMPUESTO, ConceptoCosto.DERECHO];

export function tieneDueno(concepto: ConceptoCosto): concepto is ConceptoConDueno {
  return CONCEPTOS_CON_DUENO.includes(concepto);
}

/** Lo que la guarda averiguó del destino y `aplicar` necesita para atar el soporte y pagar. */
export interface DestinoPago {
  concepto: ConceptoConDueno;
  /** La FK que lleva el soporte aplicado (`derecho_id` la pone el propio dueño al registrar). */
  fk: { soatId?: string; impuestoId?: string };
  /** El `tipo` del soporte aplicado: `pagarEnTx` (SOAT) y el ZIP (impuestos) lo exigen. */
  tipoSoporte: string;
  /** Solo impuesto: el `Candidato` que `conciliar` necesita. */
  candidato: Candidato | null;
  /**
   * Bug #15068 residual: pedir alta al dueño (`altaImpuestoAlAplicar`) cuando no había fila
   * (FLITO no gestiona). La guarda previa solo valida; la escritura vive en flito-impuestos (AC6).
   */
  altaImpuesto?: { modalidad: ModalidadOrganismo };
}

// ─────────────────────────── Errores (D6) ────────────────────────────────────

const yaPagado = (detalle: string) =>
  new ComprobanteError(409, CodigoErrorComprobante.YA_PAGADO, 'Ese destino ya está pagado', { detalle, puedeAdjuntar: true });
const noAdmite = (detalle: string, puedeAdjuntar: boolean) =>
  new ComprobanteError(409, CodigoErrorComprobante.DESTINO_NO_ADMITE, 'El destino no admite este pago', { detalle, puedeAdjuntar });

// ─────────────────────────── Guardas por concepto (AC4) ──────────────────────

/** SOAT: `flito_tramites.soat_id` (no único: un SOAT sirve a N trámites) y el estado REAL de `flito_soat`. */
async function guardaSoat(lector: Lector, tramiteId: string): Promise<DestinoPago> {
  const [f] = await lector.select({ soatId: flitoTramites.soatId, soatEstado: flitoSoat.estado }).from(flitoTramites)
    .leftJoin(flitoSoat, eq(flitoSoat.id, flitoTramites.soatId)).where(eq(flitoTramites.id, tramiteId)).limit(1);
  if (!f?.soatId) throw noAdmite('Ese trámite no tiene un SOAT que atar', false);
  if (f.soatEstado === EstadoSoat.PAGADO) throw yaPagado('Ese SOAT ya está pagado');
  if (f.soatEstado !== EstadoSoat.SOLICITADO) {
    throw noAdmite(`El SOAT no está en adquisición (${ESTADO_SOAT_LABEL[f.soatEstado as EstadoSoat] ?? f.soatEstado ?? '—'})`, true);
  }
  return { concepto: ConceptoCosto.SOAT, fk: { soatId: f.soatId }, tipoSoporte: TipoSoporte.FACTURA_SOAT, candidato: null };
}

/** Impuesto: la fila de `flito_impuestos` del trámite y su estado REAL; el candidato de `conciliar` sale de recibos. */
async function guardaImpuesto(lector: Lector, tramiteId: string, tipoDocumento: string | null): Promise<DestinoPago> {
  const [i] = await lector.select({ id: flitoImpuestos.id, estado: flitoImpuestos.estado }).from(flitoImpuestos)
    .where(eq(flitoImpuestos.tramiteId, tramiteId)).limit(1);
  const tipoSoporte = tipoDocumento === TipoDocumentoComprobante.RECIBO_CAJA_IMPUESTO
    ? TipoSoporte.RECIBO_CAJA_IMPUESTO
    : TipoSoporte.RECIBO_IMPUESTO;
  if (!i) return altaImpuestoSinFila(lector, tramiteId, tipoSoporte);
  if (i.estado === EstadoImpuesto.PAGADO) throw yaPagado('Ese impuesto ya está pagado');
  if (i.estado !== EstadoImpuesto.SOLICITADO) {
    throw noAdmite(`El impuesto no está en gestión (${ESTADO_IMPUESTO_LABEL[i.estado as EstadoImpuesto] ?? i.estado})`, true);
  }
  const candidato = await candidatoPorImpuestoId(i.id);
  if (!candidato) throw noAdmite('Ese impuesto no tiene organismo o compañía con los que conciliar', false);
  return { concepto: ConceptoCosto.IMPUESTO, fk: { impuestoId: i.id }, tipoSoporte, candidato };
}

/**
 * Bug #15068 residual: sin fila de `flito_impuestos` porque FLITO no gestiona (Épica #14713).
 * Se admite el apply vía comprobantes; la fila nace en `pagarEnTx` (misma tx que `conciliar`).
 * Si FLITO sí gestiona y falta la fila → sigue siendo `destino_no_admite` (inconsistencia de datos).
 */
async function altaImpuestoSinFila(lector: Lector, tramiteId: string, tipoSoporte: string): Promise<DestinoPago> {
  const [t] = await lector.select({
    organismoCodigo: flitoTramites.organismoCodigo,
    companiaId: flitoTramites.companiaId,
    vehiculoId: flitoTramites.vehiculoId,
    idFlit: flitoTramites.idFlit,
    impuestosAutogestionable: clients.impuestosAutogestionable,
    placa: vehicles.plate,
    carpeta: clients.flitoCarpetaStorage,
    diferenciaActiva: organismosTransitoConfig.flitoDiferenciaValorActiva,
    tolerancia: clients.flitoToleranciaValorImpuesto,
  }).from(flitoTramites)
    .innerJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .innerJoin(organismosTransitoConfig, eq(flitoTramites.organismoCodigo, organismosTransitoConfig.codigo))
    .where(eq(flitoTramites.id, tramiteId)).limit(1);
  if (!t?.organismoCodigo || t.companiaId == null || t.vehiculoId == null) {
    throw noAdmite('Ese trámite no tiene un impuesto que atar', false);
  }
  const modalidad = await modalidadVigente(t.organismoCodigo, lector);
  // Misma regla que el sync: solo hay fila cuando FLITO gestiona. Si gestiona y no hay fila → error.
  if (flitoGestionaImpuesto(Boolean(t.impuestosAutogestionable), modalidad)) {
    throw noAdmite('Ese trámite no tiene un impuesto que atar', false);
  }
  // Solo usa `select`; el lector de la guarda (db o tx) basta.
  if (await impuestoBloqueantePorVehiculo(lector as never, t.vehiculoId, anioGravableEnCurso(), tramiteId)) {
    throw noAdmite('Otro trámite de este vehículo ya tiene el impuesto del año', false);
  }
  // Candidato en memoria (como registro manual): `candidatoPorImpuestoId` lee con `db`, no vería el insert de la tx.
  const impuestoId = randomUUID();
  const candidato: Candidato = {
    impuestoId,
    estado: EstadoImpuesto.SOLICITADO,
    organismoCodigo: t.organismoCodigo,
    tramiteIdFlit: t.idFlit,
    tramiteId,
    placa: t.placa,
    companiaId: t.companiaId,
    carpeta: t.carpeta,
    valorLiquidado: null,
    diferenciaActiva: Boolean(t.diferenciaActiva),
    tolerancia: t.tolerancia ?? '0',
    liquidadoEn: null,
  };
  return {
    concepto: ConceptoCosto.IMPUESTO,
    fk: { impuestoId },
    tipoSoporte,
    candidato,
    altaImpuesto: { modalidad },
  };
}

/**
 * Derecho: `derechoDeTramite` ANTES de todo (AC3: el 400 de `DerechoError` «ya tiene registrado» nunca
 * llega a la persona; aquí es 409 `ya_pagado`), y el trámite tiene que estar `aprobado` en FLIT.
 */
async function guardaDerecho(lector: Lector, tramiteId: string): Promise<DestinoPago> {
  if (await derechoDeTramite(tramiteId)) throw yaPagado('Ese trámite ya tiene registrado su derecho de tránsito');
  const [t] = await lector.select({ flitEstado: flitoTramites.flitEstado }).from(flitoTramites).where(eq(flitoTramites.id, tramiteId)).limit(1);
  if (!t) throw new ComprobanteError(404, CodigoErrorComprobante.NO_ENCONTRADO, 'El trámite no existe');
  if ((t.flitEstado ?? '').toLowerCase() !== 'aprobado') {
    throw noAdmite('El derecho de tránsito solo se registra sobre un trámite aprobado en FLIT', true);
  }
  return { concepto: ConceptoCosto.DERECHO, fk: {}, tipoSoporte: TIPO_SOPORTE_DERECHO, candidato: null };
}

/**
 * La guarda del destino para un pago (AC4). Se llama DOS veces desde `aplicar`: con `db` antes de subir
 * nada a S3 (el 409 no deja objeto huérfano) y con la `tx` bajo el bloqueo del trámite (la carrera con
 * otro pago del mismo destino se pierde aquí, no en el dueño).
 */
export async function comprobarDestinoPago(lector: Lector, tramiteId: string, concepto: ConceptoConDueno, tipoDocumento: string | null): Promise<DestinoPago> {
  if (concepto === ConceptoCosto.SOAT) return guardaSoat(lector, tramiteId);
  if (concepto === ConceptoCosto.IMPUESTO) return guardaImpuesto(lector, tramiteId, tipoDocumento);
  return guardaDerecho(lector, tramiteId);
}

// ─────────────────────────── Escrituras del dueño ────────────────────────────

export interface PagoArgs {
  tramiteId: string;
  soporteAplicadoId: string;
  /** La extracción del extractor especializado, ya confirmada por la persona; `{}` si no la hubo. */
  extraccionDestino: Record<string, CampoExtraido>;
  motivo: string | null;
  /** La fecha de pago leída (universal `fechaPago`), o `null` → «hoy» (patrón de la carga masiva). */
  fechaPago: Date | null;
  ctx: ComprobanteCtx;
}

/**
 * Bug #15068 residual (evidencias DEV): `flito_soportes.impuesto_id` referencia `flito_impuestos.id`.
 * `aplicarEnTx` ata el soporte al FK del destino ANTES de `pagarEnTx`; si la fila aún no existe
 * (alta al aplicar, organismo/compañía sin gestión) el UPDATE/INSERT del soporte revienta 23503 → 500.
 * Hay que crear la fila del dueño ANTES de atar el soporte; `pagarEnTx` ya no la re-inserta.
 */
export async function asegurarAltaImpuesto(tx: Tx, destino: DestinoPago, ctx: ComprobanteCtx): Promise<void> {
  if (!destino.altaImpuesto || !destino.candidato) return;
  await altaImpuestoAlAplicar(tx, destino.candidato, destino.altaImpuesto.modalidad, ctx);
  delete destino.altaImpuesto;
}

/**
 * Dentro de la tx del comprobante: solo el impuesto (`conciliar` recibe la `tx`). Devuelve lo que
 * `conciliar` calculó; `null` para los otros dueños. El umbral: el usuario de comprobantes no es gestor
 * de organismo (`organismos: []`), así que aplica el de Operaciones —lo mismo que `umbralDelCandidato`
 * hace en recibos para quien no es gestor—.
 * HU #13426: las escrituras de Comprobantes son `soloSinEnlace` (P-2), así que el alcance es `ninguno`.
 */
export async function pagarEnTx(tx: Tx, destino: DestinoPago, a: PagoArgs): Promise<{ valorPagado: string | null; marcadoPorDiferencia: boolean } | null> {
  if (destino.concepto !== ConceptoCosto.IMPUESTO || !destino.candidato) return null;
  const cand = destino.candidato;
  if (destino.altaImpuesto) {
    // Dueño escribe la fila (AC6: comprobantes no hace insert/update de flitoImpuestos).
    // Preferible vía `asegurarAltaImpuesto` antes de atar el soporte; queda como red de seguridad.
    await altaImpuestoAlAplicar(tx, cand, destino.altaImpuesto.modalidad, a.ctx);
  }
  const extraccion = remarcarConfiable(a.extraccionDestino as ExtraccionImpuesto, umbralPara(null));
  // Bug #14815: 'universal' — la bolsa la descuenta `aplicarEnTx` justo después, atada al comprobante (y su llave por ítem).
  return conciliar(tx, cand, extraccion, a.soporteAplicadoId, { ...a.ctx, organismos: [], alcance: { enlace: 'ninguno' } }, a.fechaPago ?? new Date(), 'universal');
}

/**
 * Tras el commit: SOAT (`aplicarFacturaSoat` → `marcarPagado`, con `SoatCtx` sin proveedor ni compañía)
 * y derecho (`registrarDesdeRevision`, que ata `derecho_id` al soporte). Abren su propia tx y leen el
 * soporte que la tx del comprobante acaba de escribir.
 */
export async function pagarTrasCommit(destino: DestinoPago, a: PagoArgs): Promise<void> {
  const motivo = a.motivo ?? 'Trámite sugerido por el cruce del comprobante';
  if (destino.concepto === ConceptoCosto.SOAT) {
    await aplicarFacturaSoat(a.soporteAplicadoId, destino.fk.soatId!, a.extraccionDestino as ExtraccionSoat, motivo, a.ctx);
  } else if (destino.concepto === ConceptoCosto.DERECHO) {
    await registrarDesdeRevision(a.tramiteId, a.extraccionDestino as ExtraccionDerechoTramite, a.soporteAplicadoId, a.ctx);
  }
}
