// FLITO Logística — historial por placa (Épica #15021, bloque 5, delta §5.2). Contrato: `flito-logistica-historial.ts`
// de shared-types; ruta: `flito-logistica-historial.routes.ts` (valida, guarda y registra en `pii_access_log`).
//
// ── Reglas (delta §5.2) ─────────────────────────────────────────────────────────────────────────────────────────────
// [§5.2 universo] Los trámites de la consola (`clients.logistica_autogestionable = false`) aprobados hoy (`aprobadoSql`)
//          O con algún documento de logística (un trámite que dejó «aprobado» sigue teniendo recorrido), dentro de
//          `condicionTramitesLogistica(alcance)`.
// [§5.2 coincidencia] `UPPER(REPLACE(REPLACE(plate,'-',''),' ',''))` = la placa ya normalizada por la ruta: la expresión
//          del buscador de la consola, con su mismo costo (R12).
// [§5.2 orden] `COALESCE(fecha_aprobacion, created_at) DESC, id DESC`, `LIMIT MAX_TRAMITES_HISTORIAL + 1` → `truncado`.
// [§5.2 composición] Lecturas por lote, sin N+1: (1) los ids; (2) `filasDeTramites` (el `estadoSimple` y la vigencia de la
//          tabla); (3) los documentos con su exclusión viva y sus tramos (más el pool de «Hoy» para los que siguen en el
//          organismo o en una OT, y la lectura de «En FLIT» de N2); (4) las actas; (5) el último evento por documento.
// [§5.2 destino] exclusión viva `in_house` o estado `gestion_cliente` → `lo_gestiona_el_cliente`; exclusión `por_correo`
//          → `llega_por_correo`; con tramo: pasa por FLIT → `pasa_por_flit`, organismo → cliente → `directo_al_cliente`;
//          si no, el defecto de la compañía (`clients.logistica_destino`).
// [§5.2 días] En el organismo y en la OT, `diasDesdeEntrada` + festivos y la alerta del pool (`cuentaParaAlerta`, `>=`
//          `dias_alerta_sin_recoger`). En FLIT, los de N2 (`leerDocumentosEnFlit`): nunca una segunda definición.
// [§5.1 permisos] `actas` en `null` sin `logistica.actas.listar`; `viajes` en `null` sin `logistica.consola.ver`.
// [§5.1 minimización] Fuera del DTO: propietario, cédula, NIT, VIN y cualquier dato del titular. Viajes sin costo. Al
//          usuario de un proveedor, `proveedor` en `null` (es el suyo).
// El registro en `pii_access_log` lo hace la ruta, no este servicio. Este servicio no escribe logs: nunca la placa.
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  ESTADO_ACTA_LOGISTICA_LABEL, MAX_TRAMITES_HISTORIAL,
  type ActaHistorialDto, type DestinoDocumentoHistorial, type DocumentoHistorialDto, type EstadoTrasladoLogistica,
  type HistorialPlacaDto, type HistorialPlacaRespuesta, type MedioTramo, type TipoDocumentoRecogida,
  type UbicacionDocumentoHistorial, type ViajeHistorialDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoLogisticaActaLineas, flitoLogisticaActas, flitoLogisticaDocumentos, flitoLogisticaEventos,
  flitoLogisticaTrasladoLts, flitoLogisticaTraslados, flitoProveedores, flitoTramites, organismosTransitoConfig, vehicles,
} from '../../db/schema.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { relojBogota } from '../../shared/utils/reloj-bogota.js';
import { condicionActasLogistica, condicionDocumentosLogistica, condicionTramitesLogistica, condicionTrasladosLogistica } from './flito-logistica.alcance.js';
import { aprobadoSql } from './flito-logistica.base.js';
import { filasDeTramites } from './flito-logistica.consulta.js';
import { cuentaParaAlerta, diasDesdeEntrada, fechaBogota } from './flito-logistica.dias-habiles.js';
import { claveDocumento, clavesPorDefecto, tiposTramiteConPlaca } from './flito-logistica.elegibilidad.js';
import { mapaCatalogoDocumentos, nombreDocumentoDe, ordenDocumentoDe } from './flito-logistica-documentos-catalogo.service.js';
import { leerDocumentosEnFlit } from './flito-logistica-flit.service.js';
import { documentosDelPool, type DocumentoPool } from './flito-logistica-recogida.pool.js';
import { festivosEntre } from './flito-logistica-recogida.ots.js';
import { leerParametros } from './flito-logistica-recogida.service.js';

