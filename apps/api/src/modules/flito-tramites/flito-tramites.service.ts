// FLITO Trámites unificado (Fase 5 P3). Porta packages/server/src/tramites/tramites.servicio.ts.
//
// Una sola tabla centrada en el trámite que reemplaza las colas separadas de SOAT e Impuestos y la
// compuerta. NO duplica lógica de negocio: cada acción resuelve tramiteId → soatId/impuestoId y DELEGA
// en el servicio dueño de la regla (SOAT/Impuestos para el envío al gestor, Compuerta para el veredicto
// y la entrega). Aquí solo vive el mapeo y el reporte agregado.
//
// RN-13585-P (Bug #13585, retrabajo 2 — decisión del humano): el trámite muestra SUS datos, no los del
//            vehículo enlazado. La placa de la bandeja es SOLO `flito_tramites.plate_complete`, en
//            cualquier estado y sin caer a `vehicles.plate`: dos trámites del mismo VIN comparten
//            vehículo, y leer su placa le ponía al anulado la del aprobado. La búsqueda por placa usa la
//            MISMA columna. `registrosZipTramites` y `solicitarImpuestos` siguen con
//            `vehicles.plate` a propósito: son operativos sobre trámites vigentes.
// Épica #14782 (ADR-0057): el «Entregar» se retiró (FLITO arma el lote, FLIT 2 lo aplica). La fila trae `lote` y
//            `asignadoDesde`, y la bandeja filtra por lote (`flito-tramites.filtros-lote.ts`).

