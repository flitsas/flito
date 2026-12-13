/**
 * Épica #15021 (ADR-0062 (i) AV1, diseño §3.11, §5.5, §7.5 y §11) — `encolarAvisoLogistica` (destinatarios por función
 * + alcance del proveedor + explícitos, sin duplicados; `clave` idempotente; `push_estado`), el DTO unión de la lectura
 * y el historial (90 días, 50 por página, cursor opaco).
 *
 * `usuariosConFuncion` va simulado (las funciones `logistica.recogida.*` llegan con otra rama): cada test dice quién
 * tiene cada función. El enlace y el proveedor de cada usuario son REALES (filas de `users` + `permisos_roles`), en la
 * transacción del `dbProxy` de `flito-torre/torre-pg.ts`, que cada test deshace con ROLLBACK. Sin `TEST_DATABASE_URL`
 * los describe de base se SALTAN (el CI no levanta Postgres); la validación del evento corre siempre.
 * Datos sintéticos: ningún dato real.
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { URL_BASE, dbProxy, abrirTx, cerrarTx, cerrarBase } from '../flito-torre/torre-pg.js';

vi.hoisted(() => {
  process.env.WEB_PUSH_VAPID_PUBLIC_KEY = 'clave-publica-de-prueba';
  process.env.WEB_PUSH_VAPID_PRIVATE_KEY = 'clave-privada-de-prueba';
  process.env.WEB_PUSH_SUBJECT = 'mailto:pruebas@example.com';
});
vi.mock('web-push', () => ({ sendNotification: vi.fn(), setVapidDetails: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({ db: dbProxy, getPoolStats: vi.fn() }));
const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
// Quién tiene cada función: lo fija cada test.
const funciones = vi.hoisted(() => new Map<string, number[]>());
vi.mock('../../../src/shared/permisos-efectivos.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usuariosConFuncion: vi.fn(async (codigo: string) => funciones.get(codigo) ?? []),
}));

const { db } = await import('../../../src/db/client.js');
const { env } = await import('../../../src/config/env.js');
const escritura = await import('../../../src/modules/flito-avisos/flito-avisos.escritura.js');
const { reiniciarConfigPush } = await import('../../../src/modules/flito-avisos/flito-avisos-push.service.js');
const { listarAvisosNoVistos, listarHistorialAvisos } = await import('../../../src/modules/flito-avisos/flito-avisos.service.js');
const { encolarAvisoLogistica, AvisoLogisticaInvalidoError, FUNCION_AVISO_OPERACIONES: OPERAR,
  FUNCION_AVISO_LIDER: ASIGNAR, FUNCION_AVISO_PROVEEDOR: VER } = escritura;
type Evento = Parameters<typeof encolarAvisoLogistica>[1];
type Tipo = Evento['tipo'];

const encolar = (e: Evento) => db.transaction((t) => encolarAvisoLogistica(t, e));
const ORG = 'ZQ902';
const OT = '00000000-0000-4000-8000-00000000c0de';

const describeDb = URL_BASE ? describe : describe.skip;
type Tx = Awaited<ReturnType<typeof abrirTx>>;
let tx: Tx;

afterAll(async () => { if (URL_BASE) await cerrarBase(); });

describe('validación del evento (sin base): errores del emisor, antes de tocar nada', () => {
  it.each<[string, Partial<Evento>]>([
    ['tipo que no es de logística', { tipo: 'solicitud_retirada' as never, clave: 'solicitud_retirada:x' }],
    ['clave sin el prefijo de su tipo', { clave: `ot_cerrada:${OT}` }],
    ['clave vacía tras el prefijo', { clave: 'ot_asignada:' }],
    ['clave de más de 160', { clave: `ot_asignada:${'x'.repeat(160)}` }],
    ['proveedor que no es uuid', { proveedorLogisticaId: 'prov-1' }],
    ['cantidad negativa', { cantidad: -1 }],
    ['cantidad no entera', { cantidad: 1.5 }],
    ['usuario explícito inválido', { usuarioIds: [0] }],
    ['referencia que no es uuid', { ref: { tipo: 'recogida_ot', id: 'ot-1' } }],
  ])('%s → AvisoLogisticaInvalidoError', async (_caso, cambio) => {
    const base: Evento = { tipo: 'ot_asignada', clave: `ot_asignada:${OT}`, proveedorLogisticaId: null, usuarioIds: [1] };
    await expect(encolarAvisoLogistica({} as never, { ...base, ...cambio })).rejects.toBeInstanceOf(AvisoLogisticaInvalidoError);
  });

  it('la tabla declarativa cubre los diez tipos de logística, con push solo al mensajero de OT asignada y entrega', () => {
    const t = escritura.DESTINATARIOS_AVISO_LOGISTICA;
    // Épica #15021, N2 (P13): `entrega_anulada`, al mensajero del acta y con push, como `entrega_programada`.
    expect(Object.keys(t).sort()).toEqual(['alerta_en_flit', 'alerta_ot_abierta', 'alerta_sin_recoger', 'entrega_anulada',
      'entrega_programada', 'entregado', 'llegada_flit', 'novedad_recogida', 'ot_asignada', 'ot_cerrada']);
    expect(Object.entries(t).filter(([, r]) => r.pushExplicitos).map(([k]) => k).sort())
      .toEqual(['entrega_anulada', 'entrega_programada', 'ot_asignada']);
    expect(t.entrega_anulada.grupos).toEqual([]);
    expect(t.ot_cerrada.grupos).toEqual(['operaciones', 'lider']);
    // Decisión de S1 (diseño §«Cerrar OT» y novedades): la novedad va a Operaciones y al líder.
    expect(t.novedad_recogida.grupos).toEqual(['operaciones', 'lider']);
    expect(t.llegada_flit.grupos).toEqual(['operaciones', 'proveedor']);
    expect(t.entregado.grupos).toEqual(['operaciones']);
  });

  it('códigos de función LITERALES: los que siembra la migración de permisos de la recogida', () => {
    expect(OPERAR).toBe('logistica.recogida.operar');
    expect(ASIGNAR).toBe('logistica.recogida.asignar');
    expect(VER).toBe('logistica.recogida.ver');
  });

  it.each<[Tipo, string]>([
    ['ot_cerrada', `ot_cerrada:${OT}`],
    ['novedad_recogida', `novedad_recogida:${OT}`],
    ['ot_asignada', `ot_asignada:${OT}:4821`],
    ['alerta_sin_recoger', 'alerta_sin_recoger:2026-12-12'],
    ['alerta_sin_recoger', 'alerta_sin_recoger:4821:2026-12-12'],
  ])('RN-AL4: la forma de los emisores pasa (%s · %s)', (tipo, clave) => {
    expect(escritura.claveAvisoValida(tipo, clave)).toBe(true);
    expect(() => escritura.validarEventoAvisoLogistica({ tipo, clave, proveedorLogisticaId: null })).not.toThrow();
  });

  it.each<[string, string]>([
    ['una placa', 'ot_cerrada:ABC123'],
    ['la referencia vacía', 'ot_cerrada:'],
    ['un segmento vacío al final', `ot_cerrada:${OT}:`],
    ['un segmento vacío en medio', `ot_cerrada:${OT}::7`],
    ['un nombre con espacios', 'ot_cerrada:Juan Pérez Gómez'],
    ['un entero con cero a la izquierda', 'ot_cerrada:0482'],
    ['un entero de 11 dígitos', 'ot_cerrada:12345678901'],
    ['una fecha imposible', 'ot_cerrada:2026-13-40'],
    ['forma válida pero más de 160', `ot_cerrada:${[OT, OT, OT, OT, OT].join(':')}`],
  ])('RN-AL4: clave con %s → AvisoLogisticaInvalidoError(clave)', async (_caso, clave) => {
    const e: Evento = { tipo: 'ot_cerrada', clave, proveedorLogisticaId: null };
    expect(escritura.claveAvisoValida('ot_cerrada', clave)).toBe(false);
    expect(() => escritura.validarEventoAvisoLogistica(e)).toThrow(AvisoLogisticaInvalidoError);
    await expect(encolarAvisoLogistica({} as never, e)).rejects.toThrow(/inválido: clave$/);
  });
});

describeDb('encolarAvisoLogistica y lectura (PostgreSQL)', () => {
  let n = 0;
  async function usuario(rol: string, o: { proveedor?: string; compania?: number; activo?: boolean } = {}): Promise<number> {
    n += 1;
    const [u] = await tx`INSERT INTO users (username, name, password_hash, role, flito_proveedor_id, compania_id, active)
      VALUES (${`av15021_${Date.now().toString(36)}_${n}`}, 'Persona Prueba Gómez', 'h', ${rol}, ${o.proveedor ?? null},
        ${o.compania ?? null}, ${o.activo ?? true}) RETURNING id`;
    return Number(u!.id);
  }
  async function compania(nombre: string): Promise<number> {
    const [c] = await tx`INSERT INTO clients (name, document) VALUES (${nombre}, ${`TU15021${++n}`}) RETURNING id`;
    return Number(c!.id);
  }
  async function proveedor(): Promise<string> {
    const [p] = await tx`INSERT INTO flito_proveedores (nombre) VALUES (${`Proveedor 15021 ${++n}`}) RETURNING id`;
    return String(p!.id);
  }
  async function avisosDe(usuarioId: number) {
    return tx`SELECT tipo, clave, push_estado, push_proximo_en, ref_tipo, ref_id, organismo_codigo, compania_id, cantidad,
      concepto, registro_id, motivo FROM flito_avisos_usuario WHERE usuario_id = ${usuarioId} ORDER BY creado_en, id`;
  }
  async function destinatariosDe(clave: string): Promise<number[]> {
    const filas = await tx`SELECT usuario_id FROM flito_avisos_usuario WHERE clave = ${clave} ORDER BY usuario_id`;
    return filas.map((f) => Number(f.usuario_id));
  }

  // Elenco: personal FLIT (sin enlace), dos proveedores, una compañía, un inactivo.
  let provA: string; let provB: string;
  let interno: number; let lider: number; let soloVer: number; let mensajero: number; let inactivo: number;
  let deProvA: number; let deProvB: number; let mensajeroProvA: number; let mensajeroProvB: number; let deCompania: number;

  beforeEach(async () => {
    tx = await abrirTx();
    funciones.clear();
    reiniciarConfigPush();
    provA = await proveedor();
    provB = await proveedor();
    interno = await usuario('admin');
    lider = await usuario('admin');
    soloVer = await usuario('admin');
    mensajero = await usuario('mensajero');
    inactivo = await usuario('admin', { activo: false });
    deProvA = await usuario('proveedor', { proveedor: provA });
    deProvB = await usuario('proveedor', { proveedor: provB });
    mensajeroProvA = await usuario('proveedor', { proveedor: provA });
    mensajeroProvB = await usuario('proveedor', { proveedor: provB });
    deCompania = await usuario('cliente', { compania: await compania('Compañía enlazada 15021') });
    funciones.set(OPERAR, [interno, deProvA, deProvB, deCompania, inactivo]);
    funciones.set(ASIGNAR, [lider, deProvA, deProvB]);
    funciones.set(VER, [interno, soloVer, deProvA, deProvB, deCompania]);
    await tx`INSERT INTO organismos_transito_config (codigo, alias, activo) VALUES (${ORG}, 'Tránsito de prueba', true)
      ON CONFLICT (codigo) DO UPDATE SET alias = EXCLUDED.alias`;
  });
  afterEach(async () => { await cerrarTx(); });

  it('ot_cerrada: Operaciones + líder con el alcance del proveedor de la OT; fuera otro proveedor, compañía e inactivo', async () => {
    const clave = `ot_cerrada:${OT}`;
    const r = await encolar({ tipo: 'ot_cerrada', clave, proveedorLogisticaId: provA, ref: { tipo: 'recogida_ot', id: OT },
      organismoCodigo: ORG, cantidad: 4 });
    expect(await destinatariosDe(clave)).toEqual([interno, lider, deProvA].sort((x, y) => x - y));
    expect(r).toEqual({ creados: 3, pushPendientes: 0 });
    const [fila] = await avisosDe(deProvA);
    expect(fila).toMatchObject({ tipo: 'ot_cerrada', push_estado: 'no_aplica', push_proximo_en: null, ref_tipo: 'recogida_ot',
      ref_id: OT, organismo_codigo: ORG, compania_id: null, cantidad: 4, concepto: null, registro_id: null, motivo: null });
  });

  it('novedad_recogida: Operaciones + líder; el líder del proveedor del evento recibe y el de otro proveedor no', async () => {
    // Líderes que SOLO tienen `asignar` (no `operar`): si reciben, es por el grupo «líder».
    const liderProvA = await usuario('proveedor', { proveedor: provA });
    const liderProvB = await usuario('proveedor', { proveedor: provB });
    funciones.set(ASIGNAR, [...(funciones.get(ASIGNAR) ?? []), liderProvA, liderProvB]);
    const clave = `novedad_recogida:${OT}`;
    const r = await encolar({ tipo: 'novedad_recogida', clave, proveedorLogisticaId: provA, ref: { tipo: 'novedad', id: OT } });
    // Operaciones en alcance: interno y deProvA. Líder: lider (FLIT, sin enlace), deProvA y liderProvA; nunca liderProvB.
    expect(await destinatariosDe(clave)).toEqual([interno, lider, deProvA, liderProvA].sort((x, y) => x - y));
    expect(r).toEqual({ creados: 4, pushPendientes: 0 });
  });

  it('llegada_flit: el grupo «proveedor» es SOLO gente del proveedor del evento (no el personal FLIT con `ver`)', async () => {
    const clave = `llegada_flit:${OT}:1`;
    await encolar({ tipo: 'llegada_flit', clave, proveedorLogisticaId: provB });
    // Operaciones en alcance: interno y deProvB (el de A no). Proveedor: deProvB (soloVer e interno no entran por `ver`).
    expect(await destinatariosDe(clave)).toEqual([interno, deProvB].sort((x, y) => x - y));
  });

  it('llegada_flit por correo (sin proveedor): solo Operaciones sin enlace; ningún usuario de proveedor', async () => {
    const clave = `llegada_flit:${OT}:2`;
    await encolar({ tipo: 'llegada_flit', clave, proveedorLogisticaId: null });
    expect(await destinatariosDe(clave)).toEqual([interno]);
  });

  it('ot_asignada: el mensajero explícito, una sola vez, con push `pendiente`; nadie más', async () => {
    const clave = `ot_asignada:${OT}:${mensajero}`;
    const r = await encolar({ tipo: 'ot_asignada', clave, proveedorLogisticaId: null, usuarioIds: [mensajero, mensajero],
      ref: { tipo: 'recogida_ot', id: OT }, organismoCodigo: ORG, cantidad: 5 });
    expect(r).toEqual({ creados: 1, pushPendientes: 1 });
    expect(await destinatariosDe(clave)).toEqual([mensajero]);
    const [fila] = await avisosDe(mensajero);
    expect(fila!.push_estado).toBe('pendiente');
    expect(fila!.push_proximo_en).not.toBeNull();
  });

  it('alcance de los explícitos: el mensajero de OTRO proveedor no recibe; el del proveedor de la OT sí', async () => {
    const clave = `ot_asignada:${OT}:${mensajeroProvA}`;
    const r = await encolar({ tipo: 'ot_asignada', clave, proveedorLogisticaId: provA.toUpperCase(),
      usuarioIds: [mensajeroProvA, mensajeroProvB, deCompania] });
    expect(r).toEqual({ creados: 1, pushPendientes: 1 });
    expect(await destinatariosDe(clave)).toEqual([mensajeroProvA]);
  });

  it('explícito que además está en un grupo: un solo aviso; sin push fuera de OT asignada y entrega', async () => {
    const clave = `ot_cerrada:${OT}:2`;
    const r = await encolar({ tipo: 'ot_cerrada', clave, proveedorLogisticaId: null, usuarioIds: [interno, mensajero] });
    expect(await destinatariosDe(clave)).toEqual([interno, lider, mensajero].sort((x, y) => x - y));
    expect(r).toEqual({ creados: 3, pushPendientes: 0 });
  });

  it('clave idempotente: repetir el evento no crea avisos ni pushes nuevos', async () => {
    const e: Evento = { tipo: 'entrega_programada', clave: `entrega_programada:${OT}:9`, proveedorLogisticaId: null,
      usuarioIds: [mensajero], cantidad: 2 };
    expect(await encolar(e)).toEqual({ creados: 1, pushPendientes: 1 });
    expect(await encolar(e)).toEqual({ creados: 0, pushPendientes: 0 });
    expect(await avisosDe(mensajero)).toHaveLength(1);
    // Otra clave del mismo tipo sí es otro aviso.
    expect(await encolar({ ...e, clave: `entrega_programada:${OT}:10` })).toEqual({ creados: 1, pushPendientes: 1 });
  });

  it('push APAGADO (sin claves VAPID): el mensajero recibe la campana con `no_aplica`', async () => {
    const previa = env.WEB_PUSH_VAPID_PUBLIC_KEY;
    env.WEB_PUSH_VAPID_PUBLIC_KEY = undefined;
    reiniciarConfigPush();
    try {
      const r = await encolar({ tipo: 'entrega_programada', clave: `entrega_programada:${OT}:1`, proveedorLogisticaId: null,
        usuarioIds: [mensajero] });
      expect(r).toEqual({ creados: 1, pushPendientes: 0 });
      const [fila] = await avisosDe(mensajero);
      expect(fila).toMatchObject({ push_estado: 'no_aplica', push_proximo_en: null });
    } finally {
      env.WEB_PUSH_VAPID_PUBLIC_KEY = previa;
      reiniciarConfigPush();
    }
  });

  it('alerta agregada: solo los usuarios explícitos que manda el cron, sin push', async () => {
    const clave = 'alerta_sin_recoger:2035-06-01';
    const r = await encolar({ tipo: 'alerta_sin_recoger', clave, proveedorLogisticaId: null, usuarioIds: [interno, lider], cantidad: 7 });
    expect(r).toEqual({ creados: 2, pushPendientes: 0 });
    expect(await destinatariosDe(clave)).toEqual([interno, lider].sort((x, y) => x - y));
  });

  it('DTO unión: `solicitud_retirada` intacto y el de logística con nombres por JOIN y sin datos del titular', async () => {
    const companiaId = await compania('Concesionario Unión 15021');
    const [sol] = await tx`INSERT INTO flito_avisos_usuario (usuario_id, tipo, concepto, registro_id, motivo, creado_en)
      VALUES (${interno}, 'solicitud_retirada', 'impuesto', gen_random_uuid(), 'anulado', '2035-03-01T10:00:00Z') RETURNING id`;
    await encolar({ tipo: 'entregado', clave: `entregado:${OT}`, proveedorLogisticaId: null, organismoCodigo: ORG, companiaId,
      cantidad: 3, ref: { tipo: 'traslado', id: OT } });

    const r = await listarAvisosNoVistos(interno);
    expect(r.noVistos).toBe(2);
    const deLogistica = r.avisos.find((a) => a.tipo === 'entregado');
    expect(deLogistica).toEqual({
      id: expect.any(String), tipo: 'entregado', creadoEn: expect.any(String), vistoEn: null,
      concepto: null, motivo: null, idFlit: null, placa: null,
      refTipo: 'traslado', refId: OT, organismoNombre: 'Tránsito de prueba', companiaNombre: 'Concesionario Unión 15021', cantidad: 3,
    });
    expect(r.avisos.find((a) => a.id === String(sol!.id))).toEqual({
      id: String(sol!.id), tipo: 'solicitud_retirada', creadoEn: '2035-03-01T10:00:00.000Z', vistoEn: null,
      concepto: 'impuesto', motivo: 'anulado', idFlit: null, placa: null,
      refTipo: null, refId: null, organismoNombre: null, companiaNombre: null, cantidad: null,
    });
  });

  it('historial: 90 días, vistos y no vistos, 50 por página con cursor; fuera lo viejo y lo ajeno', async () => {
    const ahora = new Date('2035-06-01T12:00:00Z');
    const hace = (minutos: number) => new Date(ahora.getTime() - minutos * 60_000).toISOString();
    const ids: string[] = [];
    for (let i = 0; i < 55; i += 1) {
      const [a] = await tx`INSERT INTO flito_avisos_usuario (usuario_id, tipo, clave, creado_en, visto_en)
        VALUES (${mensajero}, 'ot_asignada', ${`ot_asignada:hist-${i}`}, ${hace(i * 60)}, ${i % 2 === 0 ? hace(i * 60 - 1) : null})
        RETURNING id`;
      ids.push(String(a!.id)); // del más reciente (i = 0) al más antiguo
    }
    await tx`INSERT INTO flito_avisos_usuario (usuario_id, tipo, clave, creado_en)
      VALUES (${mensajero}, 'ot_asignada', 'ot_asignada:hist-viejo', ${hace(91 * 24 * 60)})`;
    const [ajeno] = await tx`INSERT INTO flito_avisos_usuario (usuario_id, tipo, clave, creado_en)
      VALUES (${interno}, 'ot_asignada', 'ot_asignada:hist-ajeno', ${hace(5)}) RETURNING id`;

    const p1 = await listarHistorialAvisos(mensajero, undefined, ahora);
    expect(p1.avisos.map((a) => a.id)).toEqual(ids.slice(0, 50));
    expect(p1.avisos.some((a) => a.vistoEn !== null) && p1.avisos.some((a) => a.vistoEn === null)).toBe(true);
    expect(p1.siguiente).toBe(ids[49]);

    const p2 = await listarHistorialAvisos(mensajero, p1.siguiente!, ahora);
    expect(p2.avisos.map((a) => a.id)).toEqual(ids.slice(50)); // los 5 restantes; el de 91 días no sale
    expect(p2.siguiente).toBeNull();

    // Cursor ajeno o inexistente: página vacía, igual en los dos casos (no es oráculo de pertenencia).
    const conAjeno = await listarHistorialAvisos(mensajero, String(ajeno!.id), ahora);
    const conInexistente = await listarHistorialAvisos(mensajero, '00000000-0000-4000-8000-000000000999', ahora);
    expect(conAjeno).toEqual({ avisos: [], siguiente: null });
    expect(conInexistente).toEqual(conAjeno);
  });
});
