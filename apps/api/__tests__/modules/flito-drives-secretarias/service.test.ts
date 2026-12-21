// Épica #15149 (ADR-0067) — servicio del catálogo con la base simulada: alta por proveedor y modo (cifra el secreto y no lo
// devuelve), 409 por carpeta duplicada, edición coherente (campos ajenos, rotar credenciales, reinicio al cambiar de carpeta),
// automático hora fija / intervalo, historial con registro PII. El GET nunca lleva credenciales.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

const h = vi.hoisted(() => {
  const colas = { select: [] as unknown[], update: [] as unknown[], insert: [] as unknown[] };
  const llamadas = { set: [] as Record<string, unknown>[], values: [] as Record<string, unknown>[], where: [] as unknown[] };
  const cadena = (resultado: unknown) => {
    const t: Record<string, unknown> = {};
    for (const m of ['from', 'orderBy', 'limit', 'offset', 'returning', 'onConflictDoNothing']) t[m] = () => t;
    t.where = (v: unknown) => { llamadas.where.push(v); return t; };
    t.set = (v: Record<string, unknown>) => { llamadas.set.push(v); return t; };
    t.values = (v: Record<string, unknown>) => { llamadas.values.push(v); return t; };
    t.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
      const p = resultado instanceof Error ? Promise.reject(resultado) : Promise.resolve(resultado);
      return p.then(ok, ko);
    };
    return t;
  };
  const sacar = (cola: unknown[]) => cadena(cola.length > 0 ? cola.shift() : []);
  const db = {
    select: vi.fn(() => sacar(colas.select)),
    update: vi.fn(() => sacar(colas.update)),
    insert: vi.fn(() => sacar(colas.insert)),
    delete: vi.fn((_t: unknown) => cadena([])),
    // La transacción recibe el mismo `db` simulado: las colas siguen el orden de las llamadas.
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
  };
  return { colas, llamadas, db, audit: vi.fn(), pii: vi.fn() };
});

vi.mock('../../../src/db/client.js', () => ({ db: h.db }));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: h.audit }));
vi.mock('../../../src/shared/pii-audit.js', () => ({ logPiiAccess: h.pii }));

