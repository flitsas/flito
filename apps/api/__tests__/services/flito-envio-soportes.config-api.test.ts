// Épica #14712 (bloques 3–5) — servicios de configuración, bandeja y reenvío con BD doble:
// · validación de la config (Zod + reglas que necesitan BD: usuario de prueba, correos de la compañía);
// · transiciones de estado sobre `fijarConfigEnvioSoportes` REAL: `elegible_desde` solo se mueve en la primera
//   activación tras la prueba; el resto de la versión se copia de la vigente; 409 si la base no es la vigente;
// · historial con «qué cambió»; bandeja (segmentos tiene/falta/enviado y DTO sin correos); reenvío encolado como
//   `reenvio` sin destinatarios fijados (el motor los re-resuelve al enviar).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

// ── BD doble: cada `select` toma la siguiente respuesta de la cola; los encadenados son «thenables». ──
const selectQueue: unknown[][] = [];
const txSelectQueue: unknown[][] = [];
const inserts: Array<Record<string, unknown>> = [];
const updates: Array<Record<string, unknown>> = [];
const executeMock = vi.fn();
function chain(queue: unknown[][]) {
  const resultado = Promise.resolve().then(() => queue.shift() ?? []);
  const c: Record<string, unknown> = {};
  for (const k of ['from', 'where', 'leftJoin', 'orderBy', 'limit', 'for', 'innerJoin']) c[k] = () => c;
  c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => resultado.then(ok, ko);
  return c;
}
const tx = {
  select: vi.fn(() => chain(txSelectQueue)),
  update: vi.fn(() => ({ set: (v: Record<string, unknown>) => { updates.push(v); return { where: () => Promise.resolve() }; } })),
  insert: vi.fn(() => ({
    values: (v: Record<string, unknown>) => { inserts.push(v); return { returning: () => Promise.resolve([{ id: 'nueva', ...v }]) }; },
  })),
};
const transactionMock = vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx));
vi.mock('../../src/db/client.js', () => ({
  db: {
    select: vi.fn(() => chain(selectQueue)),
    execute: (...a: unknown[]) => executeMock(...a),
    transaction: (fn: (t: unknown) => unknown) => transactionMock(fn as never),
  },
  getPoolStats: vi.fn(),
}));
const configAbiertaMock = vi.fn();
const configsAbiertasMock = vi.fn();
const configAbiertaPorIdMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js')>()),
  configAbierta: (...a: unknown[]) => configAbiertaMock(...a),
  configsAbiertas: (...a: unknown[]) => configsAbiertasMock(...a),
  configAbiertaPorId: (...a: unknown[]) => configAbiertaPorIdMock(...a),
}));
const soportesDeTramiteMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.elegibilidad.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.elegibilidad.js')>()),
  soportesDeTramite: (...a: unknown[]) => soportesDeTramiteMock(...a),
}));
const encolarMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.cola.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.cola.js')>()),
  encolarEnvioSoportes: (...a: unknown[]) => encolarMock(...a),
}));

const api = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.config-api.js');
const { bodyGuardarConfig, variablesAsuntoDesconocidas } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.esquemas.js');
const bandeja = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.bandeja.js');
const detalle = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.detalle.js');
const { db: dbMock } = await import('../../src/db/client.js');

const AHORA = new Date('2026-12-10T13:30:00Z'); // 08:30 Bogotá
const ANTES = new Date('2026-12-01T00:00:00Z');
const V1 = '11111111-1111-4111-8111-111111111111';
const TRAMITE = '33333333-3333-4333-8333-333333333333';
const version = (over: Record<string, unknown> = {}) => ({
  id: V1, lineaId: V1, companiaId: 7, nombre: null, estado: 'en_prueba',
  tiposSoporte: ['soat', 'impuesto'], horas: [8, 14],
  paraOrigenes: ['comprador'], ccOrigenes: ['compania'], paraLibres: [], ccLibres: [],
  organismosCodigos: [], usuarioPruebaId: 5, empaquetadoManualDefecto: 'un_correo_por_tramite',
  asuntoPlantilla: 'Soportes {placa}', elegibleDesde: ANTES, vigenteDesde: ANTES, vigenteHasta: null,
  fijadoPorId: 1, fijadoEn: ANTES, cerradoPorId: null, cerradoEn: null, ...over,
});
const CIA = { id: 7, nombre: 'Demo S.A.S.', correos: ['ops@example.com'] };
const body = (over: Record<string, unknown> = {}) => ({
  versionBaseId: null, tiposSoporte: ['soat'], horas: [8], paraOrigenes: ['comprador'], ccOrigenes: [],
  paraLibres: [], ccLibres: [], asuntoPlantilla: 'Soportes {placa}', usuarioPruebaId: 5, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  // `clearAllMocks` no vacía las colas `mockResolvedValueOnce`: un test que lanza antes de consumirlas (p. ej. el 422
  // de `transicion`) se las dejaría al siguiente. Estos dobles no tienen implementación por defecto: `mockReset` es seguro.
  for (const m of [
    configAbiertaMock, configsAbiertasMock, configAbiertaPorIdMock,
    soportesDeTramiteMock, encolarMock, executeMock,
  ]) m.mockReset();
  selectQueue.length = 0;
  txSelectQueue.length = 0;
  inserts.length = 0;
  updates.length = 0;
});

