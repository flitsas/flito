// Épica #15021, N2 (delta G3, G6, G7 y §4) — los caminos automáticos que crean tramos desde FLIT
// (`flito-logistica-tramos-auto.service.ts`): la recepción por correo, la entrega programada y la salida externa. El
// núcleo (`crearTramo`), la libreta (`resolverDireccionEntrega`), R14, el pool de 1a y los avisos son dobles: aquí se
// prueba la orquestación (reglas de documentos, qué tramo pide, el aviso y la patada, la firma del tercero, la
// auditoría sin PII). Lo que solo prueba la BD (bloqueos, el índice de línea viva) va en
// `db/flito-logistica.flit.pg.test.ts`. G5 (`mensajerosParaProgramar`, del servicio de FLIT) va al final: usa el mismo
// doble de tabla, con la lista de mensajeros asignables (`mensajerosParaActa`, R14) como doble.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request } from 'express';

const h = vi.hoisted(() => {
  type Fn = (...a: unknown[]) => unknown;
  const nombre = (t: unknown) => (t as Record<symbol, string>)?.[Symbol.for('drizzle:Name')];
  const cadena = (filas: unknown[]) => {
    const valor = Promise.resolve(filas);
    const c: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'leftJoin', 'innerJoin', 'limit', 'orderBy', 'returning', 'for', 'onConflictDoNothing']) c[m] = () => c;
    c.then = (ok: Fn, ko: Fn) => valor.then(ok, ko);
    c.catch = (ko: Fn) => valor.catch(ko);
    return c;
  };
  const colas = new Map<string, unknown[][]>();
  const ops: Array<{ op: 'insert' | 'update'; tabla: string; valores: Record<string, unknown> | Array<Record<string, unknown>> }> = [];
  const db: Record<string, unknown> = {
    select: vi.fn(() => ({ from: (t: unknown) => cadena(colas.get(nombre(t))?.shift() ?? []) })),
    insert: vi.fn((t: unknown) => ({
      values: (v: Record<string, unknown> | Array<Record<string, unknown>>) => {
        ops.push({ op: 'insert', tabla: nombre(t), valores: v });
        return cadena((Array.isArray(v) ? v : [v]).map((x, i) => ({ id: `nuevo-${i}`, ...x })));
      },
    })),
    update: vi.fn((t: unknown) => ({
      set: (v: Record<string, unknown>) => { ops.push({ op: 'update', tabla: nombre(t), valores: v }); return cadena([]); },
    })),
    execute: vi.fn(async () => []),
  };
  db.transaction = vi.fn(async (fn: (t: unknown) => unknown) => fn(db));
  return {
    db, colas, ops,
    crearTramo: vi.fn(), insertarFirmaSesion: vi.fn(), encolar: vi.fn(), patear: vi.fn(), resolver: vi.fn(),
    exigirMensajero: vi.fn(), clasificar: vi.fn(), asegurar: vi.fn(), bloquear: vi.fn(), estadoRecogida: vi.fn(),
    eventos: vi.fn(), candado: vi.fn(), motivo: vi.fn(), pdf: vi.fn(), upload: vi.fn(), audit: vi.fn(), mensajerosActa: vi.fn(),
    remove: vi.fn(),
  };
});

vi.mock('../../../src/db/client.js', () => ({ db: h.db, getPoolStats: vi.fn() }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: h.audit }));
vi.mock('../../../src/services/storage.js', () => ({
  uploadEntityDocument: h.upload, removeEntityDocument: h.remove, presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
vi.mock('../../../src/modules/flito-logistica/flito-logistica.acta-pdf.js', () => ({ generarActaPdf: h.pdf }));
vi.mock('../../../src/modules/flito-avisos/flito-avisos.escritura.js', () => ({ encolarAvisoLogistica: h.encolar }));
vi.mock('../../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: h.patear }));
vi.mock('../../../src/modules/flito-logistica/flito-logistica.direccion-entrega.js', () => ({ resolverDireccionEntrega: h.resolver }));
vi.mock('../../../src/modules/flito-logistica/flito-logistica.mensajeros.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica.mensajeros.js')>(), exigirMensajeroAsignable: h.exigirMensajero,
  mensajerosParaActa: h.mensajerosActa,
}));
vi.mock('../../../src/modules/flito-logistica/flito-logistica-motivos.service.js', () => ({ idMotivoLlegadaDelSistema: h.motivo }));
vi.mock('../../../src/modules/flito-logistica/flito-logistica-recogida.pool.js', () => ({ clasificarLlaves: h.clasificar }));
vi.mock('../../../src/modules/flito-logistica/flito-logistica-recogida.comun.js', () => ({
  tomarCandadoPool: h.candado, bloquearDocumentos: h.bloquear, estadoRecogidaDe: h.estadoRecogida, insertarEventosRecogida: h.eventos,
}));
vi.mock('../../../src/modules/flito-logistica/flito-logistica.elegibilidad.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica.elegibilidad.js')>(), asegurarDocumentos: h.asegurar,
}));
vi.mock('../../../src/modules/flito-logistica/flito-logistica-traslados.nucleo.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica-traslados.nucleo.js')>(),
  crearTramo: h.crearTramo, insertarFirmaSesion: h.insertarFirmaSesion,
}));

