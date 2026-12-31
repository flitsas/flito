// Épica #15202, PR 3 — correos, enlace del asignado y campana contra PostgreSQL de verdad (`helpers/tickets-mundo.ts`: todo se deshace).
// El transporte de correo es SIEMPRE simulado. Se SALTA sin TEST_DATABASE_URL; las carreras y las rutas, que el CI sí corre, están en
// `modules/flito-tickets/correos-carrera.test.ts` y `modules/flito-tickets/enlace-publico.test.ts`.
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CrearTicketConsolaBody, TicketMutadoDto } from '@operaciones/shared-types';
import { env } from '../../src/config/env.js';
import { leerMigracion, URL_BASE } from '../helpers/base-en-tx.js';
import { conMundoTickets, usuario, type Base, type MundoTickets, type Tx } from '../helpers/tickets-mundo.js';

const actual: Base = { db: null };
interface Enviado { to: string; subject: string; html: string; text: string; from: string; fromName: string }
const correo = vi.hoisted(() => ({ enviar: vi.fn(), configurado: true }));
vi.mock('../../src/services/email.js', async (o) => ({ ...await o<object>(), sendEmail: correo.enviar, isSmtpConfigured: () => correo.configurado }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/services/storage.js', async (o) => ({
  ...await o<object>(), uploadEntityDocument: vi.fn(async () => `flito-tickets/${randomUUID()}`), removeEntityDocument: vi.fn(async () => undefined),
  getEntityDocumentStream: vi.fn(async () => Readable.from(['x'])),
}));
vi.mock('../../src/db/client.js', () => ({
  db: new Proxy({}, {
    get(_t, prop) {
      const d = actual.db as unknown as Record<string | symbol, unknown>;
      const v = d[prop];
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v;
    },
  }),
  getPoolStats: vi.fn(),
}));

const S = await import('../../src/modules/flito-tickets/flito-tickets.service.js');
const G = await import('../../src/modules/flito-tickets/flito-tickets.gestion.js');
const D = await import('../../src/modules/flito-tickets/flito-tickets.directorio.js');
const Q = await import('../../src/modules/flito-tickets/flito-tickets.correos.js');
const E = await import('../../src/modules/flito-tickets/flito-tickets.asignado.js');
const { vistaDelCorreo } = await import('../../src/modules/flito-tickets/flito-tickets.correos.consulta.js');
const V = await import('../../src/modules/flito-tickets/flito-tickets.avisos.js');
const Adj = await import('../../src/modules/flito-tickets/flito-tickets.adjuntos.js');
const Api = await import('../../src/modules/flito-tickets/flito-tickets.sistemas.service.js');
const { listarAvisosNoVistos } = await import('../../src/modules/flito-avisos/flito-avisos.service.js');

interface Mundo extends MundoTickets {
  /** Sin cuenta: recibe enlace. */
  oscar: string; pia: string;
  crear: (c?: Partial<CrearTicketConsolaBody>) => ReturnType<typeof S.crearDesdeConsola>;
  asignar: (t: { id: string }, asignableId: string, mensaje?: string) => Promise<TicketMutadoDto>;
  version: (t: { id: string }) => Promise<number>;
}
const externo = async (nombre: string, correoE: string, por: number) => (await D.crearAsignable({ nombre, correo: correoE }, por)).id;
const conMundo = (fn: (m: Mundo) => Promise<void>) => conMundoTickets(actual, async (m) => {
  await m.tx`UPDATE flito_ticket_ajustes SET remitente = 'soporte@flit.test'`;
  const version = async (t: { id: string }) => (await m.tx`SELECT version FROM flito_tickets WHERE id = ${t.id}`)[0]!.version as number;
  await fn({
    ...m, version,
    oscar: await externo('Óscar Externo', 'oscar@taller.test', m.ana), pia: await externo('Pía Externa', 'pia@taller.test', m.ana),
    crear: (c) => S.crearDesdeConsola(m.alta(c), m.ana),
    asignar: async (t, asignableId, mensaje) => G.asignarTicket(t.id, { version: await version(t), asignableId, mensaje }, m.ana),
  });
});

const enviados = (): Enviado[] => correo.enviar.mock.calls.map((c) => c[0] as Enviado);
const drenar = async (): Promise<Enviado[]> => {
  correo.enviar.mockClear();
  await Q.drenarCorreos('prueba');
  return enviados();
};
const tokenDe = (e: Enviado) => /\/soporte\/asignado#([A-Za-z0-9_-]{43})/.exec(e.text)![1]!;
const cola = (tx: Tx) => tx`SELECT plantilla, estado, intentos, ultimo_codigo FROM flito_ticket_correos ORDER BY creado_en, clave`;
/** El token del enlace vigente, sacado del correo como lo haría la persona. */
async function enlaceDe(): Promise<string> { return tokenDe((await drenar()).filter((e) => e.text.includes('/soporte/asignado#')).at(-1)!); }
const falla = (p: Promise<unknown>) => p.then(() => { throw new Error('debía fallar'); }, (e: { status?: number; codigo?: string; message: string }) =>
  ({ status: e.status, codigo: e.codigo, message: e.message }));
const NO_VALIDO = { status: 404, codigo: 'enlace_no_valido', message: 'Este enlace no sirve.' };
const pdf = (texto: string) => ({ buffer: Buffer.from(`%PDF-1.4\n${texto}`), mimetype: 'application/pdf', originalname: `${texto}.pdf` }) as Express.Multer.File;

beforeEach(() => {
  correo.enviar.mockReset().mockResolvedValue({ ok: true, messageId: '<1@flit.test>' });
  correo.configurado = true;
  env.TICKETS_CORREO_DOMINIOS_PRUEBA = '*';
  V.reiniciarVentanas();
});