describe('validación de la configuración (Zod, UX §3.4)', () => {
  const errores = (b: Record<string, unknown>) => {
    const r = bodyGuardarConfig.safeParse(b);
    return r.success ? [] : r.error.issues.map((i) => i.message);
  };
  it('una config válida pasa y normaliza los correos libres', () => {
    const r = bodyGuardarConfig.parse(body({ ccOrigenes: ['libre'], ccLibres: [' Otro@Example.com '] }));
    expect(r.ccLibres).toEqual(['otro@example.com']);
  });
  it('Para no vacío, asunto no vacío, al menos un soporte y una hora', () => {
    expect(errores(body({ paraOrigenes: [] }))[0]).toMatch(/al menos un destinatario en Para/);
    expect(errores(body({ asuntoPlantilla: '  ' }))).toContain('Escribe el asunto.');
    expect(errores(body({ tiposSoporte: [] }))).toContain('Elige al menos un soporte.');
    expect(errores(body({ horas: [] }))).toContain('Elige al menos una hora.');
  });
  const DISJUNTOS = 'Cada origen (salvo otros correos) va en Para o en CC, no en los dos.';
  it('el correo del trámite y los de la compañía van en Para o en CC, no en los dos', () => {
    expect(errores(body({ ccOrigenes: ['comprador'] }))).toEqual([DISJUNTOS]);
    expect(errores(body({ paraOrigenes: ['compania'], ccOrigenes: ['compania'] }))).toEqual([DISJUNTOS]);
    expect(errores(body({ paraOrigenes: ['comprador', 'libre'], paraLibres: ['a@x.co'], ccOrigenes: [], ccLibres: [] }))).toEqual([]);
  });
  it('0349: «otros correos» (libre) en Para y en CC con correos distintos es válido', () => {
    const r = bodyGuardarConfig.safeParse(body({
      paraOrigenes: ['comprador', 'libre'], paraLibres: ['a@x.co'], ccOrigenes: ['libre'], ccLibres: [' B@X.co '],
    }));
    expect(r.success).toBe(true);
    expect(r.success && [r.data.paraLibres, r.data.ccLibres]).toEqual([['a@x.co'], ['b@x.co']]);
  });
  it('0349: el mismo correo libre en Para y en CC sigue siendo inválido (también si solo difiere en mayúsculas)', () => {
    expect(errores(body({ paraOrigenes: ['libre'], paraLibres: ['a@x.co'], ccOrigenes: ['libre'], ccLibres: ['a@x.co'] })))
      .toEqual(['«a@x.co» está en Para y en CC. Déjalo solo en uno.']);
    expect(errores(body({ paraOrigenes: ['libre'], paraLibres: ['A@x.co'], ccOrigenes: ['libre'], ccLibres: ['a@X.co'] })))
      .toEqual(['«a@x.co» está en Para y en CC. Déjalo solo en uno.']);
  });
  it('0349: comprador en Para y en CC sigue inválido aunque libre vaya en los dos', () => {
    expect(errores(body({
      paraOrigenes: ['comprador', 'libre'], paraLibres: ['a@x.co'], ccOrigenes: ['comprador', 'libre'], ccLibres: ['b@x.co'],
    }))).toEqual([DISJUNTOS]);
  });
  it('«otros correos» exige el origen libre y al revés (CHECK de la 0345)', () => {
    expect(errores(body({ paraLibres: ['a@x.co'] }))[0]).toMatch(/otros correos en Para/);
    expect(errores(body({ ccOrigenes: ['libre'] }))[0]).toMatch(/otros correos en CC/);
  });
  it('variables del asunto: exactamente las cuatro de la maqueta, con una llave (lo que reemplaza el motor)', () => {
    expect(variablesAsuntoDesconocidas('Soportes {placa} - {tramite} - {compania} - {tipoTramite}')).toEqual([]);
    expect(errores(body({ asuntoPlantilla: 'Soportes {placa} {tramite} {compania} {tipoTramite}' }))).toEqual([]);
    // Desconocida, forma antigua de dos llaves, con espacios, mal cerrada y con otra capitalización: todas fuera.
    expect(variablesAsuntoDesconocidas('{cliente} {{placa}} { placa } {placa}} {TipoTramite}'))
      .toEqual(['{cliente}', '{{placa}}', '{ placa }', '{placa}}', '{TipoTramite}']);
  });
  it('una variable desconocida es 400 con un mensaje que nombra las válidas', () => {
    expect(errores(body({ asuntoPlantilla: 'Soportes {cliente}' }))).toEqual([
      '{cliente} no es una variable válida del asunto. Usa {placa}, {tramite}, {compania} o {tipoTramite}.',
    ]);
    expect(errores(body({ asuntoPlantilla: 'Soportes {{placa}}' }))[0]).toMatch(/^\{\{placa\}\} no es una variable válida/);
  });
  it('en prueba sin usuario de prueba es 400', () => {
    expect(errores(body({ estado: 'en_prueba', usuarioPruebaId: null })))
      .toContain('Para dejarla en prueba, elige el usuario de prueba.');
  });
  it('no acepta campos que no son del contrato (strict)', () => {
    expect(bodyGuardarConfig.safeParse({ ...body(), correosCompania: ['x@x.co'] }).success).toBe(false);
  });
});

