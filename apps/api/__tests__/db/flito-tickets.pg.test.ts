// Épica #15202 (ADR-0069) — tickets de soporte contra PostgreSQL de verdad: lo que protege la 0397 y los servicios sobre ella. Todo en
// una transacción con ROLLBACK (`base-en-tx.ts`): cada caso aplica las migraciones dentro y las deshace. Se SALTA sin TEST_DATABASE_URL.
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import type { CrearTicketConsolaBody } from '@operaciones/shared-types';
import { env } from '../../src/config/env.js';
import type { SistemaAutenticado } from '../../src/modules/flito-tickets/flito-tickets.sistemas.auth.js';
import { companiaDesechable, leerMigracion, URL_BASE } from '../helpers/base-en-tx.js';
import { conMundoTickets, usuario, type Base, type MundoTickets, type Tx } from '../helpers/tickets-mundo.js';

const actual: Base = { db: null };
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/services/storage.js', async (o) => ({
  ...await o<object>(), uploadEntityDocument: vi.fn(async () => `flito-tickets/${randomUUID()}`), removeEntityDocument: vi.fn(async () => undefined),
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
const Mod = await import('../../src/modules/flito-tickets/flito-tickets.modulos.js');
const C = await import('../../src/modules/flito-tickets/flito-tickets.catalogos.js');
const D = await import('../../src/modules/flito-tickets/flito-tickets.directorio.js');
const Cred = await import('../../src/modules/flito-tickets/flito-tickets.credenciales.js');
const Api = await import('../../src/modules/flito-tickets/flito-tickets.sistemas.service.js');
const Adj = await import('../../src/modules/flito-tickets/flito-tickets.adjuntos.js');
const { autenticarSistema } = await import('../../src/modules/flito-tickets/flito-tickets.sistemas.auth.js');
const { clavesReferenciadas } = await import('../../src/modules/flito-soat/flito-soat-borrados-pendientes.service.js');

type Mundo = MundoTickets & { crear: (cambios?: Partial<CrearTicketConsolaBody>) => ReturnType<typeof S.crearDesdeConsola> };
const conMundo = (fn: (m: Mundo) => Promise<void>) =>
  conMundoTickets(actual, (m) => fn({ ...m, crear: (c) => S.crearDesdeConsola(m.alta(c), m.ana) }));

/** El error de PostgreSQL de `q`, en un SAVEPOINT para poder seguir. */
async function falla(tx: Tx, q: string): Promise<{ code: string; message: string }> {
  try { await tx.savepoint((s) => s.unsafe(q)); } catch (e) { return e as { code: string; message: string }; }
  throw new Error(`debía fallar: ${q}`);
}
const buscar = (cambios: object, usuarioId: number) => S.buscarTickets({ pagina: 1, tamano: 25, ...cambios }, usuarioId);
const eventosDe = async (id: string) => (await S.leerBitacora(id, 0, 200)).eventos;