describe.skipIf(!URL_BASE)('0400 y 0401', () => {
  it('son idempotentes y protegen el enlace vivo único, la clave única y los tipos', () => conMundo(async ({ tx, crear, oscar, pia, asignar }) => {
    for (const m of ['0400_flito_tickets_correos_enlaces.sql', '0401_flito_avisos_tickets.sql']) await tx.unsafe(leerMigracion(m));
    expect((await tx`SELECT remitente FROM flito_ticket_ajustes`)[0]!.remitente).toBe('soporte@flit.test');
    const t = await crear();
    await asignar(t, oscar);
    const codigo = (q: string) => tx.savepoint((s) => s.unsafe(q)).then(() => null, (e: { code: string }) => e.code);
    expect(await codigo(`INSERT INTO flito_ticket_enlaces (ticket_id, asignable_id) VALUES ('${t.id}', '${pia}')`)).toBe('23505');
    expect(await codigo(`INSERT INTO flito_ticket_correos (clave, plantilla, destinatario, ticket_id) SELECT clave, 'creado', 'cliente', ticket_id FROM flito_ticket_correos LIMIT 1`)).toBe('23505');
    expect(await codigo(`UPDATE flito_ticket_enlaces SET token_hash = repeat('a', 64)`)).toBe('23514');
    expect(await codigo(`UPDATE flito_ticket_enlaces SET token_hash = repeat('a', 64), emitido_en = now(), vence_en = now()`)).toBe('23514'); // Sin la dirección.
    expect(await codigo(`UPDATE flito_ticket_enlaces SET token_hash = repeat('a', 64), correo_hash = 'x', emitido_en = now(), vence_en = now()`)).toBe('23514');
    expect(await codigo(`UPDATE flito_ticket_enlaces SET revocado_en = now()`)).toBe('23514');
    for (const [tipo, ref] of [['ticket_vencido', 'ticket'], ['incidente_detectado', 'incidente']]) {
      expect(await codigo(`INSERT INTO flito_avisos_usuario (usuario_id, tipo, ref_tipo) SELECT id, '${tipo}', '${ref}' FROM users LIMIT 1`)).toBeNull();
    }
    expect(await codigo(`INSERT INTO flito_avisos_usuario (usuario_id, tipo) SELECT id, 'ticket_otro' FROM users LIMIT 1`)).toBe('23514');
  }));
});