describe('PUT — guardar versión (reglas con BD)', () => {
  it('nueva: arranca en_prueba con elegible_desde = ahora y horas ordenadas', async () => {
    selectQueue.push([CIA], [{ id: 5 }]); // compañía, usuario de prueba válido
    txSelectQueue.push([]); // sin abierta
    configsAbiertasMock.mockResolvedValue([]);
    selectQueue.push([CIA]); // leerConfigCompania → compañía
    await api.guardarConfigCompania({ companiaId: 7, body: bodyGuardarConfig.parse(body({ horas: [14, 8] })), userId: 9, ahora: AHORA });
    expect(inserts[0]).toMatchObject({ estado: 'en_prueba', elegibleDesde: AHORA, horas: [8, 14], companiaId: 7, fijadoPorId: 9 });
  });
  it('nueva pidiendo activa → 422 config_nueva_en_prueba, sin escribir', async () => {
    selectQueue.push([CIA], [{ id: 5 }]);
    txSelectQueue.push([]);
    await expect(api.guardarConfigCompania({
      companiaId: 7, body: bodyGuardarConfig.parse(body({ estado: 'activa' })), userId: 9, ahora: AHORA,
    })).rejects.toMatchObject({ code: 'config_nueva_en_prueba', status: 422 });
    expect(inserts).toHaveLength(0);
  });
  it('correos de la compañía como origen sin correos → 422 compania_sin_correos, sin transacción', async () => {
    selectQueue.push([{ ...CIA, correos: [] }]);
    await expect(api.guardarConfigCompania({
      companiaId: 7, body: bodyGuardarConfig.parse(body({ ccOrigenes: ['compania'] })), userId: 9,
    })).rejects.toMatchObject({ code: 'compania_sin_correos', status: 422 });
    expect(transactionMock).not.toHaveBeenCalled();
  });
  it('usuario de prueba inexistente, inactivo o externo → 422 usuario_prueba_invalido', async () => {
    selectQueue.push([CIA], []);
    await expect(api.guardarConfigCompania({ companiaId: 7, body: bodyGuardarConfig.parse(body()), userId: 9 }))
      .rejects.toMatchObject({ code: 'usuario_prueba_invalido', status: 422 });
    expect(transactionMock).not.toHaveBeenCalled();
  });
  it('compañía inexistente → 404', async () => {
    selectQueue.push([]);
    await expect(api.guardarConfigCompania({ companiaId: 7, body: bodyGuardarConfig.parse(body()), userId: 9 }))
      .rejects.toMatchObject({ code: 'no_encontrado', status: 404 });
  });
  it('la versión base ya está cerrada (otro guardó) → 404, sin cerrar ni abrir versiones', async () => {
    selectQueue.push([CIA], [{ id: 5 }]);
    txSelectQueue.push([{
      id: V1, lineaId: V1, nombre: null, organismosCodigos: [], estado: 'activa',
      elegibleDesde: ANTES, companiaId: 7, vigenteHasta: ANTES,
    }]);
    await expect(api.guardarConfigCompania({
      companiaId: 7, body: bodyGuardarConfig.parse(body({ versionBaseId: V1 })), userId: 9, ahora: AHORA,
    })).rejects.toMatchObject({ code: 'no_encontrado', status: 404 });
    expect(updates).toHaveLength(0);
    expect(inserts).toHaveLength(0);
  });
});