describe.skipIf(!URL_BASE)('0397 — lo que protege la base', () => {
  it('es idempotente y el número empieza en 100001 o más', () => conMundo(async ({ tx, crear }) => {
    await tx.unsafe(leerMigracion('0397_flito_tickets_nucleo.sql'));
    const [n] = await tx`SELECT (SELECT count(*)::int FROM flito_ticket_sistemas) AS sistemas, (SELECT count(*)::int FROM flito_ticket_areas) AS areas`;
    expect(n).toEqual({ sistemas: 2, areas: 4 });
    const a = await crear();
    const b = await crear();
    expect(a.numero).toBeGreaterThanOrEqual(100001);
    expect(b.numero).toBe(a.numero + 1);
  }));

  it('eventos: ni UPDATE ni DELETE ni TRUNCATE; textos: solo anonimizar, sin vuelta', () => conMundo(async ({ tx, ana, crear }) => {
    const t = await crear();
    await G.anotarTicket(t.id, { nota: 'nota' }, ana);
    for (const q of ["UPDATE flito_ticket_eventos SET visibilidad = 'publica'", 'DELETE FROM flito_ticket_eventos', 'TRUNCATE flito_ticket_eventos CASCADE',
      "UPDATE flito_ticket_textos SET cuerpo = 'otro'", 'UPDATE flito_ticket_textos SET cuerpo = NULL, anonimizado_en = NULL',
      'UPDATE flito_ticket_textos SET anonimizado_en = now()', 'DELETE FROM flito_ticket_textos', 'TRUNCATE flito_ticket_textos CASCADE']) {
      expect((await falla(tx, q)).code, q).toBe('P0001');
    }
    await tx`UPDATE flito_ticket_textos SET cuerpo = NULL, anonimizado_en = now()`;
    expect((await falla(tx, "UPDATE flito_ticket_textos SET cuerpo = 'vuelve', anonimizado_en = NULL")).code).toBe('P0001');
    expect((await eventosDe(t.id)).at(-1)).toMatchObject({ tipo: 'nota_interna', texto: null, textoAnonimizado: true });
  }));

  it('tickets: no se borran, su origen y lo que escribió quien reporta no cambian, y se pueden anonimizar', () => conMundo(async ({ tx, flit2, crear }) => {
    const { id } = await crear();
    for (const q of ['DELETE FROM flito_tickets', 'TRUNCATE flito_tickets CASCADE', 'UPDATE flito_tickets SET numero = 1', "UPDATE flito_tickets SET canal = 'flito'",
      `UPDATE flito_tickets SET origen_id = '${flit2}'`, 'UPDATE flito_tickets SET creado_en = now() + interval \'1 day\'', "UPDATE flito_tickets SET titulo = 'otro'",
      "UPDATE flito_tickets SET reportante_correo = 'otro@x.co'", "UPDATE flito_tickets SET anonimizado_en = now(), detalle = 'otro'"]) {
      expect((await falla(tx, q)).code, q).toBe('P0001');
    }
    await tx`UPDATE flito_tickets SET anonimizado_en = now(), titulo = NULL, detalle = NULL, reportante_nombre = NULL,
      reportante_correo = NULL, reportante_telefono = NULL, huella_solicitud = NULL`;
    expect((await falla(tx, 'UPDATE flito_tickets SET anonimizado_en = NULL')).code).toBe('P0001');
    expect(await S.leerTicket({ id })).toMatchObject({ titulo: null, anonimizado: true, reportante: { nombre: null, correo: null } });
  }));

  it('CHECK: una nota no puede ser pública, un valor no es texto libre y el estado es coherente', () => conMundo(async ({ tx, ana, crear }) => {
    const { id } = await crear();
    const evento = (tipo: string, extra: Record<string, string> = {}) => {
      const col = { ticket_id: `'${id}'`, operacion_id: 'gen_random_uuid()', tipo: `'${tipo}'`, actor_tipo: "'usuario'", actor_usuario_id: String(ana), ...extra };
      return `INSERT INTO flito_ticket_eventos (${Object.keys(col).join(',')}) VALUES (${Object.values(col).join(',')})`;
    };
    for (const t of ['nota_interna', 'asignacion', 'clasificacion', 'estado', 'adjunto']) {
      expect((await falla(tx, evento(t, { visibilidad: "'publica'" }))).message, t).toMatch(/visibilidad|con_texto/);
    }
    // `reabierto` lleva un motivo escrito por el equipo: solo interno.
    expect((await falla(tx, evento('reabierto', { visibilidad: "'publica'" }))).message).toContain('ck_flito_ticket_eventos_visibilidad');
    expect((await falla(tx, evento('clasificacion', { campo: "'area'", valor_nuevo: "'Persona Cliente'" }))).message).toContain('ck_flito_ticket_eventos_valores');
    expect((await falla(tx, evento('estado', { actor_tipo: "'sistema'" }))).message).toContain('ck_flito_ticket_eventos_actor');
    for (const [q, ck] of [["estado = 'resuelto'", 'resuelto'], ["estado = 'en_espera'", 'espera'], ["motivo_espera = 'otro'", 'espera'], ["estado = 'cerrado'", 'estado']]) {
      expect((await falla(tx, `UPDATE flito_tickets SET ${q}`)).message, q).toContain(`ck_flito_tickets_${ck}`);
    }
  }));

  it('un módulo de otro sistema no cabe en el ticket', () => conMundo(async ({ tx, flit2, crear }) => {
    await crear();
    const { moduloId } = await Mod.registrarModulos(flit2, 'Pagos');
    expect((await falla(tx, `UPDATE flito_tickets SET modulo_id = '${moduloId}'`)).code).toBe('23503');
  }));
});

describe.skipIf(!URL_BASE)('crear', () => {
  it('misma clave: devuelve el mismo ticket; con otro contenido, 409; otra persona con la misma clave crea otro', () => conMundo(async ({ tx, ana, beto, alta }) => {
    const cuerpo = alta();
    const uno = await S.crearDesdeConsola(cuerpo, ana);
    expect(await S.crearDesdeConsola(cuerpo, ana)).toMatchObject({ id: uno.id, numero: uno.numero, repetido: true });
    await expect(S.crearDesdeConsola({ ...cuerpo, titulo: 'Otra cosa' }, ana)).rejects.toMatchObject({ codigo: 'clave_reutilizada' });
    expect((await S.crearDesdeConsola(cuerpo, beto)).id).not.toBe(uno.id);
    expect((await tx`SELECT count(*)::int AS n FROM flito_tickets`)[0]!.n).toBe(2);
    expect(await eventosDe(uno.id)).toHaveLength(1);
  }));

  it('sin responsable nace Nuevo con la prioridad por defecto; con responsable, En gestión', () => conMundo(async ({ ana, crear }) => {
    const nuevo = await S.leerTicket({ id: (await crear()).id });
    expect(nuevo).toMatchObject({ estado: 'nuevo', prioridad: 'media', canal: 'consola', origen: { nombre: 'FLITO' }, responsable: null, bloque: 'sin_tomar', version: 1 });
    const persona = await D.crearAsignable({ nombre: 'Externa', correo: 'externa@x.co' }, ana);
    const t = await crear({ asignableId: persona.id });
    expect(t.estado).toBe('en_gestion');
    expect((await eventosDe(t.id)).map((e) => [e.tipo, e.visibilidad, e.nuevo?.etiqueta ?? e.nuevo?.valor ?? null])).toEqual([
      ['creado', 'publica', null], ['asignacion', 'interna', 'Externa'], ['estado', 'interna', 'en_gestion'],
    ]);
  }));

  it('un id que no existe o está inactivo es 400 y no deja ni ticket ni módulo', () => conMundo(async ({ tx, flit2, crear }) => {
    const [canal] = await tx`INSERT INTO flito_ticket_sistemas (codigo, nombre, es_canal) VALUES ('mia-prueba', 'Mía', true) RETURNING id`;
    await tx`UPDATE flito_ticket_sistemas SET activo = false WHERE id = ${flit2}`;
    await tx`UPDATE flito_ticket_tipos SET activo = false WHERE codigo = 'mejora'`;
    const [mejora] = await tx`SELECT id FROM flito_ticket_tipos WHERE codigo = 'mejora'`;
    for (const [cambio, campo] of [
      [{ sistemaId: flit2 }, 'sistemaId'], [{ sistemaId: canal!.id }, 'sistemaId'], [{ tipoId: mejora!.id }, 'tipoId'], [{ areaId: randomUUID() }, 'areaId'],
      [{ prioridad: 'urgente' }, 'prioridad'], [{ companiaId: 2_000_000_000 }, 'companiaId'], [{ asignableId: randomUUID() }, 'asignableId'],
    ] as const) await expect(crear({ modulo: 'Nuevo', ...cambio } as never), campo).rejects.toMatchObject({ codigo: 'referencia_invalida', campo });
    expect((await tx`SELECT (SELECT count(*) FROM flito_tickets)::int AS t, (SELECT count(*) FROM flito_ticket_modulos)::int AS m`)[0]).toEqual({ t: 0, m: 0 });
  }));
});