const auto = await import('../../../src/modules/flito-logistica/flito-logistica-tramos-auto.service.js');
const flit = await import('../../../src/modules/flito-logistica/flito-logistica-flit.service.js');
const { MensajeroNoAsignableError } = await import('../../../src/modules/flito-logistica/flito-logistica.mensajeros.js');
const { log } = await import('../../../src/modules/flito-logistica/flito-logistica.base.js');
const { LibretaSoloLecturaError } = await import('../../../src/modules/flito-logistica/flito-logistica-direcciones.service.js');

const PROV = '15021000-0000-4000-8000-0000000000a1';
const D1 = '15021000-0000-4000-8000-0000000000d1';
const D2 = '15021000-0000-4000-8000-0000000000d2';
const T1 = '15021000-0000-4000-8000-0000000000e1';
const T2 = '15021000-0000-4000-8000-0000000000e2';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const req = { headers: {} } as unknown as Request;
const ctxSinEnlace = { userId: 7, username: 'op.flit', role: 'admin', operaAjenas: false, alcance: { enlace: 'ninguno' } as const, req };
const ctxProveedor = { ...ctxSinEnlace, userId: 77, alcance: { enlace: 'proveedor', proveedorId: PROV } as const };

const compania = (over: Record<string, unknown> = {}) => ({ id: 5, nombre: 'ACME', documento: '900100200', autogestionable: false, proveedorId: PROV, ...over });
const doc = (id: string, over: Record<string, unknown> = {}) => ({ id, estado: 'en_flit', tipo: 'licencia_transito', tramiteId: `t-${id}`, companiaId: 5, proveedorId: PROV, ...over });
const tramo = (concepto = 'logistica_flit_cliente', id = 'tr-1') => ({
  trasladoId: id, actaId: `acta-${id}`, creado: true, mensajeroId: 9,
  lineas: [{ id: 'l-1', documentoId: D1, concepto, precio: concepto === 'sin_tarifa' ? null : 12000, tarifaVigenciaId: null, cobraEnLineaId: null }],
});
const cola = (tabla: string, ...filas: unknown[][]) => h.colas.set(tabla, [...(h.colas.get(tabla) ?? []), ...filas]);
const ops = (op: 'insert' | 'update', tabla: string) => h.ops.filter((o) => o.op === op && o.tabla === tabla).map((o) => o.valores);
const programar = (over: Record<string, unknown> = {}) => ({ companiaId: 5, documentoIds: [D1], mensajeroId: 9, direccion: null, ...over }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  h.colas.clear();
  h.ops.length = 0;
  h.crearTramo.mockResolvedValue(tramo());
  h.encolar.mockResolvedValue({ creados: 1, pushPendientes: 1 });
  h.resolver.mockResolvedValue(null);
  h.exigirMensajero.mockResolvedValue(undefined);
  h.motivo.mockResolvedValue('motivo-correo');
  h.pdf.mockResolvedValue('acta.pdf');
  h.upload.mockResolvedValue('flito-logistica-firmas/ref/firma.png');
  h.remove.mockResolvedValue(undefined);
  h.audit.mockResolvedValue(undefined);
  h.insertarFirmaSesion.mockResolvedValue('firma-1');
});