describe('transiciones de estado — elegible_desde solo en la primera activación', () => {
  const transicion = async (abierta: ReturnType<typeof version>, estado: 'activa' | 'en_prueba' | 'pausada', previaNoPausada?: string) => {
    configAbiertaPorIdMock.mockResolvedValueOnce(abierta);
    txSelectQueue.push([{
      id: abierta.id, lineaId: abierta.lineaId, nombre: abierta.nombre,
      organismosCodigos: abierta.organismosCodigos, estado: abierta.estado,
      elegibleDesde: abierta.elegibleDesde, companiaId: abierta.companiaId, vigenteHasta: null,
    }]);
    if (previaNoPausada) txSelectQueue.push([{ estado: previaNoPausada }]);
    configsAbiertasMock.mockResolvedValue([{ ...abierta, estado }]);
    selectQueue.push([CIA], []); // leerConfigCompania: compañía y personas
    return api.cambiarEstadoConfig({ companiaId: 7, versionBaseId: abierta.id, estado, userId: 9, ahora: AHORA });
  };
  it('en_prueba → activa: la referencia del histórico pasa a «ahora» y el resto se copia', async () => {
    await transicion(version({ estado: 'en_prueba' }), 'activa');
    expect(updates[0]).toMatchObject({ vigenteHasta: AHORA, cerradoPorId: 9 });
    expect(inserts[0]).toMatchObject({
      estado: 'activa', elegibleDesde: AHORA, tiposSoporte: ['soat', 'impuesto'], horas: [8, 14],
      paraOrigenes: ['comprador'], ccOrigenes: ['compania'], asuntoPlantilla: 'Soportes {placa}', usuarioPruebaId: 5,
    });
  });
  it('activa → pausada y pausada → activa (venía de activa): heredan la referencia', async () => {
    await transicion(version({ estado: 'activa' }), 'pausada');
    expect(inserts[0]).toMatchObject({ estado: 'pausada', elegibleDesde: ANTES });
    await transicion(version({ estado: 'pausada' }), 'activa', 'activa');
    expect(inserts[1]).toMatchObject({ estado: 'activa', elegibleDesde: ANTES });
  });
  it('pausada → activa cuando lo último en marcha fue la prueba: es la primera activación (mueve)', async () => {
    await transicion(version({ estado: 'pausada' }), 'activa', 'en_prueba');
    expect(inserts[0]).toMatchObject({ estado: 'activa', elegibleDesde: AHORA });
  });
  it('activa → en_prueba hereda; probar de nuevo y activar vuelve a mover', async () => {
    await transicion(version({ estado: 'activa' }), 'en_prueba');
    expect(inserts[0]).toMatchObject({ estado: 'en_prueba', elegibleDesde: ANTES });
  });
  it('a en_prueba sin usuario de prueba → 422 sin_usuario_prueba', async () => {
    await expect(transicion(version({ estado: 'activa', usuarioPruebaId: null }), 'en_prueba'))
      .rejects.toMatchObject({ code: 'sin_usuario_prueba', status: 422 });
    expect(inserts).toHaveLength(0);
  });
  it('mismo estado: no escribe (idempotente)', async () => {
    configAbiertaPorIdMock.mockResolvedValue(version({ estado: 'activa' }));
    configsAbiertasMock.mockResolvedValue([version({ estado: 'activa' })]);
    selectQueue.push([CIA], []);
    await api.cambiarEstadoConfig({ companiaId: 7, versionBaseId: V1, estado: 'activa', userId: 9, ahora: AHORA });
    expect(transactionMock).not.toHaveBeenCalled();
  });
  it('sin programación abierta → 404; de otra compañía → 404', async () => {
    configAbiertaPorIdMock.mockResolvedValueOnce(null);
    await expect(api.cambiarEstadoConfig({ companiaId: 7, versionBaseId: V1, estado: 'activa', userId: 9 }))
      .rejects.toMatchObject({ status: 404 });
    configAbiertaPorIdMock.mockResolvedValueOnce(version({ companiaId: 99 }));
    await expect(api.cambiarEstadoConfig({ companiaId: 7, versionBaseId: V1, estado: 'activa', userId: 9 }))
      .rejects.toMatchObject({ status: 404 });
  });
});

