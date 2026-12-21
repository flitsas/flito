// Bug #15200 — «Eliminar programación» contra PostgreSQL de verdad, en una transacción con ROLLBACK
// (`base-en-tx.ts`); se SALTA sin TEST_DATABASE_URL. Necesita 0386 aplicada; la 0391 (`motivo_cierre`) se aplica
// DENTRO de la transacción (idempotente), así que vale también en una base que aún no la tenga.
// Cubre: cierra sin sucesora con motivo `eliminada` (historial intacto), sale de abiertas / cron / bandeja, cancela
// solo los pendientes de ESA línea (cualquier versión; no otra línea del mismo trámite ni el manual libre), 409 por
// versión vieja, 404 (otra compañía / ya eliminada) y el tope de abiertas cuenta pausadas y eliminar libera cupo.
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import { LIMITES_ENVIO_SOPORTES } from '@operaciones/shared-types';
import * as schema from '../../src/db/schema.js';
import { abrirBase, companiaDesechable, enTx, leerMigracion, URL_BASE } from '../helpers/base-en-tx.js';

const actual: { db: ReturnType<typeof drizzle<typeof schema>> | null } = { db: null };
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

const api = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.config-api.js');
const cfg = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js');
const { buscarBandejaEnvioSoportes } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.bandeja.js');
const { listarAvisosEnvioSoportes } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.avisos.js');
type ErrorEnvio = import('../../src/modules/flito-envio-soportes/flito-envio-soportes.errors.js').FlitoEnvioSoportesError;

type Tx = postgres.TransactionSql;
type Estado = 'activa' | 'en_prueba' | 'pausada';

async function conBase(fn: (tx: Tx) => Promise<void>) {
  const sql = abrirBase();
  try {
    await enTx(sql, async (tx) => {
      await tx.unsafe(leerMigracion('0391_flito_envio_soportes_config_motivo_cierre.sql'));
      // `db.transaction` del servicio corre en un SAVEPOINT de la transacción del test (el ROLLBACK lo deshace todo).
      const begin = (cb: (t: Tx) => unknown) => tx.savepoint(cb);
      actual.db = drizzle(Object.assign(tx, { options: sql.options, begin }) as unknown as postgres.Sql, { schema });
      await fn(tx);
    });
  } finally {
    actual.db = null;
    await sql.end();
  }
}

async function mundo(tx: Tx) {
  const sello = randomUUID().slice(0, 8);
  const compania = await companiaDesechable(tx, sello.slice(0, 5));
  const [u] = await tx`INSERT INTO users (username, name, password_hash, role, active)
    VALUES (${`b15200e-${sello}`}, 'Prueba 15200', 'x', 'admin', true) RETURNING id`;
  const userId = u!.id as number;
  const [v] = await tx`INSERT INTO vehicles (plate) VALUES (${`E${sello.slice(0, 5)}`}) RETURNING id`;
  const [t] = await tx`INSERT INTO flito_tramites (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit)
    VALUES (${`B15200E-${sello}`}, now(), ${v!.id}, ${compania}, '900') RETURNING id`;
  const tramiteId = String(t!.id);

  /** Abre una línea nueva (versión abierta); con `cerrada` inserta antes una versión vieja de la misma línea. */
  const linea = async (estado: Estado, opciones: { conVersionVieja?: boolean } = {}) => {
    const lineaId = randomUUID();
    let vieja: string | null = null;
    if (opciones.conVersionVieja) {
      const [f] = await tx`INSERT INTO flito_envio_soportes_config (linea_id, compania_id, estado, tipos_soporte, horas,
          para_origenes, usuario_prueba_id, asunto_plantilla, vigente_desde, elegible_desde, vigente_hasta, cerrado_en)
        VALUES (${lineaId}, ${compania}, 'en_prueba', ARRAY['soat'], ARRAY[8]::smallint[], ARRAY['compania']::text[],
          ${userId}, 'Asunto', now() - interval '2 days', now() - interval '2 days', now() - interval '1 day',
          now() - interval '1 day') RETURNING id`;
      vieja = String(f!.id);
    }
    const [f] = await tx`INSERT INTO flito_envio_soportes_config (linea_id, compania_id, estado, tipos_soporte, horas,
        para_origenes, usuario_prueba_id, asunto_plantilla, vigente_desde, elegible_desde)
      VALUES (${lineaId}, ${compania}, ${estado}, ARRAY['soat'], ARRAY[8]::smallint[], ARRAY['compania']::text[],
        ${userId}, 'Asunto', now() - interval '1 day', now() - interval '2 days') RETURNING id`;
    return { lineaId, abierta: String(f!.id), vieja };
  };

  const pendiente = async (configId: string | null, origen: 'automatico' | 'manual' = 'automatico') => {
    const [f] = await tx`INSERT INTO flito_envio_soportes_outbox (tramite_id, compania_id, config_id, estado, origen_cola,
        firma_soportes) VALUES (${tramiteId}, ${compania}, ${configId}, 'pendiente', ${origen}, ${'f'.repeat(64)})
      RETURNING id`;
    return String(f!.id);
  };

  const outbox = async (id: string) => {
    const [f] = await tx`SELECT estado, ultimo_resultado, reconocido_en, reconocido_por_id, tomado_en
      FROM flito_envio_soportes_outbox WHERE id = ${id}`;
    return f!;
  };

  return { compania, userId, tramiteId, linea, pendiente, outbox };
}

