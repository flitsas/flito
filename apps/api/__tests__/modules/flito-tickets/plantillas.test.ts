// Épica #15202, PR 3 (RN-TCK-44 a 46, §9.4) — qué dice cada correo, el latido y la variable de dominios.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as P from '../../../src/modules/flito-tickets/flito-tickets.plantillas.js';

const h = vi.hoisted(() => ({ avisar: vi.fn(), drenar: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.avisos.js', () => ({ avisarTicketsNuevos: h.avisar }));
vi.mock('../../../src/modules/flito-tickets/flito-tickets.correos.js', () => ({ drenarCorreos: h.drenar }));

const TITULO = 'Entre a https://engano.test/clave <img src=x onerror=alert(1)>';
const base = { numero: 100042, sistema: 'FLIT 2.0', titulo: TITULO };
const asignado = { ...base, prioridad: 'Alta', acceso: { tipo: 'enlace' as const, url: 'https://flito.test/soporte/asignado#TOKEN' } };
const TODOS = {
  creado: P.correoCreado(base),
  avance: P.correoAvance({ ...base, mensaje: 'Va <b>bien</b>\nMañana sigue' }),
  resuelto: P.correoResuelto({ ...base, mensaje: 'Listo & probado' }),
  asignado: P.correoAsignado(asignado),
  renovado: P.correoAsignado(asignado, true),
  cambio: P.correoCambio({ ...asignado, cambio: 'La prioridad del ticket 100042 cambió a «Alta».' }),
};

describe('plantillas', () => {
  it('el asunto lleva número y sistema, nunca el título', () => {
    expect(Object.fromEntries(Object.entries(TODOS).map(([k, c]) => [k, c.asunto]))).toEqual({
      creado: 'Recibimos su ticket 100042 · FLIT 2.0', avance: 'Avance de su ticket 100042 · FLIT 2.0', resuelto: 'Resolvimos su ticket 100042 · FLIT 2.0',
      asignado: 'Te asignaron el ticket 100042 · FLIT 2.0', renovado: 'Tu enlace nuevo para el ticket 100042 · FLIT 2.0', cambio: 'Cambió el ticket 100042 · FLIT 2.0',
    });
  });
  it('«Creado» no trae nada de lo que escribió quien reporta, aunque se lo pasen', () => {
    expect(JSON.stringify(TODOS.creado)).not.toMatch(/engano|https?:/);
    expect(TODOS.creado.text).toContain('100042');
  });
  it('todo lo escrito por personas sale escapado, y los saltos de línea se ven', () => {
    for (const [k, c] of Object.entries(TODOS)) {
      expect(c.html, k).not.toMatch(/<img|<b>/);
      if (k !== 'creado') expect(c.html, k).toContain('&lt;img src=x onerror=alert(1)&gt;');
    }
    expect(TODOS.avance.html).toContain('Va &lt;b&gt;bien&lt;/b&gt;<br>Mañana sigue');
    expect(TODOS.resuelto.html).toContain('Listo &amp; probado');
  });
  it('el enlace va solo a quien lo necesita; con cuenta, a la consola; sin nada que hacer, ninguno', () => {
    for (const c of [TODOS.asignado, TODOS.renovado, TODOS.cambio]) {
      expect(c.html).toContain('href="https://flito.test/soporte/asignado#TOKEN"');
      expect(c.text).toContain('no debes reenviarlo');
    }
    const consola = P.correoAsignado({ ...asignado, acceso: { tipo: 'consola', url: 'https://flito.test/flito/soporte/tickets/100042' } });
    expect(consola.text).toContain('Ver el ticket en FLITO: https://flito.test/flito/soporte/tickets/100042');
    expect(consola.text).not.toContain('30 días');
    expect(P.correoCambio({ ...asignado, titulo: null, acceso: null, cambio: 'El ticket 100042 pasó a «Resuelto».' }).html).not.toContain('<a ');
  });
});

describe('latido', async () => {
  const { latidoTickets } = await import('../../../src/modules/flito-tickets/flito-tickets.cron.js');
  beforeEach(() => { h.avisar.mockReset().mockResolvedValue(0); h.drenar.mockReset().mockResolvedValue(null); });

  it('si falla una parte, la otra corre', async () => {
    h.avisar.mockRejectedValue(new Error('base caída'));
    await latidoTickets();
    expect(h.drenar).toHaveBeenCalledTimes(1);
    h.drenar.mockRejectedValue(new Error('base caída'));
    await expect(latidoTickets()).resolves.toBeUndefined();
  });
  it('no se encima consigo mismo', async () => {
    let terminar!: () => void;
    h.drenar.mockReturnValueOnce(new Promise((r) => { terminar = () => r(null); }));
    const lento = latidoTickets();
    await latidoTickets();
    expect(h.avisar).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => { expect(h.drenar).toHaveBeenCalledTimes(1); });
    terminar();
    await lento;
    await latidoTickets();
    expect(h.avisar).toHaveBeenCalledTimes(2);
  });
});

describe('variables', () => {
  const leer = async (dominios?: string, cron?: string) => {
    vi.resetModules();
    vi.stubEnv('TICKETS_CORREO_DOMINIOS_PRUEBA', dominios);
    vi.stubEnv('TICKETS_CRON', cron);
    const { env } = await import('../../../src/config/env.js');
    return [env.TICKETS_CORREO_DOMINIOS_PRUEBA, env.TICKETS_CRON];
  };
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

  it('sin valor: a nadie y apagado. `*` abre solo si es lo único', async () => {
    expect(await leer()).toEqual([[], false]);
    expect(await leer('', 'false')).toEqual([[], false]);
    expect(await leer(' , ')).toEqual([[], false]);
    expect(await leer('*', 'true')).toEqual(['*', true]);
    expect(await leer(' @Flit.co, taller.test ,*', '1')).toEqual([['flit.co', 'taller.test'], true]);
  });
});

it('campana: un aviso de ticket sale con su número y su cantidad, y nada más', async () => {
  const { avisoADto } = await import('../../../src/modules/flito-avisos/flito-avisos.service.js');
  const creadoEn = new Date('2026-12-30T10:00:00Z');
  const fila = {
    id: 'a', tipo: 'ticket_asignado', concepto: null, motivo: null, creadoEn, vistoEn: null, idFlit: null, placa: null, refTipo: 'ticket', refId: 't',
    cantidad: null, organismoNombre: null, companiaNombre: null, numero: 100042,
  };
  expect(avisoADto(fila as never)).toMatchObject({ tipo: 'ticket_asignado', refTipo: 'ticket', refId: 't', numero: 100042, cantidad: null, placa: null });
  expect(avisoADto({ ...fila, tipo: 'tickets_nuevos', refTipo: null, refId: null, numero: null, cantidad: 4 } as never))
    .toMatchObject({ tipo: 'tickets_nuevos', refTipo: null, refId: null, numero: null, cantidad: 4 });
});
