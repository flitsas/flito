// Épica #15021 (ADR-0062 a.1 y a.2; diseño §3.3–§3.5 y §3.8) — El pool de «Hoy»: una fila por documento esperado, con
// su situación, sus días hábiles y su alerta. Se DERIVA al leer: no hay corte, ni instantánea, ni contador guardado.
//
//   · Entrada: `tramiteEnLogisticaSql` + documentos esperados del catálogo (`documentoEsperadoSql` y `D`, Épica #15055
//     B1a, ADR-0063; `flito-logistica.elegibilidad.ts`, única definición). B1b: el envío pasa además `solicitadas`, las
//     claves activas que el operador suma en «Mandar a recoger» (virtuales solicitadas, ADR-0063 §Reglas 2).
//   · Cada fila lleva `clavesTramite` (B1b): las claves que su trámite ya tiene, materializadas en cualquier estado o
//     virtuales de `D`. La web no las ofrece en «+ documento». «Hoy» trae `catalogoDocumentos` (activos) para ese selector.
//   · Situaciones (§3.5), en orden, gana la primera: in_house → en_ot → por_correo → bloqueado → por_correo (derivado,
//     organismo fuera de ruta) → por_enviar.
//   · Días (D4): hábiles desde la entrada, con los festivos de Operaciones; no se reinician con «No estaba» ni con una
//     devolución. Alerta desde `dias_alerta_sin_recoger`, salvo lo que excluye `cuentaParaAlerta` [D6].
//   · Volumen: decenas a cientos tras la depuración; el filtrado y la agrupación van en el cliente. Tope `MAX_POOL_HOY`:
//     si se supera, `truncado` y los de más días; cifras y facetas, siempre sobre el pool completo.
//
// PII (regla 14): ni propietario ni cédula. La placa viaja solo en el cuerpo de la respuesta, como en la consola.
// Alcance: al proveedor, solo lo de su proveedor, con el mismo filtro de la consola (`condicionTramitesLogistica`).
import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type {
  BloqueoHoy, CifrasHoyDto, DocumentoHoyDto, EstadoFlitCuenta, FacetasHoyDto, FiltrosHoyCuerpo, HoyRecogidaDto, LlaveDocumento, SituacionHoy,
  TipoDocumentoRecogida, TipoExclusionRecogida,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoLogisticaDocumentos, flitoLogisticaRecogidaExclusiones, flitoLogisticaRecogidaItems, flitoLogisticaRecogidaOts,
  flitoLogisticaRecogidas, flitoProveedores, flitoTramites, organismosTransitoConfig, users, vehicles,
} from '../../db/schema.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { relojBogota } from '../../shared/utils/reloj-bogota.js';
import { condicionTramitesLogistica } from './flito-logistica.alcance.js';
import type { DbOrTx } from './flito-logistica.base.js';
import { cuentaParaAlerta, diasDesdeEntrada, esDiaHabil, fechaBogota, type Festivos } from './flito-logistica.dias-habiles.js';
import {
  ESTADOS_ESPERADOS_HOY, claveDocumento, clavesPorDefecto, documentoEsperadoSql, fechaEntradaSql, proveedorVigenteTramiteSql,
  reglaCompaniaSql, tramiteEnLogisticaSql,
} from './flito-logistica.elegibilidad.js';
import {
  documentoCatalogoDto, listarDocumentosCatalogo, mapaCatalogoDocumentos, nombreDocumentoDe, ordenDocumentoDe,
} from './flito-logistica-documentos-catalogo.service.js';
import { ESTADOS_OT_ABIERTA, festivosEntre, nombreParaAlcance, otsDeHoySql, otsDto, recogidasResumen } from './flito-logistica-recogida.ots.js';
import { leerParametros } from './flito-logistica-recogida.service.js';

