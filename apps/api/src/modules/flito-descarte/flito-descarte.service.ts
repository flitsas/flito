// Bug #14921 — Descarte masivo de SOAT e impuestos viejos en `solicitado` que inflan las alertas del tablero.
// Vía de administración: `solicitado` → `descartado` con motivo `anulado` (sin borrar). No toca esquema.
//
// Universo = el MISMO predicado del tablero (`condSoatSinGestion` / `condImpuestoSinGestion` con
// `ANS_OPERATIVO.SIN_GESTION_HORAS`): lo que la alerta cuenta es exactamente lo que se puede descartar.
// Fechas en America/Bogota; `enviadoHasta` es INCLUSIVO (hasta el final de ese día).
// Decisión confirmada (David): NO se avisa a `enviado_por_id` (sin `registrarAvisoSolicitudRetirada`).
// No se usan `descartarSoat`/`descartarImpuesto`: están atadas al `ContextoDescarte` de un trámite muerto.
// Cada id va en su propia transacción corta; un fallo (incl. trigger FL409) lo omite sin tumbar el lote.
import { and, count, eq, gte, lt, sql, type SQL } from 'drizzle-orm';
import { ANS_OPERATIVO, EstadoImpuesto, EstadoSoat } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoImpuestos, flitoSoat, flitoTramites, vehicles } from '../../db/schema.js';
import { logger } from '../../shared/logger.js';
import { registrarCambio, ConceptoHistorial } from '../../shared/historial/estado-historial.js';
import { condImpuestoSinGestion, condSoatSinGestion } from '../flito-tablero/flito-tablero.service.js';
import { descartarSoportesDelRegistroEnTx } from '../flito-sync/descarte-soportes.js';
import { impuestoConHermanoNoMuerto } from '../flito-impuestos/impuesto-hermanos.js';

export const MAX_IDS_DESCARTE = 500;
export const LIMITE_CANDIDATOS = 1000;
const MOTIVO_HISTORIAL = 'Descarte masivo por administración (Bug #14921): anulado';

export type TipoDescarte = 'soat' | 'impuestos';
export type RazonOmitido = 'no_solicitado' | 'hermano_vivo' | 'no_existe' | 'error';

export class DescarteError extends Error {
  constructor(message: string, readonly code: string) { super(message); this.name = 'DescarteError'; }
}

export interface FiltroDescarte { tipo: TipoDescarte; enviadoDesde?: string; enviadoHasta: string; companiaId?: number }
export interface Candidato {
  id: string; placa: string | null; vin?: string; companiaId: number; companiaNombre: string; enviadoEn: Date | null; dias: number | null;
}
export interface ResultadoPrevisualizacion { total: number; candidatos: Candidato[] }
export interface ResultadoEjecucion { descartados: number; omitidos: { id: string; razon: RazonOmitido }[] }

/** Inicio del día Bogotá (inclusive) y del día SIGUIENTE (exclusivo) como instantes. */
const inicioBogota = (f: string): SQL => sql`((${f}::date)::timestamp AT TIME ZONE 'America/Bogota')`;
const finExclusivoBogota = (f: string): SQL => sql`(((${f}::date) + 1)::timestamp AT TIME ZONE 'America/Bogota')`;

function dias(enviadoEn: Date | null): number | null {
  return enviadoEn ? Math.floor((Date.now() - new Date(enviadoEn).getTime()) / 86_400_000) : null;
}

/** Vista previa. NO muta nada. `total` es el conteo real; `candidatos` va acotado a `LIMITE_CANDIDATOS`. */
export async function previsualizar(f: FiltroDescarte): Promise<ResultadoPrevisualizacion> {
  const horas = ANS_OPERATIVO.SIN_GESTION_HORAS;
  if (f.tipo === 'soat') {
    const where = and(
      condSoatSinGestion(horas),
      f.enviadoDesde ? gte(flitoSoat.enviadoEn, inicioBogota(f.enviadoDesde)) : undefined,
      lt(flitoSoat.enviadoEn, finExclusivoBogota(f.enviadoHasta)),
      f.companiaId ? eq(flitoSoat.companiaId, f.companiaId) : undefined,
    );
    const [c] = await db.select({ n: count() }).from(flitoSoat)
      .innerJoin(clients, eq(clients.id, flitoSoat.companiaId)).where(where);
    const filas = await db.select({
      id: flitoSoat.id, vin: flitoSoat.vin, placa: vehicles.plate, companiaId: flitoSoat.companiaId,
      companiaNombre: clients.name, enviadoEn: flitoSoat.enviadoEn,
    }).from(flitoSoat)
      .innerJoin(clients, eq(clients.id, flitoSoat.companiaId))
      .leftJoin(vehicles, eq(vehicles.id, flitoSoat.vehiculoId))
      .where(where).orderBy(flitoSoat.enviadoEn).limit(LIMITE_CANDIDATOS);
    return { total: Number(c?.n ?? 0), candidatos: filas.map((r) => ({ ...r, dias: dias(r.enviadoEn) })) };
  }
  const where = and(
    condImpuestoSinGestion(horas),
    f.enviadoDesde ? gte(flitoImpuestos.enviadoEn, inicioBogota(f.enviadoDesde)) : undefined,
    lt(flitoImpuestos.enviadoEn, finExclusivoBogota(f.enviadoHasta)),
    f.companiaId ? eq(flitoImpuestos.companiaId, f.companiaId) : undefined,
  );
  const [c] = await db.select({ n: count() }).from(flitoImpuestos)
    .innerJoin(clients, eq(clients.id, flitoImpuestos.companiaId)).where(where);
  const filas = await db.select({
    id: flitoImpuestos.id, placa: sql<string | null>`coalesce(${vehicles.plate}, ${flitoTramites.plateComplete})`, companiaId: flitoImpuestos.companiaId,
    companiaNombre: clients.name, enviadoEn: flitoImpuestos.enviadoEn,
  }).from(flitoImpuestos)
    .innerJoin(clients, eq(clients.id, flitoImpuestos.companiaId))
    .leftJoin(flitoTramites, eq(flitoTramites.id, flitoImpuestos.tramiteId))
    .leftJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .where(where).orderBy(flitoImpuestos.enviadoEn).limit(LIMITE_CANDIDATOS);
  return { total: Number(c?.n ?? 0), candidatos: filas.map((r) => ({ ...r, dias: dias(r.enviadoEn) })) };
}