describe('lectura e historial', () => {
  it('GET: programaciones + correos de la compañía, usuario de prueba y próximo envío (activa)', async () => {
    configsAbiertasMock.mockResolvedValue([version({ estado: 'activa' })]);
    selectQueue.push([CIA], [{ id: 5, nombre: 'Admin Demo', correo: 'admin.demo@example.com' }, { id: 1, nombre: 'Ana', correo: null }]);
    const r = await api.leerConfigCompania(7, AHORA);
    expect(r.correosCompania).toEqual(['ops@example.com']);
    expect(r.compania.autogestionaImpuestos).toBe(false);
    expect(r.programaciones).toHaveLength(1);
    expect(r.vigente).toMatchObject({
      estado: 'activa', lineaId: V1, organismosCodigos: [],
      usuarioPrueba: { id: 5, nombre: 'Admin Demo', correo: 'admin.demo@example.com' },
      fijadoPor: { id: 1, nombre: 'Ana' }, vigenteHasta: null,
    });
    expect(r.proximoEnvio).toBe('2026-12-10T19:00:00.000Z'); // 14:00 Bogotá
  });
  it('Bug #15243: el GET dice si la compañía autogestiona impuestos', async () => {
    configsAbiertasMock.mockResolvedValueOnce([]);
    selectQueue.push([{ ...CIA, autogestionaImpuestos: true }]);
    expect((await api.leerConfigCompania(7, AHORA)).compania).toEqual({
      id: 7, nombre: CIA.nombre, autogestionaImpuestos: true,
    });
  });
  it('GET pausada: sin próximo envío; sin config: vigente null', async () => {
    configsAbiertasMock.mockResolvedValueOnce([version({ estado: 'pausada' })]);
    selectQueue.push([CIA], []);
    expect((await api.leerConfigCompania(7, AHORA)).proximoEnvio).toBeNull();
    configsAbiertasMock.mockResolvedValueOnce([]);
    selectQueue.push([CIA]);
    expect((await api.leerConfigCompania(7, AHORA)).vigente).toBeNull();
  });
  it('historial: más reciente primero y «qué cambió» frente a la anterior; la primera es «creada»', () => {
    const v1 = version({ id: 'a' });
    const v2 = version({ id: 'b', estado: 'activa', horas: [8, 14, 16] });
    const v3 = version({ id: 'c', estado: 'activa', horas: [16, 14, 8], ccOrigenes: ['compania', 'libre'], ccLibres: ['x@x.co'] });
    expect(api.camposCambiados(v1 as never, v2 as never)).toEqual(['estado', 'horas']);
    expect(api.camposCambiados(v2 as never, v3 as never)).toEqual(['cc']);
  });
  it('historial pide una versión de más para calcular el cambio de la última devuelta', async () => {
    selectQueue.push([CIA], [version({ id: 'c', estado: 'activa' }), version({ id: 'b' }), version({ id: 'a' })], []);
    const r = await api.historialConfigCompania(7, 2);
    expect(r.versiones.map((v) => [v.version.id, v.creada, v.cambios])).toEqual([['c', false, ['estado']], ['b', false, []]]);
  });
});