import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { PgSelect } from 'drizzle-orm/pg-core';
import {
  EstadoImpuesto, EstadoTramiteFlito, ESTADOS_TRAMITE_FLITO_TERMINADOS,
  ANS_OPERATIVO, CampoDocumentoFacturaImpuesto, tramiteMuerto, vigenciaTramite, type AlertaOperativa,
  type VigenciaTramite, type CondicionImpuesto, type ImpuestoExcluido, type MotivoCondicionImpuesto, type EstadoLoteDeFila,
} from '@operaciones/shared-types';
import type { FuenteTramite } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoCompradores, flitoExcepcionesAutogestion, flitoImpuestos, flitoLogisticaDocumentos, flitoProveedores, flitoProveedoresSoat, flitoSoat,
  flitoTramiteHistorial, flitoTramites, organismosTransitoConfig, users, vehicles,
} from '../../db/schema.js';
import { flitoDerechosTramite } from '../../db/schema.js';
import { clasificacionDeTipoFlit, expresionesFlitRaw } from '../../shared/export/cola-flito-derivados.js';
import { decidir } from '../flito-compuerta/flito-compuerta.service.js';
import { CAMPOS_LOTE_FILA, condicionesLote, loteDeFila, type FiltrosLote } from './flito-tramites.filtros-lote.js';
import { enviarAlGestor as enviarSoat } from '../flito-soat/flito-soat.service.js';
import { habilitaSoportes } from './flito-tramites.soportes.js';
import { enviarAlGestor as enviarImpuestos } from '../flito-impuestos/flito-impuestos.service.js';
import { claseEnListaBlancaSql, condicionDeFila } from '../flito-impuestos/flito-impuestos.condicion.js';
import type { RegistroZip } from '../../shared/soportes/soportes-zip.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import type { SoatCtx } from '../flito-soat/flito-soat.service.js';
import type { ImpuestoCtx } from '../flito-impuestos/flito-factura-venta.service.js';
import { condicionAlcanceTramites } from './flito-tramites.alcance.js';
import { BORRADOR_ABANDONADO, diasBorradorAbandonado } from './flito-tramites.borrador.js';
import { vincularTramitesSinEmpresa } from './vincular-empresa.js';
import { condicionConcesion, conJoinsConcesion, expresionesConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { organismoAutogestionaSql } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import { TRAMITE_VIVO } from '../../shared/tramite-vigente.js';
import { condicionFiltroPrenda, prendaDeColumnas, type FiltroPrenda } from './flito-prenda.js';

export interface TramitesCtx { userId: number; username: string; role: string; alcance: AlcanceResuelto }

// HU #13426 (riesgo §7.4): el contexto que se REENVÍA a SOAT e Impuestos lleva el ALCANCE del actor.
// Si no viajara, Gestión Trámites abriría por la puerta de atrás lo que SOAT e Impuestos cierran.
// Para una compañía: su `companiaId` y la proyección del canal Cliente (sin nombres de empleados).
// Cualquier enlace que no sea `ninguno` ni `compania` → `nada` (falla cerrado).
export function soatCtx(ctx: TramitesCtx): SoatCtx {
  const a = ctx.alcance;
  const alcance = a.enlace === 'ninguno' ? 'todo' as const : a.enlace === 'compania' ? 'compania' as const : 'nada' as const;
  const companiaId = a.enlace === 'compania' ? a.companiaId : null;
  return { userId: ctx.userId, username: ctx.username, role: ctx.role, proyeccionCliente: alcance !== 'todo', alcance, proveedorSoatId: null, companiaId };
}
export function impuestoCtx(ctx: TramitesCtx): ImpuestoCtx {
  return { userId: ctx.userId, username: ctx.username, role: ctx.role, organismos: [], alcance: ctx.alcance };
}

export interface Comprador {
  nombreCompleto: string; numeroDocumento: string; correo: string | null; celular: string | null;
  direccion: string | null; orden: number; porcentajeParticipacion: string | null;
  /**
   * QUÉ documento es `numeroDocumento`: `'CC' | 'NIT' | 'PP' | 'CE' | null` (HU #11947).
   *
   * El código YA RESUELTO desde `flit_raw->>'tipo'` del trámite dueño, **no el `tipo` crudo de FLIT**
   * (`n`, `cc`, `ps`, `ce`, `otro`): la tabla vive en `shared/export/cola-flito-derivados.ts` y tiene
   * UNA sola copia en el repo (AC6). Tampoco es `flito_compradores.tipo_documento`, que sigue a 0 de
   * 7 052 para las filas del sync.
   *
   * Va en el comprador y no en la fila porque es un dato DEL titular; que aquí todos los compradores
   * de un trámite compartan valor es una consecuencia de que el payload traiga un solo `tipo`, no una
   * propiedad en la que apoyarse.
   */
  tipoDocumento: string | null;
}
export interface FilaSoat {
  id: string; estado: string; proveedorSoatId: string | null; proveedorSoatNombre: string | null;
  valorPagado: number | null; enviadoEn: string | null; pagadoEn: string | null;
  estancado: boolean; motivoRechazo: string | null;
}
export interface FilaImpuesto {
  id: string; estado: string; tieneFacturaVenta: boolean; coincidenciaFacturaVenta: number | null;
  valorLiquidado: number | null; valorPagado: number | null; marcadoPorDiferencia: boolean;
  enviadoEn: string | null; pagadoEn: string | null; estancado: boolean; motivoRechazo: string | null;
  /**
   * Épica #14713 (ADR-0056): condición calculada en lectura, en TODOS los estados; la UI solo la pinta con
   * `pendiente`. `motivoCondicion` es `null` solo con `habilitado`. `cilindraje` va crudo (`vehicles.cilindraje`)
   * para el copy de «Verificar».
   */
  condicion: CondicionImpuesto; motivoCondicion: MotivoCondicionImpuesto | null; cilindraje: string | null;
}
/**
 * Semáforo de gestión FLITO del trámite (lo que le falta a FLITO por resolver):
 *   autogestionada — la empresa autogestiona SOAT e impuestos → FLITO no gestiona (gris).
 *   rojo   — ni SOAT ni impuesto resueltos.
 *   amarillo — uno de los dos resuelto.
 *   verde  — ambos resueltos (listo para entregar).
 * "Resuelto" = pagado o no_aplica (mismo criterio que la compuerta).
 */
export type SemaforoTramite = 'autogestionada' | 'rojo' | 'amarillo' | 'verde';

export interface TramiteFila {
  /** Épica #14821: nombre de la concesión (cabeza de red) o null («—»). Solo nombre (RN-JER-11). */
  concesion: string | null;
  tramiteId: string; idFlit: string;
  /** Sistema del que llegó el trámite: FLIT (sync de FLIT 1) o FLIT 2 (HU #13070). */
  fuente: FuenteTramite;
  semaforo: SemaforoTramite;
  /** Estado crudo de FLIT (todos los estados se muestran). */
  estado: string;
  /**
   * Épica #14707 (D7): anulado, abortado o revocado = NO EXISTE en FLITO. La fila sigue visible (sin acciones); su
   * SOAT/impuesto puede venir `descartado`.
   */
  vigenciaTramite: VigenciaTramite;
  /** true solo si el estado FLIT es 'Asignado': es la compuerta de Entrega (`esAccionable` en la web). No cambia. */
  asignado: boolean;
  /** true si el estado FLIT habilita arrancar/solicitar SOAT e impuestos (solo Asignado, Bug #15126). Ver flito-tramites.soportes.ts. */
  habilitaSoportes: boolean;
  tipoTramite: string | null; ciudad: string | null; fechaAprobacion: string | null;
  /**
   * Fecha en que el trámite nació en FLIT, con `created_at` de FLITO como respaldo cuando el
   * reporte no la trae. Es la base del orden cronológico y de los indicadores de antigüedad.
   */
  fechaCreacion: string | null;
  /** Valor real del derecho de tránsito (HU #10953). null = aún sin recibo → la UI muestra el estimado. */
  derechoTramiteValor: number | null;
  companiaNombre: string | null; empresaExiste: boolean; empresaNit: string | null;
  organismoNombre: string | null; secretariaEmparejada: boolean; transitoNombre: string | null;
  facturaVentaFlitId: string | null;
  /** Persona que gestiona el trámite (PII; null = la fuente no lo trajo). */
  nombreGestor: string | null; correoGestor: string | null;
  /** Épica #15142: prenda de FLIT 2. null = desconocido. */
  tienePrenda: boolean | null;
  prenda: { referencia: string | null; acreedor: string | null } | null;
  vehiculo: {
    vin: string | null; placa: string | null; marca: string | null; linea: string | null; tipoVehiculo: string | null;
    /** `vehicles.tipo_servicio` (p. ej. «Público»): placa blanca del rediseño. */
    tipoServicio: string | null;
  };
  compradorPrincipal: Comprador | null; compradores: Comprador[];
  soat: FilaSoat | null; soatAutogestionado: boolean; impuesto: FilaImpuesto | null;
  /** Solo la COMPAÑÍA autogestiona impuestos (la excepción de autogestión depende de él). */
  impuestosAutogestionado: boolean;
  /** Épica #14713: el ORGANISMO del trámite autogestiona impuestos (no tiene vigencia `requiere_gestion`). */
  impuestosAutogestionadoOrganismo: boolean;
  soatResuelto: boolean; impuestosResueltos: boolean; listoParaEntregar: boolean;
  /** Épica #14782: entra al lote para FLIT 2 y, si está pendiente en uno vigente, cuál. */
  lote: EstadoLoteDeFila;
  /** Épica #14782: entrada a «Asignado» (ISO); null si `flit_estado` no es hoy Asignado. */
  asignadoDesde: string | null;
  valorSoat: number | null; valorImpuesto: number | null; sincronizadoEn: string;
  /** Tracking logístico de la LT. null si no aplica (no aprobado, sin empresa o empresa autogestiona). */
  logistica: { estado: string } | null;
  /**
   * Conceptos desbloqueados excepcionalmente pese a que la compañía los autogestiona (HU #10980).
   * Vacío en la inmensa mayoría de filas.
   */
  excepcionesAutogestion: string[];
}

export interface HistorialItem {
  id: string; campo: string; valorAnterior: string | null; valorNuevo: string | null;
  origen: string; usuarioNombre: string | null; creadoEn: string;
}

/** Historial de cambios de un trámite (auditoría campo por campo). Más reciente primero. */
export async function historial(tramiteId: string): Promise<HistorialItem[]> {
  // HU #13426: el alcance lo comprueba la ruta (`tramiteEnAlcance`, 404) antes de llamar.
  const rows = await db.select({
    id: flitoTramiteHistorial.id, campo: flitoTramiteHistorial.campo,
    valorAnterior: flitoTramiteHistorial.valorAnterior, valorNuevo: flitoTramiteHistorial.valorNuevo,
    origen: flitoTramiteHistorial.origen, usuarioNombre: users.name, creadoEn: flitoTramiteHistorial.createdAt,
  }).from(flitoTramiteHistorial)
    .leftJoin(users, eq(flitoTramiteHistorial.usuarioId, users.id))
    .where(eq(flitoTramiteHistorial.tramiteId, tramiteId))
    .orderBy(desc(flitoTramiteHistorial.createdAt));
  return rows.map((r) => ({ ...r, creadoEn: r.creadoEn.toISOString() }));
}

// ── Creación de trámites DEMO (pruebas de Logística) ─────────────────────────

export interface DatosTramiteDemo {
  placa: string; vin: string; propietarioNombre: string; propietarioDocumento?: string | null;
  marca?: string | null; linea?: string | null; modelo?: number | null;
  companiaId: number; organismoCodigo: string; transitoNombre?: string | null; idFlit?: string | null;
  /** Estado crudo de FLIT (Aprobado, Asignado, …). Por defecto 'Aprobado' (habilita Logística). */
  flitEstado?: string | null;
}

// El `estado` interno es enum; solo estos 5 estados crudos mapean (igual que estadoEnumDesdeFlit del sync).
type EstadoInternoTramite = 'asignado' | 'entregado' | 'aprobado' | 'anulado' | 'rechazado';
const ESTADOS_INTERNOS: readonly EstadoInternoTramite[] = ['asignado', 'entregado', 'aprobado', 'anulado', 'rechazado'];

/**
 * Crea un trámite DEMO en estado 'Aprobado' (vehículo + trámite + comprador) para probar Logística sin
 * depender del sync de FLIT. La empresa debe existir y NO autogestionar logística, y el organismo debe
 * estar configurado, para que la LT haga match por placa+VIN. Valida VIN/idFlit únicos.
 */
export async function crearTramiteDemo(datos: DatosTramiteDemo, ctx: TramitesCtx): Promise<{ tramiteId: string; idFlit: string; placa: string }> {
  const placa = datos.placa.trim().toUpperCase().replace(/[\s-]/g, '');
  const vin = datos.vin.trim().toUpperCase().replace(/\s/g, '');
  const propietario = datos.propietarioNombre.trim();
  if (!placa || !vin || !propietario) throw new Error('Placa, VIN y propietario son obligatorios');
  if (vin.length !== 17) throw new Error('El VIN debe tener 17 caracteres');

  const [dupVin] = await db.select({ id: vehicles.id }).from(vehicles).where(eq(vehicles.vin, vin)).limit(1);
  if (dupVin) throw new Error(`Ya existe un vehículo con el VIN ${vin}`);
  const [comp] = await db.select({ id: clients.id, nit: clients.document, autog: clients.logisticaAutogestionable })
    .from(clients).where(eq(clients.id, datos.companiaId)).limit(1);
  if (!comp) throw new Error('La empresa seleccionada no existe');
  if (comp.autog) throw new Error('Esa empresa autogestiona su logística: FLITO no la gestiona (elige otra o desactiva la bandera)');
  const [org] = await db.select({ codigo: organismosTransitoConfig.codigo, alias: organismosTransitoConfig.alias })
    .from(organismosTransitoConfig).where(eq(organismosTransitoConfig.codigo, datos.organismoCodigo)).limit(1);
  if (!org) throw new Error('El organismo seleccionado no existe');

  const idFlit = (datos.idFlit?.trim() || `DEMO-${placa}`).toUpperCase();
  const [dupId] = await db.select({ id: flitoTramites.id }).from(flitoTramites).where(eq(flitoTramites.idFlit, idFlit)).limit(1);
  if (dupId) throw new Error(`Ya existe un trámite con id ${idFlit}`);

  const flitEstado = datos.flitEstado?.trim() || 'Aprobado';
  const n = flitEstado.toLowerCase();
  const estadoInterno: EstadoInternoTramite | null = ESTADOS_INTERNOS.includes(n as EstadoInternoTramite) ? (n as EstadoInternoTramite) : null;
  const fechaAprobacion = (n === 'aprobado' || n === 'entregado') ? new Date() : null;

  return db.transaction(async (tx) => {
    const [v] = await tx.insert(vehicles).values({
      vin, plate: placa, ownerName: propietario, ownerDocument: datos.propietarioDocumento?.trim() || null,
      brand: datos.marca?.trim() || null, model: datos.linea?.trim() || null, year: datos.modelo ?? null, clientId: comp.id,
    }).returning({ id: vehicles.id });
    const [t] = await tx.insert(flitoTramites).values({
      idFlit, estado: estadoInterno, flitEstado, tipoTramite: 'Matricula', ciudad: org.alias,
      tipoPropiedad: 'unico_propietario', companiaId: comp.id, companiaNit: comp.nit,
      organismoCodigo: org.codigo, transitoNombreFlit: datos.transitoNombre?.trim() || org.alias,
      vehiculoId: v.id, fechaAprobacion, sincronizadoEn: new Date(),
    }).returning({ id: flitoTramites.id });
    await tx.insert(flitoCompradores).values({
      tramiteId: t.id, nombreCompleto: propietario, numeroDocumento: datos.propietarioDocumento?.trim() || 'N/A', orden: 0,
    });
    return { tramiteId: t.id, idFlit, placa };
  });
}

export interface ResultadoCrearEmpresa { companiaId: number; yaExistia: boolean; revinculados: number }

/**
 * Crea la empresa (cliente) de un trámite cuya compañía FLIT no existía aún y la re-vincula: fija
 * `companiaId` en todos los trámites de ese NIT que estaban sin compañía, deja el cambio en el historial
 * con origen 'usuario' y les arranca SOAT e impuesto con las mismas reglas que al activar una compañía
 * (`arrancarTramiteGuardado`), porque FLIT no vuelve a enviarlos y nada más los arrancaría (Bug #14414).
 * Todo va en UNA transacción: si un arranque falla, no queda ni la empresa ni la vinculación.
 * Idempotente: si ya existe un cliente con ese NIT, lo reutiliza (yaExistia) y solo re-vincula los pendientes.
 */
export async function crearEmpresaDesdeTramite(
  nombre: string, nit: string, autogestion: { soat: boolean; impuestos: boolean; logistica: boolean }, ctx: TramitesCtx,
): Promise<ResultadoCrearEmpresa> {
  const doc = nit.trim();
  // Mismo criterio que la unicidad de `clients.routes.ts` (HU #11292). Con `eq(document, doc)` a
  // secas, un cliente guardado como `' 900789123'` —típico de un import antiguo— no se encontraba y
  // este flujo insertaba un segundo cliente con el mismo NIT. En Siigo los dos serían el mismo
  // tercero y el segundo pisaría al primero; aquí, además, el duplicado nace sin la marca de
  // conflicto que sí puso la migración 0132 a los preexistentes, así que parece limpio.
  const docCliente = doc.toUpperCase();
  return db.transaction(async (tx) => {
    const [existente] = await tx.select({ id: clients.id }).from(clients)
      .where(sql`trim(upper(${clients.document})) = ${docCliente}`).limit(1);
    let companiaId: number;
    let yaExistia = false;
    if (existente) { companiaId = existente.id; yaExistia = true; }
    else {
      const [creada] = await tx.insert(clients)
        .values({
          name: nombre.trim(), document: docCliente, documentType: 'NIT',
          soatAutogestionable: autogestion.soat, impuestosAutogestionable: autogestion.impuestos,
          logisticaAutogestionable: autogestion.logistica,
        })
        .returning({ id: clients.id });
      companiaId = creada.id;
    }
    // Mismo re-enlace que usan Clientes y proveedores (RN-VINC-1…4, `vincular-empresa.ts`), sin la regla del cliente de
    // referencia: aquí el cliente se resuelve por NIT arriba y se reutiliza si ya existía.
    const revinculados = await vincularTramitesSinEmpresa(tx, { companiaId, nit: doc, usuarioId: ctx.userId });
    return { companiaId, yaExistia, revinculados };
  });
}

export interface TramiteReferencia { tramiteId: string; idFlit: string; placa: string | null }
// Épica #14707 (UX §11.5): `noVigentes` = trámites muertos del lote (subconjunto de `sinRegistro`/`noEnviables`/`noHabilitados`).
// Bug #15126: `fueraDeAsignado` = trámites vivos del lote que ya no están en «Asignado» (solo Asignado se solicita); se
// OMITEN sin 409 y son subconjunto de `sinRegistro`/`noEnviables`, igual que `noVigentes` (no suman dos veces).
export interface ResultadoSolicitudSoat { enviados: number; yaEnviados: number; autogestionados: number; sinRegistro: number; noVigentes: number; fueraDeAsignado: number }
// Épica #14713: `noAplica`/`verificar`/`sinFactura` = `pendiente` que la condición dejó fuera (NO cuentan en
// `noEnviables`); `excluidos[].id` = id del TRÁMITE de la petición.
export interface ResultadoSolicitudImpuestos {
  enviados: number; yaEnviados: number; noEnviables: number; noVigentes: number; fueraDeAsignado: number;
  noAplica: number; verificar: number; sinFactura: number; excluidos: ImpuestoExcluido[];
}
export interface ResultadoSolicitudAmbos { soat: ResultadoSolicitudSoat; impuestos: ResultadoSolicitudImpuestos }

// Filtros y paginación del listado (todo se resuelve en SQL: el cliente ya no trae todo a memoria).
export interface FiltrosListado extends FiltrosLote {
  buscar?: string; estados?: string[]; transitos?: string[]; ciudades?: string[];
  empresas?: string[]; soat?: string[]; impuesto?: string[];
  /** Autogestión de la empresa: 'si' = autogestiona SOAT E impuestos; 'no' = FLITO gestiona al menos uno. */
  autogestion?: 'si' | 'no';
  /** Fuente del trámite (HU #13070). Sin valor = todas; la ruta descarta los desconocidos. */
  fuente?: FuenteTramite;
  /**
   * Orden cronológico por fecha de creación. 'antiguos' primero es el orden de trabajo del gestor
   * (lo que lleva más tiempo esperando se atiende antes); 'recientes' es el default histórico.
   */
  orden?: OrdenListado;
  /** Alerta operativa del tablero. Excluyentes entre sí: un botón, un valor. */
  alerta?: AlertaOperativa;
  /**
   * Dos rangos independientes, ambos inclusivos por día (HU #11026). El de creación mide contra la
   * fecha de FLIT, no contra `created_at`: esta última es cuándo el sync ingirió la fila, y en la
   * carga masiva inicial todos los históricos comparten el mismo día.
   */
  creadoDesde?: string; creadoHasta?: string;
  aprobadoDesde?: string; aprobadoHasta?: string;
  /** Épica #15142: Todos (omitido) / Sí / No. */
  prenda?: FiltroPrenda;
  /** Épica #14821: ids de concesión (cabezas). Solo acota; no amplía filas. */
  concesiones?: number[];
  /** Épica #14821: trámites de compañías sin concesión (independientes). */
  sinConcesion?: boolean;
  page?: number; pageSize?: number;
}

export const ORDENES_LISTADO = ['recientes', 'antiguos'] as const;
export type OrdenListado = (typeof ORDENES_LISTADO)[number];
export const esOrdenListado = (v: unknown): v is OrdenListado =>
  typeof v === 'string' && (ORDENES_LISTADO as readonly string[]).includes(v);
/** `marca` (HU #13684): hora de la BD tomada en el mismo SELECT del COUNT; línea base del sondeo de novedades. */
export interface ListadoTramites { items: TramiteFila[]; total: number; page: number; pageSize: number; marca: string }
/** Épica #14821: `concesiones` = cabezas de red (solo padres). Vacío con alcance compañía. */
export interface FacetasTramites { estados: string[]; tramites: string[]; ciudades: string[]; transitos: string[]; concesiones: { id: number; nombre: string }[] }

export function proyeccion() {
  // Épica #14821: la columna «Concesión» y su join van en la misma proyección (R1: sobre `companiaId`).
  return conJoinsConcesion(db.select({
    concesion: expresionesConcesion().concesionNombre,
    // Campos que consume decidir() (compuerta) — mismos nombres que FilaCompuerta.
    tramiteId: flitoTramites.id,
    idFlit: flitoTramites.idFlit,
    fuente: flitoTramites.fuente,
    estadoTramite: flitoTramites.estado,
    // RN-13585-P: la placa es la del trámite, no la del vehículo (ver cabecera).
    placa: flitoTramites.plateComplete,
    companiaNombre: clients.name,
    soatAutogestionable: clients.soatAutogestionable,
    impuestosAutogestionable: clients.impuestosAutogestionable,
    // Épica #14713: el ORGANISMO autogestiona (sin vigencia `requiere_gestion`); independiente de la compañía.
    impuestosAutogestionadoOrganismo: organismoAutogestionaSql(flitoTramites.organismoCodigo),
    logisticaAutogestionable: clients.logisticaAutogestionable,
    logisticaDocEstado: flitoLogisticaDocumentos.estado,
    soatEstado: flitoSoat.estado,
    soatExcepcion: flitoSoat.excepcionAutogestion,
    soatValorPagado: flitoSoat.valorPagado,
    soatExtraccion: flitoSoat.extraccion,
    impuestoEstado: flitoImpuestos.estado,
    impuestoValorPagado: flitoImpuestos.valorPagado,
    impuestoMarcadoPorDiferencia: flitoImpuestos.marcadoPorDiferencia,
    impuestoExtraccion: flitoImpuestos.extraccion,
    // HU #10953: valor real del derecho de tránsito leído del recibo del organismo. Null mientras
    // ese trámite no tenga recibo cargado; la UI cae entonces al estimado.
    derechoValor: flitoDerechosTramite.valor,
    // Integración FLIT (Fase 8): estado crudo, datos del reporte y emparejamientos.
    flitEstado: flitoTramites.flitEstado,
    tipoTramite: flitoTramites.tipoTramite,
    ciudad: flitoTramites.ciudad,
    companiaId: flitoTramites.companiaId,
    companiaNit: flitoTramites.companiaNit,
    transitoNombreFlit: flitoTramites.transitoNombreFlit,
    facturaVentaFlitId: flitoTramites.facturaVentaFlitId,
    nombreGestor: flitoTramites.nombreGestor,
    correoGestor: flitoTramites.correoGestor,
    tienePrenda: flitoTramites.tienePrenda,
    prendaReferencia: flitoTramites.prendaReferencia,
    prendaAcreedor: flitoTramites.prendaAcreedor,
    fechaAprobacion: flitoTramites.fechaAprobacion,
    fechaCreacionFlit: flitoTramites.fechaCreacionFlit,
    creadoEn: flitoTramites.createdAt,
    // HU #11947: el tipo de documento del titular, dentro de `flit_raw`. La proyección ya sale
    // `from(flitoTramites)`, así que la columna está a mano y esto es una expresión más: cero joins,
    // cero consultas, cero migración. Sale de `expresionesFlitRaw` —la misma función que usan las
    // colas y los dos exports— para que la clave ligada y el descarte de lo no escalar en SQL sean
    // LOS MISMOS en las cuatro lecturas.
    tipoTitularFlit: expresionesFlitRaw(flitoTramites.flitRaw).tipo,
    // Extras de presentación.
    sincronizadoEn: flitoTramites.sincronizadoEn,
    organismoAlias: organismosTransitoConfig.alias,
    organismoCodigo: flitoTramites.organismoCodigo,
    vin: vehicles.vin,
    marca: vehicles.brand,
    linea: vehicles.model,
    tipoVehiculo: vehicles.tipoVehiculo,
    claseFlit: vehicles.vehicleClass, // Bug #15272: solo la usa el export; `aFila` no la publica.
    tipoServicio: vehicles.tipoServicio,
    // Épica #14713: lo que falta para la condición del impuesto (`tipoServicio` y `facturaVentaFlitId` ya están).
    // El EXISTS es subconsulta en el SELECT: no multiplica filas ni toca los joins.
    cilindraje: vehicles.cilindraje,
    claseEnListaBlanca: claseEnListaBlancaSql(vehicles.vehicleClass),
    soatId: flitoSoat.id,
    soatProveedorId: flitoSoat.proveedorSoatId,
    // HU #14354 (R21): el nombre sale del padre; el SLA, del perfil SOAT.
    soatProveedorNombre: flitoProveedores.nombre,
    soatSlaHoras: flitoProveedoresSoat.slaHoras,
    soatEnviadoEn: flitoSoat.enviadoEn,
    soatPagadoEn: flitoSoat.pagadoEn,
    soatMotivoRechazo: flitoSoat.motivoRechazo,
    impuestoId: flitoImpuestos.id,
    impuestoExtraccionFacturaVenta: flitoImpuestos.extraccionFacturaVenta,
    impuestoValorLiquidado: flitoImpuestos.valorLiquidado,
    impuestoEnviadoEn: flitoImpuestos.enviadoEn,
    impuestoPagadoEn: flitoImpuestos.pagadoEn,
    // SLA del organismo del trámite. Es el mismo que el del impuesto (ambos salen del organismo
    // resuelto al sincronizar), así que se aprovecha el join que ya existe en vez de añadir otro.
    impuestoSlaHoras: organismosTransitoConfig.flitoSlaHoras,
    impuestoMotivoRechazo: flitoImpuestos.motivoRechazo,
    ...CAMPOS_LOTE_FILA, // Épica #14782: `lote` y `asignadoDesde` de la fila
  }).from(flitoTramites).$dynamic()
    // leftJoin (no inner): compañía y secretaría pueden faltar (empresa inexistente / sin emparejar);
    // el trámite se muestra igual, con su indicador. El vehículo siempre existe (se upserta por VIN).
    .leftJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(organismosTransitoConfig, eq(flitoTramites.organismoCodigo, organismosTransitoConfig.codigo))
    .leftJoin(flitoSoat, eq(flitoTramites.soatId, flitoSoat.id))
    .leftJoin(flitoProveedoresSoat, eq(flitoSoat.proveedorSoatId, flitoProveedoresSoat.id))
    .leftJoin(flitoProveedores, eq(flitoSoat.proveedorSoatId, flitoProveedores.id))
    .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, flitoTramites.id))
    .leftJoin(flitoDerechosTramite, eq(flitoDerechosTramite.tramiteId, flitoTramites.id))
    // Estado logístico de la LT (tracking): a lo sumo una por trámite (unique tramite+tipo).
    .leftJoin(flitoLogisticaDocumentos, and(eq(flitoLogisticaDocumentos.tramiteId, flitoTramites.id), eq(flitoLogisticaDocumentos.tipo, 'licencia_transito'))),
    flitoTramites.companiaId);
}

