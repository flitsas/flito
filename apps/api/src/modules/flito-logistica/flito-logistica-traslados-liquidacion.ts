// FLITO — líneas de traslado que cobran en la liquidación (HU #14118, Feature #14092).
//
// Hermana de `viajesDe`: la liquidación la llama con `db` en la previsualización y con el `tx`
// de `liquidar` DESPUÉS de `bloquearTramite`. No toma otro `FOR UPDATE`: el del trámite ya
// serializa contra la entrega. No llama `precioTrasladoDe` ni `tarifaDe`: el precio es el
// congelado en la línea.
//
// Cobra solo si las cuatro se cumplen (y la LT es de ESTE trámite):
//   - la LÍNEA está `entregado` (una entrega parcial no mete a las otras);
//   - `concepto_precio` está en `CONCEPTOS_LINEA_LIQUIDABLES` (shared-types; la MISMA lista que la Σ de
//     Finanzas, `SUMA_TRASLADOS_QUE_COBRAN`): `logistica_cliente`, `logistica_flit`, `logistica_flit_cliente`
//     y `costo_externo` (Épica #15021), y `sin_cobro` con 0: como el $0 de FLIT → cliente de HU #14122,
//     cuenta como línea y suma 0 (el trámite no vuelve a la tarifa base del legado);
//   - `precio` no es null (0 sí cuenta y suma 0);
//   - el traslado tiene `legado = false`.
// `concepto_precio = 'legado'`, `legado = true`, `registrado`, `en_ruta`, `devuelto` y `anulado`
// no suman y no se recalculan. `incluido` no entra: su trámite ya cobra en la línea a la que apunta
// (`cobra_en_linea_id`), y si esa sale, el ciclo le traslada el cobro (§3.10). `sin_tarifa` no entra
// (no hay precio) y deja un aviso en el log: es un subcobro que Financiera debe cargar. Sin
// `tramite_id` en el documento, no entra. Una línea de otro trámite del mismo traslado tampoco.
// Dos líneas entregadas del mismo documento (flit y cliente) entran las dos.
//
// NQ5: un viaje entregado después de liquidar no abre otra fila ni es cargo de la compañía.
// Entra al volver a liquidar ESE trámite (reverso no facturado): el sello nuevo recalcula
// tarifa + adicionales vivos + todas las líneas que cobran ahora.
//
// Épica #15021, N2 (G10, P10): cada línea lleva además el origen, el medio, la transportadora y la guía de su
// tramo, la fecha de registro, el tipo de documento y `cobraEnLineaId` (sin PII: ni placa ni nombres). Entran al
// sello nuevo; un sello anterior no los trae y se lee igual (R1). `lineasVisiblesDe` es la lectura del desglose
// `vigente` de Finanzas: las mismas entregadas, más las `incluido` y `sin_tarifa`, que NO cobran.

import { asc, eq, sql } from 'drizzle-orm';
import {
  RE_CLAVE_DOCUMENTO, esConceptoLineaLiquidable, esMedioTramo, type ConceptoLineaVisible, type LineaTrasladoLogistica,
} from '@operaciones/shared-types';
import {
  flitoLogisticaDocumentos, flitoLogisticaDocumentosCatalogo, flitoLogisticaTrasladoLts, flitoLogisticaTraslados,
} from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import type { Ejecutor } from '../finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js';

const log = loggerFor('flito-logistica-liquidacion');

const L = flitoLogisticaTrasladoLts;
const D = flitoLogisticaDocumentos;
const T = flitoLogisticaTraslados;

/** Fila cruda del join. `precio` llega como texto (`numeric`) desde Postgres. */
interface FilaTraslado {
  id: string;
  documentoId: string;
  trasladoId: string;
  destino: string;
  estado: string;
  conceptoPrecio: string | null;
  precio: string | number | null;
  tarifaVigenciaId: string | null;
  createdAt: Date | string;
  tramiteId: string | null;
  legado: boolean;
  // N2 (P10): opcionales en la fila porque un doble de prueba anterior no los trae.
  origen?: string | null;
  medio?: string | null;
  transportadora?: string | null;
  guia?: string | null;
  registradoEn?: Date | string | null;
  tipoDocumento?: string | null;
  /** Épica #15055 (ADR-0063): nombre del catálogo de la clave `tipoDocumento`. */
  nombreDocumento?: string | null;
  cobraEnLineaId?: string | null;
}

