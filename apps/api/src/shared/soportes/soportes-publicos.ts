// Épica #14682 (ADR-0058 addendum D10) — soportes PÚBLICOS de «Mis trámites» (torre del cliente por enlace sin login).
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §13.3.
//
// Es una lectura APARTE de `soportesDeTramite` (Gestión), atada a ella por un test de paridad y una centinela:
//   · Lista blanca de ORIGEN × TIPO (`SOPORTES_PUBLICOS_TORRE_CLIENTE`). El tipo también va en lista blanca porque un
//     comprobante de la puerta universal aplicado a un SOAT o a un derecho deja `soat_id`/`derecho_id` en el soporte
//     hijo (HU #12629): con lista blanca solo de origen, un `comprobante_pago` se colaría como «soat».
//   · Logística = solo el acta `punto='cliente'`; la foto del propietario (biométrico) no se lee (decisión de David).
//   · Solo se CONSULTAN los cuatro orígenes públicos. Factura electrónica (Siigo), comprobantes aplicados y conciliación
//     no se leen: no se lee lo que no se va a devolver (`ORIGENES_SOPORTE_NO_PUBLICOS`, con su motivo).
//   · Un origen nuevo en `soportes-consulta.ts` rompe la centinela hasta que alguien decide aquí; por omisión queda fuera.
//   · No firma URLs (`/api/files`): devuelve el `storageKey` en un tipo INTERNO (`SoportePublicoInterno`) que la ruta
//     usa para transmitir la descarga y que el DTO público nunca lleva (D11).
//   · Número FIJO de consultas para N trámites (sin N+1): anclas, hermanos de impuesto, origen del SOAT, soportes y
//     logística. Las tres primeras van en serie porque las siguientes dependen de sus anclas.
import { and, asc, eq, inArray, notInArray, or, sql, type SQL } from 'drizzle-orm';
import {
  TipoSoporte, type OrigenSoporteTorreCliente, type SoporteTramiteTorreCliente,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  flitoDerechosTramite, flitoImpuestos, flitoLogisticaActas, flitoLogisticaDocumentos, flitoSoportes, flitoTramites,
} from '../../db/schema.js';
import { impuestosCompartidosConTramites } from '../../modules/flito-impuestos/impuesto-hermanos.js';
import { TIPOS_SOPORTE_FUERA_DE_LISTA } from './soportes-consulta.js';
import { soporteVigente } from './soporte-vigente.js';

/**
 * `flito_soportes.tipo` del recibo del derecho de tránsito. Es el valor de `TIPO_SOPORTE_DERECHO`
 * (`flito-derechos.service.ts`), repetido aquí para no arrastrar ese servicio a `shared/`; un test fija la igualdad.
 */
export const TIPO_SOPORTE_DERECHO_TRAMITE = 'derecho_tramite';

/** Tipo con el que `soportes-consulta.ts` lista el acta de entrega firmada de logística. */
export const TIPO_ACTA_ENTREGA = 'acta_entrega';

/**
 * D10: qué tipos admite cada origen público. La `factura_venta` que sale aquí es la del vehículo (adjunto sobre
 * `soat_id`/`impuesto_id`), no la que emite FLIT (esa no vive en `flito_soportes`).
 *
 * Logística: SOLO el acta de entrega `punto='cliente'`. La foto de `flito_logistica_documentos.foto_storage_key` es la
 * **foto del propietario** embebida en el código de la LT (dato biométrico): queda fuera del enlace público por
 * decisión de David (2026-12-11, AGENTS §16), y la lectura pública ni siquiera la consulta.
 */
export const SOPORTES_PUBLICOS_TORRE_CLIENTE: Readonly<Record<OrigenSoporteTorreCliente, readonly string[]>> = {
  soat: [TipoSoporte.FACTURA_SOAT, TipoSoporte.FACTURA_VENTA],
  impuesto: [
    TipoSoporte.RECIBO_IMPUESTO, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, TipoSoporte.RECIBO_CAJA_IMPUESTO,
    TipoSoporte.FACTURA_VENTA,
  ],
  derecho: [TIPO_SOPORTE_DERECHO_TRAMITE],
  logistica: [TIPO_ACTA_ENTREGA],
};

