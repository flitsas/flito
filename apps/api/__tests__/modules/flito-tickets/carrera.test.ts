// Épica #15202 — las carreras que una sola conexión no puede provocar (`flito-tickets.pg.test.ts` corre en una transacción) y que el CI,
// sin PostgreSQL, no vería: otra petición guardó entre la lectura y la escritura de esta. Lo que hace la base se simula; lo que se
// comprueba es la condición que se le envía y qué se responde.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { CrearTicketConsolaBody } from '@operaciones/shared-types';
import { chain } from '../../helpers/db.js';

const tx = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn(), insert: vi.fn(), delete: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({
  db: { ...tx, transaction: (cb: (t: typeof tx) => unknown) => cb(tx) }, getPoolStats: vi.fn(),
}));
vi.mock('../../../src/shared/permisos-efectivos.js', async (o) => ({ ...await o<object>(), usuariosConFuncion: async () => [] }));
const { clasificarTicket, resolverTicket } = await import('../../../src/modules/flito-tickets/flito-tickets.gestion.js');
const { crearDesdeConsola } = await import('../../../src/modules/flito-tickets/flito-tickets.service.js');
const { registrarModulos, seguirFusion } = await import('../../../src/modules/flito-tickets/flito-tickets.modulos.js');

/** Una consulta que resuelve a `filas` y anota lo que recibió cada método. */
function espia(filas: unknown[]) {
  const c = chain(filas) as unknown as Record<string, (...a: unknown[]) => unknown>;
  const recibido: Record<string, unknown> = {};
  for (const m of ['where', 'values', 'for', 'onConflictDoNothing']) c[m] = (a) => { recibido[m] = a; return c; };
  return { c, recibido, where: () => new PgDialect().sqlToQuery(recibido.where as SQL) };
}
const lecturas = (...filas: unknown[][]) => filas.map((f) => {
  const e = espia(f);
  tx.select.mockReturnValueOnce(e.c);
  return e;
});

beforeEach(() => { for (const f of Object.values(tx)) f.mockReset(); });

describe('dos personas a la vez', () => {
  it('el UPDATE filtra por id Y versión; sin filas es 409 con lo que quedó guardado, y no escribe bitácora', async () => {
    const leido = { id: 't', numero: 100001, estado: 'en_gestion', motivoEspera: null, asignableId: null, version: 3, ciclo: 1 };
    lecturas([leido], [{ ...leido, estado: 'resuelto', version: 4 }]);
    const update = espia([]);
    tx.update.mockReturnValue(update.c);
    await expect(resolverTicket('t', { version: 3, mensajePublico: 'Listo' }, 1))
      .rejects.toMatchObject({ codigo: 'ticket_cambio', estado: 'resuelto', version: 4 });
    expect(update.where()).toMatchObject({ sql: '("flito_tickets"."id" = $1 and "flito_tickets"."version" = $2)', params: ['t', 3] });
    expect(tx.update).toHaveBeenCalledTimes(1);
    expect(tx.insert).not.toHaveBeenCalled();
  });
});

describe('dos creaciones simultáneas con la misma clave', () => {
  const CUERPO: CrearTicketConsolaBody = {
    claveIdempotencia: 'clave-0001', sistemaId: 's', titulo: 'No abre el SOAT', detalle: 'Sale un error al abrir la pantalla.',
    reportante: { nombre: 'Persona Cliente', correo: 'persona@cliente.co' },
  };
  /** La lectura previa no encuentra nada y el INSERT choca: ganó la otra petición, que dejó esa `huella`. */
  function perder(huella: (propia: string) => string) {
    const insert = espia([]);
    tx.insert.mockReturnValue(insert.c);
    // origen · lectura previa · sistema · prioridad · regla de área
    const [, previa] = lecturas([{ id: 'origen' }], [], [{ id: 's' }], [{ codigo: 'media' }], []);
    const ganadora = espia([]);
    tx.select.mockImplementationOnce(() => {
      const propia = (insert.recibido.values as { huellaSolicitud: string }).huellaSolicitud;
      const c = espia([{ id: 'ganador', numero: 100007, estado: 'nuevo', creadoEn: new Date('2026-12-30T10:00:00Z'), huella: huella(propia) }]);
      ganadora.where = c.where;
      return c.c;
    });
    return { insert, previa: previa!, ganadora };
  }

  it('con el mismo contenido devuelve el ticket que ganó, y no escribe bitácora', async () => {
    const { insert, previa, ganadora } = perder((propia) => propia);
    expect(await crearDesdeConsola(CUERPO, 7)).toEqual({
      id: 'ganador', numero: 100007, estado: 'nuevo', creadoEn: '2026-12-30T10:00:00.000Z', repetido: true, avisos: [],
    });
    expect(tx.insert).toHaveBeenCalledTimes(1);
    const { target } = insert.recibido.onConflictDoNothing as { target: { name: string }[] };
    expect(target.map((c) => c.name)).toEqual(['origen_id', 'clave_idempotencia']);
    expect(ganadora.where().params).toEqual(['origen', 'consola:7:clave-0001']);
    expect(ganadora.where()).toEqual(previa.where());
  });

  it('con otro contenido es 409 `clave_reutilizada`', async () => {
    perder(() => 'otra-huella');
    await expect(crearDesdeConsola(CUERPO, 7)).rejects.toMatchObject({ codigo: 'clave_reutilizada' });
    expect(tx.insert).toHaveBeenCalledTimes(1);
  });
});

