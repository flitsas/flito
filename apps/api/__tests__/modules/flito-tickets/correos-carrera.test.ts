// Épica #15202, PR 3 (RN-TCK-39 a 60) — lo que pasa cuando dos cosas ocurren a la vez: cola, enlace, renovación y avisos, sobre la base en
// memoria, que respeta los bloqueos. El CI no tiene PostgreSQL: quien quite un bloqueo o una condición lo ve aquí. El correo es simulado.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { dbEnMemoria } from '../../helpers/db-en-memoria.js';
import { ANA, BETO, DIA, escena } from '../../helpers/tickets-escena.js';
import { env } from '../../../src/config/env.js';
import * as t from '../../../src/db/schema.js';

vi.mock('../../../src/db/client.js', async () => {
  const mundo = (await import('../../helpers/db-en-memoria.js')).dbEnMemoria();
  return { mundo, db: mundo.db, getPoolStats: vi.fn() };
});
const h = vi.hoisted(() => ({ enviar: vi.fn(), equipo: [] as number[] }));
vi.mock('../../../src/services/email.js', async (o) => ({ ...await o<object>(), sendEmail: h.enviar, isSmtpConfigured: () => true }));
vi.mock('../../../src/shared/permisos-efectivos.js', async (o) => ({ ...await o<object>(), usuariosConFuncion: async () => h.equipo }));
vi.mock('../../../src/services/storage.js', async (o) => ({
  ...await o<object>(), uploadEntityDocument: vi.fn(async () => `flito-tickets/${Math.random()}`), removeEntityDocument: vi.fn(async () => undefined),
}));

const { db, mundo } = await import('../../../src/db/client.js') as unknown as { db: typeof import('../../../src/db/client.js').db; mundo: ReturnType<typeof dbEnMemoria> };
const Q = await import('../../../src/modules/flito-tickets/flito-tickets.correos.js');
const E = await import('../../../src/modules/flito-tickets/flito-tickets.asignado.js');
const G = await import('../../../src/modules/flito-tickets/flito-tickets.gestion.js');
const V = await import('../../../src/modules/flito-tickets/flito-tickets.avisos.js');
const { revocarEnlaceDelTicket, revocarEnlacesDe } = await import('../../../src/modules/flito-tickets/flito-tickets.enlaces.js');
const { editarAsignable, vincularAsignable } = await import('../../../src/modules/flito-tickets/flito-tickets.directorio.js');
const { crearDesdeConsola } = await import('../../../src/modules/flito-tickets/flito-tickets.service.js');
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

let e: ReturnType<typeof escena>;
const cola = () => mundo.filas(t.flitoTicketCorreos);
const enviados = () => h.enviar.mock.calls.map((c) => c[0] as { to: string; text: string });
const tokenDe = (x: { text: string } | undefined) => /#([\w-]{43})/.exec(x!.text)![1]!;
const enlace = (id: string) => mundo.filas(t.flitoTicketEnlaces).find((f) => f.id === id)!;
/** Un correo «asignado» en la cola de ese ticket. */
const pendiente = (x: { id: string; enlaceId: string | null }, asignableId: string, plantilla = 'asignado') =>
  e.correo(x.id, { plantilla, destinatario: 'asignado', asignableId, enlaceId: x.enlaceId });
const yaToca = () => { for (const c of cola()) c.proximoIntentoEn = new Date(Date.now() - 1000); };
const codigo = (p: Promise<unknown>) => p.then(() => 'bien', (x: { codigo?: string; message: string }) => x.codigo ?? x.message);
const pdf = (texto: string) => ({ buffer: Buffer.from(`%PDF-1.4\n${texto}`), mimetype: 'application/pdf', originalname: `${texto}.pdf` }) as Express.Multer.File;
/** Hace `cambio` en una transacción que sigue abierta mientras corre `otra`, y la confirma después. */
async function mientras<T>(cambio: (tx: Tx) => Promise<unknown>, otra: () => Promise<T>): Promise<T> {
  let soltar!: () => void;
  const puerta = new Promise<void>((r) => { soltar = r; });
  let hecho!: () => void;
  const listo = new Promise<void>((r) => { hecho = r; });
  const primera = db.transaction(async (tx) => { await cambio(tx); hecho(); await puerta; });
  await listo;
  const segunda = otra();
  for (let i = 0; i < 40; i++) await new Promise(setImmediate);
  soltar();
  await primera;
  return segunda;
}
const reasignar = (ticketId: string, a: string) => async (tx: Tx) => {
  await tx.update(t.flitoTickets).set({ asignableId: a }).where(eq(t.flitoTickets.id, ticketId));
  await revocarEnlaceDelTicket(tx, ticketId, 'reasignado');
};