describe.skipIf(!URL_BASE)('correos', () => {
  it('«Creado» lleva solo el número y el sistema: un título con una URL no aparece, y repetir la creación no repite el correo', () => conMundo(async ({ tx, alta, ana }) => {
    const cuerpo = alta({ titulo: 'Entre a https://engano.test/clave ya' });
    const t = await S.crearDesdeConsola(cuerpo, ana);
    expect((await S.crearDesdeConsola(cuerpo, ana)).repetido).toBe(true);
    const [c, ...otros] = await drenar();
    expect(otros).toEqual([]);
    expect(c).toMatchObject({ to: 'persona@cliente.co', from: 'soporte@flit.test', fromName: 'Soporte de FLIT', subject: `Recibimos su ticket ${t.numero} · FLITO` });
    expect(c!.html + c!.text).not.toMatch(/engano|Persona Cliente|Sale un error/);
    expect(await drenar()).toEqual([]);
    expect(await cola(tx)).toEqual([{ plantilla: 'creado', estado: 'enviado', intentos: 1, ultimo_codigo: null }]);
  }));

  it('el avance solo sale si quien responde lo pide; resolver siempre avisa, y un doble clic no lo repite', () => conMundo(async ({ crear, ana, version }) => {
    const t = await crear();
    await drenar();
    await G.responderTicket(t.id, { version: 1, mensajePublico: 'Lo revisamos' }, ana);
    expect(await drenar()).toEqual([]);
    await G.responderTicket(t.id, { version: 2, mensajePublico: 'Ya casi <b>', avisarCliente: true }, ana);
    const [avance] = await drenar();
    expect(avance!.subject).toBe(`Avance de su ticket ${t.numero} · FLITO`);
    expect(avance!.html).toContain('Ya casi &lt;b&gt;');
    expect(avance!.html).not.toContain('<b>');
    const v = await version(t);
    await G.resolverTicket(t.id, { version: v, mensajePublico: 'Quedó corregido', notaInterna: 'era el caché' }, ana);
    expect(await falla(G.resolverTicket(t.id, { version: v, mensajePublico: 'Quedó corregido' }, ana))).toMatchObject({ codigo: 'ticket_cambio' });
    const resueltos = await drenar();
    expect(resueltos.map((e) => e.subject)).toEqual([`Resolvimos su ticket ${t.numero} · FLITO`]);
    expect(resueltos[0]!.text).toContain('Quedó corregido');
    expect(resueltos[0]!.text).not.toContain('caché');
  }));

  it('si lo reabren antes de que salga, «Resuelto» no se envía', () => conMundo(async ({ tx, crear, ana }) => {
    const t = await crear();
    await drenar();
    await G.resolverTicket(t.id, { version: 1, mensajePublico: 'Listo' }, ana);
    await G.reabrirTicket(t.id, { version: 2, motivo: 'volvió' }, ana);
    expect(await drenar()).toEqual([]);
    expect((await cola(tx)).find((c) => c.plantilla === 'resuelto')).toMatchObject({ estado: 'omitido', ultimo_codigo: 'ya_no_aplica' });
  }));

  it('sin dominios, sin servidor o sin remitente no se toma ninguna fila ni se gasta un intento', () => conMundo(async ({ tx, crear }) => {
    await crear();
    const intacta = [{ plantilla: 'creado', estado: 'pendiente', intentos: 0, ultimo_codigo: null }];
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = [];
    expect(await Q.drenarCorreos('p')).toBeNull();
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = '*';
    correo.configurado = false;
    expect(await Q.drenarCorreos('p')).toBeNull();
    correo.configurado = true;
    await Q.editarAjustesCorreo({ remitente: null });
    expect(await Q.drenarCorreos('p')).toBeNull();
    expect(correo.enviar).not.toHaveBeenCalled();
    expect(await cola(tx)).toEqual(intacta);
    // Se quedó sin configurar justo al enviar: devuelve el intento.
    await Q.editarAjustesCorreo({ remitente: 'soporte@flit.test' });
    correo.enviar.mockResolvedValue({ ok: false, code: 'smtp_no_config' });
    await Q.drenarCorreos('p');
    expect(await cola(tx)).toEqual([{ ...intacta[0], ultimo_codigo: 'smtp_no_config' }]);
  }));

  it('con dominios de prueba solo escribe a ellos; lo demás queda omitido y no invalida el enlace que ya tenía', () => conMundo(async ({ tx, crear, asignar, oscar, ana, version }) => {
    const t = await crear();
    await asignar(t, oscar);
    const token = await enlaceDe();
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = ['otro.test'];
    await G.clasificarTicket(t.id, { version: await version(t), prioridad: 'alta' }, ana);
    expect(await drenar()).toEqual([]);
    expect((await cola(tx)).find((c) => c.plantilla === 'cambio')).toMatchObject({ estado: 'omitido', ultimo_codigo: 'dominio_no_permitido' });
    expect((await E.abrirEnlace(token)).numero).toBe(t.numero);
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = ['taller.test'];
    await G.cambiarEstadoTicket(t.id, { version: await version(t), estado: 'en_espera', motivoEspera: 'tercero' }, ana);
    const [cambio] = await drenar();
    expect(cambio).toMatchObject({ to: 'oscar@taller.test' });
    expect(cambio!.text).toContain('pasó a «En espera»');
    expect(await falla(E.abrirEnlace(token))).toEqual(NO_VALIDO); // El correo nuevo trae otro enlace.
    expect((await E.abrirEnlace(tokenDe(cambio!))).numero).toBe(t.numero);
  }));

  it('un fallo del servidor se reintenta con espera creciente y al quinto queda en error', () => conMundo(async ({ tx, crear }) => {
    await crear();
    correo.enviar.mockResolvedValue({ ok: false, code: 'error_smtp', error: 'rechazó persona@cliente.co' });
    const esperas: number[] = [];
    for (let i = 1; i <= 5; i++) {
      await Q.drenarCorreos('p');
      expect(correo.enviar).toHaveBeenCalledTimes(i);
      const [f] = await tx`SELECT estado, intentos, ultimo_codigo, extract(epoch FROM proximo_intento_en) * 1000 AS proximo FROM flito_ticket_correos`;
      expect(f).toMatchObject({ estado: i < 5 ? 'pendiente' : 'error', intentos: i, ultimo_codigo: 'error_smtp' });
      if (i < 5) esperas.push(Math.round((Number(f!.proximo) - Date.now()) / 60_000));
      await Q.drenarCorreos('p'); // Todavía no toca.
      expect(correo.enviar).toHaveBeenCalledTimes(i);
      await tx`UPDATE flito_ticket_correos SET proximo_intento_en = now() - interval '1 second', tomado_en = now() - interval '1 hour'`;
    }
    expect(esperas).toEqual([1, 5, 30, 120]);
  }));

  it('un proceso que muere deja la fila apartada; al vencer el plazo vuelve, y si era el último intento queda en error', () => conMundo(async ({ tx, crear }) => {
    await crear();
    expect((await Q.tomarCorreo('uno'))?.intentos).toBe(1);
    expect(await Q.tomarCorreo('dos')).toBeNull();
    await tx`UPDATE flito_ticket_correos SET proximo_intento_en = now() - interval '1 second'`;
    expect((await Q.tomarCorreo('dos'))?.intentos).toBe(2);
    await tx`UPDATE flito_ticket_correos SET proximo_intento_en = now() - interval '1 second', intentos = 5`;
    expect(await drenar()).toEqual([]);
    expect(await cola(tx)).toMatchObject([{ estado: 'error', ultimo_codigo: 'sin_confirmar' }]);
  }));

  it('no pasa de 25 por minuto', () => conMundo(async ({ tx, crear }) => {
    const t = await crear();
    await tx`INSERT INTO flito_ticket_correos (clave, plantilla, destinatario, ticket_id) SELECT 'm' || n, 'creado', 'cliente', ${t.id} FROM generate_series(1, 30) n`;
    expect(await drenar()).toHaveLength(25);
    expect(await drenar()).toHaveLength(0);
    await tx`UPDATE flito_ticket_correos SET tomado_en = tomado_en - interval '61 seconds'`;
    expect(await drenar()).toHaveLength(6);
  }));

  it('diez «Creado» por hora a la misma dirección; el resto se omite', () => conMundo(async ({ tx, crear }) => {
    for (let i = 0; i < 12; i++) await crear();
    await tx`UPDATE flito_ticket_correos c SET creado_en = now() - n * interval '1 minute' FROM (SELECT id, row_number() OVER () AS n FROM flito_ticket_correos) x WHERE x.id = c.id`;
    expect(await drenar()).toHaveLength(10);
    expect((await cola(tx)).filter((c) => c.ultimo_codigo === 'tope_direccion')).toHaveLength(2);
  }));
});

