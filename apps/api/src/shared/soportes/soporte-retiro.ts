// Épica #14783 (ADR-0052) — PRIMITIVA de retiro de un soporte a la evidencia. La usan tres caminos: el núcleo
// (Reemplazar/Eliminar, `modules/flito-soportes-cambio`) y las reversas de SOAT e impuestos (`*.reversa-retiro.ts`).
// Vive en `shared/` para no abrir un ciclo de imports: el núcleo importa los adaptadores de los módulos dueños y las
// reversas de esos módulos necesitan el retiro.
//
//   · Retirar NO es descartar: el retirado se conserva y se consulta como evidencia (`flito_soporte_evidencias`);
//     vigente = `descartado = false AND retirado_en IS NULL` (`soporteVigente()`). El anterior NUNCA va a
//     `flito_storage_borrados_pendientes`.
//   · Dos pasos porque el reemplazo inserta el nuevo ENTRE ambos (la evidencia `reemplazado` exige `soporte_vigente_id`):
//     `marcarRetiradoEnTx` (UPDATE condicionado a vigente) → [aplicar del adaptador] → `registrarRetiroEnTx` (evidencia +
//     historial). `retirarSoporteEnTx` encadena los dos para Eliminar y la reversa.
//   · Carrera: el UPDATE solo toca un soporte vigente y el UNIQUE `uq_flito_soporte_evid_anterior` cubre el resto; los dos
//     se traducen a `SoporteYaRetiradoError` (el núcleo responde 409 `soporte_ya_cambiado`).
//   · Historial (`flito_tramite_historial`): `campo = 'soporte:<tipo>'`, `valor_anterior` = nombre anterior, `valor_nuevo`
//     = nombre vigente o NULL, `origen = 'usuario'`. Nunca la contraseña ni la URL. Sin `motivo` en la evidencia (spec UX).
import { and, eq, sql } from 'drizzle-orm';
import type { AccionCambioSoporte, ContextoCambioSoporte, ViaRetiroSoporte } from '@operaciones/shared-types';
import type { db } from '../../db/client.js';
import { flitoSoporteEvidencias, flitoSoportes, flitoTramiteHistorial } from '../../db/schema.js';
import { soporteVigente } from './soporte-vigente.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** El soporte ya no está vigente (otro lo retiró antes, o la evidencia de ese anterior ya existe). */
export class SoporteYaRetiradoError extends Error {
  constructor() {
    super('El soporte ya no está vigente: otro cambio se aplicó antes');
    this.name = 'SoporteYaRetiradoError';
  }
}

/** `Prefijo: motivo` o `Prefijo (sin motivo)`. Motivo vacío o solo espacios ≡ ausente. */
export function textoConMotivo(prefijo: string, motivo?: string | null): string {
  const m = (motivo ?? '').trim();
  return m ? `${prefijo}: ${m}` : `${prefijo} (sin motivo)`;
}

/** Lo que el retiro necesita del soporte anterior (ya bloqueado por quien llama). */
export interface SoporteARetirar {
  id: string;
  tipo: string;
  nombreArchivo: string;
  soatId: string | null;
  impuestoId: string | null;
  derechoId: string | null;
}

export interface ActorRetiro { userId: number | null; username: string }

export interface DatosRetiro {
  soporte: SoporteARetirar;
  accion: AccionCambioSoporte;
  via: ViaRetiroSoporte;
  /** Desde dónde se actuó. */
  contexto: ContextoCambioSoporte;
  /** Trámite del contexto (`tramite`) o el dueño del impuesto; NULL desde el detalle del SOAT. */
  tramiteId: string | null;
  /** El nuevo (solo `reemplazado`). */
  vigente: { id: string; nombreArchivo: string } | null;
  /** D2: el pago/caja retirado ya estaba en FLIT. */
  yaEnviadoAFlit: boolean;
  actor: ActorRetiro;
  /** Trámites que reciben la fila de historial (SOAT: todos los del SOAT; impuesto: dueño + hermanos misma compañía). */
  tramitesHistorial: readonly string[];
}

const esUnicoEvidencia = (e: unknown): boolean => {
  const x = e as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } } | null;
  const c = x?.cause ?? x;
  return c?.code === '23505' && (c.constraint_name === undefined || c.constraint_name === 'uq_flito_soporte_evid_anterior');
};

/** Paso 1: marca el soporte como retirado si sigue vigente. Si ya no lo está → `SoporteYaRetiradoError`. */
export async function marcarRetiradoEnTx(tx: Tx, soporteId: string, accion: AccionCambioSoporte, actor: ActorRetiro): Promise<void> {
  const filas = await tx.update(flitoSoportes)
    .set({ retiradoEn: new Date(), retiradoPorId: actor.userId, retiroAccion: accion })
    .where(and(eq(flitoSoportes.id, soporteId), soporteVigente()))
    .returning({ id: flitoSoportes.id });
  if (filas.length === 0) throw new SoporteYaRetiradoError();
}

