// Épica #15202, PR 4 (RN-TCK-68 a 70) — la vista previa del correo y lo que la ficha dice de los que ya se pidieron, sobre la base en memoria.
// El correo es simulado. Cómo lo junta `leerTicket` está en `__tests__/db/flito-tickets-correos.pg.test.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { dbEnMemoria } from '../../helpers/db-en-memoria.js';
import { ANA, BETO, DIA, escena } from '../../helpers/tickets-escena.js';
import { env } from '../../../src/config/env.js';
import * as t from '../../../src/db/schema.js';
import type { DuenoDelEnlace } from '../../../src/modules/flito-tickets/flito-tickets.correos.consulta.js';

vi.mock('../../../src/db/client.js', async () => {
  const mundo = (await import('../../helpers/db-en-memoria.js')).dbEnMemoria();
  return { mundo, db: mundo.db, getPoolStats: vi.fn() };
});
const h = vi.hoisted(() => ({ enviar: vi.fn(), smtp: true }));
vi.mock('../../../src/services/email.js', async (o) => ({ ...await o<object>(), sendEmail: h.enviar, isSmtpConfigured: () => h.smtp }));
vi.mock('../../../src/shared/permisos-efectivos.js', async (o) => ({ ...await o<object>(), usuariosConFuncion: async () => [ANA, BETO] }));

const { mundo } = await import('../../../src/db/client.js') as unknown as { mundo: ReturnType<typeof dbEnMemoria> };
const C = await import('../../../src/modules/flito-tickets/flito-tickets.correos.consulta.js');
const Q = await import('../../../src/modules/flito-tickets/flito-tickets.correos.js');
const G = await import('../../../src/modules/flito-tickets/flito-tickets.gestion.js');
const { huellaCorreo } = await import('../../../src/modules/flito-tickets/flito-tickets.enlaces.js');

let e: ReturnType<typeof escena>;
const MENSAJE = 'Ya quedó.\n\nEntre de nuevo & pruebe <aquí>.';
const PARA = 'persona@cliente.test';
beforeEach(() => {
  e = escena(mundo);
  h.enviar.mockReset().mockResolvedValue({ ok: true, messageId: '<1@flit.test>' });
  h.smtp = true;
  env.TICKETS_CORREO_DOMINIOS_PRUEBA = '*';
});
afterEach(() => { env.TICKETS_CORREO_DOMINIOS_PRUEBA = []; });

/** Las tres maneras de no tener el envío configurado. */
const APAGAR: [string, () => void][] = [
  ['sin dominios', () => { env.TICKETS_CORREO_DOMINIOS_PRUEBA = []; }],
  ['sin servidor', () => { h.smtp = false; }],
  ['sin remitente', () => { mundo.filas(t.flitoTicketAjustes)[0]!.remitente = null; }],
];