/** Orígenes de `soportes-consulta.ts` que NUNCA salen por el enlace público, con el motivo (centinela D10). */
export const ORIGENES_SOPORTE_NO_PUBLICOS: Readonly<Record<string, string>> = {
  factura_electronica: 'Factura electrónica de Siigo: es dinero de FLIT, no un documento del vehículo.',
  comprobante: 'Comprobantes aplicados por la puerta universal (honorarios, documento_tramite, comprobante_pago, '
    + 'consolidado_comprobantes): son pagos.',
  conciliacion: 'Comprobante PSE de la boleta de conciliación: es el pago de FLIT a la financiera.',
};

/** ¿El par origen × tipo está en la lista blanca? Fuera de lista (`TIPOS_SOPORTE_FUERA_DE_LISTA`) nunca. */
export function esSoportePublico(origen: string, tipo: string): boolean {
  if (TIPOS_SOPORTE_FUERA_DE_LISTA.includes(tipo)) return false;
  const admitidos = (SOPORTES_PUBLICOS_TORRE_CLIENTE as Record<string, readonly string[] | undefined>)[origen];
  return admitidos !== undefined && admitidos.includes(tipo);
}

/**
 * El soporte público con lo que la ruta necesita para transmitirlo. **Nunca** sale en un DTO.
 * `tamanoBytes` (ZIP, RN-TC-T12): `flito_soportes.tamano_bytes`; `null` en el acta de logística (la tabla no lo guarda).
 */
export interface SoportePublicoInterno extends SoporteTramiteTorreCliente { storageKey: string; tamanoBytes: number | null }

/** Lo que se lee del trámite para anclar sus soportes. */
interface AnclaTramite { tramiteId: string; soatId: string | null; companiaId: number | null; impuestoId: string | null; derechoId: string | null }

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();

/** Del más reciente al más antiguo (el mismo criterio que `soportes-consulta.ts`). */
const porSubidoDesc = (a: SoportePublicoInterno, b: SoportePublicoInterno): number => b.subidoEn.localeCompare(a.subidoEn);

/** 1. Anclas: SOAT, impuesto y derecho de cada trámite (impuesto y derecho son 1:1 con el trámite: `tramite_id UNIQUE`). */
async function anclasDe(ids: readonly string[]): Promise<AnclaTramite[]> {
  return db.select({
    tramiteId: flitoTramites.id, soatId: flitoTramites.soatId, companiaId: flitoTramites.companiaId,
    impuestoId: flitoImpuestos.id, derechoId: flitoDerechosTramite.id,
  }).from(flitoTramites)
    .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, flitoTramites.id))
    .leftJoin(flitoDerechosTramite, eq(flitoDerechosTramite.tramiteId, flitoTramites.id))
    .where(inArray(flitoTramites.id, [...ids]));
}

/** 3. Origen de cada SOAT (el trámite ligado más antiguo): el criterio de `heredadoDelSoat`, por lote. */
async function origenesDeSoat(soatIds: readonly string[]): Promise<Map<string, { id: string; idFlit: string; companiaId: number | null }>> {
  const m = new Map<string, { id: string; idFlit: string; companiaId: number | null }>();
  if (soatIds.length === 0) return m;
  const filas = await db.selectDistinctOn([flitoTramites.soatId], {
    soatId: flitoTramites.soatId, id: flitoTramites.id, idFlit: flitoTramites.idFlit, companiaId: flitoTramites.companiaId,
  }).from(flitoTramites)
    .where(inArray(flitoTramites.soatId, [...soatIds]))
    .orderBy(flitoTramites.soatId, asc(sql`COALESCE(${flitoTramites.fechaCreacionFlit}, ${flitoTramites.createdAt})`), asc(flitoTramites.id));
  for (const f of filas) if (f.soatId) m.set(f.soatId, { id: f.id, idFlit: f.idFlit, companiaId: f.companiaId });
  return m;
}