describe('bandeja — segmentos tiene / falta / enviado (bloque 4)', () => {
  const fila = (over: Record<string, unknown>) => ({
    tramite_id: TRAMITE, id_flit: 'FL2-1', tipo_tramite: 'Traspaso', plate_complete: 'ZZA101', compania_id: 7,
    compania_nombre: 'Demo', estado_config: 'activa', estado_soat: 'tiene', estado_impuesto: 'falta',
    estado_derecho_transito: 'falta', sin_correo_comprador: false, en_cola_desde: null, proximo_intento_en: null,
    ue_fecha: null, segmento: 'por_enviar', ...over,
  });
  it('arma el DTO: chip por cada tipo del catálogo (no de la config), segmento y último envío, sin correos', async () => {
    executeMock
      .mockResolvedValueOnce([{ segmento: 'faltan', n: 3 }, { segmento: 'enviado', n: 2 }, { segmento: 'por_enviar', n: 1 }])
      .mockResolvedValueOnce([
        fila({}),
        fila({
          estado_impuesto: 'tiene', estado_derecho_transito: 'tiene', segmento: 'enviado',
          ue_fecha: '2026-12-09T13:02:00Z', ue_resultado: 'enviado',
          ue_origen: 'reenvio', ue_modo: 'real', ue_codigo: 'enviado', ue_por_id: 4, ue_por_nombre: 'Ana Pérez',
          ue_reemplazo: false,
        }),
        fila({
          tramite_id: 'otro', segmento: 'enviado', ue_fecha: '2026-12-10T13:02:00Z', ue_resultado: 'enviado',
          ue_origen: 'automatico', ue_modo: 'real', ue_codigo: 'enviado', ue_por_id: null, ue_reemplazo: true,
        }),
      ])
      .mockResolvedValueOnce([{ hay: true }]);
    const r = await bandeja.buscarBandejaEnvioSoportes({ pagina: 1, tamano: 25 });
    expect(r.conteos).toEqual({ por_enviar: 1, faltan: 3, en_cola: 0, enviado: 2, con_problema: 0, todos: 6 });
    expect(r.total).toBe(6);
    expect(r.hayConfiguradas).toBe(true);
    // Catálogo completo: soat tiene → listo manual (por_enviar) aunque falten impuesto/derecho.
    expect(r.filas[0].soportes).toEqual([
      { tipo: 'soat', estado: 'tiene' }, { tipo: 'impuesto', estado: 'falta' }, { tipo: 'derecho_transito', estado: 'falta' },
    ]);
    expect(r.filas[0].segmento).toBe('por_enviar');
    expect(r.filas[1]).toMatchObject({
      segmento: 'enviado',
      soportes: [
        { tipo: 'soat', estado: 'tiene' }, { tipo: 'impuesto', estado: 'tiene' }, { tipo: 'derecho_transito', estado: 'tiene' },
      ],
      ultimoEnvio: {
        resultado: 'enviado', origen: 'reenvio', modo: 'real', reemplazoSoportes: false, solicitadoPor: { id: 4, nombre: 'Ana Pérez' },
      },
    });
    // «Soporte reemplazado»: el último envío automático salió porque cambió un soporte ya enviado.
    expect(r.filas[2].ultimoEnvio).toMatchObject({ origen: 'automatico', reemplazoSoportes: true, solicitadoPor: null });
    expect(JSON.stringify(r)).not.toMatch(/@/);
  });
  it('con segmento, el total es el conteo de ese segmento', async () => {
    executeMock.mockResolvedValueOnce([{ segmento: 'faltan', n: 3 }]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ hay: true }]);
    expect((await bandeja.buscarBandejaEnvioSoportes({ pagina: 1, tamano: 25, segmento: 'faltan' })).total).toBe(3);
  });
  it('SQL: precedencia en_cola > con_problema > enviado (REAL con la firma vigente) > faltan > por_enviar', () => {
    const { sql: texto, params } = new PgDialect().sqlToQuery(bandeja.sentenciaPaginaBandeja({
      pagina: 2, tamano: 10, segmento: 'enviado', texto: 'ZZ%A', tipoFalta: 'impuesto',
    }));
    const i = (s: string) => texto.indexOf(s);
    expect(i("THEN 'en_cola'")).toBeLessThan(i("THEN 'con_problema'"));
    expect(i("THEN 'con_problema'")).toBeLessThan(i("THEN 'enviado'"));
    expect(i("THEN 'enviado'")).toBeLessThan(i("THEN 'faltan'"));
    expect(texto).toMatch(/r\.firma_soportes = b\.firma\s+AND r\.resultado = 'enviado' AND r\.modo = 'real'/);
    expect(texto).toContain("r.origen <> 'probar'");
    // «Soporte reemplazado» del último envío: automático real + un envío real ANTERIOR del trámite con OTRA firma.
    expect(texto).toMatch(/\(r\.origen = 'automatico' AND r\.modo = 'real' AND r\.firma_soportes IS NOT NULL AND EXISTS \(/);
    expect(texto).toMatch(/pr\.resultado = 'enviado' AND pr\.modo = 'real' AND pr\.created_at < r\.created_at\s+AND pr\.firma_soportes <> r\.firma_soportes/);
    expect(texto).toContain('AS ue_reemplazo');
    expect(texto).toContain("b.estado_impuesto IN ('falta','formato_no_admitido')");
    // El texto del usuario va como parámetro escapado, nunca concatenado en el SQL.
    expect(texto).not.toContain('ZZ');
    expect(params).toContain('%ZZ\\%A%');
    expect(params).toEqual(expect.arrayContaining(['enviado', 10, 10]));
  });
  it('Bug #15151: catálogo completo (no c.tipos_soporte), listo = OR de presentes, formato PDF/JPEG/PNG y firma sha256', () => {
    const { sql: texto } = new PgDialect().sqlToQuery(bandeja.sentenciaConteosBandeja({}));
    expect(texto).not.toContain("'soat' = ANY(c.tipos_soporte)");
    expect(texto).toContain("IN ('application/pdf', 'image/jpeg', 'image/png')");
    // Listo manual: al menos un tipo presente (OR), no «todos los de la config» (AND).
    expect(texto).toMatch(/\(so\.id IS NOT NULL AND .+\) OR \(im\.id IS NOT NULL AND .+\) OR \(de\.id IS NOT NULL AND/);
    expect(texto).toContain("encode(sha256(convert_to(concat_ws('|', CASE WHEN (de.id IS NOT NULL");
    // Bug #15200: las programaciones abiertas se pliegan en un LATERAL (alias `cfg`), una fila por trámite.
    expect(texto).toContain('cfg.vigente_hasta IS NULL');
    expect(texto).toContain('HAVING count(*) > 0');
  });
});

describe('reenvío (bloque 5)', () => {
  const conSoportes = (completo = true) => ({
    tramiteId: TRAMITE, companiaId: 7, placa: 'ZZA101',
    porTipo: new Map([
      ['soat', { soporteId: 's1', tipo: 'soat', hash: 'h1', contentType: 'application/pdf', tamanoBytes: 10 }],
      ...(completo ? [['impuesto', { soporteId: 's2', tipo: 'impuesto', hash: 'h2', contentType: 'application/pdf', tamanoBytes: 10 }]] : []),
    ] as never),
  });
  it('encola `reenvio` con el usuario y la firma vigente; no fija destinatarios (el motor usa los ACTUALES)', async () => {
    selectQueue.push([{ id: TRAMITE, placa: 'ZZA101', companiaId: 7 }]);
    configAbiertaMock.mockResolvedValue(version({ estado: 'activa' }));
    soportesDeTramiteMock.mockResolvedValue(conSoportes());
    encolarMock.mockResolvedValue({ insertado: true, id: 'o-9' });
    const r = await detalle.reenviarSoportes({ tramiteId: TRAMITE, userId: 9 });
    expect(r).toEqual({ encolado: true, outboxId: 'o-9', companiaId: 7 });
    const e = encolarMock.mock.calls[0][0];
    expect(e).toMatchObject({
      tramiteId: TRAMITE, companiaId: 7, configId: V1, origenCola: 'reenvio', solicitadoPorId: 9,
    });
    expect(e.firmaSoportes).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(e)).not.toContain('destinatarios');
  });
  it('config pausada → 422; soportes incompletos → 422; ya en cola → 409; sin config ni tipos → 422', async () => {
    const tramite = () => selectQueue.push([{ id: TRAMITE, placa: 'ZZA101', companiaId: 7 }]);
    tramite(); configAbiertaMock.mockResolvedValueOnce(version({ estado: 'pausada' }));
    await expect(detalle.reenviarSoportes({ tramiteId: TRAMITE, userId: 9 })).rejects.toMatchObject({ code: 'config_pausada', status: 422 });
    tramite(); configAbiertaMock.mockResolvedValueOnce(version({ estado: 'activa' })); soportesDeTramiteMock.mockResolvedValueOnce(conSoportes(false));
    await expect(detalle.reenviarSoportes({ tramiteId: TRAMITE, userId: 9 })).rejects.toMatchObject({ code: 'soportes_incompletos', status: 422 });
    tramite(); configAbiertaMock.mockResolvedValueOnce(version({ estado: 'en_prueba' })); soportesDeTramiteMock.mockResolvedValueOnce(conSoportes());
    encolarMock.mockResolvedValueOnce({ insertado: false, id: null });
    await expect(detalle.reenviarSoportes({ tramiteId: TRAMITE, userId: 9 })).rejects.toMatchObject({ code: 'ya_en_cola', status: 409 });
    // Sin config abierta: hace falta tipos (y Para) en el body; no es 404.
    tramite(); configAbiertaMock.mockResolvedValueOnce(null);
    await expect(detalle.reenviarSoportes({ tramiteId: TRAMITE, userId: 9 })).rejects.toMatchObject({
      code: 'soportes_incompletos', status: 422,
    });
    expect(encolarMock).toHaveBeenCalledTimes(1);
  });
});

