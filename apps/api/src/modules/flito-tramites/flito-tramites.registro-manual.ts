// Bug #15126 — Carga MANUAL de contingencia de SOAT o impuesto desde un trámite.
//
// Contrato: packages/shared-types/src/flito-registro-manual.ts (la UI decide por `codigo`, nunca por el texto).
// Endpoints (multipart, campo `archivo`): `POST /api/flito/tramites/:id/soat-manual` y `/:id/impuesto-manual`, con la
// función `tramites.soportes.registrar_manual` (una sola, sin motivo obligatorio).
//
// EXCEPCIÓN A RN-03 («única vía a Pagado»): el SOAT llega a `pagado` solo por factura (`pagarEnTx`) y el impuesto solo por
// documento (`conciliar`). Esta vía de contingencia sigue pasando por ESOS MISMOS embudos —descuenta la bolsa
// (`cobrarPagoSoat` / `cobrarPagoImpuesto`), deja historial y auditoría—, pero se salta el paso «solicitado»: el
// registro nace (o se toma, si estaba `pendiente`) y queda `pagado` con su comprobante en la misma transacción, sin
// pasar por la solicitud al gestor. Solo para trámites vigentes en Asignado, Entregado o Aprobado.
//
// Lectura del comprobante (OCR) BEST-EFFORT, sin compuerta de veredicto (decisión del humano): no exige confianza ni
// campos requeridos. Rechaza SOLO (a) si lo leído contradice la llave del trámite (placa / VIN) con confianza → 422
// `comprobante_otro_vehiculo` (un comprobante sin llave legible se acepta, SIN_LLAVE_DE_CRUCE), y (b) si no se leyó un
// valor total MAYOR QUE 0 → 422 `comprobante_sin_valor`: sin valor la bolsa no se descontaría (`descontarPagoDeItem`
// sale con `!(valor > 0)`), y la pantalla promete que sí. Un valor leído con confianza baja pero presente SÍ cuenta.
// Si el OCR no responde → 503 `ocr_no_disponible`. En todos los rechazos no se escribe NADA (ni storage ni base).
//
// Habeas Data: la respuesta no lleva columnas personales (por eso no corresponde `logPiiAccess`); la auditoría PROPIA de
// esta vía (la ruta y `registrarCambio`) y los mensajes de error no llevan VIN, placa, cédula ni nombre del archivo. Los
// embudos compartidos (`pagarEnTx`, `conciliar`) conservan su auditoría existente, que sí escribe VIN/póliza o placa
// (deuda preexistente de esos embudos, no de esta vía). La contraseña de un PDF cifrado solo se pasa a
// `abrirFacturaCifrada`: no se audita ni se loguea.
import { createHash, randomUUID } from 'crypto';
import multer from 'multer';
import { eq, sql } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { db } from '../../db/client.js';
import {
  clients, flitoImpuestos, flitoSoat, flitoSoportes, flitoTramites, organismosTransitoConfig, vehicles,
} from '../../db/schema.js';
import {
  CampoImpuesto, CampoSoat, CARGA_MASIVA_MAX_BYTES_ARCHIVO, CodigoErrorRegistroManual, EstadoImpuesto, EstadoSoat,
  flitoGestionaImpuesto, TipoSoporte, tramiteMuerto, type ExtraccionSoat, type ResultadoRegistroManual,
} from '@operaciones/shared-types';
import { multerUtf8 } from '../../shared/archivos/multer-utf8.js';
import { registrarCambio } from '../../shared/historial/estado-historial.js';
import { loggerFor } from '../../shared/logger.js';
import { extraerFacturaSoat, extraerReciboCaja, OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import { num } from '../flito-bolsas/flito-bolsas.libro.js';
import { modalidadVigente, umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import { soatActualDelVin } from '../flito-soat/flito-soat-actual.js';
import { TIPO_FACTURA_SOAT } from '../flito-soat/flito-soat-censo.js';
import { abrirFacturaCifrada, type ArchivoConClave } from '../flito-soat/flito-soat-factura-cifrada.js';
import { archivarFactura, docDe, facturaDuplicada, type DatosCarga } from '../flito-soat/flito-soat-factura-datos.js';
import { SoatError, auditEnTx } from '../flito-soat/flito-soat-vigente.js';
import { pagarEnTx } from '../flito-soat/flito-soat.service.js';
import { anioGravableEnCurso, impuestoBloqueantePorVehiculo } from '../flito-impuestos/impuesto-por-vehiculo.js';
import {
  archivar, conciliar, hashReciboYaCargado, insertarSoporte, remarcarConfiable, type Candidato,
} from '../flito-impuestos/flito-recibos.service.js';
import { CLAVE_CANDADO_ARRANQUE } from '../flito-sync/flito-sync.service.js';
import { tramiteEnAlcance } from './flito-tramites.alcance.js';
import { impuestoCtx, soatCtx, type TramitesCtx } from './flito-tramites.service.js';
import { admiteCargaSoportes } from './flito-tramites.soportes.js';

const log = loggerFor('flito-tramites-registro-manual');

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Error de negocio del registro manual: lleva `codigo` porque la pantalla decide por él. */
export class RegistroManualError extends Error {
  constructor(public status: number, public codigo: CodigoErrorRegistroManual, message: string) { super(message); }
}
const C = CodigoErrorRegistroManual;

// ── Entrada: multer + MIME real ───────────────────────────────────────────────────────────────────────────────────

const MIMES_PERMITIDOS: readonly string[] = ['application/pdf', 'image/jpeg', 'image/png'];
const MOTIVO_MULTER: Record<string, string> = {
  LIMIT_FILE_SIZE: 'El archivo supera el tamaño máximo permitido',
  LIMIT_FILE_COUNT: 'Solo se admite un archivo',
  LIMIT_UNEXPECTED_FILE: 'Solo se admite un archivo, en el campo "archivo"',
};
const uploadManual = multerUtf8({
  storage: multer.memoryStorage(),
  limits: { fileSize: CARGA_MASIVA_MAX_BYTES_ARCHIVO, files: 1 },
  // Sin este filtro el content-type que declara el cliente viajaría hasta `flito_soportes` (XSS almacenado con un .html).
  fileFilter: (_req, file, cb) => {
    if (MIMES_PERMITIDOS.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Tipo de archivo no permitido: solo PDF, JPEG o PNG'));
  },
});

/** multer con sus rechazos como 400 `archivo_invalido` (y no el 500 genérico), sin eco del nombre ni del MIME. */
export function recibirArchivoManual(req: Request, res: Response, next: (e?: unknown) => void): void {
  uploadManual.single('archivo')(req, res, (err: unknown) => {
    if (err) {
      const motivo = err instanceof multer.MulterError ? MOTIVO_MULTER[err.code] : 'Tipo de archivo no permitido: solo PDF, JPEG o PNG';
      res.status(400).json({ error: motivo ?? 'Archivo inválido', codigo: C.ARCHIVO_INVALIDO });
      return;
    }
    next();
  });
}

/** MIME REAL por firma de bytes (el `mimetype` del cliente no es de fiar). `null` = no es PDF, JPEG ni PNG. */
export function tipoRealDe(b: Buffer): 'application/pdf' | 'image/jpeg' | 'image/png' | null {
  if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

export interface ArchivoManual extends ArchivoConClave { fieldname?: string }

function archivoVerificado(a: ArchivoManual): ArchivoManual {
  const real = a.buffer?.length ? tipoRealDe(a.buffer) : null;
  if (!real) throw new RegistroManualError(400, C.ARCHIVO_INVALIDO, 'El archivo está vacío o no es un PDF, JPEG o PNG válido');
  return { ...a, mimetype: real };
}

/** Responde un error del registro manual con su `codigo`. Devuelve `false` si no es de este flujo (lo maneja el llamador). */
export function responderErrorRegistroManual(res: Response, e: unknown): boolean {
  if (e instanceof RegistroManualError) { res.status(e.status).json({ error: e.message, codigo: e.codigo }); return true; }
  // PDF cifrado sin clave / clave incorrecta / qpdf caído: `SoatError` con su propio `codigo` (misma copia que /soat/:id/factura).
  if (e instanceof SoatError) {
    res.status(e.status).json({ error: e.message, codigo: e.codigo ?? C.ARCHIVO_INVALIDO });
    return true;
  }
  if (e instanceof OcrNoDisponibleError) {
    res.status(503).json({ error: 'No se pudo leer el comprobante en este momento. No se guardó nada; intenta de nuevo.', codigo: C.OCR_NO_DISPONIBLE });
    return true;
  }
  return false;
}

// ── Trámite y elegibilidad ────────────────────────────────────────────────────────────────────────────────────────

interface TramiteManual {
  id: string; idFlit: string; vehiculoId: number; vin: string; placa: string | null;
  companiaId: number; carpeta: string | null; organismoCodigo: string; soatId: string | null;
  soatAutogestionable: boolean; impuestosAutogestionable: boolean;
  diferenciaActiva: boolean; tolerancia: string;
}

/** Lee el trámite en su alcance y comprueba estado y emparejamiento. Ningún mensaje lleva placa, VIN ni archivo. */
async function tramiteElegible(id: string, ctx: TramitesCtx): Promise<TramiteManual> {
  if (!await tramiteEnAlcance(id, ctx.alcance)) throw new RegistroManualError(404, C.NO_ENCONTRADO, 'El trámite no existe');
  const [t] = await db.select({
    id: flitoTramites.id, idFlit: flitoTramites.idFlit, estado: flitoTramites.estado, flitEstado: flitoTramites.flitEstado,
    vehiculoId: flitoTramites.vehiculoId, vin: vehicles.vin, placa: vehicles.plate,
    companiaId: flitoTramites.companiaId, carpeta: clients.flitoCarpetaStorage, organismoCodigo: flitoTramites.organismoCodigo,
    organismoEmparejado: organismosTransitoConfig.codigo, soatId: flitoTramites.soatId,
    soatAutogestionable: clients.soatAutogestionable, impuestosAutogestionable: clients.impuestosAutogestionable,
    diferenciaActiva: organismosTransitoConfig.flitoDiferenciaValorActiva, tolerancia: clients.flitoToleranciaValorImpuesto,
  }).from(flitoTramites)
    .leftJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .leftJoin(organismosTransitoConfig, eq(organismosTransitoConfig.codigo, flitoTramites.organismoCodigo))
    .where(eq(flitoTramites.id, id)).limit(1);
  if (!t) throw new RegistroManualError(404, C.NO_ENCONTRADO, 'El trámite no existe');
  if (tramiteMuerto(t.estado) || !admiteCargaSoportes(t.flitEstado)) {
    throw new RegistroManualError(409, C.ESTADO_NO_PERMITIDO, 'El trámite no admite el registro manual en su estado actual');
  }
  if (t.companiaId === null || !t.organismoCodigo || !t.organismoEmparejado || !t.vin || t.vehiculoId === null) {
    throw new RegistroManualError(409, C.NO_EMPAREJADO, 'El trámite no tiene empresa o su secretaría no está emparejada');
  }
  return {
    id: t.id, idFlit: t.idFlit, vehiculoId: t.vehiculoId, vin: t.vin, placa: t.placa, companiaId: t.companiaId,
    carpeta: t.carpeta, organismoCodigo: t.organismoCodigo, soatId: t.soatId,
    soatAutogestionable: !!t.soatAutogestionable, impuestosAutogestionable: !!t.impuestosAutogestionable,
    diferenciaActiva: !!t.diferenciaActiva, tolerancia: t.tolerancia ?? '0',
  };
}

const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const llave = (v: string | null | undefined): string => (v ?? '').toUpperCase().replace(/[\s-]/g, '');
const lecturaFirme = (c: { valor: string | null; confianza: number } | undefined, umbral: number): c is { valor: string; confianza: number } =>
  !!c?.valor && c.confianza >= umbral;

/**
 * ¿La lectura trae un valor total MAYOR QUE 0? Misma regla que el cobro de la bolsa: `descontarPagoDeItem` hace
 * `num(valor) > 0` sobre `extraccion[VALOR_TOTAL].valor` (SOAT: `pagarEnTx`; impuesto: `conciliar`, que solo normaliza
 * '' a null). La confianza no cuenta: un valor presente de confianza baja sirve (best-effort).
 */
export function leyoValorPositivo(valor: string | null | undefined): boolean {
  return num(valor == null || valor === '' ? null : valor) > 0;
}

function exigirValor(valor: string | null | undefined): void {
  if (!leyoValorPositivo(valor)) {
    throw new RegistroManualError(422, C.COMPROBANTE_SIN_VALOR, 'No pudimos leer el valor del comprobante. No se guardó nada; adjunta un archivo más legible.');
  }
}

/** El candado del arranque (compartido): el retiro por conjuntos lo toma exclusivo, así que no corre a mitad de esta tx. */
async function candadoCompartido(tx: Tx): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtext(${CLAVE_CANDADO_ARRANQUE}))`);
}

/**
 * ¿La lectura del SOAT CONTRADICE la llave? Hay placa o VIN leídos con confianza, y ninguno de los leídos cruza con el
 * trámite. Sin llave legible (o solo dudosa) NO contradice: se acepta (SIN_LLAVE_DE_CRUCE).
 */
export function soatContradiceLlave(e: ExtraccionSoat, esperado: { vin: string; placa: string | null }, umbral: number): boolean {
  const placa = e[CampoSoat.PLACA];
  const vin = e[CampoSoat.VIN];
  const placaCruza = !!placa?.valor && llave(placa.valor) === llave(esperado.placa);
  const vinCruza = !!vin?.valor && llave(vin.valor) === llave(esperado.vin);
  if (placaCruza || vinCruza) return false;
  return lecturaFirme(placa, umbral) || lecturaFirme(vin, umbral);
}

// ── SOAT ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Registra un SOAT ya pagado desde el trámite. Orden (cada paso corta; hasta el OCR inclusive no se escribe nada):
 * 400 archivo → 404 → 409 estado / emparejado / autogestionado / ya_registrado → PDF cifrado → 409 duplicado → 503 OCR
 * → 422 otro vehículo → 422 sin valor → archivar → UNA tx (tomar o crear el SOAT, soporte, `pagarEnTx` que descuenta la bolsa).
 */
export async function registrarSoatManual(tramiteId: string, archivoCrudo: ArchivoManual, ctx: TramitesCtx): Promise<ResultadoRegistroManual> {
  const archivo = archivoVerificado(archivoCrudo);
  const t = await tramiteElegible(tramiteId, ctx);
  if (t.soatAutogestionable) throw new RegistroManualError(409, C.AUTOGESTIONADO, 'La compañía gestiona su SOAT: no se registra desde FLITO');
  const actual = await soatActualDelVin(db, t.vin); // RN-01: un SOAT por VIN
  if (actual && actual.estado !== EstadoSoat.PENDIENTE) {
    throw new RegistroManualError(409, C.YA_REGISTRADO, 'Este vehículo ya tiene un SOAT registrado');
  }

  const abierto = await abrirFacturaCifrada(archivo); // nunca se guarda el cifrado
  const hash = sha256(abierto.buffer);
  if (await facturaDuplicada(hash)) throw new RegistroManualError(409, C.DUPLICADO, 'Ese comprobante ya está registrado: el archivo es idéntico a uno cargado antes');

  const umbral = umbralPara(null);
  const extraccion = await extraerFacturaSoat(docDe(abierto, umbral)); // OcrNoDisponibleError → 503 (nada escrito)
  if (soatContradiceLlave(extraccion, { vin: t.vin, placa: t.placa }, umbral)) {
    throw new RegistroManualError(422, C.COMPROBANTE_OTRO_VEHICULO, 'El comprobante no corresponde al vehículo de este trámite. No se guardó nada.');
  }
  exigirValor(extraccion[CampoSoat.VALOR_TOTAL]?.valor); // antes de archivar: no se escribe nada

  const soatId = actual?.id ?? randomUUID();
  const datos: DatosCarga = { soatId, vin: t.vin, placa: t.placa, estado: EstadoSoat.PENDIENTE, companiaId: t.companiaId, carpeta: t.carpeta, umbralOcr: null };
  const storageKey = await archivarFactura(datos, abierto); // antes de tocar la BD (como la carga normal)

  const soporteId = await db.transaction(async (tx) => {
    await candadoCompartido(tx);
    const vigente = await soatActualDelVin(tx, t.vin);
    if (actual) {
      // Se toma el pendiente: se bloquea y se revalida (otra petición pudo pagarlo o descartarlo entre medias).
      const [fila] = await tx.select({ estado: flitoSoat.estado }).from(flitoSoat).where(eq(flitoSoat.id, soatId)).for('update');
      if (!fila || fila.estado !== EstadoSoat.PENDIENTE || vigente?.id !== soatId) {
        throw new RegistroManualError(409, C.YA_REGISTRADO, 'Este vehículo ya tiene un SOAT registrado');
      }
    } else {
      if (vigente) throw new RegistroManualError(409, C.YA_REGISTRADO, 'Este vehículo ya tiene un SOAT registrado');
      await tx.insert(flitoSoat).values({
        id: soatId, vin: t.vin, vehiculoId: t.vehiculoId, estado: EstadoSoat.PENDIENTE, companiaId: t.companiaId,
        organismoCodigo: t.organismoCodigo, proveedorSoatId: null, proveedorSobrescrito: false, tramiteOrigenId: t.id,
      });
      await registrarCambio(tx, {
        concepto: 'soat', registroId: soatId, estadoAnterior: null, estadoNuevo: EstadoSoat.PENDIENTE,
        motivo: 'Alta por registro manual de contingencia.', usuarioId: ctx.userId, usuarioEmail: ctx.username,
      });
    }
    if (t.soatId !== soatId) {
      await tx.update(flitoTramites).set({ soatId, updatedAt: new Date() }).where(eq(flitoTramites.id, t.id));
    }
    const [soporte] = await tx.insert(flitoSoportes).values({
      tipo: TIPO_FACTURA_SOAT, nombreArchivo: abierto.originalname, contentType: abierto.mimetype, storageKey, hash,
      tamanoBytes: abierto.size, soatId, subidoPorId: ctx.userId, subidoPorNombre: ctx.username,
    }).returning({ id: flitoSoportes.id });
    // La ÚNICA escritura de `pagado` del SOAT (RN-03): descuenta la bolsa, historial y auditoría. Sin veredicto OCR.
    await pagarEnTx(tx, soatId, t.vin, EstadoSoat.PENDIENTE, extraccion, soatCtx(ctx), soporte.id);
    await auditEnTx(tx, soatCtx(ctx), soatId, `Registro manual de contingencia (sin solicitud previa). Soporte ${soporte.id}. Trámite ${t.idFlit}.`);
    return soporte.id;
  });
  log.info({ tramiteId: t.id, soatId, soporteId }, 'SOAT registrado manualmente (contingencia)');
  return { concepto: 'soat', tramiteId: t.id, registroId: soatId, estado: 'pagado', soporteId };
}

// ── Impuesto ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Registra un impuesto ya pagado desde el trámite (1:1 con el trámite). Mismo orden que el SOAT; el pago pasa por
 * `conciliar` (descuenta la bolsa con `cobrarPagoImpuesto`) SIN exigir `liquidado_en`.
 *
 * Riesgo declarado: `candidatoPorImpuestoId` lee con `db` y no con `tx`, así que aquí el `Candidato` se arma en memoria
 * (el impuesto puede nacer dentro de esta misma tx) con los datos que ya leyó `tramiteElegible`.
 */
export async function registrarImpuestoManual(tramiteId: string, archivoCrudo: ArchivoManual, ctx: TramitesCtx): Promise<ResultadoRegistroManual> {
  const archivo = archivoVerificado(archivoCrudo);
  const t = await tramiteElegible(tramiteId, ctx);
  const modalidad = await modalidadVigente(t.organismoCodigo);
  if (!flitoGestionaImpuesto(t.impuestosAutogestionable, modalidad)) {
    throw new RegistroManualError(409, C.AUTOGESTIONADO, 'El impuesto de este trámite se autogestiona: no se registra desde FLITO');
  }
  const [existente] = await db.select().from(flitoImpuestos).where(eq(flitoImpuestos.tramiteId, t.id)).limit(1);
  if (existente && existente.estado !== EstadoImpuesto.PENDIENTE) {
    throw new RegistroManualError(409, C.YA_REGISTRADO, 'Este trámite ya tiene su impuesto registrado');
  }
  const anio = anioGravableEnCurso();
  if (!existente && await impuestoBloqueantePorVehiculo(db, t.vehiculoId, anio, t.id)) {
    throw new RegistroManualError(409, C.IMPUESTO_VEHICULO_ANIO, 'Otro trámite de este vehículo ya tiene el impuesto del año');
  }

  const hash = sha256(archivo.buffer);
  if (await hashReciboYaCargado(hash)) throw new RegistroManualError(409, C.DUPLICADO, 'Ese comprobante ya está registrado: el archivo es idéntico a uno cargado antes');

  const umbral = umbralPara(null);
  const extraido = await extraerReciboCaja({ nombreArchivo: archivo.originalname, contentType: archivo.mimetype, contenido: archivo.buffer, umbral });
  const extraccion = remarcarConfiable(extraido, umbral);
  const placaLeida = extraccion[CampoImpuesto.PLACA];
  if (placaLeida?.confiable && placaLeida.valor && t.placa && llave(placaLeida.valor) !== llave(t.placa)) {
    throw new RegistroManualError(422, C.COMPROBANTE_OTRO_VEHICULO, 'El comprobante no corresponde al vehículo de este trámite. No se guardó nada.');
  }
  exigirValor(extraccion[CampoImpuesto.VALOR_TOTAL]?.valor); // antes de archivar: no se escribe nada

  const impuestoId = existente?.id ?? randomUUID();
  const cand: Candidato = {
    impuestoId, estado: EstadoImpuesto.PENDIENTE, organismoCodigo: t.organismoCodigo, tramiteIdFlit: t.idFlit, tramiteId: t.id,
    placa: t.placa, companiaId: t.companiaId, carpeta: t.carpeta, valorLiquidado: existente?.valorLiquidado ?? null,
    diferenciaActiva: t.diferenciaActiva, tolerancia: t.tolerancia, liquidadoEn: existente?.liquidadoEn ?? null,
  };
  const guardado = await archivar(cand, archivo); // antes de la tx: un fallo de storage no deja nada en base
  const ictx = impuestoCtx(ctx);

  const soporteId = await db.transaction(async (tx) => {
    await candadoCompartido(tx);
    if (existente) {
      const [fila] = await tx.select({ estado: flitoImpuestos.estado }).from(flitoImpuestos).where(eq(flitoImpuestos.id, impuestoId)).for('update');
      if (!fila || fila.estado !== EstadoImpuesto.PENDIENTE) throw new RegistroManualError(409, C.YA_REGISTRADO, 'Este trámite ya tiene su impuesto registrado');
    } else {
      const [otro] = await tx.select({ id: flitoImpuestos.id }).from(flitoImpuestos).where(eq(flitoImpuestos.tramiteId, t.id)).limit(1);
      if (otro) throw new RegistroManualError(409, C.YA_REGISTRADO, 'Este trámite ya tiene su impuesto registrado');
      if (await impuestoBloqueantePorVehiculo(tx, t.vehiculoId, anio, t.id)) {
        throw new RegistroManualError(409, C.IMPUESTO_VEHICULO_ANIO, 'Otro trámite de este vehículo ya tiene el impuesto del año');
      }
      await tx.insert(flitoImpuestos).values({
        id: impuestoId, tramiteId: t.id, estado: EstadoImpuesto.PENDIENTE, organismoCodigo: t.organismoCodigo,
        companiaId: t.companiaId, modalidadAplicada: modalidad,
      });
      await registrarCambio(tx, {
        concepto: 'impuesto', registroId: impuestoId, estadoAnterior: null, estadoNuevo: EstadoImpuesto.PENDIENTE,
        motivo: 'Alta por registro manual de contingencia.', usuarioId: ctx.userId, usuarioEmail: ctx.username,
      });
    }
    const id = await insertarSoporte(tx, impuestoId, archivo, TipoSoporte.RECIBO_CAJA_IMPUESTO, ictx, guardado, hash);
    // La ÚNICA escritura de `pagado` del impuesto (RN-03): descuenta la bolsa, historial y auditoría. Sin exigir liquidación.
    await conciliar(tx, cand, extraccion, id, ictx, new Date());
    return id;
  });
  log.info({ tramiteId: t.id, impuestoId, soporteId }, 'Impuesto registrado manualmente (contingencia)');
  return { concepto: 'impuesto', tramiteId: t.id, registroId: impuestoId, estado: 'pagado', soporteId };
}