/** Paso 2: fila de evidencia + historial de soporte en cada trámite. Devuelve el id de la evidencia. */
export async function registrarRetiroEnTx(tx: Tx, d: DatosRetiro): Promise<string> {
  if ((d.accion === 'reemplazado') !== (d.vigente !== null)) {
    throw new Error('registrarRetiroEnTx: «reemplazado» exige el soporte vigente y «eliminado» lo prohíbe');
  }
  let evidenciaId: string;
  try {
    // SAVEPOINT: un 23505 no debe abortar la transacción de quien llama antes de traducirlo.
    evidenciaId = await tx.transaction(async (sp) => {
      const [ev] = await sp.insert(flitoSoporteEvidencias).values({
        accion: d.accion, tipo: d.soporte.tipo, soporteAnteriorId: d.soporte.id, soporteVigenteId: d.vigente?.id ?? null,
        soatId: d.soporte.soatId, impuestoId: d.soporte.impuestoId, derechoId: d.soporte.derechoId,
        contexto: d.contexto, via: d.via, yaEnviadoAFlit: d.yaEnviadoAFlit, tramiteId: d.tramiteId,
        nombreAnterior: d.soporte.nombreArchivo, nombreVigente: d.vigente?.nombreArchivo ?? null,
        usuarioId: d.actor.userId, usuarioNombre: d.actor.username,
      }).returning({ id: flitoSoporteEvidencias.id });
      return ev!.id;
    });
  } catch (e) {
    if (esUnicoEvidencia(e)) throw new SoporteYaRetiradoError();
    throw e;
  }
  const tramites = [...new Set(d.tramitesHistorial)];
  if (tramites.length > 0) {
    await tx.insert(flitoTramiteHistorial).values(tramites.map((tramiteId) => ({
      tramiteId, campo: `soporte:${d.soporte.tipo}`.slice(0, 60), valorAnterior: d.soporte.nombreArchivo,
      valorNuevo: d.vigente?.nombreArchivo ?? null, origen: 'usuario', usuarioId: d.actor.userId,
    })));
  }
  return evidenciaId;
}

/** Eliminar y reversa: los dos pasos seguidos. Devuelve el id de la evidencia. */
export async function retirarSoporteEnTx(tx: Tx, d: DatosRetiro): Promise<string> {
  await marcarRetiradoEnTx(tx, d.soporte.id, d.accion, d.actor);
  return registrarRetiroEnTx(tx, d);
}

/**
 * Retirados del mismo registro padre y tipo, por soporte vigente (el contador «N anteriores»). `descartado = false` es
 * equivalente por invariante (solo se retira un vigente; descarte y saneo excluyen a los retirados) y deja usar los
 * índices parciales `idx_flito_soportes_{soat,impuesto,derecho}_tipo` (0326).
 */
export async function contarAnteriores(
  lector: typeof db | Tx, padres: { soatIds: string[]; impuestoIds: string[]; derechoIds: string[] },
): Promise<Map<string, number>> {
  const { soatIds, impuestoIds, derechoIds } = padres;
  if (soatIds.length + impuestoIds.length + derechoIds.length === 0) return new Map();
  const arr = (xs: string[]) => sql`ARRAY[${sql.join(xs.length ? xs.map((x) => sql`${x}`) : [sql`NULL`], sql`, `)}]::uuid[]`;
  const filas = (await lector.execute(sql`SELECT tipo, soat_id, impuesto_id, derecho_id, count(*)::int AS n
      FROM flito_soportes WHERE retirado_en IS NOT NULL AND descartado = false
       AND (soat_id = ANY(${arr(soatIds)}) OR impuesto_id = ANY(${arr(impuestoIds)}) OR derecho_id = ANY(${arr(derechoIds)}))
     GROUP BY tipo, soat_id, impuesto_id, derecho_id`)) as unknown as {
    tipo: string; soat_id: string | null; impuesto_id: string | null; derecho_id: string | null; n: number;
  }[];
  const m = new Map<string, number>();
  for (const f of filas) m.set(claveAnteriores(f.tipo, f.soat_id ?? f.impuesto_id ?? f.derecho_id ?? ''), Number(f.n));
  return m;
}

/** Clave `tipo|padre` del contador de anteriores. */
export const claveAnteriores = (tipo: string, padreId: string): string => `${tipo}|${padreId}`;