type Omision = RazonOmitido | null;

async function descartarUno(tipo: TipoDescarte, id: string, usuarioId: number): Promise<Omision> {
  return db.transaction(async (tx) => {
    const ahora = new Date();
    if (tipo === 'soat') {
      const [fila] = await tx.select({ estado: flitoSoat.estado }).from(flitoSoat).where(eq(flitoSoat.id, id)).for('update');
      if (!fila) return 'no_existe';
      if (fila.estado !== EstadoSoat.SOLICITADO) return 'no_solicitado';
      await tx.update(flitoSoat).set({
        estado: EstadoSoat.DESCARTADO, descartadoEn: ahora, motivoDescarte: 'anulado', updatedAt: ahora,
      }).where(and(eq(flitoSoat.id, id), eq(flitoSoat.estado, EstadoSoat.SOLICITADO)));
      await registrarCambio(tx, {
        concepto: ConceptoHistorial.SOAT, registroId: id, estadoAnterior: EstadoSoat.SOLICITADO,
        estadoNuevo: EstadoSoat.DESCARTADO, motivo: MOTIVO_HISTORIAL, usuarioId, origen: 'usuario',
      });
      await descartarSoportesDelRegistroEnTx(tx, { soatId: id }, 'anulado');
      return null;
    }
    const [fila] = await tx.select({ estado: flitoImpuestos.estado }).from(flitoImpuestos).where(eq(flitoImpuestos.id, id)).for('update');
    if (!fila) return 'no_existe';
    if (fila.estado !== EstadoImpuesto.SOLICITADO) return 'no_solicitado';
    if (await impuestoConHermanoNoMuerto(tx, id)) return 'hermano_vivo'; // regla D5
    await tx.update(flitoImpuestos).set({
      estado: EstadoImpuesto.DESCARTADO, descartadoEn: ahora, motivoDescarte: 'anulado', updatedAt: ahora,
    }).where(and(eq(flitoImpuestos.id, id), eq(flitoImpuestos.estado, EstadoImpuesto.SOLICITADO)));
    await registrarCambio(tx, {
      concepto: ConceptoHistorial.IMPUESTO, registroId: id, estadoAnterior: EstadoImpuesto.SOLICITADO,
      estadoNuevo: EstadoImpuesto.DESCARTADO, motivo: MOTIVO_HISTORIAL, usuarioId, origen: 'usuario',
    });
    await descartarSoportesDelRegistroEnTx(tx, { impuestoId: id }, 'anulado');
    return null;
  });
}

/** Descarta SOLO los ids dados (deduplicados), uno por transacción. Un fallo por id lo omite como `error`. */
export async function ejecutar(tipo: TipoDescarte, ids: readonly string[], usuarioId: number): Promise<ResultadoEjecucion> {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) throw new DescarteError('Debe indicar al menos un id', 'IDS_VACIOS');
  if (unicos.length > MAX_IDS_DESCARTE) throw new DescarteError(`Máximo ${MAX_IDS_DESCARTE} ids por ejecución`, 'DEMASIADOS_IDS');
  const res: ResultadoEjecucion = { descartados: 0, omitidos: [] };
  for (const id of unicos) {
    try {
      const omision = await descartarUno(tipo, id, usuarioId);
      if (omision) res.omitidos.push({ id, razon: omision }); else res.descartados += 1;
    } catch (e) {
      logger.error({ err: e instanceof Error ? e.message : String(e), tipo, id }, 'Descarte masivo #14921: fallo al descartar un registro');
      res.omitidos.push({ id, razon: 'error' });
    }
  }
  return res;
}