beforeEach(() => {
  e = escena(mundo);
  h.enviar.mockReset().mockResolvedValue({ ok: true, messageId: '<1@flit.test>' });
  h.equipo = [ANA, BETO];
  env.TICKETS_CORREO_DOMINIOS_PRUEBA = '*';
  V.reiniciarVentanas();
});
afterEach(() => { env.TICKETS_CORREO_DOMINIOS_PRUEBA = []; });

describe('cola', () => {
  it('dos procesos no toman la misma fila', async () => {
    mundo.opciones.candados = false; // Solo queda el bloqueo de la fila.
    const x = e.ticket();
    e.correo(x.id);
    e.correo(x.id);
    const [a, b] = await Promise.all([Q.tomarCorreo('uno'), Q.tomarCorreo('dos')]);
    expect(new Set([a?.id, b?.id]).size).toBe(2);
    expect(cola().map((c) => c.intentos)).toEqual([1, 1]);
  });
  it('una fila bloqueada no detiene a las demás', async () => {
    const x = e.ticket();
    const primera = e.correo(x.id, { proximoIntentoEn: new Date(Date.now() - 5000) });
    const segunda = e.correo(x.id);
    let tomada: unknown = 'esperando';
    await mientras((tx) => tx.select().from(t.flitoTicketCorreos).where(eq(t.flitoTicketCorreos.id, primera.id as string)).for('update'), async () => {
      void Q.tomarCorreo('dos').then((c) => { tomada = c?.id; });
      for (let i = 0; i < 20; i++) await new Promise(setImmediate);
      expect(tomada).toBe(segunda.id);
    });
  });
  it('el tope de 25 por minuto es de todos los procesos juntos', async () => {
    const x = e.ticket();
    for (let i = 0; i < 24; i++) e.correo(x.id, { estado: 'enviado', tomadoEn: new Date() });
    for (let i = 0; i < 4; i++) e.correo(x.id);
    const tomadas = await Promise.all([Q.tomarCorreo('uno'), Q.tomarCorreo('dos'), Q.tomarCorreo('tres')]);
    expect(tomadas.filter(Boolean)).toHaveLength(1);
  });
  it('dos drenajes a la vez envían cada correo una sola vez', async () => {
    for (let i = 0; i < 6; i++) e.correo(e.ticket().id);
    await Promise.all([Q.drenarCorreos('uno'), Q.drenarCorreos('dos')]);
    expect(h.enviar).toHaveBeenCalledTimes(6);
    expect(new Set(cola().map((c) => c.estado))).toEqual(new Set(['enviado']));
  });
  it('quien perdió la fila por demorarse no pisa lo que anotó el que la tomó después', async () => {
    const fila = e.correo(e.ticket().id);
    let terminar!: (r: object) => void;
    h.enviar.mockReturnValueOnce(new Promise((r) => { terminar = r; }));
    const lento = Q.drenarCorreos('uno');
    await vi.waitFor(() => { expect(h.enviar).toHaveBeenCalledTimes(1); });
    fila.proximoIntentoEn = new Date(Date.now() - 1000);
    h.enviar.mockResolvedValueOnce({ ok: true, messageId: '<segundo@flit.test>' });
    await Q.drenarCorreos('dos');
    terminar({ ok: false, code: 'error_smtp' });
    await lento;
    expect(fila).toMatchObject({ estado: 'enviado', intentos: 2, tomadoPor: 'dos', ultimoCodigo: null, messageId: '<segundo@flit.test>' });
  });
  it('dos creaciones iguales a la vez encolan un solo «Creado», y el mismo suceso no se encola dos veces', async () => {
    const cuerpo = {
      claveIdempotencia: 'clave-0001', sistemaId: e.sistemaId, titulo: 'No abre el SOAT', detalle: 'Sale un error al abrir la pantalla.',
      reportante: { nombre: 'Persona Cliente', correo: 'persona@cliente.test' },
    };
    await Promise.all([crearDesdeConsola(cuerpo, ANA), crearDesdeConsola(cuerpo, ANA)]);
    expect(cola()).toMatchObject([{ plantilla: 'creado', estado: 'pendiente' }]);
    const { clave, ticketId } = cola()[0] as { clave: string; ticketId: string };
    const otra = { clave, plantilla: 'creado' as const, destinatario: 'cliente' as const, ticketId };
    await Promise.all([1, 2].map(() => db.transaction((tx) => Q.encolarCorreo(tx, otra))));
    expect(cola()).toHaveLength(1);
  });
  it('si falta algo por configurar no se toma ninguna fila', async () => {
    const fila = e.correo(e.ticket().id);
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = [];
    expect(await Q.drenarCorreos('uno')).toBeNull();
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = '*';
    mundo.filas(t.flitoTicketAjustes)[0]!.remitente = null;
    expect(await Q.drenarCorreos('uno')).toBeNull();
    expect(h.enviar).not.toHaveBeenCalled();
    expect(fila).toMatchObject({ estado: 'pendiente', intentos: 0, tomadoPor: null });
  });
  it('con dominios de prueba, solo a ellos: un subdominio o uno parecido no pasan', async () => {
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = ['flit.test'];
    for (const correo of ['a@flit.test', 'A@FLIT.TEST', 'a@otro.flit.test', 'a@noflit.test', 'flit.test@cliente.test', 'a@cliente.test@flit.test', null]) {
      e.correo(e.ticket({ reportanteCorreo: correo }).id);
    }
    await Q.drenarCorreos('uno');
    expect(enviados().map((x) => x.to)).toEqual(['a@flit.test', 'A@FLIT.TEST']);
    expect(cola().map((c) => c.ultimoCodigo)).toEqual([null, null, 'dominio_no_permitido', 'dominio_no_permitido', 'dominio_no_permitido', 'dominio_no_permitido', 'sin_correo']);
  });
});