describe.skipIf(!URL_BASE)('centinela de filtración (§9.1)', () => {
  it('ninguna marca interna sale por la API de sistemas ni en un correo al cliente', () => conMundo(async ({ tx, ana, flit2, version }) => {
    const marca = (n: string) => `MARCA-${n}`;
    const responsable = await externo(marca('responsable'), 'marca-correo@taller.test', ana);
    const origen = { credencialId: randomUUID(), sistemaId: flit2, esCanal: false, limitePorMinuto: 10, alcances: [] };
    await tx`INSERT INTO flito_ticket_credenciales (id, sistema_id, etiqueta, pista, secreto_hash, alcances, vence_en, creada_por_id)
      VALUES (${origen.credencialId}, ${flit2}, 'p', 'abcd', ${'a'.repeat(64)}, ARRAY['tickets:crear'], now() + interval '1 day', ${ana})`;
    const t = await Api.crearDesdeSistema(origen, randomUUID(), {
      titulo: 'Título público', detalle: marca('detalle-del-caso'), reportante: { nombre: 'Cliente', correo: 'cliente@cliente.co' },
    });
    const [area] = await tx`INSERT INTO flito_ticket_areas (codigo, nombre) VALUES ('marca_area', ${marca('area')}) RETURNING id`;
    const [tipo] = await tx`INSERT INTO flito_ticket_tipos (codigo, nombre) VALUES ('marca_tipo', ${marca('tipo')}) RETURNING id`;
    await G.asignarTicket(t.id, { version: await version(t), asignableId: responsable, mensaje: marca('instruccion') }, ana);
    await G.clasificarTicket(t.id, {
      version: await version(t), areaId: area!.id, tipoId: tipo!.id, prioridad: 'alta', referencias: [{ tipo: 'otro', valor: marca('referencia') }],
    }, ana);
    await G.anotarTicket(t.id, { nota: marca('nota') }, ana);
    const interno = await E.responderConEnlace(await E.abrirEnlace(await enlaceDe()), marca('respuesta-asignado'));
    expect(interno.respuestaId).toBeTruthy();
    await G.responderTicket(t.id, { version: await version(t), mensajePublico: 'Avance público', avisarCliente: true }, ana);
    await G.resolverTicket(t.id, { version: await version(t), mensajePublico: 'Solución pública', notaInterna: marca('nota-al-resolver') }, ana);
    await G.reabrirTicket(t.id, { version: await version(t), motivo: marca('motivo') }, ana);
    await G.resolverTicket(t.id, { version: await version(t), mensajePublico: 'Solución final' }, ana);
    await tx`UPDATE flito_ticket_correos SET estado = 'pendiente', intentos = 0, enviado_en = NULL, proximo_intento_en = now() WHERE destinatario = 'cliente'`;
    const alCliente = (await drenar()).filter((e) => e.to === 'cliente@cliente.co');
    // Los cuatro correos que puede recibir: sin ellos la búsqueda de abajo no probaría nada.
    expect(alCliente.map((e) => e.subject.split(' ')[0]).sort()).toEqual(['Avance', 'Recibimos', 'Resolvimos', 'Resolvimos']);
    const salida = JSON.stringify([alCliente, await Api.consultarTicket(origen, t.numero)]);
    expect(salida).not.toMatch(/MARCA|marca[-_]|Alta|Ana Prueba/);
  }));
});

