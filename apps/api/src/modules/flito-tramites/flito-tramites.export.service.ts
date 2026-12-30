// FLITO Trámites — export a Excel de la información BASE de los trámites (Bug #15272). NO es un reporte de costos: sin
// SOAT, impuestos, derechos, logística ni valores monetarios.
//
// Mismo universo que el listado: `construirCondiciones` + alcance por enlace + el `orden` del listado, todas las
// páginas. Anulados, abortados y revocados entran, con su estado y vigencia. Las columnas son una LISTA BLANCA
// (`COLUMNAS_EXPORT_TRAMITES`). Tope duro con `tope + 1` filas: por encima se lanza y no hay archivo.
// Inyección de fórmulas: igual que el export de SOAT, cada celda se escribe como TEXTO (ExcelJS no evalúa cadenas).
import { and, eq, inArray } from 'drizzle-orm';
import type { FuenteTramite, VigenciaTramite } from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoCompradores, flitoTramites, vehicles } from '../../db/schema.js';
import { celdaDesdeJson, expresionesFlitRaw } from '../../shared/export/cola-flito-derivados.js';
import {
  celdaInstante, celdaTexto, ExportColaDemasiadoGrandeError,
} from '../../shared/export/cola-flito-excel.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import type { ExcelColumn } from '../../shared/utils/excel.js';
import { textoExcelPrenda } from './flito-prenda.js';
import { condicionAlcanceTramites } from './flito-tramites.alcance.js';
import {
  aFila, construirCondiciones, ordenDelListado, proyeccion, umbralBorradorDe,
  type FiltrosListado, type TramiteFila,
} from './flito-tramites.service.js';

export const COLUMNAS_EXPORT_TRAMITES: ExcelColumn[] = [
  { header: 'ID FLIT', key: 'idFlit', width: 18 },
  { header: 'Fuente', key: 'fuente', width: 10 },
  { header: 'Estado FLIT', key: 'estado', width: 16 },
  { header: 'Vigencia', key: 'vigencia', width: 12 },
  { header: 'Tipo de trámite', key: 'tipoTramite', width: 28 },
  { header: 'Fecha de creación', key: 'fechaCreacion', width: 18 },
  { header: 'Fecha de aprobación', key: 'fechaAprobacion', width: 18 },
  { header: 'Empresa', key: 'empresa', width: 30 },
  { header: 'NIT', key: 'nit', width: 16 },
  { header: 'Concesión', key: 'concesion', width: 24 },
  { header: 'Organismo de tránsito', key: 'organismo', width: 30 },
  { header: 'Ciudad', key: 'ciudad', width: 18 },
  { header: 'Placa', key: 'placa', width: 10 },
  { header: 'VIN', key: 'vin', width: 20 },
  { header: 'Marca', key: 'marca', width: 16 },
  { header: 'Línea', key: 'linea', width: 20 },
  { header: 'Tipo de vehículo', key: 'tipoVehiculo', width: 18 },
  { header: 'Servicio', key: 'servicio', width: 14 },
  { header: 'Comprador(es)', key: 'compradorNombre', width: 36 },
  { header: 'Documento comprador(es)', key: 'compradorDocumento', width: 24 },
  { header: 'Correo comprador(es)', key: 'compradorCorreo', width: 32 },
  { header: 'Celular comprador(es)', key: 'compradorCelular', width: 22 },
  { header: 'Dirección comprador(es)', key: 'compradorDireccion', width: 40 },
  { header: 'Gestor', key: 'gestorNombre', width: 30 },
  { header: 'Correo gestor', key: 'gestorCorreo', width: 30 },
  { header: 'Tiene prenda', key: 'tienePrenda', width: 12 },
  { header: 'Acreedor prenda', key: 'prendaAcreedor', width: 28 },
  { header: 'Referencia prenda', key: 'prendaReferencia', width: 20 },
];

/** Columnas personales que proyecta el archivo, para `pii_access_log` (nombres, nunca valores). */
export const CAMPOS_PII_EXPORT_TRAMITES = [
  'nombre_completo', 'numero_documento', 'correo', 'celular', 'direccion', 'nombre_gestor', 'correo_gestor',
  'placa', 'vin', 'prenda_acreedor', 'prenda_referencia',
] as const;

const ETIQUETA_FUENTE: Record<FuenteTramite, string> = { flit: 'FLIT 1', flit2: 'FLIT 2' };
const ETIQUETA_VIGENCIA: Record<VigenciaTramite, string> = {
  vigente: 'Vigente', anulado: 'Anulado', abortado: 'Abortado', revocado: 'Revocado',
};

/** Separador entre compradores dentro de la celda (la dirección suele traer comas). */
export const SEPARADOR_COMPRADORES = ' | ';

type CompradorFila = TramiteFila['compradores'][number];
type DatoComprador = 'nombreCompleto' | 'numeroDocumento' | 'correo' | 'celular' | 'direccion';

/**
 * Un dato de todos los compradores en UNA celda, en el orden del trámite. Con varios, el que no trae el dato ocupa su
 * sitio con «-» para que la posición N de cada columna sea siempre el mismo comprador. Sin ningún dato, celda vacía.
 */
function celdaCompradores(compradores: readonly CompradorFila[], dato: DatoComprador): string | null {
  const valores = compradores.map((c) => celdaTexto(c[dato]));
  if (valores.every((v) => v === null)) return null;
  return valores.map((v) => v ?? '-').join(SEPARADOR_COMPRADORES);
}