describe('G6 — programar entrega', () => {
  it('pide el tramo FLIT → cliente con el mensajero, `entrega_programada` y la dirección resuelta; aviso con push y patada', async () => {
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1)]);
    const dir = { direccionId: 'dir-1', direccion: 'Calle 1 # 2-3', municipio: 'Loma Verde', indicaciones: null, contactoNombre: 'Recibe', contactoTelefono: '3000000000' };
    h.resolver.mockResolvedValue(dir);
    const r = await auto.programarEntrega(programar({ direccion: { direccionId: 'dir-1' } }), ctxSinEnlace);
    expect(r).toEqual({ trasladoId: 'tr-1', actaId: 'acta-tr-1', documentos: 1, sinTarifa: false });
    const [, entrada] = h.crearTramo.mock.calls[0]!;
    expect(entrada).toMatchObject({
      companiaId: 5, origen: 'flit', destino: 'cliente', medio: 'mensajero', mensajeroId: 9, direccion: null, direccionEntrega: dir,
      evento: { origen: 'entrega_programada', ref: null }, estadoInicial: 'registrado',
      compania: { nombre: 'ACME', documento: '900100200', proveedorId: PROV },
      documentos: [{ id: D1, estado: 'en_flit', tipo: 'licencia_transito', tramiteId: `t-${D1}`, proveedorId: PROV }],
    });
    expect(entrada).not.toHaveProperty('proveedorLogisticaId'); // sin explícito: el núcleo valida el dueño de cada LT
    expect(h.exigirMensajero).toHaveBeenCalledWith(h.db, 9, ctxSinEnlace.alcance, PROV);
    expect(h.encolar).toHaveBeenCalledWith(h.db, {
      tipo: 'entrega_programada', clave: 'entrega_programada:tr-1', proveedorLogisticaId: PROV,
      ref: { tipo: 'traslado', id: 'tr-1' }, companiaId: 5, cantidad: 1, usuarioIds: [9],
    });
    expect(h.patear).toHaveBeenCalledOnce();
    expect(h.pdf).toHaveBeenCalledWith('acta-tr-1', req);
    expect(h.audit).toHaveBeenCalledOnce(); // solo el tramo: no se guardó dirección
  });

  it('despacharAhora: true → el tramo nace `en_ruta`; omitido o false → `registrado`', async () => {
    cola('clients', [compania()], [compania()], [compania()]);
    cola('flito_logistica_documentos', [doc(D1)], [doc(D1)], [doc(D1)]);
    await auto.programarEntrega(programar({ despacharAhora: true }), ctxSinEnlace);
    expect(h.crearTramo.mock.calls[0]![1]).toMatchObject({ estadoInicial: 'en_ruta' });
    expect(h.audit.mock.calls[0]![1].detail).toMatch(/programada y despachada/);
    await auto.programarEntrega(programar({ despacharAhora: false }), ctxSinEnlace);
    expect(h.crearTramo.mock.calls[1]![1]).toMatchObject({ estadoInicial: 'registrado' });
    await auto.programarEntrega(programar(), ctxSinEnlace);
    expect(h.crearTramo.mock.calls[2]![1]).toMatchObject({ estadoInicial: 'registrado' });
  });

  it('P12: sin vigencia la línea queda `sin_tarifa` y responde con `sinTarifa: true`; al proveedor la clave no viaja', async () => {
    h.crearTramo.mockResolvedValue(tramo('sin_tarifa'));
    cola('clients', [compania()], [compania()]);
    cola('flito_logistica_documentos', [doc(D1)], [doc(D1)]);
    expect(await auto.programarEntrega(programar(), ctxSinEnlace)).toMatchObject({ sinTarifa: true });
    const r = await auto.programarEntrega(programar(), ctxProveedor);
    expect(r).not.toHaveProperty('sinTarifa');
    expect(h.exigirMensajero).toHaveBeenLastCalledWith(h.db, 9, ctxProveedor.alcance, PROV);
  });

  it('sin push pendiente (push apagado o sin destinatario) no patea', async () => {
    h.encolar.mockResolvedValue({ creados: 0, pushPendientes: 0 });
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1)]);
    await auto.programarEntrega(programar(), ctxSinEnlace);
    expect(h.patear).not.toHaveBeenCalled();
  });

  it.each([
    ['422 LT_NO_ENCONTRADA', [], 'LT_NO_ENCONTRADA', 422],
    ['422 compañía mixta', [doc(D1, { companiaId: 6 })], 'TRASLADO_COMPANIA_MIXTA', 422],
    ['409 LT_NO_EN_FLIT', [doc(D1, { estado: 'clasificado' })], 'LT_NO_EN_FLIT', 409],
  ])('%s, sin crear nada', async (_t, docs, codigo, status) => {
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', docs);
    await expect(auto.programarEntrega(programar(), ctxSinEnlace)).rejects.toMatchObject({ codigo, status });
    expect(h.crearTramo).not.toHaveBeenCalled();
    expect(h.encolar).not.toHaveBeenCalled();
  });

  it('409 LT_YA_EN_TRASLADO con línea viva, y el 23505 del índice se traduce igual', async () => {
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1)]);
    cola('flito_logistica_traslado_lts', [{ documentoId: D1 }]);
    await expect(auto.programarEntrega(programar(), ctxSinEnlace)).rejects.toMatchObject({ codigo: 'LT_YA_EN_TRASLADO', status: 409, extra: { documentoIds: [D1] } });
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1)]);
    h.crearTramo.mockRejectedValueOnce(Object.assign(new Error('duplicate key'), { code: '23505' }));
    await expect(auto.programarEntrega(programar(), ctxSinEnlace)).rejects.toMatchObject({ codigo: 'LT_YA_EN_TRASLADO', status: 409 });
  });

  it('R14: 422 MENSAJERO_NO_ASIGNABLE antes del tramo; compañía fuera del alcance 404; autogestionada 409', async () => {
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1)]);
    h.exigirMensajero.mockRejectedValueOnce(new MensajeroNoAsignableError());
    await expect(auto.programarEntrega(programar(), ctxSinEnlace)).rejects.toMatchObject({ status: 422, codigo: 'MENSAJERO_NO_ASIGNABLE' });
    await expect(auto.programarEntrega(programar(), ctxProveedor)).rejects.toMatchObject({ status: 404, codigo: 'COMPANIA_NO_ENCONTRADA' });
    cola('clients', [compania({ autogestionable: true })]);
    cola('flito_logistica_documentos', [{ id: D1 }]); // ADR-0064: algún documento de un trámite no agregado a la cuenta
    await expect(auto.programarEntrega(programar(), ctxSinEnlace)).rejects.toMatchObject({ status: 409, codigo: 'LOGISTICA_AUTOGESTIONADA' });
    expect(h.crearTramo).not.toHaveBeenCalled();
  });

  it('`guardar: true`: el alta va a `audit()` con alias y compañía, sin dirección ni contacto', async () => {
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1)]);
    h.resolver.mockResolvedValue({ direccionId: 'dir-9', direccion: 'Calle 1 # 2-3', municipio: 'Loma Verde', indicaciones: null, contactoNombre: 'Recibe Demo', contactoTelefono: '3000000000' });
    const libre = { direccion: 'Calle 1 # 2-3', municipio: 'Loma Verde', contactoNombre: 'Recibe Demo', contactoTelefono: '3000000000', alias: 'Bodega' };
    await auto.programarEntrega(programar({ direccion: { libre, guardar: true } }), ctxSinEnlace);
    expect(h.resolver).toHaveBeenCalledWith(h.db, { companiaId: 5, cuerpo: { libre, guardar: true }, usuarioId: 7, soloLectura: false });
    const alta = h.audit.mock.calls.map((c) => c[1] as Record<string, string>).find((e) => e.resource === 'flito_cliente_direcciones');
    expect(alta).toMatchObject({ action: 'create', resourceId: 'dir-9' });
    expect(alta!.detail).toContain('«Bodega»');
    expect(alta!.detail).toContain('compañía 5');
    expect(JSON.stringify(h.audit.mock.calls.map((c) => c[1]))).not.toMatch(/Calle|Recibe Demo|3000000000/);
  });

  it('R41 (ADR-0065): solo para el proveedor de una compañía apagada la libreta va de solo lectura; su 403 revierte todo', async () => {
    const libre = { direccion: 'Calle 1', municipio: 'X', alias: 'Bodega' };
    const casos = [[ctxProveedor, true, true], [ctxProveedor, false, false], [ctxSinEnlace, true, false]] as const;
    for (const [ctx, autogestionable, soloLectura] of casos) {
      // Apagada: `exigirDocumentosGestionados` no encuentra documentos por fuera de la cuenta.
      cola('clients', [compania({ autogestionable })]);
      if (autogestionable) cola('flito_logistica_documentos', []);
      cola('flito_logistica_documentos', [doc(D1)]);
      await auto.programarEntrega(programar({ direccion: { libre, guardar: true } }), ctx);
      expect(h.resolver).toHaveBeenLastCalledWith(h.db, expect.objectContaining({ soloLectura }));
    }
    h.crearTramo.mockClear(); h.audit.mockClear();
    cola('clients', [compania({ autogestionable: true })]);
    cola('flito_logistica_documentos', [], [doc(D1)]);
    h.resolver.mockRejectedValue(new LibretaSoloLecturaError());
    await expect(auto.programarEntrega(programar({ direccion: { libre, guardar: true } }), ctxProveedor))
      .rejects.toMatchObject({ status: 403, codigo: 'LIBRETA_SOLO_LECTURA' });
    expect(h.crearTramo).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });

  it('`guardar: true` con alias repetido: el 409 de la libreta revierte todo (sin tramo, sin aviso, sin auditoría)', async () => {
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1)]);
    h.resolver.mockRejectedValue(Object.assign(new Error('alias'), { status: 409, codigo: 'DIRECCION_ALIAS_REPETIDO' }));
    await expect(auto.programarEntrega(programar({ direccion: { libre: { direccion: 'Calle 1', municipio: 'X', alias: 'Bodega' }, guardar: true } }), ctxSinEnlace))
      .rejects.toMatchObject({ codigo: 'DIRECCION_ALIAS_REPETIDO' });
    expect(h.crearTramo).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });
});

