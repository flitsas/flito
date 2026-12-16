// Épica #15055, B2 (ADR-0064) — el muro de la cuenta (`muroCuenta`, `agregarACuenta`, `quitarDeCuenta`) y la guarda de
// `revocar`, contra PostgreSQL de verdad dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL).
//
// Las lecturas del muro no tienen alcance: recorren toda la base. Los tests de ventana, cifras y páginas trabajan en junio
// de 2099, donde solo existen los trámites del test. Sin personas reales.
import { describe, it, expect, vi } from 'vitest';
import type { MuroCuentaDto } from '@operaciones/shared-types';
import type { MundoRecogida, OpcionesTramite } from '../helpers/recogida-mundo.js';
import type { CriteriosMuro } from '../../src/modules/flito-logistica/flito-logistica-recogida.muro.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/x') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, compania, conMundo, ctxDe, documento, lt, parametros, rechazo, tramite } = await import('../helpers/recogida-mundo.js');
const { ctxMensajero, mandarARecoger, placaDe } = await import('../helpers/ruta-mundo.js');
const { db } = await import('../../src/db/client.js');
const { agregarACuenta, muroCuenta, quitarDeCuenta } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.muro.js');
const { clasificarLlaves } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.pool.js');
const { marcarItem } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { reversar } = await import('../../src/modules/flito-liquidacion/flito-liquidacion.service.js');
const { desbloquear, ExcepcionError, insertarExcepcionLogistica, revocar } = await import('../../src/modules/flito-excepciones/flito-excepciones.service.js');

const AHORA = new Date('2099-06-30T17:00:00Z'); // 12:00 de Bogotá
const dia = (d: string, hora = '10:00'): Date => new Date(`${d}T${hora}:00-05:00`);
const buscar = (o: Partial<CriteriosMuro> = {}): Promise<MuroCuentaDto> =>
  muroCuenta({ filtro: 'todos', ventanaDias: 30, pagina: 1, ...o }, { ahora: AHORA });
const ids = (r: MuroCuentaDto): string[] => r.filas.map((f) => f.tramiteId);

const apagada = (m: MundoRecogida, proveedor: string | null = m.A) => compania(m.tx, proveedor, { autogestionable: true });
async function cerrarPorDepuracion(m: MundoRecogida, t: string): Promise<void> {
  await m.tx`INSERT INTO flito_logistica_cierres_historicos (tramite_id, lote, motivo, criterio)
    VALUES (${t}, 'test-epica-15055', 'Depuración del histórico', 'Aprobado antes del corte')`;
}
/** Otro trámite del MISMO vehículo: la misma placa. */
async function mismaPlaca(m: MundoRecogida, t: string, o: OpcionesTramite): Promise<string> {
  const otro = await tramite(m, o);
  await m.tx`UPDATE flito_tramites SET vehiculo_id = (SELECT vehiculo_id FROM flito_tramites WHERE id = ${t}) WHERE id = ${otro}`;
  return otro;
}
async function excepciones(m: MundoRecogida, t: string) {
  return (await m.tx`SELECT motivo, creado_por_id, revocado_en IS NOT NULL AS revocada, revocado_motivo, revocado_por_id
    FROM flito_excepciones_autogestion WHERE tramite_id = ${t} AND concepto = 'logistica' ORDER BY created_at`).map((f) => ({ ...f }));
}
const enHoy = async (t: string): Promise<boolean> => (await clasificarLlaves(db, [lt(t)])).has(`${t}|licencia_transito`);