export type FilaCruda = Awaited<ReturnType<ReturnType<typeof proyeccion>['where']>>[number];

/**
 * Solicitado hace más de lo que aguanta el SLA. Sirve igual a SOAT (SLA del proveedor) y a impuestos
 * (SLA del organismo): ambos usan el mismo estado 'solicitado' y la misma cuenta desde `enviadoEn`.
 * Sin SLA configurado no hay estancamiento posible.
 */
function estancadoPorAns(estado: string | null, enviadoEn: Date | null): boolean {
  if (estado !== 'solicitado' || !enviadoEn) return false;
  return (Date.now() - enviadoEn.getTime()) / 3_600_000 > ANS_OPERATIVO.SIN_GESTION_HORAS;
}

/** HU #14293: número, fecha y avalúo se muestran en el Excel y no deciden: no entran en la coincidencia. */
const CLAVES_DOCUMENTO_FACTURA: ReadonlySet<string> = new Set(Object.values(CampoDocumentoFacturaImpuesto));

export function coincidenciaDe(extraccion: unknown): number | null {
  if (!extraccion || typeof extraccion !== 'object') return null;
  const confianzas = Object.entries(extraccion as Record<string, { confianza?: number } | undefined>)
    .filter(([clave]) => !CLAVES_DOCUMENTO_FACTURA.has(clave))
    .map(([, c]) => c)
    .filter((c): c is { confianza: number } => Boolean(c) && typeof c!.confianza === 'number')
    .map((c) => c.confianza);
  return confianzas.length ? Math.min(...confianzas) : null;
}