/** `resource_tipo` de la búsqueda en `pii_access_log` (§5.2). */
export const RECURSO_HISTORIAL_PLACA = 'flito_logistica_historial_placa';

/** [§5.1 permisos] Lo que el usuario puede ver además de la tabla. Lo resuelve la ruta con el motor de permisos. */
export interface CapacidadesHistorial {
  /** `logistica.actas.listar`. */
  actas: boolean;
  /** `logistica.consola.ver`. */
  viajes: boolean;
}

const D = flitoLogisticaDocumentos;
const T = flitoTramites;
const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

interface DocumentoLeido {
  id: string; tramiteId: string; tipo: TipoDocumentoRecogida; estado: string; actualizadoEn: Date;
  organismoNombre: string | null; exclusionViva: string | null;
}
interface LineaLeida {
  documentoId: string; trasladoId: string; origen: string; destino: string; estado: string; medio: string;
  transportadora: string | null; guia: string | null; registradoEn: Date; companiaNombre: string | null; visible: boolean;
}

/** (1) [§5.2 universo, coincidencia y orden] Los trámites de esa placa, con lo que la tabla de la consola no trae. */
function leerTramites(placa: string, alcance: AlcanceResuelto) {
  return db.select({
    id: T.id, tipoTramite: T.tipoTramite, aprobadoEn: T.fechaAprobacion, logisticaDestino: clients.logisticaDestino,
    proveedorId: clients.flitoProveedorLogisticaId, proveedorNombre: flitoProveedores.nombre,
  }).from(T)
    .innerJoin(vehicles, eq(vehicles.id, T.vehiculoId))
    .innerJoin(clients, eq(clients.id, T.companiaId))
    .leftJoin(flitoProveedores, eq(flitoProveedores.id, clients.flitoProveedorLogisticaId))
    .where(and(
      eq(clients.logisticaAutogestionable, false),
      sql`UPPER(REPLACE(REPLACE(${vehicles.plate}, '-', ''), ' ', '')) = ${placa}`,
      or(aprobadoSql, sql`EXISTS (SELECT 1 FROM flito_logistica_documentos dh WHERE dh.tramite_id = ${T.id})`),
      condicionTramitesLogistica(alcance),
    ))
    .orderBy(sql`COALESCE(${T.fechaAprobacion}, ${T.createdAt}) DESC`, desc(T.id))
    .limit(MAX_TRAMITES_HISTORIAL + 1);
}

/** (3) Los documentos (de cualquier clave del catálogo, Épica #15055) de esos trámites, en el alcance, con su exclusión viva. */
async function leerDocumentos(tramiteIds: readonly string[], alcance: AlcanceResuelto): Promise<DocumentoLeido[]> {
  const filas = await db.select({
    id: D.id, tramiteId: D.tramiteId, tipo: D.tipo, estado: D.estado, actualizadoEn: D.updatedAt,
    organismoNombre: organismosTransitoConfig.alias,
    exclusionViva: sql<string | null>`(SELECT x.tipo FROM flito_logistica_recogida_exclusiones x
      WHERE x.documento_id = ${D.id} AND x.revertida_en IS NULL LIMIT 1)`,
  }).from(D).leftJoin(organismosTransitoConfig, eq(organismosTransitoConfig.codigo, D.organismoCodigo))
    .where(and(inArray(D.tramiteId, [...tramiteIds]), condicionDocumentosLogistica(alcance)));
  return filas.map((f) => ({ ...f, tramiteId: f.tramiteId! }));
}

/** (3) Las líneas de tramo de esos documentos, la más reciente primero. `visible` = el tramo entra en el alcance de viajes. */
async function leerLineas(documentoIds: readonly string[], alcance: AlcanceResuelto): Promise<LineaLeida[]> {
  if (!documentoIds.length) return [];
  const L = flitoLogisticaTrasladoLts;
  const TR = flitoLogisticaTraslados;
  const enAlcance = condicionTrasladosLogistica(alcance);
  return db.select({
    documentoId: L.documentoId, trasladoId: TR.id, origen: TR.origen, destino: TR.destino, estado: TR.estado, medio: TR.medio,
    transportadora: TR.transportadora, guia: TR.guia, registradoEn: TR.registradoEn, companiaNombre: clients.name,
    visible: enAlcance ? sql<boolean>`((${enAlcance}) IS TRUE)` : sql<boolean>`true`,
  }).from(L).innerJoin(TR, eq(TR.id, L.trasladoId)).leftJoin(clients, eq(clients.id, TR.companiaId))
    .where(inArray(L.documentoId, [...documentoIds]))
    .orderBy(desc(L.createdAt), desc(TR.id));
}

