// Épica #15202 (ADR-0069) — lo que se decide sin base: transiciones, estado público, nombres de módulo, visibilidad de los eventos,
// entrada y logs. Lo que depende de PostgreSQL está en `__tests__/db/flito-tickets.pg.test.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { TICKET_ESTADO, TICKET_EVENTO_TIPO, type TicketEstado } from '@operaciones/shared-types';

vi.mock('../../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));

const { transitar, TRANSICIONES } = await import('../../../src/modules/flito-tickets/flito-tickets.estados.js');
const { estadoPublico } = await import('../../../src/modules/flito-tickets/flito-tickets.publico.js');
const { esNombreDeModulo, plegar } = await import('../../../src/modules/flito-tickets/flito-tickets.modulos.js');
const { VISIBILIDAD } = await import('../../../src/modules/flito-tickets/flito-tickets.bitacora.js');
const E = await import('../../../src/modules/flito-tickets/flito-tickets.esquemas.js');
const { REDACT_PATHS } = await import('../../../src/shared/logger.js');

const MODULO = join(__dirname, '../../../src/modules/flito-tickets');
const SQL = readFileSync(join(__dirname, '../../../src/db/migrations/0397_flito_tickets_nucleo.sql'), 'utf8');
const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const AHORA = new Date('2026-12-30T15:00:00Z');

describe('transiciones', () => {
  const PERMITIDAS = new Set([
    'nuevo>en_gestion', 'nuevo>en_espera', 'nuevo>resuelto', 'en_gestion>en_espera', 'en_gestion>resuelto',
    'en_espera>en_gestion', 'en_espera>resuelto', 'resuelto>en_gestion',
  ]);
  const pares = TICKET_ESTADO.flatMap((de) => TICKET_ESTADO.map((a) => [de, a] as const));

  it('la tabla declara exactamente las ocho del diseño (16 pares)', () => {
    expect(pares.filter(([de, a]) => TRANSICIONES[de].includes(a)).map(([de, a]) => `${de}>${a}`).sort()).toEqual([...PERMITIDAS].sort());
  });
  it.each(pares.filter(([, a]) => a !== 'nuevo'))('%s → %s', (de, a) => {
    const destino = a === 'en_espera' ? { estado: a, motivo: 'tercero' as const } : { estado: a as Exclude<TicketEstado, 'nuevo' | 'en_espera'> };
    const pasar = () => transitar({ estado: de, ciclo: 1 }, destino, AHORA);
    if (!PERMITIDAS.has(`${de}>${a}`)) { expect(pasar).toThrow(expect.objectContaining({ codigo: 'transicion_no_permitida' })); return; }
    expect(pasar()).toEqual({
      estado: a,
      motivoEspera: a === 'en_espera' ? 'tercero' : null,
      resueltoEn: a === 'resuelto' ? AHORA : null,
      ciclo: de === 'resuelto' ? 2 : 1,
    });
  });
});

describe('estado público', () => {
  it('«En espera» no se publica', () => {
    expect(TICKET_ESTADO.map((e) => [e, estadoPublico(e)])).toEqual([
      ['nuevo', 'recibido'], ['en_gestion', 'en_gestion'], ['en_espera', 'en_gestion'], ['resuelto', 'resuelto'],
    ]);
  });
});

describe('nombres de módulo', () => {
  it('mayúsculas, tildes y espacios caen en la misma clave', () => {
    for (const n of ['Liquidación ', 'LIQUIDACION', 'liquidación', '  Liquidacio\u0301n']) expect(plegar(n)).toBe('liquidacion');
    expect(plegar('Trámites   de  TRÁNSITO')).toBe('tramites de transito');
  });
  it.each(['ana@flit.co', 'Cliente 1032456789', 'Lote 123456', ' \u0301 '])('«%s» no es un módulo', (n) => expect(esNombreDeModulo(n)).toBe(false));
  it.each(['SOAT', 'Factura 12345', 'Módulo 1 2 3 4 5 6'])('«%s» sí lo es', (n) => expect(esNombreDeModulo(n)).toBe(true));
});

describe('bitácora', () => {
  it('solo cuatro tipos salen públicos, y la base los admite', () => {
    const publicos = TICKET_EVENTO_TIPO.filter((t) => VISIBILIDAD[t] === 'publica');
    expect([...publicos].sort()).toEqual(['creado', 'pregunta_cliente', 'respuesta_publica', 'resuelto']);
    const check = SQL.slice(SQL.indexOf('ck_flito_ticket_eventos_visibilidad'), SQL.indexOf('ck_flito_ticket_eventos_actor'));
    for (const t of publicos) expect(check).toContain(`'${t}'`);
    for (const t of ['nota_interna', 'asignacion', 'clasificacion', 'estado', 'adjunto']) expect(check).not.toContain(`'${t}'`);
  });
  it('centinela: solo `.bitacora.ts` escribe eventos y textos, en todo `src/`', () => {
    const src = join(__dirname, '../../../src');
    const escribe = /(insert|update|delete)\(\s*(schema\.)?flitoTicket(Eventos|Textos)\b|(INSERT INTO|UPDATE|DELETE FROM)\s+flito_ticket_(eventos|textos)\b/i;
    const culpables = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts') && escribe.test(readFileSync(join(src, f), 'utf8')));
    expect(culpables).toEqual(['modules/flito-tickets/flito-tickets.bitacora.ts']);
  });
  it('centinela: el módulo no registra en el log ningún dato del ticket', () => {
    // Solo ids, el número, huellas y nombres de error. Lo que no esté aquí no se registra sin pensarlo.
    const permitido = ['sistemaId, padreId', 'ticket: ticket.numero, err: nombreDeError(e)', 'claveHash, err: nombreDeError(e)',
      'ticket: f.numero, adjuntoId, err: nombreDeError(e)', 'credencialId: id', "ip: req.ip ?? null, requestId: req.headers['x-request-id']",
      'err: errorSinDatos(e).message, requestId, sistemaId: req.sistemaTickets?.sistemaId',
      'correoId: correo.id, plantilla: correo.plantilla, intento: correo.intentos, resultado: codigo, agotado',
      'correoId: correo.id, err: errorSinDatos(e).message', 'host: HOST_ID', 'host: HOST_ID, parte, err: errorSinDatos(e).message',
      'host: HOST_ID, sinConfigurar', 'host: HOST_ID, ...r', 'host: HOST_ID, cadaMs: LATIDO_TICKETS_MS'];
    const logs = readdirSync(MODULO).flatMap((f) => [...readFileSync(join(MODULO, f), 'utf8').matchAll(/\blog\.\w+\((?:\{ (.*?) \}, '[^'$]*'\))?/g)].map((m) => m[1]));
    expect(logs.length).toBeGreaterThan(0);
    for (const l of logs) expect(permitido).toContain(l);
  });
  it('los textos del ticket se redactan si llegan a un log', () => {
    let salida = '';
    const destino = new Writable({ write(t, _c, listo) { salida += String(t); listo(); } });
    const claves = { secreto: 'MARCA', correo: 'MARCA', detalle: 'MARCA', mensajePublico: 'MARCA', notaInterna: 'MARCA', token: 'MARCA', mensaje: 'MARCA' };
    pino({ redact: { paths: [...REDACT_PATHS], censor: '[REDACTED]' } }, destino).info({ ...claves, body: claves, req: { headers: { 'x-ticket-token': 'MARCA' } } }, 'x');
    expect(salida).not.toContain('MARCA');
    expect(salida.match(/\[REDACTED\]/g)).toHaveLength(15);
  });
});

describe('entrada', () => {
  const ALTA = {
    claveIdempotencia: 'clave-0001', sistemaId: ID, titulo: 'No abre el SOAT', detalle: 'Sale un error al abrir la pantalla.',
    reportante: { nombre: 'Ana', correo: ' ANA@Flit.co ' },
  };
  const campos = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) => r.error?.issues.map((i) => i.path.join('.'));

  it('crear: normaliza el correo y una línea; sin repetir referencias', () => {
    const r = E.crearTicketSchema.parse({
      ...ALTA, titulo: ' No   abre\nel SOAT ', referencias: [{ tipo: 'tramite', valor: '88' }, { tipo: 'tramite', valor: ' 88 ' }],
    });
    expect(r.reportante.correo).toBe('ana@flit.co');
    expect(r.titulo).toBe('No abre el SOAT');
    expect(r.referencias).toEqual([{ tipo: 'tramite', valor: '88' }]);
  });
  it.each([
    [{ titulo: 'ab' }, 'titulo'], [{ titulo: 'a'.repeat(161) }, 'titulo'], [{ detalle: 'corto' }, 'detalle'],
    [{ detalle: 'a'.repeat(8001) }, 'detalle'], [{ detalle: `con un nulo \0 dentro` }, 'detalle'], [{ sistemaId: 'x' }, 'sistemaId'],
    [{ reportante: { nombre: 'Ana', correo: 'no-es-correo' } }, 'reportante.correo'], [{ submodulo: 'Pagos' }, 'modulo'],
    [{ claveIdempotencia: 'corta' }, 'claveIdempotencia'], [{ modulo: 'a'.repeat(81) }, 'modulo'],
    [{ referencias: Array.from({ length: 11 }, (_, i) => ({ tipo: 'otro', valor: String(i) })) }, 'referencias'],
    [{ origenId: ID }, ''], [{ estado: 'resuelto' }, ''],
  ])('crear: %j → 400 en «%s»', (cambio, campo) => {
    expect(campos(E.crearTicketSchema.safeParse({ ...ALTA, ...cambio }))).toContain(campo);
  });
  it('estado: ni «Resuelto» ni «Nuevo», y esperar exige motivo; `cliente` no lo elige una persona', () => {
    const vale = (o: object) => E.estadoSchema.safeParse({ version: 1, ...o }).success;
    expect(vale({ estado: 'en_gestion' })).toBe(true);
    expect(vale({ estado: 'en_espera', motivoEspera: 'tecnologia' })).toBe(true);
    for (const malo of [{ estado: 'resuelto' }, { estado: 'nuevo' }, { estado: 'en_espera' }, { estado: 'en_espera', motivoEspera: 'cliente' },
      { estado: 'en_gestion', motivoEspera: 'otro' }]) expect(vale(malo), JSON.stringify(malo)).toBe(false);
  });
  it('toda mutación menos la nota exige `version`', () => {
    expect(E.notaSchema.safeParse({ nota: 'x' }).success).toBe(true);
    for (const [esquema, cuerpo] of [
      [E.estadoSchema, { estado: 'en_gestion' }], [E.clasificarSchema, { tipoId: null }], [E.asignarSchema, { aMi: true }],
      [E.responderSchema, { mensajePublico: 'x' }], [E.resolverSchema, { mensajePublico: 'x' }], [E.reabrirSchema, { motivo: 'x' }],
    ] as const) {
      expect(esquema.safeParse(cuerpo).success).toBe(false);
      expect(esquema.safeParse({ ...cuerpo, version: 1 }).success).toBe(true);
    }
  });
  it('resolver exige el mensaje público aunque haya nota interna', () => {
    expect(campos(E.resolverSchema.safeParse({ version: 1, notaInterna: 'causa' }))).toEqual(['mensajePublico']);
    expect(campos(E.resolverSchema.safeParse({ version: 1, mensajePublico: '   ' }))).toEqual(['mensajePublico']);
  });
  it('buscar: página acotada a 100 y sin cambios vacíos en las ediciones', () => {
    expect(E.buscarTicketsSchema.parse({})).toEqual({ pagina: 1, tamano: 25 });
    expect(E.buscarTicketsSchema.safeParse({ tamano: 101 }).success).toBe(false);
    expect(E.clasificarSchema.safeParse({ version: 1 }).success).toBe(false);
    expect(E.editarCatalogoSchema.safeParse({}).success).toBe(false);
    expect(E.editarPrioridadSchema.safeParse({ porDefecto: false }).success).toBe(false);
  });
});