/** Tope de la lectura de «Hoy» (§3.8). */
export const MAX_POOL_HOY = 2000;
/** «Lo gestiona el cliente» se ve en «Hoy» sin filtro durante 30 días desde que se marcó (§3.5). */
const VENTANA_IN_HOUSE_MS = 30 * 86_400_000;
const LOTE_IDS = 1000;
const SIN_ENLACE: AlcanceResuelto = { enlace: 'ninguno' };

export interface ExclusionPool {
  id: string; tipo: TipoExclusionRecogida; motivo: string; creadaEn: Date; creadaPorNombre: string; creadaPorProveedor: string | null;
}

export interface OtPool {
  id: string; recogidaId: string; recogidaNumero: number; enviadaEn: Date; estado: string; mensajeroNombre: string;
  /** Proveedor del mensajero: decide si su nombre llega al alcance de un proveedor (ADR-0039 §7.2). */
  mensajeroProveedor: string | null;
  organismoCodigo: string; proveedorLogisticaId: string; proveedorNombre: string;
}

/** Un documento esperado del pool, con su situación (§3.5). Interno: la ruta ve `DocumentoHoyDto`. */
export interface DocumentoPool {
  tramiteId: string;
  tipoDocumento: TipoDocumentoRecogida;
  /** Del catálogo (ADR-0063): también el de una entrada inactiva, si el documento está materializado. */
  nombreDocumento: string;
  ordenDocumento: number;
  /** Las claves que el trámite ya tiene (materializadas en cualquier estado + virtuales de `D`), en orden de catálogo. */
  clavesTramite: TipoDocumentoRecogida[];
  documentoId: string | null;
  documentoEstado: string | null;
  idFlit: string;
  placa: string | null;
  tipoTramite: string | null;
  companiaId: number;
  companiaNombre: string;
  /** El del documento si ya está materializado (es donde está el físico); si no, el del trámite. */
  organismoCodigo: string | null;
  organismoNombre: string | null;
  enRuta: boolean;
  /** ADR-0064: estado en FLIT, y si entró por «Agregar a la cuenta» y no por la regla de su compañía. */
  estadoFlit: EstadoFlitCuenta;
  agregadaACuenta: boolean;
  /** Proveedor VIGENTE del trámite (el que estampa `asegurarDocumentos`). */
  proveedorLogisticaId: string | null;
  proveedorNombre: string | null;
  tramiteCreadoEn: Date;
  entroEn: Date;
  situacion: SituacionHoy;
  bloqueo?: BloqueoHoy;
  exclusion?: ExclusionPool;
  ot?: OtPool;
}

async function enTrozos<T>(ids: string[], fn: (trozo: string[]) => Promise<T[]>): Promise<T[]> {
  const salida: T[] = [];
  for (let i = 0; i < ids.length; i += LOTE_IDS) salida.push(...await fn(ids.slice(i, i + LOTE_IDS)));
  return salida;
}

/** La situación de un documento (§3.5): se evalúan en orden y gana la primera que aplica. */
function situacionDe(d: Omit<DocumentoPool, 'situacion' | 'bloqueo'>): { situacion: SituacionHoy; bloqueo?: BloqueoHoy } {
  if (d.documentoEstado === 'gestion_cliente' || d.exclusion?.tipo === 'in_house') return { situacion: 'in_house' };
  if (d.ot) return { situacion: 'en_ot' };
  if (d.exclusion?.tipo === 'por_correo') return { situacion: 'por_correo' };
  if (d.organismoCodigo === null) return { situacion: 'bloqueado', bloqueo: 'sin_organismo' };
  // [SIN-PROVEEDOR] opción (a), decidida por David: compañía con la logística encendida y sin proveedor → bloqueado, con
  // contador y alerta, hasta que se le asigne proveedor en Parametrización. Ningún mensajero puede recogerlo (17:40).
  if (d.proveedorLogisticaId === null) return { situacion: 'bloqueado', bloqueo: 'sin_proveedor' };
  if (!d.enRuta) return { situacion: 'por_correo' };
  return { situacion: 'por_enviar' };
}

