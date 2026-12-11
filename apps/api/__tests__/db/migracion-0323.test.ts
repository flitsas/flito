// Épica #14783 (ADR-0052) — 0323 (número provisional): columnas de retiro en flito_soportes + flito_soporte_evidencias.
//   · Estática (siempre): SQL plano e idempotente; paridad de columnas y CHECKs con el esquema Drizzle.
//   · Base (con TEST_DATABASE_URL, siempre ROLLBACK): el SQL corre dos veces y los CHECK / el UNIQUE hacen lo que dicen.
import { describe, it, expect, afterAll } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { flitoSoportes, flitoSoporteEvidencias } from '../../src/db/schema.js';
import { abrirBase, enTx, leerMigracion, URL_BASE } from '../helpers/base-en-tx.js';

const SQL = leerMigracion('0323_flito_soportes_retiro_evidencia.sql');
const EJECUTABLE = SQL.replace(/--[^\n]*/g, '');

describe('0323 — forma de la migración', () => {
  it('es SQL plano sin transacción propia y sin borrar nada', () => {
    expect(EJECUTABLE).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b\s*;/i);
    expect(EJECUTABLE).not.toMatch(/\b(DROP|TRUNCATE)\b|DELETE FROM|\bUPDATE\s+\w+\s+SET\b/i);
  });

  it('todo DDL es idempotente (IF NOT EXISTS o guarda en pg_constraint)', () => {
    expect(EJECUTABLE.match(/ADD COLUMN(?! IF NOT EXISTS)/g)).toBeNull();
    expect(EJECUTABLE.match(/CREATE (UNIQUE )?(INDEX|TABLE)(?! IF NOT EXISTS)/g)).toBeNull();
    expect(EJECUTABLE).toMatch(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint WHERE conname = 'flito_soportes_retiro_chk'\)/);
  });
});

describe('0323 — paridad con el esquema Drizzle', () => {
  it('flito_soportes gana las 3 columnas de retiro y su CHECK', () => {
    const cfg = getTableConfig(flitoSoportes);
    const cols = new Set(cfg.columns.map((c) => c.name));
    for (const c of ['retirado_en', 'retirado_por_id', 'retiro_accion']) {
      expect(cols.has(c), c).toBe(true);
      expect(SQL, c).toContain(`ADD COLUMN IF NOT EXISTS ${c} `);
    }
    expect(cfg.checks.map((c) => c.name)).toContain('flito_soportes_retiro_chk');
  });

  it('flito_soporte_evidencias: mismas columnas, CHECKs e índices en SQL y en Drizzle', () => {
    const cfg = getTableConfig(flitoSoporteEvidencias);
    expect(cfg.name).toBe('flito_soporte_evidencias');
    for (const c of cfg.columns) expect(SQL, c.name).toMatch(new RegExp(`\\n  ${c.name}\\s+\\S`));
    for (const ch of cfg.checks) expect(SQL, ch.name).toContain(`CONSTRAINT ${ch.name}`);
    for (const ix of cfg.indexes) expect(SQL, ix.config.name).toMatch(new RegExp(` ${ix.config.name}\\s+ON flito_soporte_evidencias `));
    expect(cfg.columns.map((c) => c.name)).toContain('ya_enviado_a_flit');
    expect(cfg.columns.map((c) => c.name)).not.toContain('motivo'); // el motivo va al historial/audit, no aquí
  });
});

type Tx = Parameters<Parameters<typeof enTx>[1]>[0];

