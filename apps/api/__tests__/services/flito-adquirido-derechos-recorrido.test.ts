// FLITO «adquirido» de DERECHOS — el recorrido de la cola (ADR-0055 §2, I2-I4).
//
// Lo que se mide: qué se escribe en `flito_derechos_por_verificar` según la respuesta del RUNT. El db es un
// doble mínimo que registra cada `set()`: la regla de fechas ya está en `flito-adquirido-derechos.test.ts`.
// Aquí importa lo que NO debe pasar: un silencio del RUNT no mueve `verificado_en` (I2), y la marca se
// escribe con COALESCE (I3).

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { EstadoTramiteFlito } from '@operaciones/shared-types';

const h = vi.hoisted(() => ({
  filas: [] as Array<{ id: string; fechaAprobacion: Date | null; vin: string | null }>,
  sets: [] as Array<Record<string, unknown>>,
  circuitoAbierto: false,
  consultas: [] as string[],
  respuesta: { ok: true, data: {} } as unknown,
  where: undefined as unknown,
}));

vi.mock('../../src/db/client.js', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'innerJoin']) chain[m] = () => chain;
  chain.where = (w: unknown) => { h.where = w; return chain; };
  chain.orderBy = () => Promise.resolve(h.filas);
  return {
    db: {
      select: () => chain,
      update: () => ({ set: (v: Record<string, unknown>) => { h.sets.push(v); return { where: () => Promise.resolve() }; } }),
    },
  };
});
vi.mock('../../src/services/circuitBreaker.js', () => ({ circuitoAbierto: () => h.circuitoAbierto }));
vi.mock('../../src/modules/flito-impuestos/runt-limitador.js', () => ({
  limitadorRunt: { ejecutar: (fn: () => Promise<unknown>) => fn() },
}));
vi.mock('../../src/modules/flito-soat/flito-soat-cliente-runt.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-soat/flito-soat-cliente-runt.js')>()),
  consultarRuntCrudo: async (vin: string) => { h.consultas.push(vin); return h.respuesta; },
}));

const { recorrerDerechosPorVerificar, DIAS_VENTANA_DERECHO } = await import(
  '../../src/modules/flito-adquirido-detector/flito-adquirido-derechos.recorrido.js'
);

const FIN_LEJOS = Date.now() + 60 * 60_000;
const PARAMS = { dia: '2026-12-02', intento: 1, finMs: FIN_LEJOS };
const APROBADO = new Date('2026-11-25T20:00:00.000Z');
const CONFIRMA = {
  ok: true,
  data: {
    vehiculo: { estadoAutomotor: 'ACTIVO' },
    solicitudes: [{ tipo: 'TRASPASO', estado: 'AUTORIZADA', fechaSolicitud: '2026-11-25' }],
  },
};

beforeEach(() => {
  h.filas = [{ id: 'd-1', fechaAprobacion: APROBADO, vin: 'VIN00000000000001' }];
  h.sets = [];
  h.consultas = [];
  h.circuitoAbierto = false;
  h.respuesta = CONFIRMA;
  h.where = undefined;
});

/** El WHERE del barrido tal como lo recibiría PostgreSQL (el db es un doble: aquí se lee lo que se pidió). */
function whereDelBarrido(): { texto: string; params: unknown[] } {
  const q = new PgDialect().sqlToQuery(h.where as SQL);
  return { texto: q.sql.toLowerCase(), params: q.params };
}

/** El parámetro ligado a `<columna> <op> $N` en el WHERE renderizado. */
function paramDe(w: { texto: string; params: unknown[] }, condicion: string): unknown {
  const esc = condicion.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&');
  const m = new RegExp(`${esc} \\$(\\d+)`).exec(w.texto);
  expect(m, `falta «${condicion} $N» en el WHERE`).not.toBeNull();
  return w.params[Number(m![1]) - 1];
}