/**
 * Los documentos esperados (sin la ventana de 30 días ni los filtros de la UI), con su situación. Con `tramiteIds`,
 * acotado a esos trámites: así clasifican el envío y el lote, que NO aplican la ventana (§3.7).
 *
 * `solicitadas` (ADR-0063 §Reglas 2, «Virtuales solicitadas»; solo lo pasa el envío): cada llave cuya clave está ACTIVA
 * en el catálogo y sin fila `(t, c)` es un documento virtual más de su trámite, aunque no sea de `D`. Una clave inactiva
 * o desconocida sin fila no aparece (el envío la rechaza con `no_pendiente`); una llave con fila sigue la regla de los
 * materializados. Solo aplica a trámites que ya están en el pool: no hace entrar a ninguno.
 */
export async function documentosDelPool(
  exec: DbOrTx, o: { tramiteIds?: string[]; alcance?: AlcanceResuelto; solicitadas?: readonly LlaveDocumento[] } = {},
): Promise<DocumentoPool[]> {
  if (o.tramiteIds && !o.tramiteIds.length) return [];
  const catalogo = await mapaCatalogoDocumentos(exec);
  const porDefecto = clavesPorDefecto(catalogo);
  const pedidasDe = new Map<string, string[]>();
  for (const l of o.solicitadas ?? []) {
    if (!catalogo.get(l.tipoDocumento)?.activo) continue;
    const xs = pedidasDe.get(l.tramiteId);
    if (xs) xs.push(l.tipoDocumento); else pedidasDe.set(l.tramiteId, [l.tipoDocumento]);
  }
  const porOrden = (a: string, b: string) => ordenDocumentoDe(catalogo, a) - ordenDocumentoDe(catalogo, b) || a.localeCompare(b);
  const conds: Array<SQL | undefined> = [
    tramiteEnLogisticaSql(),
    documentoEsperadoSql(),
    o.tramiteIds ? inArray(flitoTramites.id, o.tramiteIds) : undefined,
    o.alcance ? condicionTramitesLogistica(o.alcance) : undefined,
  ];
  const filas = await exec.select({
    tramiteId: flitoTramites.id, idFlit: flitoTramites.idFlit, tipoTramite: flitoTramites.tipoTramite,
    organismoTramite: flitoTramites.organismoCodigo, placa: vehicles.plate,
    companiaId: clients.id, companiaNombre: clients.name,
    proveedorId: proveedorVigenteTramiteSql(), estadoFlit: sql<EstadoFlitCuenta>`lower(${flitoTramites.flitEstado})`,
    // En el pool, quien no entra por la regla de su compañía entró porque lo agregaron (ADR-0064).
    agregadaACuenta: sql<boolean>`(${reglaCompaniaSql()} IS NOT TRUE)`,
    proveedorNombre: flitoProveedores.nombre,
    creadoEn: sql<Date>`COALESCE(${flitoTramites.fechaCreacionFlit}, ${flitoTramites.createdAt})`.mapWith(flitoTramites.createdAt),
    entroEn: sql<Date>`${fechaEntradaSql()}`.mapWith(flitoTramites.createdAt),
  }).from(flitoTramites)
    .innerJoin(clients, eq(clients.id, flitoTramites.companiaId))
    .innerJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .leftJoin(flitoProveedores, eq(flitoProveedores.id, clients.flitoProveedorLogisticaId))
    .where(and(...conds));

  // Los documentos ya materializados de esos trámites (todos: el estado decide si el trámite «ya salió»).
  const D = flitoLogisticaDocumentos;
  const materializados = await enTrozos(filas.map((f) => f.tramiteId), (ids) => exec.select({
    tramiteId: D.tramiteId, id: D.id, tipo: D.tipo, estado: D.estado, organismoCodigo: D.organismoCodigo,
  }).from(D).where(inArray(D.tramiteId, ids)));
  const docsDe = new Map<string, typeof materializados>();
  for (const d of materializados) {
    if (!d.tramiteId) continue;
    const xs = docsDe.get(d.tramiteId);
    if (xs) xs.push(d); else docsDe.set(d.tramiteId, [d]);
  }

  type Base = Omit<DocumentoPool, 'situacion' | 'bloqueo' | 'exclusion' | 'ot' | 'organismoNombre' | 'enRuta'>;
  const bases: Base[] = [];
  for (const f of filas) {
    const propios = docsDe.get(f.tramiteId) ?? [];
    const tiene = new Set(propios.map((d) => d.tipo));
    // Virtuales de `D`: solo si el trámite no ha salido (ningún documento fuera de `generado`).
    const virtuales = propios.every((d) => d.estado === 'generado') ? porDefecto.filter((c) => !tiene.has(c)) : [];
    const clavesTramite = [...tiene, ...virtuales].sort(porOrden);
    // Virtuales solicitadas (solo el envío): claves activas sin fila, aunque no sean de `D` ni el trámite esté intacto.
    const solicitadas = (pedidasDe.get(f.tramiteId) ?? []).filter((c) => !tiene.has(c) && !virtuales.includes(c));
    const comun = {
      tramiteId: f.tramiteId, idFlit: f.idFlit, placa: f.placa, tipoTramite: f.tipoTramite, companiaId: f.companiaId,
      companiaNombre: f.companiaNombre, proveedorLogisticaId: f.proveedorId,
      proveedorNombre: f.proveedorId === null ? null : f.proveedorNombre, tramiteCreadoEn: f.creadoEn, entroEn: f.entroEn,
      clavesTramite, estadoFlit: f.estadoFlit, agregadaACuenta: f.agregadaACuenta,
    };
    const doc = (clave: string) => ({ tipoDocumento: clave, nombreDocumento: nombreDocumentoDe(catalogo, clave), ordenDocumento: ordenDocumentoDe(catalogo, clave) });
    const delTramite: Base[] = [];
    // Materializados que siguen esperados: cualquier clave, aunque su entrada esté inactiva o ya no sea por defecto.
    for (const d of propios) {
      if (!ESTADOS_ESPERADOS_HOY.includes(d.estado)) continue;
      delTramite.push({ ...comun, ...doc(d.tipo), documentoId: d.id, documentoEstado: d.estado, organismoCodigo: d.organismoCodigo ?? f.organismoTramite });
    }
    for (const c of new Set([...virtuales, ...solicitadas])) {
      delTramite.push({ ...comun, ...doc(c), documentoId: null, documentoEstado: null, organismoCodigo: f.organismoTramite });
    }
    bases.push(...delTramite.sort((a, b) => a.ordenDocumento - b.ordenDocumento || a.tipoDocumento.localeCompare(b.tipoDocumento)));
  }

  const docIds = bases.flatMap((b) => (b.documentoId ? [b.documentoId] : []));
  const E = flitoLogisticaRecogidaExclusiones;
  const exclusiones = await enTrozos(docIds, (ids) => exec.select({
    documentoId: E.documentoId, id: E.id, tipo: E.tipo, motivo: E.motivo, creadaEn: E.creadoEn,
    nombre: users.name, proveedor: users.flitoProveedorId,
  }).from(E).innerJoin(users, eq(users.id, E.creadoPorId)).where(and(inArray(E.documentoId, ids), isNull(E.revertidaEn))));
  const O = flitoLogisticaRecogidaOts;
  const I = flitoLogisticaRecogidaItems;
  const R = flitoLogisticaRecogidas;
  const enOt = await enTrozos(docIds, (ids) => exec.select({
    documentoId: I.documentoId, id: O.id, recogidaId: O.recogidaId, recogidaNumero: R.numero, enviadaEn: R.enviadaEn,
    estado: O.estado, mensajeroNombre: users.name, mensajeroProveedor: users.flitoProveedorId, organismoCodigo: O.organismoCodigo,
    proveedorLogisticaId: O.proveedorLogisticaId, proveedorNombre: flitoProveedores.nombre,
  }).from(I).innerJoin(O, eq(O.id, I.recogidaOtId)).innerJoin(R, eq(R.id, O.recogidaId))
    .innerJoin(users, eq(users.id, O.mensajeroId)).leftJoin(flitoProveedores, eq(flitoProveedores.id, O.proveedorLogisticaId))
    // [R2] Épica #15021, bloque 2: un ítem `recogido` en una OT abierta también es `en_ot` (el documento sigue `generado`
    // hasta el cierre y el mensajero ya lo tiene en la mano): no vuelve a `por_enviar`.
    .where(and(inArray(I.documentoId, ids), sql`${I.estado} IN ('esperado', 'recogido')`, sql`${O.estado} IN ('enviada', 'iniciada')`)));
  const codigos = [...new Set(bases.flatMap((b) => (b.organismoCodigo ? [b.organismoCodigo] : [])))];
  const organismos = codigos.length
    ? await exec.select({ codigo: organismosTransitoConfig.codigo, nombre: organismosTransitoConfig.alias, enRuta: organismosTransitoConfig.logisticaEnRuta })
      .from(organismosTransitoConfig).where(inArray(organismosTransitoConfig.codigo, codigos))
    : [];
  const exclusionDe = new Map(exclusiones.map((e) => [e.documentoId, e]));
  const otDe = new Map(enOt.map((x) => [x.documentoId, x]));
  const organismoDe = new Map(organismos.map((x) => [x.codigo, x]));

  return bases.map((b) => {
    const e = b.documentoId ? exclusionDe.get(b.documentoId) : undefined;
    const x = b.documentoId ? otDe.get(b.documentoId) : undefined;
    const org = b.organismoCodigo ? organismoDe.get(b.organismoCodigo) : undefined;
    const d = {
      ...b, organismoNombre: org?.nombre ?? b.organismoCodigo, enRuta: org?.enRuta ?? true,
      exclusion: e ? {
        id: e.id, tipo: e.tipo as TipoExclusionRecogida, motivo: e.motivo, creadaEn: e.creadaEn,
        creadaPorNombre: e.nombre, creadaPorProveedor: e.proveedor,
      } : undefined,
      ot: x ? {
        id: x.id, recogidaId: x.recogidaId, recogidaNumero: x.recogidaNumero, enviadaEn: x.enviadaEn, estado: x.estado,
        mensajeroNombre: x.mensajeroNombre, mensajeroProveedor: x.mensajeroProveedor, organismoCodigo: x.organismoCodigo,
        proveedorLogisticaId: x.proveedorLogisticaId,
        proveedorNombre: x.proveedorNombre ?? '',
      } : undefined,
    };
    return { ...d, ...situacionDe(d) };
  });
}

