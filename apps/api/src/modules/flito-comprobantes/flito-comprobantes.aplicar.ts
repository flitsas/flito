// Comprobantes universales (Épica #12245, Feature #12606, ADR-0018 §4) — HU #12629: APLICAR (esqueleto
// común) y DESCARTAR; HU #12630: los pagos de SOAT / impuesto / derecho a través de sus dueños;
// HU #12631: la fila documental de los honorarios (trámite digital, logística, servicios adicionales).
//
// El esqueleto de `aplicar` es todo lo que NO depende del concepto: las guardas (404 → 409 ya_resuelto
// → 400 datos_invalidos), la confirmación de campos por la persona (`confirmar` de revisiones: los
// campos que ella escribió pasan a confianza 1 con su firma), el bloqueo del trámite (`FOR UPDATE`,
// `bloquearTramite` de servicios adicionales: la liquidación toma el mismo bloqueo), el soporte que ve
// el destino (el original reescrito, o un HIJO recortado cuando el documento venía de un consolidado:
// nunca se reescribe un soporte compartido, mutante (3)), y el cierre de la fila con auditoría.
//
// Lo que SÍ depende del concepto vive en `flito-comprobantes.duenos.ts` (HU #12630): la guarda del
// destino (409 `ya_pagado` / `destino_no_admite` con `puedeAdjuntar`, ANTES de subir nada a S3 y otra
// vez bajo el bloqueo del trámite) y la escritura del dueño —`conciliar` dentro de la tx (impuesto);
// `aplicarFacturaSoat` → `marcarPagado` y `registrarDesdeRevision` tras el commit (abren su propia tx
// y necesitan ver el soporte atado)—. Los HONORARIOS no tienen dueño: el pago vive en la propia fila
// (`flito-comprobantes.honorarios.ts`, HU #12631): 400 `valor_requerido` antes de S3, 409
// `tramite_liquidado` bajo el bloqueo del trámite, tarifa de referencia + diferencia al cerrar, y el
// 23505 del índice único parcial traducido a 409 `valor_ya_documentado`. `esPago = false` (adjuntar
// documentación, D3) se cierra aquí entero, aunque el destino esté pagado (AC4).
//
// Si el dueño falla TRAS el commit (carrera contra otro pago del mismo SOAT, por ejemplo), la fila del
// comprobante vuelve a `pendiente` (compensación) y la persona recibe el 409 con lo que dijo el dueño:
// nunca queda un comprobante «aplicado como pago» de algo que no se pagó.
//
// HU #12632: la AUTO-aplicación (`flito-comprobantes.auto.ts`) entra por este MISMO `aplicar` con
// `{ automatico: true }`: mismas guardas, mismo dueño, mismo cierre; lo único que cambia es la marca de
// la fila (`aplicado_automaticamente = true`, `aplicado_por_id = NULL`, `aplicado_en = now`, que
// `flito_comprobantes_aplicado_chk` admite). El `ctx` sigue siendo el de la persona que cargó: el
// soporte hijo y la auditoría del dueño necesitan un usuario real (no hay usuario «sistema» en `users`).
//
// HU #12654 (F3 #12607): ACEPTAR LA DIFERENCIA (`aceptarDiferencia`) es CONSTANCIA, no dinero: escribe
// quién/cuándo/por qué en la propia fila del comprobante (`diferencia_aceptada_*`), no toca `valor`,
// `tarifa_referencia`, `diferencia_tarifa` ni `marcado_por_diferencia`, y se permite con el trámite ya
// sellado (la fila de `flito_liquidaciones` no cambia: el sello conserva `aceptada: false` y la
// aceptación se ve en vivo en el reporte de costos, HU #12653). Una diferencia NUNCA bloquea el sellado (D5).
//
// Bug #12913 (ADR-0018, addendum): el PAGO de servicios adicionales exige `servicioTipoId` (el tipo del
// catálogo que paga; prohibido en cualquier otro caso). Tipo inexistente o dado de baja → 400 antes de
// S3 y otra vez bajo el bloqueo; dentro de la tx el valor del comprobante entra a la puente
// (`fijarDesdeComprobante`: upsert por (trámite, tipo)), la tarifa de referencia es el valor del
// catálogo de ESE tipo y la fila guarda `servicio_tipo_id` (índice único por tipo, 0209).
//
// Ningún log lleva contenido leído (Habeas Data): ids, conceptos, cuentas.

import { createHash } from 'node:crypto';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  aPesos, cambiaDatoSeguro, CampoComprobante, CAMPOS_COMPROBANTE, causasDeMotivo, CodigoErrorComprobante, CONCEPTOS_COSTO, ConceptoCosto,
  CruceComprobante, EstadoComprobante, MotivoPendienteComprobante, TipoSoporte, type CampoExtraido, type CausaMotivo, type ComprobanteDetalleDto, type DescuentoBolsaDto, type ExtraccionComprobante,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoComprobantes, flitoDerechosTramite, flitoImpuestos, flitoSoportes, flitoTramites, vehicles } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { getEntityDocumentStream, uploadEntityDocument } from '../../services/storage.js';