const num = (v: string | null): number | null => (v === null ? null : Number(v));

function condicionFila(f: FilaCruda): Pick<FilaImpuesto, 'condicion' | 'motivoCondicion' | 'cilindraje'> {
  const { condicion, motivo } = condicionDeFila(f);
  return { condicion, motivoCondicion: motivo, cilindraje: f.cilindraje ?? null };
}

export function aFila(f: FilaCruda, compradores: Omit<Comprador, 'tipoDocumento'>[]): TramiteFila {
  // decidir() (compuerta) exige autogestión booleana; sin compañía emparejada, se asume false.
  const veredicto = decidir({ ...f, soatAutogestionable: f.soatAutogestionable ?? false, impuestosAutogestionable: f.impuestosAutogestionable ?? false, companiaNombre: f.companiaNombre ?? '' });
  // HU #11947. El tipo lo afirma el TRÁMITE (`flit_raw->>'tipo'`) y se cuelga de cada uno de sus
  // compradores: la lectura de `flito_compradores` no lo trae, y la columna homónima de esa tabla
  // sigue a 0 de 7 052 para las filas del sync. El código va RESUELTO (`CC`/`NIT`/`PP`/`CE`), nunca
  // el crudo de FLIT: la tabla que traduce tiene una sola copia en el repo (AC6).
  const tipoDocumento = clasificacionDeTipoFlit(f.tipoTitularFlit)?.claseId ?? null;
  const orden: Comprador[] = [...compradores]
    .sort((a, b) => a.orden - b.orden)
    .map((c) => ({ ...c, tipoDocumento }));
  const principal = orden[0] ?? null;
  const asignado = (f.flitEstado ?? '').trim().toLowerCase() === 'asignado';
  // Semáforo de gestión: gris si la empresa autogestiona SOAT e impuestos; si no, rojo/amarillo/verde
  // según cuántos de los dos estén resueltos (pagado o no_aplica, según la compuerta).
  const autogestionadaTotal = (f.soatAutogestionable ?? false) && (f.impuestosAutogestionable ?? false);
  const semaforo: SemaforoTramite = autogestionadaTotal ? 'autogestionada'
    : (veredicto.soatResuelto && veredicto.impuestosResueltos) ? 'verde'
      : (veredicto.soatResuelto || veredicto.impuestosResueltos) ? 'amarillo'
        : 'rojo';
  return {
    tramiteId: f.tramiteId,
    idFlit: f.idFlit,
    fuente: f.fuente,
    // El listado la rellena en una tanda aparte; el detalle de un trámite suelto no la necesita.
    excepcionesAutogestion: [],
    semaforo,
    estado: f.flitEstado ?? f.estadoTramite ?? '—',
    vigenciaTramite: vigenciaTramite(f.estadoTramite, f.flitEstado),
    asignado,
    habilitaSoportes: habilitaSoportes(f.flitEstado),
    tipoTramite: f.tipoTramite,
    ciudad: f.ciudad,
    fechaAprobacion: f.fechaAprobacion ? f.fechaAprobacion.toISOString() : null,
    // Respaldo a created_at: los trámites anteriores a que FLIT empezara a reportar fechaCreacion
    // no la tienen, y quedarse sin fecha los dejaría fuera de todo orden e indicador.
    fechaCreacion: (f.fechaCreacionFlit ?? f.creadoEn)?.toISOString() ?? null,
    // Valor real del derecho; null = todavía no hay recibo y la UI muestra el estimado.
    derechoTramiteValor: f.derechoValor === null ? null : Number(f.derechoValor),
    companiaNombre: f.companiaNombre,
    concesion: f.concesion ?? null,
    empresaExiste: f.companiaId !== null,
    empresaNit: f.companiaNit,
    organismoNombre: f.transitoNombreFlit ?? f.organismoAlias,
    secretariaEmparejada: f.organismoCodigo !== null,
    transitoNombre: f.transitoNombreFlit,
    facturaVentaFlitId: f.facturaVentaFlitId,
    nombreGestor: f.nombreGestor,
    correoGestor: f.correoGestor,
    ...prendaDeColumnas(f.tienePrenda, f.prendaReferencia, f.prendaAcreedor),
    vehiculo: { vin: f.vin, placa: f.placa, marca: f.marca, linea: f.linea, tipoVehiculo: f.tipoVehiculo, tipoServicio: f.tipoServicio },
    compradorPrincipal: principal,
    compradores: orden,
    soat: f.soatId ? {
      id: f.soatId, estado: f.soatEstado!, proveedorSoatId: f.soatProveedorId, proveedorSoatNombre: f.soatProveedorNombre,
      valorPagado: num(f.soatValorPagado), enviadoEn: f.soatEnviadoEn ? f.soatEnviadoEn.toISOString() : null,
      pagadoEn: f.soatPagadoEn ? f.soatPagadoEn.toISOString() : null,
      estancado: estancadoPorAns(f.soatEstado, f.soatEnviadoEn), motivoRechazo: f.soatMotivoRechazo,
    } : null,
    soatAutogestionado: f.soatAutogestionable ?? false,
    impuesto: f.impuestoId ? {
      id: f.impuestoId, estado: f.impuestoEstado!, tieneFacturaVenta: f.facturaVentaFlitId !== null,
      coincidenciaFacturaVenta: coincidenciaDe(f.impuestoExtraccionFacturaVenta),
      valorLiquidado: num(f.impuestoValorLiquidado), valorPagado: num(f.impuestoValorPagado),
      marcadoPorDiferencia: f.impuestoMarcadoPorDiferencia ?? false,
      enviadoEn: f.impuestoEnviadoEn ? f.impuestoEnviadoEn.toISOString() : null,
      pagadoEn: f.impuestoPagadoEn ? f.impuestoPagadoEn.toISOString() : null,
      estancado: estancadoPorAns(f.impuestoEstado, f.impuestoEnviadoEn),
      motivoRechazo: f.impuestoMotivoRechazo,
      ...condicionFila(f),
    } : null,
    impuestosAutogestionado: f.impuestosAutogestionable ?? false,
    impuestosAutogestionadoOrganismo: f.impuestosAutogestionadoOrganismo ?? false,
    soatResuelto: veredicto.soatResuelto,
    impuestosResueltos: veredicto.impuestosResueltos,
    listoParaEntregar: veredicto.habilitado,
    ...loteDeFila(f),
    valorSoat: veredicto.valorSoat,
    valorImpuesto: veredicto.valorImpuesto,
    sincronizadoEn: f.sincronizadoEn.toISOString(),
    // Logística: aplica solo a trámites aprobados de compañías que FLITO gestiona. 'pendiente' = aún
    // sin recoger (LT no escaneada); si ya hay LT, su estado real de la cadena.
    logistica: ((f.flitEstado ?? '').trim().toLowerCase() === 'aprobado' && f.companiaId !== null && !(f.logisticaAutogestionable ?? false))
      ? { estado: f.logisticaDocEstado ?? 'pendiente' }
      : null,
  };
}