/**
 * Clasifica unas llaves contra el pool (envío, lote y tramos): sin ventana de 30 días. Lo que no está, no está pendiente.
 * `solicitadas: true` (solo el envío, ADR-0063 §Reglas 2): las llaves de claves activas sin fila cuentan como virtuales.
 * El lote y los tramos no la pasan: solo actúan sobre lo esperado (materializado o de `D`).
 */
export async function clasificarLlaves(
  exec: DbOrTx, llaves: readonly LlaveDocumento[], o: { solicitadas?: boolean } = {},
): Promise<Map<string, DocumentoPool>> {
  const docs = await documentosDelPool(exec, {
    tramiteIds: [...new Set(llaves.map((l) => l.tramiteId))], ...(o.solicitadas ? { solicitadas: llaves } : {}),
  });
  return new Map(docs.map((d) => [claveDocumento(d), d]));
}

// ── «Hoy» (GET /hoy y POST /hoy/buscar) ─────────────────────────────────────────────────────────────────────────────

/** El par al que iría (o en el que está) un documento: organismo × proveedor. */
const parDe = (d: DocumentoHoyInterno): string | null => (d.ot
  ? `${d.ot.organismoCodigo}|${d.ot.proveedorLogisticaId}`
  : d.organismoCodigo && d.proveedorLogisticaId ? `${d.organismoCodigo}|${d.proveedorLogisticaId}` : null);