import { nombrePagina, recortarPaginas } from '../../shared/pdf/separar-paginas.js';
import { confirmar } from '../flito-revisiones/flito-revisiones.service.js';
import {
  asignacionPreviaDe, bloquearTramite, bloquearTramiteVivo, fijarDesdeComprobante, tipoActivoDe, TramiteNoEncontradoError, type Ejecutor, type TipoCatalogo, type Tx,
} from '../finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js';
import { umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import { exigirMotivo, lecturaSeguraDe, type FilaLeida } from './flito-comprobantes.motivo.js';
import { camposDe, columnasDeLectura, ComprobanteError, detalle, type ComprobanteCtx } from './flito-comprobantes.service.js';
import {
  asegurarAltaImpuesto, comprobarDestinoPago, pagarEnTx, pagarTrasCommit, tieneDueno,
  type DestinoPago, type PagoArgs,
} from './flito-comprobantes.duenos.js';
import { CARPETA_COMPROBANTES, esHonorario } from './flito-comprobantes.expr.js';
import { exigirNoLiquidado, traducirDuplicado, valorDocumentalDe, valorRequerido, type ValorDocumental } from './flito-comprobantes.honorarios.js';
// HU #13902 (Q2): el gancho de la bolsa de la compañía. La lógica vive en `flito-bolsas`; aquí solo las llamadas.
import { descontarComprobante, revertirDescuentoComprobante } from '../flito-bolsas/flito-bolsas.descuento.js';

const log = loggerFor('flito-comprobantes-aplicar');

/** La forma que `confirmar` acepta (un `Record` de campos): la universal y la del destino la cumplen. */
type Extraccion = Parameters<typeof confirmar>[0];

/** Prefijo `destino.` con el que el detalle expone (y la persona confirma) los campos del extractor especializado. */
export const PREFIJO_DESTINO = 'destino.';

/** Carpeta S3 del soporte hijo recortado: cuelga del trámite al que se aplicó. */
export const CARPETA_APLICADOS = `${CARPETA_COMPROBANTES}/tramites`;

// ─────────────────────────── Esquema ─────────────────────────────────────────

/**
 * `POST /:id/aplicar` (AC7). Un solo `tramiteId` (D11: el esquema no admite lista). SIN
 * `aceptarDiferencia` (ficha UX §7.7: el panel no conoce la tarifa antes de aplicar). Cuándo hace falta
 * `motivo` depende de lo leído (Bug #15217) y lo decide `exigirMotivo` en `aplicar`, no aquí.
 */
export const aplicarSchema = z.object({
  tramiteId: z.string().guid(),
  concepto: z.enum(CONCEPTOS_COSTO as [ConceptoCosto, ...ConceptoCosto[]]),
  esPago: z.boolean(),
  campos: z.record(z.string(), z.string().max(200)).default({}),
  motivo: z.string().trim().min(5).max(500).optional(),
  /** Bug #12913: el tipo de servicio adicional que paga. Obligatorio en el pago SA; prohibido en el resto. */
  servicioTipoId: z.string().guid().optional(),
}).refine((b) => !esPagoSa(b) || !!b.servicioTipoId, { message: 'Aplicar un pago de servicios adicionales exige elegir el servicio', path: ['servicioTipoId'] })
  .refine((b) => esPagoSa(b) || b.servicioTipoId === undefined, { message: 'El servicio solo se elige al aplicar un pago de servicios adicionales', path: ['servicioTipoId'] });

/** ¿Es el pago de servicios adicionales (el único caso que lleva `servicioTipoId`)? */
function esPagoSa(b: { esPago: boolean; concepto: ConceptoCosto }): boolean {
  return b.esPago && b.concepto === ConceptoCosto.SERVICIOS_ADICIONALES;
}

export type AplicarBody = z.infer<typeof aplicarSchema>;

export const motivoSchema = z.object({ motivo: z.string().trim().min(5).max(500) });

/**
 * HU #12632: `automatico` lo pone SOLO `autoAplicar`; la ruta nunca lo recibe del cliente.
 * HU #13903: `sinGuardaPrevia` lo pone SOLO `reemplazar`: la guarda del dueño con `db` (fuera de la tx)
 * vería el destino todavía pagado por el original; la de dentro de la tx, tras la reversa, sí corre.
 */
export interface OpcionesAplicar {
  automatico?: boolean;
  sinGuardaPrevia?: boolean;
  /**
   * Bug #15068 (`reclasificar`): las lecturas previas (la fila, el soporte, el tipo de servicio) se hacen con ESTA tx,
   * porque el comprobante vuelve a `pendiente` en la misma tx y fuera de ella todavía figura aplicado.
   */
  ejecutor?: Ejecutor;
  /**
   * Bug #15068 (`reclasificar`): el soporte que el destino anterior ya veía (hijo recortado u original). Se REUTILIZA
   * —se retipa con el destino nuevo— en vez de recortar y subir otro a S3.
   */
  reutilizarSoporteAplicadoId?: string;
  /**
   * Bug #15068 (`reclasificar`): valor a aplicar fijado por quien llama (el `valor` ya guardado del comprobante aplicado),
   * en vez del `valorTotal` de la extracción: un valor tipeado a mano al aplicar no vive en la extracción.
   */
  valor?: string;
}

/**
 * HU #13903: `aplicar` partido en lo de antes de la tx (guardas, S3), lo de dentro (`enTx`) y lo de después
 * (`trasCommit`, SOAT/derecho), para que `reemplazar` corra `enTx` en SU tx, detrás de la desaplicación.
 */
export interface AplicacionPreparada {
  enTx(tx: Tx): Promise<void>;
  /** El 23505 del índice documental como 409; cualquier otro error, tal cual. */
  traducirError(e: unknown): Promise<unknown>;
  trasCommit(): Promise<void>;
  respuesta(): Promise<ComprobanteDetalleDto>;
  /** Bug #15068: lo que la bolsa descontó en `enTx` (null antes de `enTx`, o con el corte apagado). */
  descuentoBolsa(): DescuentoBolsaDto | null;
  /** Bug #15217: por qué hizo falta motivo, para la auditoría. */
  causas: readonly CausaMotivo[];
}

// ─────────────────────────── Errores ─────────────────────────────────────────

const noEncontrado = (que = 'El comprobante no existe') => new ComprobanteError(404, CodigoErrorComprobante.NO_ENCONTRADO, que);
const yaResuelto = () => new ComprobanteError(409, CodigoErrorComprobante.YA_RESUELTO, 'El comprobante ya no está pendiente');
const datosInvalidos = (msg: string) => new ComprobanteError(400, CodigoErrorComprobante.DATOS_INVALIDOS, msg);
const servicioNoDisponible = () => datosInvalidos('El servicio elegido ya no está disponible');
const sinDiferencia = (detalle: string) =>
  new ComprobanteError(409, CodigoErrorComprobante.SIN_DIFERENCIA, 'El comprobante no tiene una diferencia pendiente de aceptar', { detalle });

// ─────────────────────────── Confirmación de campos ──────────────────────────

const UNIVERSALES: readonly string[] = CAMPOS_COMPROBANTE;

/**
 * Reparte lo que la persona confirmó: las claves universales van a `extraccion`; las `destino.*` a
 * `extraccionDestino` (sin el prefijo). Una clave que no es ni lo uno ni lo otro es un 400: el
 * extractor descarta claves desconocidas y aceptarla aquí sería guardar un dato que nadie leerá.
 */
export function repartirCampos(campos: Record<string, string>): { universales: Record<string, string>; destino: Record<string, string> } {
  const universales: Record<string, string> = {};
  const destino: Record<string, string> = {};
  for (const [k, v] of Object.entries(campos)) {
    if (UNIVERSALES.includes(k)) universales[k] = v;
    else if (k.startsWith(PREFIJO_DESTINO) && k.length > PREFIJO_DESTINO.length) destino[k.slice(PREFIJO_DESTINO.length)] = v;
    else throw datosInvalidos(`Campo desconocido: ${k}`);
  }
  return { universales, destino };
}

/**
 * «95.000» → «95000»: `confirmar` guarda el texto tal cual y la columna solo admite un número, así que con el punto de miles
 * el valor que la persona escribió se perdía. Lo que no es un número se deja como está.
 */
function conValorNormal(campos: Record<string, string>): Record<string, string> {
  const pesos = campos[CampoComprobante.VALOR_TOTAL] === undefined ? null : aPesos(campos[CampoComprobante.VALOR_TOTAL]!.trim());
  if (pesos === null) return campos;
  return { ...campos, [CampoComprobante.VALOR_TOTAL]: Number.isInteger(pesos) ? String(pesos) : pesos.toFixed(2) };
}

/**
 * Épica #15136: SOAT, impuesto y derecho toman el valor de la extracción especializada. Manda lo que la persona
 * escribió; sin especializada (o sin valor en ella) se completa con la general. `valorTotal` es la misma clave en las tres.
 */
function valorParaElDueno(
  general: ExtraccionComprobante,
  propia: Record<string, CampoExtraido> | null,
  { valor, userId, enGeneral, enEspecializada }: { valor: string | null; userId: number; enGeneral: boolean; enEspecializada: boolean },
): Record<string, CampoExtraido> {
  const base = propia ?? {};
  const clave = CampoComprobante.VALOR_TOTAL;
  if (!valor || enEspecializada) return base;
  const leido = general[clave];
  const dePersona = enGeneral || Boolean(leido?.confirmadoPor && !base[clave]?.confirmadoPor);
  if (!dePersona && base[clave]?.valor) return base;
  if (dePersona) return confirmar(base as Extraccion, { [clave]: valor }, userId) as Record<string, CampoExtraido>;
  return { ...base, [clave]: { ...leido!, valor } };
}

/** Bug #15217: las causas de motivo, con lo guardado en la fila y la placa del trámite leída de la base. */
async function causasDe(ej: Ejecutor, c: FilaLeida, body: AplicarBody, automatico: boolean): Promise<CausaMotivo[]> {
  const seguro = lecturaSeguraDe(c);
  let placa: string | null = null;
  if (seguro.placa && !automatico) {
    const [t] = await ej.select({ placa: vehicles.plate }).from(flitoTramites)
      .leftJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId)).where(eq(flitoTramites.id, body.tramiteId)).limit(1);
    placa = t?.placa ?? null;
  }
  const campos = camposDe(c.extraccion ?? {}, c.extraccionDestino as Record<string, CampoExtraido> | null, umbralPara(null));
  return causasDeMotivo(seguro, { placa, concepto: body.concepto, esPago: body.esPago, cambiaDato: cambiaDatoSeguro(campos, body.campos) });
}