it('«Creado»: diez por hora a la misma dirección, aunque cambie las mayúsculas; los demás tickets entran y su correo se omite', async () => {
  const hace = (minutos: number) => new Date(Date.now() - minutos * 60_000);
  const crear = (minutos: number, correo: string) => e.correo(e.ticket({ reportanteCorreo: correo }).id, { creadoEn: hace(minutos) });
  crear(75, 'persona@cliente.test'); // De hace más de una hora: no cuenta para las siguientes.
  for (let i = 0; i < 12; i++) crear(14 - i, i % 2 ? 'persona@cliente.test' : 'Persona@Cliente.test');
  crear(1, 'otra@cliente.test');
  await Promise.all([Q.drenarCorreos('uno'), Q.drenarCorreos('dos')]);
  expect(cola().map((c) => c.ultimoCodigo)).toEqual([...Array<null>(11).fill(null), 'tope_direccion', 'tope_direccion', null]);
  expect(h.enviar).toHaveBeenCalledTimes(12);
});

describe('el correo del responsable se decide con el ticket bloqueado', () => {
  it('si lo están reasignando, espera y no le escribe a la persona anterior, tenga enlace o cuenta', async () => {
    const conCuenta = e.persona('Beto', { usuarioId: BETO, correo: null });
    for (const quien of [e.oscar, conCuenta]) {
      const x = e.asignado(quien);
      const fila = pendiente(x, quien);
      await mientras(reasignar(x.id, e.pia), () => Q.drenarCorreos('uno'));
      expect(fila).toMatchObject({ estado: 'omitido', ultimoCodigo: 'otro_responsable' });
    }
    expect(h.enviar).not.toHaveBeenCalled();
  });
  it('un enlace revocado no recibe token: el correo en cola queda omitido', async () => {
    const x = e.asignado();
    const fila = pendiente(x, e.oscar);
    await G.revocarEnlace(x.id);
    await Q.drenarCorreos('uno');
    expect(fila).toMatchObject({ estado: 'omitido', ultimoCodigo: 'sin_enlace' });
    expect(h.enviar).not.toHaveBeenCalled();
  });
  it('cada correo trae un token nuevo, que no se guarda, y mata el anterior', async () => {
    const x = e.asignado();
    pendiente(x, e.oscar);
    await Q.drenarCorreos('uno');
    const token = tokenDe(enviados()[0]);
    expect((await E.abrirEnlace(token)).ticketId).toBe(x.id);
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
    expect(JSON.stringify([mundo.filas(t.flitoTicketEnlaces), cola()])).not.toContain(token);
  });
});