type DocumentoHoyInterno = DocumentoHoyDto & { ot?: DocumentoHoyDto['ot'] & { organismoCodigo: string; proveedorLogisticaId: string; proveedorNombre: string } };

function aDto(d: DocumentoPool, dias: number, umbral: number, alcance: AlcanceResuelto): DocumentoHoyInterno {
  const alerta = cuentaParaAlerta(d.situacion) && dias >= umbral;
  return {
    tramiteId: d.tramiteId, tipoDocumento: d.tipoDocumento, nombreDocumento: d.nombreDocumento, ordenDocumento: d.ordenDocumento,
    clavesTramite: d.clavesTramite, documentoId: d.documentoId, idFlit: d.idFlit, placa: d.placa,
    tipoTramite: d.tipoTramite, companiaId: d.companiaId, companiaNombre: d.companiaNombre,
    organismoCodigo: d.organismoCodigo, organismoNombre: d.organismoNombre,
    proveedorLogisticaId: d.proveedorLogisticaId, proveedorNombre: d.proveedorNombre,
    tramiteCreadoEn: d.tramiteCreadoEn.toISOString(), entroEn: d.entroEn.toISOString(), dias, alerta, situacion: d.situacion,
    estadoFlit: d.estadoFlit, ...(d.agregadaACuenta ? { agregadaACuenta: true as const } : {}),
    ...(d.bloqueo ? { bloqueo: d.bloqueo } : {}),
    ...(d.exclusion ? { exclusion: {
      tipo: d.exclusion.tipo, motivo: d.exclusion.motivo, creadaEn: d.exclusion.creadaEn.toISOString(),
      creadaPorNombre: nombreParaAlcance(alcance, d.exclusion.creadaPorNombre, d.exclusion.creadaPorProveedor),
    } } : {}),
    ...(d.ot ? { ot: {
      id: d.ot.id, recogidaId: d.ot.recogidaId, recogidaNumero: d.ot.recogidaNumero, enviadaEn: d.ot.enviadaEn.toISOString(),
      estado: d.ot.estado as NonNullable<DocumentoHoyDto['ot']>['estado'],
      mensajeroNombre: nombreParaAlcance(alcance, d.ot.mensajeroNombre, d.ot.mensajeroProveedor),
      organismoCodigo: d.ot.organismoCodigo, proveedorLogisticaId: d.ot.proveedorLogisticaId, proveedorNombre: d.ot.proveedorNombre,
    } } : {}),
  };
}