function marca(v: Date | string): number {
  const t = v instanceof Date ? v.getTime() : new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** null si no hay precio congelado. 0 es un precio y se conserva. */
function precioNumero(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function cobra(f: FilaTraslado, tramiteId: string): boolean {
  return f.tramiteId === tramiteId
    && f.estado === 'entregado'
    && (f.destino === 'flit' || f.destino === 'cliente')
    && esConceptoLineaLiquidable(f.conceptoPrecio)
    && precioNumero(f.precio) !== null
    && f.legado === false;
}

/** Visible en el desglose `vigente` (G10): lo que cobra más `incluido` y `sin_tarifa`; nunca `legado`. */
function visible(f: FilaTraslado, tramiteId: string): boolean {
  return f.tramiteId === tramiteId
    && f.estado === 'entregado'
    && (f.destino === 'flit' || f.destino === 'cliente')
    && f.legado === false
    && (cobra(f, tramiteId) || f.conceptoPrecio === 'incluido' || f.conceptoPrecio === 'sin_tarifa');
}

const iso = (v: Date | string): string | undefined => {
  const t = marca(v);
  return t ? new Date(t).toISOString() : undefined;
};

/** Los campos de P10 que la fila trae; los ausentes no se inventan (un sello sin ellos se lee igual, R1). */
function camposDeTramo(f: FilaTraslado): Partial<LineaTrasladoLogistica> {
  const c: Partial<LineaTrasladoLogistica> = {};
  if (f.origen === 'organismo' || f.origen === 'flit') c.origen = f.origen;
  if (esMedioTramo(f.medio)) c.medio = f.medio;
  if (f.transportadora !== undefined) c.transportadora = f.transportadora;
  if (f.guia !== undefined) c.guia = f.guia;
  if (f.registradoEn) c.fecha = iso(f.registradoEn);
  // Épica #15055 (ADR-0063): cualquier clave del catálogo, con su nombre (si la fila no lo trae, la propia clave).
  if (typeof f.tipoDocumento === 'string' && RE_CLAVE_DOCUMENTO.test(f.tipoDocumento)) {
    c.tipoDocumento = f.tipoDocumento;
    c.nombreDocumento = f.nombreDocumento ?? f.tipoDocumento;
  }
  if (f.cobraEnLineaId !== undefined) c.cobraEnLineaId = f.cobraEnLineaId;
  return c;
}

function aLinea(f: FilaTraslado): LineaTrasladoLogistica {
  return {
    id: f.id,
    documentoId: f.documentoId,
    trasladoId: f.trasladoId,
    destino: f.destino as 'flit' | 'cliente',
    conceptoPrecio: f.conceptoPrecio as ConceptoLineaVisible,
    // `cobra` y `visible` ya filtraron: null solo llega con `sin_tarifa`.
    precio: precioNumero(f.precio),
    tarifaVigenciaId: f.tarifaVigenciaId ?? null,
    ...camposDeTramo(f),
  };
}

/** Las líneas del trámite con su tramo, `created_at ASC, id ASC` (el SQL ata la línea al trámite). */
async function lineasDelTramite(ejecutor: Ejecutor, tramiteId: string): Promise<FilaTraslado[]> {
  const filas = await ejecutor.select({
    id: L.id,
    documentoId: L.documentoId,
    trasladoId: L.trasladoId,
    destino: L.destino,
    estado: L.estado,
    conceptoPrecio: L.conceptoPrecio,
    precio: L.precio,
    tarifaVigenciaId: L.tarifaVigenciaId,
    createdAt: L.createdAt,
    tramiteId: D.tramiteId,
    legado: T.legado,
    origen: T.origen,
    medio: T.medio,
    transportadora: T.transportadora,
    guia: T.guia,
    registradoEn: T.registradoEn,
    tipoDocumento: D.tipo,
    nombreDocumento: sql<string | null>`(SELECT dc.nombre FROM ${flitoLogisticaDocumentosCatalogo} dc WHERE dc.clave = ${D.tipo})`,
    cobraEnLineaId: L.cobraEnLineaId,
  }).from(L)
    .innerJoin(D, eq(D.id, L.documentoId))
    .innerJoin(T, eq(T.id, L.trasladoId))
    .where(eq(D.tramiteId, tramiteId))
    .orderBy(asc(L.createdAt), asc(L.id));
  return (filas as FilaTraslado[])
    .sort((a, b) => marca(a.createdAt) - marca(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Líneas que cobran de este trámite, `created_at ASC, id ASC`. El SQL ata la línea al trámite
 * y trae el legado del traslado; el predicado de arriba descarta lo que no cobra (también cuando
 * el doble de prueba devuelve la mezcla entera, porque no aplica el WHERE).
 */
export async function trasladosDe(ejecutor: Ejecutor, tramiteId: string): Promise<LineaTrasladoLogistica[]> {
  const filas = await lineasDelTramite(ejecutor, tramiteId);
  const sinTarifa = filas.filter((f) => f.tramiteId === tramiteId && f.estado === 'entregado'
    && f.conceptoPrecio === 'sin_tarifa' && f.legado === false).length;
  // Épica #15021: tramo entregado sin tarifa vigente = no cobra. Se avisa (solo ids), no se inventa precio.
  if (sinTarifa) log.warn({ tramiteId, lineasSinTarifa: sinTarifa }, 'líneas de traslado entregadas sin tarifa: no cobran');
  return filas.filter((f) => cobra(f, tramiteId)).map(aLinea);
}

/**
 * Épica #15021, N2 (G10): las líneas que el desglose `vigente` de Finanzas enseña, en el mismo orden: las que cobran
 * más las `incluido` y `sin_tarifa` entregadas. Solo lectura: no entra a ninguna suma de la liquidación.
 */
export async function lineasVisiblesDe(ejecutor: Ejecutor, tramiteId: string): Promise<LineaTrasladoLogistica[]> {
  return (await lineasDelTramite(ejecutor, tramiteId)).filter((f) => visible(f, tramiteId)).map(aLinea);
}