describe.skipIf(!URL_BASE)('Bug #15200 — eliminar programación (PostgreSQL, ROLLBACK)', () => {
  it('cierra sin sucesora (motivo eliminada), sale de abiertas/cron y cancela SOLO la cola de esa línea', async () => {
    await conBase(async (tx) => {
      const w = await mundo(tx);
      const a = await w.linea('activa', { conVersionVieja: true });
      const b = await w.linea('en_prueba');
      const aAbierta = await w.pendiente(a.abierta);
      const aVieja = await w.pendiente(a.vieja);
      const bPend = await w.pendiente(b.abierta);
      const manual = await w.pendiente(null, 'manual');
      await tx`UPDATE flito_envio_soportes_outbox SET tomado_por = 'cron', tomado_en = now() WHERE id = ${aAbierta}`;

      const r = await api.eliminarProgramacionCompania({
        companiaId: w.compania, configId: a.abierta, versionBaseId: a.abierta, userId: w.userId,
      });

      expect(r.correosCancelados).toBe(2);
      expect(r.lineaId).toBe(a.lineaId);
      expect(r.programaciones.map((p) => p.id)).toEqual([b.abierta]);
      expect((await cfg.configsAbiertasEnMarcha()).map((c) => c.id)).not.toContain(a.abierta);

      for (const id of [aAbierta, aVieja]) {
        const f = await w.outbox(id);
        expect(f.estado).toBe('omitido');
        expect(f.ultimo_resultado).toBe('programacion_eliminada');
        expect(f.reconocido_en).not.toBeNull();
        expect(f.reconocido_por_id).toBe(w.userId);
        expect(f.tomado_en).toBeNull();
      }
      expect((await w.outbox(bPend)).estado).toBe('pendiente');
      expect((await w.outbox(manual)).estado).toBe('pendiente');
      // Cancelados ya reconocidos: no salen como avisos.
      const avisos = await listarAvisosEnvioSoportes({ companiaId: w.compania });
      expect(JSON.stringify(avisos)).not.toContain(aAbierta);

      // Historial intacto: la línea conserva sus dos versiones; la última, cerrada y marcada «eliminada».
      const h = await api.historialConfigCompania(w.compania, 50, a.lineaId);
      expect(h.versiones.map((x) => x.version.id)).toEqual([a.abierta, a.vieja]);
      expect(h.versiones[0]!.version.motivoCierre).toBe('eliminada');
      expect(h.versiones[0]!.version.vigenteHasta).not.toBeNull();
      expect(h.versiones[0]!.version.cerradoPor?.id).toBe(w.userId);
      expect(h.versiones[1]!.version.motivoCierre).toBeNull();
    });
  });

  it('eliminar la única programación saca el trámite de la bandeja y deja la compañía sin configurar', async () => {
    await conBase(async (tx) => {
      const w = await mundo(tx);
      const a = await w.linea('pausada');
      expect((await buscarBandejaEnvioSoportes({ companiaId: w.compania, pagina: 1, tamano: 25 })).filas).toHaveLength(1);
      const r = await api.eliminarProgramacionCompania({
        companiaId: w.compania, configId: a.abierta, versionBaseId: a.abierta, userId: w.userId,
      });
      expect(r.correosCancelados).toBe(0);
      expect(r.programaciones).toEqual([]);
      expect(r.vigente).toBeNull();
      expect((await buscarBandejaEnvioSoportes({ companiaId: w.compania, pagina: 1, tamano: 25 })).filas).toHaveLength(0);
    });
  });

  it('409 si la versión base ya no es la abierta (otro editó); 404 si es de otra compañía o ya se eliminó', async () => {
    await conBase(async (tx) => {
      const w = await mundo(tx);
      const a = await w.linea('activa', { conVersionVieja: true });
      const pend = await w.pendiente(a.abierta);
      const error = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as ErrorEnvio);

      const e409 = await error(api.eliminarProgramacionCompania({
        companiaId: w.compania, configId: a.vieja!, versionBaseId: a.vieja!, userId: w.userId,
      }));
      expect(e409).toMatchObject({ status: 409, code: 'conflicto' });
      expect((await w.outbox(pend)).estado).toBe('pendiente');
      expect((await cfg.configAbiertaPorId(a.abierta))?.motivoCierre ?? null).toBeNull();

      const otra = await companiaDesechable(tx, 'otra1');
      const e404Otra = await error(api.eliminarProgramacionCompania({
        companiaId: otra, configId: a.abierta, versionBaseId: a.abierta, userId: w.userId,
      }));
      expect(e404Otra).toMatchObject({ status: 404, code: 'no_encontrado' });

      await api.eliminarProgramacionCompania({
        companiaId: w.compania, configId: a.abierta, versionBaseId: a.abierta, userId: w.userId,
      });
      const e404Ya = await error(api.eliminarProgramacionCompania({
        companiaId: w.compania, configId: a.abierta, versionBaseId: a.abierta, userId: w.userId,
      }));
      expect(e404Ya).toMatchObject({ status: 404, code: 'no_encontrado' });
    });
  });

  it('el tope de abiertas cuenta las pausadas; eliminar una libera el cupo', async () => {
    await conBase(async (tx) => {
      const w = await mundo(tx);
      const tope = LIMITES_ENVIO_SOPORTES.maxProgramacionesAbiertas;
      const lineas = [];
      for (let i = 0; i < tope; i++) lineas.push(await w.linea(i % 2 === 0 ? 'pausada' : 'activa'));
      const alta = () => cfg.fijarConfigEnvioSoportes({
        companiaId: w.compania, userId: w.userId, altaLinea: true,
        datos: {
          tiposSoporte: ['soat'], horas: [9], paraOrigenes: ['compania'], asuntoPlantilla: 'Asunto',
          usuarioPruebaId: w.userId,
        },
      });
      await expect(alta()).rejects.toMatchObject({ status: 422, code: 'DATOS_INVALIDOS' });

      const pausada = lineas[0]!;
      await api.eliminarProgramacionCompania({
        companiaId: w.compania, configId: pausada.abierta, versionBaseId: pausada.abierta, userId: w.userId,
      });
      const nueva = await alta();
      expect(nueva.estado).toBe('en_prueba');
      expect((await cfg.configsAbiertas(w.compania))).toHaveLength(tope);
    });
  });
});
