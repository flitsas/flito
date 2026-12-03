// FLITO «adquirido» de DERECHOS, la cola (Épica #14596, ADR-0055 §2): el hecho de compra de un derecho
// vive en `flito_derechos_por_verificar` porque `flito_derechos_tramite` no existe hasta el recibo.
//
// Este archivo solo ENCOLA. Lo llama el sync de FLIT en la escritura del trámite cuando queda
// `aprobado`. No importa el recorrido ni el RUNT: así el sync no arrastra la cadena de consulta.
// Idempotente por `tramite_id` (UNIQUE): encolar dos veces el mismo trámite es un no-op.

import { flitoDerechosPorVerificar } from '../../db/schema.js';
import type { db } from '../../db/client.js';

/** Lo mínimo de la transacción que hace falta para insertar. */
type Escritor = Pick<typeof db, 'insert'>;

export async function encolarDerechoAprobado(tx: Escritor, tramiteId: string): Promise<void> {
  await tx.insert(flitoDerechosPorVerificar)
    .values({ tramiteId })
    .onConflictDoNothing({ target: flitoDerechosPorVerificar.tramiteId });
}
