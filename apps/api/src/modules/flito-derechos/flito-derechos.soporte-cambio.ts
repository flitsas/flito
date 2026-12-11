// Épica #14783 (ADR-0052) — adaptador del núcleo de cambio de soportes para el recibo del derecho de tránsito
// (`derecho_tramite`). Diseño: docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«Eliminar con cambio de
// estado» (filas del derecho, D3) y §«Archivos por bloque» (B4). Se registra al cargarse (lo importa el router del núcleo).
//
// Reemplazar (RN-R4 generalizada): solo cambia el documento; `valor`, `fecha_pago`, `radicado` y la bolsa no se tocan.
// Mismas validaciones que la carga: hash entre VIGENTES, OCR con el umbral y la pista del organismo, página sin
// contenido → `ilegible`, placa leída con confianza ≥ umbral y distinta de la del trámite → `placa_no_coincide`. El
// archivo se sube con el nombre compuesto (`subirDerecho`) FUERA de la tx; el INSERT va en la tx y
// `flito_derechos_tramite.soporte_id` pasa al nuevo si apuntaba al reemplazado.
// Eliminar: el ÚNICO comprobante vigente de un derecho registrado no se elimina (409 `derecho_registrado`, lo decide el
// núcleo con `evaluarSoportes`: solo Reemplazar). Con OTRO vigente (duplicado, D3) se retira y, si `soporte_id` apuntaba
// al retirado, pasa al que queda en la misma tx. El derecho no cobra ni devuelve bolsa aquí (`registrar` ya cobró).
import { createHash } from 'crypto';
import { and, eq } from 'drizzle-orm';
import { CampoDerechoTramite, CodigoErrorCambioSoporte } from '@operaciones/shared-types';
import { clients, flitoDerechosTramite, flitoSoportes, flitoTramites, vehicles } from '../../db/schema.js';
import { extraerDerechoTramite, OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import {
  CambioSoporteError, registrarAdaptador,
  type AdaptadorSoporte, type ArchivoCambio, type ResultadoPreparar, type SoporteNuevo, type Tx,
} from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';
import { db } from '../../db/client.js';
import {
  duplicadoPorHash, esPaginaSinContenido, normalizarTexto, parametrosOrganismo, subirDerecho, TIPO_SOPORTE_DERECHO,
  type CandidatoTramite,
} from './flito-derechos.service.js';

/** El trámite del derecho con lo que piden la carpeta y el nombre compuesto del archivo (`subirDerecho`). */
async function candidatoDeDerecho(derechoId: string): Promise<CandidatoTramite | null> {
  const [c] = await db.select({
    tramiteId: flitoTramites.id, idFlit: flitoTramites.idFlit, tipoTramite: flitoTramites.tipoTramite,
    organismoCodigo: flitoTramites.organismoCodigo, companiaId: flitoTramites.companiaId, carpeta: clients.flitoCarpetaStorage,
    placa: vehicles.plate, ciudad: flitoTramites.ciudad, companiaNombre: clients.name,
  }).from(flitoDerechosTramite)
    .innerJoin(flitoTramites, eq(flitoTramites.id, flitoDerechosTramite.tramiteId))
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .where(eq(flitoDerechosTramite.id, derechoId)).limit(1);
  return c ? { ...c, idFlit: c.idFlit ?? '', yaTieneDerecho: true } : null;
}

/** Reemplazar, fuera de la tx: dedup entre vigentes → OCR y validación → archivo en storage. */
async function preparar(derechoId: string, archivo: ArchivoCambio): Promise<ResultadoPreparar> {
  const cand = await candidatoDeDerecho(derechoId);
  if (!cand) throw new CambioSoporteError(404, CodigoErrorCambioSoporte.NO_ENCONTRADO, 'El derecho no existe');
  const hash = createHash('sha256').update(archivo.buffer).digest('hex');
  if (await duplicadoPorHash(hash)) return { ok: false, codigo: 'duplicado', detalle: 'Ese recibo ya está cargado (mismo archivo)' };
  const { umbral, promptHint } = await parametrosOrganismo(cand.organismoCodigo);
  let extraccion;
  try {
    extraccion = await extraerDerechoTramite(
      { nombreArchivo: archivo.originalname, contentType: archivo.mimetype, contenido: archivo.buffer, umbral }, promptHint);
  } catch (e) {
    if (e instanceof OcrNoDisponibleError) throw new CambioSoporteError(503, CodigoErrorCambioSoporte.OCR_NO_DISPONIBLE, e.message);
    throw e;
  }
  if (esPaginaSinContenido(extraccion)) return { ok: false, codigo: 'ilegible', detalle: 'No se pudo leer el recibo del derecho' };
  const placa = extraccion[CampoDerechoTramite.PLACA];
  if (placa?.valor && placa.confianza >= umbral && normalizarTexto(placa.valor) !== normalizarTexto(cand.placa)) {
    return { ok: false, codigo: 'placa_no_coincide', detalle: 'La placa del recibo no es la del trámite' };
  }
  const { storageKey, nombre } = await subirDerecho(cand, archivo, extraccion);
  return { ok: true, preparado: { nombreArchivo: nombre, contentType: archivo.mimetype, storageKey, hash, datos: { tamano: archivo.size } } };
}

/** `soporte_id` del derecho pasa de `desde` a `hacia` solo si apuntaba a `desde` (D3: un duplicado no lo mueve). */
async function moverSoporteDelDerecho(tx: Tx, derechoId: string, desde: string, hacia: string): Promise<void> {
  await tx.update(flitoDerechosTramite).set({ soporteId: hacia, updatedAt: new Date() })
    .where(and(eq(flitoDerechosTramite.id, derechoId), eq(flitoDerechosTramite.soporteId, desde)));
}

export const adaptadorDerecho: AdaptadorSoporte = {
  tipos: ['derecho_tramite'], // = TIPO_SOPORTE_DERECHO
  preparar: (e) => preparar(e.registro.id, e.archivo),
  async aplicar(tx, e) {
    const [s] = await tx.insert(flitoSoportes).values({
      tipo: TIPO_SOPORTE_DERECHO, nombreArchivo: e.preparado.nombreArchivo, contentType: e.preparado.contentType,
      storageKey: e.preparado.storageKey, hash: e.preparado.hash, tamanoBytes: (e.preparado.datos as { tamano: number }).tamano,
      derechoId: e.registro.id, subidoPorId: e.actor.userId, subidoPorNombre: e.actor.username,
    }).returning({
      id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo, storageKey: flitoSoportes.storageKey,
      subidoEn: flitoSoportes.subidoEn,
    });
    await moverSoporteDelDerecho(tx, e.registro.id, e.anterior.id, s!.id);
    return { nuevo: s! satisfies SoporteNuevo };
  },
  async alRetirar(tx, e) {
    if (e.quedaVigente) await moverSoporteDelDerecho(tx, e.registro.id, e.anterior.id, e.quedaVigente.id);
  },
};

registrarAdaptador(adaptadorDerecho);