describe('el módulo se fusiona antes de registrar su submódulo', () => {
  it('relee el padre con bloqueo y registra el submódulo en el destino, no bajo el alias', async () => {
    const insert = espia([]);
    tx.insert.mockReturnValue(insert.c);
    const [, , sistema, alias, destino, , , final] = lecturas(
      [{ id: 'viejo', fusionadoEnId: null }], [], // el módulo aún sin fusionar; el submódulo no existe
      [{ id: 's' }], [{ fusionadoEnId: 'nuevo' }], [{ fusionadoEnId: null }], // en la transacción ya se fusionó
      [], [{ n: 0 }], [{ id: 'sub', fusionadoEnId: null }],
    );
    expect(await registrarModulos('s', 'Cobros', 'Mora')).toMatchObject({ moduloId: 'viejo', submoduloId: 'sub' });
    // Orden de bloqueo: sistema → padre. KEY SHARE no frena a la fusión que redirige un alias.
    expect([sistema, alias, destino].map((e) => e!.recibido.for)).toEqual(['no key update', 'key share', 'key share']);
    expect([alias, destino].map((e) => e!.where().params)).toEqual([['viejo'], ['nuevo']]);
    expect(insert.recibido.values).toMatchObject({ sistemaId: 's', padreId: 'nuevo', clave: 'mora' });
    expect(final!.where().params).toEqual(['s', 'nuevo', 'mora']);
  });
});

describe('orden de bloqueo: módulo → submódulo → ticket, como la fusión', () => {
  const bloqueos = (es: ReturnType<typeof espia>[]) => es.filter((e) => e.recibido.for).map((e) => [e.recibido.for, e.where().params[0]]);

  it('crear: bloquea en serie, el módulo antes que el submódulo, y sigue la cadena de fusiones entera', async () => {
    const es = lecturas([{ fusionadoEnId: 'm2' }], [{ fusionadoEnId: 'm3' }], [{ fusionadoEnId: null }], [{ fusionadoEnId: 's2' }], [{ fusionadoEnId: null }]);
    expect(await seguirFusion(tx as never, { moduloId: 'm1', submoduloId: 's1' })).toEqual({ moduloId: 'm3', submoduloId: 's2' });
    expect(bloqueos(es)).toEqual(['m1', 'm2', 'm3', 's1', 's2'].map((id) => ['key share', id]));
  });
  it('crear sin módulo no bloquea nada', async () => {
    expect(await seguirFusion(tx as never, { moduloId: null, submoduloId: null })).toEqual({ moduloId: null, submoduloId: null });
    expect(tx.select).not.toHaveBeenCalled();
  });
  it('clasificar con módulo, submódulo y referencias: el ticket se bloquea al final', async () => {
    const t = { id: 't', estado: 'nuevo', version: 1, sistemaId: 's', moduloId: null, submoduloId: null };
    // El ticket sin bloqueo · módulo · submódulo · ticket con bloqueo, que ya cambió.
    const es = lecturas([t], [{ estado: 'aprobado' }], [{ estado: 'aprobado' }], [{ ...t, version: 2 }]);
    await expect(clasificarTicket('t', { version: 1, moduloId: 'm', submoduloId: 'sub', referencias: [] }, 1)).rejects.toMatchObject({ codigo: 'ticket_cambio' });
    expect(bloqueos(es)).toEqual([['share', 'm'], ['share', 'sub'], ['no key update', 't']]);
  });
});
