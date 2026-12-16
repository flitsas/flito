// Épica #15021, bloque 2 (B2a) — Fixtures de la ruta del mensajero sobre el mundo de `recogida-mundo.ts` (PostgreSQL de
// verdad, todo dentro de la transacción con ROLLBACK del test; se SALTAN sin `TEST_DATABASE_URL`).
//
// Se importa DESPUÉS de los `vi.mock` del fichero (`await import(…)`), como `recogida-mundo.ts`: su `enviarRecogida` usa el
// `db` simulado que apunta a la transacción del test. Sin datos de personas reales: el firmante y la firma son de relleno.
import type { LogisticaCtx } from '../../src/modules/flito-logistica/flito-logistica.base.js';
import { enviarRecogida } from '../../src/modules/flito-logistica/flito-logistica-recogida.envio.js';
import { ctxDe, lt, type MundoRecogida } from './recogida-mundo.js';

/** Un PNG mínimo con la cabecera real (el servidor valida el MIME por contenido), sin trazo de nadie. */
export const FIRMA_PNG = `data:image/png;base64,${Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7),
]).toString('base64')}`;
export const FIRMANTE = { nombre: 'Funcionario de prueba', firma: FIRMA_PNG };

/** El contexto que arma `ctxRuta` para un mensajero de un proveedor (`operaAjenas` = tiene la función de operar ajenas). */
export const ctxMensajero = (m: MundoRecogida, userId: number, proveedorId: string, operaAjenas = false): LogisticaCtx =>
  ({ ...ctxDe(m, userId, { enlace: 'proveedor', proveedorId }), role: 'mensajero', operaAjenas });

/** Una OT de prueba: sus ids y, por trámite, el ítem y el documento de su LT. */
export interface OtDePrueba {
  otId: string;
  recogidaId: string;
  numero: number;
  item: (tramiteId: string) => string;
  documento: (tramiteId: string) => string;
}

/** Manda a recoger la LT de cada trámite (Operaciones), en una OT del organismo con el mensajero dado. */
export async function mandarARecoger(
  m: MundoRecogida, tramites: readonly string[], o: { org?: string; proveedor?: string; mensajero?: number } = {},
): Promise<OtDePrueba> {
  const r = await enviarRecogida({
    documentos: tramites.map(lt),
    asignaciones: [{ organismoCodigo: o.org ?? m.orgRuta, proveedorLogisticaId: o.proveedor ?? m.A, mensajeroId: o.mensajero ?? m.mensajeroA }],
  }, ctxDe(m));
  const ot = r.ots[0]!;
  const filas = await m.tx`SELECT id, tramite_id, documento_id FROM flito_logistica_recogida_items WHERE recogida_ot_id = ${ot.id}`;
  const items = new Map(filas.map((f) => [f.tramite_id as string, f.id as string]));
  const docs = new Map(filas.map((f) => [f.tramite_id as string, f.documento_id as string]));
  return {
    otId: ot.id, recogidaId: r.recogidaId, numero: r.numero,
    item: (t) => items.get(t)!, documento: (t) => docs.get(t)!,
  };
}

/** La bitácora de un documento, en orden. */
export async function eventosDe(m: MundoRecogida, documentoId: string): Promise<Array<{ tipo: string; estadoAnterior: string | null; estadoNuevo: string; payload: Record<string, unknown> | null }>> {
  const filas = await m.tx`SELECT tipo, estado_anterior, estado_nuevo, payload FROM flito_logistica_documento_eventos
    WHERE documento_id = ${documentoId} ORDER BY created_at, id`;
  return filas.map((f) => ({
    tipo: f.tipo as string, estadoAnterior: f.estado_anterior as string | null, estadoNuevo: f.estado_nuevo as string,
    payload: f.payload as Record<string, unknown> | null,
  }));
}

/** La placa del vehículo de un trámite (sin guion, como la normaliza el extra). */
export async function placaDe(m: MundoRecogida, tramiteId: string): Promise<string> {
  const [v] = await m.tx`SELECT upper(replace(v.plate, '-', '')) AS placa FROM flito_tramites t JOIN vehicles v ON v.id = t.vehiculo_id WHERE t.id = ${tramiteId}`;
  return v!.placa as string;
}
