// Épica #15021 (ADR-0062, bloque 1; diseño §6, P-B) — La depuración del histórico (migración 0361) y su reapertura.
//   · El literal del corte es UNA fecha válida del calendario y no futura (puro: corre siempre).
//   · Contra PostgreSQL de verdad, dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL): cierra lo
//     aprobado antes del corte y no lo de hoy, es idempotente y deja su conteo en un NOTICE; reabrir (404 sin cierre
//     vivo) devuelve el trámite a «Hoy»; la consola y la línea de tiempo del trámite muestran el cierre.
import { describe, it, expect, vi } from 'vitest';
import postgres from 'postgres';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { enTx, leerMigracion, URL_BASE } = await import('../helpers/base-en-tx.js');
const { HAY_BASE, conMundo, ctxDe, lt, parametros, rechazo, tramite } = await import('../helpers/recogida-mundo.js');
const { db } = await import('../../src/db/client.js');
const { esFechaCalendario } = await import('../../src/modules/flito-logistica/flito-logistica.dias-habiles.js');
const { clasificarLlaves } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { reabrirCierreHistorico } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.service.js');
const { lineaTiempoTramite, listar } = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');

const MIGRACION = '0361_flito_logistica_depuracion_historico.sql';
const SQL_0361 = leerMigracion(MIGRACION);
const LOTE = 'depuracion-epica-15021';

describe('Épica #15021 [P-B] — el corte de la depuración (0361)', () => {
  it('es un único literal, una fecha válida del calendario a las 00:00 de Bogotá, y no es futura', () => {
    const literales = [...SQL_0361.matchAll(/TIMESTAMPTZ '([^']+)'/g)].map((x) => x[1]!);
    expect(literales).toHaveLength(1);
    const [, fecha] = /^(\d{4}-\d{2}-\d{2}) 00:00:00-05$/.exec(literales[0]!) ?? [];
    expect(fecha).toBeDefined();
    expect(esFechaCalendario(fecha!)).toBe(true);
    expect(Date.parse(`${fecha}T00:00:00-05:00`)).toBeLessThanOrEqual(Date.now());
  });
});

const corte = /TIMESTAMPTZ '(\d{4}-\d{2}-\d{2}) 00:00:00-05'/.exec(SQL_0361)?.[1];

describe.skipIf(!HAY_BASE)('Épica #15021 [P-B] — la depuración contra la base', () => {
  it('cierra el pendiente aprobado en 2020 y no el de hoy; re-aplicarla no duplica', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const viejo = await tramite(m, { aprobado: new Date('2020-03-02T15:00:00Z') });
      const deHoy = await tramite(m);
      await m.tx.unsafe(SQL_0361);
      await m.tx.unsafe(SQL_0361);
      const cierres = await m.tx`SELECT tramite_id, lote, revertido_en FROM flito_logistica_cierres_historicos WHERE tramite_id IN (${viejo}, ${deHoy})`;
      expect(cierres.map((c) => ({ ...c }))).toEqual([{ tramite_id: viejo, lote: LOTE, revertido_en: null }]);
      const pool = await clasificarLlaves(db, [lt(viejo), lt(deHoy)]);
      expect([pool.has(`${viejo}|licencia_transito`), pool.get(`${deHoy}|licencia_transito`)?.situacion]).toEqual([false, 'por_enviar']);
    });
  });

  it('deja el conteo de ESTA corrida y la fecha del corte en un NOTICE (el log de `db-apply`)', async () => {
    const avisos: string[] = [];
    const sql = postgres(URL_BASE!, { max: 1, onnotice: (n) => { avisos.push(String(n.message)); } });
    try {
      await enTx(sql, async (tx) => {
        await tx`SET LOCAL TIME ZONE 'America/Bogota'`;
        await tx.unsafe(SQL_0361);
      });
    } finally {
      await sql.end();
    }
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(new RegExp(`^cierres: \\d+, corte: ${corte} 00:00:00-05$`));
  });

  it('reabrir: 404 sin cierre vivo; reabierto, el trámite vuelve a «Hoy»; la consola y la línea de tiempo cuentan el cierre y la reapertura', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m, { aprobado: new Date('2020-03-02T15:00:00Z') });
      const idFlit = (await m.tx`SELECT id_flit FROM flito_tramites WHERE id = ${t}`)[0]!.id_flit as string;
      const sinCierre = await rechazo(reabrirCierreHistorico(t, 'Reabrir', ctxDe(m)));
      expect([sinCierre.status, sinCierre.codigo]).toEqual([404, 'CIERRE_HISTORICO_NO_ENCONTRADO']);

      await m.tx.unsafe(SQL_0361);
      expect((await listar({ buscar: idFlit })).items.map((f) => [f.tramiteId, f.estadoLabel])).toEqual([[t, 'Cerrado sin recogida (depuración)']]);
      const cerrado = await lineaTiempoTramite(t);
      // Épica #15021 B5 (§6.2): el trámite lleva además su hito sintético `entrada`; aquí solo se miran los de cierre.
      const deCierre = (hs: typeof cerrado.hitos) => hs.filter((h) => h.clase !== 'entrada');
      expect(deCierre(cerrado.hitos).map((h) => [h.tipo, h.actorNombre, h.estadoNuevo])).toEqual([['cierre_historico', null, 'cierre_historico']]);

      expect(await reabrirCierreHistorico(t, 'Sí estaba pendiente', ctxDe(m))).toEqual({ reabierto: true });
      expect((await clasificarLlaves(db, [lt(t)])).get(`${t}|licencia_transito`)?.situacion).toBe('por_enviar');
      expect((await listar({ buscar: idFlit })).items[0]!.estadoLabel).toBe('Pendiente de recogida');
      const reabierto = await lineaTiempoTramite(t);
      expect(deCierre(reabierto.hitos).map((h) => [h.tipo, h.actorNombre, h.motivo])).toEqual([
        ['cierre_historico_revertido', 'Operadora', 'Sí estaba pendiente'], ['cierre_historico', null, deCierre(cerrado.hitos)[0]!.motivo],
      ]);
      const otraVez = await rechazo(reabrirCierreHistorico(t, 'Otra vez', ctxDe(m)));
      expect([otraVez.status, otraVez.codigo]).toEqual([404, 'CIERRE_HISTORICO_NO_ENCONTRADO']);
    });
  });
});
