// FLITO torre de control por cliente — «MIS TRÁMITES» del enlace público (Épica #14682, ADR-0058 addendum D9–D13).
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §13.3.
//
//   RN-TC-T1  Alcance = la concesión del enlace (`AlcancePublico.companias`), que resuelve el servidor en cada petición;
//             el body no la trae. Todo `where` lleva `compania_id IN companiaIds`.
//   RN-TC-T2  Lista = trámites CREADOS en el rango (`creadoEnRango`, el MISMO predicado del conjunto «creados» del
//             motor), en todos los estados, `ORDER BY creado DESC, id DESC`, paginada; placa por prefijo parametrizado.
//   RN-TC-T3  Fila pública en lista blanca: id opaco, placa, `id_flit`, tipo, `flit_estado`, creado y —solo si el
//             cliente es cabeza— la compañía. Sin dinero, gestor, organismo ni datos del titular.
//   RN-TC-T4  Soportes SOLO de `soportesPublicosDeTramites` (lista blanca origen × tipo, D10). La descarga revalida el
//             trámite en la concesión Y que el soporte esté en esa misma lista; si no, `null` (404 sin oráculo).
//   RN-TC-T5  ZIP: solo trámites de la concesión (los ajenos se descartan en silencio); nunca la factura de FLIT
//             (`facturaVentaFlitId`: dinero, D12). El ZIP se arma en `flito-torre-cliente.tramites.zip.ts` (RN-TC-T12).
//   RN-TC-T6  Cada lectura devuelve su registro de `pii_access_log` (D13): `resource_id` = cliente, conteo en `motivo`,
//             nunca token ni placa. La ruta lo escribe con `logPiiAccessOrThrow` (falla cerrado).
//   RN-TC-T13 `seleccionarTramitesCliente` («seleccionar todos los del periodo»): recorre el MISMO listado (`condicionListado`,
//             creado desc, id desc) por lotes y devuelve las filas completas de los primeros `ZIP_SOPORTES_MAX_REGISTROS`
//             trámites con ≥1 soporte descargable en ZIP; `total` = cuántos con soportes; tope de seguridad de trámites
//             revisados → `truncado`.
//   Logs      Ninguno aquí.
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import {
  SELECCION_TRAMITES_MAX_REVISADOS_TORRE_CLIENTE, ZIP_SOPORTES_MAX_REGISTROS, tipoZipDeSoporteTorreCliente,
  type ResultadoSeleccionTramitesTorreCliente, type ResultadoTramitesTorreCliente, type SoporteTramiteTorreCliente,
  type TamanoPaginaTorreCliente, type TipoZipTorreCliente, type TramiteTorreCliente,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoTramites } from '../../db/schema.js';
import { getEntityDocumentStream } from '../../services/storage.js';
import type { PiiAuditOpts } from '../../shared/pii-audit.js';
import { soportesPublicosDeTramites, type SoportePublicoInterno } from '../../shared/soportes/soportes-publicos.js';
import { CAMPOS_PII_ZIP_SOPORTES } from '../../shared/soportes/soportes-zip.js';
import { CREADO, creadoEnRango } from '../flito-torre/flito-torre.conjuntos.js';
import type { RangoResuelto } from '../flito-torre/flito-torre.filtro.js';
import type { AlcancePublico } from './flito-torre-cliente.bloques.js';

const T = flitoTramites;
const MOTIVO = 'Enlace público torre cliente · mis_tramites';

/** RN-TC-T1: la frontera de la concesión. */
export const condicionConcesion = (alc: AlcancePublico): SQL => inArray(T.companiaId, alc.companias.map((c) => c.id));

export interface FiltroTramitesCliente {
  rango: RangoResuelto;
  /** Prefijo ya validado (`[A-Z0-9]{3,7}`, en mayúsculas): sin comodines de LIKE posibles. */
  placa?: string;
}

/** RN-TC-T1/T2: concesión + creados en el rango + placa por prefijo (parametrizada). */
export function condicionListado(alc: AlcancePublico, f: FiltroTramitesCliente): SQL {
  return and(
    condicionConcesion(alc),
    creadoEnRango(f.rango),
    f.placa ? sql`upper(${T.plateComplete}) LIKE ${`${f.placa}%`}` : undefined,
  )!;
}

interface FilaTramite {
  id: string; placa: string | null; idFlit: string; tipoTramite: string | null; estado: string | null;
  creadoEn: Date | string; companiaId: number | null;
}
/** Lo mínimo para armar las carpetas del ZIP (placa e `id_flit` salen de `flito_tramites`, como en la lista). */
export interface FilaZip { id: string; placa: string | null; idFlit: string; creadoEn: Date | string }