describe.skipIf(!URL_BASE)('módulos que llegan solos', () => {
  it('mayúsculas y tildes no duplican; el submódulo cuelga de su módulo', () => conMundo(async ({ tx, crear }) => {
    const a = await S.leerTicket({ id: (await crear({ modulo: 'Liquidación', submodulo: 'Pagos' })).id });
    const b = await S.leerTicket({ id: (await crear({ modulo: 'LIQUIDACION ', submodulo: 'pagos' })).id });
    expect(b.modulo).toEqual(a.modulo);
    expect(b.submodulo).toEqual(a.submodulo);
    expect(await tx`SELECT nombre, clave, estado, padre_id IS NULL AS raiz FROM flito_ticket_modulos ORDER BY raiz DESC`).toEqual([
      { nombre: 'Liquidación', clave: 'liquidacion', estado: 'por_revisar', raiz: true }, { nombre: 'Pagos', clave: 'pagos', estado: 'por_revisar', raiz: false },
    ]);
  }));

  it('un texto con correo o seis dígitos no se registra ni se conserva, y el ticket entra con aviso', () => conMundo(async ({ tx, crear }) => {
    for (const cambio of [{ modulo: 'ana@flit.co' }, { modulo: 'Cédula 1032456789', submodulo: 'Pagos' }]) {
      const t = await crear(cambio);
      expect(t.avisos).toEqual(['modulo_no_valido']);
      expect(await S.leerTicket({ id: t.id })).toMatchObject({ modulo: null, submodulo: null, moduloRecibido: null, submoduloRecibido: null });
    }
    const soloSub = await crear({ modulo: 'SOAT', submodulo: 'ana@flit.co' });
    expect(soloSub.avisos).toEqual(['modulo_no_valido']);
    expect(await S.leerTicket({ id: soloSub.id })).toMatchObject({ modulo: { nombre: 'SOAT' }, submodulo: null, submoduloRecibido: null });
    expect((await tx`SELECT count(*)::int AS n FROM flito_ticket_modulos`)[0]!.n).toBe(1);
  }));

  it('topes: 200 por sistema y 50 por módulo. Al pasarlos el ticket entra igual y guarda lo recibido', () => conMundo(async ({ tx, flito, crear }) => {
    const primero = await S.leerTicket({ id: (await crear({ modulo: 'M1' })).id });
    await tx`INSERT INTO flito_ticket_modulos (sistema_id, nombre, clave) SELECT ${flito}, 'X' || g, 'x' || g FROM generate_series(1, 199) g`;
    await tx`INSERT INTO flito_ticket_modulos (sistema_id, padre_id, nombre, clave) SELECT ${flito}, ${primero.modulo!.id}, 'S' || g, 's' || g FROM generate_series(1, 50) g`;
    const t = await crear({ modulo: 'Uno Más', submodulo: 'Sub' });
    expect(t.avisos).toEqual([]);
    expect(await S.leerTicket({ id: t.id })).toMatchObject({ modulo: null, submodulo: null, moduloRecibido: 'Uno Más', submoduloRecibido: 'Sub' });
    expect(await S.leerTicket({ id: (await crear({ modulo: 'm1', submodulo: 'Sub' })).id })).toMatchObject({ modulo: { nombre: 'M1' }, submodulo: null, submoduloRecibido: 'Sub' });
    expect(await S.leerTicket({ id: (await crear({ modulo: 'x7' })).id })).toMatchObject({ modulo: { nombre: 'X7' } });
  }));

  it('fusionar mueve tickets, submódulos y regla; el nombre viejo cae en el destino', () => conMundo(async ({ tx, flito, crear }) => {
    const [area] = await tx`SELECT id FROM flito_ticket_areas WHERE codigo = 'financiera'`;
    const viejo = await S.leerTicket({ id: (await crear({ modulo: 'Cobros', submodulo: 'Pagos' })).id });
    const soloViejo = await S.leerTicket({ id: (await crear({ modulo: 'Cobros', submodulo: 'Mora' })).id });
    const nuevo = await S.leerTicket({ id: (await crear({ modulo: 'Facturación', submodulo: 'Pagos' })).id });
    await C.fijarReglaArea({ sistemaId: flito, moduloId: viejo.modulo!.id, areaId: area!.id });

    expect(await Mod.fusionarModulo(viejo.modulo!.id, nuevo.modulo!.id)).toMatchObject({ id: nuevo.modulo!.id, tickets: 3 });
    expect(await S.leerTicket({ id: viejo.id })).toMatchObject({ modulo: nuevo.modulo, submodulo: nuevo.submodulo, version: 1 });
    expect(await S.leerTicket({ id: soloViejo.id })).toMatchObject({ modulo: nuevo.modulo, submodulo: { id: soloViejo.submodulo!.id } });
    // El nombre viejo, también con submódulo, y con la regla de área que se movió.
    expect(await S.leerTicket({ id: (await crear({ modulo: 'COBROS', submodulo: 'pagos' })).id }))
      .toMatchObject({ modulo: nuevo.modulo, submodulo: nuevo.submodulo, area: { nombre: 'Financiera' } });

    await expect(Mod.fusionarModulo(nuevo.modulo!.id, viejo.modulo!.id)).rejects.toMatchObject({ codigo: 'fusion_no_permitida' });
    await expect(Mod.fusionarModulo(nuevo.modulo!.id, nuevo.submodulo!.id)).rejects.toMatchObject({ codigo: 'fusion_no_permitida' });
    // En cadena: el alias viejo pasa a apuntar al destino final, nunca a otro alias.
    const final = await S.leerTicket({ id: (await crear({ modulo: 'Finanzas' })).id });
    await Mod.fusionarModulo(nuevo.modulo!.id, final.modulo!.id);
    expect(await S.leerTicket({ id: (await crear({ modulo: 'cobros' })).id })).toMatchObject({ modulo: final.modulo });
    expect((await Mod.listarModulos({ pagina: 1, tamano: 25 })).filas.map((m) => m.nombre).sort()).toEqual(['Finanzas', 'Mora', 'Pagos']);
  }));

  it('si el módulo se fusiona entre resolver su id y registrar un submódulo nuevo, el submódulo queda en el destino', () => conMundo(async ({ tx, flito, crear }) => {
    const viejo = (await Mod.registrarModulos(flito, 'Cobros')).moduloId!;
    const nuevo = (await Mod.registrarModulos(flito, 'Facturación')).moduloId!;
    const d = actual.db!;
    const transaction = d.transaction.bind(d);
    // La primera transacción de `registrarModulos` es la del submódulo: el módulo ya existe. La fusión se cuela justo antes.
    d.transaction = (async (cb: Parameters<typeof transaction>[0]) => {
      d.transaction = transaction;
      await Mod.fusionarModulo(viejo, nuevo);
      return transaction(cb);
    }) as typeof d.transaction;
    const r = await Mod.registrarModulos(flito, 'Cobros', 'Mora');
    expect(r.moduloId).toBe(viejo);
    expect(await tx`SELECT id, padre_id FROM flito_ticket_modulos WHERE clave = 'mora'`).toEqual([{ id: r.submoduloId, padre_id: nuevo }]);
    expect(await S.leerTicket({ id: (await crear({ modulo: 'Cobros', submodulo: 'mora' })).id }))
      .toMatchObject({ modulo: { id: nuevo }, submodulo: { id: r.submoduloId } });
  }));

  it('área: gana la regla del módulo, luego la del sistema; una regla nueva no mueve lo ya creado', () => conMundo(async ({ tx, flito, crear }) => {
    const area = async (c: string) => (await tx`SELECT id FROM flito_ticket_areas WHERE codigo = ${c}`)[0]!.id as string;
    const antes = await crear({ modulo: 'SOAT' });
    const modulo = (await S.leerTicket({ id: antes.id })).modulo!;
    await C.fijarReglaArea({ sistemaId: flito, moduloId: null, areaId: await area('soporte') });
    const regla = await C.fijarReglaArea({ sistemaId: flito, moduloId: modulo.id, areaId: await area('financiera') });
    expect((await C.fijarReglaArea({ sistemaId: flito, moduloId: modulo.id, areaId: await area('tecnologia') })).id).toBe(regla.id);
    const areaDe = async (c: Partial<CrearTicketConsolaBody>) => (await S.leerTicket({ id: (await crear(c)).id })).area?.nombre;
    expect(await areaDe({ modulo: 'soat' })).toBe('Tecnología');
    expect(await areaDe({ modulo: 'Otro' })).toBe('Soporte');
    expect(await areaDe({ modulo: 'soat', areaId: await area('operaciones') })).toBe('Operaciones');
    expect((await S.leerTicket({ id: antes.id })).area).toBeNull();
    await expect(C.editarCatalogo('areas', await area('tecnologia'), { activo: false })).rejects.toMatchObject({ codigo: 'en_uso' });
  }));
});