/** (4) Las actas de esos documentos (por sus líneas de acta), en el alcance. */
async function leerActas(documentoIds: readonly string[], alcance: AlcanceResuelto) {
  if (!documentoIds.length) return [];
  const A = flitoLogisticaActas;
  const AL = flitoLogisticaActaLineas;
  return db.select({
    documentoId: AL.documentoId, id: A.id, punto: A.punto, estado: A.estado, creadoEn: A.createdAt,
    entregadoEn: A.entregadoEn, trasladoId: A.trasladoId,
  }).from(AL).innerJoin(A, eq(A.id, AL.actaId))
    .where(and(inArray(AL.documentoId, [...documentoIds]), condicionActasLogistica(alcance)));
}

/** (5) El último evento de cada documento. */
async function leerUltimosEventos(documentoIds: readonly string[]): Promise<Map<string, Date>> {
  if (!documentoIds.length) return new Map();
  const E = flitoLogisticaEventos;
  const filas = await db.select({ documentoId: E.documentoId, ultimo: sql<Date>`max(${E.createdAt})`.mapWith(E.createdAt) })
    .from(E).where(inArray(E.documentoId, [...documentoIds])).groupBy(E.documentoId);
  return new Map(filas.map((f) => [f.documentoId, f.ultimo]));
}

/** [§5.2 destino] Exclusión viva → tramo (vivo) → defecto de la compañía. */
export function destinoDocumento(
  doc: Pick<DocumentoLeido, 'estado' | 'exclusionViva'> | undefined, lineas: readonly Pick<LineaLeida, 'origen' | 'destino' | 'estado'>[],
  defecto: string,
): DestinoDocumentoHistorial {
  if (doc?.exclusionViva === 'in_house' || doc?.estado === 'gestion_cliente') return 'lo_gestiona_el_cliente';
  if (doc?.exclusionViva === 'por_correo') return 'llega_por_correo';
  const vivas = lineas.filter((l) => l.estado !== 'anulado');
  if (vivas.some((l) => l.origen === 'flit' || l.destino === 'flit')) return 'pasa_por_flit';
  if (vivas.length) return 'directo_al_cliente';
  return defecto === 'cliente' ? 'directo_al_cliente' : 'pasa_por_flit';
}

interface Ubicado { ubicacion: UbicacionDocumentoHistorial; desde: Date | null; dias: number | null; alerta: boolean }
interface CuentaPool { hoy: string; festivos: ReadonlySet<string>; umbral: number }

/** Dónde está un documento que sigue en el pool de «Hoy»: la misma cuenta de días y la misma alerta del pool. */
function ubicarEnPool(p: DocumentoPool, c: CuentaPool, ultimo: Date | null): Ubicado {
  if (p.situacion === 'in_house') return { ubicacion: 'fuera_de_flito', desde: p.exclusion?.creadaEn ?? ultimo, dias: null, alerta: false };
  const dias = diasDesdeEntrada(p.entroEn, c.hoy, c.festivos);
  const alerta = cuentaParaAlerta(p.situacion) && dias >= c.umbral;
  if (p.situacion === 'en_ot') return { ubicacion: 'en_ot', desde: p.ot?.enviadaEn ?? p.entroEn, dias, alerta };
  return { ubicacion: 'organismo', desde: p.entroEn, dias, alerta };
}