describe('G7 — salida externa', () => {
  it('paquetería: tramo `en_ruta` con costo, transportadora, guía y la dirección; sin aviso ni firma', async () => {
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1)]);
    h.crearTramo.mockResolvedValue(tramo('costo_externo'));
    const r = await auto.registrarSalidaExterna({
      medio: 'paqueteria', companiaId: 5, documentoIds: [D1], transportadora: 'Interrapidísimo', guia: 'ABC123', costo: 15000, direccion: null,
    }, ctxSinEnlace);
    expect(r).toEqual({ trasladoId: 'tr-1', actaId: 'acta-tr-1', documentos: 1, sinTarifa: false });
    expect(h.crearTramo.mock.calls[0]![1]).toMatchObject({
      origen: 'flit', destino: 'cliente', medio: 'paqueteria', mensajeroId: null, costo: 15000, transportadora: 'Interrapidísimo',
      guia: 'ABC123', estadoInicial: 'en_ruta', evento: { origen: 'salida_externa', ref: expect.stringMatching(/^[0-9a-f-]{36}$/) },
    });
    expect(h.encolar).not.toHaveBeenCalled();
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.resolver).toHaveBeenCalledWith(h.db, { companiaId: 5, cuerpo: null, usuarioId: 7, soloLectura: false });
  });

  it('tercero: firma dibujada al almacenamiento del receptor ANTES de la transacción; acta entregada con el nombre; aviso `entregado` sin push', async () => {
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1), doc(D2)]);
    h.crearTramo.mockResolvedValue(tramo('sin_cobro'));
    h.encolar.mockResolvedValue({ creados: 2, pushPendientes: 0 });
    await auto.registrarSalidaExterna({ medio: 'tercero', companiaId: 5, documentoIds: [D2, D1], receptor: { nombre: '  Tercero Demo ', firma: PNG } }, ctxSinEnlace);
    const [prefijo, ref, archivo, buf, mime] = h.upload.mock.calls[0]!;
    expect([prefijo, archivo, mime]).toEqual(['flito-logistica-firmas', 'firma.png', 'image/png']);
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(h.upload.mock.invocationCallOrder[0]).toBeLessThan((h.db.transaction as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!);
    const entrada = h.crearTramo.mock.calls[0]![1] as Record<string, unknown>;
    expect(entrada).toMatchObject({ medio: 'tercero', estadoInicial: 'entregado', direccion: null, evento: { origen: 'salida_externa', ref } });
    expect((entrada.documentos as Array<{ id: string }>).map((d) => d.id)).toEqual([D1, D2]);
    expect(ops('insert', 'flito_logistica_acta_firmas')).toEqual([expect.objectContaining({
      actaId: 'acta-tr-1', rol: 'recibe', modo: 'dibujada', nombre: 'Tercero Demo', firmaStorageKey: 'flito-logistica-firmas/ref/firma.png',
      documentoCifrado: null, documentoUltimos: null,
    })]);
    expect(ops('update', 'flito_logistica_actas')).toEqual([expect.objectContaining({ receptorNombre: 'Tercero Demo', firmaStorageKey: 'flito-logistica-firmas/ref/firma.png' })]);
    expect(h.encolar).toHaveBeenCalledWith(h.db, expect.objectContaining({ tipo: 'entregado', clave: 'entregado:tr-1', proveedorLogisticaId: PROV, cantidad: 2 }));
    expect(h.patear).not.toHaveBeenCalled();
    // R8: ni el nombre ni la firma van a `audit()`.
    expect(JSON.stringify(h.audit.mock.calls.map((c) => c[1]))).not.toMatch(/Tercero Demo|iVBOR|firma\.png/);
  });

  it('R8, falla cerrado: firma que no es imagen → 422 FIRMA_INVALIDA sin subir ni abrir transacción; si el almacenamiento falla, no hay tramo', async () => {
    const cuerpo = (firma: string) => ({ medio: 'tercero' as const, companiaId: 5, documentoIds: [D1], receptor: { nombre: 'Tercero Demo', firma } });
    await expect(auto.registrarSalidaExterna(cuerpo('data:image/png;base64,AAAA'), ctxSinEnlace)).rejects.toMatchObject({ status: 422, codigo: 'FIRMA_INVALIDA' });
    expect(h.upload).not.toHaveBeenCalled();
    h.upload.mockRejectedValueOnce(new Error('storage caído'));
    await expect(auto.registrarSalidaExterna(cuerpo(PNG), ctxSinEnlace)).rejects.toThrow('storage caído');
    expect(h.db.transaction).not.toHaveBeenCalled();
    expect(h.crearTramo).not.toHaveBeenCalled();
  });

  it('R8, biométrico huérfano: si la transacción falla tras subir la firma, se pide borrar ESA llave y sale el error original', async () => {
    const tercero = { medio: 'tercero' as const, companiaId: 5, documentoIds: [D1], receptor: { nombre: 'Tercero Demo', firma: PNG } };
    const transaccion = h.db.transaction as ReturnType<typeof vi.fn>;
    const original = new Error('la transacción falló');
    transaccion.mockRejectedValueOnce(original);
    await expect(auto.registrarSalidaExterna(tercero, ctxSinEnlace)).rejects.toBe(original);
    expect(h.remove).toHaveBeenCalledExactlyOnceWith('flito-logistica-firmas/ref/firma.png');
    expect(h.remove.mock.invocationCallOrder[0]).toBeGreaterThan(transaccion.mock.invocationCallOrder[0]!);

    // El borrado es best-effort: si también falla, sale el MISMO error y el aviso del log no lleva la llave.
    const warn = vi.spyOn(log, 'warn');
    transaccion.mockRejectedValueOnce(original);
    h.remove.mockRejectedValueOnce(Object.assign(new Error('flito-logistica-firmas/ref/firma.png: AccessDenied'), { code: 'AccessDenied' }));
    await expect(auto.registrarSalidaExterna(tercero, ctxSinEnlace)).rejects.toBe(original);
    expect(h.remove).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]![0]).toEqual({ claveHash: expect.stringMatching(/^[0-9a-f]{16}$/), err: 'AccessDenied' });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/firma\.png|flito-logistica-firmas/);
    warn.mockRestore();
  });

  it('R8: tras el commit la firma la referencia el acta: un fallo posterior (audit) no la borra; la paquetería no sube ni borra nada', async () => {
    cola('clients', [compania()]);
    cola('flito_logistica_documentos', [doc(D1)]);
    h.crearTramo.mockResolvedValue(tramo('sin_cobro'));
    h.audit.mockRejectedValueOnce(new Error('audit caído'));
    await expect(auto.registrarSalidaExterna({ medio: 'tercero', companiaId: 5, documentoIds: [D1], receptor: { nombre: 'Tercero Demo', firma: PNG } }, ctxSinEnlace))
      .rejects.toThrow('audit caído');
    expect(h.remove).not.toHaveBeenCalled();
    (h.db.transaction as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('la transacción falló'));
    await expect(auto.registrarSalidaExterna({
      medio: 'paqueteria', companiaId: 5, documentoIds: [D1], transportadora: 'Interrapidísimo', guia: 'ABC123', costo: 15000, direccion: null,
    }, ctxSinEnlace)).rejects.toThrow('la transacción falló');
    expect(h.upload).toHaveBeenCalledOnce(); // solo la del tercero
    expect(h.remove).not.toHaveBeenCalled();
  });
});