describe('enlace', () => {
  it('cuatro renovaciones a la vez: tres correos', async () => {
    const x = e.asignado(e.oscar, { venceEn: new Date(Date.now() - 1000) });
    const r = await Promise.all([1, 2, 3, 4].map(() => codigo(E.renovarEnlace(x.token))));
    expect(r.sort()).toEqual(['bien', 'bien', 'bien', 'renovaciones_agotadas']);
    expect(cola()).toHaveLength(3);
    for (const c of cola()) c.creadoEn = new Date(Date.now() - DIA - 1000);
    expect(await codigo(E.renovarEnlace(x.token))).toBe('bien');
  });
  it('responder, adjuntar y renovar mientras lo reasignan: 404 y no queda nada', async () => {
    const x = e.asignado();
    const abierto = await E.abrirEnlace(x.token);
    expect(await mientras(reasignar(x.id, e.pia), () => codigo(E.responderConEnlace(abierto, 'Listo')))).toBe('enlace_no_valido');
    const y = e.asignado();
    const abierto2 = await E.abrirEnlace(y.token);
    const { respuestaId } = await E.responderConEnlace(abierto2, 'Va el archivo');
    expect(await mientras(reasignar(y.id, e.pia), () => codigo(E.adjuntarConEnlace(abierto2, respuestaId, pdf('uno'))))).toBe('enlace_no_valido');
    const z = e.asignado(e.oscar, { venceEn: new Date(Date.now() - 1000) });
    expect(await mientras(reasignar(z.id, e.pia), () => codigo(E.renovarEnlace(z.token)))).toBe('enlace_no_valido');
    expect(mundo.filas(t.flitoTicketTextos).map((f) => f.cuerpo)).toEqual(['Va el archivo']);
    expect(mundo.filas(t.flitoTicketAdjuntos)).toEqual([]);
    expect(cola()).toEqual([]);
  });
  it('dos archivos distintos a la vez para la misma respuesta: queda uno', async () => {
    const x = await E.abrirEnlace(e.asignado().token);
    const { respuestaId } = await E.responderConEnlace(x, 'Van dos');
    const r = await Promise.all(['uno', 'dos'].map((n) => codigo(E.adjuntarConEnlace(x, respuestaId, pdf(n)))));
    expect(r.sort()).toEqual(['bien', 'respuesta_con_archivo']);
    expect(mundo.filas(t.flitoTicketAdjuntos)).toHaveLength(1);
  });
  it('reenviar dos veces a la vez: un enlace vivo y un correo', async () => {
    const x = e.asignado();
    expect(await Promise.all([1, 2].map(() => codigo(G.reenviarEnlace(x.id))))).toEqual(['bien', 'bien']);
    expect(cola()).toHaveLength(1);
    expect(mundo.filas(t.flitoTicketEnlaces).filter((f) => f.revocadoEn === null)).toHaveLength(1);
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
  });
  it('asignar a quien están desactivando espera y no le deja un enlace', async () => {
    const x = e.ticket();
    const r = await mientras(async (tx) => {
      await tx.update(t.flitoTicketAsignables).set({ activo: false }).where(eq(t.flitoTicketAsignables.id, e.oscar));
      await revocarEnlacesDe(tx, e.oscar, 'desactivado');
    }, () => codigo(G.asignarTicket(x.id, { version: 1, asignableId: e.oscar }, ANA)));
    expect(r).toBe('asignable_inactivo');
    expect(mundo.filas(t.flitoTicketEnlaces)).toEqual([]);
  });
  it('resolver, reasignar y desactivar lo revocan y vincular la cuenta le quita el token; reabrir o reactivar no lo reviven', async () => {
    h.equipo = [ANA];
    const conCuenta = e.persona('Caro', { usuarioId: BETO, correo: null });
    const [resuelto, reasignado, inactivo, vinculado] = [e.asignado(), e.asignado(), e.asignado(conCuenta), e.asignado(e.pia)];
    await G.resolverTicket(resuelto.id, { version: 1, mensajePublico: 'Listo' }, ANA);
    await G.reabrirTicket(resuelto.id, { version: 2, motivo: 'volvió' }, ANA);
    await G.asignarTicket(reasignado.id, { version: 1, asignableId: e.pia }, ANA);
    await G.asignarTicket(reasignado.id, { version: 2, asignableId: e.oscar }, ANA);
    await editarAsignable(conCuenta, { activo: false });
    await editarAsignable(conCuenta, { activo: true });
    mundo.filas(t.flitoTicketAsignables).find((f) => f.id === conCuenta)!.usuarioId = null; // Libera la cuenta para vincularla.
    await vincularAsignable(e.pia, BETO, ANA);
    for (const x of [resuelto, reasignado, inactivo, vinculado]) expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
    expect([resuelto, reasignado, inactivo, vinculado].map((x) => enlace(x.enlaceId).motivoRevocacion)).toEqual(['resuelto', 'reasignado', 'desactivado', null]);
    expect(enlace(vinculado.enlaceId)).toMatchObject({ tokenHash: null, correoHash: null, emitidoEn: null, venceEn: null, revocadoEn: null });
  });
  it('el día que recibe el permiso el enlace deja de servir, y no revive si se lo quitan', async () => {
    const externo = e.persona('Caro', { usuarioId: BETO, correo: null });
    h.equipo = [ANA];
    const x = e.asignado(externo);
    expect((await E.abrirEnlace(x.token)).usuarioId).toBe(BETO);
    h.equipo = [ANA, BETO];
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
    h.equipo = [ANA];
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
  });
});