/** Dónde está un documento que ya salió del pool (o nunca entró), por su estado y su tramo vivo más reciente. */
function ubicarFueraDelPool(
  doc: DocumentoLeido, enFlit: { llegoEn: Date; dias: number; alerta: boolean } | undefined, lineas: readonly LineaLeida[],
  destino: DestinoDocumentoHistorial, ultimo: Date | null,
): Ubicado {
  const desde = ultimo ?? doc.actualizadoEn;
  const sinDias = (ubicacion: UbicacionDocumentoHistorial): Ubicado => ({ ubicacion, desde, dias: null, alerta: false });
  switch (doc.estado) {
    case 'generado': return sinDias('sin_recogida'); // no está en el pool: su trámite no entra a la recogida
    case 'gestion_cliente': return sinDias('fuera_de_flito');
    case 'en_flit':
      // [§5.2 días] Los de N2. Con una salida programada (línea viva) N2 no lo cuenta: sigue en FLIT, sin días.
      return enFlit ? { ubicacion: 'en_flit', desde: enFlit.llegoEn, dias: enFlit.dias, alerta: enFlit.alerta } : sinDias('en_flit');
    case 'entregado': return sinDias('entregado');
    case 'devuelto':
    case 'novedad': return sinDias('devuelto');
    default: {
      // recogido, clasificado, en_acta, despachado: en camino, hacia donde diga su tramo vivo (o su destino).
      const vivo = lineas.find((l) => l.estado !== 'anulado');
      const haciaFlit = vivo ? vivo.destino === 'flit' : destino === 'pasa_por_flit';
      return sinDias(haciaFlit ? 'en_camino_a_flit' : 'en_camino_al_cliente');
    }
  }
}

const aViaje = (l: LineaLeida, organismoNombre: string | null): ViajeHistorialDto => ({
  trasladoId: l.trasladoId,
  origen: l.origen === 'flit' ? 'flit' : 'organismo',
  destino: l.destino === 'flit' ? 'flit' : 'cliente',
  organismoNombre: l.origen === 'organismo' ? organismoNombre : null,
  companiaNombre: l.destino === 'cliente' ? l.companiaNombre : null,
  medio: l.medio as MedioTramo,
  transportadora: l.transportadora,
  guia: l.guia,
  fecha: l.registradoEn.toISOString(),
  estado: l.estado as EstadoTrasladoLogistica,
});

/** Agrupa por clave conservando el primero de cada id. */
function unicosPor<X>(xs: readonly X[], id: (x: X) => string): X[] {
  const vistos = new Set<string>();
  return xs.filter((x) => (vistos.has(id(x)) ? false : (vistos.add(id(x)), true)));
}

/**
 * Los trámites de esa placa dentro del alcance del usuario. `placa` llega normalizada y validada por la ruta
 * ([P-B5-2]). Sin trámites: `tramites: []` (la ruta registra igual la búsqueda).
 */
