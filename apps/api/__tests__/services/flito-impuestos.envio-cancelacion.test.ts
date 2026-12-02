/**
 * Épica #14783 (ADR-0052, D2) — `cancelarEnvioPendienteEnTx` contra PostgreSQL de verdad (ROLLBACK). Tabla de estados del
 * outbox del comprobante del impuesto: sin fila / `sin_comprobante` / pendiente (`pendiente`, `en_espera`, `error`) /
 * ya salió (`enviado`, `ya_cargado_gestor`: no-op) / en vuelo (409 `envio_en_curso`), y la carrera con un worker vencido
 * (la guarda de `version` descarta su desenlace). Se salta sin `TEST_DATABASE_URL`. Datos sintéticos.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { URL_BASE } from '../helpers/base-en-tx.js';
import { abrirDrizzle, base, cerrarDrizzle, enTxDrizzle, impuesto, soporte, tramite, una, vehiculo, filas, type DTx } from '../helpers/soportes-cambio-fixtures.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { cancelarEnvioPendienteEnTx, envioYaSalio } = await import('../../src/modules/flito-impuestos/flito-impuestos.envio-cancelacion.js');

const describeDb = URL_BASE ? describe : describe.skip;
beforeAll(() => { abrirDrizzle(); });
afterAll(async () => { await cerrarDrizzle(); });

interface Fila {
  estado: string; destino?: 'flit1' | 'flit2'; conSoporte?: boolean; tomadoHaceMin?: number | null; soporteEnviado?: boolean;
  archivoFlit1?: boolean; enEspera?: boolean;
}

/** Impuesto pagado con su pago y (si se pide) la fila del outbox en el estado dado. */
async function escenario(tx: DTx, f: Fila | null) {
  const b = await base(tx);
  const t = await tramite(tx, { vehiculoId: await vehiculo(tx), companiaId: b.companiaA, org: b.org });
  const i = await impuesto(tx, { tramiteId: t, companiaId: b.companiaA, org: b.org, estado: 'pagado' });
  const s = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i });
  if (f) {
    const tomado = f.tomadoHaceMin == null ? null : new Date(Date.now() - f.tomadoHaceMin * 60_000).toISOString();
    await tx.execute(sql`INSERT INTO flito_impuesto_envios_flit2
        (impuesto_id, estado, destino, soporte_id, tomado_en, tomado_por, soporte_enviado_id, archivo_flit1_id, ultimo_paso,
         sync_version_espera, en_espera_desde, version)
      VALUES (${i}, ${f.estado}, ${f.destino ?? 'flit2'}, ${f.conSoporte === false ? null : s}, ${tomado}::timestamptz,
              ${tomado ? 'worker-1' : null}, ${f.soporteEnviado ? s : null}, ${f.archivoFlit1 ? 'F1-ARCH' : null}, ${f.archivoFlit1 ? 2 : null},
              ${f.enEspera ? 7 : null}, ${f.enEspera ? new Date().toISOString() : null}::timestamptz, 3)`);
  }
  return { b, i, s, ctx: { userId: b.usuarioId, username: b.usuario } };
}

const fila = (tx: DTx, i: string) => una(tx, sql`SELECT estado, soporte_id, version, intentos, proximo_intento_en, tomado_en, tomado_por,
  ultimo_resultado, archivo_flit1_id, ultimo_paso, sync_version_espera, en_espera_desde FROM flito_impuesto_envios_flit2 WHERE impuesto_id = ${i}`);