describe('si el correo no sale, el enlace queda como estaba', () => {
  const FALLOS: [string, () => Promise<unknown>][] = [
    ['lo rechazan', async () => ({ ok: false, code: 'error_smtp' })],
    ['se queda sin configurar', async () => ({ ok: false, code: 'smtp_no_config' })],
    ['lanza', async () => { throw new Error('caído'); }],
  ];
  it.each(FALLOS)('%s: el que ya tenía sigue sirviendo, y si nunca tuvo sigue sin token', async (_nombre, fallo) => {
    h.enviar.mockImplementation(fallo);
    const x = e.asignado();
    const antes = { ...enlace(x.enlaceId) };
    pendiente(x, e.oscar, 'cambio').eventoId = mundo.sembrar(t.flitoTicketEventos, {
      ticketId: x.id, tipo: 'cambio', campo: 'prioridad', valorNuevo: 'alta', visibilidad: 'interna', actorTipo: 'usuario', actorUsuarioId: ANA,
    })[0]!.id;
    await Q.drenarCorreos('uno');
    expect(h.enviar).toHaveBeenCalledTimes(1);
    expect(enlace(x.enlaceId)).toEqual(antes);
    expect((await E.abrirEnlace(x.token)).ticketId).toBe(x.id);

    const sinToken = { tokenHash: null, correoHash: null, emitidoEn: null, venceEn: null };
    const y = e.asignado(e.pia, sinToken);
    for (const c of cola()) c.estado = 'error';
    pendiente(y, e.pia);
    await Q.drenarCorreos('uno');
    expect(h.enviar).toHaveBeenCalledTimes(2);
    expect(enlace(y.enlaceId)).toMatchObject(sinToken);
  });
  it('ni tras el quinto fallo; el reintento que sí sale lo reemplaza', async () => {
    h.enviar.mockResolvedValue({ ok: false, code: 'error_smtp' });
    const x = e.asignado();
    const [agotado, otro] = [pendiente(x, e.oscar), pendiente(x, e.oscar)];
    otro.estado = 'omitido';
    for (let i = 0; i < 5; i++) { yaToca(); await Q.drenarCorreos('uno'); }
    expect(agotado).toMatchObject({ estado: 'error', intentos: 5 });
    expect((await E.abrirEnlace(x.token)).ticketId).toBe(x.id);

    otro.estado = 'pendiente';
    await Q.drenarCorreos('uno');
    h.enviar.mockResolvedValue({ ok: true, messageId: '<2@flit.test>' });
    yaToca();
    await Q.drenarCorreos('uno');
    expect(otro).toMatchObject({ estado: 'enviado', intentos: 2 });
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
    expect((await E.abrirEnlace(tokenDe(enviados().at(-1)))).ticketId).toBe(x.id);
  });
  it('una renovación que falla lo deja vencido, y se puede renovar otra vez', async () => {
    h.enviar.mockResolvedValue({ ok: false, code: 'error_smtp' });
    const x = e.asignado(e.oscar, { venceEn: new Date(Date.now() - 1000) });
    await E.renovarEnlace(x.token);
    await Q.drenarCorreos('uno');
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_vencido');
    expect(await codigo(E.renovarEnlace(x.token))).toBe('bien');
  });
  it('lo que pasó mientras se enviaba manda: revocado, reenviado o vinculado a una cuenta, el anterior no revive', async () => {
    h.equipo = [ANA];
    mundo.filas(t.users).find((u) => u.id === BETO)!.email = 'oscar@taller.test'; // El mismo correo: solo lo mata vincular.
    const cambios: ((id: string) => Promise<unknown>)[] = [G.revocarEnlace, G.reenviarEnlace, () => vincularAsignable(e.oscar, BETO, ANA)];
    for (const [i, cambio] of cambios.entries()) {
      const x = e.asignado();
      pendiente(x, e.oscar, 'renovacion');
      let despues = {};
      h.enviar.mockImplementationOnce(async () => {
        await cambio(x.id);
        despues = { ...enlace(x.enlaceId) };
        for (const c of cola()) if (c.tomadoPor === null) c.estado = 'omitido';
        return { ok: false, code: 'error_smtp' };
      });
      await Q.drenarCorreos('uno');
      expect(enlace(x.enlaceId), `caso ${i}`).toEqual(despues);
      expect(await codigo(E.abrirEnlace(x.token)), `caso ${i}`).toBe('enlace_no_valido');
      for (const c of cola()) c.estado = 'omitido';
    }
    expect(h.enviar).toHaveBeenCalledTimes(3);
  });
  it('si salió pero no se pudo anotar, vale el que lleva el correo', async () => {
    h.enviar.mockResolvedValue({ ok: true, messageId: 1 }); // Un identificador imposible hace fallar la anotación.
    const x = e.asignado();
    expect(pendiente(x, e.oscar)).toMatchObject({ estado: 'pendiente' });
    await Q.drenarCorreos('uno');
    expect(cola()).toMatchObject([{ estado: 'pendiente', ultimoCodigo: 'error_interno' }]);
    expect((await E.abrirEnlace(tokenDe(enviados()[0]))).ticketId).toBe(x.id);
  });
  it('dos procesos no envían a la vez dos correos del mismo enlace: si fallan los dos, sigue sirviendo el que tenía', async () => {
    const x = e.asignado();
    pendiente(x, e.oscar);
    pendiente(x, e.oscar);
    const deOtro = e.asignado(e.pia);
    pendiente(deOtro, e.pia);
    let fallar!: (r: object) => void;
    h.enviar.mockReturnValueOnce(new Promise((r) => { fallar = r; })).mockResolvedValue({ ok: false, code: 'error_smtp' });
    const lento = Q.drenarCorreos('uno');
    await vi.waitFor(() => { expect(h.enviar).toHaveBeenCalledTimes(1); });
    await Q.drenarCorreos('dos');
    expect(enviados().map((c) => c.to)).toEqual(['oscar@taller.test', 'pia@taller.test']);
    fallar({ ok: false, code: 'error_smtp' });
    await lento;
    expect(enviados()).toHaveLength(3); // El segundo de Oscar, cuando terminó el primero.
    expect((await E.abrirEnlace(x.token)).ticketId).toBe(x.id);
  });
});