describe('G3 — recepción por correo', () => {
  const llave = (tramiteId: string, tipoDocumento = 'licencia_transito') => ({ tramiteId, tipoDocumento }) as never;
  const enPool = (companiaId: number, documentoId: string | null, situacion = 'por_correo') => ({ companiaId, documentoId, situacion });
  const cuerpo = () => ({
    transportadora: 'Servientrega', guia: 'G-1',
    porCompania: [
      { companiaId: 6, costo: 9000, documentos: [llave('tr-b')] },
      { companiaId: 5, costo: 12000.5, documentos: [llave('tr-a')] },
    ],
  });
  function mundo(o: { situacionA?: string; companiaA?: number; estadoA?: string; vivaA?: { id: string; tipo: string }; enOt?: string[]; vivos?: unknown[] } = {}) {
    h.clasificar.mockResolvedValue(new Map([
      ['tr-a|licencia_transito', enPool(o.companiaA ?? 5, D1, o.situacionA)],
      ['tr-b|licencia_transito', enPool(6, null, 'por_enviar')],
    ]));
    h.asegurar.mockResolvedValue({ ids: new Map([['tr-a|licencia_transito', D1], ['tr-b|licencia_transito', D2]]), sinDatos: [] });
    h.bloquear.mockResolvedValue(new Map([
      [D1, { id: D1, tramiteId: 'tr-a', tipo: 'licencia_transito', estado: o.estadoA ?? 'generado', organismoCodigo: '11001', companiaId: 5 }],
      [D2, { id: D2, tramiteId: 'tr-b', tipo: 'licencia_transito', estado: 'generado', organismoCodigo: '05001', companiaId: 6 }],
    ]));
    h.estadoRecogida.mockResolvedValue({ exclusionViva: new Map(o.vivaA ? [[D1, o.vivaA]] : []), enOt: new Set(o.enOt ?? []) });
    cola('flito_logistica_documentos', o.vivos ?? []); // `exigirDocumentosVivos`
    // `bloquearCompaniasDeDocumentos` (el proveedor vigente de los documentos) y, después, los datos de las compañías.
    cola('flito_logistica_documentos', [{ id: D1, companiaId: 5, tramiteId: 'tr-a' }, { id: D2, companiaId: 6, tramiteId: 'tr-b' }]);
    cola('clients', [{ id: 5, proveedorId: PROV, autogestionable: false }, { id: 6, proveedorId: null, autogestionable: false }]);
    cola('clients', [{ id: 5, nombre: 'ACME', documento: '900' }, { id: 6, nombre: 'Beta', documento: '901' }]);
    h.crearTramo.mockResolvedValueOnce(tramo('costo_externo', T1)).mockResolvedValueOnce(tramo('costo_externo', T2));
  }

  it('un tramo `correo_externo` por compañía con SU costo, nacido `entregado`, firmado con la sesión; aviso a Operaciones', async () => {
    mundo({ vivaA: { id: 'x-1', tipo: 'por_correo' } });
    const r = await auto.recibirPorCorreo(cuerpo() as never, ctxSinEnlace);
    expect(r).toEqual({ recibidos: 2, excepciones: 0, trasladoIds: [T1, T2] });
    expect(h.candado).toHaveBeenCalledBefore(h.asegurar);
    const [a, b] = h.crearTramo.mock.calls.map((c) => c[1] as Record<string, unknown>);
    // Por compañía en orden de id (5 antes que 6), con el MISMO `ref` de la petición.
    expect(a).toMatchObject({
      companiaId: 5, origen: 'organismo', destino: 'flit', medio: 'correo_externo', costo: 12000.5, transportadora: 'Servientrega',
      guia: 'G-1', mensajeroId: null, direccion: null, estadoInicial: 'entregado', proveedorLogisticaId: PROV,
      documentos: [{ id: D1, estado: 'generado', tipo: 'licencia_transito', tramiteId: 'tr-a' }],
    });
    expect((a!.motivos as Map<string, unknown>).get(D1)).toEqual({ id: 'motivo-correo', nota: null });
    expect(b).toMatchObject({ companiaId: 6, costo: 9000, proveedorLogisticaId: null }); // sin proveedor: el núcleo responde 422
    expect((a!.evento as { ref: string }).ref).toBe((b!.evento as { ref: string }).ref);
    expect(h.insertarFirmaSesion).toHaveBeenCalledTimes(2);
    expect(h.insertarFirmaSesion).toHaveBeenCalledWith(h.db, { actaId: `acta-${T1}`, rol: 'recibe', ctx: ctxSinEnlace });
    expect(h.encolar).toHaveBeenCalledWith(h.db, {
      tipo: 'llegada_flit', clave: `llegada_flit:${T1}`, proveedorLogisticaId: null, ref: { tipo: 'traslado', id: T1 }, companiaId: 5, cantidad: 1,
    });
    expect(h.patear).not.toHaveBeenCalled();
    // D1 ya tenía su `por_correo`: solo D2 la recibe, con el motivo del sistema.
    expect(ops('insert', 'flito_logistica_recogida_exclusiones')).toEqual([[{ documentoId: D2, tipo: 'por_correo', motivo: 'Recibido por correo en FLIT', creadoPorId: 7 }]]);
    // Lo recibido por correo no queda pendiente de la firma del organismo (`condicionPendientesFirma` exige la marca).
    expect(ops('update', 'flito_logistica_documentos')).toEqual([{ actaOrganismoPendiente: false, updatedAt: expect.any(Date) }]);
    expect(h.db.update as ReturnType<typeof vi.fn>).toHaveBeenCalledBefore(h.crearTramo);
  });

  it('in-house: lo físico manda — revierte la exclusión, el documento vuelve a `generado` y se crea la `por_correo`, con bitácora', async () => {
    mundo({ estadoA: 'gestion_cliente', vivaA: { id: 'x-in', tipo: 'in_house' }, situacionA: 'in_house' });
    await auto.recibirPorCorreo(cuerpo() as never, ctxSinEnlace);
    expect(ops('update', 'flito_logistica_recogida_exclusiones')).toEqual([expect.objectContaining({ revertidaPorId: 7, motivoReversion: 'Recibido por correo en FLIT' })]);
    // La reversión no enciende la marca del acta al organismo en ningún momento: llegó por correo, no hay firma que recoger.
    expect(ops('update', 'flito_logistica_documentos')).toEqual([
      expect.objectContaining({ estado: 'generado', actaOrganismoPendiente: false }),
      { actaOrganismoPendiente: false, updatedAt: expect.any(Date) },
    ]);
    expect(ops('insert', 'flito_logistica_recogida_exclusiones')[0]).toEqual([
      expect.objectContaining({ documentoId: D1, tipo: 'por_correo' }), expect.objectContaining({ documentoId: D2, tipo: 'por_correo' }),
    ]);
    const eventos = h.eventos.mock.calls[0]![1] as Array<Record<string, unknown>>;
    expect(eventos).toEqual(expect.arrayContaining([
      expect.objectContaining({ documentoId: D1, estadoAnterior: 'gestion_cliente', estadoNuevo: 'generado', tipo: 'exclusion_revertida' }),
      expect.objectContaining({ documentoId: D1, tipo: 'exclusion_creada', payload: expect.objectContaining({ tipo: 'por_correo' }) }),
    ]));
    expect(h.crearTramo.mock.calls[0]![1]).toMatchObject({ documentos: [expect.objectContaining({ id: D1, estado: 'generado' })] });
  });

  it.each([
    ['409 DOCUMENTO_EN_OT (pool)', { situacionA: 'en_ot' }, 'DOCUMENTO_EN_OT', 409],
    ['409 DOCUMENTO_EN_OT (al releer con el documento bloqueado)', { enOt: [D1] }, 'DOCUMENTO_EN_OT', 409],
    ['409 DOCUMENTO_NO_PENDIENTE (ya recogido)', { estadoA: 'en_flit' }, 'DOCUMENTO_NO_PENDIENTE', 409],
    ['422 compañía mixta', { companiaA: 6 }, 'TRASLADO_COMPANIA_MIXTA', 422],
  ])('%s: todo o nada, sin tramos', async (_t, o, codigo, status) => {
    mundo(o);
    await expect(auto.recibirPorCorreo(cuerpo() as never, ctxSinEnlace)).rejects.toMatchObject({ codigo, status });
    expect(h.crearTramo).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });

  it('422 compañía mixta: además de `documentoIds`, las llaves (`documentos`), también de lo que no está materializado', async () => {
    mundo();
    h.clasificar.mockResolvedValue(new Map([
      ['tr-a|licencia_transito', enPool(6, D1)],
      ['tr-b|licencia_transito', enPool(5, null, 'por_enviar')],
    ]));
    await expect(auto.recibirPorCorreo(cuerpo() as never, ctxSinEnlace)).rejects.toMatchObject({
      status: 422, codigo: 'TRASLADO_COMPANIA_MIXTA',
      extra: {
        documentoIds: [D1, 'tr-b|licencia_transito'],
        documentos: [{ tramiteId: 'tr-a', tipoDocumento: 'licencia_transito' }, { tramiteId: 'tr-b', tipoDocumento: 'licencia_transito' }],
      },
    });
    expect(h.asegurar).not.toHaveBeenCalled();
  });

  it('409 si, con los documentos ya bloqueados, alguno es de un trámite muerto: sin exclusiones ni tramos', async () => {
    mundo({ vivos: [{ tramiteEstado: 'anulado', tramiteFlitEstado: null, tramiteIdFlit: 'F-1' }] });
    await expect(auto.recibirPorCorreo(cuerpo() as never, ctxSinEnlace)).rejects.toMatchObject({ status: 409, name: 'TramiteNoVigenteError' });
    expect(h.bloquear).toHaveBeenCalledBefore(h.db.select as ReturnType<typeof vi.fn>);
    expect(h.eventos).not.toHaveBeenCalled();
    expect(h.crearTramo).not.toHaveBeenCalled();
  });

  it('los 409 traen las llaves (`documentos`) para desmarcar; lo que no está en el pool no está pendiente', async () => {
    mundo();
    h.clasificar.mockResolvedValue(new Map([['tr-b|licencia_transito', enPool(6, null)]]));
    await expect(auto.recibirPorCorreo(cuerpo() as never, ctxSinEnlace)).rejects.toMatchObject({
      codigo: 'DOCUMENTO_NO_PENDIENTE', extra: { documentos: [{ tramiteId: 'tr-a', tipoDocumento: 'licencia_transito' }] },
    });
  });

  it('si el segundo tramo falla, la transacción entera falla: sin PDF ni auditoría', async () => {
    mundo();
    h.crearTramo.mockReset().mockResolvedValueOnce(tramo('costo_externo', T1)).mockRejectedValueOnce(Object.assign(new Error('x'), { status: 422 }));
    await expect(auto.recibirPorCorreo(cuerpo() as never, ctxSinEnlace)).rejects.toMatchObject({ status: 422 });
    expect(h.pdf).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });
});