describe.skipIf(!URL_BASE)('gestionar', () => {
  it('dos personas con la misma versión: una gana y la otra recibe 409 con el estado actual, sin dejar rastro', () => conMundo(async ({ ana, beto, crear }) => {
    const { id } = await crear();
    const tomado = await G.asignarTicket(id, { version: 1, aMi: true }, ana);
    expect(tomado).toMatchObject({ estado: 'en_gestion', version: 2 });
    const antes = (await eventosDe(id)).length;
    for (const intento of [
      () => G.asignarTicket(id, { version: 1, aMi: true }, beto),
      () => G.resolverTicket(id, { version: 1, mensajePublico: 'x' }, beto),
      () => G.clasificarTicket(id, { version: 1, referencias: [{ tipo: 'otro', valor: 'A' }] }, beto),
    ]) await expect(intento()).rejects.toMatchObject({ codigo: 'ticket_cambio', estado: 'en_gestion', version: 2 });
    expect(await eventosDe(id)).toHaveLength(antes);
    expect(await S.leerTicket({ id })).toMatchObject({ responsable: { nombre: 'Ana Prueba' }, referencias: [] });
  }));

  it('recorrido: tomar, esperar, reasignar, resolver y reabrir', () => conMundo(async ({ ana, crear }) => {
    const { id } = await crear();
    await G.asignarTicket(id, { version: 1, aMi: true }, ana);
    expect(await G.cambiarEstadoTicket(id, { version: 2, estado: 'en_espera', motivoEspera: 'tercero' }, ana)).toMatchObject({ motivoEspera: 'tercero' });
    const externa = await D.crearAsignable({ nombre: 'Externa', correo: 'externa@x.co' }, ana);
    expect(await G.asignarTicket(id, { version: 3, asignableId: externa.id, mensaje: 'Revisa el lote' }, ana)).toMatchObject({ estado: 'en_espera', asignableId: externa.id });
    expect(await G.resolverTicket(id, { version: 4, mensajePublico: 'Quedó listo', notaInterna: 'Causa interna' }, ana))
      .toMatchObject({ estado: 'resuelto', motivoEspera: null, version: 5 });
    for (const accion of [
      () => G.cambiarEstadoTicket(id, { version: 5, estado: 'en_gestion' }, ana), () => G.asignarTicket(id, { version: 5, aMi: true }, ana),
      () => G.responderTicket(id, { version: 5, mensajePublico: 'x' }, ana), () => G.clasificarTicket(id, { version: 5, tipoId: null }, ana),
      () => G.resolverTicket(id, { version: 5, mensajePublico: 'x' }, ana),
    ]) await expect(accion()).rejects.toMatchObject({ codigo: 'ticket_resuelto' });
    await G.anotarTicket(id, { nota: 'Nota tras cerrar' }, ana);
    expect(await G.reabrirTicket(id, { version: 5, motivo: 'Volvió a fallar' }, ana)).toMatchObject({ estado: 'en_gestion', asignableId: externa.id });
    expect(await S.leerTicket({ id })).toMatchObject({ ciclo: 2, resueltoEn: null });
    await expect(G.reabrirTicket(id, { version: 6, motivo: 'x' }, ana)).rejects.toMatchObject({ codigo: 'transicion_no_permitida' });

    const eventos = await eventosDe(id);
    // Lo público no lleva nada de lo interno: ni textos, ni de qué estado venía, ni quién lo tiene.
    expect(eventos.filter((e) => e.visibilidad === 'publica').map((e) => [e.tipo, e.texto, e.campo, e.anterior, e.nuevo])).toEqual([
      ['creado', null, null, null, null], ['resuelto', 'Quedó listo', null, null, null],
    ]);
    const resolver = eventos.filter((e) => e.operacionId === eventos.find((x) => x.tipo === 'resuelto')!.operacionId);
    expect(resolver.map((e) => [e.tipo, e.visibilidad])).toEqual([['estado', 'interna'], ['estado', 'interna'], ['resuelto', 'publica'], ['nota_interna', 'interna']]);
    expect(eventos.find((e) => e.texto === 'Revisa el lote')).toMatchObject({ tipo: 'asignacion', visibilidad: 'interna', nuevo: { etiqueta: 'Externa' } });
    expect(eventos.map((e) => e.orden)).toEqual(eventos.map((e) => e.orden).sort((a, b) => a - b));
  }));

  it('las notas no suben la versión; responder sí', () => conMundo(async ({ ana, beto, crear }) => {
    const { id } = await crear();
    await G.anotarTicket(id, { nota: 'uno' }, ana);
    expect((await G.anotarTicket(id, { nota: 'dos' }, beto)).version).toBe(1);
    expect(await G.responderTicket(id, { version: 1, mensajePublico: 'Lo estamos viendo' }, ana)).toMatchObject({ version: 2, estado: 'nuevo' });
  }));

  it('clasificar: un evento por campo que cambia, y nada si no cambia nada', () => conMundo(async ({ tx, ana, flit2, crear }) => {
    const { id } = await crear({ modulo: 'SOAT', submodulo: 'Pagos' });
    const t = await S.leerTicket({ id });
    const [falla1] = await tx`SELECT id FROM flito_ticket_tipos WHERE codigo = 'falla'`;
    const compania = await companiaDesechable(tx, 'tck');
    const cambio = { tipoId: falla1!.id as string, prioridad: 'alta', companiaId: compania, referencias: [{ tipo: 'tramite' as const, valor: '88' }] };
    expect((await G.clasificarTicket(id, { version: 1, ...cambio }, ana)).version).toBe(2);
    expect((await eventosDe(id)).slice(1).map((e) => [e.campo, e.anterior?.etiqueta ?? null, e.nuevo?.etiqueta ?? null])).toEqual([
      ['tipo', null, 'Falla'], ['prioridad', 'Media', 'Alta'], ['compania', null, expect.stringContaining('tck')], ['referencias', null, null],
    ]);
    expect((await G.clasificarTicket(id, { version: 2, ...cambio }, ana)).version).toBe(2);

    const otro = (await Mod.registrarModulos(t.sistema.id, 'Impuestos')).moduloId!;
    const ajeno = (await Mod.registrarModulos(flit2, 'Impuestos')).moduloId!;
    await expect(G.clasificarTicket(id, { version: 2, moduloId: ajeno }, ana)).rejects.toMatchObject({ campo: 'moduloId' });
    await expect(G.clasificarTicket(id, { version: 2, moduloId: otro, submoduloId: t.submodulo!.id }, ana)).rejects.toMatchObject({ campo: 'submoduloId' });
    await G.clasificarTicket(id, { version: 2, moduloId: otro }, ana);
    expect(await S.leerTicket({ id })).toMatchObject({ modulo: { nombre: 'Impuestos' }, submodulo: null, moduloRecibido: 'SOAT', referencias: [{ valor: '88' }] });
  }));
});