describe('vista previa', () => {
  it.each(['avance', 'resuelto'] as const)('«%s»: la dirección, el asunto y el texto son los del correo que después sale', async (plantilla) => {
    const { id, numero } = e.ticket();
    const vista = await C.vistaDelCorreo(id, { plantilla, mensajePublico: MENSAJE });
    expect(vista).toMatchObject({ numero, para: PARA, impedimento: null });
    expect(vista.texto).toContain(MENSAJE);
    if (plantilla === 'avance') await G.responderTicket(id, { version: 1, mensajePublico: MENSAJE, avisarCliente: true }, ANA);
    else await G.resolverTicket(id, { version: 1, mensajePublico: MENSAJE }, ANA);
    await Q.drenarCorreos('prueba');
    expect(h.enviar).toHaveBeenCalledTimes(1);
    expect(h.enviar.mock.calls[0]![0]).toMatchObject({ to: vista.para, subject: vista.asunto, text: vista.texto });
  });
  it('no guarda, no encola y no envía', async () => {
    const { id } = e.ticket();
    const tablas = [t.flitoTickets, t.flitoTicketEventos, t.flitoTicketTextos, t.flitoTicketCorreos, t.flitoTicketEnlaces];
    const antes = JSON.stringify(tablas.map((x) => mundo.filas(x)));
    await C.vistaDelCorreo(id, { plantilla: 'resuelto', mensajePublico: MENSAJE });
    expect(JSON.stringify(tablas.map((x) => mundo.filas(x)))).toBe(antes);
    expect(h.enviar).not.toHaveBeenCalled();
  });
  it.each(APAGAR)('envío apagado, %s: lo dice y muestra el texto igual', async (_n, apagar) => {
    apagar();
    expect(await C.vistaDelCorreo(e.ticket().id, { plantilla: 'avance', mensajePublico: MENSAJE }))
      .toMatchObject({ impedimento: 'envio_apagado', para: PARA, texto: expect.stringContaining(MENSAJE) });
  });
  it('sin correo registrado, o con un dominio al que el ambiente no escribe, también', async () => {
    const ver = async (id: string) => C.vistaDelCorreo(id, { plantilla: 'avance', mensajePublico: MENSAJE });
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = ['flit.test'];
    expect(await ver(e.ticket().id)).toMatchObject({ impedimento: 'dominio_no_permitido', para: PARA });
    expect(await ver(e.ticket({ reportanteCorreo: 'x@flit.test' }).id)).toMatchObject({ impedimento: null });
    expect(await ver(e.ticket({ reportanteCorreo: null, titulo: null }).id)).toMatchObject({ impedimento: 'sin_correo', para: null });
  });
  it('un ticket resuelto da el mismo 409 que al enviarlo; uno que no existe, 404', async () => {
    const codigo = (id: string) => C.vistaDelCorreo(id, { plantilla: 'avance', mensajePublico: 'x' }).catch((x: { codigo: string }) => x.codigo);
    expect(await codigo(e.ticket({ estado: 'resuelto', resueltoEn: new Date() }).id)).toBe('ticket_resuelto');
    expect(await codigo('0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11')).toBe('no_encontrado');
  });
});

describe('qué pasó con los correos', () => {
  const HOY = new Date('2026-12-30T15:00:00Z');
  const hace = (min: number) => new Date(HOY.getTime() - min * 60_000);
  const leer = (id: string, asignableId: string | null = null, reportanteCorreo: string | null = PARA) =>
    C.correosDelTicket({ id, reportanteCorreo, asignableId, responsableCorreo: asignableId && 'oscar@taller.test' });
  const alAsignado = (id: string, asignableId: string, cambios: object) => e.correo(id, { destinatario: 'asignado', plantilla: 'asignado', asignableId, ...cambios });

  it('sin ninguno, NULL; con varios, el último de cada uno, y solo los de ese ticket y del responsable actual', async () => {
    const { id } = e.ticket();
    expect(await leer(id, e.oscar)).toEqual({ cliente: null, responsable: null });
    e.correo(id, { plantilla: 'avance', estado: 'enviado', creadoEn: hace(20), enviadoEn: hace(19) });
    e.correo(id, { plantilla: 'creado', estado: 'enviado', creadoEn: hace(60), enviadoEn: hace(59) });
    e.correo(e.ticket().id, { plantilla: 'resuelto', estado: 'enviado', creadoEn: hace(1), enviadoEn: hace(1) });
    alAsignado(id, e.oscar, { estado: 'enviado', creadoEn: hace(30), enviadoEn: hace(29) });
    alAsignado(id, e.pia, { estado: 'error', ultimoCodigo: 'error_smtp', creadoEn: hace(5) });
    expect(await leer(id, e.oscar)).toEqual({
      cliente: { plantilla: 'avance', estado: 'enviado', codigo: null, fecha: hace(19).toISOString() },
      responsable: { plantilla: 'asignado', estado: 'enviado', codigo: null, fecha: hace(29).toISOString() },
    });
    expect((await leer(id)).responsable).toBeNull(); // Sin responsable, los de los anteriores no se muestran.
  });
  it.each([
    ['omitido', 'dominio_no_permitido', 'dominio_no_permitido'], ['omitido', 'tope_direccion', 'tope_direccion'], ['omitido', 'sin_enlace', 'sin_enlace'],
    ['error', 'error_smtp', 'error_envio'], ['error', 'smtp_rechazo_tamano', 'error_envio'], ['error', 'sin_destinatarios', 'error_envio'],
    ['error', 'error_interno', 'error_interno'], ['error', 'sin_confirmar', 'sin_confirmar'],
  ])('%s por «%s» → no salió, «%s», con la fecha del último intento', async (estado, ultimoCodigo, codigo) => {
    const { id } = e.ticket();
    e.correo(id, { estado, ultimoCodigo, creadoEn: hace(60), tomadoEn: hace(2) });
    expect((await leer(id)).cliente).toEqual({ plantilla: 'creado', estado: 'no_salio', codigo, fecha: hace(2).toISOString() });
  });
  it('mientras espera: sin código, con el del último fallo, o con lo que le va a impedir salir', async () => {
    const { id } = e.ticket();
    const fila = e.correo(id, { creadoEn: hace(7) });
    const codigo = async (correo: string | null = PARA) => {
      const c = (await leer(id, null, correo)).cliente!;
      expect(c).toMatchObject({ estado: 'esperando', fecha: hace(7).toISOString() });
      return c.codigo;
    };
    expect(await codigo()).toBeNull();
    fila.ultimoCodigo = 'error_smtp';
    expect(await codigo()).toBe('error_envio');
    expect(await codigo(null)).toBe('sin_correo');
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = ['flit.test'];
    expect(await codigo()).toBe('dominio_no_permitido');
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = '*';
    // Lo dejó la cola cuando faltaba el servidor; ya lo configuraron.
    fila.ultimoCodigo = 'smtp_no_config';
    expect(await codigo()).toBeNull();
    h.smtp = false;
    expect(await codigo()).toBe('envio_apagado');
  });
  it('al responsable se le mira su propia dirección, no la del cliente', async () => {
    const { id } = e.ticket();
    e.correo(id);
    alAsignado(id, e.oscar, {});
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = ['taller.test'];
    expect(await leer(id, e.oscar)).toMatchObject({ cliente: { codigo: 'dominio_no_permitido' }, responsable: { codigo: null } });
  });
  it('no sale la dirección ni el identificador del servidor de correo', async () => {
    const { id } = e.ticket();
    e.correo(id, { estado: 'enviado', enviadoEn: HOY, messageId: '<secreto@smtp>' });
    alAsignado(id, e.oscar, { estado: 'error', ultimoCodigo: '550 oscar@taller.test' });
    const dto = await leer(id, e.oscar);
    expect(dto.responsable!.codigo).toBe('error_envio');
    expect(JSON.stringify(dto)).not.toMatch(/@|550/);
  });
});