describe('el enlace vale solo para la dirección a la que salió', () => {
  const corregir = (correo: string) => editarAsignable(e.oscar, { correo });

  it('corregir el correo mata los que ya salieron y encola uno nuevo por ticket abierto', async () => {
    const [x, y, cerrado] = [e.asignado(), e.asignado(), e.asignado()];
    mundo.filas(t.flitoTickets).find((f) => f.id === cerrado.id)!.estado = 'resuelto';
    const abierto = await E.abrirEnlace(x.token);
    await corregir('oscar.bien@taller.test');
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
    expect(await codigo(E.responderConEnlace(abierto, 'Tarde'))).toBe('enlace_no_valido'); // Lo había abierto antes.
    expect(cola().map((c) => [c.plantilla, c.ticketId, c.enlaceId])).toEqual([['asignado', x.id, x.enlaceId], ['asignado', y.id, y.enlaceId]]);
    await corregir('oscar.mejor@taller.test'); // Ya hay uno esperando por ticket.
    expect(cola()).toHaveLength(2);
    await Q.drenarCorreos('uno');
    expect(enviados().map((c) => c.to)).toEqual(['oscar.mejor@taller.test', 'oscar.mejor@taller.test']);
    expect((await E.abrirEnlace(tokenDe(enviados()[0]))).ticketId).toBe(x.id);
  });
  it('sin un cambio real, o si queda inactivo, no se envía nada', async () => {
    const x = e.asignado();
    await editarAsignable(e.oscar, { correo: 'OSCAR@taller.test', sector: 'Taller' });
    expect(cola()).toEqual([]);
    expect((await E.abrirEnlace(x.token)).ticketId).toBe(x.id);
    await editarAsignable(e.oscar, { correo: 'otro@taller.test', activo: false });
    expect(cola()).toEqual([]);
  });
  it('si la dirección mala agotó los intentos, corregirla también le envía el enlace', async () => {
    const x = e.asignado(e.oscar, { tokenHash: null, correoHash: null, emitidoEn: null, venceEn: null });
    pendiente(x, e.oscar).estado = 'error';
    await corregir('oscar.bien@taller.test');
    await Q.drenarCorreos('uno');
    expect(enviados().map((c) => c.to)).toEqual(['oscar.bien@taller.test']);
  });
  it('corregido mientras sale el correo: el que salió no sirve y llega otro a la dirección nueva', async () => {
    const x = e.asignado(e.oscar, { tokenHash: null, correoHash: null, emitidoEn: null, venceEn: null });
    pendiente(x, e.oscar);
    h.enviar.mockImplementationOnce(async () => { await corregir('oscar.bien@taller.test'); return { ok: true, messageId: '<1@flit.test>' }; });
    await Q.drenarCorreos('uno');
    const [viejo, nuevo] = enviados();
    expect(cola().map((c) => c.estado)).toEqual(['enviado', 'enviado']);
    expect([viejo!.to, nuevo!.to]).toEqual(['oscar@taller.test', 'oscar.bien@taller.test']);
    expect(await codigo(E.abrirEnlace(tokenDe(viejo)))).toBe('enlace_no_valido');
    expect((await E.abrirEnlace(tokenDe(nuevo))).ticketId).toBe(x.id);
  });
  it('si lo están corrigiendo, el envío espera y va a la dirección nueva', async () => {
    const x = e.asignado(e.oscar, { tokenHash: null, correoHash: null, emitidoEn: null, venceEn: null });
    pendiente(x, e.oscar);
    await mientras((tx) => tx.update(t.flitoTicketAsignables).set({ correo: 'oscar.bien@taller.test' }).where(eq(t.flitoTicketAsignables.id, e.oscar)),
      () => Q.drenarCorreos('uno'));
    expect(enviados().map((c) => c.to)).toEqual(['oscar.bien@taller.test']);
    expect((await E.abrirEnlace(tokenDe(enviados()[0]))).ticketId).toBe(x.id);
  });
});

