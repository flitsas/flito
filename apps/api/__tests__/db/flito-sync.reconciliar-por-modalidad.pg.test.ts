// Épica #14713 — el worker del arranque por lotes contra PostgreSQL de verdad: dos procesadores no toman el mismo
// trabajo (SKIP LOCKED), un lote que se revierte entero deja el cursor donde estaba y el siguiente retoma, un solo
// trabajo activo por ámbito y concepto, y un trabajo cancelado no se procesa. Se SALTA sin TEST_DATABASE_URL.
//
// A diferencia de los demás `.pg.test.ts`, aquí hacen falta DOS conexiones que vean los mismos datos, así que los
// fixtures se CONFIRMAN y se borran en `finally` (todos llevan el sufijo del test; nada de datos reales se toca).
import { describe, it, expect, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import * as schema from '../../src/db/schema.js';
import { abrirBase, URL_BASE } from '../helpers/base-en-tx.js';

type Db = ReturnType<typeof drizzle<typeof schema>>;
const actual: { db: Db | null } = { db: null };
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', () => ({
  db: new Proxy({}, {
    get(_t, prop) {
      const d = actual.db as unknown as Record<string | symbol, unknown>;
      const v = d[prop];
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v;
    },
  }),
  getPoolStats: vi.fn(),
}));

// Hace fallar el lote ENTERO (fuera de los savepoints): la auditoría del cierre se escribe tras el UPDATE del cursor.
const falla = { auditoria: false };
vi.mock('../../src/modules/flito-sync/descarte-comun.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-sync/descarte-comun.js')>();
  return {
    ...real,
    auditSistema: (async (...a: Parameters<typeof real.auditSistema>) => {
      if (falla.auditoria) throw new Error('caída simulada');
      return real.auditSistema(...a);
    }) as typeof real.auditSistema,
  };
});

const { encolarArranque, procesarLote } = await import('../../src/modules/flito-sync/reconciliar-por-modalidad.js');
const { anioGravableEnCurso } = await import('../../src/modules/flito-impuestos/impuesto-por-vehiculo.js');
const ANIO = anioGravableEnCurso();
const SUFIJO = String(Date.now()).slice(-6);
const ORG = '90977';

interface Fixture { ciaId: number; vehiculoId: number; tramiteId: string; orgCreado: boolean }

async function sembrar(sql: postgres.Sql): Promise<Fixture> {
  const creado = await sql`INSERT INTO organismos_transito_config (codigo, alias) VALUES (${ORG}, 'E14713 worker')
    ON CONFLICT (codigo) DO NOTHING RETURNING codigo`;
  await sql`UPDATE flito_organismo_vigencias SET hasta = now() WHERE organismo_codigo = ${ORG} AND hasta IS NULL`;
  await sql`INSERT INTO flito_organismo_vigencias (organismo_codigo, modalidad, desde, motivo, actor_nombre)
    VALUES (${ORG}, 'requiere_gestion', now() - interval '1 day', ${`E14713 ${SUFIJO}`}, 'test')`;
  const [c] = await sql`INSERT INTO clients (name, document, active, soat_autogestionable, impuestos_autogestionable, logistica_autogestionable)
    VALUES ('Cliente E14713 worker', ${`E14713W${SUFIJO}`}, true, false, false, false) RETURNING id`;
  const [v] = await sql`INSERT INTO vehicles (vin, plate) VALUES (${`VE14713W${SUFIJO}`}, ${`W${SUFIJO}`}) RETURNING id`;
  const [t] = await sql`INSERT INTO flito_tramites (id_flit, flit_estado, compania_id, organismo_codigo, vehiculo_id, fuente, retenido, sincronizado_en)
    VALUES (${`E14713W-${SUFIJO}`}, 'Asignado', ${c!.id}, ${ORG}, ${v!.id}, 'flit', false, now()) RETURNING id`;
  return { ciaId: c!.id as number, vehiculoId: v!.id as number, tramiteId: t!.id as string, orgCreado: creado.length === 1 };
}

