// Épica #15055 B3 PR 2 (ADR-0065) — Mes del proveedor: consulta viva por `registrado_en` en America/Bogota.
// Solo lectura. Cobrado a clientes (R29–R35). No toca liquidación ni finanzas.
import { and, asc, desc, eq, exists, gte, isNotNull, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import {
  nombreMotivoViaje,
  type BuscarMesProveedorCuerpo, type GestorViaje, type LineaMesProveedorDto, type MesProveedorDto,
  type MotivoViajeLegado,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoExcepcionesAutogestion, flitoLiquidaciones, flitoLogisticaMotivosLlegada, flitoProveedores,
  flitoProveedoresLogistica, flitoTramiteViajesLogistica, flitoTramites, vehicles,
} from '../../db/schema.js';
import { excepcionLogisticaViva } from '../flito-liquidacion/gestiona-logistica.js';

const V = flitoTramiteViajesLogistica;
const T = flitoTramites;
const M = flitoLogisticaMotivosLlegada;
const P = flitoProveedores;
const L = flitoLiquidaciones;
const POR_PAGINA = 50;

/** Mes por defecto (YYYY-MM) en America/Bogota. */
export function mesBogotaHoy(ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit' }).format(ahora);
}

/** Primer día del mes siguiente en YYYY-MM-DD (para el extremo abierto de la ventana). */
function diaInicioSiguiente(mes: string): string {
  const [y, m] = mes.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

/** `[00:00 día 1, 00:00 día 1 siguiente)` en America/Bogota (R29). */
function enVentanaMes(mes: string): SQL {
  const desde = `${mes}-01`;
  const hasta = diaInicioSiguiente(mes);
  return and(
    gte(V.registradoEn, sql`(${desde}::timestamp AT TIME ZONE 'America/Bogota')`),
    lt(V.registradoEn, sql`(${hasta}::timestamp AT TIME ZONE 'America/Bogota')`),
  )!;
}

/**
 * R33 — «No se cobra»:
 *  (a) liquidado y el viaje no está en el sello → `fuera_de_liquidacion`
 *  (b) sin liquidar: anulado/abortado (no revocado) → `tramite_anulado`; FLITO no gestiona → `cliente_gestiona`
 * Un revocado suma, como en el Reporte de costos.
 */
const noSeCobraSql = (): SQL<string | null> => sql<string | null>`
  CASE
    WHEN ${L.id} IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(${L.detalle}->'logistica'->'viajes') = 'array'
            THEN ${L.detalle}->'logistica'->'viajes'
          ELSE '[]'::jsonb
        END
      ) AS e
      WHERE e->>'id' = ${V.id}::text
    ) THEN 'fuera_de_liquidacion'
    WHEN ${L.id} IS NULL
      AND ${T.estado} = 'anulado'
      AND lower(trim(COALESCE(${T.flitEstado}, ''))) <> 'revocado'
      THEN 'tramite_anulado'
    WHEN ${L.id} IS NULL
      AND ${clients.logisticaAutogestionable} IS TRUE
      AND ${flitoExcepcionesAutogestion.id} IS NULL
      THEN 'cliente_gestiona'
    ELSE NULL
  END`;

type FilaMes = {
  viajeId: string;
  tramiteId: string;
  idFlit: string;
  placa: string | null;
  companiaNombre: string | null;
  motivo: string | null;
  motivoNombreCatalogo: string | null;
  motivoDetalle: string | null;
  transportadora: string | null;
  valor: string;
  registradoEn: Date;
  noSeCobra: string | null;
};

function aLinea(f: FilaMes): LineaMesProveedorDto {
  const linea: LineaMesProveedorDto = {
    viajeId: f.viajeId,
    tramiteId: f.tramiteId,
    idFlit: f.idFlit,
    placa: f.placa,
    companiaNombre: f.companiaNombre,
    motivoNombre: nombreMotivoViaje({
      motivo: f.motivo as MotivoViajeLegado | null,
      motivoNombre: f.motivoNombreCatalogo,
    }),
    motivoDetalle: f.motivoDetalle,
    transportadora: f.transportadora,
    valor: Number(f.valor),
    registradoEn: f.registradoEn.toISOString(),
  };
  if (f.noSeCobra === 'cliente_gestiona' || f.noSeCobra === 'tramite_anulado' || f.noSeCobra === 'fuera_de_liquidacion') {
    linea.noSeCobra = f.noSeCobra;
  }
  return linea;
}

function filtroGestor(cuerpo: BuscarMesProveedorCuerpo): SQL {
  if (cuerpo.gestor === 'tercero') return eq(V.gestor, 'tercero');
  return and(eq(V.gestor, 'proveedor'), eq(V.proveedorLogisticaId, cuerpo.proveedorId))!;
}

/**
 * Consulta viva del mes (R29–R35). `totalCobrado` y `cantidad` son del mes completo; `lineas` de la página (50).
 * `proveedores`: activos con perfil de logística + los que tienen líneas en el mes (aunque inactivos).
 */
export async function buscarMesProveedor(
  cuerpo: BuscarMesProveedorCuerpo,
  o: { ahora?: Date } = {},
): Promise<MesProveedorDto> {
  const ahora = o.ahora ?? new Date();
  const mes = cuerpo.mes ?? mesBogotaHoy(ahora);
  const pagina = cuerpo.pagina ?? 1;
  const ventana = enVentanaMes(mes);
  // R32: sin gestor no sale en ningún mes.
  const base = and(ventana, isNotNull(V.gestor), filtroGestor(cuerpo))!;

  const fromViajes = () => db.select({
    viajeId: V.id,
    tramiteId: T.id,
    idFlit: T.idFlit,
    placa: vehicles.plate,
    companiaNombre: clients.name,
    motivo: V.motivo,
    motivoNombreCatalogo: M.nombre,
    motivoDetalle: V.motivoDetalle,
    transportadora: V.transportadora,
    valor: V.valor,
    registradoEn: V.registradoEn,
    noSeCobra: noSeCobraSql(),
  }).from(V)
    .innerJoin(T, eq(T.id, V.tramiteId))
    .leftJoin(vehicles, eq(vehicles.id, T.vehiculoId))
    .leftJoin(clients, eq(clients.id, T.companiaId))
    .leftJoin(M, eq(M.id, V.motivoId))
    .leftJoin(L, eq(L.tramiteId, T.id))
    .leftJoin(flitoExcepcionesAutogestion, excepcionLogisticaViva());

  const [totales] = await db.select({
    cantidad: sql<number>`count(*)::int`,
    totalCobrado: sql<number>`coalesce(sum(CASE WHEN (${noSeCobraSql()}) IS NULL THEN ${V.valor}::numeric ELSE 0 END), 0)::float8`,
  }).from(V)
    .innerJoin(T, eq(T.id, V.tramiteId))
    .leftJoin(clients, eq(clients.id, T.companiaId))
    .leftJoin(L, eq(L.tramiteId, T.id))
    .leftJoin(flitoExcepcionesAutogestion, excepcionLogisticaViva())
    .where(base);

  const filas = await fromViajes()
    .where(base)
    .orderBy(desc(V.registradoEn), asc(V.id))
    .limit(POR_PAGINA)
    .offset((pagina - 1) * POR_PAGINA);

  const [proveedor, proveedores] = await Promise.all([
    cuerpo.gestor === 'proveedor'
      ? db.select({ id: P.id, nombre: P.nombre }).from(P)
        .where(eq(P.id, cuerpo.proveedorId)).limit(1)
        .then((r) => r[0] ?? null)
      : Promise.resolve(null),
    proveedoresDelMes(mes),
  ]);

  return {
    generadoEn: ahora.toISOString(),
    mes,
    gestor: cuerpo.gestor as GestorViaje,
    proveedor,
    totalCobrado: Number(totales?.totalCobrado ?? 0),
    cantidad: Number(totales?.cantidad ?? 0),
    lineas: filas.map(aLinea),
    pagina,
    porPagina: POR_PAGINA,
    proveedores,
  };
}

/** Activos con perfil de logística vivo + los que tienen líneas de gestor proveedor en el mes. */
async function proveedoresDelMes(mes: string): Promise<MesProveedorDto['proveedores']> {
  const ventana = enVentanaMes(mes);
  const conLineas = exists(db.select({ id: V.id }).from(V).where(and(
    ventana,
    eq(V.gestor, 'proveedor'),
    eq(V.proveedorLogisticaId, P.id),
  )));

  return db.select({
    id: P.id,
    nombre: P.nombre,
    activo: P.activo,
  }).from(P)
    .innerJoin(flitoProveedoresLogistica, and(
      eq(flitoProveedoresLogistica.id, P.id),
      isNull(flitoProveedoresLogistica.deletedAt),
    ))
    .where(and(
      isNull(P.deletedAt),
      or(eq(P.activo, true), conLineas),
    ))
    .orderBy(asc(P.nombre));
}