/** Acceso a datos (los tests lo sustituyen y comprueban el `where` que recibe). */
export const repoTramitesCliente = {
  async pagina(cond: SQL, limite: number, desplazamiento: number): Promise<FilaTramite[]> {
    return db.select({
      id: T.id, placa: T.plateComplete, idFlit: T.idFlit, tipoTramite: T.tipoTramite, estado: T.flitEstado,
      creadoEn: sql<Date | string>`${CREADO}`, companiaId: T.companiaId,
    }).from(T).where(cond).orderBy(desc(CREADO), desc(T.id)).limit(limite).offset(desplazamiento);
  },
  async total(cond: SQL): Promise<number> {
    const [f] = await db.select({ n: sql<number>`count(*)::int` }).from(T).where(cond);
    return Number(f?.n ?? 0);
  },
  async existe(cond: SQL): Promise<boolean> {
    const [f] = await db.select({ id: T.id }).from(T).where(cond).limit(1);
    return !!f;
  },
  /** RN-TC-T12: identidad de los trámites del ZIP (la misma placa que muestra la lista: `plate_complete`). */
  async identidadesZip(cond: SQL): Promise<FilaZip[]> {
    return db.select({
      id: T.id, placa: T.plateComplete, idFlit: T.idFlit, creadoEn: sql<Date | string>`${CREADO}`,
    }).from(T).where(cond).orderBy(CREADO, T.id);
  },
};

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();

/** El DTO público del soporte: sin `storageKey` (D11). */
export const soporteDto = (s: SoportePublicoInterno): SoporteTramiteTorreCliente => ({
  id: s.id, origen: s.origen, tipo: s.tipo, nombreArchivo: s.nombreArchivo, subidoEn: s.subidoEn,
  heredadoDeIdFlit: s.heredadoDeIdFlit,
});

/** La fila pública (RN-TC-T3) con sus soportes ya en DTO (sin `storageKey` ni `tamanoBytes`). */
function filaTramiteDto(alc: AlcancePublico, f: FilaTramite, soportes: readonly SoportePublicoInterno[]): TramiteTorreCliente {
  const nombres = new Map(alc.companias.map((c) => [c.id, c.nombre]));
  return {
    id: f.id, placa: f.placa, idFlit: f.idFlit, tipoTramite: f.tipoTramite, estado: f.estado, creadoEn: iso(f.creadoEn),
    compania: alc.esCabeza && f.companiaId !== null ? nombres.get(f.companiaId) ?? null : null,
    soportes: soportes.map(soporteDto),
  };
}

export interface PedidoTramitesCliente extends FiltroTramitesCliente { pagina: number; tamano: TamanoPaginaTorreCliente }

/** RN-TC-T2/T3/T4/T6: una página de «Mis trámites» con sus soportes públicos y el registro PII de la lectura. */
export async function listarTramitesCliente(
  alc: AlcancePublico, p: PedidoTramitesCliente,
): Promise<{ resultado: ResultadoTramitesTorreCliente; registroPii: PiiAuditOpts }> {
  const cond = condicionListado(alc, p);
  const [filas, total] = await Promise.all([
    repoTramitesCliente.pagina(cond, p.tamano, (p.pagina - 1) * p.tamano),
    repoTramitesCliente.total(cond),
  ]);
  const soportes = filas.length > 0 ? await soportesPublicosDeTramites(filas.map((f) => f.id)) : new Map<string, SoportePublicoInterno[]>();
  const tramites = filas.map((f) => filaTramiteDto(alc, f, soportes.get(f.id) ?? []));
  return {
    resultado: { rango: { desde: p.rango.desde, hasta: p.rango.hasta }, pagina: p.pagina, tamano: p.tamano, total, filas: tramites },
    registroPii: {
      resourceTipo: 'flito_tramite', resourceId: alc.clienteId, accion: 'read', camposAccedidos: ['placa'],
      motivo: `${MOTIVO} · filas=${tramites.length}/${total}${p.placa ? ' · filtro=placa' : ''}`,
    },
  };
}

/**
 * RN-TC-T4: el soporte descargable, o `null` (trámite fuera de la concesión, soporte de otro trámite, de dinero o
 * inexistente: la ruta responde el MISMO 404). Las dos lecturas van en paralelo para que el tiempo no delate la rama.
 */
export async function soporteDescargableCliente(
  alc: AlcancePublico, tramiteId: string, soporteId: string,
): Promise<SoportePublicoInterno | null> {
  const [propio, publicos] = await Promise.all([
    repoTramitesCliente.existe(and(eq(T.id, tramiteId), condicionConcesion(alc))!),
    soportesPublicosDeTramites([tramiteId]),
  ]);
  if (!propio) return null;
  return publicos.get(tramiteId)?.find((s) => s.id === soporteId) ?? null;
}