export async function buscarHistorialPlaca(
  placa: string, alcance: AlcanceResuelto, puede: CapacidadesHistorial, o: { ahora?: Date } = {},
): Promise<HistorialPlacaRespuesta> {
  const encontrados = await leerTramites(placa, alcance);
  const truncado = encontrados.length > MAX_TRAMITES_HISTORIAL;
  const tramites = encontrados.slice(0, MAX_TRAMITES_HISTORIAL);
  if (!tramites.length) return { placa, tramites: [], truncado: false };
  const ids = tramites.map((t) => t.id);

  const [filas, documentos, pool, tipos, cat] = await Promise.all([
    filasDeTramites(ids, alcance), leerDocumentos(ids, alcance), documentosDelPool(db, { tramiteIds: ids, alcance }), tiposTramiteConPlaca(db),
    mapaCatalogoDocumentos(db),
  ]);
  const docIds = documentos.map((d) => d.id);
  const companiaIds = [...new Set(filas.flatMap((f) => (f.companiaId == null ? [] : [f.companiaId])))];
  const hoy = relojBogota(o.ahora ?? new Date()).dia;
  const desdeFestivos = pool.reduce((min, d) => { const f = fechaBogota(d.entroEn); return f < min ? f : min; }, hoy);
  const [lineas, actas, ultimos, enFlit, parametros, festivos] = await Promise.all([
    leerLineas(docIds, alcance),
    puede.actas ? leerActas(docIds, alcance) : Promise.resolve([]),
    leerUltimosEventos(docIds),
    leerDocumentosEnFlit(db, { alcance, hoy, companiaIds }),
    leerParametros(db, alcance),
    festivosEntre(db, desdeFestivos, hoy),
  ]);
  const cuenta: CuentaPool = { hoy, festivos, umbral: parametros.diasAlertaSinRecoger };
  const filaDe = new Map(filas.map((f) => [f.tramiteId, f]));
  const poolDe = new Map(pool.map((p) => [claveDocumento(p), p]));
  const enFlitDe = new Map(enFlit.documentos.map((d) => [d.documentoId, d]));
  const lineasDe = (docId: string) => lineas.filter((l) => l.documentoId === docId);

  const salida: HistorialPlacaDto[] = [];
  for (const t of tramites) {
    const fila = filaDe.get(t.id);
    if (!fila) continue; // fuera del alcance de la tabla: no se muestra
    const suyos = documentos.filter((d) => d.tramiteId === t.id);
    // Épica #15055 (ADR-0063): lo que se recoge por defecto (`D`) más lo materializado, en el orden del catálogo.
    const esperados = [...new Set([...clavesPorDefecto(cat, tipos, t.tipoTramite), ...suyos.map((d) => d.tipo)])]
      .sort((a, b) => ordenDocumentoDe(cat, a) - ordenDocumentoDe(cat, b) || a.localeCompare(b));
    const docsDto: DocumentoHistorialDto[] = esperados.map((tipo) => {
      const doc = suyos.find((d) => d.tipo === tipo);
      const p = poolDe.get(claveDocumento({ tramiteId: t.id, tipoDocumento: tipo }));
      const susLineas = doc ? lineasDe(doc.id) : [];
      const destino = destinoDocumento(doc ?? (p?.exclusion ? { estado: p.documentoEstado ?? 'generado', exclusionViva: p.exclusion.tipo } : undefined),
        susLineas, t.logisticaDestino);
      const ultimo = doc ? ultimos.get(doc.id) ?? null : null;
      const u: Ubicado = p ? ubicarEnPool(p, cuenta, ultimo)
        : doc ? ubicarFueraDelPool(doc, enFlitDe.get(doc.id), susLineas, destino, ultimo)
          : { ubicacion: 'sin_recogida', desde: null, dias: null, alerta: false };
      return {
        tipoDocumento: tipo, nombreDocumento: nombreDocumentoDe(cat, tipo), documentoId: doc?.id ?? null, destino, ubicacion: u.ubicacion, desde: iso(u.desde), dias: u.dias, alerta: u.alerta,
      };
    });
    const ultimosDelTramite = suyos.flatMap((d) => (ultimos.has(d.id) ? [ultimos.get(d.id)!] : []));
    const ultimoMovimiento = ultimosDelTramite.reduce<Date | null>((max, d) => (!max || d > max ? d : max), null);
    const organismoDe = new Map(suyos.map((d) => [d.id, d.organismoNombre]));
    const actasDto: ActaHistorialDto[] | null = puede.actas
      ? unicosPor(actas.filter((a) => suyos.some((d) => d.id === a.documentoId)), (a) => a.id)
        .sort((a, b) => b.creadoEn.getTime() - a.creadoEn.getTime())
        .map((a) => ({
          id: a.id, punto: a.punto as ActaHistorialDto['punto'], estado: a.estado,
          estadoLabel: ESTADO_ACTA_LOGISTICA_LABEL[a.estado as keyof typeof ESTADO_ACTA_LOGISTICA_LABEL] ?? a.estado,
          creadoEn: a.creadoEn.toISOString(), entregadoEn: iso(a.entregadoEn), trasladoId: a.trasladoId ?? null,
        }))
      : null;
    const viajesDto: ViajeHistorialDto[] | null = puede.viajes
      ? unicosPor(lineas.filter((l) => l.visible && suyos.some((d) => d.id === l.documentoId)), (l) => l.trasladoId)
        .map((l) => aViaje(l, organismoDe.get(l.documentoId) ?? null))
        .sort((a, b) => b.fecha.localeCompare(a.fecha))
      : null;
    salida.push({
      tramiteId: t.id,
      idFlit: fila.idFlit,
      tipoTramite: t.tipoTramite ?? '',
      vigencia: fila.vigenciaTramite,
      compania: fila.companiaId == null ? null : { id: fila.companiaId, nombre: fila.companiaNombre ?? '' },
      proveedor: alcance.enlace === 'proveedor' || !t.proveedorId ? null : { id: t.proveedorId, nombre: t.proveedorNombre ?? '' },
      aprobadoEn: iso(t.aprobadoEn),
      estadoSimple: fila.estadoSimple,
      ultimoMovimientoEn: iso(ultimoMovimiento),
      documentos: docsDto,
      actas: actasDto,
      viajes: viajesDto,
    });
  }
  return { placa, tramites: salida, truncado };
}