/** Quita del DTO lo que solo usan las facetas y los filtros (el contrato de `ot` no lo lleva). */
function publico(d: DocumentoHoyInterno): DocumentoHoyDto {
  if (!d.ot) return d;
  const { organismoCodigo: _o, proveedorLogisticaId: _p, proveedorNombre: _n, ...ot } = d.ot;
  return { ...d, ot };
}

/** Filtros de §3.8 (AND). Una lista vacía no filtra. */
function coincide(f: FiltrosHoyCuerpo): (d: DocumentoHoyInterno) => boolean {
  const conjunto = <T>(xs?: T[]) => (xs && xs.length ? new Set(xs) : null);
  const companias = conjunto(f.companiaIds);
  const pares = conjunto(f.pares?.map((p) => `${p.organismoCodigo}|${p.proveedorLogisticaId}`));
  const ots = conjunto(f.otIds);
  const organismos = conjunto(f.organismos);
  const tipos = conjunto(f.tiposDocumento);
  const situaciones = conjunto(f.situaciones);
  return (d) => {
    if (companias && !companias.has(d.companiaId)) return false;
    if (pares) { const p = parDe(d); if (!p || !pares.has(p)) return false; }
    if (ots && !(d.ot && ots.has(d.ot.id))) return false;
    if (organismos && !(d.organismoCodigo && organismos.has(d.organismoCodigo))) return false;
    if (tipos && !tipos.has(d.tipoDocumento)) return false;
    const creado = fechaBogota(new Date(d.tramiteCreadoEn));
    if (f.tramiteCreadoDesde && creado < f.tramiteCreadoDesde) return false;
    if (f.tramiteCreadoHasta && creado > f.tramiteCreadoHasta) return false;
    if (f.conAlerta === true && !d.alerta) return false;
    if (situaciones && !situaciones.has(d.situacion)) return false;
    return true;
  };
}

