// Épica #14783 (ADR-0052, decisión 5; corrige 14707; R4) — 0325 (número provisional): saneo histórico de los soportes
// vigentes de un SOAT o impuesto `descartado` por trámite anulado/abortado.
//   · Estática (siempre): SQL plano sin transacción propia; la exclusión de conciliación es LITERALMENTE la del caliente
//     (`CLAUSULAS_NO_CONCILIACION` de `flito-sync/descarte-soportes.ts`), y la normalización de `flit_estado` la de
//     `vigenciaTramite` (`trim().toLowerCase()` ⇔ `lower(btrim(…))`).
//   · Base (con TEST_DATABASE_URL, siempre ROLLBACK): descarta los del SOAT/impuesto descartados por anulado, por abortado
//     y por muerto sin `flit_estado` reconocible; NO toca revocado, conciliación (comprobante), retirado ni SOAT vivo;
//     la 2.ª corrida actualiza 0. Datos sintéticos.
import { describe, it, expect, afterAll } from 'vitest';
import { abrirBase, enTx, leerMigracion, URL_BASE } from '../helpers/base-en-tx.js';
import { CLAUSULAS_NO_CONCILIACION } from '../../src/modules/flito-sync/descarte-soportes.js';

const SQL = leerMigracion('0325_flito_soportes_descarte_registro_descartado.sql');
const EJECUTABLE = SQL.replace(/--[^\n]*/g, '');

describe('0325 — forma y un solo predicado con el caliente', () => {
  it('es SQL plano sin transacción propia y sin borrar nada', () => {
    expect(EJECUTABLE).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b\s*;/i);
    expect(EJECUTABLE).not.toMatch(/\b(DROP|TRUNCATE)\b|DELETE FROM/i);
  });

  it('cada cláusula de exclusión de conciliación del caliente está literal en la migración', () => {
    const plano = EJECUTABLE.replace(/\s+/g, ' ');
    for (const c of CLAUSULAS_NO_CONCILIACION) expect(plano, c).toContain(c);
    expect(plano).toContain('sp.retirado_en IS NULL');
  });

  it('normaliza flit_estado como vigenciaTramite (trim + minúsculas) y excluye revocado', () => {
    expect(EJECUTABLE).toContain("lower(btrim(t.flit_estado)) = 'revocado'");
    expect(EJECUTABLE).toContain("lower(btrim(COALESCE(t.flit_estado, ''))) <> 'revocado'");
  });
});

type Tx = Parameters<Parameters<typeof enTx>[1]>[0];