/**
 * Traduce una alerta operativa a SQL (Feature #10942 §5.2).
 *
 * Se exporta para que el tablero cuente EXACTAMENTE lo mismo que devuelve el listado: si cada uno
 * escribiera su propio predicado, la tarjeta diría 12 y la tabla mostraría 9, y nadie sabría cuál
 * de los dos miente.
 *
 * Ojo con los joins: `soat_sin_gestion` depende de `flito_proveedores_soat` y
 * `impuesto_sin_gestion` de `organismos_transito_config`. Toda consulta que use estas condiciones
 * debe incluirlos, o Postgres falla con «missing FROM-clause entry».
 */
/**
 * Estados de FLIT en los que el trámite ya está en manos del organismo, esperando su aprobación.
 *
 * El ciclo real es: Borrador → Enviado a OT → Asignado → Entregado → **Aprobado**, siendo Aprobado
 * el estado objetivo, el último. Los estados pueden retroceder: un trámite Entregado que se Rechaza
 * se subsana y vuelve a Entregado para nueva revisión. Por eso Rechazado también cuenta: un
 * rechazado sin subsanar es justo el cuello de botella que la alerta debe destapar.
 *
 * Antes esto era una lista de EXCLUSIÓN —todo lo que no estuviera Aprobado, Anulado o Abortado—,
 * pensada para que un estado nuevo del catálogo abierto de FLIT apareciera en la alerta en vez de
 * desaparecer en silencio. El efecto real era el contrario del que Operaciones necesita: metía
 * Borradores y Asignados, que todavía no han llegado al organismo y cuya demora no es suya. La
 * alerta mide demora DEL ORGANISMO, así que la lista pasa a ser de inclusión.
 *
 * En minúsculas y sin espacios, como se comparan. `sql.join` con parámetros individuales, no un
 * array de JS: `= ANY(${array})` falla en tiempo de ejecución con «op ANY/ALL (array) requires
 * array on right side», y ningún test con drizzle mockeado lo detecta.
 */
const ESTADOS_ESPERANDO_APROBACION = ['entregado', 'rechazado'] as const;
const sqlEstadosEsperandoAprobacion = () =>
  sql.join(ESTADOS_ESPERANDO_APROBACION.map((e) => sql`${e}`), sql`, `);