// ─────────────────────────── Soporte del destino ─────────────────────────────

interface Soporte { id: string; storageKey: string; nombreArchivo: string; contentType: string }

/** El hijo recortado, ya subido a S3 (ANTES de la tx, CA-11): lo que falta es su fila. */
interface HijoSubido { storageKey: string; nombreArchivo: string; hash: string; tamanoBytes: number }

async function aBuffer(stream: AsyncIterable<Uint8Array>): Promise<Buffer> {
  const trozos: Buffer[] = [];
  for await (const t of stream) trozos.push(Buffer.from(t));
  return Buffer.concat(trozos);
}

/**
 * Recorta las `paginas` del consolidado y sube el hijo a S3 bajo el trámite. S3 antes que BD: si la tx
 * luego falla, queda un objeto huérfano que se puede barrer; al revés quedaría una fila que apunta a nada.
 */
async function subirHijo(soporte: Soporte, paginas: number[], tramiteId: string): Promise<HijoSubido> {
  const entero = await aBuffer(await getEntityDocumentStream(soporte.storageKey) as AsyncIterable<Uint8Array>);
  const buf = await recortarPaginas(entero, paginas);
  const nombreArchivo = nombrePagina(soporte.nombreArchivo, paginas[0]!);
  const storageKey = await uploadEntityDocument(CARPETA_APLICADOS, tramiteId, nombreArchivo, buf, 'application/pdf');
  return { storageKey, nombreArchivo, hash: createHash('sha256').update(buf).digest('hex'), tamanoBytes: buf.length };
}

/** La FK del destino que lleva el soporte de documentación (`soat_id` / `impuesto_id` / `derecho_id`); ninguna en los honorarios. */
async function fkDestino(tx: Tx, tramiteId: string, concepto: ConceptoCosto): Promise<{ soatId?: string; impuestoId?: string; derechoId?: string }> {
  if (concepto === ConceptoCosto.SOAT) {
    const [t] = await tx.select({ soatId: flitoTramites.soatId }).from(flitoTramites).where(eq(flitoTramites.id, tramiteId)).limit(1);
    return t?.soatId ? { soatId: t.soatId } : {};
  }
  if (concepto === ConceptoCosto.IMPUESTO) {
    const [i] = await tx.select({ id: flitoImpuestos.id }).from(flitoImpuestos).where(eq(flitoImpuestos.tramiteId, tramiteId)).limit(1);
    return i ? { impuestoId: i.id } : {};
  }
  if (concepto === ConceptoCosto.DERECHO) {
    const [d] = await tx.select({ id: flitoDerechosTramite.id }).from(flitoDerechosTramite).where(eq(flitoDerechosTramite.tramiteId, tramiteId)).limit(1);
    return d ? { derechoId: d.id } : {};
  }
  return {};
}