async function limpiar(sql: postgres.Sql, f: Fixture | null): Promise<void> {
  const trabajos = await sql`SELECT id FROM flito_reconciliaciones WHERE organismo_codigo = ${ORG}`;
  const ids = trabajos.map((x) => x.id as string);
  if (f) {
    const imps = (await sql`SELECT id FROM flito_impuestos WHERE tramite_id = ${f.tramiteId}`).map((x) => x.id as string);
    if (imps.length) {
      await sql`DELETE FROM flito_estado_historial WHERE registro_id IN ${sql(imps)}`;
      await sql`DELETE FROM audit_logs WHERE resource_id IN ${sql(imps)}`;
      await sql`DELETE FROM flito_impuestos WHERE id IN ${sql(imps)}`;
    }
    await sql`DELETE FROM flito_tramite_historial WHERE tramite_id = ${f.tramiteId}`;
    await sql`DELETE FROM flito_tramites WHERE id = ${f.tramiteId}`;
    await sql`DELETE FROM vehicles WHERE id = ${f.vehiculoId}`;
  }
  if (ids.length) {
    await sql`DELETE FROM audit_logs WHERE resource = 'flito_reconciliacion' AND resource_id IN ${sql(ids)}`;
    await sql`DELETE FROM flito_reconciliaciones WHERE id IN ${sql(ids)}`;
  }
  if (f) await sql`DELETE FROM clients WHERE id = ${f.ciaId}`;
  await sql`DELETE FROM flito_organismo_vigencias WHERE organismo_codigo = ${ORG} AND motivo = ${`E14713 ${SUFIJO}`}`;
  if (f?.orgCreado) await sql`DELETE FROM organismos_transito_config WHERE codigo = ${ORG}`;
}

const pedido = () => ({
  concepto: 'impuesto' as const, ambito: { tipo: 'organismo' as const, organismoCodigo: ORG }, anio: ANIO,
  actor: { usuarioId: null, nombre: 'test' },
});

describe.skipIf(!URL_BASE)('Épica #14713 — worker del arranque por lotes (SKIP LOCKED, cursor, único activo)', () => {
  it('dos procesadores no toman el mismo trabajo; un lote revertido retoma del cursor; un solo activo; cancelado no se procesa', async () => {
    const a = abrirBase();
    const b = abrirBase();
    let f: Fixture | null = null;
    try {
      f = await sembrar(b);
      actual.db = drizzle(b, { schema }) as Db;
      // Aísla el procesador de trabajos ajenos de la base local: solo el de este test queda reclamable.
      const ajenos = (await b`SELECT id FROM flito_reconciliaciones WHERE estado = 'en_curso'`).length;
      expect(ajenos).toBe(0);

      const trabajo = await actual.db.transaction((tx) => encolarArranque(tx as never, pedido()));
      // Único activo: el segundo encolado devuelve el mismo.
      expect((await actual.db.transaction((tx) => encolarArranque(tx as never, pedido()))).id).toBe(trabajo.id);

      // SKIP LOCKED: A tiene el trabajo bloqueado (lote en vuelo) → B no encuentra nada que reclamar.
      const reservada = await a.reserve();
      try {
        await reservada`BEGIN`;
        const [tomado] = await reservada`SELECT id FROM flito_reconciliaciones WHERE id = ${trabajo.id} FOR UPDATE SKIP LOCKED`;
        expect(tomado!.id).toBe(trabajo.id);
        expect(await procesarLote()).toBeNull();
        await reservada`ROLLBACK`;
      } finally {
        reservada.release();
      }

      // Lote que se revierte entero (fallo fuera de los savepoints): el impuesto creado y el cursor se deshacen juntos.
      falla.auditoria = true;
      await expect(procesarLote()).rejects.toThrow('caída simulada');
      falla.auditoria = false;
      const [tras] = await b`SELECT cursor_tramite_id, revisados, intentos, ultimo_error, proximo_intento_en > now() AS espera
        FROM flito_reconciliaciones WHERE id = ${trabajo.id}`;
      expect(tras).toMatchObject({ cursor_tramite_id: null, revisados: 0, intentos: 1, ultimo_error: 'Error', espera: true });
      expect(await b`SELECT 1 FROM flito_impuestos WHERE tramite_id = ${f.tramiteId}`).toHaveLength(0);
      expect(await procesarLote()).toBeNull(); // en backoff

      await b`UPDATE flito_reconciliaciones SET proximo_intento_en = now() WHERE id = ${trabajo.id}`;
      expect(await procesarLote()).toEqual({ trabajoId: trabajo.id, procesados: 1, terminado: true });
      const [fin] = await b`SELECT estado, cursor_tramite_id, revisados, creados, intentos FROM flito_reconciliaciones WHERE id = ${trabajo.id}`;
      expect(fin).toMatchObject({ estado: 'terminado', cursor_tramite_id: f.tramiteId, revisados: 1, creados: 1, intentos: 0 });
      expect(await b`SELECT 1 FROM flito_impuestos WHERE tramite_id = ${f.tramiteId} AND estado = 'pendiente'`).toHaveLength(1);

      // Cancelado no se procesa.
      const otro = await actual.db.transaction((tx) => encolarArranque(tx as never, pedido()));
      expect(otro.id).not.toBe(trabajo.id);
      await b`UPDATE flito_reconciliaciones SET estado = 'cancelado', terminado_en = now() WHERE id = ${otro.id}`;
      expect(await procesarLote()).toBeNull();
    } finally {
      falla.auditoria = false;
      actual.db = null;
      await limpiar(b, f);
      await a.end();
      await b.end();
    }
  });
});