/** `diasBorrador` = el umbral `dias_borrador_abandonado` vigente (`diasBorradorAbandonado()`, RN-TRA-B2). */
export function condicionAlerta(alerta: AlertaOperativa, diasBorrador: number = ANS_OPERATIVO.BORRADOR_DIAS): SQL {
  // Antigüedad del trámite: la fecha de FLIT, con la de ingesta como respaldo.
  const nacimiento = sql`COALESCE(${flitoTramites.fechaCreacionFlit}, ${flitoTramites.createdAt})`;
  // make_interval en vez de concatenar texto: `$1 || ' days'` deja el tipo del parámetro ambiguo.
  // ANS único de gestión: el mismo retraso se pinta igual venga del proveedor que venga (HU #11024).
  const horasSinGestion = ANS_OPERATIVO.SIN_GESTION_HORAS;

  switch (alerta) {
    case 'borrador_5d':
      // RN-TRA-B1/B2: la regla única de borrador abandonado, la misma de la Torre (`flito-tramites.borrador.ts`).
      return BORRADOR_ABANDONADO(diasBorrador);
    case 'sin_aprobar_ans':
      // Solo lo que está en manos del organismo: Entregado (esperando revisión) y Rechazado
      // (devuelto y aún sin subsanar).
      //
      // Ya no se filtra además por `fecha_aprobacion IS NULL`. Ese guardia existía para compensar la
      // lista de exclusión; con la de inclusión no aporta nada y sí puede quitar de la vista un
      // trámite que se aprobó y luego retrocedió a Entregado —conserva su fecha de aprobación pero
      // vuelve a estar esperando—, que es precisamente uno de los que hay que destapar.
      return sql`LOWER(TRIM(COALESCE(${flitoTramites.flitEstado}, ''))) IN (${sqlEstadosEsperandoAprobacion()})
        AND ${nacimiento} < NOW() - make_interval(days => ${ANS_OPERATIVO.SIN_APROBAR_DIAS})`;
    case 'soat_sin_gestion':
      // Épica #14707: el SOAT que sigue abierto por un vivo no se alerta desde el trámite muerto que lo compartía.
      return sql`${flitoSoat.estado} = 'solicitado' AND ${flitoSoat.enviadoEn} IS NOT NULL AND ${TRAMITE_VIVO()}
        AND ${flitoSoat.enviadoEn} < NOW() - make_interval(hours => ${horasSinGestion})`;
    case 'impuesto_sin_gestion':
      return sql`${flitoImpuestos.estado} = 'solicitado' AND ${flitoImpuestos.enviadoEn} IS NOT NULL AND ${TRAMITE_VIVO()}
        AND ${flitoImpuestos.enviadoEn} < NOW() - make_interval(hours => ${horasSinGestion})`;
  }
}

// Traduce los filtros del listado a condiciones SQL. `buscar` es una búsqueda global (id FLIT, placa,
// VIN, nombre/documento del comprador; placa/VIN toleran guiones).
//
// La maestra muestra los trámites en TODOS los estados (Feature #10940 §3.1). Antes arrancaba con
// `notInArray(estado, TERMINADOS)`, que además de esconder anulados y rechazados a propósito escondía
// en silencio los que no tienen equivalente en el enum interno: `estado` es nullable y
// `NULL NOT IN (...)` evalúa a NULL, no a true, así que Borrador y Enviado a OT desaparecían del
// listado, del contador y de las facetas sin que nada lo delatara.
/** Solo la alerta de borrador lee el umbral: el resto de listados no paga la consulta. */
export const umbralBorradorDe = async (alerta?: AlertaOperativa | null): Promise<number | undefined> =>
  (alerta === 'borrador_5d' ? diasBorradorAbandonado() : undefined);

export function construirCondiciones(f: FiltrosListado, diasBorrador?: number): SQL[] {
  // HU #13946 (AC2): un trámite retenido (cliente inactivo) no sale en la bandeja, ni en su conteo ni en novedades.
  const conds: SQL[] = [sql`NOT ${flitoTramites.retenido}`];

  const termino = f.buscar?.trim();
  if (termino) {
    const patron = `%${termino.toUpperCase().replace(/[\s-]/g, '')}%`;
    const patronTexto = `%${termino.toUpperCase()}%`;
    const compradorMatch = db.select({ id: flitoCompradores.tramiteId }).from(flitoCompradores)
      .where(or(
        sql`UPPER(${flitoCompradores.nombreCompleto}) LIKE ${patronTexto}`,
        sql`UPPER(${flitoCompradores.numeroDocumento}) LIKE ${patronTexto}`,
      ));
    conds.push(or(
      sql`UPPER(${flitoTramites.idFlit}) LIKE ${patronTexto}`,
      sql`UPPER(REPLACE(${flitoTramites.plateComplete}, '-', '')) LIKE ${patron}`, // RN-13585-P: la que se muestra
      sql`UPPER(${vehicles.vin}) LIKE ${patron}`,
      inArray(flitoTramites.id, compradorMatch),
    )!);
  }
  // Filtros multiselect: cualquiera de los valores seleccionados coincide (IN).
  // RN-13091-AC7 (HU #13091, AC7): un trámite revocado en FLIT 2 es anulado en FLITO y conserva
  // «Revocado» como estado de origen, así que filtrar por «Anulado» también trae los revocados.
  // Expansión de un solo sentido: elegir solo «Revocado» trae solo los revocados (la opción sigue
  // en las facetas), ningún otro estado cambia, y si vienen los dos no se duplica.
  // Épica #14707 (D7): «Anulado» trae también los abortados (los tres son el mismo trámite muerto en FLITO).
  if (f.estados?.length) {
    const estados = f.estados.includes('Anulado')
      ? [...new Set([...f.estados, 'Revocado', 'Abortado'])] : f.estados;
    conds.push(inArray(flitoTramites.flitEstado, estados));
  }
  if (f.ciudades?.length) conds.push(inArray(flitoTramites.ciudad, f.ciudades));
  // Tránsito por el nombre mostrado (el Transito crudo de FLIT; alias solo como respaldo).
  if (f.transitos?.length) {
    conds.push(or(...f.transitos.map((t) => sql`COALESCE(${flitoTramites.transitoNombreFlit}, ${organismosTransitoConfig.alias}) = ${t}`))!);
  }
  // Empresa gestora: multiselect por NIT de la CompaniaGestora (el trámite guarda el NIT crudo).
  if (f.empresas?.length) conds.push(inArray(flitoTramites.companiaNit, f.empresas));
  // Autogestión: mismo criterio que el semáforo 'autogestionada' (SOAT E impuestos autogestionados).
  // 'no' incluye trámites sin empresa emparejada (flags NULL → no autogestiona).
  if (f.autogestion === 'si' || f.autogestion === 'no') {
    const ambos = sql`COALESCE(${clients.soatAutogestionable}, false) AND COALESCE(${clients.impuestosAutogestionable}, false)`;
    conds.push(f.autogestion === 'si' ? ambos : sql`NOT (${ambos})`);
  }
  // Fuente (HU #13070): columna de la propia tabla, así que vale igual en la página y en el conteo.
  if (f.fuente) conds.push(eq(flitoTramites.fuente, f.fuente));
  const filtroPrenda = condicionFiltroPrenda(f.prenda);
  if (filtroPrenda) conds.push(filtroPrenda);
  // Los valores llegan como texto libre del cliente; se castean al enum de la columna (drizzle es estricto).
  if (f.soat?.length) conds.push(inArray(flitoSoat.estado, f.soat as Array<(typeof flitoSoat.estado.enumValues)[number]>));
  if (f.impuesto?.length) conds.push(inArray(flitoImpuestos.estado, f.impuesto as Array<(typeof flitoImpuestos.estado.enumValues)[number]>));
  if (f.alerta) conds.push(condicionAlerta(f.alerta, diasBorrador));
  // Inclusivos por día: `<= hasta::date + 1 day` en vez de `<= hasta`, que dejaría fuera todo lo
  // ocurrido ese mismo día después de medianoche.
  const nacimiento = sql`COALESCE(${flitoTramites.fechaCreacionFlit}, ${flitoTramites.createdAt})`;
  if (f.creadoDesde) conds.push(sql`${nacimiento} >= ${f.creadoDesde}::date`);
  if (f.creadoHasta) conds.push(sql`${nacimiento} < ${f.creadoHasta}::date + INTERVAL '1 day'`);
  if (f.aprobadoDesde) conds.push(sql`${flitoTramites.fechaAprobacion} >= ${f.aprobadoDesde}::date`);
  if (f.aprobadoHasta) conds.push(sql`${flitoTramites.fechaAprobacion} < ${f.aprobadoHasta}::date + INTERVAL '1 day'`);
  // Épica #14821: «Concesión» sobre la compañía del trámite (R1: `companiaId` está en SQL). Solo acota.
  const filtroConcesion = condicionConcesion({ concesiones: f.concesiones, sinConcesion: f.sinConcesion }, flitoTramites.companiaId);
  if (filtroConcesion) conds.push(filtroConcesion);
  conds.push(...condicionesLote(f)); // Épica #14782
  return conds;
}