describe.skipIf(!URL_BASE)('0323 — sobre la base (en transacción, siempre con ROLLBACK)', () => {
  const sql = URL_BASE ? abrirBase() : null;
  afterAll(async () => { await sql?.end(); });

  /** Un soporte nuevo sin padre (como los de la cola de revisión), dentro de la tx. */
  const soporte = async (tx: Tx, n: string): Promise<string> => {
    const [f] = await tx`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre)
      VALUES ('factura_soat', ${`p-${n}.pdf`}, 'application/pdf', ${`test/0323/${n}`}, ${n.padEnd(64, '0')}, 1, 'Prueba 0323') RETURNING id`;
    return f!.id as string;
  };

  /** Ejecuta `fn` en un SAVEPOINT y devuelve el SQLSTATE del error (o null si no falló). */
  const codigoDe = async (tx: Tx, fn: (sp: Tx) => Promise<unknown>): Promise<string | null> => {
    try { await tx.savepoint(async (sp) => { await fn(sp as unknown as Tx); }); return null; } catch (e) { return (e as { code?: string }).code ?? 'sin_codigo'; }
  };

  it('corre dos veces sin error', async () => {
    const cols = await enTx(sql!, async (tx) => {
      await tx.unsafe(SQL);
      await tx.unsafe(SQL);
      return tx`SELECT column_name FROM information_schema.columns
        WHERE table_name = 'flito_soportes' AND column_name IN ('retirado_en', 'retirado_por_id', 'retiro_accion')`;
    });
    expect(cols).toHaveLength(3);
  });

  it('flito_soportes_retiro_chk: los campos del retiro van juntos y la acción es reemplazado|eliminado', async () => {
    const r = await enTx(sql!, async (tx) => {
      await tx.unsafe(SQL);
      const id = await soporte(tx, 'a1');
      return {
        sinAccion: await codigoDe(tx, (sp) => sp`UPDATE flito_soportes SET retirado_en = now() WHERE id = ${id}`),
        accionRara: await codigoDe(tx, (sp) => sp`UPDATE flito_soportes SET retirado_en = now(), retiro_accion = 'borrado' WHERE id = ${id}`),
        soloAccion: await codigoDe(tx, (sp) => sp`UPDATE flito_soportes SET retiro_accion = 'eliminado' WHERE id = ${id}`),
        valido: await codigoDe(tx, (sp) => sp`UPDATE flito_soportes SET retirado_en = now(), retiro_accion = 'reemplazado' WHERE id = ${id}`),
      };
    });
    expect(r).toEqual({ sinAccion: '23514', accionRara: '23514', soloAccion: '23514', valido: null });
  });

  it('evidencias: un solo padre, vigente ⇔ reemplazado, reversa solo elimina, y un soporte se retira una vez', async (ctx) => {
    const r = await enTx(sql!, async (tx) => {
      await tx.unsafe(SQL);
      const [s] = await tx`SELECT id FROM flito_soat LIMIT 1`;
      const [i] = await tx`SELECT id FROM flito_impuestos LIMIT 1`;
      if (!s || !i) return null;
      const anterior = await soporte(tx, 'b1');
      const nuevo = await soporte(tx, 'b2');
      const ev = (sp: Tx, o: { accion: string; vigente: string | null; via?: string; impuesto?: boolean }) => sp`
        INSERT INTO flito_soporte_evidencias (accion, tipo, soporte_anterior_id, soporte_vigente_id, soat_id, impuesto_id,
          contexto, via, nombre_anterior, usuario_nombre)
        VALUES (${o.accion}, 'factura_soat', ${anterior}, ${o.vigente}, ${s.id}, ${o.impuesto ? i.id : null},
          'soat', ${o.via ?? 'cambio'}, 'p-b1.pdf', 'Prueba 0323')`;
      return {
        dosPadres: await codigoDe(tx, (sp) => ev(sp, { accion: 'eliminado', vigente: null, impuesto: true })),
        reemplazoSinVigente: await codigoDe(tx, (sp) => ev(sp, { accion: 'reemplazado', vigente: null })),
        eliminadoConVigente: await codigoDe(tx, (sp) => ev(sp, { accion: 'eliminado', vigente: nuevo })),
        reversaQueReemplaza: await codigoDe(tx, (sp) => ev(sp, { accion: 'reemplazado', vigente: nuevo, via: 'reversa' })),
        reversaQueElimina: await codigoDe(tx, (sp) => ev(sp, { accion: 'eliminado', vigente: null, via: 'reversa' })),
        segundoRetiro: await codigoDe(tx, (sp) => ev(sp, { accion: 'reemplazado', vigente: nuevo })),
      };
    });
    if (r === null) { ctx.skip(); return; }
    expect(r).toEqual({
      dosPadres: '23514', reemplazoSinVigente: '23514', eliminadoConVigente: '23514', reversaQueReemplaza: '23514',
      reversaQueElimina: null, segundoRetiro: '23505',
    });
  });
});