/**
 * Dentro de la tx: el soporte que verá el destino. Con `hijo` se INSERTA una fila nueva (el original
 * compartido no se toca: mutante (3)); sin él se reescribe el original en sitio (`tipo` + FK). El
 * `tipo` es `documento_tramite` al adjuntar y el del dueño al pagar (`factura_soat`: `pagarEnTx` de
 * SOAT lo exige; `recibo_impuesto` / `recibo_caja_impuesto`; `derecho_tramite`).
 */
async function soporteDelDestino(tx: Tx, soporte: Soporte, hijo: HijoSubido | null, fk: Record<string, string | undefined>, tipo: string, ctx: ComprobanteCtx): Promise<string> {
  if (hijo) {
    const [s] = await tx.insert(flitoSoportes).values({
      tipo, nombreArchivo: hijo.nombreArchivo, contentType: 'application/pdf',
      storageKey: hijo.storageKey, hash: hijo.hash, tamanoBytes: hijo.tamanoBytes,
      subidoPorId: ctx.userId, subidoPorNombre: ctx.username, ...fk,
    }).returning({ id: flitoSoportes.id });
    return s!.id;
  }
  await tx.update(flitoSoportes).set({ tipo, ...fk }).where(eq(flitoSoportes.id, soporte.id));
  return soporte.id;
}

/**
 * Bug #15068: el soporte que ya veía el destino anterior pasa al nuevo: se retipa y se cambian las FK del dueño
 * (las del concepto viejo se sueltan; un soporte no cuelga de dos dueños). Sin recorte ni S3.
 */
async function retiparSoporte(tx: Tx, soporteId: string, fk: Record<string, string | undefined>, tipo: string): Promise<string> {
  await tx.update(flitoSoportes).set({ tipo, soatId: null, impuestoId: null, derechoId: null, ...fk }).where(eq(flitoSoportes.id, soporteId));
  return soporteId;
}

// ─────────────────────────── Bloqueo del comprobante ─────────────────────────

/**
 * Relee el comprobante DENTRO de la tx con `FOR UPDATE` y exige que siga `pendiente`. La guarda de
 * fuera de la tx no basta: dos `aplicar` (o un `aplicar` y un `descartar`) concurrentes la pasan y el
 * segundo reescribiría el soporte hacia otro destino mientras su UPDATE condicionado afecta 0 filas.
 * Orden de bloqueo fijo en `aplicar` y `descartar`: comprobante PRIMERO, trámite después
 * (`bloquearTramite`), para no cruzar bloqueos con otra petición.
 */
async function bloquearComprobantePendiente(tx: Tx, id: string): Promise<void> {
  const [fila] = await tx.select({ estado: flitoComprobantes.estado }).from(flitoComprobantes)
    .where(eq(flitoComprobantes.id, id)).for('update').limit(1);
  if (!fila) throw noEncontrado();
  if (fila.estado !== EstadoComprobante.PENDIENTE) throw yaResuelto();
}

// ─────────────────────────── aplicar ─────────────────────────────────────────

/** Bug #12913: el tipo ACTIVO elegido para el pago SA, o 400 `datos_invalidos` (inexistente o dado de baja). */
async function exigirTipoServicio(ejecutor: Ejecutor, servicioTipoId: string): Promise<TipoCatalogo> {
  const tipo = await tipoActivoDe(ejecutor, servicioTipoId);
  if (!tipo) throw servicioNoDisponible();
  return tipo;
}

