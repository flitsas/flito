// Épica #14713 (docs/diseno/epica-14713-arranque-por-modalidad.md, «Delta de ejecución por volumen») — ARRANQUE por
// lotes al habilitar SOAT o impuesto (organismo `autogestionado` → `requiere_gestion`; compañía que deja de autogestionar).
//
//   · Outbox: el guardado encola un trabajo en `flito_reconciliaciones` en SU transacción (`encolarArranque`); el worker
//     (`reconciliar-por-modalidad.cron.ts`) lo procesa con `procesarLote`. Un trabajo `en_curso` por ámbito y concepto.
//   · Lote = transacción corta: reclama el trabajo con `FOR UPDATE SKIP LOCKED`, toma hasta 200 trámites del prefiltro
//     después del cursor (orden por id) y arranca cada uno en su SAVEPOINT con `arrancarTramiteGuardado` y solo el
//     concepto del trabajo: la regla de arranque es la misma del sync, no una copia en SQL. Un trámite que falla revierte
//     su savepoint, suma `fallidos` y se loguea (nombre del error + id del trámite). Cursor, contadores y latido van en la
//     MISMA transacción: si el proceso muere, el lote se revierte entero y el siguiente tick retoma del cursor.
//   · Lote < 200 → `terminado` + auditoría de resumen. Lote que falla entero → en otra transacción `intentos += 1`,
//     `ultimo_error` (solo el nombre) y `proximo_intento_en = now() + min(2^intentos × 30 s, 15 min)`; un lote bueno
//     reinicia `intentos`. Sin estado terminal de fallo.
//   · Ámbitos cruzados: `resolverImpuesto` relee la modalidad con la tx y el lote relee la compañía, así que un trabajo
//     cuyo ámbito dejó de aplicar deja de crear solo. Un retiro del mismo ámbito y concepto lo cancela.
//   · Sin PII: ámbito, ids y contadores. Nunca VIN, placa ni el mensaje del error.
import { and, eq, gt, inArray, isNotNull, isNull, not, notExists, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { clients, flitoImpuestos, flitoReconciliaciones, flitoTramites } from '../../db/schema.js';
import type { ArranqueReconciliacion, EstadoArranqueReconciliacion } from '@operaciones/shared-types';
import { loggerFor } from '../../shared/logger.js';
import { organismoAutogestionaSql, type CompaniaRow } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import { arrancarTramiteGuardado, COLUMNAS_TRAMITE_GUARDADO } from './arrancar-tramite-guardado.js';
import type { ConceptosArranque, ContadoresArranque } from './flito-sync.service.js';
import { auditSistema } from './descarte-comun.js';
import { alcanceTramiteSql, type AmbitoReconciliacion, type ConceptoReconciliacion } from './retirar-pendientes-autogestion.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type FilaTrabajo = typeof flitoReconciliaciones.$inferSelect;

const log = loggerFor('flito-reconciliacion');

/** Trámites por lote (diseño: 200). */
export const TAMANO_LOTE = 200;
/** Backoff de un lote fallido: 2^intentos × 30 s, con techo de 15 min. */
export const BACKOFF_BASE_S = 30;
export const BACKOFF_TECHO_S = 15 * 60;
/** Tope del exponente: 2^6 × 30 s ya pasa los 15 min; sin él, `power(2, intentos)` se desborda en float8 (~1023). */
export const BACKOFF_EXPONENTE_TOPE = 6;

export interface PedidoArranque {
  concepto: ConceptoReconciliacion;
  ambito: AmbitoReconciliacion;
  anio: number;
  actor: { usuarioId: number | null; nombre: string };
}

export function arranqueDto(f: FilaTrabajo): ArranqueReconciliacion {
  return {
    id: f.id,
    concepto: f.concepto as ArranqueReconciliacion['concepto'],
    estado: f.estado as EstadoArranqueReconciliacion,
    revisados: f.revisados, creados: f.creados, bloqueados: f.bloqueados, fallidos: f.fallidos,
    reintentando: f.intentos > 0,
    creadoEn: f.creadoEn.toISOString(),
    terminadoEn: f.terminadoEn ? f.terminadoEn.toISOString() : null,
  };
}

const ambitoDeTrabajo = (a: AmbitoReconciliacion): SQL | undefined => (a.tipo === 'organismo'
  ? and(eq(flitoReconciliaciones.ambito, 'organismo'), eq(flitoReconciliaciones.organismoCodigo, a.organismoCodigo))
  : and(eq(flitoReconciliaciones.ambito, 'compania'), eq(flitoReconciliaciones.companiaId, a.companiaId)));

/**
 * Encola el arranque en la transacción del guardado. Si ya hay uno `en_curso` del mismo ámbito y concepto (índice único
 * parcial), no crea otro y devuelve el existente (`ON CONFLICT DO NOTHING`).
 */
export async function encolarArranque(tx: Tx, p: PedidoArranque): Promise<ArranqueReconciliacion> {
  const [nuevo] = await tx.insert(flitoReconciliaciones).values({
    ambito: p.ambito.tipo,
    organismoCodigo: p.ambito.tipo === 'organismo' ? p.ambito.organismoCodigo : null,
    companiaId: p.ambito.tipo === 'compania' ? p.ambito.companiaId : null,
    concepto: p.concepto, anio: p.anio,
    creadoPorId: p.actor.usuarioId, creadoPorNombre: p.actor.nombre.slice(0, 150),
  }).onConflictDoNothing().returning();
  if (nuevo) return arranqueDto(nuevo);
  const [existente] = await tx.select().from(flitoReconciliaciones)
    .where(and(eq(flitoReconciliaciones.estado, 'en_curso'), eq(flitoReconciliaciones.concepto, p.concepto), ambitoDeTrabajo(p.ambito)))
    .limit(1);
  if (!existente) throw new Error('No se pudo encolar el arranque de la reconciliación');
  return arranqueDto(existente);
}

/** Arranques del ámbito: los `en_curso` y el último terminal de cada concepto (más reciente primero). */
export async function leerArranques(ambito: AmbitoReconciliacion): Promise<ArranqueReconciliacion[]> {
  const filas = await db.select().from(flitoReconciliaciones)
    .where(ambitoDeTrabajo(ambito))
    .orderBy(sql`${flitoReconciliaciones.creadoEn} DESC`)
    .limit(50);
  const vistos = new Set<string>();
  const out: ArranqueReconciliacion[] = [];
  for (const f of filas) {
    if (f.estado === 'en_curso') { out.push(arranqueDto(f)); continue; }
    if (vistos.has(f.concepto)) continue;
    vistos.add(f.concepto);
    out.push(arranqueDto(f));
  }
  return out;
}

/** Prefiltro SQL de los trámites del trabajo (quien decide es `arrancarTramiteGuardado`). */
function prefiltro(t: FilaTrabajo): SQL | undefined {
  const base = and(
    alcanceTramiteSql('flito_tramites', t.anio),
    eq(flitoTramites.retenido, false),
    isNotNull(flitoTramites.organismoCodigo),
    isNotNull(flitoTramites.companiaId),
    t.cursorTramiteId ? gt(flitoTramites.id, t.cursorTramiteId) : undefined,
  );
  const ambito = t.ambito === 'organismo'
    ? eq(flitoTramites.organismoCodigo, t.organismoCodigo!)
    : eq(flitoTramites.companiaId, t.companiaId!);
  if (t.concepto === 'soat') return and(base, ambito, isNull(flitoTramites.soatId));
  return and(
    base, ambito,
    notExists(db.select({ x: sql`1` }).from(flitoImpuestos).where(eq(flitoImpuestos.tramiteId, flitoTramites.id))),
    // Habilitar impuestos por compañía exige además que el organismo del trámite lo gestione FLITO.
    t.ambito === 'compania' ? not(organismoAutogestionaSql(flitoTramites.organismoCodigo)) : undefined,
  );
}

const contadoresVacios = (): ContadoresArranque => ({
  soatCreados: 0, soatBloqueadosPorVin: 0, impuestosCreados: 0, impuestosBloqueadosPorVehiculo: 0,
});

export interface ResultadoLote { trabajoId: string; procesados: number; terminado: boolean }

/** Nombre del error para log y columna: nunca su mensaje (puede traer datos de la fila). */
const nombreError = (e: unknown): string => (e instanceof Error ? e.name : 'error').slice(0, 60);

/** El lote propiamente dicho, dentro de su transacción. `reclamado` recibe el id apenas se reclama (para el backoff). */
async function loteEnTx(tx: Tx, reclamado: { id: string | null }): Promise<ResultadoLote | null> {
  const [trabajo] = await tx.select().from(flitoReconciliaciones)
    .where(and(eq(flitoReconciliaciones.estado, 'en_curso'), sql`${flitoReconciliaciones.proximoIntentoEn} <= now()`))
    .orderBy(flitoReconciliaciones.creadoEn).limit(1).for('update', { skipLocked: true });
  if (!trabajo) return null;
  reclamado.id = trabajo.id;

  const tramites = await tx.select({ ...COLUMNAS_TRAMITE_GUARDADO, companiaId: flitoTramites.companiaId })
    .from(flitoTramites).where(prefiltro(trabajo)).orderBy(flitoTramites.id).limit(TAMANO_LOTE);

  const ids = [...new Set(tramites.map((t) => t.companiaId).filter((x): x is number => x !== null))];
  const companias = new Map<number, CompaniaRow>(
    ids.length ? (await tx.select().from(clients).where(inArray(clients.id, ids))).map((c) => [c.id, c]) : [],
  );
  const conceptos: ConceptosArranque = { soat: trabajo.concepto === 'soat', impuesto: trabajo.concepto === 'impuesto' };
  let creados = 0; let bloqueados = 0; let fallidos = 0;
  for (const t of tramites) {
    const compania = t.companiaId === null ? undefined : companias.get(t.companiaId);
    if (!compania) continue;
    const r = contadoresVacios();
    try {
      await tx.transaction((sp) => arrancarTramiteGuardado(sp, t, compania, r, conceptos));
    } catch (e) {
      fallidos += 1;
      log.warn({ trabajoId: trabajo.id, tramiteId: t.id, err: nombreError(e) }, 'arranque de un trámite falló en la reconciliación');
      continue;
    }
    creados += r.impuestosCreados + r.soatCreados;
    bloqueados += r.impuestosBloqueadosPorVehiculo + r.soatBloqueadosPorVin;
  }

  const terminado = tramites.length < TAMANO_LOTE;
  const cursor = tramites.length ? tramites[tramites.length - 1].id : trabajo.cursorTramiteId;
  const [despues] = await tx.update(flitoReconciliaciones).set({
    cursorTramiteId: cursor,
    revisados: sql`${flitoReconciliaciones.revisados} + ${tramites.length}`,
    creados: sql`${flitoReconciliaciones.creados} + ${creados}`,
    bloqueados: sql`${flitoReconciliaciones.bloqueados} + ${bloqueados}`,
    fallidos: sql`${flitoReconciliaciones.fallidos} + ${fallidos}`,
    intentos: 0, ultimoError: null, latidoEn: sql`now()`,
    ...(terminado ? { estado: 'terminado', terminadoEn: sql`now()` } : {}),
  }).where(eq(flitoReconciliaciones.id, trabajo.id)).returning();
  if (terminado) {
    const ambito = despues.ambito === 'organismo' ? `organismo ${despues.organismoCodigo}` : `compañía ${despues.companiaId}`;
    await auditSistema(tx, {
      resource: 'flito_reconciliacion', resourceId: despues.id,
      detail: `Arranque de ${despues.concepto} terminado (${ambito}, año ${despues.anio}): ${despues.revisados} revisados, `
        + `${despues.creados} creados, ${despues.bloqueados} bloqueados, ${despues.fallidos} fallidos.`,
    });
  }
  return { trabajoId: trabajo.id, procesados: tramites.length, terminado };
}

/**
 * Procesa UN lote del trabajo `en_curso` más antiguo que toque. `null` = no había trabajo. Un fallo del lote entero se
 * registra con backoff en otra transacción y se propaga.
 */
export async function procesarLote(): Promise<ResultadoLote | null> {
  const reclamado: { id: string | null } = { id: null };
  try {
    return await db.transaction((tx) => loteEnTx(tx, reclamado));
  } catch (e) {
    if (reclamado.id !== null) {
      await db.update(flitoReconciliaciones).set({
        intentos: sql`${flitoReconciliaciones.intentos} + 1`,
        ultimoError: nombreError(e),
        proximoIntentoEn: sql`now() + make_interval(secs => LEAST(power(2, LEAST(${flitoReconciliaciones.intentos} + 1, ${BACKOFF_EXPONENTE_TOPE})) * ${BACKOFF_BASE_S}, ${BACKOFF_TECHO_S}))`,
        latidoEn: sql`now()`,
      }).where(and(eq(flitoReconciliaciones.id, reclamado.id), eq(flitoReconciliaciones.estado, 'en_curso')));
    }
    throw e;
  }
}

/** Presupuesto de un tick: procesa lotes hasta ~20 s y cede. */
export const PRESUPUESTO_TICK_MS = 20_000;

/** Un tick del worker. Devuelve cuántos lotes procesó. */
export async function correrTickReconciliacion(ahora: () => number = Date.now): Promise<number> {
  const inicio = ahora();
  let lotes = 0;
  while (ahora() - inicio < PRESUPUESTO_TICK_MS) {
    let r: ResultadoLote | null;
    try {
      r = await procesarLote();
    } catch (e) {
      log.error({ err: nombreError(e) }, 'lote de la reconciliación falló; se reintenta con backoff');
      break;
    }
    if (!r) break;
    lotes += 1;
  }
  return lotes;
}