function contar<K>(xs: readonly DocumentoHoyInterno[], clave: (d: DocumentoHoyInterno) => K | null): Map<K, { total: number; d: DocumentoHoyInterno }> {
  const m = new Map<K, { total: number; d: DocumentoHoyInterno }>();
  for (const d of xs) {
    const k = clave(d);
    if (k === null) continue;
    const prev = m.get(k);
    if (prev) prev.total += 1; else m.set(k, { total: 1, d });
  }
  return m;
}

function facetasDe(docs: readonly DocumentoHoyInterno[]): FacetasHoyDto {
  const companias = [...contar(docs, (d) => d.companiaId).entries()]
    .map(([id, { total, d }]) => ({ id, nombre: d.companiaNombre, total }));
  const pares = [...contar(docs, parDe).entries()].map(([, { total, d }]) => (d.ot
    ? { organismoCodigo: d.ot.organismoCodigo, organismoNombre: d.organismoNombre ?? d.ot.organismoCodigo, proveedorLogisticaId: d.ot.proveedorLogisticaId, proveedorNombre: d.ot.proveedorNombre, total }
    : { organismoCodigo: d.organismoCodigo!, organismoNombre: d.organismoNombre ?? d.organismoCodigo!, proveedorLogisticaId: d.proveedorLogisticaId!, proveedorNombre: d.proveedorNombre ?? '', total }));
  // Un par puede repetirse si un documento en OT y otro por enviar comparten organismo × proveedor: se suman.
  const paresUnidos = new Map<string, FacetasHoyDto['pares'][number]>();
  for (const p of pares) {
    const k = `${p.organismoCodigo}|${p.proveedorLogisticaId}`;
    const prev = paresUnidos.get(k);
    if (prev) prev.total += p.total; else paresUnidos.set(k, { ...p });
  }
  // `docs` sale de `aDto`: el nombre del mensajero ya viene enmascarado para el alcance (ADR-0039 §7.2).
  const ots = [...contar(docs, (d) => d.ot?.id ?? null).entries()].map(([id, { total, d }]) => ({
    id, enviadaEn: d.ot!.enviadaEn, organismoNombre: d.organismoNombre ?? d.ot!.organismoCodigo,
    proveedorNombre: d.ot!.proveedorNombre, mensajeroNombre: d.ot!.mensajeroNombre, total,
  }));
  const organismos = [...contar(docs, (d) => d.organismoCodigo).entries()]
    .map(([codigo, { total, d }]) => ({ codigo, nombre: d.organismoNombre ?? codigo, total }));
  const tiposDocumento = [...contar(docs, (d) => d.tipoDocumento).entries()]
    .sort(([, x], [, y]) => x.d.ordenDocumento - y.d.ordenDocumento)
    .map(([tipo, { total, d }]) => ({ tipo, nombre: d.nombreDocumento, total }));
  const porNombre = <T extends { total: number }>(xs: T[], n: (x: T) => string) => xs.sort((a, b) => n(a).localeCompare(n(b), 'es'));
  return {
    companias: porNombre(companias, (x) => x.nombre),
    pares: porNombre([...paresUnidos.values()], (x) => `${x.organismoNombre} ${x.proveedorNombre}`),
    ots: ots.sort((a, b) => b.enviadaEn.localeCompare(a.enviadaEn)),
    organismos: porNombre(organismos, (x) => x.nombre),
    tiposDocumento,
  };
}

