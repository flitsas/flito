// Épica #14783 (ADR-0052, D2) — el envío del comprobante a FLIT cuando Eliminar o la reversa RETIRAN el pago o la caja
// de un impuesto. Diseño: docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«Cancelación del envío pendiente».
//
//   · En vuelo (un worker la tomó y el arriendo sigue vigente) → 409 `envio_en_curso`, transitorio: nada se escribe.
//   · Ya salió (`ENVIO_SALIO`, de `shared/soportes/soportes-cambiabilidad.ts`: una sola definición) → no-op. FLITO no
//     retira nada de FLIT; `programarEnvioComprobante` reabre `enviado` cuando el impuesto se vuelva a pagar.
//   · Pendiente (`pendiente`, `en_espera`, `error` fuera del arriendo) → `sin_comprobante` con `version + 1`: respeta los
//     CHECK de la 0219/0221 y la guarda de versión (RN-07) descarta el desenlace tardío de un worker vencido.
// Se llama DENTRO de la tx de quien retira, con el impuesto ya bloqueado (orden impuesto → soporte → fila del outbox).
import { eq, sql, type SQL } from 'drizzle-orm';
import { CodigoErrorCambioSoporte, EstadoEnvioFlit2 } from '@operaciones/shared-types';
import type { db } from '../../db/client.js';
import { auditLogs, flitoImpuestoEnviosFlit2 } from '../../db/schema.js';
import { ENVIO_SALIO, type Lector } from '../../shared/soportes/soportes-cambiabilidad.js';
import { CambioSoporteError } from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';
import { ARRENDAMIENTO_ENVIO_FLIT1_MIN } from './flito-impuestos.envio-flit1.cola.js';
import { ARRENDAMIENTO_ENVIO_FLIT2_MIN } from './flito-impuestos.envio-flit2.cola.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const T = flitoImpuestoEnviosFlit2;

/** El arriendo más largo de los dos workers: dentro de él el HTTP puede estar en curso. */
const ARRENDAMIENTO_MIN = Math.max(ARRENDAMIENTO_ENVIO_FLIT1_MIN, ARRENDAMIENTO_ENVIO_FLIT2_MIN);

/** Un worker la tomó y el arriendo sigue vigente. Solo dentro de la tx (409 transitorio; el GET no lo anticipa, R-9). */
export const ENVIO_EN_VUELO = (e = flitoImpuestoEnviosFlit2): SQL =>
  sql`(${e.tomadoEn} IS NOT NULL AND ${e.tomadoEn} > now() - make_interval(mins => ${ARRENDAMIENTO_MIN}))`;

/** ¿FLIT ya recibió algo de este impuesto? (advertencia `ya_enviado_a_flit`). */
export async function envioYaSalio(lector: Lector, impuestoId: string): Promise<boolean> {
  const [f] = await lector.select({ salio: sql<boolean>`${ENVIO_SALIO()}` }).from(T).where(eq(T.impuestoId, impuestoId)).limit(1);
  return Boolean(f?.salio);
}

export interface FilaEnvioBloqueada { id: string; estado: string; destino: string; soporteId: string | null; salio: boolean }

export const envioEnCurso = (): CambioSoporteError => new CambioSoporteError(409, CodigoErrorCambioSoporte.ENVIO_EN_CURSO,
  'El comprobante se está enviando a FLIT en este momento: reintenta en unos minutos');

/**
 * La fila del outbox del impuesto `FOR UPDATE` (null si no hay). En vuelo → 409 `envio_en_curso` ANTES de escribir.
 * La usan el `antesDeEscribir` de los adaptadores de pago/caja y la reversa con retiro.
 */
export async function bloquearEnvioEnTx(tx: Tx, impuestoId: string): Promise<FilaEnvioBloqueada | null> {
  const [f] = await tx.select({
    id: T.id, estado: T.estado, destino: T.destino, soporteId: T.soporteId,
    enVuelo: sql<boolean>`${ENVIO_EN_VUELO()}`, salio: sql<boolean>`${ENVIO_SALIO()}`,
  }).from(T).where(eq(T.impuestoId, impuestoId)).for('update');
  if (!f) return null;
  if (f.enVuelo) throw envioEnCurso();
  return { id: f.id, estado: f.estado, destino: f.destino, soporteId: f.soporteId, salio: Boolean(f.salio) };
}

export type ResultadoCancelacion = 'sin_envio' | 'cancelado' | 'ya_cancelado' | 'ya_salio';

/** Dentro de la tx de Eliminar/Reversar, con el impuesto ya bloqueado. Lanza 409 `envio_en_curso` si está en vuelo. */
export async function cancelarEnvioPendienteEnTx(
  tx: Tx, impuestoId: string, ctx: { userId: number | null; username: string },
): Promise<{ resultado: ResultadoCancelacion; yaEnviadoAFlit: boolean }> {
  const f = await bloquearEnvioEnTx(tx, impuestoId);
  if (!f) return { resultado: 'sin_envio', yaEnviadoAFlit: false };
  if (f.estado === EstadoEnvioFlit2.SIN_COMPROBANTE) return { resultado: 'ya_cancelado', yaEnviadoAFlit: f.salio };
  if (f.estado === EstadoEnvioFlit2.ENVIADO || f.estado === EstadoEnvioFlit2.YA_CARGADO_GESTOR) {
    return { resultado: 'ya_salio', yaEnviadoAFlit: true };
  }
  const ahora = new Date();
  await tx.update(T).set({
    estado: EstadoEnvioFlit2.SIN_COMPROBANTE, soporteId: null, intentos: 0, proximoIntentoEn: null,
    version: sql`${T.version} + 1`, tomadoPor: null, tomadoEn: null, syncVersionEspera: null, enEsperaDesde: null,
    ultimoResultado: 'cancelado_por_retiro', updatedAt: ahora,
    ...(f.destino === 'flit1' ? { archivoFlit1Id: null, ultimoPaso: null } : {}),
  }).where(eq(T.id, f.id));
  await tx.insert(auditLogs).values({
    userId: ctx.userId, userEmail: ctx.username, action: 'update', resource: 'flito_impuesto', resourceId: impuestoId,
    detail: `Envío a ${f.destino === 'flit1' ? 'FLIT 1' : 'FLIT 2'} cancelado por retiro del comprobante (estaba ${f.estado}).`,
  });
  return { resultado: 'cancelado', yaEnviadoAFlit: f.salio };
}