describe('el enlace del responsable', () => {
  const correo = 'oscar@taller.test';
  const base = {
    estado: 'en_gestion' as const, responsable: { activo: true, acceso: 'sin_cuenta' as const }, responsableCorreo: correo, enlaceId: 'x',
    correoHash: huellaCorreo(correo), venceEn: new Date(Date.now() + DIA),
  };
  const estado = (cambios: Partial<DuenoDelEnlace> = {}) => C.estadoDelEnlace({ ...base, ...cambios });

  it('NULL si no lo necesita: sin responsable, inactivo, con acceso a la consola o resuelto', () => {
    expect(estado({ responsable: null })).toBeNull();
    expect(estado({ responsable: { activo: false, acceso: 'sin_cuenta' } })).toBeNull();
    expect(estado({ responsable: { activo: true, acceso: 'con_acceso' } })).toBeNull();
    expect(estado({ estado: 'resuelto' })).toBeNull();
    expect(estado({ responsable: { activo: true, acceso: 'sin_acceso' } })).not.toBeNull();
  });
  it('sin enviar, vigente, vencido o revocado; el que salió a otra dirección ya no sirve, aunque no haya vencido', () => {
    const venceEn = base.venceEn.toISOString();
    expect(estado()).toEqual({ estado: 'vigente', venceEn });
    expect(estado({ responsableCorreo: 'OSCAR@taller.test' })).toEqual({ estado: 'vigente', venceEn });
    expect(estado({ correoHash: null, venceEn: null })).toEqual({ estado: 'sin_enviar', venceEn: null });
    const ayer = new Date(Date.now() - DIA);
    expect(estado({ venceEn: ayer })).toEqual({ estado: 'vencido', venceEn: ayer.toISOString() });
    expect(estado({ enlaceId: null, correoHash: null, venceEn: null })).toEqual({ estado: 'revocado', venceEn: null });
    for (const responsableCorreo of ['otra@taller.test', null]) expect(estado({ responsableCorreo })).toEqual({ estado: 'revocado', venceEn: null });
  });
});