/** `fecha_pago` leída (`YYYY-MM-DD`, ya validada por `columnasDeLectura`) como instante en Bogotá; `null` si no la hay. */
function fechaPagoDe(fechaDocumento: string | null): Date | null {
  if (!fechaDocumento) return null;
  const d = new Date(`${fechaDocumento}T00:00:00-05:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * `POST /:id/aplicar` (AC7 de #12629; pagos de #12630; honorarios de #12631). Orden: 404 → 409
 * `ya_resuelto` → 400 (Zod y `motivo_requerido`) → pago: guarda del dueño con `db` (409
 * `ya_pagado` / `destino_no_admite`) o 400 `valor_requerido` del honorario, ANTES de S3 → recorte y
 * subida del hijo (fuera de la tx) → tx: `FOR UPDATE` sobre el comprobante (sigue pendiente, o 409),
 * `FOR UPDATE` sobre el trámite, guarda del dueño otra vez bajo el bloqueo (o 409 `tramite_liquidado`
 * del honorario), soporte del destino, impuesto: `conciliar` / honorario: tarifa + diferencia, cierre
 * de la fila → tras el commit: SOAT / derecho escriben en su propia tx. Devuelve el detalle. Si la
 * carrera se pierde tras subir el hijo, el objeto de S3 queda huérfano (aceptado: la fila no lo referencia).
 */
export async function aplicar(id: string, cuerpo: unknown, ctx: ComprobanteCtx, opciones: OpcionesAplicar = {}): Promise<ComprobanteDetalleDto> {
  return (await aplicarConCausas(id, cuerpo, ctx, opciones)).comprobante;
}

/** `aplicar`, y además por qué hizo falta motivo (la ruta lo audita). */
export async function aplicarConCausas(
  id: string, cuerpo: unknown, ctx: ComprobanteCtx, opciones: OpcionesAplicar = {},
): Promise<{ comprobante: ComprobanteDetalleDto; causas: readonly CausaMotivo[] }> {
  const plan = await prepararAplicacion(id, cuerpo, ctx, opciones);
  try {
    await db.transaction(async (tx) => { await plan.enTx(tx); });
  } catch (e) {
    throw await plan.traducirError(e);
  }
  await plan.trasCommit();
  return { comprobante: await plan.respuesta(), causas: plan.causas };
}

/** Las guardas y la subida a S3 de `aplicar`; devuelve lo que falta por hacer dentro y después de la tx. */
export async function prepararAplicacion(id: string, cuerpo: unknown, ctx: ComprobanteCtx, opciones: OpcionesAplicar = {}): Promise<AplicacionPreparada> {
  const automatico = opciones.automatico === true;
  const ej: Ejecutor = opciones.ejecutor ?? db;
  const [c] = await ej.select({
    id: flitoComprobantes.id, estado: flitoComprobantes.estado, soporteId: flitoComprobantes.soporteId, paginas: flitoComprobantes.paginas,
    tramiteId: flitoComprobantes.tramiteId, cruce: flitoComprobantes.cruce, tipoDocumento: flitoComprobantes.tipoDocumento,
    extraccion: flitoComprobantes.extraccion, extraccionDestino: flitoComprobantes.extraccionDestino, evidencia: flitoComprobantes.evidencia,
    concepto: flitoComprobantes.concepto, esPago: flitoComprobantes.esPago,
  }).from(flitoComprobantes).where(eq(flitoComprobantes.id, id)).limit(1);
  if (!c) throw noEncontrado();
  if (c.estado !== EstadoComprobante.PENDIENTE) throw yaResuelto();

  const parsed = aplicarSchema.safeParse(cuerpo ?? {});
  if (!parsed.success) throw datosInvalidos(parsed.error.issues[0]?.message ?? 'Cuerpo inválido');
  const body = parsed.data;
  const esSugerido = c.tramiteId !== null && body.tramiteId === c.tramiteId;
  const { universales, destino } = repartirCampos(body.campos);
  const causas = await causasDe(ej, c, body, automatico);
  exigirMotivo(causas, body.motivo, automatico);

  // Los campos que la persona escribió pasan a confianza 1 con su firma; los demás conservan la suya.
  const extraccion = confirmar(c.extraccion as Extraccion, conValorNormal(universales), ctx.userId) as ExtraccionComprobante;
  const extraccionDestinoBase = (c.extraccionDestino as Record<string, CampoExtraido> | null) ?? null;
  const extraccionDestino = extraccionDestinoBase || Object.keys(destino).length
    ? (confirmar((extraccionDestinoBase ?? {}) as Extraccion, conValorNormal(destino), ctx.userId) as Record<string, CampoExtraido>)
    : null;
  const lecturaBase = columnasDeLectura({ extraccion, extraccionDestino: extraccionDestino as never, tipoDestino: null });
  const lectura = opciones.valor ? { ...lecturaBase, valor: opciones.valor } : lecturaBase;
  const tipoDocumento = lectura.tipoDocumento ?? c.tipoDocumento ?? null;

  // El dispatcher por concepto (AC4): la guarda del dueño ANTES de subir nada a S3; el honorario exige valor.
  const honorario = body.esPago && esHonorario(body.concepto) ? body.concepto : null;
  if (honorario && !lectura.valor) throw valorRequerido();
  // El refine garantiza `servicioTipoId` en el pago SA; el tipo se comprueba ANTES de S3 (y otra vez en la tx).
  const servicioTipoId = esPagoSa(body) ? body.servicioTipoId! : undefined;
  if (servicioTipoId) await exigirTipoServicio(ej, servicioTipoId);
  const conceptoDueno = body.esPago && tieneDueno(body.concepto) ? body.concepto : null;
  if (conceptoDueno && !opciones.sinGuardaPrevia) await comprobarDestinoPago(ej, body.tramiteId, conceptoDueno, tipoDocumento);
  let destinoPago: DestinoPago | null = null;

  const [soporte] = await ej.select({ id: flitoSoportes.id, storageKey: flitoSoportes.storageKey, nombreArchivo: flitoSoportes.nombreArchivo, contentType: flitoSoportes.contentType })
    .from(flitoSoportes).where(eq(flitoSoportes.id, c.soporteId)).limit(1);
  if (!soporte) throw noEncontrado('El archivo del comprobante no existe');
  const paginas = c.paginas ?? null;
  const hijo = paginas && !opciones.reutilizarSoporteAplicadoId ? await subirHijo(soporte, paginas, body.tramiteId) : null;

  const cruce = esSugerido ? (c.cruce ?? CruceComprobante.MANUAL) : CruceComprobante.MANUAL;
  // El dueño lee SU extracción: se le pasa con el valor que queda en el comprobante (la fila guarda la suya intacta).
  const paraElDueno = valorParaElDueno(extraccion, extraccionDestino, {
    valor: lectura.valor, userId: ctx.userId,
    enGeneral: universales[CampoComprobante.VALOR_TOTAL] !== undefined || opciones.valor !== undefined,
    enEspecializada: destino[CampoComprobante.VALOR_TOTAL] !== undefined,
  });
  const argsBase = { tramiteId: body.tramiteId, extraccionDestino: paraElDueno, motivo: body.motivo ?? null, fechaPago: fechaPagoDe(lectura.fechaDocumento), ctx };
  let args: PagoArgs | null = null;
  let bolsa: DescuentoBolsaDto | null = null;
  return {
    enTx: aplicarEnTx,
    // El 23505 del índice único parcial (otro comprobante ya documenta ese trámite × concepto): 409, no 500.
    traducirError: async (e) => (honorario ? traducirDuplicado(e, body.tramiteId, honorario, servicioTipoId) : e),
    async trasCommit() {
      if (destinoPago && args) await pagarDespuesDelCommit(id, destinoPago, args);
      log.info({ comprobanteId: id, tramiteId: body.tramiteId, concepto: body.concepto, esPago: body.esPago, cruce, hijo: hijo !== null, por: ctx.userId, automatico },
        body.esPago ? 'Comprobante aplicado como pago' : 'Comprobante adjuntado como documentación');
    },
    // D11: el aviso de saldo negativo viaja en la respuesta (null con el corte apagado: el campo no aparece).
    respuesta: async () => (bolsa ? { ...await detalle(id), bolsa } : detalle(id)),
    descuentoBolsa: () => bolsa,
    causas,
  };

  /** HU #13902: después de cerrar la fila, en la MISMA tx (locks: comprobante → trámite → bolsa compañía). */
  async function descontar(tx: Tx, tramiteId: string, esPago: boolean, valor: string | null, aplicadoEn: Date): Promise<void> {
    bolsa = await descontarComprobante(tx, { comprobanteId: id, tramiteId, concepto: body.concepto, esPago, valor, aplicadoEn },
      { userId: ctx.userId, nombre: ctx.username });
  }

  async function aplicarEnTx(tx: Tx): Promise<void> {
    await bloquearComprobantePendiente(tx, id);
    let tramite: { id: string; idFlit: string };
    try {
      // Épica #14707 (T): no se aplica a un trámite muerto (409). `reemplazar` es acción de SALIDA (§6): sin el guard.
      tramite = opciones.sinGuardaPrevia ? await bloquearTramite(tx, body.tramiteId) : await bloquearTramiteVivo(tx, body.tramiteId);
    } catch (e) {
      if (e instanceof TramiteNoEncontradoError) throw noEncontrado('El trámite no existe');
      throw e;
    }
    // Bajo el bloqueo del trámite, el estado REAL del destino: la carrera con otro pago se pierde aquí.
    if (honorario) await exigirNoLiquidado(tx, tramite.id);
    const tipoServicio = servicioTipoId ? await exigirTipoServicio(tx, servicioTipoId) : null;
    const enTx = conceptoDueno ? await comprobarDestinoPago(tx, tramite.id, conceptoDueno, tipoDocumento) : null;
    destinoPago = enTx;
    // Bug #15068: alta de impuesto SIN fila ANTES de atar `flito_soportes.impuesto_id` (FK).
    if (enTx) await asegurarAltaImpuesto(tx, enTx, ctx);
    const fk = enTx ? enTx.fk : await fkDestino(tx, tramite.id, body.concepto);
    const tipoSoporte = enTx?.tipoSoporte ?? (honorario ? TipoSoporte.COMPROBANTE_PAGO : TipoSoporte.DOCUMENTO_TRAMITE);
    const soporteAplicadoId = opciones.reutilizarSoporteAplicadoId
      ? await retiparSoporte(tx, opciones.reutilizarSoporteAplicadoId, fk, tipoSoporte)
      : await soporteDelDestino(tx, soporte, hijo, fk, tipoSoporte, ctx);
    const cierre: CierreComprobante = {
      tramiteId: tramite.id, concepto: body.concepto, cruce, motivo: body.motivo ?? null, soporteAplicadoId, automatico,
      extraccion, extraccionDestino, tipoDocumento,
      placaLeida: lectura.placaLeida, vinLeido: lectura.vinLeido, idFlitLeido: lectura.idFlitLeido,
      fechaDocumento: lectura.fechaDocumento, numeroDocumento: lectura.numeroDocumento, emisor: lectura.emisor,
    };
    if (honorario) {
      // La fila documental (AC1): valor copiado + tarifa de referencia + diferencia; el 23505 del índice se traduce abajo.
      const documental = await valorDocumentalDe(tx, tramite.id, honorario, lectura.valor!, servicioTipoId);
      // Bug #12913: el valor del COMPROBANTE entra a la puente por (trámite, tipo), bajo los mismos bloqueos.
      // HU #13903 (AC11): el estado previo de la puente queda en la fila, para que desaplicar lo devuelva.
      const previa = tipoServicio ? await asignacionPreviaDe(tx, tramite.id, tipoServicio.id) : null;
      if (tipoServicio) await fijarDesdeComprobante(tx, tramite.id, tipoServicio, lectura.valor!, ctx.userId);
      const aplicadoEn = await cerrarComoPago(tx, id, cierre, lectura.valor, ctx, {
        ...documental, servicioTipoId: tipoServicio?.id ?? null,
        ...(previa ? { saAsignacionPrevia: previa.existia, saValorPrevio: previa.valor } : {}),
      });
      await descontar(tx, tramite.id, true, lectura.valor, aplicadoEn);
      return;
    }
    if (!enTx) { await descontar(tx, tramite.id, false, null, await adjuntarDocumentacion(tx, id, cierre, ctx)); return; }
    args = { ...argsBase, tramiteId: tramite.id, soporteAplicadoId };
    const pago = await pagarEnTx(tx, enTx, args);
    const valorPagado = pago?.valorPagado ?? lectura.valor;
    await descontar(tx, tramite.id, true, valorPagado, await cerrarComoPago(tx, id, cierre, valorPagado, ctx));
  }
}

/**
 * SOAT y derecho escriben tras el commit (ver cabecera). Si el dueño rechaza —el SOAT dejó de estar
 * `solicitado` entre la guarda y su tx, por ejemplo—, el comprobante vuelve a `pendiente` y la
 * persona recibe 409 `destino_no_admite` con lo que dijo el dueño; el soporte queda atado (retipado o
 * el hijo insertado) y un reintento lo reutiliza sin tocar S3 de nuevo.
 */
export async function pagarDespuesDelCommit(id: string, destinoPago: DestinoPago, args: PagoArgs): Promise<void> {
  try {
    await pagarTrasCommit(destinoPago, args);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error desconocido';
    log.error({ comprobanteId: id, tramiteId: args.tramiteId, concepto: destinoPago.concepto, ...errorParaLog(e) }, 'El dueño rechazó el pago tras el commit; el comprobante vuelve a pendiente');
    // HU #13902 (AC8): en la misma tx que lo devuelve a pendiente, la entrada enlazada que revierte su descuento.
    // HU #13938: `pendiente` exige motivo (CHECK flito_comprobantes_pendiente_chk, 0198); sin él la tx
    // entera fallaba y el comprobante quedaba aplicado sin pago en el dueño. Motivo `destino_no_admite`
    // (lo que dijo el dueño va en el detalle), el mismo que ve la bandeja en el 409.
    await db.transaction(async (tx) => {
      const vuelto = await tx.update(flitoComprobantes).set({
        estado: EstadoComprobante.PENDIENTE, motivoPendiente: MotivoPendienteComprobante.DESTINO_NO_ADMITE,
        detallePendiente: detalleRechazoDueno(destinoPago.concepto, e, msg), esPago: null, valor: null, soporteAplicadoId: null,
        aplicadoAutomaticamente: false, aplicadoPorId: null, aplicadoEn: null, aplicadoMotivo: null, updatedAt: new Date(),
      }).where(and(eq(flitoComprobantes.id, id), eq(flitoComprobantes.estado, EstadoComprobante.APLICADO))).returning({ id: flitoComprobantes.id });
      if (vuelto.length > 0) {
        await revertirDescuentoComprobante(tx, id, { userId: args.ctx.userId, nombre: args.ctx.username },
          { motivo: 'El dueño rechazó el pago tras aplicar el comprobante', compensacion: true });
      }
    });
    if (e instanceof ComprobanteError) throw e;
    // La causa viaja aparte (no sale en `cuerpo()`): aquí también llega una caída de la base, y el reintento las distingue.
    throw Object.assign(
      new ComprobanteError(409, CodigoErrorComprobante.DESTINO_NO_ADMITE, `El pago no se registró en ${destinoPago.concepto}: ${msg}`, { detalle: msg, puedeAdjuntar: false }),
      { cause: e },
    );
  }
}

/** Sin `message`: el de una consulta fallida trae el SQL y sus parámetros. Su código viene en `cause` (`DrizzleQueryError`). */
function errorParaLog(e: unknown): { nombre: string; codigo: string | null; status: number | null } {
  const { codigo, code, status, cause } = (e ?? {}) as { codigo?: unknown; code?: unknown; status?: unknown; cause?: { code?: unknown } };
  return {
    nombre: e instanceof Error ? e.name : 'desconocido',
    codigo: [codigo, code, cause?.code].find((c): c is string => typeof c === 'string') ?? null,
    status: typeof status === 'number' ? status : null,
  };
}

/** HU #13938: el detalle del pendiente: qué dueño rechazó, su código (si lo trae) y su mensaje. */
function detalleRechazoDueno(concepto: ConceptoCosto, e: unknown, msg: string): string {
  const codigo = e instanceof ComprobanteError ? e.codigo : (e as { code?: unknown } | null)?.code;
  const conCodigo = typeof codigo === 'string' && codigo ? ` [${codigo}]` : '';
  return `El dueño (${concepto}) rechazó el pago tras aplicar${conCodigo}: ${msg}`;
}

interface CierreComprobante {
  tramiteId: string;
  concepto: ConceptoCosto;
  cruce: string;
  motivo: string | null;
  soporteAplicadoId: string;
  /** HU #12632: `true` cuando lo aplicó `autoAplicar` (marca de la fila; el `ctx` sigue siendo el de la persona que cargó). */
  automatico: boolean;
  extraccion: ExtraccionComprobante;
  extraccionDestino: Record<string, CampoExtraido> | null;
  tipoDocumento: string | null;
  placaLeida: string | null;
  vinLeido: string | null;
  idFlitLeido: string | null;
  fechaDocumento: string | null;
  numeroDocumento: string | null;
  emisor: string | null;
}

/**
 * La fila `aplicado`: lo común a documentar y pagar; `esPago`, `valor` y la fila documental los pone
 * cada camino. Automático (HU #12632): `aplicado_automaticamente = true` y `aplicado_por_id = NULL`
 * (nadie decidió: la pareja quién+cuándo se sustituye por automático+cuándo); manual: la persona.
 */
/** La fila documental del honorario más, en el pago SA (Bug #12913), el tipo de servicio que paga. */
type DocumentalDeCierre = ValorDocumental & { servicioTipoId?: string | null; saAsignacionPrevia?: boolean; saValorPrevio?: string | null };

async function cerrar(tx: Tx, id: string, d: CierreComprobante, pago: { esPago: boolean; valor: string | null }, ctx: ComprobanteCtx, documental?: DocumentalDeCierre): Promise<Date> {
  const aplicadoEn = new Date();
  await tx.update(flitoComprobantes).set({
    estado: EstadoComprobante.APLICADO, motivoPendiente: null, detallePendiente: null,
    tramiteId: d.tramiteId, concepto: d.concepto, cruce: d.cruce, esPago: pago.esPago, valor: pago.valor, ...documental,
    soporteAplicadoId: d.soporteAplicadoId, extraccion: d.extraccion, extraccionDestino: d.extraccionDestino,
    tipoDocumento: d.tipoDocumento, placaLeida: d.placaLeida, vinLeido: d.vinLeido, idFlitLeido: d.idFlitLeido,
    fechaDocumento: d.fechaDocumento, numeroDocumento: d.numeroDocumento, emisor: d.emisor,
    aplicadoAutomaticamente: d.automatico, aplicadoPorId: d.automatico ? null : ctx.userId, aplicadoEn, aplicadoMotivo: d.motivo,
    updatedAt: new Date(),
  }).where(and(eq(flitoComprobantes.id, id), eq(flitoComprobantes.estado, EstadoComprobante.PENDIENTE)));
  return aplicadoEn;
}

/**
 * `esPago = false` (D3): la fila queda `aplicado` como DOCUMENTACIÓN del trámite: `es_pago = false`,
 * `valor` NULL (mutante (6): documentar no es pagar), `cruce` el sugerido o `manual`, pareja
 * quién+cuándo y motivo, la extracción confirmada y el soporte que ve el destino.
 */
async function adjuntarDocumentacion(tx: Tx, id: string, d: CierreComprobante, ctx: ComprobanteCtx): Promise<Date> {
  return cerrar(tx, id, d, { esPago: false, valor: null }, ctx);
}

/**
 * `esPago = true` (AC5): `es_pago = true` y `valor` como COPIA («valor al aplicar»: lo que el dueño
 * concilió, o lo leído/confirmado). Los honorarios añaden su fila documental (tarifa de referencia,
 * diferencia y marca; HU #12631). El reporte de costos y la liquidación NO lo leen todavía (F3).
 */
async function cerrarComoPago(tx: Tx, id: string, d: CierreComprobante, valor: string | null, ctx: ComprobanteCtx, documental?: DocumentalDeCierre): Promise<Date> {
  return cerrar(tx, id, d, { esPago: true, valor }, ctx, documental);
}

// ─────────────────────────── descartar ───────────────────────────────────────

/**
 * `POST /:id/descartar` (AC6): estado + pareja + motivo. El soporte se marca `descartado = true`
 * (libera el hash para recargar, patrón `flito-revisiones.descartar`) SOLO si ningún otro comprobante
 * no descartado comparte el `soporte_id`: en un consolidado, descartar una página no puede «liberar»
 * el archivo del que las otras siguen vivas.
 */
export async function descartar(id: string, motivo: string, ctx: ComprobanteCtx): Promise<void> {
  const [c] = await db.select({ id: flitoComprobantes.id, estado: flitoComprobantes.estado, soporteId: flitoComprobantes.soporteId })
    .from(flitoComprobantes).where(eq(flitoComprobantes.id, id)).limit(1);
  if (!c) throw noEncontrado();
  if (c.estado !== EstadoComprobante.PENDIENTE) throw yaResuelto();

  await db.transaction(async (tx) => {
    await bloquearComprobantePendiente(tx, id);
    await tx.update(flitoComprobantes).set({
      estado: EstadoComprobante.DESCARTADO, motivoPendiente: null, detallePendiente: null,
      descartadoPorId: ctx.userId, descartadoEn: new Date(), descartadoMotivo: motivo.trim(), updatedAt: new Date(),
    }).where(and(eq(flitoComprobantes.id, id), eq(flitoComprobantes.estado, EstadoComprobante.PENDIENTE)));
    await liberarSoporteSiNadieLoUsa(tx, c.soporteId, id);
  });
  log.info({ comprobanteId: id, por: ctx.userId }, 'Comprobante descartado');
}

/** El soporte se marca `descartado` solo si ningún OTRO comprobante no descartado lo comparte (consolidado). */
export async function liberarSoporteSiNadieLoUsa(tx: Tx, soporteId: string, id: string): Promise<void> {
  const [vivos] = await tx.select({ n: sql<number>`count(*)::int` }).from(flitoComprobantes)
    .where(and(eq(flitoComprobantes.soporteId, soporteId), ne(flitoComprobantes.id, id), ne(flitoComprobantes.estado, EstadoComprobante.DESCARTADO)));
  if ((vivos?.n ?? 0) === 0) {
    await tx.update(flitoSoportes).set({ descartado: true }).where(eq(flitoSoportes.id, soporteId));
  }
}

// ─────────────────────────── aceptar diferencia (HU #12654) ─────────────────

/** Lo que decide si hay una diferencia PENDIENTE que aceptar: se lee fuera de la tx y otra vez bajo el bloqueo. */
interface FilaDiferencia { estado: string; esPago: boolean | null; marcadoPorDiferencia: boolean; diferenciaAceptadaEn: Date | null }

const COLUMNAS_DIFERENCIA = {
  estado: flitoComprobantes.estado, esPago: flitoComprobantes.esPago,
  marcadoPorDiferencia: flitoComprobantes.marcadoPorDiferencia, diferenciaAceptadaEn: flitoComprobantes.diferenciaAceptadaEn,
} as const;

/**
 * 409 `sin_diferencia` salvo que la fila sea un pago APLICADO, MARCADO por diferencia y aún SIN aceptar.
 * `marcado_por_diferencia` se comprueba explícitamente (mutante AC6: sin la marca no hay nada que aceptar,
 * aunque `diferencia_tarifa` sea distinto de cero por redondeo); la segunda aceptación es 409, no 200.
 */
function exigirDiferenciaPendiente(f: FilaDiferencia): void {
  if (f.estado !== EstadoComprobante.APLICADO || f.esPago !== true) throw sinDiferencia('El comprobante no está aplicado como pago');
  if (!f.marcadoPorDiferencia) throw sinDiferencia('El comprobante no está marcado por diferencia');
  if (f.diferenciaAceptadaEn !== null) throw sinDiferencia('La diferencia ya fue aceptada');
}

/**
 * `POST /:id/diferencia/aceptar` (AC6 de la HU #12654). Orden: 404 → 409 `sin_diferencia` (no aplicado
 * como pago / sin marca / ya aceptada) → tx: `FOR UPDATE` sobre el comprobante, la misma guarda bajo el
 * bloqueo (dos aceptaciones concurrentes: la segunda pierde con 409, no reescribe la constancia) →
 * UPDATE de SOLO `diferencia_aceptada_por_id/en/motivo` (+ `updated_at`), condicionado a «sin aceptar».
 * NO bloquea el trámite ni lee `flito_liquidaciones`: se permite con el trámite sellado (constancia, no dinero).
 */
export async function aceptarDiferencia(id: string, motivo: string, ctx: ComprobanteCtx): Promise<void> {
  const texto = motivo.trim();
  const [c] = await db.select(COLUMNAS_DIFERENCIA).from(flitoComprobantes).where(eq(flitoComprobantes.id, id)).limit(1);
  if (!c) throw noEncontrado();
  exigirDiferenciaPendiente(c);

  await db.transaction(async (tx) => {
    const [fila] = await tx.select(COLUMNAS_DIFERENCIA).from(flitoComprobantes)
      .where(eq(flitoComprobantes.id, id)).for('update').limit(1);
    if (!fila) throw noEncontrado();
    exigirDiferenciaPendiente(fila);
    await tx.update(flitoComprobantes).set({
      diferenciaAceptadaPorId: ctx.userId, diferenciaAceptadaEn: new Date(), diferenciaAceptadaMotivo: texto, updatedAt: new Date(),
    }).where(and(eq(flitoComprobantes.id, id), isNull(flitoComprobantes.diferenciaAceptadaEn)));
  });
  log.info({ comprobanteId: id, por: ctx.userId }, 'Diferencia del comprobante aceptada');
}
