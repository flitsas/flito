// Épica #15021 (ADR-0062, bloque 1; diseño §3.3) — El filtro «Pendiente» de la consola usa el predicado de «Hoy», y lo
// que deja fuera es «Sin recogida».
//
// La consola filtra «Pendiente de recogida» con `tramiteEnLogisticaSql` + `ltPendienteSql`, la misma entrada que «Hoy».
// El test compara el conjunto ANTES (el filtro anterior, copiado aquí tal cual) con el de DESPUÉS (`listar` de verdad) y
// afirma que solo pierde tres cosas, cada una con su fixture:
//   (a) el trámite con cierre histórico vivo (depuración P-B, migración 0361);
//   (b) lo aprobado antes de `logistica_habilitada_en` [P-C];
//   (c) el trámite anulado con la LT en `generado`.
//
// Por qué (c): la línea 325 del diseño («solo pierde los cierres y lo aprobado antes de la habilitación») no contempló el
// caso. El filtro anterior lo contaba como «Pendiente» porque la regla D8 deja en la consola el trámite muerto que tiene
// LT. El hilo de la Épica decidió el 2026-12-12 que la consola se alinea con «Hoy», sin excepción:
//   · §12 hace de `tramiteEnLogisticaSql` la única definición de la entrada;
//   · en la matriz de §3.7, un trámite no vigente queda «fuera del pool»;
//   · la D8 de la Épica #14707 ya decidió que un trámite muerto no es trabajo de recogida.
//
// Lo que sale de «Pendiente» no desaparece de la consola: el hilo decidió el mismo día que esas filas llevan el estado
// simple `sin_recogida` («Sin recogida»; (a) conserva la etiqueta del cierre histórico) y que el filtro `sin_recogida` es el
// complemento EXACTO de «Pendiente» dentro de las filas con la LT en `generado` o sin LT. Así toda fila que antes era
// «pendiente» cae en uno solo de los dos filtros, y su chip coincide con el filtro que la trae (también en el detalle).
//
// Contra PostgreSQL de verdad, dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL).
import { describe, it, expect, vi } from 'vitest';
import { and, eq, or, sql } from 'drizzle-orm';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, compania, conMundo, documento, lt, parametros, tramite } = await import('../helpers/recogida-mundo.js');
const { db } = await import('../../src/db/client.js');
const { clients, flitoLogisticaDocumentos, flitoTramites, vehicles } = await import('../../src/db/schema.js');
const { aprobadoSql } = await import('../../src/modules/flito-logistica/flito-logistica.base.js');
const { TRAMITE_VIVO } = await import('../../src/shared/tramite-vigente.js');
const { clasificarLlaves } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { listar, tramiteDetalle } = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');

/**
 * ANTES: el filtro «Pendiente» de la consola hasta este bloque (`consulta.ts` en 7ce00ac2), con sus condiciones base y la
 * D8, acotado al organismo del mundo del test.
 */
async function pendienteAntes(organismo: string): Promise<string[]> {
  const filas = await db.select({ id: flitoTramites.id }).from(flitoTramites)
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .leftJoin(flitoLogisticaDocumentos, and(eq(flitoLogisticaDocumentos.tramiteId, flitoTramites.id), eq(flitoLogisticaDocumentos.tipo, 'licencia_transito')))
    .where(and(
      aprobadoSql, eq(clients.logisticaAutogestionable, false),
      or(sql`${flitoLogisticaDocumentos.id} is null`, eq(flitoLogisticaDocumentos.estado, 'generado')),
      or(TRAMITE_VIVO(), sql`${flitoLogisticaDocumentos.id} IS NOT NULL`),
      eq(flitoTramites.organismoCodigo, organismo),
    ));
  return filas.map((f) => f.id).sort();
}