describe('recorrerDerechosPorVerificar — escritura de la cola', () => {
  it('RUNT confirma → marca runt_derecho con COALESCE y avanza verificado_en', async () => {
    const r = await recorrerDerechosPorVerificar(PARAMS);

    expect(h.consultas).toEqual(['VIN00000000000001']);
    expect(r).toMatchObject({ considerados: 1, verificados: 1, pendientes: 0, cambiaron: 1 });
    const [set] = h.sets;
    expect(set).toHaveProperty('verificadoEn');
    expect(set).toHaveProperty('adquiridoEn');
    expect(set).toHaveProperty('adquiridoFuente');
    expect(set!.ultimoError).toBeNull();

    // I3 sobre el SQL renderizado, y el instante serializado por la columna: un Date crudo en el `sql`
    // revienta en postgres-js (`ERR_INVALID_ARG_TYPE`) antes de llegar a la base (regresión DEV 2026-12-03).
    const en = new PgDialect().sqlToQuery(set!.adquiridoEn as SQL);
    expect(en.sql).toMatch(/coalesce\("flito_derechos_por_verificar"\."adquirido_en"/i);
    expect(en.params.some((v) => v instanceof Date)).toBe(false);
    expect(en.params).toContain((set!.verificadoEn as Date).toISOString());
  });

  it('RUNT no confirma → responde pero no marca: verificado_en avanza, adquirido_en no', async () => {
    h.respuesta = { ok: true, data: { ...CONFIRMA.data, solicitudes: [{ tipo: 'TRASPASO', estado: 'RADICADA', fechaSolicitud: '2026-11-25' }] } };

    const r = await recorrerDerechosPorVerificar(PARAMS);

    expect(r).toMatchObject({ verificados: 1, pendientes: 0, cambiaron: 0 });
    expect(h.sets[0]).toHaveProperty('verificadoEn');
    expect(h.sets[0]).not.toHaveProperty('adquiridoEn');
  });

  it('I2: el RUNT no responde → ni verificado_en ni adquirido_en; cuenta como pendiente', async () => {
    h.respuesta = { ok: false, message: 'Tiempo de espera agotado' };

    const r = await recorrerDerechosPorVerificar(PARAMS);

    expect(r).toMatchObject({ verificados: 0, pendientes: 1, cambiaron: 0 });
    const [set] = h.sets;
    expect(set).not.toHaveProperty('verificadoEn');
    expect(set).not.toHaveProperty('adquiridoEn');
    // I4: el token es de vocabulario cerrado; el mensaje crudo de la pasarela no entra en la cola.
    expect(String(set!.ultimoError)).not.toMatch(/Tiempo de espera/);
  });

  it('una fila sin VIN no consulta al RUNT y no cuenta como pendiente (reintentar no lo arregla)', async () => {
    h.filas = [{ id: 'd-2', fechaAprobacion: APROBADO, vin: null }];

    const r = await recorrerDerechosPorVerificar(PARAMS);

    expect(h.consultas).toEqual([]);
    expect(r.pendientes).toBe(0);
    expect(h.sets[0]!.ultimoError).toBe('sin_vin');
  });

  it('con el circuito abierto no sale ninguna consulta y todo queda pendiente', async () => {
    h.circuitoAbierto = true;

    const r = await recorrerDerechosPorVerificar(PARAMS);

    expect(h.consultas).toEqual([]);
    expect(r).toMatchObject({ pendientes: 1, motivos: { circuito: 1 } });
  });

  it('con el presupuesto total ya agotado se para antes de consultar', async () => {
    const r = await recorrerDerechosPorVerificar({ ...PARAMS, finMs: Date.now() - 1 });

    expect(h.consultas).toEqual([]);
    expect(r).toMatchObject({ pendientes: 1, motivos: { presupuesto: 1 } });
  });

});

describe('recorrerDerechosPorVerificar — tope de la cola (solo lo que la regla aún puede confirmar)', () => {
  it('fuera de ventana no se consulta: exige fecha_aprobacion no nula y ≥ corte − 30 días', async () => {
    await recorrerDerechosPorVerificar(PARAMS);
    const w = whereDelBarrido();

    expect(DIAS_VENTANA_DERECHO).toBe(30);
    expect(w.texto).toContain('"flito_tramites"."fecha_aprobacion" is not null');
    // Corte del 2026-12-02 en Bogotá = 05:00Z; 30 días antes = 2026-11-02T05:00Z.
    const desde = paramDe(w, '"flito_tramites"."fecha_aprobacion" >=');
    expect(new Date(desde as string | Date).toISOString()).toBe('2026-11-02T05:00:00.000Z');
  });

  it('con recibo no se consulta: exige que no exista flito_derechos_tramite del trámite', async () => {
    await recorrerDerechosPorVerificar(PARAMS);
    const w = whereDelBarrido();

    expect(w.texto).toMatch(
      /not exists \(select 1 from "flito_derechos_tramite" where "flito_derechos_tramite"\."tramite_id" = "flito_tramites"\."id"\)/,
    );
  });

  it('trámite no aprobado no se consulta: exige estado FLITO aprobado', async () => {
    await recorrerDerechosPorVerificar(PARAMS);
    const w = whereDelBarrido();

    expect(paramDe(w, '"flito_tramites"."estado" =')).toBe(EstadoTramiteFlito.APROBADO);
  });
});

// ── Épica #14596, bloque 5 (D2/D3): avance en vivo, apagado a mitad y marcas nuevas ───────────────

/** Un avance falso que registra lo que el recorrido le suma (la escritura real es de `avance.ts`). */
function avanceFalso() {
  const sumas: Array<Record<string, number>> = [];
  return {
    sumas,
    volcados: 0,
    sumar(inc: Record<string, number>) { sumas.push(inc); },
    async volcar() { this.volcados += 1; },
  };
}

const colaDe = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: `d-${i}`, fechaAprobacion: APROBADO, vin: `VIN${String(i).padStart(14, '0')}`,
}));