describe.skipIf(!URL_BASE)('directorio', () => {
  it('desactivar deja el ticket «sin tomar» y no se le puede asignar más', () => conMundo(async ({ ana, crear }) => {
    const p = await D.crearAsignable({ nombre: 'Externa', correo: 'Externa@x.co', sector: 'Proveedor' }, ana);
    expect(p).toMatchObject({ acceso: 'sin_cuenta', activo: true, abiertos: 0 });
    const { id } = await crear({ asignableId: p.id });
    expect((await S.leerTicket({ id })).bloque).toBe('en_curso');
    expect(await D.editarAsignable(p.id, { activo: false })).toMatchObject({ activo: false, abiertos: 1 });
    expect(await S.leerTicket({ id })).toMatchObject({ bloque: 'sin_tomar', responsable: { nombre: 'Externa', activo: false } });
    expect((await D.opcionesAsignables()).some((x) => x.id === p.id)).toBe(false);
    await expect(crear({ asignableId: p.id })).rejects.toMatchObject({ codigo: 'asignable_inactivo' });
    await expect(D.crearAsignable({ nombre: 'Otra', correo: 'externa@X.co' }, ana)).rejects.toMatchObject({ codigo: 'duplicado' });
  }));

  it('vincular es manual, conserva el historial y no repite cuenta', () => conMundo(async ({ tx, ana, crear }) => {
    const correo = `${randomUUID().slice(0, 8)}@prueba.co`;
    const p = await D.crearAsignable({ nombre: 'Carla', correo }, ana);
    const { id } = await crear({ asignableId: p.id });
    expect((await D.editarAsignable(p.id, { sector: 'Legal' })).cuentaSugerida).toBeNull();
    const cuenta = await usuario(tx, 'Carla De La Cuenta', correo.toUpperCase());
    expect((await D.buscarAsignables({ texto: correo, pagina: 1, tamano: 25 })).filas[0]).toMatchObject({ usuarioId: null, cuentaSugerida: { id: cuenta } });
    expect((await D.buscarCuentas(correo)).map((c) => c.id)).toEqual([cuenta]);

    expect(await D.vincularAsignable(p.id, cuenta, ana)).toMatchObject({ id: p.id, usuarioId: cuenta, nombre: 'Carla De La Cuenta', abiertos: 1, cuentaSugerida: null });
    expect((await S.leerTicket({ id })).responsable).toMatchObject({ id: p.id, nombre: 'Carla De La Cuenta' });
    expect(await D.buscarCuentas(correo)).toEqual([]);
    const otra = await D.crearAsignable({ nombre: 'Otra', correo: `otra-${correo}` }, ana);
    // En un SAVEPOINT: el 23505 real aborta la transacción del test.
    await expect(tx.savepoint(() => D.vincularAsignable(otra.id, cuenta, ana))).rejects.toMatchObject({ codigo: 'cuenta_ya_vinculada' });
    await expect(D.crearAsignable({ usuarioId: cuenta }, ana)).rejects.toMatchObject({ codigo: 'cuenta_ya_vinculada' });
    await expect(D.editarAsignable(p.id, { nombre: 'X' })).rejects.toMatchObject({ codigo: 'datos_de_la_cuenta' });
    await tx`UPDATE users SET active = false WHERE id = ${cuenta}`;
    expect((await S.leerTicket({ id })).responsable).toMatchObject({ activo: false });
  }));
});

