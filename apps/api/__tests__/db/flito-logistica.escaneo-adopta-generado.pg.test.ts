// Épica #15021, bloque 2 (B2a, ronda 2; spec §9.2 y decisión del equipo) — El escaneo de «Recoger licencias»
// (`escanearLt`) ante una LT que YA existe, contra PostgreSQL de verdad, dentro de una transacción con ROLLBACK (se SALTA
// sin TEST_DATABASE_URL). El delta lo llama `escaneo-adopta-generado.test.ts`; va como `.pg` por la convención del repo.
//   · a) `generado` libre → se ADOPTA (generado → recogido → clasificado) sin crear otra LT; el n.º de licencia y el de LT
//     solo si estaban vacíos; `validarLt` dice `relacionada`.
//   · b) en una OT (ítem `esperado`, o `recogido` en la OT abierta) → `duplicado` con su motivo, sin tocar nada y sin
//     datos de la OT; `validarLt` dice `ya_registrada` con el mismo motivo.
//   · c) excluida (in-house o por correo) → revierte la exclusión (`exclusion_revertida` con `origen: 'escaneo'` y sin
//     `otId`) y la adopta, sin novedad (el flujo viejo no tiene OT).
//   · d) recogida o más adelante → como hoy: `duplicado` con el trámite elegido, «sin trámite pendiente» sin él.
//   · Alcance: el proveedor que no gestiona el trámite, o la LT de otro proveedor → «no encontrada», sin tocar nada.
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/foto-lt') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, conMundo, ctxDe, documento, lt, parametros, sello, tramite } = await import('../helpers/recogida-mundo.js');
const { ctxMensajero, eventosDe, mandarARecoger, placaDe } = await import('../helpers/ruta-mundo.js');
const { escanearLt, validarLt } = await import('../../src/modules/flito-logistica/flito-logistica.escaneo.js');
const { marcarItem } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { aplicarAccionDocumentos } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.acciones.js');

const MOTIVO_EN_OT = 'Esta licencia está en una recogida asignada: se marca desde su parada en Mi ruta.';
const MOTIVO_FISICO = 'Se escaneó en «Recoger licencias»: lo físico manda.';

