// Épica #15021, bloque 5 (delta §6.3) — `claseDeHito(evento, tramo)`: la función PURA que lleva cada evento de la
// bitácora a la clase del hito de la línea de tiempo. Un caso por fila de la tabla del §6.3, más los que caen en `otro`
// (los eventos de N2 sin fila: `anulacion`, `devolucion`…; `destino_registrado` y `salida` de un tramo que no es de su fila).
// Sin BD ni Redis: los mocks solo evitan que cargar el módulo abra conexiones.
import { describe, it, expect, vi } from 'vitest';
import { CLASES_HITO_LINEA, type EventoDocumentoLogisticaTipo } from '@operaciones/shared-types';

vi.mock('../../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { claseDeHito } = await import('../../../src/modules/flito-logistica/flito-logistica.linea-tiempo.js');

const ev = (tipo: EventoDocumentoLogisticaTipo | null) => ({ tipo });
const tramo = (eventoOrigen: string) => ({ eventoOrigen });

describe('Épica #15021, bloque 5 — claseDeHito: una fila por caso de la tabla del §6.3', () => {
  it.each([
    // [fila de la tabla, evento (tipo efectivo), tramo, clase]
    ['enviado_a_ot → envio_ot', 'enviado_a_ot', null, 'envio_ot'],
    ['devuelto_de_ot → devuelto_de_ot', 'devuelto_de_ot', null, 'devuelto_de_ot'],
    ['exclusion_creada → exclusion', 'exclusion_creada', null, 'exclusion'],
    ['exclusion_revertida → exclusion_revertida', 'exclusion_revertida', null, 'exclusion_revertida'],
    ['«No estaba» (B2a, no_estaba_en_ot) → no_estaba', 'no_estaba_en_ot', null, 'no_estaba'],
    ['recogida con OT (B2a) → recogida', 'recogida', null, 'recogida'],
    ['destino_registrado de un tramo cierre_ot → lote', 'destino_registrado', tramo('cierre_ot'), 'lote'],
    ['salida de un tramo recepcion_correo → tramo', 'salida', tramo('recepcion_correo'), 'tramo'],
    ['salida de un tramo salida_externa → tramo', 'salida', tramo('salida_externa'), 'tramo'],
    ['llegada (N2) → recepcion', 'llegada', tramo('manual'), 'recepcion'],
    ['llegada sin tramo leído → recepcion', 'llegada', null, 'recepcion'],
    ['entrega → entrega', 'entrega', tramo('entrega_programada'), 'entrega'],
  ] as const)('%s', (_fila, tipo, t, clase) => {
    expect(claseDeHito(ev(tipo), t)).toBe(clase);
  });

  it.each([
    // «Cualquier otro → otro»: sin inventar clase.
    ['destino_registrado de un tramo manual', 'destino_registrado', tramo('manual')],
    ['destino_registrado sin tramo', 'destino_registrado', null],
    ['salida de un tramo manual (el despacho de siempre)', 'salida', tramo('manual')],
    ['salida de un tramo entrega_programada', 'salida', tramo('entrega_programada')],
    ['salida sin tramo', 'salida', null],
    ['anulacion (la «entrega anulada» de N2 es este evento: no tiene fila)', 'anulacion', tramo('entrega_programada')],
    ['devolucion', 'devolucion', tramo('manual')],
    ['acta_organismo', 'acta_organismo', null],
    ['acta_cliente', 'acta_cliente', null],
    ['acta_flit', 'acta_flit', null],
    ['novedad', 'novedad', null],
    ['reversa', 'reversa', null],
    ['tramite_resuelto', 'tramite_resuelto', null],
    ['cobro_trasladado', 'cobro_trasladado', null],
    ['evento sin tipo efectivo (en_flit viejo)', null, null],
  ] as const)('%s → otro', (_caso, tipo, t) => {
    expect(claseDeHito(ev(tipo), t)).toBe('otro');
  });

  it('toda clase que produce es del contrato (`CLASES_HITO_LINEA`); las sintéticas no salen de un evento', () => {
    const producidas = new Set<string>();
    const tipos: Array<EventoDocumentoLogisticaTipo | null> = [
      'enviado_a_ot', 'devuelto_de_ot', 'exclusion_creada', 'exclusion_revertida', 'no_estaba_en_ot', 'recogida',
      'destino_registrado', 'salida', 'llegada', 'entrega', 'anulacion', 'devolucion', 'cierre_historico', 'cierre_historico_revertido', null,
    ];
    for (const tipo of tipos) {
      for (const t of [null, tramo('cierre_ot'), tramo('recepcion_correo'), tramo('salida_externa'), tramo('manual')]) {
        producidas.add(claseDeHito(ev(tipo), t));
      }
    }
    for (const c of producidas) expect(CLASES_HITO_LINEA).toContain(c);
    // `entrada`, los cierres y los pasos por la cuenta son hitos sintéticos del trámite (`lineaTiempoTramite`), nunca de un evento.
    expect([...producidas].filter((c) => ['entrada', 'cierre_historico', 'cierre_historico_revertido', 'agregado_a_cuenta', 'quitado_de_cuenta'].includes(c))).toEqual([]);
    // `no_llego`: N2 lo guarda como marca de la línea del tramo, no como evento (ver HANDOFF): ninguna fila lo produce.
    expect(producidas.has('no_llego')).toBe(false);
  });
});