interface FilaSoporte {
  id: string; tipo: string; nombreArchivo: string; storageKey: string; subidoEn: Date | string; tamanoBytes: number | null;
  soatId: string | null; impuestoId: string | null; derechoId: string | null;
}

const tiposDe = (o: 'soat' | 'impuesto' | 'derecho'): string[] => [...SOPORTES_PUBLICOS_TORRE_CLIENTE[o]];

/** 4. `flito_soportes` vigentes de las anclas, con el tipo EN LA LISTA BLANCA DEL ORIGEN dentro del `where`. */
async function soportesDeAnclas(soatIds: string[], impuestoIds: string[], derechoIds: string[]): Promise<FilaSoporte[]> {
  const ramas: SQL[] = [];
  if (soatIds.length) ramas.push(and(inArray(flitoSoportes.soatId, soatIds), inArray(flitoSoportes.tipo, tiposDe('soat')))!);
  if (impuestoIds.length) ramas.push(and(inArray(flitoSoportes.impuestoId, impuestoIds), inArray(flitoSoportes.tipo, tiposDe('impuesto')))!);
  if (derechoIds.length) ramas.push(and(inArray(flitoSoportes.derechoId, derechoIds), inArray(flitoSoportes.tipo, tiposDe('derecho')))!);
  if (ramas.length === 0) return [];
  return db.select({
    id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo,
    storageKey: flitoSoportes.storageKey, subidoEn: flitoSoportes.subidoEn, tamanoBytes: flitoSoportes.tamanoBytes,
    soatId: flitoSoportes.soatId, impuestoId: flitoSoportes.impuestoId, derechoId: flitoSoportes.derechoId,
  }).from(flitoSoportes)
    .where(and(or(...ramas), soporteVigente(), notInArray(flitoSoportes.tipo, [...TIPOS_SOPORTE_FUERA_DE_LISTA])));
}

/**
 * 5. Logística: SOLO las actas `punto='cliente'` de los documentos del trámite (la de organismo es multi-compañía, HU
 * #14109). No se proyecta la foto del propietario: no se lee lo que no se va a devolver.
 */
async function logisticaDe(ids: readonly string[]) {
  return db.select({
    tramiteId: flitoLogisticaDocumentos.tramiteId, createdAt: flitoLogisticaDocumentos.createdAt,
    actaPdf: flitoLogisticaActas.pdfStorageKey, actaEn: flitoLogisticaActas.createdAt, actaId: flitoLogisticaActas.id,
  }).from(flitoLogisticaDocumentos)
    .innerJoin(flitoLogisticaActas, and(eq(flitoLogisticaDocumentos.actaId, flitoLogisticaActas.id), eq(flitoLogisticaActas.punto, 'cliente')))
    .where(inArray(flitoLogisticaDocumentos.tramiteId, [...ids]));
}

function agrupar<T>(filas: readonly T[], clave: (f: T) => string | null | undefined): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const f of filas) {
    const k = clave(f);
    if (!k) continue;
    const arr = m.get(k) ?? [];
    arr.push(f); m.set(k, arr);
  }
  return m;
}

/**
 * Soportes públicos de N trámites (D10), por lote y sin firmar. La lista de un trámite es, por construcción,
 * `soportesDeTramite(id, { conHermanos: true })` filtrada por {@link esSoportePublico} (test de paridad).
 * Un id que no existe simplemente no aparece en el mapa; la frontera (concesión) la aplica quien llama.
 */