describe('G5 — mensajeros para programar una entrega (`mensajerosParaProgramar`)', () => {
  const REF = { id: PROV, nombre: 'Mensajería Demo' };

  it('sin enlace: los de FLITO van sin proveedor; los del proveedor vigente de la compañía, con su ref', async () => {
    h.colas.set('clients', [[{ id: 5, proveedorId: PROV, proveedorNombre: 'Mensajería Demo' }]]);
    h.mensajerosActa.mockResolvedValue([
      { id: 1, nombre: 'Mensajero FLITO', grupo: 'flito' }, { id: 2, nombre: 'Mensajero Demo', grupo: 'proveedor', proveedorNombre: 'Mensajería Demo' },
    ]);
    expect(await flit.mensajerosParaProgramar(5, { enlace: 'ninguno' })).toEqual({
      companiaId: 5, proveedor: REF,
      mensajeros: [{ id: 1, nombre: 'Mensajero FLITO', proveedor: null }, { id: 2, nombre: 'Mensajero Demo', proveedor: REF }],
    });
    expect(h.mensajerosActa).toHaveBeenCalledWith({ enlace: 'ninguno' }, PROV);
  });

  it('al proveedor le llegan solo los suyos (sin `grupo`), todos con su ref; una compañía sin proveedor: solo FLITO', async () => {
    const alcance = { enlace: 'proveedor', proveedorId: PROV } as const;
    h.colas.set('clients', [[{ id: 5, proveedorId: PROV, proveedorNombre: 'Mensajería Demo' }], [{ id: 6, proveedorId: null, proveedorNombre: null }]]);
    h.mensajerosActa.mockResolvedValueOnce([{ id: 2, nombre: 'Mensajero Demo' }]).mockResolvedValueOnce([{ id: 1, nombre: 'Mensajero FLITO', grupo: 'flito' }]);
    expect(await flit.mensajerosParaProgramar(5, alcance)).toEqual({ companiaId: 5, proveedor: REF, mensajeros: [{ id: 2, nombre: 'Mensajero Demo', proveedor: REF }] });
    expect(await flit.mensajerosParaProgramar(6, { enlace: 'ninguno' })).toEqual({
      companiaId: 6, proveedor: null, mensajeros: [{ id: 1, nombre: 'Mensajero FLITO', proveedor: null }],
    });
    expect(h.mensajerosActa).toHaveBeenLastCalledWith({ enlace: 'ninguno' }, null);
  });

  it('una compañía fuera del alcance (o que no existe): 404 `COMPANIA_NO_ENCONTRADA`, sin listar mensajeros', async () => {
    await expect(flit.mensajerosParaProgramar(99, { enlace: 'proveedor', proveedorId: PROV }))
      .rejects.toMatchObject({ status: 404, codigo: 'COMPANIA_NO_ENCONTRADA' });
    expect(h.mensajerosActa).not.toHaveBeenCalled();
  });
});