describe.skipIf(!HAY_BASE)('Épica #15021 §3.3 — «Pendiente» de la consola = «Hoy»; el resto es «Sin recogida»', () => {
  it('«Pendiente» pierde (a), (b) y (c); «Sin recogida» trae exactamente esos tres, sin solaparse, y el chip coincide con el filtro', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      // Se quedan: sin LT, con la LT en `generado` y lo aprobado DESPUÉS de que la compañía encendiera la logística.
      const sinLt = await tramite(m);
      const conLt = await tramite(m);
      await documento(m, conLt);
      const ciaNueva = await compania(m.tx, m.A, { habilitadaEn: new Date('2026-12-01T05:00:00Z') });
      const despuesDeHabilitar = await tramite(m, { cia: ciaNueva, aprobado: new Date('2026-12-05T15:00:00Z') });
      // (a) Cierre histórico vivo de la depuración.
      const cerrado = await tramite(m, { aprobado: new Date('2020-03-02T15:00:00Z') });
      await m.tx`INSERT INTO flito_logistica_cierres_historicos (tramite_id, lote, motivo, criterio)
        VALUES (${cerrado}, 'test-epica-15021', 'Depuración del histórico', 'Aprobado antes del corte')`;
      // (b) [P-C] Aprobado antes de que la compañía encendiera la logística.
      const antesDeHabilitar = await tramite(m, { cia: ciaNueva, aprobado: new Date('2026-11-20T15:00:00Z') });
      // (c) Trámite anulado con la LT en `generado`.
      const anulado = await tramite(m, { estado: 'anulado' });
      await documento(m, anulado);

      const todos = [sinLt, conLt, despuesDeHabilitar, cerrado, antesDeHabilitar, anulado];
      const quedan = [sinLt, conLt, despuesDeHabilitar].sort();
      const salen = [cerrado, antesDeHabilitar, anulado].sort();
      const delMundo = { organismos: [m.orgRuta], pageSize: 200 };
      const antes = await pendienteAntes(m.orgRuta);
      const pendiente = await listar({ estados: ['pendiente'], ...delMundo });
      const sinRecogida = await listar({ estados: ['sin_recogida'], ...delMundo });
      const despues = pendiente.items.map((i) => i.tramiteId).sort();
      const fuera = sinRecogida.items.map((i) => i.tramiteId).sort();

      // ANTES contaba los seis.
      expect(antes).toEqual([...todos].sort());
      // DESPUÉS es un subconjunto de ANTES, y la diferencia son exactamente (a), (b) y (c).
      expect(despues.every((id) => antes.includes(id))).toBe(true);
      expect(antes.filter((id) => !despues.includes(id))).toEqual(salen);
      expect(despues).toEqual(quedan);
      // El COUNT de la página usa el mismo predicado.
      expect(pendiente.total).toBe(3);

      // «Sin recogida» trae exactamente (a), (b) y (c); con «Pendiente» suma ANTES y no se solapan.
      expect(fuera).toEqual(salen);
      expect(sinRecogida.total).toBe(3);
      expect([...despues, ...fuera].sort()).toEqual(antes);
      expect(despues.filter((id) => fuera.includes(id))).toEqual([]);
      // Los dos filtros juntos (OR) devuelven ANTES: la entrada vacía de `sin_recogida` no anula la condición.
      const ambos = await listar({ estados: ['pendiente', 'sin_recogida'], ...delMundo });
      expect([ambos.total, ambos.items.map((i) => i.tramiteId).sort()]).toEqual([6, antes]);

      // El chip coincide con el filtro que trae la fila; (a) conserva la etiqueta del cierre histórico.
      expect(pendiente.items.map((f) => f.estadoSimple)).toEqual(['pendiente', 'pendiente', 'pendiente']);
      const porId = new Map(sinRecogida.items.map((f) => [f.tramiteId, f]));
      expect([cerrado, antesDeHabilitar, anulado].map((id) => {
        const f = porId.get(id)!;
        return [f.estadoSimple, f.estadoSimpleLabel, f.estadoLabel];
      })).toEqual([
        ['sin_recogida', 'Sin recogida', 'Cerrado sin recogida (depuración)'],
        ['sin_recogida', 'Sin recogida', 'Sin recogida'],
        ['sin_recogida', 'Sin recogida', 'Sin recogida'],
      ]);
      // Sin filtro, la consola sigue listando los seis, cada uno con el chip del filtro que lo trae.
      const sinFiltro = await listar(delMundo);
      const chipEsperado = (id: string) => (quedan.includes(id) ? 'pendiente' : 'sin_recogida');
      expect(sinFiltro.items.map((f) => [f.tramiteId, f.estadoSimple]).sort())
        .toEqual([...todos].sort().map((id) => [id, chipEsperado(id)]));
      // El detalle del modal de la consola (`tramiteDetalle`) aplica la misma regla. En serie: una sola conexión.
      const chipsDetalle: string[] = [];
      for (const id of todos) chipsDetalle.push((await tramiteDetalle(id)).estadoSimple);
      expect(chipsDetalle).toEqual(todos.map(chipEsperado));

      // «Hoy» y la consola cuentan lo mismo: cada LT está en el pool si y solo si su trámite sale en «Pendiente».
      const pool = await clasificarLlaves(db, todos.map(lt));
      expect(todos.map((id) => pool.has(`${id}|licencia_transito`))).toEqual(todos.map((id) => despues.includes(id)));
    });
  });
});