/** Ingreso manual de la LT (sin PDF417): la placa del trámite y números nuevos. Sin datos de personas. */
async function entrada(m: MundoRecogida, t: string) {
  return { placa: await placaDe(m, t), numeroLicencia: `LIC${sello()}`, numeroLt: `LT${sello()}` };
}
async function fila(m: MundoRecogida, id: string) {
  const [d] = await m.tx`SELECT estado, numero_licencia, numero_lt FROM flito_logistica_documentos WHERE id = ${id}`;
  return { ...d! };
}
async function ltsDe(m: MundoRecogida, t: string): Promise<string[]> {
  return (await m.tx`SELECT id FROM flito_logistica_documentos WHERE tramite_id = ${t} AND tipo = 'licencia_transito'`).map((f) => f.id as string);
}
/** Las transiciones como conjunto: en la transacción del test los eventos comparten `created_at`. */
async function transiciones(m: MundoRecogida, id: string): Promise<string[]> {
  return (await eventosDe(m, id)).map((e) => `${e.estadoAnterior}→${e.estadoNuevo}`).sort();
}

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — el escaneo de «Recoger licencias» ante una LT que ya existe (§9.2)', () => {
  it('a) `generado` libre → la adopta (recogido → clasificado) sin crear otra; n.º de licencia y de LT solo si estaban vacíos', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t, conLt] = [await tramite(m), await tramite(m)];
      const doc = await documento(m, t, { proveedor: m.A });
      const docConLt = await documento(m, conLt, { proveedor: m.A });
      await m.tx`UPDATE flito_logistica_documentos SET numero_lt = 'LTPREVIA' WHERE id = ${docConLt}`;
      const e = await entrada(m, t);

      // Antes respondía «Este trámite ya tiene su LT registrada.» (o «sin trámite pendiente»): ya no.
      expect((await validarLt(e, ctxDe(m).alcance)).resultado).toBe('relacionada');
      const r = await escanearLt(e, null, {}, ctxDe(m));
      expect([r.resultado, r.documentoId]).toEqual(['recogido', doc]);
      expect(await ltsDe(m, t)).toEqual([doc]);
      expect(await fila(m, doc)).toEqual({ estado: 'clasificado', numero_licencia: e.numeroLicencia, numero_lt: e.numeroLt });
      expect(await transiciones(m, doc)).toEqual(['generado→recogido', 'recogido→clasificado']);
      expect((await eventosDe(m, doc)).find((x) => x.estadoAnterior === 'generado')).toMatchObject({ tipo: 'recogida', payload: { origen: 'manual' } });

      // El n.º de LT que ya tenía no se pisa; el de licencia, vacío, se completa.
      const e2 = await entrada(m, conLt);
      expect((await escanearLt(e2, null, {}, ctxDe(m))).resultado).toBe('recogido');
      expect(await fila(m, docConLt)).toEqual({ estado: 'clasificado', numero_licencia: e2.numeroLicencia, numero_lt: 'LTPREVIA' });
    });
  });

  it('b) en una OT (esperado, o recogido en la OT abierta) → `duplicado` con su motivo, sin tocar nada ni nombrar la OT', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const ot = await mandarARecoger(m, [t]);
      const doc = ot.documento(t);
      const antes = { fila: await fila(m, doc), eventos: await transiciones(m, doc) };
      const e = await entrada(m, t);

      const esperado = await escanearLt(e, null, {}, ctxDe(m));
      expect(esperado).toMatchObject({ resultado: 'duplicado', documentoId: doc, motivo: MOTIVO_EN_OT });
      expect(JSON.stringify(esperado)).not.toContain(ot.otId);
      expect(JSON.stringify(esperado)).not.toContain(ot.recogidaId);
      expect(await validarLt(e, ctxDe(m).alcance)).toMatchObject({ resultado: 'ya_registrada', motivo: MOTIVO_EN_OT });

      // Marcado «La recogí» en la OT abierta: sigue `generado` hasta el cierre y sigue en la OT [R2].
      await marcarItem(ot.item(t), { resultado: 'recogido' }, ctxMensajero(m, m.mensajeroA, m.A), null);
      const recogido = await escanearLt(await entrada(m, t), null, {}, ctxDe(m));
      expect(recogido).toMatchObject({ resultado: 'duplicado', documentoId: doc, motivo: MOTIVO_EN_OT });
      expect(await fila(m, doc)).toEqual(antes.fila);
      expect(await transiciones(m, doc)).toEqual(antes.eventos);
    });
  });

  it.each(['in_house', 'por_correo'] as const)('c) excluida %s → revierte la exclusión (`origen: escaneo`, sin OT) y la adopta, sin novedad', async (accion) => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      await aplicarAccionDocumentos({ accion, documentos: [lt(t)], motivo: accion === 'in_house' ? 'Lo trae el cliente' : 'Llega por correo' }, ctxDe(m));
      const [doc] = await ltsDe(m, t);
      const [excl] = await m.tx`SELECT id FROM flito_logistica_recogida_exclusiones WHERE documento_id = ${doc!} AND revertida_en IS NULL`;
      const excluida = accion === 'in_house' ? 'gestion_cliente' : 'generado';
      expect((await fila(m, doc!)).estado).toBe(excluida);
      const e = await entrada(m, t);

      expect((await validarLt(e, ctxDe(m).alcance)).resultado).toBe('relacionada');
      const r = await escanearLt(e, null, {}, ctxDe(m));
      expect([r.resultado, r.documentoId]).toEqual(['recogido', doc]);
      expect((await fila(m, doc!)).estado).toBe('clasificado');
      const [revertida] = await m.tx`SELECT revertida_en IS NOT NULL AS revertida, revertida_por_id, motivo_reversion
        FROM flito_logistica_recogida_exclusiones WHERE id = ${excl!.id}`;
      expect({ ...revertida! }).toEqual({ revertida: true, revertida_por_id: m.operador, motivo_reversion: MOTIVO_FISICO });
      const eventos = await eventosDe(m, doc!);
      expect(eventos.filter((x) => x.tipo === 'exclusion_revertida')).toEqual([{
        tipo: 'exclusion_revertida', estadoAnterior: excluida, estadoNuevo: 'generado',
        payload: { exclusionId: excl!.id, tipo: accion, origen: 'escaneo' },
      }]);
      expect(await transiciones(m, doc!)).toEqual(expect.arrayContaining(['generado→recogido', 'recogido→clasificado']));
      expect(await m.tx`SELECT id FROM flito_logistica_recogida_novedades WHERE documento_id = ${doc!}`).toHaveLength(0);
    });
  });

  it('d) recogida o más adelante → como hoy: `duplicado` con el trámite elegido, «sin trámite pendiente» sin él; nada cambia de estado', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m);
      const doc = await documento(m, t, { estado: 'recogido', proveedor: m.A });
      const e = await entrada(m, t);

      expect(await escanearLt(e, null, {}, ctxDe(m), { tramiteId: t }))
        .toMatchObject({ resultado: 'duplicado', documentoId: doc, motivo: 'Este trámite ya tiene su LT registrada.' });
      expect((await escanearLt(await entrada(m, t), null, {}, ctxDe(m))).resultado).toBe('sin_match');
      expect((await validarLt(e, ctxDe(m).alcance)).resultado).toBe('sin_match');
      expect((await fila(m, doc)).estado).toBe('recogido');
      expect(await eventosDe(m, doc)).toEqual([]);
      expect(await ltsDe(m, t)).toEqual([doc]);
    });
  });

  it('alcance: el proveedor que no gestiona el trámite, o una LT de otro proveedor (`ajena`) → «no encontrada», sin tocar nada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const [t, ajena] = [await tramite(m), await tramite(m)];
      const doc = await documento(m, t, { proveedor: m.A });
      // La compañía es del proveedor A, pero su LT quedó de otro proveedor (B): el A no la adopta (la guarda del insert).
      const docAjeno = await documento(m, ajena, { proveedor: m.B });

      expect((await escanearLt(await entrada(m, t), null, {}, ctxMensajero(m, m.mensajeroB, m.B))).resultado).toBe('sin_match');
      expect((await escanearLt(await entrada(m, ajena), null, {}, ctxMensajero(m, m.mensajeroA, m.A))).resultado).toBe('sin_match');
      for (const id of [doc, docAjeno]) {
        expect(await fila(m, id)).toEqual({ estado: 'generado', numero_licencia: null, numero_lt: null });
        expect(await eventosDe(m, id)).toEqual([]);
      }
    });
  });
});