describe.skipIf(!URL_BASE)('enlace del asignado', () => {
  it('el token solo existe en el correo: en la base queda su hash, y vence a los 30 días del envío', () => conMundo(async ({ tx, crear, asignar, oscar }) => {
    const t = await crear();
    await asignar(t, oscar);
    expect((await tx`SELECT token_hash FROM flito_ticket_enlaces`)[0]!.token_hash).toBeNull();
    const token = await enlaceDe();
    const [e] = await tx`SELECT to_jsonb(e.*)::text AS todo, round(extract(epoch FROM vence_en - emitido_en) / 86400) AS dias FROM flito_ticket_enlaces e`;
    expect(e!.todo).not.toContain(token);
    expect(Number(e!.dias)).toBe(30);
  }));

  it('inexistente, reasignado, resuelto, desactivado, vinculado, con permiso y revocado a mano dan el MISMO 404; vencido, 410', () => conMundo(async (m) => {
    const { tx, crear, asignar, oscar, pia, ana, version } = m;
    const preparado = async () => { const t = await crear(); await asignar(t, oscar); return { t, token: await enlaceDe() }; };
    const nada = await falla(E.abrirEnlace('A'.repeat(43)));
    expect(nada).toEqual(NO_VALIDO);
    expect(await falla(E.abrirEnlace('corto'))).toEqual(nada);

    const vence = await preparado();
    await tx`UPDATE flito_ticket_enlaces SET vence_en = now() - interval '1 minute' WHERE ticket_id = ${vence.t.id}`;
    expect(await falla(E.abrirEnlace(vence.token))).toMatchObject({ status: 410, codigo: 'enlace_vencido' });

    const re = await preparado();
    await asignar(re.t, pia);
    expect(await falla(E.abrirEnlace(re.token))).toEqual(nada);
    const res = await preparado();
    await G.resolverTicket(res.t.id, { version: await version(res.t), mensajePublico: 'Listo' }, ana);
    expect(await falla(E.abrirEnlace(res.token))).toEqual(nada);
    await G.reabrirTicket(res.t.id, { version: await version(res.t), motivo: 'volvió' }, ana);
    expect(await falla(E.abrirEnlace(res.token))).toEqual(nada); // Reabrir no lo revive.
    const mano = await preparado();
    await G.revocarEnlace(mano.t.id);
    expect(await falla(E.abrirEnlace(mano.token))).toEqual(nada);
    await G.cambiarEstadoTicket(mano.t.id, { version: await version(mano.t), estado: 'en_espera', motivoEspera: 'otro' }, ana);
    expect(await drenar()).toEqual([]); // Revocado a mano: los avisos siguientes no le devuelven el acceso.

    const vinc = await preparado();
    const eventos = JSON.stringify(await S.leerBitacora(vinc.t.id, 0, 200));
    const cuenta = await usuario(tx, 'Óscar Externo', 'oscar@taller.test', 'auditor');
    await D.vincularAsignable(oscar, cuenta, ana);
    expect(await falla(E.abrirEnlace(vinc.token))).toEqual(nada);
    await drenar(); // Los que le llegan a su cuenta.
    expect(JSON.stringify(await S.leerBitacora(vinc.t.id, 0, 200))).toBe(eventos);

    // Con cuenta y sin permiso sigue recibiendo enlace; el día que le dan el permiso, deja de servir y no revive.
    const per = await preparado();
    expect((await E.abrirEnlace(per.token)).usuarioId).toBe(cuenta);
    await tx`UPDATE users SET role = 'admin' WHERE id = ${cuenta}`;
    expect(await falla(E.abrirEnlace(per.token))).toEqual(nada);
    await tx`UPDATE users SET role = 'auditor' WHERE id = ${cuenta}`;
    expect(await falla(E.abrirEnlace(per.token))).toEqual(nada);

    const baja = await preparado();
    await D.editarAsignable(oscar, { activo: false });
    expect(await falla(E.abrirEnlace(baja.token))).toEqual(nada);
    await D.editarAsignable(oscar, { activo: true });
    expect(await falla(E.abrirEnlace(baja.token))).toEqual(nada);
  }));

  it('reasignar con el correo en cola no le escribe a la persona anterior', () => conMundo(async ({ tx, crear, asignar, oscar, pia }) => {
    const t = await crear();
    await asignar(t, oscar);
    await asignar(t, pia);
    expect((await drenar()).map((e) => e.to).sort()).toEqual(['persona@cliente.co', 'pia@taller.test']);
    expect((await cola(tx)).filter((c) => c.estado === 'omitido')).toMatchObject([{ plantilla: 'asignado', ultimo_codigo: 'otro_responsable' }]);
    // De vuelta al primero: solo sale el de la asignación vigente.
    await asignar(t, oscar);
    await asignar(t, pia);
    await asignar(t, oscar);
    expect((await drenar()).map((e) => e.to)).toEqual(['oscar@taller.test']);
  }));

  it('ve el caso, lo público y lo suyo; nunca notas, archivos del equipo o de otro asignado, ni quién reportó', () => conMundo(async ({ tx, crear, asignar, oscar, pia, ana, version }) => {
    const t = await crear({ reportante: { nombre: 'NO-nombre', correo: 'no-correo@cliente.co', telefono: '3000000000' } });
    await asignar(t, pia, 'NO-instruccion-de-pia');
    const dePia = await E.abrirEnlace(await enlaceDe());
    const rPia = await E.responderConEnlace(dePia, 'NO-respuesta-de-pia');
    await E.adjuntarConEnlace(dePia, rPia.respuestaId, pdf('NO-de-pia'));
    await asignar(t, oscar, 'Revise el servicio');
    await G.anotarTicket(t.id, { nota: 'NO-nota' }, ana);
    await G.responderTicket(t.id, { version: await version(t), mensajePublico: 'Lo estamos viendo' }, ana);
    const ticket = { id: t.id, numero: t.numero };
    await Adj.guardarAdjunto(ticket, pdf('NO-del-equipo'), { origen: 'consola', actor: { tipo: 'usuario', usuarioId: ana } });
    const delCliente = await Adj.guardarAdjunto(ticket, pdf('del-cliente'), { origen: 'flito', actor: { tipo: 'usuario', usuarioId: ana } });
    const x = await E.abrirEnlace(await enlaceDe());
    const r = await E.responderConEnlace(x, 'Ya lo reinicié');
    expect(await E.adjuntarConEnlace(x, r.respuestaId, pdf('mio'))).toEqual({ repetido: false });
    // Aquí `now()` no avanza: sin esto los dos empatan en `creado_en` y el orden lo decide el uuid.
    await tx`UPDATE flito_ticket_adjuntos SET creado_en = creado_en - interval '1 minute' WHERE id = ${delCliente.id}`;

    const visto = await E.consultarEnlace(x);
    expect(visto).toMatchObject({
      numero: t.numero, titulo: 'No abre el SOAT', estado: 'en_gestion', sistema: 'FLITO', instruccion: 'Revise el servicio',
      adjuntos: [{ nombre: 'del-cliente.pdf', de: 'quien_reporta' }, { nombre: 'mio.pdf', de: 'usted' }].map((a) => expect.objectContaining(a)),
      respuestas: [{ de: 'equipo', texto: 'Lo estamos viendo' }, { de: 'usted', texto: 'Ya lo reinicié' }].map((a) => expect.objectContaining(a)),
    });
    expect(JSON.stringify(visto)).not.toMatch(/NO-|no-correo|3000000000|Ana Prueba/);

    const todos = (await S.leerTicket({ id: t.id })).adjuntos;
    expect(todos).toHaveLength(4);
    for (const a of todos) {
      const abre = E.descargarConEnlace(x, a.id);
      if (a.id === delCliente.id || a.nombre === 'mio.pdf') expect((await abre).nombre).toBe(a.nombre);
      else expect((await falla(abre)).codigo, a.nombre!).toBe('no_encontrado');
    }
  }));

  it('corregir el correo, cambiarlo en Usuarios o vincular la cuenta: el anterior deja de servir y llega otro, salvo desde Usuarios', () => conMundo(async ({ tx, crear, asignar, oscar, ana }) => {
    const t = await crear();
    await asignar(t, oscar);
    const primero = await enlaceDe();
    await D.editarAsignable(oscar, { correo: 'oscar.bien@taller.test' });
    expect(await falla(E.abrirEnlace(primero))).toEqual(NO_VALIDO);
    const [corregido] = await drenar();
    expect(corregido!.to).toBe('oscar.bien@taller.test');
    expect((await E.abrirEnlace(tokenDe(corregido!))).numero).toBe(t.numero);

    const cuenta = await usuario(tx, 'Óscar Externo', 'oscar.cuenta@taller.test', 'auditor');
    await D.vincularAsignable(oscar, cuenta, ana);
    expect(await falla(E.abrirEnlace(tokenDe(corregido!)))).toEqual(NO_VALIDO);
    const [aSuCuenta] = await drenar();
    expect(aSuCuenta!.to).toBe('oscar.cuenta@taller.test');
    expect((await E.abrirEnlace(tokenDe(aSuCuenta!))).usuarioId).toBe(cuenta);
    expect((await tx`SELECT count(*)::int AS n FROM flito_ticket_enlaces`)[0]!.n).toBe(1);

    await tx`UPDATE users SET email = 'oscar.otra@taller.test' WHERE id = ${cuenta}`;
    expect(await falla(E.abrirEnlace(tokenDe(aSuCuenta!)))).toEqual(NO_VALIDO);
    expect(await drenar()).toEqual([]);
  }));

  it('un correo que no sale no mata el enlace: vigente sigue sirviendo, vencido sigue vencido', () => conMundo(async ({ tx, crear, asignar, oscar, ana, version }) => {
    const t = await crear();
    await asignar(t, oscar);
    const token = await enlaceDe();
    correo.enviar.mockResolvedValue({ ok: false, code: 'error_smtp' });
    await G.clasificarTicket(t.id, { version: await version(t), prioridad: 'alta' }, ana);
    expect(await drenar()).toHaveLength(1);
    expect((await E.abrirEnlace(token)).numero).toBe(t.numero);
    await tx`UPDATE flito_ticket_enlaces SET vence_en = now() - interval '1 minute'`;
    await E.renovarEnlace(token);
    expect(await drenar()).toHaveLength(1);
    expect(await falla(E.abrirEnlace(token))).toMatchObject({ status: 410, codigo: 'enlace_vencido' });
  }));

  it('tras cuatro fallos, corregir el correo o reenviar lo saca ya con todos sus intentos, y reenviar mata el anterior', () => conMundo(async ({ tx, crear, asignar, oscar }) => {
    const t = await crear();
    await asignar(t, oscar);
    const token = await enlaceDe();
    const cuatroFallos = async () => {
      correo.enviar.mockResolvedValue({ ok: false, code: 'error_smtp' });
      for (let i = 0; i < 4; i++) {
        await drenar();
        await tx`UPDATE flito_ticket_correos SET proximo_intento_en = now() WHERE estado = 'pendiente' AND intentos < 4`;
      }
      correo.enviar.mockResolvedValue({ ok: true, messageId: '<1@flit.test>' });
      expect(await drenar()).toEqual([]);
      expect(await tx`SELECT intentos FROM flito_ticket_correos WHERE estado = 'pendiente'`).toEqual([{ intentos: 4 }]);
    };
    const ultimo = async () => (await tx`SELECT count(*) FILTER (WHERE plantilla = 'asignado')::int AS n, max(intentos) AS intentos FROM flito_ticket_correos`)[0];

    await G.reenviarEnlace(t.id); // Uno emitido de nuevo: el primero ya no sirve.
    expect(await falla(E.abrirEnlace(token))).toEqual(NO_VALIDO);
    await cuatroFallos();
    await D.editarAsignable(oscar, { correo: 'oscar.bien@taller.test' });
    const [corregido] = await drenar();
    expect(corregido!.to).toBe('oscar.bien@taller.test');
    expect(await ultimo()).toEqual({ n: 2, intentos: 1 });

    // Uno que sí sirve, con otro correo del mismo enlace que no logra salir.
    await tx`INSERT INTO flito_ticket_correos (clave, plantilla, destinatario, ticket_id, asignable_id, enlace_id)
      SELECT 'otro', 'asignado', 'asignado', ticket_id, asignable_id, id FROM flito_ticket_enlaces WHERE revocado_en IS NULL`;
    await cuatroFallos();
    expect((await E.abrirEnlace(tokenDe(corregido!))).numero).toBe(t.numero);
    await G.reenviarEnlace(t.id);
    await G.reenviarEnlace(t.id);
    expect(await falla(E.abrirEnlace(tokenDe(corregido!)))).toEqual(NO_VALIDO);
    const reenviados = await drenar();
    expect(reenviados).toHaveLength(1);
    expect((await E.abrirEnlace(tokenDe(reenviados[0]!))).numero).toBe(t.numero);
    expect(await ultimo()).toEqual({ n: 3, intentos: 1 });
  }));

  it('responder es interno, no cambia el estado y avisa a quien lo asignó; un archivo por respuesta', () => conMundo(async ({ tx, crear, asignar, oscar, ana, beto }) => {
    const t = await crear();
    await asignar(t, oscar);
    const x = await E.abrirEnlace(await enlaceDe());
    const r = await E.responderConEnlace(x, 'Listo');
    const evento = (await S.leerBitacora(t.id, 0, 200)).eventos.at(-1);
    expect(evento).toMatchObject({ tipo: 'nota_interna', visibilidad: 'interna', texto: 'Listo', actor: { tipo: 'asignable', nombre: 'Óscar Externo' } });
    expect((await S.leerTicket({ id: t.id }))).toMatchObject({ estado: 'en_gestion', version: 2 });
    expect((await listarAvisosNoVistos(ana, 'ticket_respuesta')).avisos).toMatchObject([{ refTipo: 'ticket', refId: t.id, numero: t.numero }]);
    expect((await listarAvisosNoVistos(beto)).avisos).toEqual([]);
    expect(await drenar()).toEqual([]); // Interno: al cliente no le llega.

    expect(await E.adjuntarConEnlace(x, r.respuestaId, pdf('uno'))).toEqual({ repetido: false });
    expect(await E.adjuntarConEnlace(x, r.respuestaId, pdf('uno'))).toEqual({ repetido: true });
    expect(await falla(E.adjuntarConEnlace(x, r.respuestaId, pdf('dos')))).toMatchObject({ status: 409, codigo: 'respuesta_con_archivo' });
    expect(await falla(E.exigirRespuestaPropia(x, evento!.operacionId))).toEqual(NO_VALIDO);

    // Quien lo asignó ya no está en el equipo: le llega a todo el equipo.
    await tx`UPDATE users SET active = false WHERE id = ${ana}`;
    await E.responderConEnlace(x, 'Otra cosa');
    expect((await listarAvisosNoVistos(beto, 'ticket_respuesta')).noVistos).toBe(1);
  }));

  it('renovar: solo uno vencido, solo al correo registrado y tres veces al día', () => conMundo(async ({ tx, crear, asignar, oscar }) => {
    const t = await crear();
    await asignar(t, oscar);
    const token = await enlaceDe();
    expect(await falla(E.renovarEnlace(token))).toMatchObject({ status: 409, codigo: 'enlace_vigente' });
    await tx`UPDATE flito_ticket_enlaces SET vence_en = now() - interval '1 minute'`;
    for (let i = 0; i < 3; i++) await E.renovarEnlace(token);
    expect(await falla(E.renovarEnlace(token))).toMatchObject({ status: 429, codigo: 'renovaciones_agotadas' });
    const nuevos = await drenar();
    expect(nuevos.map((e) => e.to)).toEqual(Array(3).fill('oscar@taller.test'));
    expect(await falla(E.renovarEnlace(token))).toEqual(NO_VALIDO); // Ya lo reemplazó el nuevo.
    expect((await E.abrirEnlace(tokenDe(nuevos.at(-1)!))).numero).toBe(t.numero);
    await tx`UPDATE flito_ticket_enlaces SET vence_en = now() - interval '1 minute'`;
    await G.revocarEnlace(t.id);
    expect(await falla(E.renovarEnlace(tokenDe(nuevos.at(-1)!)))).toEqual(NO_VALIDO);
  }));

  it('reenviar mata el anterior y un doble clic no encola dos; no aplica a quien entra con su cuenta', () => conMundo(async ({ tx, crear, asignar, oscar, ana, beto }) => {
    const t = await crear();
    expect(await falla(G.reenviarEnlace(t.id))).toMatchObject({ codigo: 'sin_responsable' });
    await asignar(t, oscar);
    const viejo = await enlaceDe();
    await G.reenviarEnlace(t.id);
    await G.reenviarEnlace(t.id);
    expect(await falla(E.abrirEnlace(viejo))).toEqual(NO_VALIDO);
    const correos = await drenar();
    expect(correos).toHaveLength(1);
    expect((await E.abrirEnlace(tokenDe(correos[0]!))).numero).toBe(t.numero);
    const conCuenta = (await D.crearAsignable({ usuarioId: beto }, ana)).id;
    await asignar(t, conCuenta);
    expect(await falla(G.reenviarEnlace(t.id))).toMatchObject({ codigo: 'responsable_con_acceso' });
    expect((await tx`SELECT count(*)::int AS n FROM flito_ticket_enlaces WHERE revocado_en IS NULL`)[0]!.n).toBe(1);
  }));
});