describe.skipIf(!URL_BASE)('0325 — sobre la base (en transacción, siempre con ROLLBACK)', () => {
  const sql = URL_BASE ? abrirBase() : null;
  afterAll(async () => { await sql?.end(); });

  let n = 0;
  const suf = () => `${Date.now().toString(36)}${(n += 1)}`.toUpperCase();

  async function escenario(tx: Tx) {
    const s = suf();
    const [u] = await tx`INSERT INTO users (username, name, password_hash, role) VALUES (${`t0325_${s}`}, 'Prueba 0325', 'h', 'admin') RETURNING id`;
    const [c] = await tx`INSERT INTO clients (name) VALUES (${`Cliente 0325 ${s}`}) RETURNING id`;
    const [o] = await tx`SELECT codigo FROM organismos_transito_config ORDER BY codigo LIMIT 1`;
    const ctx = { usuario: u!.id as number, compania: c!.id as number, org: o!.codigo as string };

    const vehiculo = async () => {
      const vin = `9F0325${suf()}`.slice(0, 17).padEnd(17, '0');
      const [v] = await tx`INSERT INTO vehicles (vin) VALUES (${vin}) RETURNING id`;
      return { id: v!.id as number, vin };
    };
    const tramite = async (vehiculoId: number, estado: string | null, flit: string | null, soatId: string | null = null) => {
      const [t] = await tx`INSERT INTO flito_tramites (id_flit, sincronizado_en, vehiculo_id, compania_id, organismo_codigo, estado, flit_estado, soat_id)
        VALUES (${`R0325-${suf()}`}, now(), ${vehiculoId}, ${ctx.compania}, ${ctx.org}, ${estado}, ${flit}, ${soatId}) RETURNING id`;
      return t!.id as string;
    };
    const soat = async (estado: 'descartado' | 'solicitado') => {
      const v = await vehiculo();
      const [r] = estado === 'descartado'
        ? await tx`INSERT INTO flito_soat (vin, vehiculo_id, compania_id, organismo_codigo, estado, origen, descartado_en, motivo_descarte)
            VALUES (${v.vin}, ${v.id}, ${ctx.compania}, ${ctx.org}, 'descartado', 'tramite', now(), 'anulado') RETURNING id`
        : await tx`INSERT INTO flito_soat (vin, vehiculo_id, compania_id, organismo_codigo, estado, origen)
            VALUES (${v.vin}, ${v.id}, ${ctx.compania}, ${ctx.org}, 'solicitado', 'tramite') RETURNING id`;
      return { id: r!.id as string, vehiculoId: v.id };
    };
    const impuestoDescartado = async (flit: string | null) => {
      const v = await vehiculo();
      const t = await tramite(v.id, 'anulado', flit);
      const [i] = await tx`INSERT INTO flito_impuestos (tramite_id, compania_id, organismo_codigo, modalidad_aplicada, estado, descartado_en, motivo_descarte)
        VALUES (${t}, ${ctx.compania}, ${ctx.org}, 'requiere_gestion', 'descartado', now(), 'anulado') RETURNING id`;
      return i!.id as string;
    };
    const soporte = async (padre: { soatId?: string; impuestoId?: string }, retirado = false) => {
      const k = suf();
      const [f] = await tx`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre,
          soat_id, impuesto_id, retirado_en, retiro_accion)
        VALUES (${padre.soatId ? 'factura_soat' : 'recibo_impuesto'}, ${`p-${k}.pdf`}, 'application/pdf', ${`test/0325/${k}`}, ${k.padEnd(64, '0')}, 1,
                'Prueba 0325', ${padre.soatId ?? null}, ${padre.impuestoId ?? null}, ${retirado ? new Date() : null}, ${retirado ? 'eliminado' : null})
        RETURNING id`;
      return f!.id as string;
    };
    return { ctx, tramite, soat, impuestoDescartado, soporte };
  }

  it('descarta lo de anulado / abortado / muerto sin flit reconocible; no toca revocado, comprobante, retirado ni vivo; 2.ª corrida = 0', async () => {
    const r = await enTx(sql!, async (tx) => {
      const e = await escenario(tx);
      // SOAT descartado por un trámite anulado.
      const sA = await e.soat('descartado');
      await e.tramite(sA.vehiculoId, 'anulado', 'Anulado', sA.id);
      const delSoatAnulado = await e.soporte({ soatId: sA.id });
      const retirado = await e.soporte({ soatId: sA.id }, true);
      const deComprobante = await e.soporte({ soatId: sA.id });
      await tx`INSERT INTO flito_comprobantes (lote_id, soporte_id, extraccion, subido_por_id, subido_por_nombre, motivo_pendiente)
        VALUES (gen_random_uuid(), ${deComprobante}, '{}'::jsonb, ${e.ctx.usuario}, 'Prueba 0325', 'sin_cruce')`;
      // SOAT descartado por un trámite revocado → se conserva.
      const sR = await e.soat('descartado');
      await e.tramite(sR.vehiculoId, 'anulado', ' Revocado ', sR.id);
      const delSoatRevocado = await e.soporte({ soatId: sR.id });
      // Impuestos descartados: abortado, sin flit reconocible (cuenta como anulado) y revocado.
      const delAbortado = await e.soporte({ impuestoId: await e.impuestoDescartado('ABORTADO') });
      const delSinFlit = await e.soporte({ impuestoId: await e.impuestoDescartado(null) });
      const delImpRevocado = await e.soporte({ impuestoId: await e.impuestoDescartado('revocado') });
      // SOAT vivo.
      const sV = await e.soat('solicitado');
      const delVivo = await e.soporte({ soatId: sV.id });

      await tx.unsafe(SQL);
      const estado = async (id: string) => (await tx`SELECT descartado FROM flito_soportes WHERE id = ${id}`)[0]!.descartado as boolean;
      const primera = {
        delSoatAnulado: await estado(delSoatAnulado), retirado: await estado(retirado), deComprobante: await estado(deComprobante),
        delSoatRevocado: await estado(delSoatRevocado), delAbortado: await estado(delAbortado), delSinFlit: await estado(delSinFlit),
        delImpRevocado: await estado(delImpRevocado), delVivo: await estado(delVivo),
      };
      const ids = [delSoatAnulado, retirado, deComprobante, delSoatRevocado, delAbortado, delSinFlit, delImpRevocado, delVivo];
      const marcados = async () => (await tx`SELECT count(*)::int AS n FROM flito_soportes WHERE descartado AND id IN ${tx(ids)}`)[0]!.n as number;
      const trasPrimera = await marcados();
      await tx.unsafe(SQL); // 2.ª corrida: idempotente, no marca nada más
      return { primera, trasPrimera, trasSegunda: await marcados() };
    });
    expect(r.primera).toEqual({
      delSoatAnulado: true, retirado: false, deComprobante: false, delSoatRevocado: false,
      delAbortado: true, delSinFlit: true, delImpRevocado: false, delVivo: false,
    });
    expect(r.trasPrimera).toBe(3);
    expect(r.trasSegunda).toBe(3);
  });
});