describe.skipIf(!URL_BASE)('bandeja y configuración', () => {
  it('ordena por bloques, cuenta por estado y no trae a quien reportó', () => conMundo(async ({ tx, ana, beto, crear }) => {
    const ids: Record<string, string> = {};
    for (const n of ['espera', 'curso', 'viejo', 'nuevo', 'resuelto']) ids[n] = (await crear({ titulo: `Caso ${n}`, referencias: [{ tipo: 'tramite', valor: `T-${n}` }] })).id;
    // `creado_en` es `now()` de la transacción: igual para todos, así que el orden lo da el número.
    await G.asignarTicket(ids.espera!, { version: 1, aMi: true }, ana);
    await G.cambiarEstadoTicket(ids.espera!, { version: 2, estado: 'en_espera', motivoEspera: 'otro' }, ana);
    await G.asignarTicket(ids.curso!, { version: 1, aMi: true }, beto);
    await G.resolverTicket(ids.resuelto!, { version: 1, mensajePublico: 'Listo' }, ana);

    const p = await buscar({}, ana);
    expect(p.filas.map((f) => [f.titulo, f.bloque])).toEqual([
      ['Caso viejo', 'sin_tomar'], ['Caso nuevo', 'sin_tomar'], ['Caso curso', 'en_curso'], ['Caso espera', 'en_espera'],
    ]);
    expect(p.total).toBe(4);
    expect(p.conteos).toEqual({ nuevo: 2, en_gestion: 1, en_espera: 1, resuelto: 1 });
    expect(p.bloques).toEqual({ sin_tomar: 2, en_curso: 1, en_espera: 1, resuelto: 0 });
    expect(JSON.stringify(p)).not.toMatch(/Persona Cliente|persona@cliente/);

    const titulos = async (f: object) => (await buscar(f, ana)).filas.map((x) => x.titulo);
    expect(await titulos({ responsable: 'mios' })).toEqual(['Caso espera']);
    expect(await titulos({ responsable: 'sin_asignar' })).toEqual(['Caso viejo', 'Caso nuevo']);
    expect(await titulos({ estados: ['resuelto'] })).toEqual(['Caso resuelto']);
    expect(await titulos({ estados: ['resuelto'], resueltosDesde: new Date(Date.now() + 86_400_000).toISOString() })).toEqual([]);
    expect(await titulos({ texto: 't-curso' })).toEqual(['Caso curso']);
    expect(await titulos({ texto: String((await S.leerTicket({ id: ids.nuevo! })).numero) })).toEqual(['Caso nuevo']);
    expect(await titulos({ texto: 'persona cli' })).toHaveLength(4);
    expect(await titulos({ texto: '%' })).toEqual([]);
    expect((await buscar({ tamano: 3, pagina: 2 }, ana)).filas.map((x) => x.titulo)).toEqual(['Caso espera']);
    expect((await tx`SELECT count(*)::int AS n FROM flito_ticket_asignables`)[0]!.n).toBe(2);
  }));

  it('las cuentas de los bloques son de todo lo filtrado, no de la página; un responsable inactivo cuenta como «sin tomar», desde el más antiguo', () => conMundo(async ({ tx, ana, beto, crear }) => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await crear({ titulo: `Caso ${i}` })).id);
    const [viejo, inactivo, suyo, resuelto] = ids as [string, string, string, string];
    const creado = async (id: string, dia: string) => { await tx`UPDATE flito_tickets SET creado_en = ${dia}::timestamptz WHERE id = ${id}`; };
    await tx`SET LOCAL session_replication_role = replica`; // Sin el trigger que impide cambiar la fecha de creación.
    await creado(viejo, '2026-12-03T10:00:00Z');
    await creado(inactivo, '2026-12-02T10:00:00Z');
    await creado(suyo, '2026-12-01T10:00:00Z');
    await tx`SET LOCAL session_replication_role = origin`;
    await G.asignarTicket(inactivo, { version: 1, aMi: true }, beto);
    await G.asignarTicket(suyo, { version: 1, aMi: true }, ana);
    await G.resolverTicket(resuelto, { version: 1, mensajePublico: 'Listo' }, ana);
    await tx`UPDATE users SET active = false WHERE id = ${beto}`;

    const p = await buscar({ tamano: 1 }, ana);
    expect(p).toMatchObject({ total: 3, bloques: { sin_tomar: 2, en_curso: 1, en_espera: 0, resuelto: 0 }, sinTomarDesde: '2026-12-02T10:00:00.000Z' });
    // Con un estado elegido, los bloques siguen al filtro; `conteos` no.
    expect(await buscar({ estados: ['nuevo'] }, ana)).toMatchObject({
      total: 1, conteos: { nuevo: 1, en_gestion: 2, resuelto: 1 }, bloques: { sin_tomar: 1, en_curso: 0 }, sinTomarDesde: '2026-12-03T10:00:00.000Z',
    });
    expect(await buscar({ responsable: 'mios' }, ana)).toMatchObject({ total: 1, bloques: { sin_tomar: 0, en_curso: 1 }, sinTomarDesde: null });
  }));

  it('compañías para elegir: por nombre, solo las vigentes, con id y nombre', () => conMundo(async ({ tx }) => {
    await tx`INSERT INTO clients (name, deleted_at) VALUES ('Zeta Ficticia Uno', NULL), ('Zeta Ficticia Borrada', now()), ('Zeta Ficticia Dos', NULL)`;
    const filas = await S.buscarCompanias('zeta ficticia');
    expect(filas).toEqual([{ id: expect.any(Number), nombre: 'Zeta Ficticia Dos' }, { id: expect.any(Number), nombre: 'Zeta Ficticia Uno' }]);
    expect(await S.buscarCompanias('%%')).toEqual([]);
  }));

  it('la bitácora se pagina por orden', () => conMundo(async ({ ana, crear }) => {
    const { id } = await crear();
    for (const nota of ['a', 'b', 'c']) await G.anotarTicket(id, { nota }, ana);
    const uno = await S.leerBitacora(id, 0, 3);
    expect(uno.eventos.map((e) => e.texto)).toEqual([null, 'a', 'b']);
    const dos = await S.leerBitacora(id, uno.siguiente!, 3);
    expect([dos.eventos.map((e) => e.texto), dos.siguiente]).toEqual([['c'], null]);
  }));

  it('catálogos: siempre hay una prioridad por defecto activa; un nombre repetido es 409', () => conMundo(async ({ tx }) => {
    await expect(C.editarPrioridad('media', { activa: false })).rejects.toMatchObject({ codigo: 'en_uso' });
    expect(await C.editarPrioridad('alta', { porDefecto: true, horasAns: 2 })).toMatchObject({ porDefecto: true, horasAns: 2 });
    expect(await C.editarPrioridad('media', { activa: false })).toMatchObject({ activa: false, porDefecto: false });
    expect((await tx`SELECT count(*)::int AS n FROM flito_ticket_prioridades WHERE por_defecto`)[0]!.n).toBe(1);
    expect(await C.crearEnCatalogo('tipos', { nombre: 'Petición Interna' })).toMatchObject({ codigo: 'peticion_interna', orden: 50, activo: true });
    await expect(C.crearEnCatalogo('tipos', { nombre: 'PETICION interna' })).rejects.toMatchObject({ codigo: 'duplicado' });
    expect((await C.leerOpciones()).prioridades.map((p) => p.codigo)).toEqual(['alta', 'baja']);
    expect((await C.leerCatalogos()).prioridades).toHaveLength(3);
  }));
});