describe.skipIf(!URL_BASE)('campana', () => {
  it('el responsable con acceso recibe campana y correo a la consola, sin enlace; nadie recibe lo que hizo él mismo', () => conMundo(async ({ tx, crear, asignar, ana, beto, version }) => {
    await tx`UPDATE users SET email = 'beto@flit.test' WHERE id = ${beto}`;
    const deBeto = (await D.crearAsignable({ usuarioId: beto }, ana)).id;
    const t = await crear();
    await drenar();
    await asignar(t, deBeto, 'Mírelo');
    const avisos = async (u: number) => (await listarAvisosNoVistos(u)).avisos.map((a) => a.tipo).sort();
    expect(await avisos(beto)).toEqual(['ticket_asignado']);
    const [c] = await drenar();
    expect(c).toMatchObject({ to: 'beto@flit.test' });
    expect(c!.text).toContain(`/flito/soporte/tickets/${t.numero}`);
    expect(c!.text).not.toContain('/soporte/asignado#');

    await G.clasificarTicket(t.id, { version: await version(t), prioridad: 'alta' }, beto); // Lo hizo él.
    await G.anotarTicket(t.id, { nota: 'mía' }, beto);
    expect(await avisos(beto)).toEqual(['ticket_asignado']);
    expect(await drenar()).toEqual([]);

    await G.anotarTicket(t.id, { nota: 'de Ana' }, ana); // Nota: solo campana.
    expect(await avisos(beto)).toEqual(['ticket_asignado', 'ticket_cambio']);
    expect(await drenar()).toEqual([]);
    await G.clasificarTicket(t.id, { version: await version(t), prioridad: 'baja' }, ana);
    const [cambio] = await drenar();
    expect(cambio!.text).toContain('cambió a «Baja»');
    await G.clasificarTicket(t.id, { version: await version(t), referencias: [{ tipo: 'otro', valor: 'x' }] }, ana); // Ni estado ni prioridad.
    expect(await avisos(beto)).toEqual(['ticket_asignado', 'ticket_cambio', 'ticket_cambio']);
    expect(await avisos(ana)).toEqual([]);

    // Tomarlo uno mismo no avisa a nadie.
    const otro = await crear();
    await drenar();
    await G.asignarTicket(otro.id, { version: 1, aMi: true }, beto);
    expect(await avisos(beto)).toHaveLength(3);
    expect(await drenar()).toEqual([]);
  }));

  it('tickets nuevos: un aviso cada 10 minutos con la cantidad, sin contar los propios y sin repetirse', () => conMundo(async ({ tx, crear, ana, beto, alta }) => {
    const auditor = await usuario(tx, 'Auditor', null, 'auditor');
    await crear();
    await crear();
    const deBeto = await S.crearDesdeConsola(alta(), beto);
    const [{ ventana }] = await tx`SELECT extract(epoch FROM now()) * 1000 AS ventana` as unknown as [{ ventana: string }];
    const fin = (Math.floor(Number(ventana) / 600_000) + 1) * 600_000;
    expect(await V.avisarTicketsNuevos(new Date(fin + 30_000))).toBe(0); // Falta la gracia.
    await V.avisarTicketsNuevos(new Date(fin + 60_000));
    V.reiniciarVentanas(); // Otro proceso, o este tras reiniciar.
    await V.avisarTicketsNuevos(new Date(fin + 90_000));
    expect((await listarAvisosNoVistos(ana)).avisos).toMatchObject([{ tipo: 'tickets_nuevos', cantidad: 1, refId: deBeto.id, numero: deBeto.numero }]);
    expect((await listarAvisosNoVistos(beto)).avisos).toMatchObject([{ tipo: 'tickets_nuevos', cantidad: 2, refId: null, numero: null }]);
    expect((await listarAvisosNoVistos(auditor)).avisos).toEqual([]);
  }));
});