describe('con un correo esperando el reintento', () => {
  /** Falló cuatro veces: le queda un intento, dentro de dos horas. */
  const conCuatroFallos = async () => {
    h.enviar.mockResolvedValue({ ok: false, code: 'error_smtp' });
    const x = e.asignado();
    const fila = pendiente(x, e.oscar);
    for (let i = 0; i < 4; i++) { yaToca(); await Q.drenarCorreos('uno'); }
    expect(fila).toMatchObject({ estado: 'pendiente', intentos: 4, tomadoPor: null });
    h.enviar.mockReset().mockResolvedValue({ ok: true, messageId: '<1@flit.test>' });
    await Q.drenarCorreos('uno');
    expect(h.enviar).not.toHaveBeenCalled(); // Todavía no le toca.
    return { x, fila };
  };
  it('corregir el correo lo adelanta con todos sus intentos, sin encolar otro', async () => {
    const { x, fila } = await conCuatroFallos();
    await editarAsignable(e.oscar, { correo: 'oscar.bien@taller.test' });
    expect(cola()).toHaveLength(1);
    await Q.drenarCorreos('uno');
    expect(fila).toMatchObject({ estado: 'enviado', intentos: 1 });
    expect(enviados().map((c) => c.to)).toEqual(['oscar.bien@taller.test']);
    expect((await E.abrirEnlace(tokenDe(enviados()[0]))).ticketId).toBe(x.id);
  });
  it('«Reenviar» también, y el enlace anterior muere al momento; un doble clic no duplica', async () => {
    const { x, fila } = await conCuatroFallos();
    expect((await E.abrirEnlace(x.token)).ticketId).toBe(x.id);
    await Promise.all([G.reenviarEnlace(x.id), G.reenviarEnlace(x.id)]);
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
    expect(cola()).toHaveLength(1);
    await Q.drenarCorreos('uno');
    expect(fila).toMatchObject({ estado: 'enviado', intentos: 1, enlaceId: x.enlaceId });
    expect((await E.abrirEnlace(tokenDe(enviados()[0]))).ticketId).toBe(x.id);
  });
  it('«Reenviar» no toca el que se está enviando, aunque haya otro esperando: su enlace sirve al llegar', async () => {
    for (const otro of [false, true]) {
      const x = e.asignado();
      const enEnvio = pendiente(x, e.oscar);
      h.enviar.mockImplementationOnce(async (correo: { text: string }) => {
        const esperando = otro ? pendiente(x, e.oscar) : null;
        if (esperando) Object.assign(esperando, { intentos: 4, proximoIntentoEn: new Date(Date.now() + DIA) });
        await G.reenviarEnlace(x.id);
        expect((await E.abrirEnlace(tokenDe(correo))).ticketId).toBe(x.id);
        expect(enEnvio).toMatchObject({ intentos: 1, tomadoPor: 'uno' });
        expect(enEnvio.proximoIntentoEn as Date > new Date()).toBe(true);
        if (esperando) expect(esperando.intentos).toBe(0);
        return { ok: true, messageId: '<1@flit.test>' };
      });
      await Q.drenarCorreos('uno');
      expect(cola().filter((c) => c.ticketId === x.id).map((c) => c.estado)).toEqual(otro ? ['enviado', 'enviado'] : ['enviado']);
    }
  });
  it('si el despachador lo está tomando, corregir espera: no le cambia los intentos y encola otro', async () => {
    const x = e.asignado();
    const fila = pendiente(x, e.oscar);
    // El despachador lo tiene bloqueado y lo marca como tomado antes de soltar.
    const corregir = await mientras((tx) => tx.update(t.flitoTicketCorreos).set({ tomadoPor: 'uno', intentos: 1, proximoIntentoEn: new Date(Date.now() + DIA) })
      .where(eq(t.flitoTicketCorreos.id, fila.id as string)), () => codigo(editarAsignable(e.oscar, { correo: 'oscar.bien@taller.test' })));
    expect(corregir).toBe('bien');
    expect(fila).toMatchObject({ tomadoPor: 'uno', intentos: 1 });
    expect(cola().slice(1)).toMatchObject([{ plantilla: 'asignado', enlaceId: x.enlaceId, estado: 'pendiente' }]);
  });
});