// COUNT del listado (joins 1-0..1 → count(distinct) exacto), compartido con las novedades (HU #13684). `marca`:
// hora de la BD en UTC con µs. El proveedor lo pide la alerta `soat_sin_gestion` («missing FROM-clause entry»).
// Épica #14782: los joins del filtro, aplicables a cualquier SELECT dinámico sobre `flito_tramites`; el conteo y la
// selección «todo el filtro» del lote (`idsListado`) los comparten.
function conJoinsListado<Q extends PgSelect>(q: Q) {
  // Épica #14821: el filtro «Concesión» referencia el espejo de la jerarquía, así que el conteo lo une
  // también (1:1, no multiplica filas). Sin esto, cualquier filtro de concesión daba 500.
  return conJoinsConcesion(q
    .leftJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(organismosTransitoConfig, eq(flitoTramites.organismoCodigo, organismosTransitoConfig.codigo))
    .leftJoin(flitoSoat, eq(flitoTramites.soatId, flitoSoat.id))
    .leftJoin(flitoProveedoresSoat, eq(flitoSoat.proveedorSoatId, flitoProveedoresSoat.id))
    .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, flitoTramites.id)), flitoTramites.companiaId);
}
export const conteoBase = () => conJoinsListado(db.select({
  total: sql<number>`count(distinct ${flitoTramites.id})::int`,
  marca: sql<string>`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
}).from(flitoTramites).$dynamic());
/** Épica #14782: ids del listado con los mismos joins que el filtro (universo «todo el filtro» del lote). */
export const idsListado = () => conJoinsListado(db.select({ id: flitoTramites.id }).from(flitoTramites).$dynamic());

/**
 * Orden del listado y del export (Bug #15272). Se ordena por la fecha de FLIT con created_at de respaldo, igual que la
 * columna que se muestra; el desempate por id evita que dos trámites con la misma fecha bailen entre páginas.
 */
export function ordenDelListado(orden?: OrdenListado): SQL[] {
  const clave = sql`COALESCE(${flitoTramites.fechaCreacionFlit}, ${flitoTramites.createdAt})`;
  return orden === 'antiguos' ? [asc(clave), asc(flitoTramites.id)] : [desc(clave), desc(flitoTramites.id)];
}

/**
 * Listado paginado de la tabla unificada. Filtros y paginación se resuelven EN SQL (LIMIT/OFFSET +
 * COUNT); el cliente ya no descarga todos los trámites. Devuelve la página + el total para paginar.
 */
export async function listar(filtros: FiltrosListado = {}, alcance: AlcanceResuelto = { enlace: 'ninguno' }): Promise<ListadoTramites> {
  const page = Math.max(1, Math.floor(filtros.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(filtros.pageSize ?? 50)));
  const conds = construirCondiciones(filtros, await umbralBorradorDe(filtros.alerta));
  // HU #13426 (AC2): la condición de alcance va en las condiciones COMPARTIDAS por página y COUNT.
  const porAlcance = condicionAlcanceTramites(alcance);
  if (porAlcance) conds.push(porAlcance);

  // Total con los mismos joins que gobiernan los filtros; `marca` sale en la misma sentencia (HU #13684).
  const countRows = await conteoBase().where(and(...conds));
  const total = Number(countRows[0]?.total ?? 0);

  const rows = await proyeccion().where(and(...conds))
    .orderBy(...ordenDelListado(filtros.orden)).limit(pageSize).offset((page - 1) * pageSize);
  const marca = String(countRows[0]?.marca ?? '');
  if (rows.length === 0) return { items: [], total, page, pageSize, marca };

  const ids = rows.map((r) => r.tramiteId);
  const compradoresRows = await db.select({
    tramiteId: flitoCompradores.tramiteId, nombreCompleto: flitoCompradores.nombreCompleto,
    numeroDocumento: flitoCompradores.numeroDocumento, correo: flitoCompradores.correo,
    celular: flitoCompradores.celular, direccion: flitoCompradores.direccion,
    orden: flitoCompradores.orden, porcentajeParticipacion: flitoCompradores.porcentajeParticipacion,
  }).from(flitoCompradores).where(inArray(flitoCompradores.tramiteId, ids));

  // Sin `tipoDocumento`: ese no sale de `flito_compradores` sino del `flit_raw` del TRÁMITE, y lo
  // cuelga `aFila`, que es quien tiene la fila del trámite delante. El `Omit` no es cosmético — es
  // lo que impide que alguien complete el DTO aquí con la columna homónima de la tabla, que está a
  // 0 de 7 052 para las filas del sync y dejaría la pantalla vacía sin que nada fallara.
  const porTramite = new Map<string, Omit<Comprador, 'tipoDocumento'>[]>();
  for (const c of compradoresRows) {
    // Nullable desde el Feature #11912: `flito_compradores` cuelga del trámite O del SOAT del canal
    // Cliente. La consulta ya filtró por trámite, así que aquí no cae ninguna fila del canal.
    if (!c.tramiteId) continue;
    const lista = porTramite.get(c.tramiteId) ?? [];
    lista.push({
      nombreCompleto: c.nombreCompleto, numeroDocumento: c.numeroDocumento, correo: c.correo,
      celular: c.celular, direccion: c.direccion, orden: c.orden, porcentajeParticipacion: c.porcentajeParticipacion,
    });
    porTramite.set(c.tramiteId, lista);
  }

  // Excepciones de autogestión vigentes (HU #10980), en una tanda: la fila necesita saber qué se
  // desbloqueó para pintar el chip y ofrecer revocar. Logística no tiene registro propio, así que
  // esta es la única forma de saberlo.
  const excRows = await db.select({
    tramiteId: flitoExcepcionesAutogestion.tramiteId,
    concepto: flitoExcepcionesAutogestion.concepto,
  }).from(flitoExcepcionesAutogestion)
    .where(and(
      inArray(flitoExcepcionesAutogestion.tramiteId, ids),
      isNull(flitoExcepcionesAutogestion.revocadoEn),
    ));

  const excPorTramite = new Map<string, string[]>();
  for (const e of excRows) {
    const lista = excPorTramite.get(e.tramiteId) ?? [];
    lista.push(e.concepto);
    excPorTramite.set(e.tramiteId, lista);
  }

  return {
    items: rows.map((r) => ({
      ...aFila(r, porTramite.get(r.tramiteId) ?? []),
      excepcionesAutogestion: excPorTramite.get(r.tramiteId) ?? [],
    })),
    total, page, pageSize, marca,
  };
}

/**
 * Valores distintos para poblar los dropdowns de filtro (el cliente ya no ve el dataset completo).
 *
 * Sin exclusión de estados, en espejo del listado: si la tabla muestra los trámites en todos los
 * estados, ofrecer un desplegable que no incluye Borrador ni los terminados deja al usuario sin
 * forma de filtrar justo lo que sí está viendo.
 */
export async function facetas(alcance: AlcanceResuelto = { enlace: 'ninguno' }): Promise<FacetasTramites> {
  // HU #13426 (AC7): las listas de apoyo salen del universo del alcance, no de la tabla entera.
  // HU #13946: tampoco cuentan los retenidos (la bandeja no los muestra, `construirCondiciones`).
  const a = and(sql`NOT ${flitoTramites.retenido}`, condicionAlcanceTramites(alcance));
  const [estados, tramites, ciudades, transitos] = await Promise.all([
    db.selectDistinct({ v: flitoTramites.flitEstado }).from(flitoTramites).where(and(sql`${flitoTramites.flitEstado} is not null`, a)),
    db.selectDistinct({ v: flitoTramites.tipoTramite }).from(flitoTramites).where(and(sql`${flitoTramites.tipoTramite} is not null`, a)),
    db.selectDistinct({ v: flitoTramites.ciudad }).from(flitoTramites).where(and(sql`${flitoTramites.ciudad} is not null`, a)),
    db.selectDistinct({ v: sql<string | null>`COALESCE(${flitoTramites.transitoNombreFlit}, ${organismosTransitoConfig.alias})` })
      .from(flitoTramites).leftJoin(organismosTransitoConfig, eq(flitoTramites.organismoCodigo, organismosTransitoConfig.codigo))
      .where(a),
  ]);
  const vals = (rows: { v: string | null }[]) => rows.map((r) => r.v).filter((v): v is string => !!v).sort();
  // Épica #14821 (D4): cabezas de concesión del universo del alcance. Con alcance compañía no se ofrecen.
  const concesiones = alcance.enlace === 'compania'
    ? []
    : (await conJoinsConcesion(db.selectDistinct({ id: expresionesConcesion().concesionId, nombre: expresionesConcesion().concesionNombre })
        .from(flitoTramites).$dynamic(), flitoTramites.companiaId).where(a) as { id: number | null; nombre: string | null }[])
      .filter((c): c is { id: number; nombre: string } => c.id != null && !!c.nombre)
      .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
  return { estados: vals(estados), tramites: vals(tramites), ciudades: vals(ciudades), transitos: vals(transitos), concesiones };
}

/**
 * Los trámites del lote, con sus TRES anclas, para el ZIP mixto de soportes (HU #11910, AC4).
 *
 * ── Por qué aquí no hay predicado de frontera y eso es correcto ──────────────────────────────────
 *
 * Esta pantalla es de Operaciones: `listar()` no aplica ninguna frontera —ni proveedor ni organismo—
 * porque quien despacha ve el parque entero. La frontera de ESTA superficie es la FUNCIÓN, y la
 * aplica la ruta con `exigirFuncion('tramites.soportes.descargar')` (de partida, solo `admin`). Es
 * la diferencia que obliga a que sean tres rutas y no un endpoint parametrizado: unificarlas
 * exigiría una guarda con la unión de las tres funciones y empujar la comprobación al cuerpo del
 * handler, que es donde se olvida.
 *
 * ── Las tres anclas, y una que NO es la que parece ───────────────────────────────────────────────
 *
 * `facturaVentaFlitId` sale de `flito_tramites` —es la factura que emite FLIT, en su S3—, `impuestoId`
 * del registro de impuesto del trámite y `soatId` de la columna del propio trámite. Ojo con el
 * homónimo: el `factura_venta` que cuelga de `soat_id` en `flito_soportes` es OTRA cosa (el adjunto
 * que sube el cliente al radicar) y no entra por ninguna de las tres — el catálogo del ZIP es
 * `TipoSoporteZip`, no `TipoSoporte`.
 *
 * `leftJoin` en los tres casos: un trámite sin impuesto, sin SOAT o sin factura SALE igual, solo que
 * sin esa ancla. Un `innerJoin` lo borraría del lote en silencio.
 *
 * El organismo se lee del `leftJoin` con la configuración —`flito_tramites.organismo_codigo` es
 * nullable cuando el cruce por nombre no encontró la secretaría—, así que el nombre puede caer a
 * `SIN-ORGANISMO`, que es lo que el AC5 prevé.
 */
export async function registrosZipTramites(ids: string[], alcance: AlcanceResuelto = { enlace: 'ninguno' }): Promise<RegistroZip[]> {
  if (ids.length === 0) return [];
  const filas = await db.select({
    id: flitoTramites.id,
    createdAt: flitoTramites.createdAt,
    placa: vehicles.plate,
    organismoAlias: organismosTransitoConfig.alias,
    organismoCodigo: flitoTramites.organismoCodigo,
    soatId: flitoTramites.soatId,
    impuestoId: flitoImpuestos.id,
    facturaVentaFlitId: flitoTramites.facturaVentaFlitId,
    // Bug #13230: la factura de un trámite de FLIT 2 se pide al puerto de FLIT 2.
    fuente: flitoTramites.fuente,
    idFlit2: flitoTramites.idFlit2,
  }).from(flitoTramites)
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(organismosTransitoConfig, eq(flitoTramites.organismoCodigo, organismosTransitoConfig.codigo))
    .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, flitoTramites.id))
    // HU #13426: un id fuera del alcance se OMITE sin avisar (sin oráculo), como `certificados-zip`.
    .where(and(inArray(flitoTramites.id, ids), condicionAlcanceTramites(alcance)));

  return filas.map((f) => ({
    registroId: f.id,
    placa: f.placa,
    organismoAlias: f.organismoAlias,
    organismoCodigo: f.organismoCodigo,
    createdAt: f.createdAt,
    soatId: f.soatId,
    impuestoId: f.impuestoId,
    facturaVentaFlitId: f.facturaVentaFlitId,
    fuente: f.fuente ?? null,
    idFlit2: f.idFlit2 ?? null,
  }));
}

/**
 * Solicita SOAT: envía al gestor los seleccionados fijando el proveedor. Deduplica por SOAT — dos
 * trámites del mismo VIN comparten registro (RN-01), así que se envía una sola vez.
 */
export async function solicitarSoat(tramiteIds: string[], proveedorSoatId: string, ctx: TramitesCtx): Promise<ResultadoSolicitudSoat> {
  const tramites = await db.select({
    soatId: flitoTramites.soatId, soatAutogestionable: clients.soatAutogestionable, estado: flitoTramites.estado,
    flitEstado: flitoTramites.flitEstado,
  }).from(flitoTramites)
    .innerJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .where(inArray(flitoTramites.id, tramiteIds));

  let autogestionados = 0;
  let sinRegistro = 0;
  let noVigentes = 0;
  let fueraDeAsignado = 0;
  const soatIds = new Set<string>();
  for (const t of tramites) {
    // Épica #14707 (TL): un trámite muerto se OMITE del lote (no habilitado: cuenta como sin registro), sin 409.
    if (tramiteMuerto(t.estado)) { sinRegistro += 1; noVigentes += 1; continue; }
    // Bug #15126: solo se solicita en Asignado; fuera de él se omite sin 409 (no habilitado: cuenta como sin registro).
    if (!habilitaSoportes(t.flitEstado)) { sinRegistro += 1; fueraDeAsignado += 1; continue; }
    if (t.soatAutogestionable) { autogestionados += 1; continue; }
    if (!t.soatId) { sinRegistro += 1; continue; }
    soatIds.add(t.soatId);
  }

  // Desde Gestión Trámites el proveedor sigue siendo obligatorio: la contingencia (HU #11152) se
  // opera desde el módulo SOAT, que es donde se ve de quién se retoma cada registro. Aquí solo se
  // adapta la forma de la llamada, sin cambiar el comportamiento.
  const { enviados, yaEnviados } = await enviarSoat([...soatIds], soatCtx(ctx), { proveedorSoatId });
  return { enviados: enviados.length, yaEnviados: yaEnviados.length, autogestionados, sinRegistro, noVigentes, fueraDeAsignado };
}

/**
 * Solicita impuestos: envía los que ya tienen factura de venta (Pendiente) y reporta los que aún no la
 * tienen o no aplican, en vez de bloquear toda la acción.
 */
export async function solicitarImpuestos(tramiteIds: string[], ctx: TramitesCtx): Promise<ResultadoSolicitudImpuestos> {
  const tramites = await db.select({
    tramiteId: flitoTramites.id, idFlit: flitoTramites.idFlit, placa: vehicles.plate,
    impuestoId: flitoImpuestos.id, impuestoEstado: flitoImpuestos.estado, estado: flitoTramites.estado,
    flitEstado: flitoTramites.flitEstado,
  }).from(flitoTramites)
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, flitoTramites.id))
    .where(inArray(flitoTramites.id, tramiteIds));

  const enviables: string[] = [];
  let noEnviables = 0;
  let noVigentes = 0;
  let fueraDeAsignado = 0;
  for (const t of tramites) {
    // Épica #14707 (TL): un trámite muerto se OMITE (no enviable), sin 409. Su impuesto ya es `descartado`.
    if (tramiteMuerto(t.estado)) { noEnviables += 1; noVigentes += 1; continue; }
    // Bug #15126: solo se solicita en Asignado; fuera de él se omite sin 409 y se cuenta aparte (subconjunto de no enviables).
    if (!habilitaSoportes(t.flitEstado)) { noEnviables += 1; fueraDeAsignado += 1; continue; }
    // Sin registro de impuesto = autogestionado (exento); solo 'pendiente' es enviable al gestor.
    if (t.impuestoId && t.impuestoEstado === EstadoImpuesto.PENDIENTE) enviables.push(t.impuestoId);
    else noEnviables += 1;
  }

  // Épica #14713: la condición la decide `enviarAlGestor` (única guarda); aquí solo se traduce id de impuesto → trámite.
  const { enviados, yaEnviados, excluidos } = await enviarImpuestos(enviables, impuestoCtx(ctx));
  const tramiteDe = new Map(tramites.map((t) => [t.impuestoId, t.tramiteId]));
  const excluidosTramite = excluidos.map((e) => ({ ...e, id: tramiteDe.get(e.id) ?? e.id }));
  const contar = (c: ImpuestoExcluido['condicion']) => excluidos.filter((e) => e.condicion === c).length;
  return {
    enviados: enviados.length, yaEnviados: yaEnviados.length, noEnviables, noVigentes, fueraDeAsignado,
    noAplica: contar('no_aplica'), verificar: contar('verificar'), sinFactura: contar('sin_factura'), excluidos: excluidosTramite,
  };
}

export async function solicitarAmbos(tramiteIds: string[], proveedorSoatId: string, ctx: TramitesCtx): Promise<ResultadoSolicitudAmbos> {
  return {
    soat: await solicitarSoat(tramiteIds, proveedorSoatId, ctx),
    impuestos: await solicitarImpuestos(tramiteIds, ctx),
  };
}
