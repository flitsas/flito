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
    for (const correo of ['a@flit.test', 'A@FLIT.TEST', 'a@otro.flit.test', 'a@noflit.test', 'flit.test@cliente.test', null]) {
      e.correo(e.ticket({ reportanteCorreo: correo }).id);
    }
    await Q.drenarCorreos('uno');
    expect(enviados().map((x) => x.to)).toEqual(['a@flit.test', 'A@FLIT.TEST']);
    expect(cola().map((c) => c.ultimoCodigo)).toEqual([null, null, 'dominio_no_permitido', 'dominio_no_permitido', 'dominio_no_permitido', 'sin_correo']);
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
  const pendiente = (x: { id: string; enlaceId: string | null }, asignableId: string) =>
    e.correo(x.id, { plantilla: 'asignado', destinatario: 'asignado', asignableId, enlaceId: x.enlaceId });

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
    const token = /#([\w-]{43})/.exec(enviados()[0]!.text)![1]!;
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
  it('resolver, reasignar, desactivar y vincular la cuenta lo revocan; reabrir o reactivar no lo reviven', async () => {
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
    const motivos = [resuelto, reasignado, inactivo, vinculado].map((x) => mundo.filas(t.flitoTicketEnlaces).find((f) => f.id === x.enlaceId)!.motivoRevocacion);
    expect(motivos).toEqual(['resuelto', 'reasignado', 'desactivado', 'cuenta_vinculada']);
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