/** Las tres expresiones `->>` que usa este archivo. `linea` es la línea comercial; `modelo` allí es el AÑO. */
const { clase, marca, linea } = expresionesFlitRaw(flitoTramites.flitRaw);

/**
 * Clase, marca y línea que mandó FLIT, por trámite. En casi todo FLIT 1 `vehicles` no las tiene y solo están en
 * `flit_raw`. Consulta propia para no cargar `proyeccion()`, que comparten el listado y el detalle.
 */
async function datosFlitDe(tramiteIds: string[]) {
  const filas = await db.select({
    tramiteId: flitoTramites.id, claseColumna: vehicles.vehicleClass, clase, marca, linea,
  }).from(flitoTramites)
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .where(inArray(flitoTramites.id, tramiteIds));
  return new Map(filas.map((f) => [f.tramiteId, f]));
}

type DatosFlit = Awaited<ReturnType<typeof datosFlitDe>> extends Map<string, infer D> ? D : never;

/**
 * En marca, línea y tipo de vehículo manda la columna de `vehicles` y `flit_raw` es el respaldo. El tipo cae al final
 * a `tipo_vehiculo` (enum de flota), que la sincronización no llena.
 */
function filaExport(t: TramiteFila, flit: DatosFlit | undefined): Record<string, string | null> {
  return {
    idFlit: celdaTexto(t.idFlit),
    fuente: ETIQUETA_FUENTE[t.fuente] ?? celdaTexto(t.fuente),
    estado: celdaTexto(t.estado),
    vigencia: ETIQUETA_VIGENCIA[t.vigenciaTramite],
    tipoTramite: celdaTexto(t.tipoTramite),
    fechaCreacion: celdaInstante(t.fechaCreacion),
    fechaAprobacion: celdaInstante(t.fechaAprobacion),
    empresa: celdaTexto(t.companiaNombre),
    nit: celdaTexto(t.empresaNit),
    concesion: celdaTexto(t.concesion),
    organismo: celdaTexto(t.organismoNombre),
    ciudad: celdaTexto(t.ciudad),
    placa: celdaTexto(t.vehiculo.placa),
    vin: celdaTexto(t.vehiculo.vin),
    marca: celdaTexto(t.vehiculo.marca) ?? celdaDesdeJson(flit?.marca),
    linea: celdaTexto(t.vehiculo.linea) ?? celdaDesdeJson(flit?.linea),
    tipoVehiculo: celdaTexto(flit?.claseColumna) ?? celdaDesdeJson(flit?.clase) ?? celdaTexto(t.vehiculo.tipoVehiculo),
    servicio: celdaTexto(t.vehiculo.tipoServicio),
    compradorNombre: celdaCompradores(t.compradores, 'nombreCompleto'),
    compradorDocumento: celdaCompradores(t.compradores, 'numeroDocumento'),
    compradorCorreo: celdaCompradores(t.compradores, 'correo'),
    compradorCelular: celdaCompradores(t.compradores, 'celular'),
    compradorDireccion: celdaCompradores(t.compradores, 'direccion'),
    gestorNombre: celdaTexto(t.nombreGestor),
    gestorCorreo: celdaTexto(t.correoGestor),
    tienePrenda: textoExcelPrenda(t.tienePrenda),
    prendaAcreedor: celdaTexto(t.prenda?.acreedor),
    prendaReferencia: celdaTexto(t.prenda?.referencia),
  };
}

/**
 * Las filas del archivo, o `ExportColaDemasiadoGrandeError` (422). `page`/`pageSize` de los filtros se ignoran.
 */
export async function construirFilasExportTramites(
  filtros: FiltrosListado, alcance: AlcanceResuelto,
): Promise<Record<string, string | null>[]> {
  const tope = env.FLITO_TRAMITES_EXPORT_MAX_FILAS;
  const conds = construirCondiciones(filtros, await umbralBorradorDe(filtros.alerta));
  const porAlcance = condicionAlcanceTramites(alcance);
  if (porAlcance) conds.push(porAlcance);

  const rows = await proyeccion().where(and(...conds)).orderBy(...ordenDelListado(filtros.orden)).limit(tope + 1);
  if (rows.length > tope) throw new ExportColaDemasiadoGrandeError(tope);
  if (rows.length === 0) return [];
  const tramiteIds = rows.map((r) => r.tramiteId);

  const compradores = await db.select({
    tramiteId: flitoCompradores.tramiteId, nombreCompleto: flitoCompradores.nombreCompleto,
    numeroDocumento: flitoCompradores.numeroDocumento, correo: flitoCompradores.correo,
    celular: flitoCompradores.celular, direccion: flitoCompradores.direccion,
    orden: flitoCompradores.orden, porcentajeParticipacion: flitoCompradores.porcentajeParticipacion,
  }).from(flitoCompradores).where(inArray(flitoCompradores.tramiteId, tramiteIds));
  const datosFlit = await datosFlitDe(tramiteIds);

  const porTramite = new Map<string, typeof compradores>();
  for (const c of compradores) {
    if (!c.tramiteId) continue;
    const lista = porTramite.get(c.tramiteId);
    if (lista) lista.push(c); else porTramite.set(c.tramiteId, [c]);
  }

  return rows.map((r) => filaExport(aFila(r, porTramite.get(r.tramiteId) ?? []), datosFlit.get(r.tramiteId)));
}

/** `tramites_YYYYMMDD-HHmm.xlsx`, en hora de Colombia. */
export function nombreArchivoExportTramites(ahora: Date = new Date()): string {
  const sello = celdaInstante(ahora)!.replace(/[-:]/g, '').replace(' ', '-');
  return `tramites_${sello}.xlsx`;
}