function cifrasDe(docs: readonly DocumentoHoyInterno[]): Omit<CifrasHoyDto, 'otsAbiertas' | 'recogidasHoy'> {
  const n = (s: SituacionHoy) => docs.filter((d) => d.situacion === s).length;
  return {
    porEnviar: n('por_enviar'), enOt: n('en_ot'), porCorreo: n('por_correo'), inHouse: n('in_house'), bloqueados: n('bloqueado'),
    conAlerta: docs.filter((d) => d.alerta).length,
  };
}

/**
 * «Hoy»: el pool con sus cifras, facetas, recogidas y OT. `filtros` vacío = la lectura de `GET /hoy` (con la ventana de
 * 30 días para lo que gestiona el cliente); con `situaciones` que incluye `in_house`, todos los in-house vivos.
 */
export async function poolHoy(
  filtros: FiltrosHoyCuerpo = {}, alcance: AlcanceResuelto = SIN_ENLACE, o: { ahora?: Date; exec?: DbOrTx } = {},
): Promise<HoyRecogidaDto> {
  const exec = o.exec ?? db;
  const ahora = o.ahora ?? new Date();
  const hoy = relojBogota(ahora).dia;
  const parametros = await leerParametros(exec, alcance);
  const pool = await documentosDelPool(exec, { alcance });
  const desde = pool.reduce((min, d) => { const f = fechaBogota(d.entroEn); return f < min ? f : min; }, hoy);
  const festivos: Festivos = await festivosEntre(exec, desde, hoy);

  const todosLosInHouse = filtros.situaciones?.includes('in_house') ?? false;
  const base = pool
    .filter((d) => todosLosInHouse || d.situacion !== 'in_house' || !d.exclusion
      || ahora.getTime() - d.exclusion.creadaEn.getTime() <= VENTANA_IN_HOUSE_MS)
    .map((d) => aDto(d, diasDesdeEntrada(d.entroEn, hoy, festivos), parametros.diasAlertaSinRecoger, alcance));

  const filtrados = base.filter(coincide(filtros))
    .sort((a, b) => b.dias - a.dias || a.entroEn.localeCompare(b.entroEn) || a.tramiteId.localeCompare(b.tramiteId)
      || a.ordenDocumento - b.ordenDocumento || a.tipoDocumento.localeCompare(b.tipoDocumento));
  const ots = await otsDto(exec, otsDeHoySql(hoy), alcance, ahora);
  const recogidas = await recogidasResumen(exec, alcance, hoy);
  // ADR-0063 (B1b): el selector «+ documento» de «Mandar a recoger» ofrece las entradas activas, por `orden, nombre`.
  const catalogoDocumentos = (await listarDocumentosCatalogo({ soloActivos: true, exec })).map(documentoCatalogoDto);
  return {
    hoy, esDiaHabil: esDiaHabil(hoy, festivos), generadoEn: ahora.toISOString(),
    truncado: filtrados.length > MAX_POOL_HOY, total: filtrados.length,
    cifras: {
      ...cifrasDe(base),
      otsAbiertas: ots.filter((x) => ESTADOS_OT_ABIERTA.includes(x.estado)).length,
      recogidasHoy: recogidas.filter((r) => r.estado === 'enviada' && fechaBogota(new Date(r.enviadaEn)) === hoy).length,
    },
    documentos: filtrados.slice(0, MAX_POOL_HOY).map(publico),
    recogidas, ots, facetas: facetasDe(base), parametros, catalogoDocumentos,
  };
}