describe('recorrerDerechosPorVerificar — bloque 5: avance, apagado y adquiridos', () => {
  it('cuenta como `adquiridos` solo la rama que marca (la cola ya filtra lo marcado)', async () => {
    const r = await recorrerDerechosPorVerificar(PARAMS);
    expect(r).toMatchObject({ verificados: 1, adquiridos: 1 });

    h.respuesta = { ok: true, data: { ...CONFIRMA.data, solicitudes: [] } };
    const r2 = await recorrerDerechosPorVerificar(PARAMS);
    expect(r2).toMatchObject({ verificados: 1, adquiridos: 0 });
  });

  it('apagado a mitad: termina la tanda de 20 en curso y el resto queda pendiente con motivo `apagado`', async () => {
    const filas = colaDe(25);
    const debeSeguir = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);

    const r = await recorrerDerechosPorVerificar({ ...PARAMS, opciones: { filas, debeSeguir } });

    // El interruptor se mira ANTES de cada tanda: la primera (20) corre entera; la segunda no arranca.
    expect(h.consultas).toHaveLength(20);
    expect(debeSeguir).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ considerados: 25, verificados: 20, pendientes: 5, motivos: { apagado: 5 } });
  });

  it('usa la cola ya leída (no vuelve a consultar el censo) y vuelca el avance por tanda, con el resto como sin respuesta', async () => {
    const filas = colaDe(25);
    const avance = avanceFalso();
    h.filas = []; // si el recorrido releyera el censo, no consultaría nada

    const r = await recorrerDerechosPorVerificar({
      ...PARAMS, opciones: { filas, avance: avance as never, debeSeguir: async () => true },
    });

    expect(h.consultas).toHaveLength(25);
    expect(r.adquiridos).toBe(25);
    expect(avance.sumas).toEqual([
      { verificados: 20, adquiridos: 20, fallidos: 0 },
      { verificados: 5, adquiridos: 5, fallidos: 0 },
    ]);
    expect(avance.volcados).toBe(2);
  });
});
