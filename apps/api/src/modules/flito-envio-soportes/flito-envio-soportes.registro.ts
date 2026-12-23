// Épica #14712 (ADR-0060 + delta D4) — acta append-only y su eco en el historial del trámite. Se escribe SIEMPRE
// dentro de la misma transacción que cierra la fila del outbox (at-least-once: si el proceso cae entre el SMTP OK y
// el commit, el arrendamiento vence y el correo puede repetirse una vez; declarado en el ADR).
import { flitoEnvioSoportesRegistro, flitoTramiteHistorial } from '../../db/schema.js';
import type {
  DestinatarioEnvioSoportes, SoporteEnviadoEnvioSoportes,
} from '../../db/schema/flito-envio-soportes.js';
import type { db } from '../../db/client.js';
import type { OrigenColaEnvio } from './flito-envio-soportes.cola.js';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Campo del historial del trámite (`flito_tramite_historial.campo`). */
export const CAMPO_HISTORIAL_ENVIO_SOPORTES = 'envio_soportes';

export interface EntradaRegistro {
  tramiteId: string;
  companiaId: number;
  configId: string | null;
  outboxId: string | null;
  origen: OrigenColaEnvio | 'probar';
  modo: 'real' | 'prueba';
  resultado: 'enviado' | 'error' | 'omitido';
  destinatarios: DestinatarioEnvioSoportes[];
  soportes: SoporteEnviadoEnvioSoportes[];
  firmaSoportes: string | null;
  tamanoTotalBytes: number;
  messageId?: string | null;
  codigo: string;
  motivo?: string | null;
  solicitadoPor?: number | null;
}

export type BaseRegistro = Omit<EntradaRegistro, 'resultado' | 'codigo'>;

export const soportesDelRegistro = (s: ReadonlyArray<SoporteEnviadoEnvioSoportes>): SoporteEnviadoEnvioSoportes[] =>
  s.map(({ soporteId, tipo, hash, tamanoBytes }) => ({ soporteId, tipo, hash, tamanoBytes }));

export async function escribirRegistro(tx: Tx, e: EntradaRegistro): Promise<string> {
  const [row] = await tx.insert(flitoEnvioSoportesRegistro).values({
    tramiteId: e.tramiteId,
    companiaId: e.companiaId,
    configId: e.configId,
    outboxId: e.outboxId,
    origen: e.origen,
    modo: e.modo,
    resultado: e.resultado,
    destinatarios: e.destinatarios,
    soportes: e.soportes,
    firmaSoportes: e.firmaSoportes,
    tamanoTotalBytes: e.tamanoTotalBytes,
    messageId: e.messageId ?? null,
    codigo: e.codigo,
    motivo: e.motivo ?? null,
    solicitadoPor: e.solicitadoPor ?? null,
  }).returning({ id: flitoEnvioSoportesRegistro.id });
  return row.id;
}

/** Valor del historial SIN correos (PII): resultado, tipos adjuntos y código. */
export function valorHistorial(e: Pick<EntradaRegistro, 'resultado' | 'soportes' | 'codigo' | 'origen'>): string {
  const tipos = e.soportes.map((s) => s.tipo).join(', ') || 'sin soportes';
  const detalle = e.resultado === 'enviado' ? tipos : `${e.codigo}; ${tipos}`;
  return `${e.resultado} (${e.origen}): ${detalle}`.slice(0, 500);
}

/** Eco en `flito_tramite_historial` — solo envíos REALES (una prueba no le pasó nada al trámite). */
export async function escribirHistorialTramite(tx: Tx, e: EntradaRegistro): Promise<void> {
  if (e.modo !== 'real') return;
  await tx.insert(flitoTramiteHistorial).values({
    tramiteId: e.tramiteId,
    campo: CAMPO_HISTORIAL_ENVIO_SOPORTES,
    valorAnterior: null,
    valorNuevo: valorHistorial(e),
    origen: e.solicitadoPor ? 'usuario' : 'sistema',
    usuarioId: e.solicitadoPor ?? null,
  });
}