describe.skipIf(!HAY_BASE)('Épica #15055 B2 — muroCuenta', () => {
  it('cifras de toda la ventana (sin la pastilla), filas con el filtro, motivos en orden y lo que no es del muro', async () => {
    await conMundo(async (m) => {
      const off = await apagada(m);
      const nueva = await compania(m.tx, m.A, { habilitadaEn: dia('2099-06-20') });
      const porRegla = await tramite(m, { aprobado: dia('2099-06-25') });
      const entregado = await tramite(m, { aprobado: dia('2099-06-24'), flitEstado: 'Entregado' });
      const deApagada = await tramite(m, { cia: off, aprobado: dia('2099-06-23'), flitEstado: 'ENTREGADO' });
      const antes = await tramite(m, { cia: nueva, aprobado: dia('2099-06-19') });
      const depurado = await tramite(m, { cia: off, aprobado: dia('2099-06-18') }); // apagada Y depurado: gana la depuración
      await cerrarPorDepuracion(m, depurado);
      const sinCompania = await tramite(m, { cia: null, aprobado: dia('2099-06-17') });
      // Fuera del muro: otro estado, anulado y retenido.
      await tramite(m, { aprobado: dia('2099-06-25'), flitEstado: 'En proceso' });
      await tramite(m, { aprobado: dia('2099-06-25'), estado: 'anulado' });
      const retenido = await tramite(m, { aprobado: dia('2099-06-25') });
      await m.tx`UPDATE flito_tramites SET retenido = true WHERE id = ${retenido}`;

      const todos = await buscar();
      const cifras = { todos: 6, entregados: 2, aprobados: 4, noEntran: 4, yaEntran: 2 };
      expect(todos).toMatchObject({
        generadoEn: AHORA.toISOString(), ventana: { desde: '2099-05-31', hasta: '2099-06-30' }, cifras, total: 6, pagina: 1, porPagina: 50,
      });
      expect(ids(todos)).toEqual([porRegla, entregado, deApagada, antes, depurado, sinCompania]);
      expect(todos.filas.map((f) => [f.estadoFlit, f.logistica, f.enCuenta])).toEqual([
        ['aprobado', 'prendida', { entra: true, via: 'regla' }],
        ['entregado', 'prendida', { entra: true, via: 'regla' }],
        ['entregado', 'apagada', { entra: false, motivo: 'logistica_apagada' }],
        ['aprobado', 'prendida', { entra: false, motivo: 'aprobado_antes_de_habilitar' }],
        ['aprobado', 'apagada', { entra: false, motivo: 'cerrado_por_depuracion' }],
        ['aprobado', null, { entra: false, motivo: 'sin_compania' }],
      ]);
      expect(todos.filas[0]!.fechaEstado).toBe(dia('2099-06-25').toISOString());

      for (const [filtro, esperados] of [
        ['entregados', [entregado, deApagada]], ['aprobados', [porRegla, antes, depurado, sinCompania]],
        ['no_entran', [deApagada, antes, depurado, sinCompania]], ['ya_entran', [porRegla, entregado]],
      ] as const) {
        const r = await buscar({ filtro });
        expect([filtro, r.cifras, r.total, ids(r)]).toEqual([filtro, cifras, esperados.length, [...esperados]]);
      }
    });
  });

  it('la ventana empieza a las 00:00 de Bogotá de su primer día; sin aprobación cuenta la creación; la placa la ignora', async () => {
    await conMundo(async (m) => {
      const primero = await tramite(m, { aprobado: dia('2099-05-31', '00:00') });
      const vispera = await tramite(m, { aprobado: new Date(dia('2099-05-31', '00:00').getTime() - 1) });
      const porCreacion = await tramite(m, { aprobado: null, creado: dia('2099-06-10') });
      const antiguo = await tramite(m, { aprobado: dia('2098-01-10') });
      expect(ids(await buscar())).toEqual([porCreacion, primero]);
      expect(ids(await buscar({ ventanaDias: 60 }))).toEqual([porCreacion, primero, vispera]);

      const porPlaca = await buscar({ placa: await placaDe(m, antiguo) });
      expect([porPlaca.ventana, ids(porPlaca), porPlaca.cifras.todos]).toEqual([null, [antiguo], 1]);
      // Con la placa, las cifras también ignoran la pastilla.
      const conFiltro = await buscar({ placa: await placaDe(m, antiguo), filtro: 'no_entran' });
      expect([conFiltro.filas, conFiltro.total, conFiltro.cifras.yaEntran]).toEqual([[], 0, 1]);
    });
  });

  it('páginas de 50 del estado más reciente al más antiguo, sin repetir ni saltar en el empate', async () => {
    await conMundo(async (m) => {
      const creados: string[] = [];
      for (let i = 0; i < 52; i++) creados.push(await tramite(m, { aprobado: dia('2099-06-20') })); // misma fecha: desempata el id
      const reciente = await tramite(m, { aprobado: dia('2099-06-21') });
      const [p1, p2, p3] = [await buscar(), await buscar({ pagina: 2 }), await buscar({ pagina: 3 })];
      expect([p1.total, p1.filas.length, p2.filas.length, p3.filas.length, p2.pagina]).toEqual([53, 50, 3, 0, 2]);
      expect(ids(p1)[0]).toBe(reciente);
      expect(new Set([...ids(p1), ...ids(p2)])).toEqual(new Set([...creados, reciente]));
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 B2 — agregarACuenta', () => {
  it('de compañía apagada: crea la excepción con el motivo fijo, entra a «Hoy» y audita sin la placa; el doble clic no duplica', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m, { cia: await apagada(m), flitEstado: 'Entregado' });
      const placa = await placaDe(m, t);
      expect(await enHoy(t)).toBe(false);

      const r = await agregarACuenta(placa, undefined, ctxDe(m));
      expect(r).toMatchObject({
        resultado: 'agregada',
        fila: { tramiteId: t, logistica: 'apagada', enCuenta: { entra: true, via: 'agregada', agregadaPorNombre: 'Operadora', agregadaEn: expect.any(String) } },
      });
      expect(r).not.toHaveProperty('avisoSinProveedor');
      expect(await enHoy(t)).toBe(true);
      // No elige ni materializa documentos (§Reglas 6).
      expect((await m.tx`SELECT 1 FROM flito_logistica_documentos WHERE tramite_id = ${t}`).length).toBe(0);

      const segunda = await agregarACuenta(placa, undefined, ctxDe(m));
      expect([segunda.resultado, segunda.fila.tramiteId]).toEqual(['ya_entra', t]);
      const viva = { motivo: 'Agregada desde el muro de la cuenta (Logística)', creado_por_id: m.operador, revocada: false, revocado_motivo: null, revocado_por_id: null };
      expect(await excepciones(m, t)).toEqual([viva]);
      const filas = await m.tx`SELECT resource, detail, user_id FROM audit_logs WHERE resource_id = ${t}`;
      expect(filas.map((f) => [f.resource, f.user_id])).toEqual([['flito_excepcion_autogestion', m.operador]]);
      expect(JSON.stringify(filas)).not.toContain(placa);
    });
  });

  it('la carrera la decide el índice: si la excepción ya existe, la segunda inserción devuelve `null` y no audita', async () => {
    await conMundo(async (m) => {
      const t = await tramite(m, { cia: await apagada(m) });
      const e = { tramiteId: t, idFlit: 'F-1', motivo: 'Motivo de prueba' };
      const insertar = () => db.transaction((tx) => insertarExcepcionLogistica(tx, e, ctxDe(m)));
      expect(await insertar()).toMatchObject({ id: expect.any(String) });
      expect(await insertar()).toBeNull();
      expect((await m.tx`SELECT 1 FROM audit_logs WHERE resource_id = ${t}`).length).toBe(1);
    });
  });

  it('aprobado antes de habilitar: se agrega; si ya entra por la regla, `ya_entra` sin crear nada; sin ventana de días', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const nueva = await compania(m.tx, m.A, { habilitadaEn: new Date('2026-12-01T00:00:00Z') });
      const antes = await tramite(m, { cia: nueva, aprobado: new Date('2025-01-10T15:00:00Z') });
      const r = await agregarACuenta(await placaDe(m, antes), undefined, ctxDe(m));
      expect([r.resultado, r.fila.logistica, r.fila.enCuenta.entra && r.fila.enCuenta.via]).toEqual(['agregada', 'prendida', 'agregada']);
      expect(await enHoy(antes)).toBe(true);

      const normal = await tramite(m);
      const ya = await agregarACuenta(await placaDe(m, normal), undefined, ctxDe(m));
      expect([ya.resultado, ya.fila.enCuenta]).toEqual(['ya_entra', { entra: true, via: 'regla' }]);
      expect(await excepciones(m, normal)).toEqual([]);
    });
  });

  it('una compañía sin proveedor se agrega con aviso, y en «Hoy» queda bloqueada', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await tramite(m, { cia: await apagada(m, null) });
      expect(await agregarACuenta(await placaDe(m, t), undefined, ctxDe(m))).toMatchObject({ resultado: 'agregada', avisoSinProveedor: true });
      expect((await clasificarLlaves(db, [lt(t)])).get(`${t}|licencia_transito`)).toMatchObject({ situacion: 'bloqueado', bloqueo: 'sin_proveedor' });
    });
  });

  it('NO_AGREGABLE: depurado y sin compañía; SIN_TRAMITE: placa sin trámite, en otro estado o anulado. Nada se crea', async () => {
    await conMundo(async (m) => {
      const depurado = await tramite(m, { cia: await apagada(m) });
      await cerrarPorDepuracion(m, depurado);
      const sinCompania = await tramite(m, { cia: null });
      for (const [t, motivo] of [[depurado, 'cerrado_por_depuracion'], [sinCompania, 'sin_compania']] as const) {
        expect(await rechazo(agregarACuenta(await placaDe(m, t), undefined, ctxDe(m)))).toMatchObject({ status: 422, codigo: 'NO_AGREGABLE', extra: { motivo } });
        expect(await excepciones(m, t)).toEqual([]);
      }
      const cia = await apagada(m);
      const fuera = [await tramite(m, { cia, flitEstado: 'En proceso' }), await tramite(m, { cia, estado: 'anulado' })];
      for (const placa of ['QQQ0000', ...await Promise.all(fuera.map((t) => placaDe(m, t)))]) {
        expect(await rechazo(agregarACuenta(placa, undefined, ctxDe(m)))).toMatchObject({ status: 404, codigo: 'SIN_TRAMITE' });
      }
    });
  });

  it('la depuración gana a la regla (compañía prendida) y a la excepción (agregado y depurado después): no entra ni sale en «Hoy»', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const porRegla = await tramite(m); // compañía prendida
      const agregado = await tramite(m, { cia: await apagada(m) });
      await agregarACuenta(await placaDe(m, agregado), undefined, ctxDe(m));
      expect([await enHoy(porRegla), await enHoy(agregado)]).toEqual([true, true]);
      for (const t of [porRegla, agregado]) await cerrarPorDepuracion(m, t);

      for (const t of [porRegla, agregado]) {
        const placa = await placaDe(m, t);
        expect((await buscar({ placa })).filas.map((f) => [f.tramiteId, f.enCuenta])).toEqual([[t, { entra: false, motivo: 'cerrado_por_depuracion' }]]);
        expect(await rechazo(agregarACuenta(placa, undefined, ctxDe(m)))).toMatchObject({ status: 422, codigo: 'NO_AGREGABLE', extra: { motivo: 'cerrado_por_depuracion' } });
        expect(await enHoy(t)).toBe(false);
      }
      expect(await excepciones(m, porRegla)).toEqual([]);
      expect(await excepciones(m, agregado)).toMatchObject([{ revocada: false }]);
    });
  });

  it('placa con varios trámites: 409 solo con los agregables; con `tramiteId`, el elegido; el de otra placa, 404', async () => {
    await conMundo(async (m) => {
      const cia = await apagada(m);
      const a = await tramite(m, { cia, aprobado: new Date('2026-10-02T15:00:00Z') });
      const b = await mismaPlaca(m, a, { cia, aprobado: new Date('2026-10-01T15:00:00Z') });
      const depurado = await mismaPlaca(m, a, { cia });
      await cerrarPorDepuracion(m, depurado);
      const ajeno = await tramite(m, { cia });
      const placa = await placaDe(m, a);

      const e = await rechazo(agregarACuenta(placa, undefined, ctxDe(m)));
      expect(e).toMatchObject({ status: 409, codigo: 'VARIOS_TRAMITES' });
      expect((e.extra as { candidatos: Array<{ tramiteId: string }> }).candidatos.map((c) => c.tramiteId)).toEqual([a, b]);
      expect(await rechazo(agregarACuenta(placa, ajeno, ctxDe(m)))).toMatchObject({ status: 404, codigo: 'SIN_TRAMITE' });
      expect(await rechazo(agregarACuenta(placa, depurado, ctxDe(m)))).toMatchObject({ status: 422, codigo: 'NO_AGREGABLE' });

      expect(await agregarACuenta(placa, b, ctxDe(m))).toMatchObject({ resultado: 'agregada', fila: { tramiteId: b } });
      expect([(await excepciones(m, a)).length, (await excepciones(m, ajeno)).length]).toEqual([0, 0]);
      // Queda un solo agregable: ya no hay nada que elegir.
      expect(await agregarACuenta(placa, undefined, ctxDe(m))).toMatchObject({ resultado: 'agregada', fila: { tramiteId: a } });
    });
  });

  it('los documentos que el trámite ya tenía sin dueño pasan al proveedor de la compañía', async () => {
    await conMundo(async (m) => {
      const cia = await apagada(m);
      const [t, otro] = [await tramite(m, { cia }), await tramite(m, { cia })];
      const [doc, docOtro] = [await documento(m, t), await documento(m, otro)];
      await agregarACuenta(await placaDe(m, t), undefined, ctxDe(m));
      const dueno = async (id: string) => (await m.tx`SELECT proveedor_logistica_id AS p FROM flito_logistica_documentos WHERE id = ${id}`)[0]!.p;
      expect([await dueno(doc), await dueno(docOtro)]).toEqual([m.A, null]);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 B2 — `avisoLiquidado`, al agregar y al quitar', () => {
  const NUEVA = new Date('2026-12-01T00:00:00Z');
  /** Una liquidación sellada. `logistica`: lo que cobró (`null` = no se gestionaba). Con `detalle`, el sello de hoy; sin él, uno viejo. */
  const liquidar = async (
    m: MundoRecogida, t: string, o: { logistica: number | null; estado?: 'liquidado' | 'facturado'; detalle?: boolean },
  ) => {
    const estado = o.estado ?? 'liquidado';
    const detalle = JSON.stringify(o.detalle ? { logistica: { valor: o.logistica, origen: 'Tarifa', bloquea: false, viajes: [], traslados: [] } } : {});
    await m.tx`INSERT INTO flito_liquidaciones (tramite_id, estado, base_gmf, valor_gmf, total, valor_logistica, detalle, facturado_en)
      VALUES (${t}, ${estado}, 1000, 4, 1004, ${o.logistica}, ${detalle}::text::jsonb, ${estado === 'facturado' ? NUEVA.toISOString() : null})`;
  };
  const liquidacion = async (m: MundoRecogida, t: string) => (await m.tx`SELECT estado, total FROM flito_liquidaciones WHERE tramite_id = ${t}`).map((f) => ({ ...f }));
  /** Agrega y quita; devuelve si cada respuesta trajo el aviso. `[]` = la clave ni siquiera viaja. */
  async function avisos(m: MundoRecogida, t: string) {
    const agregar = await agregarACuenta(await placaDe(m, t), undefined, ctxDe(m));
    expect(agregar.resultado).toBe('agregada');
    const repetido = await agregarACuenta(await placaDe(m, t), undefined, ctxDe(m));
    expect([repetido.resultado, 'avisoLiquidado' in repetido]).toEqual(['ya_entra', false]);
    const quitar = await quitarDeCuenta(t, ctxDe(m));
    return [agregar, quitar].map((r) => ('avisoLiquidado' in r ? r.avisoLiquidado : 'sin aviso'));
  }

  it.each([
    ['sin logística (valor nulo)', null, [true, 'sin aviso']],
    ['con la logística en cero', 0, [true, 'sin aviso']],
    ['con la logística cobrada', 25000, ['sin aviso', true]],
  ] as const)('apagada y liquidada %s: [al agregar, al quitar]; no bloquea ni toca la liquidación', async (_caso, logistica, esperado) => {
    await conMundo(async (m) => {
      for (const estado of ['liquidado', 'facturado'] as const) {
        for (const detalle of [true, false]) {
          const t = await tramite(m, { cia: await apagada(m) });
          await liquidar(m, t, { logistica, estado, detalle });
          expect([estado, detalle, await avisos(m, t)]).toEqual([estado, detalle, [...esperado]]);
          expect(await liquidacion(m, t)).toEqual([{ estado, total: '1004.00' }]);
        }
      }
    });
  });

  it('compañía prendida (aprobado antes de habilitar) y liquidada: no avisa', async () => {
    await conMundo(async (m) => {
      const cia = await compania(m.tx, m.A, { habilitadaEn: NUEVA });
      for (const logistica of [null, 25000]) {
        const t = await tramite(m, { cia, aprobado: new Date('2026-11-20T15:00:00Z') });
        await liquidar(m, t, { logistica });
        expect(await avisos(m, t)).toEqual(['sin aviso', 'sin aviso']);
      }
    });
  });

  it('compañía apagada sin liquidar, o con la liquidación reversada: no avisa', async () => {
    await conMundo(async (m) => {
      const cia = await apagada(m);
      const [sinLiquidar, reversada] = [await tramite(m, { cia }), await tramite(m, { cia })];
      await liquidar(m, reversada, { logistica: null });
      await reversar(reversada, 'Reverso de prueba', m.operador);
      for (const t of [sinLiquidar, reversada]) expect(await avisos(m, t)).toEqual(['sin aviso', 'sin aviso']);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 B2 — quitarDeCuenta y la guarda de `revocar`', () => {
  async function agregado(m: MundoRecogida, cia?: number): Promise<string> {
    const t = await tramite(m, { cia: cia ?? await apagada(m) });
    await agregarACuenta(await placaDe(m, t), undefined, ctxDe(m));
    return t;
  }

  it('vuelve a la regla de su compañía, sale de «Hoy», conserva el histórico y se puede volver a agregar', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const t = await agregado(m);
      await documento(m, t, { proveedor: m.A }); // en `generado` y sin OT no estorba
      const { fila } = await quitarDeCuenta(t, ctxDe(m));
      expect(fila).toMatchObject({ tramiteId: t, enCuenta: { entra: false, motivo: 'logistica_apagada' } });
      expect(await enHoy(t)).toBe(false);
      expect(await excepciones(m, t)).toMatchObject([{ revocada: true, revocado_por_id: m.operador, revocado_motivo: 'Quitada desde el muro de la cuenta (Logística)' }]);
      const auditoria = JSON.stringify(await m.tx`SELECT detail FROM audit_logs WHERE resource_id = ${t}`);
      expect(auditoria).toContain('Revocado');
      expect(auditoria).not.toContain(await placaDe(m, t));

      expect(await rechazo(quitarDeCuenta(t, ctxDe(m)))).toMatchObject({ status: 404, codigo: 'NO_AGREGADA' }); // el segundo clic
      expect((await agregarACuenta(await placaDe(m, t), undefined, ctxDe(m))).resultado).toBe('agregada');
      expect((await excepciones(m, t)).map((e) => e.revocada)).toEqual([true, false]);
    });
  });

  it('también quita lo desbloqueado en Trámites; lo que entra por la regla, o no existe, es NO_AGREGADA', async () => {
    await conMundo(async (m) => {
      const t = await tramite(m, { cia: await apagada(m) });
      await desbloquear(t, 'logistica', 'Encargo puntual del cliente', ctxDe(m));
      expect((await quitarDeCuenta(t, ctxDe(m))).fila.enCuenta.entra).toBe(false);

      // Agregado, y después la compañía enciende la logística: ya entra por la regla.
      const cia = await apagada(m);
      const encendido = await agregado(m, cia);
      await m.tx`UPDATE clients SET logistica_autogestionable = false WHERE id = ${cia}`;
      for (const id of [encendido, await tramite(m), '15055000-0000-4000-8000-000000000000']) {
        expect(await rechazo(quitarDeCuenta(id, ctxDe(m)))).toMatchObject({ status: 404, codigo: 'NO_AGREGADA' });
      }
      expect((await excepciones(m, encendido))[0]).toMatchObject({ revocada: false });
    });
  });

  it('EN_RECOGIDA: con el documento esperado o recogido en una OT abierta, o fuera de `generado`; en Trámites, 409', async () => {
    await conMundo(async (m) => {
      await parametros(m);
      const bloqueado = async (t: string) => {
        expect(await rechazo(quitarDeCuenta(t, ctxDe(m)))).toMatchObject({ status: 409, codigo: 'EN_RECOGIDA' });
        const e = await rechazo(revocar(t, 'logistica', 'Ya no hace falta', ctxDe(m)));
        expect(e).toBeInstanceOf(ExcepcionError);
        expect(e.status).toBe(409);
        expect(await excepciones(m, t)).toMatchObject([{ revocada: false }]);
      };
      const enOt = await agregado(m);
      const ot = await mandarARecoger(m, [enOt]);
      const estadoDoc = async () => (await m.tx`SELECT estado FROM flito_logistica_documentos WHERE id = ${ot.documento(enOt)}`)[0]!.estado;
      expect(await estadoDoc()).toBe('generado'); // aún `generado`: lo que bloquea es la OT
      await bloqueado(enOt);
      await marcarItem(ot.item(enOt), { resultado: 'recogido' }, ctxMensajero(m, m.mensajeroA, m.A), null);
      await bloqueado(enOt);

      const entregado = await agregado(m);
      await documento(m, entregado, { estado: 'entregado', proveedor: m.A });
      await bloqueado(entregado);
      // ADR-0065 (R22): con los documentos en recogida y, además, un viaje adicional, manda `EN_RECOGIDA`.
      await m.tx`INSERT INTO flito_tramite_viajes_logistica (tramite_id, numero, modo, valor, motivo) VALUES (${entregado}, 2, 'manual', 1000, 'devolucion')`;
      await bloqueado(entregado);
    });
  });
});

describe.skipIf(!HAY_BASE)('Épica #15055 B3 PR2 — muro viajesAdicionales y viajeBloqueado (R38–R39)', () => {
  const buscarConViajes = (o: Partial<CriteriosMuro> = {}) =>
    muroCuenta({ filtro: 'todos', ventanaDias: 30, pagina: 1, ...o }, { ahora: AHORA, puedeVerViajes: true });

  it('R38: cantidad, total y último; null sin permiso o si FLITO no gestiona', async () => {
    await conMundo(async (m) => {
      const [c] = await m.tx`
        SELECT id, nombre FROM flito_logistica_motivos_llegada
        WHERE usa_en_viaje_adicional = true AND activo = true AND clave IS NULL ORDER BY orden LIMIT 1`;
      const t = await tramite(m, { aprobado: dia('2099-06-25') });
      await m.tx`INSERT INTO flito_tramite_viajes_logistica
        (tramite_id, numero, modo, valor, motivo_id, gestor, proveedor_logistica_id, transportadora, registrado_en)
        VALUES
          (${t}, 2, 'manual', 10000, ${c!.id}, 'proveedor', ${m.A}, null, ${dia('2099-06-20').toISOString()}),
          (${t}, 3, 'manual', 25000, ${c!.id}, 'tercero', null, 'Envíos R38', ${dia('2099-06-22').toISOString()})`;

      const conPermiso = await buscarConViajes();
      const fila = conPermiso.filas.find((f) => f.tramiteId === t)!;
      expect(fila.viajesAdicionales).toMatchObject({
        cantidad: 2, total: 35000,
        ultimo: {
          valor: 25000, motivoNombre: c!.nombre, gestor: 'tercero',
          transportadora: 'Envíos R38', proveedorNombre: null,
        },
      });

      const sinPermiso = await muroCuenta(
        { filtro: 'todos', ventanaDias: 30, pagina: 1 },
        { ahora: AHORA, puedeVerViajes: false },
      );
      expect(sinPermiso.filas.find((f) => f.tramiteId === t)!.viajesAdicionales).toBeNull();

      const off = await apagada(m);
      const autogestionado = await tramite(m, { cia: off, aprobado: dia('2099-06-24') });
      await m.tx`INSERT INTO flito_tramite_viajes_logistica
        (tramite_id, numero, modo, valor, motivo_id, gestor, proveedor_logistica_id, registrado_en)
        VALUES (${autogestionado}, 2, 'manual', 5000, ${c!.id}, 'proveedor', ${m.A}, ${dia('2099-06-23').toISOString()})`;
      const noGestiona = await buscarConViajes();
      expect(noGestiona.filas.find((f) => f.tramiteId === autogestionado)!.viajesAdicionales).toBeNull();
    });
  });

  it('R39: viajeBloqueado no_entra / liquidado / facturado / null', async () => {
    await conMundo(async (m) => {
      const entra = await tramite(m, { aprobado: dia('2099-06-25') });
      const noEntra = await tramite(m, { cia: await apagada(m), aprobado: dia('2099-06-24') });
      const liquidado = await tramite(m, { aprobado: dia('2099-06-23') });
      const facturado = await tramite(m, { aprobado: dia('2099-06-22') });
      await m.tx`INSERT INTO flito_liquidaciones (tramite_id, estado, base_gmf, valor_gmf, total, valor_logistica, detalle)
        VALUES (${liquidado}, 'liquidado', 1000, 4, 1004, 0, '{}'::jsonb)`;
      await m.tx`INSERT INTO flito_liquidaciones (tramite_id, estado, base_gmf, valor_gmf, total, valor_logistica, detalle, facturado_en)
        VALUES (${facturado}, 'facturado', 1000, 4, 1004, 0, '{}'::jsonb, ${AHORA.toISOString()})`;

      const r = await buscarConViajes();
      const bloqueo = (id: string) => r.filas.find((f) => f.tramiteId === id)!.viajeBloqueado;
      expect(bloqueo(entra)).toBeNull();
      expect(bloqueo(noEntra)).toBe('no_entra');
      expect(bloqueo(liquidado)).toBe('liquidado');
      expect(bloqueo(facturado)).toBe('facturado');
    });
  });
});
