// ADR-0046 — Detalle de un trámite para la modal de Gestión Trámites (`GET /api/flito/tramites/:id/detalle`)
// y el nombre del ZIP de soportes cuando se pide UNO solo.
//
// Archivo aparte para no engordar `flito-tramites.service.ts` (AGENTS.md §19). La fila sale de la MISMA
// proyección y del MISMO `aFila` que el listado: la modal no puede contar un semáforo o un «listo para
// entregar» distinto del que se lee en la tabla.
//
// RN-0044-1: el alcance por enlace se aplica en el WHERE (igual que el listado). Fuera de alcance e
//            inexistente son el mismo `null` → la ruta responde 404 sin distinguirlos.
// RN-0044-2 (REVERTIDA por la decisión 12 de la Épica #14713): el detalle SÍ trae la ficha técnica que
//            manda FLIT (clase FLIT, carrocería, cilindraje, capacidad, año modelo, motor y serie). Sale de
//            una consulta aparte por el trámite (`fichaTecnica`), NO de la proyección del listado: la tabla
//            no trae motor ni serie. Son datos del vehículo, no del titular → fuera de
//            `CAMPOS_PII_DETALLE_TRAMITE`. «Gestora» es la compañía (empresa cliente) del trámite.
// RN-0044-3: el ZIP de UN trámite se llama `[ID del trámite]-DOCS.zip` (el `id_flit` visible, nunca la
//            placa: HU #11910 y #12817). El de varios conserva el nombre de siempre.
import { and, eq, type SQL } from 'drizzle-orm';
import type {
  TramiteDetalle, TramiteDetalleConcepto, TramiteDetallePendiente, TramiteDetalleVehiculo,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoCompradores, flitoTramites, vehicles } from '../../db/schema.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { condicionAlcanceTramites } from './flito-tramites.alcance.js';
import { aFila, proyeccion, type TramiteFila } from './flito-tramites.service.js';

/** Nombres (nunca valores) de las columnas del titular que proyecta el detalle, para `pii_access_log`. */
export const CAMPOS_PII_DETALLE_TRAMITE = [
  'nombre_completo', 'tipo_documento', 'numero_documento', 'correo', 'celular', 'direccion',
  'nombre_gestor', 'correo_gestor',
] as const;

function condiciones(id: string, alcance: AlcanceResuelto): SQL {
  const porAlcance = condicionAlcanceTramites(alcance);
  return porAlcance ? and(eq(flitoTramites.id, id), porAlcance)! : eq(flitoTramites.id, id);
}

const num = (v: string | null): number | null => (v === null ? null : Number(v));

/** Ficha técnica que manda FLIT (Épica #14713, decisión 12). Solo el detalle la pide: el listado no. */
export type FichaTecnica = Pick<TramiteDetalleVehiculo,
  'claseFlit' | 'carroceria' | 'cilindraje' | 'capacidad' | 'anioModelo' | 'numeroMotor' | 'numeroSerie'>;

const FICHA_VACIA: FichaTecnica = {
  claseFlit: null, carroceria: null, cilindraje: null, capacidad: null, anioModelo: null, numeroMotor: null, numeroSerie: null,
};

/** Ficha técnica del vehículo del trámite. El alcance ya lo filtró la consulta de la fila (RN-0044-1). */
async function fichaTecnica(tramiteId: string): Promise<FichaTecnica> {
  const [v] = await db.select({
    claseFlit: vehicles.vehicleClass, carroceria: vehicles.carroceria, cilindraje: vehicles.cilindraje,
    capacidad: vehicles.pasajerosSentados, anioModelo: vehicles.year,
    numeroMotor: vehicles.numMotor, numeroSerie: vehicles.numSerie,
  }).from(flitoTramites)
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .where(eq(flitoTramites.id, tramiteId)).limit(1);
  if (!v) return FICHA_VACIA;
  return {
    claseFlit: v.claseFlit ?? null, carroceria: v.carroceria ?? null, cilindraje: v.cilindraje ?? null,
    capacidad: v.capacidad ?? null, anioModelo: v.anioModelo ?? null,
    numeroMotor: v.numeroMotor ?? null, numeroSerie: v.numeroSerie ?? null,
  };
}