export async function soportesPublicosDeTramites(ids: readonly string[]): Promise<Map<string, SoportePublicoInterno[]>> {
  const salida = new Map<string, SoportePublicoInterno[]>();
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return salida;

  const anclas = await anclasDe(unicos);
  const porTramite = new Map<string, AnclaTramite>();
  // `soportesDeTramite` toma UNA fila del join (`limit(1)`); impuesto y derecho son 1:1 (`tramite_id UNIQUE`), así que
  // la primera fila de cada trámite es la misma que vería Gestión.
  for (const a of anclas) if (!porTramite.has(a.tramiteId)) porTramite.set(a.tramiteId, a);
  const presentes = [...porTramite.keys()];
  if (presentes.length === 0) return salida;

  const [compartidos, origenes] = await Promise.all([
    impuestosCompartidosConTramites(db, presentes),
    origenesDeSoat([...new Set([...porTramite.values()].map((a) => a.soatId).filter((v): v is string => !!v))]),
  ]);
  // Mismo descarte que Gestión: el impuesto propio no se repite como «compartido».
  const compartidosPorTramite = agrupar(
    compartidos.filter((c) => c.impuestoId !== porTramite.get(c.tramiteId)?.impuestoId), (c) => c.tramiteId,
  );

  const soatIds = [...new Set([...porTramite.values()].map((a) => a.soatId).filter((v): v is string => !!v))];
  const impuestoIds = [...new Set([
    ...[...porTramite.values()].map((a) => a.impuestoId).filter((v): v is string => !!v),
    ...compartidos.map((c) => c.impuestoId),
  ])];
  const derechoIds = [...new Set([...porTramite.values()].map((a) => a.derechoId).filter((v): v is string => !!v))];

  const [soportes, logistica] = await Promise.all([soportesDeAnclas(soatIds, impuestoIds, derechoIds), logisticaDe(presentes)]);
  const porSoat = agrupar(soportes, (s) => s.soatId);
  const porImpuesto = agrupar(soportes, (s) => s.impuestoId);
  const porDerecho = agrupar(soportes, (s) => s.derechoId);
  const logisticaPorTramite = agrupar(logistica, (d) => d.tramiteId);

  const vista = (s: FilaSoporte, origen: OrigenSoporteTorreCliente, heredadoDeIdFlit: string | null): SoportePublicoInterno => ({
    id: s.id, origen, tipo: s.tipo, nombreArchivo: s.nombreArchivo, subidoEn: iso(s.subidoEn), heredadoDeIdFlit,
    storageKey: s.storageKey, tamanoBytes: s.tamanoBytes === null || s.tamanoBytes === undefined ? null : Number(s.tamanoBytes),
  });

  for (const [tramiteId, a] of porTramite) {
    const lista: SoportePublicoInterno[] = [];

    // Logística: el acta `cliente`, una sola vez aunque cubra varios documentos (nunca la foto del propietario).
    const actasVistas = new Set<string>();
    for (const d of logisticaPorTramite.get(tramiteId) ?? []) {
      if (d.actaPdf && d.actaId && !actasVistas.has(d.actaId)) {
        actasVistas.add(d.actaId);
        lista.push({
          id: d.actaId, origen: 'logistica', tipo: TIPO_ACTA_ENTREGA, nombreArchivo: 'Acta de entrega.pdf',
          subidoEn: iso(d.actaEn ?? d.createdAt), heredadoDeIdFlit: null, storageKey: d.actaPdf, tamanoBytes: null,
        });
      }
    }

    if (a.soatId) {
      // D5 (`heredadoDelSoat`): heredado solo si el origen es otro trámite de la MISMA compañía.
      const o = origenes.get(a.soatId);
      const heredado = o && o.id !== tramiteId && a.companiaId !== null && o.companiaId === a.companiaId ? o.idFlit : null;
      for (const s of porSoat.get(a.soatId) ?? []) lista.push(vista(s, 'soat', heredado));
    }
    if (a.impuestoId) for (const s of porImpuesto.get(a.impuestoId) ?? []) lista.push(vista(s, 'impuesto', null));
    for (const c of compartidosPorTramite.get(tramiteId) ?? []) {
      for (const s of porImpuesto.get(c.impuestoId) ?? []) lista.push(vista(s, 'impuesto', String(c.idFlitDueno ?? '')));
    }
    if (a.derechoId) for (const s of porDerecho.get(a.derechoId) ?? []) lista.push(vista(s, 'derecho', null));

    // Filtro redundante en memoria (como `soportesDeSoat`): la garantía no depende de que el `where` siga ahí.
    salida.set(tramiteId, lista.filter((s) => esSoportePublico(s.origen, s.tipo)).sort(porSubidoDesc));
  }
  return salida;
}