import { env } from '../../../src/config/env.js';
import {
  DriveArchivoNoEncontradoError, DriveConexionDesactivadaError, DriveConexionDuplicadaError, DriveConexionNoEncontradaError, DriveDatosInvalidosError,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.errors.js';
import { DrivesEncKeyError, descifrarCredenciales } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.cifrado.js';
import {
  aDto, configurarAutomatico, crearConexion, desactivarConexion, editarConexion, listarConexiones, listarHistorial,
  listarArchivosConexion, obtenerDetalleArchivo, probarConexion, reactivarConexion, resolverEnlaceDeConexion,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.service.js';
import { procesarArchivoManual } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.manual.js';

const LLAVE = '4d7a1c9e2b5f8031a6c4e7b0d3f6a9c2e5b8d1f4a7c0e3b6d9f2a5c8e1b4d7a0';
const req = {} as Request;
const AHORA = new Date('2035-03-01T10:00:00.000Z');
const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const SECRETO = 'secreto-que-jamas-debe-salir';
const SA = JSON.stringify({ type: 'service_account', client_email: 'sa@p.iam.gserviceaccount.com', private_key: `-----BEGIN-----${SECRETO}-----END-----` });
const fila = (extra: Record<string, unknown> = {}) => ({
  id: ID, etiqueta: 'Medellín', organismoCodigo: '05001', proveedor: 'google', modoAcceso: 'identidad_flito', credencialesCifradas: null,
  estado: 'activa', googleFolderId: 'carpetaG', onedriveSiteId: null, onedriveDriveId: null, onedriveItemId: null, onedriveWebUrl: null,
  automatico: false, autoModo: null, autoHora: null, autoIntervaloMinutos: null, autoArrancadoEn: null, subcarpetasArrancadoEn: null, lastPollAt: null,
  lastErrorCode: null, creadoPorId: 7, actualizadoPorId: 7, creadoEn: AHORA, actualizadoEn: AHORA, ...extra,
});
const filaPropias = (extra: Record<string, unknown> = {}) => fila({ modoAcceso: 'credenciales_propias', credencialesCifradas: Buffer.from('blob-cifrado-opaco'), ...extra });
const archivo = (extra: Record<string, unknown> = {}) => ({
  id: 'a1', conexionId: ID, proveedorFileId: 'F1', nombreArchivo: 'recibo.pdf', concepto: 'impuestos', clasificacion: 'impuestos_suelto',
  estado: 'completado', tamanoBytes: 2048, contentHash: null, procesamientoCuentasId: null, resultadoResumen: { cuentas: 1 },
  tramites: [{ placa: 'ABC123', flitId: null, concepto: 'impuestos', resultado: 'aplicado' }], error: null, modificadoPor: 'Ana', driveModifiedTime: AHORA, creadoEn: AHORA, ...extra,
});

beforeEach(() => {
  h.colas.select.length = 0; h.colas.update.length = 0; h.colas.insert.length = 0;
  h.llamadas.set.length = 0; h.llamadas.values.length = 0; h.llamadas.where.length = 0;
  h.audit.mockReset(); h.pii.mockReset();
  h.db.select.mockClear(); h.db.update.mockClear(); h.db.insert.mockClear(); h.db.delete.mockClear(); h.db.transaction.mockClear();
  env.DRIVES_ENC_KEY = LLAVE;
});

describe('DTO y listado: nunca credenciales', () => {
  it('aDto expone solo `tieneCredenciales` y ningún campo cifrado', () => {
    const dto = aDto(filaPropias());
    expect(dto.tieneCredenciales).toBe(true);
    expect(aDto(fila()).tieneCredenciales).toBe(false);
    expect(Object.keys(dto).some((k) => /cifrad|cipher|secret|credencialesJson/i.test(k))).toBe(false);
    expect(JSON.stringify(dto)).not.toContain('blob-cifrado');
  });
  it('D14: `subcarpetasArrancado` refleja el sello de subcarpetas, sin exponer la fecha', () => {
    expect(aDto(fila()).subcarpetasArrancado).toBe(false);
    const dto = aDto(fila({ subcarpetasArrancadoEn: AHORA }));
    expect(dto.subcarpetasArrancado).toBe(true);
    expect('subcarpetasArrancadoEn' in dto).toBe(false);
  });
  it('GET: devuelve el catálogo sin secretos', async () => {
    h.colas.select.push([filaPropias(), fila({ id: 'otra', organismoCodigo: '11001' })]);
    const r = await listarConexiones();
    expect(r.conexiones).toHaveLength(2);
    expect(JSON.stringify(r)).not.toContain('blob-cifrado');
    expect(r.conexiones.map((c) => c.tieneCredenciales)).toEqual([true, false]);
  });
  it('por defecto filtra `desactivada` con un where que nombra el estado; con incluirDesactivadas no hay where', async () => {
    h.colas.select.push([fila()]);
    await listarConexiones(false);
    expect(h.llamadas.where).toHaveLength(1);
    // El SQL de Drizzle referencia su tabla (ciclo): se serializa saltando lo ya visto.
    const vistos = new WeakSet<object>();
    expect(JSON.stringify(h.llamadas.where[0], (_k, v: unknown) => {
      if (typeof v === 'bigint') return String(v);
      if (v && typeof v === 'object') { if (vistos.has(v)) return undefined; vistos.add(v); }
      return v;
    })).toContain('desactivada');
    h.llamadas.where.length = 0;
    h.colas.select.push([fila()]);
    await listarConexiones(true);
    expect(h.llamadas.where).toHaveLength(0);
  });
  it('GET con incluirDesactivadas: el listado llega (filtro en SQL; mock devuelve lo encolado)', async () => {
    h.colas.select.push([fila({ estado: 'desactivada' })]);
    const r = await listarConexiones(true);
    expect(r.conexiones).toHaveLength(1);
    expect(r.conexiones[0]!.estado).toBe('desactivada');
  });
});

describe('desactivar / reactivar', () => {
  it('desactivar: estado desactivada, automatico false, audita', async () => {
    h.colas.select.push([fila({ automatico: true, autoModo: 'hora_fija', autoHora: 9 })]);
    h.colas.update.push([fila({ estado: 'desactivada', automatico: false })]);
    const dto = await desactivarConexion(ID, 7, req);
    expect(dto.estado).toBe('desactivada');
    expect(h.llamadas.set[0]).toMatchObject({ estado: 'desactivada', automatico: false, actualizadoPorId: 7 });
    expect(h.audit).toHaveBeenCalledWith(req, expect.objectContaining({ detail: 'Desactivación de conexión Drive' }));
  });
  it('reactivar: solo desde desactivada → activa', async () => {
    h.colas.select.push([fila({ estado: 'desactivada' })]);
    h.colas.update.push([fila({ estado: 'activa' })]);
    const dto = await reactivarConexion(ID, 7, req);
    expect(dto.estado).toBe('activa');
    expect(h.llamadas.set[0]).toMatchObject({ estado: 'activa' });
    expect(h.audit).toHaveBeenCalledWith(req, expect.objectContaining({ detail: 'Reactivación de conexión Drive' }));
  });
  it('reactivar: si no está desactivada → DriveDatosInvalidosError', async () => {
    h.colas.select.push([fila({ estado: 'activa' })]);
    await expect(reactivarConexion(ID, 7, req)).rejects.toBeInstanceOf(DriveDatosInvalidosError);
  });
});

describe('reactivar: colisión de carpeta', () => {
  it.each([
    ['err.code', Object.assign(new Error('dup'), { code: '23505' })],
    ['err.cause.code', Object.assign(new Error('dup'), { cause: { code: '23505' } })],
  ])('23505 en %s → DriveConexionDuplicadaError y no audita', async (_n, error) => {
    h.colas.select.push([fila({ estado: 'desactivada' })]);
    h.colas.update.push(error);
    await expect(reactivarConexion(ID, 7, req)).rejects.toBeInstanceOf(DriveConexionDuplicadaError);
    expect(h.audit).not.toHaveBeenCalled();
  });
});

describe('conexión desactivada: solo reactivar e historial (409 en el resto)', () => {
  const desactivada = () => h.colas.select.push([fila({ estado: 'desactivada' })]);
  it('editar (incluido `estado`) → DriveConexionDesactivadaError y no escribe', async () => {
    desactivada();
    await expect(editarConexion(ID, { estado: 'activa' }, 7, req)).rejects.toBeInstanceOf(DriveConexionDesactivadaError);
    expect(h.db.update).not.toHaveBeenCalled();
  });
  it('probar → 409 y NO cambia el estado (no pasa a error_acceso)', async () => {
    desactivada();
    await expect(probarConexion(ID)).rejects.toBeInstanceOf(DriveConexionDesactivadaError);
    expect(h.db.update).not.toHaveBeenCalled();
    expect(h.llamadas.set).toHaveLength(0);
  });
  it('automático, archivos, resolver-enlace y procesar manual → DriveConexionDesactivadaError', async () => {
    desactivada();
    await expect(configurarAutomatico(ID, { automatico: false }, 7, req)).rejects.toBeInstanceOf(DriveConexionDesactivadaError);
    desactivada();
    await expect(listarArchivosConexion(ID, { limite: 10, desde: 0 }, req)).rejects.toBeInstanceOf(DriveConexionDesactivadaError);
    desactivada();
    await expect(resolverEnlaceDeConexion(ID, 'https://1drv.ms/f/s!abc')).rejects.toBeInstanceOf(DriveConexionDesactivadaError);
    desactivada();
    await expect(procesarArchivoManual(ID, { fileId: 'F1' } as never, req)).rejects.toBeInstanceOf(DriveConexionDesactivadaError);
    expect(h.db.update).not.toHaveBeenCalled();
  });
  it('desactivar es idempotente y reactivar sigue funcionando; el historial se consulta', async () => {
    h.colas.select.push([fila({ estado: 'desactivada' })]);
    h.colas.update.push([fila({ estado: 'desactivada', automatico: false })]);
    expect((await desactivarConexion(ID, 7, req)).estado).toBe('desactivada');
    desactivada();
    h.colas.update.push([fila({ estado: 'activa' })]);
    expect((await reactivarConexion(ID, 7, req)).estado).toBe('activa');
    desactivada();
    h.colas.select.push([]);
    await expect(listarHistorial(ID, { limite: 10, desde: 0 } as never, req)).resolves.toBeDefined();
  });
});

describe('alta', () => {
  it('Google con identidad FLITO: sin blob, sin credenciales, audita', async () => {
    h.colas.insert.push([fila()]);
    const dto = await crearConexion({ proveedor: 'google', modoAcceso: 'identidad_flito', etiqueta: 'Medellín', organismoCodigo: '05001', googleFolderId: 'carpetaG' }, 7, req);
    expect(dto.tieneCredenciales).toBe(false);
    expect(h.llamadas.values[0]).toMatchObject({ proveedor: 'google', googleFolderId: 'carpetaG', credencialesCifradas: null, onedriveItemId: null, creadoPorId: 7 });
    expect(h.audit).toHaveBeenCalledWith(req, expect.objectContaining({ action: 'create', resource: 'flito_drive_conexiones' }));
  });
  it('Google con credenciales propias: el JSON se CIFRA (descifra con la AAD de la fila), no se devuelve ni se audita', async () => {
    h.colas.insert.push([filaPropias()]);
    const dto = await crearConexion({ proveedor: 'google', modoAcceso: 'credenciales_propias', etiqueta: 'X', organismoCodigo: '05001', googleFolderId: 'carpetaG', credencialesJson: SA }, 7, req);
    const v = h.llamadas.values[0]!;
    const blob = v.credencialesCifradas as Buffer;
    expect(Buffer.isBuffer(blob)).toBe(true);
    expect(blob.includes(Buffer.from(SECRETO))).toBe(false);
    expect(descifrarCredenciales(blob, v.id as string, 'google')).toBe(SA);
    expect(JSON.stringify(dto)).not.toContain(SECRETO);
    expect(JSON.stringify(h.audit.mock.calls)).not.toContain(SECRETO);
  });
  it('OneDrive con credenciales propias: se cifra {tenant_id, client_id, client_secret}', async () => {
    h.colas.insert.push([filaPropias({ proveedor: 'onedrive', googleFolderId: null, onedriveDriveId: 'd', onedriveItemId: 'i' })]);
    await crearConexion({
      proveedor: 'onedrive', modoAcceso: 'credenciales_propias', etiqueta: 'X', organismoCodigo: '11001', onedriveDriveId: 'd', onedriveItemId: 'i',
      credenciales: { tenantId: 'contoso', clientId: 'cid', clientSecret: SECRETO },
    }, 7, req);
    const v = h.llamadas.values[0]!;
    expect(v).toMatchObject({ proveedor: 'onedrive', googleFolderId: null, onedriveDriveId: 'd', onedriveItemId: 'i' });
    expect(JSON.parse(descifrarCredenciales(v.credencialesCifradas as Buffer, v.id as string, 'onedrive'))).toEqual({ tenant_id: 'contoso', client_id: 'cid', client_secret: SECRETO });
  });
  it('credenciales propias sin DRIVES_ENC_KEY → DrivesEncKeyError y NO inserta', async () => {
    env.DRIVES_ENC_KEY = undefined;
    await expect(crearConexion({ proveedor: 'google', modoAcceso: 'credenciales_propias', etiqueta: 'X', organismoCodigo: '05001', googleFolderId: 'c', credencialesJson: SA }, 7, req))
      .rejects.toBeInstanceOf(DrivesEncKeyError);
    expect(h.db.insert).not.toHaveBeenCalled();
  });
  it('carpeta ya dada de alta (23505) → DriveConexionDuplicadaError', async () => {
    h.colas.insert.push(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(crearConexion({ proveedor: 'google', modoAcceso: 'identidad_flito', etiqueta: 'X', organismoCodigo: '05001', googleFolderId: 'c' }, 7, req))
      .rejects.toBeInstanceOf(DriveConexionDuplicadaError);
    expect(h.audit).not.toHaveBeenCalled();
  });
});

describe('edición', () => {
  it('conexión inexistente → DriveConexionNoEncontradaError', async () => {
    h.colas.select.push([]);
    await expect(editarConexion(ID, { etiqueta: 'N' }, 7, req)).rejects.toBeInstanceOf(DriveConexionNoEncontradaError);
  });
  it('etiqueta y pausa: solo esos campos; no reinicia el arranque', async () => {
    h.colas.select.push([fila({ autoArrancadoEn: AHORA })]);
    h.colas.update.push([fila({ etiqueta: 'N', estado: 'pausada' })]);
    await editarConexion(ID, { etiqueta: 'N', estado: 'pausada' }, 7, req);
    const set = h.llamadas.set[0]!;
    expect(set).toMatchObject({ etiqueta: 'N', estado: 'pausada', actualizadoPorId: 7 });
    expect('autoArrancadoEn' in set).toBe(false);
    expect('subcarpetasArrancadoEn' in set).toBe(false);
    expect(h.db.delete).not.toHaveBeenCalled();
  });
  it('cambiar la carpeta reinicia el arranque, limpia el error y saca de `error_acceso`', async () => {
    h.colas.select.push([fila({ estado: 'error_acceso', lastErrorCode: 'acceso_denegado', autoArrancadoEn: AHORA })]);
    h.colas.update.push([fila({ googleFolderId: 'otra' })]);
    await editarConexion(ID, { googleFolderId: 'otra' }, 7, req);
    expect(h.llamadas.set[0]).toMatchObject({ googleFolderId: 'otra', autoArrancadoEn: null, subcarpetasArrancadoEn: null, lastErrorCode: null, estado: 'activa' });
  });
  it('D14: cambiar el acceso BORRA el registro de carpetas y quita los dos sellos EN LA MISMA transacción', async () => {
    h.colas.select.push([fila({ autoArrancadoEn: AHORA, subcarpetasArrancadoEn: AHORA })]);
    h.colas.update.push([fila({ googleFolderId: 'otra' })]);
    const dto = await editarConexion(ID, { googleFolderId: 'otra' }, 7, req);
    expect(h.db.transaction).toHaveBeenCalledTimes(1);
    expect(h.db.delete).toHaveBeenCalledTimes(1);
    expect(h.db.delete.mock.invocationCallOrder[0]!).toBeLessThan(h.db.update.mock.invocationCallOrder[0]!);
    expect(h.llamadas.set[0]).toMatchObject({ autoArrancadoEn: null, subcarpetasArrancadoEn: null });
    expect(dto.subcarpetasArrancado).toBe(false);
  });
  it('campos de OTRO proveedor, o credenciales en una conexión de identidad FLITO → 400 con `campos`', async () => {
    h.colas.select.push([fila()]);
    const e1 = await editarConexion(ID, { onedriveItemId: 'x' }, 7, req).catch((e) => e);
    expect(e1).toBeInstanceOf(DriveDatosInvalidosError);
    expect((e1 as DriveDatosInvalidosError).campos[0]!.campo).toBe('onedriveItemId');
    h.colas.select.push([fila()]);
    const e2 = await editarConexion(ID, { credencialesJson: SA }, 7, req).catch((e) => e);
    expect(e2).toBeInstanceOf(DriveDatosInvalidosError);
    expect(JSON.stringify((e2 as DriveDatosInvalidosError).campos)).not.toContain(SECRETO);
    expect(h.db.update).not.toHaveBeenCalled();
  });
  it('rotar credenciales: cifra el nuevo secreto, reinicia el arranque y el audit lista el campo, no el valor', async () => {
    h.colas.select.push([filaPropias()]);
    h.colas.update.push([filaPropias()]);
    await editarConexion(ID, { credencialesJson: SA }, 7, req);
    const set = h.llamadas.set[0]!;
    expect(descifrarCredenciales(set.credencialesCifradas as Buffer, ID, 'google')).toBe(SA);
    expect(set.autoArrancadoEn).toBeNull();
    expect(set.subcarpetasArrancadoEn).toBeNull();
    expect(h.db.delete).toHaveBeenCalledTimes(1);
    const detalle = JSON.stringify(h.audit.mock.calls);
    expect(detalle).toContain('credencialesJson');
    expect(detalle).not.toContain(SECRETO);
  });
});

describe('automático', () => {
  it('hora fija: guarda la hora y deja el intervalo en NULL', async () => {
    h.colas.select.push([fila()]);
    h.colas.update.push([fila({ automatico: true, autoModo: 'hora_fija', autoHora: 9 })]);
    const dto = await configurarAutomatico(ID, { automatico: true, modo: 'hora_fija', hora: 9 }, 7, req);
    expect(h.llamadas.set[0]).toMatchObject({ automatico: true, autoModo: 'hora_fija', autoHora: 9, autoIntervaloMinutos: null });
    expect(dto).toMatchObject({ automatico: true, autoModo: 'hora_fija', autoHora: 9 });
  });
  it('intervalo: guarda los minutos y deja la hora en NULL', async () => {
    h.colas.select.push([fila()]);
    h.colas.update.push([fila({ automatico: true, autoModo: 'intervalo', autoIntervaloMinutos: 30 })]);
    await configurarAutomatico(ID, { automatico: true, modo: 'intervalo', intervaloMinutos: 30 }, 7, req);
    expect(h.llamadas.set[0]).toMatchObject({ automatico: true, autoModo: 'intervalo', autoHora: null, autoIntervaloMinutos: 30 });
  });
  it('apagar solo cambia el switch (conserva modo y hora para la UI) y NO reinicia el arranque', async () => {
    h.colas.select.push([fila({ automatico: true, autoModo: 'hora_fija', autoHora: 9, autoArrancadoEn: AHORA })]);
    h.colas.update.push([fila()]);
    await configurarAutomatico(ID, { automatico: false }, 7, req);
    const set = h.llamadas.set[0]!;
    expect(set.automatico).toBe(false);
    for (const k of ['autoModo', 'autoHora', 'autoIntervaloMinutos', 'autoArrancadoEn']) expect(k in set, k).toBe(false);
    expect(h.audit).toHaveBeenCalledWith(req, expect.objectContaining({ action: 'update', detail: 'Automático apagado' }));
  });
  it('conexión inexistente → DriveConexionNoEncontradaError', async () => {
    h.colas.select.push([]);
    await expect(configurarAutomatico(ID, { automatico: false }, 7, req)).rejects.toBeInstanceOf(DriveConexionNoEncontradaError);
  });
});

describe('historial y detalle (D11)', () => {
  it('lista paginada del ledger, con conteo de trámites y registro PII', async () => {
    h.colas.select.push([fila()], [archivo({ carpetaRuta: 'Raíz › 2026' }), archivo({ id: 'a2', tramites: null, estado: 'omitido' })], [{ total: 2 }]);
    const r = await listarHistorial(ID, { limite: 50, desde: 0 }, req);
    expect(r.total).toBe(2);
    expect(r.items.map((i) => i.numTramites)).toEqual([1, 0]);
    expect(r.items[0]).toMatchObject({ fileId: 'F1', clasificacion: 'impuestos_suelto', tamanoBytes: 2048, carpetaRuta: 'Raíz › 2026' });
    expect(r.items[1]!.carpetaRuta).toBeNull();
    expect(h.pii).toHaveBeenCalledWith(req, expect.objectContaining({ resourceTipo: 'flito_drive_archivos_procesados', accion: 'read' }));
    expect(h.pii.mock.calls[0]![1].camposAccedidos).toContain('carpeta_ruta');
  });
  it('historial de una conexión inexistente → 404 de dominio, sin registro PII', async () => {
    h.colas.select.push([]);
    await expect(listarHistorial(ID, { limite: 50, desde: 0 }, req)).rejects.toBeInstanceOf(DriveConexionNoEncontradaError);
    expect(h.pii).not.toHaveBeenCalled();
  });
  it('detalle: trámites asociados {placa, flitId, concepto, resultado}, sin payload OCR; archivo ajeno → 404', async () => {
    h.colas.select.push([archivo()]);
    const d = await obtenerDetalleArchivo(ID, 'a1', req);
    expect(d.tramites).toEqual([{ placa: 'ABC123', flitId: null, concepto: 'impuestos', resultado: 'aplicado' }]);
    expect(d.resumen).toEqual({ cuentas: 1 });
    expect(h.pii).toHaveBeenCalledTimes(1);
    h.colas.select.push([]);
    await expect(obtenerDetalleArchivo(ID, 'zzz', req)).rejects.toBeInstanceOf(DriveArchivoNoEncontradoError);
  });
});