/** Abre el soporte en streaming desde storage (sin firmar nada, D11). */
export async function abrirSoporteCliente(s: SoportePublicoInterno): Promise<Readable> {
  return await getEntityDocumentStream(s.storageKey) as unknown as Readable;
}

/** D13: la descarga individual. */
export const registroPiiSoporte = (alc: AlcancePublico, s: SoportePublicoInterno): PiiAuditOpts => ({
  resourceTipo: 'flito_tramite', resourceId: alc.clienteId, accion: 'export', camposAccedidos: [...CAMPOS_PII_ZIP_SOPORTES],
  motivo: `${MOTIVO} · soporte=${s.id} · origen=${s.origen} · tipo=${s.tipo}`,
});

/** RN-TC-T5/T12: los trámites pedidos que SON de la concesión (los ajenos se descartan sin rastro), en orden estable. */
export async function identidadesZipCliente(alc: AlcancePublico, ids: readonly string[]): Promise<FilaZip[]> {
  if (ids.length === 0) return [];
  return repoTramitesCliente.identidadesZip(and(inArray(T.id, [...ids]), condicionConcesion(alc))!);
}

/** D13: el ZIP (`registros` = trámites de la concesión pedidos; `documentos` = archivos que salen; `omitidos` = ilegibles). */
export const registroPiiZip = (
  alc: AlcancePublico, tipos: readonly TipoZipTorreCliente[], registros: number, documentos: number, omitidos: number,
): PiiAuditOpts => ({
  resourceTipo: 'flito_tramite', resourceId: alc.clienteId, accion: 'export', camposAccedidos: [...CAMPOS_PII_ZIP_SOPORTES],
  motivo: `${MOTIVO} · zip · tipos=${tipos.join(',')} · registros=${registros} · documentos=${documentos} · omitidos=${omitidos}`,
});

/** D13: «seleccionar todos los del periodo» (lectura de filas con placa; conteos, nunca token ni placa). */
export const registroPiiSeleccion = (
  alc: AlcancePublico, filas: number, total: number, truncado: boolean, conPlaca: boolean,
): PiiAuditOpts => ({
  resourceTipo: 'flito_tramite', resourceId: alc.clienteId, accion: 'read', camposAccedidos: ['placa'],
  motivo: `${MOTIVO} · seleccion · filas=${filas}/${total}${truncado ? ' · truncado' : ''}${conPlaca ? ' · filtro=placa' : ''}`,
});

/** Trámites que se piden a la base por tanda en `/seleccion` (con `soportesPublicosDeTramites` por tanda: número fijo de consultas). */
export const LOTE_SELECCION_TRAMITES = 150;

/**
 * RN-TC-T13: «seleccionar todos los del periodo». Recorre el listado (mismo predicado y orden que `listarTramitesCliente`)
 * por tandas; se queda con los primeros `ZIP_SOPORTES_MAX_REGISTROS` trámites que tienen ≥1 soporte descargable en ZIP y
 * sigue contando los demás para `total`, hasta recorrer el periodo o llegar al tope de revisados (entonces `truncado`).
 */
export async function seleccionarTramitesCliente(
  alc: AlcancePublico, f: FiltroTramitesCliente,
): Promise<{ resultado: ResultadoSeleccionTramitesTorreCliente; registroPii: PiiAuditOpts }> {
  const cond = condicionListado(alc, f);
  const filas: TramiteTorreCliente[] = [];
  let total = 0;
  let revisados = 0;
  let truncado = false;
  for (;;) {
    const lote = await repoTramitesCliente.pagina(cond, LOTE_SELECCION_TRAMITES, revisados);
    if (lote.length === 0) break;
    const soportes = await soportesPublicosDeTramites(lote.map((t) => t.id));
    for (const t of lote) {
      const propios = soportes.get(t.id) ?? [];
      if (!propios.some((s) => tipoZipDeSoporteTorreCliente(s.origen, s.tipo) !== null)) continue;
      total += 1;
      if (filas.length < ZIP_SOPORTES_MAX_REGISTROS) filas.push(filaTramiteDto(alc, t, propios));
    }
    revisados += lote.length;
    if (lote.length < LOTE_SELECCION_TRAMITES) break;
    if (revisados >= SELECCION_TRAMITES_MAX_REVISADOS_TORRE_CLIENTE) {
      truncado = (await repoTramitesCliente.pagina(cond, 1, revisados)).length > 0;
      break;
    }
  }
  if (total > filas.length) truncado = true;
  return {
    resultado: { rango: { desde: f.rango.desde, hasta: f.rango.hasta }, total, truncado, filas },
    registroPii: registroPiiSeleccion(alc, filas.length, total, truncado, !!f.placa),
  };
}
