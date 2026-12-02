// Épica #14783 (ADR-0052) — adaptador del núcleo de cambio de soportes para la factura del SOAT (`factura_soat`).
// Diseño: docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«Eliminar con cambio de estado», §«SOAT con
// contraseña (decisión 3)» y §«Devolución a la bolsa (R5)». Se registra al cargarse (lo importa el router del núcleo).
//
// Reemplazar (RN-R4 generalizada): solo cambia el documento; `valor_pagado`, `pagado_en`, la póliza y las vigencias no
// se tocan, y la bolsa tampoco (14815 no tiene equivalente de RN-R5 en el SOAT). Mismas validaciones que la carga
// individual: PDF cifrado abierto ANTES del dedup (el hash es del PDF abierto; el cifrado nunca se archiva), hash entre
// VIGENTES, OCR y llave de cruce (`LLAVE_NO_CRUZA` → `placa_no_coincide`; `SIN_LLAVE_DE_CRUCE` → `ilegible`).
//   · `contrasena` (PII): solo la usa `abrirFacturaCifrada`; nunca va a logs, audit, historial, evidencia ni al mensaje
//     de error. El modo «nombre del archivo como contraseña» NO se soporta (`usarNombreComoClave = false`).
// Eliminar: la factura que sostiene un `pagado` (sin otra vigente) → el SOAT vuelve a `solicitado` con la devolución a
// la bolsa de 14815 (vía `reversarEnTx`); si el vehículo ya tiene otro SOAT abierto → 409 `soat_otro_abierto` antes de
// escribir. Con otra factura vigente (`queda_otro_vigente`) solo se retira.
// Bolsa (R5): `antesDeBloquearPadre` bloquea las bolsas del ítem SOAT (compañía y tránsito; sin trámite, RN-P4) y lanza
// `PeriodoCerradoError` (409 `periodo_cerrado`) ANTES de la primera escritura cuando Eliminar devuelve a `solicitado`.
import { createHash } from 'crypto';
import { eq } from 'drizzle-orm';
import { CodigoErrorCambioSoporte, ConceptoCosto, EstadoSoat, MotivoRevision, TipoSoporte } from '@operaciones/shared-types';
import { flitoSoat, flitoSoportes } from '../../db/schema.js';
import type { Lector } from '../../shared/soportes/soportes-cambiabilidad.js';
import { descuentoVivoDeItem, exigirDescuentoDeItemReversible, itemDeRegistro } from '../flito-bolsas/flito-bolsas.descuento-pago.js';
import { extraerFacturaSoat, OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import { umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import {
  CambioSoporteError, registrarAdaptador,
  type AdaptadorSoporte, type ArchivoCambio, type ResultadoPreparar, type SoporteNuevo,
} from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';
import { hayOtroAbiertoAlReabrir } from './flito-soat-actual.js';
import { TIPO_FACTURA_SOAT } from './flito-soat-censo.js';
import { abrirFacturaCifrada } from './flito-soat-factura-cifrada.js';
import { archivarFactura, datosCargaPorId, docDe, facturaDuplicada } from './flito-soat-factura-datos.js';
import { evaluarExtraccionSoat, SoatError, type ArchivoSubido } from './flito-soat.service.js';
import { devolverSoatASolicitadoEnTx } from './flito-soat.soporte-retiro.js';

/** Los `codigo` de `abrirFacturaCifrada` (Bug #14569) en el vocabulario del núcleo. El mensaje nunca lleva la clave. */
async function abrir(archivo: ArchivoCambio, contrasena: string | undefined): Promise<ArchivoSubido | 'archivo_protegido' | 'contrasena_incorrecta'> {
  try {
    return await abrirFacturaCifrada({ ...archivo, contrasena, usarNombreComoClave: false });
  } catch (e) {
    if (!(e instanceof SoatError)) throw e;
    if (e.codigo === 'PDF_CIFRADO') return 'archivo_protegido';
    if (e.codigo === 'PDF_CONTRASENA_INCORRECTA') return 'contrasena_incorrecta';
    if (e.codigo === 'PDF_CIFRADO_NO_DISPONIBLE') throw new CambioSoporteError(503, CodigoErrorCambioSoporte.OCR_NO_DISPONIBLE, e.message);
    throw e;
  }
}

/** Reemplazar, fuera de la tx: abrir (clave) → dedup entre vigentes → OCR y llave → archivo en storage. */
async function preparar(soatId: string, archivo: ArchivoCambio, contrasena: string | undefined): Promise<ResultadoPreparar> {
  const datos = await datosCargaPorId(soatId);
  if (!datos) throw new CambioSoporteError(404, CodigoErrorCambioSoporte.NO_ENCONTRADO, 'El SOAT no existe');
  const abierto = await abrir(archivo, contrasena);
  if (typeof abierto === 'string') {
    return { ok: false, codigo: abierto, detalle: abierto === 'archivo_protegido' ? 'El PDF está protegido con contraseña' : 'La contraseña no abre este PDF' };
  }
  const hash = createHash('sha256').update(abierto.buffer).digest('hex');
  if (await facturaDuplicada(hash)) return { ok: false, codigo: 'duplicado', detalle: 'Esta factura ya está cargada (mismo archivo)' };
  const umbral = umbralPara(datos.umbralOcr);
  let extraccion;
  try {
    extraccion = await extraerFacturaSoat(docDe(abierto, umbral));
  } catch (e) {
    if (e instanceof OcrNoDisponibleError) throw new CambioSoporteError(503, CodigoErrorCambioSoporte.OCR_NO_DISPONIBLE, e.message);
    throw e;
  }
  const v = evaluarExtraccionSoat(extraccion, { vin: datos.vin, placa: datos.placa }, umbral);
  if (v.motivo === MotivoRevision.SIN_LLAVE_DE_CRUCE) return { ok: false, codigo: 'ilegible', detalle: v.detalle };
  if (v.motivo === MotivoRevision.LLAVE_NO_CRUZA) return { ok: false, codigo: 'placa_no_coincide', detalle: v.detalle };
  const storageKey = await archivarFactura(datos, abierto);
  return { ok: true, preparado: { nombreArchivo: abierto.originalname, contentType: abierto.mimetype, storageKey, hash, datos: { tamano: abierto.size } } };
}

/** Lo que el panel promete devolver a la bolsa al Eliminar (el mismo predicado que `revertirDescuentoDeItem`). */
async function devolucionBolsa(lector: Lector, soatId: string): Promise<{ valor: number } | null> {
  const item = await itemDeRegistro(lector, { tipo: 'soat', id: soatId });
  const valor = item ? await descuentoVivoDeItem(lector, item) : null;
  return valor === null ? null : { valor };
}

export const adaptadorFacturaSoat: AdaptadorSoporte = {
  tipos: [TipoSoporte.FACTURA_SOAT],
  preparar: (e) => preparar(e.registro.id, e.archivo, e.contrasena),
  async aplicar(tx, e) {
    const [s] = await tx.insert(flitoSoportes).values({
      tipo: TIPO_FACTURA_SOAT, nombreArchivo: e.preparado.nombreArchivo, contentType: e.preparado.contentType,
      storageKey: e.preparado.storageKey, hash: e.preparado.hash, tamanoBytes: (e.preparado.datos as { tamano: number }).tamano,
      soatId: e.registro.id, subidoPorId: e.actor.userId, subidoPorNombre: e.actor.username,
    }).returning({
      id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo, storageKey: flitoSoportes.storageKey,
      subidoEn: flitoSoportes.subidoEn,
    });
    return { nuevo: s! satisfies SoporteNuevo };
  },
  async antesDeEscribir(tx, e) {
    if (e.accion !== 'eliminar' || e.efecto !== 'vuelve_a_solicitado') return;
    if (await hayOtroAbiertoAlReabrir(tx, e.registro.id, EstadoSoat.SOLICITADO)) {
      throw new CambioSoporteError(409, CodigoErrorCambioSoporte.SOAT_OTRO_ABIERTO,
        'El vehículo ya tiene otro SOAT abierto: este no puede volver a «Solicitado»');
    }
  },
  async alRetirar(tx, e) {
    if (e.efecto !== 'vuelve_a_solicitado') return;
    const [soat] = await tx.select({ id: flitoSoat.id, estado: flitoSoat.estado }).from(flitoSoat).where(eq(flitoSoat.id, e.registro.id)).limit(1);
    await devolverSoatASolicitadoEnTx(tx, soat!, e.motivoTexto, e.actor);
  },
  async antesDeBloquearPadre(tx, registro, efecto, accion) {
    if (accion !== 'eliminar' || efecto !== 'vuelve_a_solicitado') return; // Reemplazar la factura no mueve dinero
    await exigirDescuentoDeItemReversible(tx, { concepto: ConceptoCosto.SOAT, registroId: registro.id, tramiteId: null });
  },
  devolucionBolsa: (lector, registro) => devolucionBolsa(lector, registro.id),
};

registrarAdaptador(adaptadorFacturaSoat);