describe('sección Envíos del detalle (bloque 5)', () => {
  const acta = (over: Record<string, unknown>) => ({
    id: 'r1', createdAt: new Date('2026-12-10T13:02:00Z'), resultado: 'enviado', origen: 'automatico', modo: 'real',
    codigo: 'enviado', motivo: null, destinatarios: [{ correo: 'c@x.co', origen: 'comprador', rol: 'para' }],
    destinatariosPurgadosEn: null, soportes: [{ soporteId: 's1', tipo: 'soat', hash: 'h1', tamanoBytes: 10 }],
    solicitadoPor: null, ...over,
  });
  it('cada envío dice si fue un «soporte reemplazado» (derivado del acta, no de la fila del outbox)', async () => {
    selectQueue.push([{ id: TRAMITE, placa: 'ZZA101', companiaId: 7 }], [{ id: 7, nombre: 'Demo' }], [
      { r: acta({ id: 'r2' }), porNombre: null, reemplazo: true },
      { r: acta({ id: 'r1', createdAt: new Date('2026-12-09T13:02:00Z') }), porNombre: null, reemplazo: false },
    ]);
    configAbiertaMock.mockResolvedValue(version({ estado: 'pausada' }));
    soportesDeTramiteMock.mockResolvedValue(null);
    executeMock.mockResolvedValue([]);
    const r = await detalle.enviosDelTramite(TRAMITE);
    expect(r.envios.map((e) => [e.id, e.reemplazoSoportes])).toEqual([['r2', true], ['r1', false]]);
    // La columna calculada del SELECT es la misma regla que la bandeja, anclada a la tabla sin alias.
    const proyeccion = (dbMock.select as unknown as { mock: { calls: unknown[][] } }).mock.calls
      .map((c) => c[0] as Record<string, unknown> | undefined).find((p) => p && 'reemplazo' in p)!;
    const { sql: texto } = new PgDialect().sqlToQuery(proyeccion.reemplazo as never);
    expect(texto).toContain("(flito_envio_soportes_registro.origen = 'automatico' AND flito_envio_soportes_registro.modo = 'real'");
    expect(texto).toContain('pr.created_at < flito_envio_soportes_registro.created_at');
    expect(texto).toContain('pr.firma_soportes <> flito_envio_soportes_registro.firma_soportes');
  });

  // Cola del detalle: trámite, compañía, envíos y, después, lo que lee `destinatariosPara` (motor real, sin doble).
  const detalleCon = (config: ReturnType<typeof version>, ...lecturasDestinatarios: unknown[][]) => {
    selectQueue.push([{ id: TRAMITE, placa: 'ZZA101', companiaId: 7 }], [{ id: 7, nombre: 'Demo' }], [], ...lecturasDestinatarios);
    configAbiertaMock.mockResolvedValue(config);
    soportesDeTramiteMock.mockResolvedValue(null);
    executeMock.mockResolvedValue([]);
    return detalle.enviosDelTramite(TRAMITE);
  };
  it('config activa: los destinatarios actuales son los de la config (Para/CC por origen), no la prueba', async () => {
    const r = await detalleCon(
      version({ estado: 'activa', paraLibres: [], ccOrigenes: ['compania', 'libre'], ccLibres: ['otro@example.com'] }),
      [{ correo: 'comprador@example.com' }], // comprador principal (origen de Para)
      [{ correos: ['ops@example.com'] }], // correos de la compañía (origen de CC)
    );
    expect(r.destinatariosActuales).toEqual({
      para: ['comprador@example.com'], cc: ['ops@example.com', 'otro@example.com'], soloPrueba: false,
    });
    expect(selectQueue).toHaveLength(0); // consumió comprador y compañía: no leyó el usuario de prueba
  });
  it('config en_prueba: solo el correo del usuario de prueba, marcado soloPrueba', async () => {
    const r = await detalleCon(version({ estado: 'en_prueba', usuarioPruebaId: 5 }), [{ email: 'prueba@example.com' }]);
    expect(r.destinatariosActuales).toEqual({ para: ['prueba@example.com'], cc: [], soloPrueba: true });
    expect(selectQueue).toHaveLength(0);
  });
});
