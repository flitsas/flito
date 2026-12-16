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
//   RN-TC-T5  ZIP: `RegistroZip` solo de trámites de la concesión (los ajenos se descartan en silencio), sin
//             `facturaVentaFlitId`, `fuente` ni `idFlit2` (la factura de FLIT es dinero, D12).
//   RN-TC-T6  Cada lectura devuelve su registro de `pii_access_log` (D13): `resource_id` = cliente, conteo en `motivo`,
//             nunca token ni placa. La ruta lo escribe con `logPiiAccessOrThrow` (falla cerrado).
//   Logs      Ninguno aquí.
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import type {
  ResultadoTramitesTorreCliente, SoporteTramiteTorreCliente, TamanoPaginaTorreCliente, TipoZipTorreCliente,
  TramiteTorreCliente,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  flitoDerechosTramite, flitoImpuestos, flitoTramites, organismosTransitoConfig, vehicles,
} from '../../db/schema.js';
import { getEntityDocumentStream } from '../../services/storage.js';
import type { PiiAuditOpts } from '../../shared/pii-audit.js';
import { soportesPublicosDeTramites, type SoportePublicoInterno } from '../../shared/soportes/soportes-publicos.js';
import { CAMPOS_PII_ZIP_SOPORTES, type RegistroZip } from '../../shared/soportes/soportes-zip.js';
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
interface FilaZip {
  id: string; placa: string | null; organismoAlias: string | null; organismoCodigo: string | null;
  creadoEn: Date | string; soatId: string | null; impuestoId: string | null; derechoId: string | null;
}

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
  /** Las mismas columnas que `registrosZipTramites` (placa de `vehicles`, organismo), más derecho y `CREADO`. */
  async registrosZip(cond: SQL): Promise<FilaZip[]> {
    return db.select({
      id: T.id, placa: vehicles.plate, organismoAlias: organismosTransitoConfig.alias, organismoCodigo: T.organismoCodigo,
      creadoEn: sql<Date | string>`${CREADO}`, soatId: T.soatId, impuestoId: flitoImpuestos.id, derechoId: flitoDerechosTramite.id,
    }).from(T)
      .innerJoin(vehicles, eq(T.vehiculoId, vehicles.id))
      .leftJoin(organismosTransitoConfig, eq(T.organismoCodigo, organismosTransitoConfig.codigo))
      .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, T.id))
      .leftJoin(flitoDerechosTramite, eq(flitoDerechosTramite.tramiteId, T.id))
      .where(cond);
  },
};

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();

/** El DTO público del soporte: sin `storageKey` (D11). */
export const soporteDto = (s: SoportePublicoInterno): SoporteTramiteTorreCliente => ({
  id: s.id, origen: s.origen, tipo: s.tipo, nombreArchivo: s.nombreArchivo, subidoEn: s.subidoEn,
  heredadoDeIdFlit: s.heredadoDeIdFlit,
});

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
  const nombres = new Map(alc.companias.map((c) => [c.id, c.nombre]));
  const tramites: TramiteTorreCliente[] = filas.map((f) => ({
    id: f.id, placa: f.placa, idFlit: f.idFlit, tipoTramite: f.tipoTramite, estado: f.estado, creadoEn: iso(f.creadoEn),
    compania: alc.esCabeza && f.companiaId !== null ? nombres.get(f.companiaId) ?? null : null,
    soportes: (soportes.get(f.id) ?? []).map(soporteDto),
  }));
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

/** RN-TC-T5: los registros del ZIP, solo de la concesión. `tramiteId` = ancla de logística (§13.7). */
export async function registrosZipCliente(alc: AlcancePublico, ids: readonly string[]): Promise<RegistroZip[]> {
  if (ids.length === 0) return [];
  const filas = await repoTramitesCliente.registrosZip(and(inArray(T.id, [...ids]), condicionConcesion(alc))!);
  return filas.map((f) => ({
    registroId: f.id, placa: f.placa, organismoAlias: f.organismoAlias, organismoCodigo: f.organismoCodigo,
    createdAt: new Date(f.creadoEn), soatId: f.soatId, impuestoId: f.impuestoId, derechoId: f.derechoId, tramiteId: f.id,
  }));
}

/** D13: el ZIP (`registros` = trámites de la concesión pedidos; `pdfs` = consolidados que salen). */
export const registroPiiZip = (
  alc: AlcancePublico, tipos: readonly TipoZipTorreCliente[], registros: number, pdfs: number,
): PiiAuditOpts => ({
  resourceTipo: 'flito_tramite', resourceId: alc.clienteId, accion: 'export', camposAccedidos: [...CAMPOS_PII_ZIP_SOPORTES],
  motivo: `${MOTIVO} · zip · tipos=${tipos.join(',')} · registros=${registros} · pdfs=${pdfs}`,
});