describe('vincular una cuenta', () => {
  const vincular = () => vincularAsignable(e.oscar, BETO, ANA);

  it('sin permiso de consola: el enlace anterior muere y le llega otro a su cuenta, también si el correo estaba en cola', async () => {
    h.equipo = [ANA];
    const x = e.asignado();
    const y = e.asignado(e.oscar, { tokenHash: null, correoHash: null, emitidoEn: null, venceEn: null });
    pendiente(y, e.oscar);
    await vincular();
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
    expect(cola().map((c) => c.ticketId)).toEqual([y.id, x.id]); // Uno por ticket: el de `y` ya esperaba.
    await Q.drenarCorreos('uno');
    expect(cola().map((c) => c.estado)).toEqual(['enviado', 'enviado']);
    expect(enviados().map((c) => c.to)).toEqual(['beto@flit.test', 'beto@flit.test']);
    expect((await Promise.all(enviados().map((c) => E.abrirEnlace(tokenDe(c))))).map((a) => a.id)).toEqual([y.enlaceId, x.enlaceId]);
  });
  it('el enlace anterior muere aunque la cuenta tenga el mismo correo', async () => {
    h.equipo = [ANA];
    mundo.filas(t.users).find((u) => u.id === BETO)!.email = 'oscar@taller.test';
    const x = e.asignado();
    await vincular();
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
  });
  it('con permiso no se encola nada, y el que esperaba sale con la consola', async () => {
    const x = e.asignado();
    const y = e.asignado();
    pendiente(y, e.oscar);
    await vincular();
    expect(await codigo(E.abrirEnlace(x.token))).toBe('enlace_no_valido');
    await Q.drenarCorreos('uno');
    expect(enviados()).toHaveLength(1);
    expect(enviados()[0]!.text).toContain(`/flito/soporte/tickets/${y.numero}`);
  });
  it('a la vez que lo reasignan, en cualquier orden: las dos terminan y queda un enlace vivo, el del nuevo responsable', async () => {
    h.equipo = [ANA];
    for (const primero of ['vincular', 'asignar']) {
      e = escena(mundo);
      const x = e.asignado();
      const pasos = { vincular, asignar: () => G.asignarTicket(x.id, { version: 1, asignableId: e.pia }, ANA) };
      const orden = primero === 'vincular' ? [pasos.vincular, pasos.asignar] : [pasos.asignar, pasos.vincular];
      // Con el enlace tomado, las dos llegan hasta él antes de seguir.
      const r = await mientras((tx) => tx.select().from(t.flitoTicketEnlaces).where(eq(t.flitoTicketEnlaces.id, x.enlaceId)).for('update'), async () => {
        const una = codigo(orden[0]!());
        for (let i = 0; i < 20; i++) await new Promise(setImmediate);
        return Promise.all([una, codigo(orden[1]!())]);
      });
      expect(r, primero).toEqual(['bien', 'bien']);
      expect(mundo.filas(t.flitoTicketEnlaces).filter((f) => f.revocadoEn === null)).toMatchObject([{ ticketId: x.id, asignableId: e.pia }]);
    }
  });
});

describe('campana', () => {
  const avisos = () => mundo.filas(t.flitoAvisosUsuario).map((a) => [a.usuarioId, a.tipo, a.cantidad, a.refId]);
  it('dos procesos que cierran la misma ventana dejan un aviso por persona; nadie cuenta los que creó', async () => {
    const creadoEn = new Date('2026-12-30T10:04:00Z');
    e.ticket({ creadoEn, creadoPorId: ANA });
    const deBeto = e.ticket({ creadoEn, creadoPorId: BETO });
    e.ticket({ creadoEn: new Date('2026-12-30T10:10:00Z') }); // Ventana siguiente: todavía abierta.
    const ahora = new Date('2026-12-30T10:11:30Z');
    await Promise.all([V.avisarTicketsNuevos(ahora), V.avisarTicketsNuevos(ahora)]);
    expect(avisos()).toEqual([[ANA, 'tickets_nuevos', 1, deBeto.id], [BETO, 'tickets_nuevos', 1, expect.any(String)]]);
    expect(await V.avisarTicketsNuevos(new Date('2026-12-30T10:20:59Z'))).toBe(0); // La gracia de un minuto.
    expect(await V.avisarTicketsNuevos(new Date('2026-12-30T10:21:00Z'))).toBe(2);
  });
  it('la respuesta del asignado le llega a quien le asignó el ticket; si ya no está en el equipo, a todos', async () => {
    const x = await E.abrirEnlace(e.asignado().token);
    await E.responderConEnlace(x, 'Uno');
    expect(avisos()).toEqual([[ANA, 'ticket_respuesta', null, x.ticketId]]);
    h.equipo = [BETO];
    await E.responderConEnlace(x, 'Dos');
    expect(avisos().slice(1)).toEqual([[BETO, 'ticket_respuesta', null, x.ticketId]]);
  });
  it('nadie recibe lo que hizo él mismo; quien no entra a la consola no recibe campana', async () => {
    const beto = e.persona('Beto', { usuarioId: BETO, correo: null });
    const x = e.asignado(beto);
    await G.anotarTicket(x.id, { nota: 'mía' }, BETO);
    expect(avisos()).toEqual([]);
    await G.anotarTicket(x.id, { nota: 'de Ana' }, ANA);
    expect(avisos()).toEqual([[BETO, 'ticket_cambio', null, x.id]]);
    const y = e.asignado(e.oscar);
    await G.clasificarTicket(y.id, { version: 1, prioridad: 'alta' }, ANA);
    expect(avisos()).toHaveLength(1);
    expect(cola()).toMatchObject([{ plantilla: 'cambio', asignableId: e.oscar, enlaceId: y.enlaceId }]);
  });
});