describeDb('Épica #14783 — cancelación del envío pendiente a FLIT (PostgreSQL real, ROLLBACK)', () => {
  it('sin fila → sin_envio, yaEnviadoAFlit=false', async () => {
    await enTxDrizzle(async (tx) => {
      const { i, ctx } = await escenario(tx, null);
      expect(await cancelarEnvioPendienteEnTx(tx as never, i, ctx)).toEqual({ resultado: 'sin_envio', yaEnviadoAFlit: false });
      expect(await envioYaSalio(tx as never, i)).toBe(false);
    });
  });

  it('sin_comprobante → ya_cancelado (no-op)', async () => {
    await enTxDrizzle(async (tx) => {
      const { i, ctx } = await escenario(tx, { estado: 'sin_comprobante', conSoporte: false });
      const antes = await fila(tx, i);
      expect(await cancelarEnvioPendienteEnTx(tx as never, i, ctx)).toEqual({ resultado: 'ya_cancelado', yaEnviadoAFlit: false });
      expect(await fila(tx, i)).toEqual(antes);
    });
  });

  it.each([
    ['pendiente', { estado: 'pendiente' }, false],
    ['error fuera del arriendo', { estado: 'error', tomadoHaceMin: 10 }, false],
    ['en_espera', { estado: 'en_espera', enEspera: true }, false],
    ['pendiente tras un envío previo (reenvío): FLIT tiene el anterior', { estado: 'pendiente', soporteEnviado: true }, true],
    ['FLIT 1 a medio camino (archivo subido)', { estado: 'pendiente', destino: 'flit1' as const, archivoFlit1: true }, true],
  ])('%s → cancelado: sin_comprobante, version+1, toma/espera/progreso limpios, audit', async (_n, f, salio) => {
    await enTxDrizzle(async (tx) => {
      const { i, ctx } = await escenario(tx, f as Fila);
      expect(await envioYaSalio(tx as never, i)).toBe(salio);
      expect(await cancelarEnvioPendienteEnTx(tx as never, i, ctx)).toEqual({ resultado: 'cancelado', yaEnviadoAFlit: salio });
      expect(await fila(tx, i)).toMatchObject({
        estado: 'sin_comprobante', soporte_id: null, version: 4, intentos: 0, proximo_intento_en: null, tomado_en: null, tomado_por: null,
        ultimo_resultado: 'cancelado_por_retiro', archivo_flit1_id: null, ultimo_paso: null, sync_version_espera: null, en_espera_desde: null,
      });
      const a = await una(tx, sql`SELECT detail FROM audit_logs WHERE resource = 'flito_impuesto' AND resource_id = ${i} ORDER BY id DESC LIMIT 1`);
      expect(String(a.detail)).toMatch(/^Envío a FLIT [12] cancelado por retiro del comprobante \(estaba /);
    });
  });

  it.each(['enviado', 'ya_cargado_gestor'])('%s → ya_salio: no-op (FLITO no retira nada de FLIT), yaEnviadoAFlit=true', async (estado) => {
    await enTxDrizzle(async (tx) => {
      const { i, ctx } = await escenario(tx, { estado, soporteEnviado: true });
      const antes = await fila(tx, i);
      expect(await cancelarEnvioPendienteEnTx(tx as never, i, ctx)).toEqual({ resultado: 'ya_salio', yaEnviadoAFlit: true });
      expect(await fila(tx, i)).toEqual(antes);
      expect(await filas(tx, sql`SELECT 1 FROM audit_logs WHERE resource = 'flito_impuesto' AND resource_id = ${i}`)).toHaveLength(0);
    });
  });

  it('en vuelo (tomada por un worker dentro del arriendo) → 409 envio_en_curso, la fila no cambia', async () => {
    await enTxDrizzle(async (tx) => {
      const { i, ctx } = await escenario(tx, { estado: 'pendiente', tomadoHaceMin: 1 });
      const antes = await fila(tx, i);
      await expect(cancelarEnvioPendienteEnTx(tx as never, i, ctx)).rejects.toMatchObject({ status: 409, codigo: 'envio_en_curso' });
      expect(await fila(tx, i)).toEqual(antes);
    });
  });

  it('carrera: un worker con el arriendo vencido escribe su desenlace con la versión vieja → la guarda de version lo descarta', async () => {
    await enTxDrizzle(async (tx) => {
      const { i, ctx } = await escenario(tx, { estado: 'pendiente', tomadoHaceMin: 10 });
      await cancelarEnvioPendienteEnTx(tx as never, i, ctx);
      const tarde = await filas(tx, sql`UPDATE flito_impuesto_envios_flit2 SET estado = 'enviado'
        WHERE impuesto_id = ${i} AND version = 3 RETURNING id`);
      expect(tarde).toHaveLength(0);
      expect(await fila(tx, i)).toMatchObject({ estado: 'sin_comprobante', version: 4 });
    });
  });
});