describe.skipIf(!URL_BASE)('lo que muestra la ficha', () => {
  const ficha = async (id: string) => {
    const { correos, enlace, responsable } = await S.leerTicket({ id });
    return { cliente: correos.cliente && [correos.cliente.plantilla, correos.cliente.estado, correos.cliente.codigo],
      responsable: correos.responsable && [correos.responsable.plantilla, correos.responsable.estado, correos.responsable.codigo],
      enlace: enlace?.estado ?? null, acceso: responsable?.acceso ?? null };
  };
  /** `creado_en` es `now()` de la transacción, igual para todos: se atrasan los que ya hay para que el siguiente sea el último. */
  const envejecer = (tx: Tx) => tx`UPDATE flito_ticket_correos SET creado_en = creado_en - interval '1 hour'`;

  it('de «sin enviar» a vigente, vencido, revocado y otra vez; y ninguno si entra con su cuenta o el ticket se resolvió', () => conMundo(async ({ tx, crear, asignar, ana, beto, oscar, version }) => {
    const t = await crear();
    expect(await ficha(t.id)).toEqual({ cliente: ['creado', 'esperando', null], responsable: null, enlace: null, acceso: null });
    await asignar(t, oscar);
    expect(await ficha(t.id)).toEqual({ cliente: ['creado', 'esperando', null], responsable: ['asignado', 'esperando', null], enlace: 'sin_enviar', acceso: 'sin_cuenta' });
    await drenar();
    expect(await ficha(t.id)).toEqual({ cliente: ['creado', 'enviado', null], responsable: ['asignado', 'enviado', null], enlace: 'vigente', acceso: 'sin_cuenta' });
    const { enlace } = await S.leerTicket({ id: t.id });
    expect(new Date(enlace!.venceEn!).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);

    await tx`UPDATE flito_ticket_enlaces SET emitido_en = now() - interval '40 days', vence_en = now() - interval '10 days' WHERE revocado_en IS NULL`;
    expect((await ficha(t.id)).enlace).toBe('vencido');
    await G.revocarEnlace(t.id);
    expect((await ficha(t.id)).enlace).toBe('revocado');
    await envejecer(tx);
    await G.reenviarEnlace(t.id);
    expect(await ficha(t.id)).toMatchObject({ enlace: 'sin_enviar', responsable: ['asignado', 'esperando', null] });

    await envejecer(tx);
    const idBeto = (await D.crearAsignable({ usuarioId: beto }, ana)).id;
    await asignar(t, idBeto);
    expect(await ficha(t.id)).toMatchObject({ enlace: null, acceso: 'con_acceso', responsable: ['asignado', 'esperando', 'sin_correo'] });
    await asignar(t, oscar);
    await G.resolverTicket(t.id, { version: await version(t), mensajePublico: 'Listo' }, ana);
    expect(await ficha(t.id)).toMatchObject({ enlace: null, acceso: 'sin_cuenta' });
  }));

  it('el que cambió de correo en Usuarios: el enlace que tenía aparece como revocado', () => conMundo(async ({ tx, crear, asignar, ana }) => {
    const sinVer = await usuario(tx, 'Sin Consola', 'antes@flit.test', 'auditor');
    const t = await crear();
    await asignar(t, (await D.crearAsignable({ usuarioId: sinVer }, ana)).id);
    await drenar();
    expect(await ficha(t.id)).toMatchObject({ acceso: 'sin_acceso', enlace: 'vigente' });
    await tx`UPDATE users SET email = 'despues@flit.test' WHERE id = ${sinVer}`;
    expect((await ficha(t.id)).enlace).toBe('revocado');
  }));

  it('un correo que no salió se ve, con su código y sin la dirección ni el mensaje del servidor', () => conMundo(async ({ crear, asignar, oscar }) => {
    const t = await crear();
    env.TICKETS_CORREO_DOMINIOS_PRUEBA = ['taller.test'];
    expect((await ficha(t.id)).cliente).toEqual(['creado', 'esperando', 'dominio_no_permitido']);
    await asignar(t, oscar);
    correo.enviar.mockResolvedValue({ ok: false, code: 'error_smtp', error: '550 oscar@taller.test' });
    await drenar();
    const { correos } = await S.leerTicket({ id: t.id });
    expect(correos).toEqual({
      mensajes: [],
      cliente: { plantilla: 'creado', estado: 'no_salio', codigo: 'dominio_no_permitido', fecha: expect.any(String) },
      responsable: { plantilla: 'asignado', estado: 'esperando', codigo: 'error_envio', fecha: expect.any(String) },
    });
    correo.configurado = false;
    expect((await ficha(t.id)).responsable).toEqual(['asignado', 'esperando', 'envio_apagado']);
  }));

  it('cada mensaje al cliente dice qué pasó con su correo, con el `id` que trae la bitácora; el que no lo pidió no está', () => conMundo(async ({ tx, crear, ana, version }) => {
    const t = await crear();
    await drenar();
    const responder = async (mensajePublico: string, avisarCliente?: boolean) =>
      G.responderTicket(t.id, { version: await version(t), mensajePublico, avisarCliente }, ana);
    await responder('Uno', true);
    await tx`UPDATE flito_ticket_correos SET intentos = ${Q.INTENTOS_MAX - 1} WHERE estado = 'pendiente'`;
    correo.enviar.mockResolvedValueOnce({ ok: false, code: 'error_smtp', error: '550 persona@cliente.co' });
    await drenar();
    await envejecer(tx);
    await responder('Dos', true);
    await drenar();
    await envejecer(tx);
    await responder('Tres');
    await G.resolverTicket(t.id, { version: await version(t), mensajePublico: 'Cuatro' }, ana);

    const { correos } = await S.leerTicket({ id: t.id });
    const textos = new Map((await S.leerBitacora(t.id, 0, 200)).eventos.map((x) => [x.id, x.texto]));
    expect(correos.mensajes.map((m) => [textos.get(m.eventoId), m.plantilla, m.estado, m.codigo])).toEqual([
      ['Cuatro', 'resuelto', 'esperando', null], ['Dos', 'avance', 'enviado', null], ['Uno', 'avance', 'no_salio', 'error_envio'],
    ]);
    expect(correos.cliente).toMatchObject({ plantilla: 'resuelto', estado: 'esperando' });
    expect(JSON.stringify(correos)).not.toMatch(/@|550/);
  }));

  it('la vista previa es el correo que sale después y no deja nada escrito', () => conMundo(async ({ tx, crear, ana }) => {
    const t = await crear();
    await drenar();
    const mensajePublico = 'Ya quedó.\n\n<b>Pruebe</b> de nuevo';
    const cuantos = async () => (await tx`SELECT (SELECT count(*) FROM flito_ticket_correos)::int AS c, (SELECT count(*) FROM flito_ticket_eventos)::int AS e,
      (SELECT count(*) FROM flito_ticket_textos)::int AS x, (SELECT version FROM flito_tickets WHERE id = ${t.id}) AS v`)[0];
    const antes = await cuantos();
    const vista = await vistaDelCorreo(t.id, { plantilla: 'resuelto', mensajePublico });
    expect(await cuantos()).toEqual(antes);
    await G.resolverTicket(t.id, { version: 1, mensajePublico }, ana);
    const [c] = await drenar();
    expect(c).toMatchObject({ to: vista.para, subject: vista.asunto, text: vista.texto });
  }));
});