function costos(f: TramiteFila): TramiteDetalle['costos'] {
  const conceptos: TramiteDetalleConcepto[] = [
    {
      concepto: 'soat', quienCobra: f.soat?.proveedorSoatNombre ?? null, autogestionado: f.soatAutogestionado,
      estado: f.soat?.estado ?? null, valor: f.soat?.valorPagado ?? null, valorLiquidado: null,
    },
    {
      // Épica #14713: sin registro, el organismo que autogestiona también lo hace autogestionado.
      concepto: 'impuesto', quienCobra: f.organismoNombre,
      autogestionado: f.impuestosAutogestionado || (f.impuesto === null && f.impuestosAutogestionadoOrganismo),
      estado: f.impuesto?.estado ?? null, valor: f.impuesto?.valorPagado ?? null,
      valorLiquidado: f.impuesto?.valorLiquidado ?? null,
      // Épica #14713: la condición viaja con el registro (sin registro no hay impuesto que evaluar).
      ...(f.impuesto ? { condicion: f.impuesto.condicion, motivoCondicion: f.impuesto.motivoCondicion, cilindraje: f.impuesto.cilindraje } : {}),
    },
    {
      concepto: 'derecho_transito', quienCobra: f.organismoNombre, autogestionado: false,
      estado: null, valor: f.derechoTramiteValor, valorLiquidado: null,
    },
  ];
  const conValor = conceptos.filter((c) => c.valor !== null);
  return {
    conceptos,
    tieneFacturaVenta: f.facturaVentaFlitId !== null,
    total: conValor.length ? conValor.reduce((s, c) => s + (c.valor ?? 0), 0) : null,
  };
}

/** Proyección de la modal a partir de la fila del listado. Pura: se prueba sin BD. */
export function aDetalle(f: TramiteFila, ficha: FichaTecnica = FICHA_VACIA): TramiteDetalle {
  const pendientes: TramiteDetallePendiente[] = [];
  if (!f.soatResuelto) pendientes.push('soat');
  if (!f.impuestosResueltos) pendientes.push('impuestos');
  return {
    id: f.tramiteId,
    idFlit: f.idFlit,
    vigenciaTramite: f.vigenciaTramite,
    resumen: {
      estado: f.estado, asignado: f.asignado, tipoTramite: f.tipoTramite, fuente: f.fuente,
      creado: f.fechaCreacion, aprobado: f.fechaAprobacion, ciudad: f.ciudad,
      pendientes, listoParaEntregar: f.listoParaEntregar, semaforo: f.semaforo,
      logisticaEstado: f.logistica?.estado ?? null, sincronizadoEn: f.sincronizadoEn,
    },
    vehiculo: {
      placa: f.vehiculo.placa, vin: f.vehiculo.vin, marca: f.vehiculo.marca,
      linea: f.vehiculo.linea, clase: f.vehiculo.tipoVehiculo, tipoServicio: f.vehiculo.tipoServicio,
      ...ficha,
    },
    propietarios: f.compradores.map((c) => ({
      nombreCompleto: c.nombreCompleto, tipoDocumento: c.tipoDocumento, numeroDocumento: c.numeroDocumento,
      correo: c.correo, celular: c.celular, direccion: c.direccion, orden: c.orden,
      porcentajeParticipacion: num(c.porcentajeParticipacion),
    })),
    gestora: {
      nombre: f.companiaNombre, nit: f.empresaNit, existe: f.empresaExiste,
      nombrePersona: f.nombreGestor, correoPersona: f.correoGestor,
    },
    costos: costos(f),
    tienePrenda: f.tienePrenda,
    prenda: f.prenda,
  };
}

/** Detalle de un trámite dentro del alcance; `null` si no existe o no es del alcance (RN-0044-1). */
export async function detalleTramite(id: string, alcance: AlcanceResuelto): Promise<TramiteDetalle | null> {
  const [fila] = await proyeccion().where(condiciones(id, alcance)).limit(1);
  if (!fila) return null;
  const compradores = await db.select({
    nombreCompleto: flitoCompradores.nombreCompleto, numeroDocumento: flitoCompradores.numeroDocumento,
    correo: flitoCompradores.correo, celular: flitoCompradores.celular, direccion: flitoCompradores.direccion,
    orden: flitoCompradores.orden, porcentajeParticipacion: flitoCompradores.porcentajeParticipacion,
  }).from(flitoCompradores).where(eq(flitoCompradores.tramiteId, id));
  return aDetalle(aFila(fila, compradores), await fichaTecnica(id));
}

/** Lo que se admite del `id_flit` en un nombre de archivo: sin comillas, barras ni saltos. */
const SEGURO = /[^A-Za-z0-9._-]+/g;

/**
 * Nombre del ZIP cuando el pedido es de UN solo trámite (RN-0044-3); `undefined` = varios trámites o
 * sin `id_flit` utilizable → el emisor pone el nombre de siempre (`soportes_AAAAMMDD-HHMM.zip`).
 */
export async function nombreZipDeTramite(ids: readonly string[], alcance: AlcanceResuelto): Promise<string | undefined> {
  const unicos = [...new Set(ids)];
  if (unicos.length !== 1) return undefined;
  const [t] = await db.select({ idFlit: flitoTramites.idFlit }).from(flitoTramites)
    .where(condiciones(unicos[0], alcance)).limit(1);
  const base = (t?.idFlit ?? '').replace(SEGURO, '-').replace(/^-+|-+$/g, '');
  return base ? `${base}-DOCS.zip` : undefined;
}
