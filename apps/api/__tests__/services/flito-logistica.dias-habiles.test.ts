// Épica #15021 (ADR-0062 a.2; diseño §3.4, D4 y D6) — contador de días hábiles de la recogida. Módulo puro.
// Calendario de referencia: 2026-12-07 es lunes, 2026-12-08 martes (festivo en Colombia) y 2026-12-12 sábado.
import { describe, it, expect } from 'vitest';
import {
  cuentaParaAlerta, diaEfectivo, diasDesdeEntrada, diasHabiles, esDiaHabil, esFechaCalendario, fechaBogota,
} from '../../src/modules/flito-logistica/flito-logistica.dias-habiles.js';

const NINGUNO = new Set<string>();
const INMACULADA = new Set(['2026-12-08']);

/** Referencia ingenua: recorre día a día `desde < d ≤ hasta`. */
function diasHabilesIngenuo(desde: string, hasta: string, festivos: ReadonlySet<string>): number {
  let dias = 0;
  for (let d = new Date(`${desde}T00:00:00Z`); ; ) {
    d = new Date(d.getTime() + 86_400_000);
    const f = d.toISOString().slice(0, 10);
    if (f > hasta) return dias;
    const dow = d.getUTCDay();
    if (dow >= 1 && dow <= 5 && !festivos.has(f)) dias += 1;
  }
}

describe('fechaBogota — el día en hora de Bogotá (UTC−5, sin horario de verano)', () => {
  it('las 22:00 de Bogotá siguen siendo el mismo día aunque en UTC ya sea el siguiente', () => {
    expect(fechaBogota(new Date('2026-12-12T03:00:00Z'))).toBe('2026-12-11');
    expect(fechaBogota(new Date('2026-12-12T05:00:00Z'))).toBe('2026-12-12');
  });
});

describe('esDiaHabil y diaEfectivo', () => {
  it('lunes a viernes no festivos; sábado, domingo y festivo no', () => {
    expect(esDiaHabil('2026-12-11', NINGUNO)).toBe(true);
    expect(esDiaHabil('2026-12-12', NINGUNO)).toBe(false);
    expect(esDiaHabil('2026-12-13', NINGUNO)).toBe(false);
    expect(esDiaHabil('2026-12-08', INMACULADA)).toBe(false);
    expect(esDiaHabil('no-es-fecha', NINGUNO)).toBe(false);
  });

  it('un sábado entra el lunes; un lunes festivo seguido de otro festivo, el miércoles', () => {
    expect(diaEfectivo('2026-12-12', NINGUNO)).toBe('2026-12-14');
    expect(diaEfectivo('2026-12-07', new Set(['2026-12-07', '2026-12-08']))).toBe('2026-12-09');
    expect(diaEfectivo('2026-12-09', NINGUNO)).toBe('2026-12-09');
  });
});

describe('diasHabiles — días hábiles d con desde < d ≤ hasta', () => {
  it('lunes → lunes siguiente = 5; con el festivo del martes = 4; el mismo día o al revés = 0', () => {
    expect(diasHabiles('2026-12-07', '2026-12-14', NINGUNO)).toBe(5);
    expect(diasHabiles('2026-12-07', '2026-12-14', INMACULADA)).toBe(4);
    expect(diasHabiles('2026-12-07', '2026-12-07', NINGUNO)).toBe(0);
    expect(diasHabiles('2026-12-14', '2026-12-07', NINGUNO)).toBe(0);
  });

  it('coincide con el recorrido día a día en rangos largos y con festivos fuera de rango o en fin de semana', () => {
    const festivos = new Set(['2026-01-01', '2026-01-12', '2026-03-23', '2026-04-02', '2026-04-03', '2026-12-08', '2026-12-25', '2026-12-26']);
    for (const desde of ['2025-12-31', '2026-01-03', '2026-04-01', '2026-11-30']) {
      for (const span of [1, 2, 6, 7, 8, 13, 30, 61, 200]) {
        const hasta = new Date(Date.parse(`${desde}T00:00:00Z`) + span * 86_400_000).toISOString().slice(0, 10);
        expect(diasHabiles(desde, hasta, festivos), `${desde} → ${hasta}`).toBe(diasHabilesIngenuo(desde, hasta, festivos));
      }
    }
  });
});

describe('diasDesdeEntrada — el día de la entrada vale 0 y cuenta desde el día efectivo', () => {
  it('entra el viernes por la tarde (Bogotá): el lunes lleva 1', () => {
    expect(diasDesdeEntrada(new Date('2026-12-11T20:00:00Z'), '2026-12-11', NINGUNO)).toBe(0);
    expect(diasDesdeEntrada(new Date('2026-12-11T20:00:00Z'), '2026-12-14', NINGUNO)).toBe(1);
  });

  it('entra el sábado: el lunes lleva 0 (su día efectivo) y el martes 1', () => {
    expect(diasDesdeEntrada(new Date('2026-12-12T15:00:00Z'), '2026-12-14', NINGUNO)).toBe(0);
    expect(diasDesdeEntrada(new Date('2026-12-12T15:00:00Z'), '2026-12-15', NINGUNO)).toBe(1);
  });

  it('entra el lunes: el jueves lleva 3, y 2 si el martes es festivo (marcarlo corrige el contador)', () => {
    const lunes = new Date('2026-12-07T15:00:00Z');
    expect(diasDesdeEntrada(lunes, '2026-12-10', NINGUNO)).toBe(3);
    expect(diasDesdeEntrada(lunes, '2026-12-10', INMACULADA)).toBe(2);
  });
});

describe('[D6] cuentaParaAlerta', () => {
  it('por correo y lo que gestiona el cliente no alertan; lo bloqueado, lo por enviar y lo que está en una OT sí', () => {
    expect(cuentaParaAlerta('por_correo')).toBe(false);
    expect(cuentaParaAlerta('in_house')).toBe(false);
    expect(cuentaParaAlerta('bloqueado')).toBe(true);
    expect(cuentaParaAlerta('por_enviar')).toBe(true);
    expect(cuentaParaAlerta('en_ot')).toBe(true);
  });
});

describe('esFechaCalendario', () => {
  it('rechaza fechas que no existen y formatos sin ceros', () => {
    expect(esFechaCalendario('2026-02-28')).toBe(true);
    expect(esFechaCalendario('2026-02-30')).toBe(false);
    expect(esFechaCalendario('2026-2-3')).toBe(false);
  });
});