describe.skipIf(!URL_BASE)('los productos', () => {
  const EMITIR = { etiqueta: 'Producción', alcances: ['tickets:crear', 'adjuntos:subir'] as ['tickets:crear', 'adjuntos:subir'] };
  const CUERPO = { titulo: 'No carga', detalle: 'La pantalla queda en blanco.', reportante: { nombre: 'Persona Cliente', correo: 'persona@cliente.co' } };
  const archivo = (n: number) => ({ buffer: Buffer.from(`%PDF-1.4\n${n}\n%%EOF`), mimetype: 'application/pdf', originalname: `${n}.pdf` }) as Express.Multer.File;
  /** Lo que deja `autenticarSistema` en la petición, o el estado con el que la rechaza. */
  const autenticar = (secreto: string) => new Promise<Request['sistemaTickets'] | number>((resolve, reject) => {
    const req = { headers: { authorization: `Bearer ${secreto}` }, ip: '203.0.113.9', app: { get: () => 1 } } as unknown as Request;
    const res = { set: () => res, setHeader: () => res, status: (n: number) => { resolve(n); return res; }, json: () => res } as unknown as Response;
    autenticarSistema(req, res, (e?: unknown) => { if (e) reject(e as Error); else resolve(req.sistemaTickets); });
  });
  const conAmbiente = (fn: (m: Mundo) => Promise<void>) => conMundo(async (m) => {
    const antes = env.DEPLOY_ENVIRONMENT;
    env.DEPLOY_ENVIRONMENT = 'QA';
    try { await fn(m); } finally { env.DEPLOY_ENVIRONMENT = antes; }
  });

  it('credencial: autentica, anota el uso, se rota hasta dos vigentes y deja de servir al revocarla o suspender el sistema', () => conAmbiente(async ({ ana, flit2 }) => {
    const a = await Cred.emitirCredencial(flit2, EMITIR, ana);
    expect(await autenticar(a.secreto)).toMatchObject({ sistemaId: flit2, credencialId: a.credencial.id, limitePorMinuto: 120, alcances: EMITIR.alcances });
    const b = await Cred.rotarCredencial(a.credencial.id, {}, ana);
    await expect(Cred.rotarCredencial(a.credencial.id, {}, ana)).rejects.toMatchObject({ codigo: 'limite_credenciales' });
    expect((await Cred.revocarCredencial(a.credencial.id, ana)).ultimoUsoEn).not.toBeNull();
    expect([await autenticar(a.secreto), typeof await autenticar(b.secreto)]).toEqual([401, 'object']);
    const vista = await Cred.editarSistema(flit2, { activo: false });
    expect(vista.credenciales.map((k) => k.estado).sort()).toEqual(['revocada', 'vigente']);
    expect(await autenticar(b.secreto)).toBe(401);
  }));

  it('crear por la API: repetición, tipo desconocido, módulo nuevo, y solo su sistema lo consulta', () => conAmbiente(async ({ tx, ana, flit2 }) => {
    const origen = await autenticar((await Cred.emitirCredencial(flit2, EMITIR, ana)).secreto) as SistemaAutenticado;
    const t = await Api.crearDesdeSistema(origen, 'pedido-0001', { ...CUERPO, modulo: 'Liquidación', tipo: 'raro', clienteNit: '1' });
    expect(t).toMatchObject({ estado: 'nuevo', repetido: false, avisos: ['tipo_desconocido'] });
    expect(await Api.crearDesdeSistema(origen, 'pedido-0001', { ...CUERPO, modulo: 'Liquidación', tipo: 'raro', clienteNit: '1' })).toMatchObject({ id: t.id, repetido: true });
    await expect(Api.crearDesdeSistema(origen, 'pedido-0001', CUERPO)).rejects.toMatchObject({ codigo: 'clave_reutilizada' });
    expect((await tx`SELECT canal, origen_id = sistema_id AS mismo, credencial_id, creado_por_id FROM flito_tickets`)[0])
      .toEqual({ canal: 'api', mismo: true, credencial_id: origen.credencialId, creado_por_id: null });
    expect(await Api.consultarTicket(origen, t.numero)).toMatchObject({ numero: t.numero, estado: 'recibido', resueltoEn: null });
    await expect(Api.consultarTicket({ ...origen, sistemaId: randomUUID() }, t.numero)).rejects.toMatchObject({ codigo: 'no_encontrado' });
    expect((await eventosDe(t.id))[0]).toMatchObject({ tipo: 'creado' });
  }));

  it('un canal reporta sobre sus destinos; no puede tener a otro canal ni a sí mismo como destino', () => conAmbiente(async ({ ana, flito, flit2 }) => {
    const canal = await Cred.crearSistema({ codigo: 'canal-prueba', nombre: 'Canal', esCanal: true, destinoIds: [flit2] });
    const origen = await autenticar((await Cred.emitirCredencial(canal.id, EMITIR, ana)).secreto) as SistemaAutenticado;
    expect(await S.leerTicket({ id: (await Api.crearDesdeSistema(origen, 'pedido-0001', { ...CUERPO, sistema: 'flit-2' })).id })).toMatchObject({ sistema: { id: flit2 } });
    await expect(Api.crearDesdeSistema(origen, 'pedido-0002', { ...CUERPO, sistema: 'flito' })).rejects.toMatchObject({ campo: 'sistema' });
    await expect(Cred.editarSistema(canal.id, { destinoIds: [canal.id] })).rejects.toMatchObject({ campo: 'destinoIds' });
    expect((await Cred.editarSistema(canal.id, { destinoIds: [flito] })).destinoIds).toEqual([flito]);
    await expect(Cred.crearSistema({ codigo: 'canal-prueba', nombre: 'Otro' })).rejects.toMatchObject({ codigo: 'duplicado' });
  }));

  it('adjuntos: cinco, el repetido devuelve el suyo, el sexto no entra y su objeto queda referenciado para el cron', () => conAmbiente(async ({ tx, ana, crear }) => {
    const t = await crear();
    const guardar = (n: number) => Adj.guardarAdjunto(t, archivo(n), { origen: 'consola', actor: { tipo: 'usuario', usuarioId: ana } });
    const ids = [];
    for (const n of [1, 2, 3, 4, 5]) ids.push((await guardar(n)).id);
    expect(await guardar(1)).toEqual({ id: ids[0], repetido: true });
    await expect(guardar(6)).rejects.toMatchObject({ codigo: 'adjuntos_completos' });
    expect((await S.leerTicket({ id: t.id })).adjuntos).toHaveLength(5);
    expect((await eventosDe(t.id)).filter((e) => e.tipo === 'adjunto')).toHaveLength(5);
    const [{ storage_key: clave }] = await tx`SELECT storage_key FROM flito_ticket_adjuntos LIMIT 1` as unknown as [{ storage_key: string }];
    expect([...await clavesReferenciadas([clave, 'flito-tickets/suelta'])]).toEqual([clave]);
  }));
});
