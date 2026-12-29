// Épica #14911 (ADR-0061, PR b) — informe ya generado: `buscar` por solapamiento con el periodo (D-b7) y `porRevisar`
// (N4); `confirmar` solo desde `por_revisar` (409 N5 si no); `editarHallazgos` con control optimista (409 N5), re-render,
// `version + 1`, origen `editado` (D-b4) y, en (c1), 409 `ENVIO_EN_CURSO` con un envío pendiente y `enviado`/`error_envio` →
// `generado` al editar (D-c4); `GET /clientes` con `datosFiscalesCompletos` (D-b5).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Request } from 'express';

const m = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn(), render: vi.fn(), subir: vi.fn(), borrar: vi.fn(), audit: vi.fn(), base: vi.fn() }));
// Sin Redis real: CI no lo tiene y sus reintentos quedaban como rechazos sin capturar que tumbaban el shard.
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', () => ({ db: { select: m.select, update: m.update }, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: m.audit }));
vi.mock('../../src/modules/flito-informes/flito-informes.render.js', () => ({ renderizarPdf: m.render }));
vi.mock('../../src/modules/flito-informes/flito-informes.almacenamiento.js', () => ({ subirPdf: m.subir, borrarPdfHuerfano: m.borrar, leerPdf: vi.fn() }));
vi.mock('../../src/modules/flito-clientes-360/flito-clientes-360.resumen.service.js', () => ({ listarClientesBase: m.base }));

const svc = await import('../../src/modules/flito-informes/flito-informes.service.js');
const { ConflictoInformeError, EnvioEnCursoError, InformeNoEncontradoError } = await import('../../src/modules/flito-informes/flito-informes.errors.js');
const { repoEnvio } = await import('../../src/modules/flito-informes/flito-informes.envio.service.js');
const { cadenaFalsa, MODELO_COMPLETO } = await import('../helpers/flito-informes-fixtures.js');

const ID = '5b0e8f3c-1d2a-4f6b-8c9d-0e1f2a3b4c5d';
const req = { user: { sub: 7, username: 'ana' }, headers: {}, ip: '127.0.0.1' } as unknown as Request;
const fila = (c: Record<string, unknown> = {}) => ({
  id: ID, companiaId: 42, companiaNombre: 'Cliente', modeloId: null, modeloSnapshot: MODELO_COMPLETO, periodoDesde: '2026-11-01',
  periodoHasta: '2026-11-30', origen: 'manual', estado: 'generado', version: 2, generadoEn: new Date('2026-12-01T10:00:00Z'),
  generadoPorId: 7, generadoPorNombre: 'Ana', enviadoEn: null, datos: { periodo: { desde: '2026-11-01', hasta: '2026-11-30' }, armadoEn: 'x', secciones: {} },
  hallazgos: 'viejo', hallazgosOrigen: 'ia', confirmadoPorId: null, confirmadoPorNombre: null, confirmadoEn: null,
  pdfStorageKey: 'informes/a/1.pdf', actualizadoPorId: 9, actualizadoPorNombre: 'Beto', actualizadoEn: new Date('2026-12-02T08:00:00Z'), ...c,
});

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.render.mockResolvedValue(Buffer.from('%PDF'));
  m.subir.mockResolvedValue({ key: 'informes/a/2.pdf', sha256: 'b'.repeat(64) });
  vi.spyOn(repoEnvio, 'hayPendiente').mockResolvedValue(false);
  vi.spyOn(repoEnvio, 'ultimaFila').mockResolvedValue(null);
});

describe('buscar (D-b7, N4)', () => {
  it('las fechas filtran por SOLAPAMIENTO con el periodo del informe, no por `generado_en`', () => {
    const q = new PgDialect().sqlToQuery(svc.filtrosBuscar({ desde: '2026-11-15', hasta: '2026-12-15', pagina: 1, tamano: 25 })!);
    expect(q.sql).toBe('("flito_informes"."periodo_hasta" >= $1 and "flito_informes"."periodo_desde" <= $2)');
    expect(q.params).toEqual(['2026-11-15', '2026-12-15']);
    expect(q.sql).not.toContain('generado_en');
  });
  it('compañía + modelo + fechas (lo que usa la UI para avisar duplicados, D-b6)', () => {
    const q = new PgDialect().sqlToQuery(svc.filtrosBuscar({
      companiaId: 42, modeloId: '0d6f5d8e-4c39-4a1b-9a63-3c2bb7b0d001', desde: '2026-11-01', hasta: '2026-11-30', pagina: 1, tamano: 10,
    })!);
    expect(q.params).toEqual([42, '0d6f5d8e-4c39-4a1b-9a63-3c2bb7b0d001', '2026-11-01', '2026-11-30']);
  });
  it('sin filtros, ninguna condición', () => {
    expect(svc.filtrosBuscar({ pagina: 1, tamano: 25 })).toBeUndefined();
  });
  it('pagina, cuenta el total filtrado y `porRevisar` sin filtros', async () => {
    const lista = cadenaFalsa([fila()]);
    m.select
      .mockReturnValueOnce(lista.cadena)
      .mockReturnValueOnce(cadenaFalsa([{ total: 31 }]).cadena)
      .mockReturnValueOnce(cadenaFalsa([{ porRevisar: 4 }]).cadena);
    const r = await svc.buscarInformes({ estado: 'generado', pagina: 2, tamano: 10 });
    expect(r).toMatchObject({ total: 31, porRevisar: 4, pagina: 2, tamano: 10 });
    expect(r.items[0]).toMatchObject({ id: ID, modelo: { id: null, nombre: MODELO_COMPLETO.nombre }, generadoPor: { id: 7, nombre: 'Ana' } });
    expect(lista.llamadas.find(([k]) => k === 'limit')![1]).toEqual([10]);
    expect(lista.llamadas.find(([k]) => k === 'offset')![1]).toEqual([10]);
  });
});

describe('confirmar', () => {
  it('por_revisar → generado con quién y cuándo, y audita', async () => {
    const upd = cadenaFalsa([{ id: ID }]);
    m.update.mockReturnValue(upd.cadena);
    m.select.mockReturnValue(cadenaFalsa([fila({ confirmadoPorId: 7, confirmadoPorNombre: 'Ana', confirmadoEn: new Date() })]).cadena);
    const r = await svc.confirmarInforme(ID, req);
    expect(upd.llamadas.find(([k]) => k === 'set')![1][0]).toMatchObject({ estado: 'generado', confirmadoPorId: 7, actualizadoPorId: 7 });
    expect(r.confirmadoPor).toEqual({ id: 7, nombre: 'Ana' });
    expect(m.audit).toHaveBeenCalledWith(req, expect.objectContaining({ resource: 'flito_informe', resourceId: ID }));
  });
  it('fuera de `por_revisar` → 409 `ESTADO_INVALIDO` con versión, estado, quién y cuándo (N5)', async () => {
    m.update.mockReturnValue(cadenaFalsa([]).cadena);
    m.select.mockReturnValue(cadenaFalsa([fila()]).cadena);
    const e = await svc.confirmarInforme(ID, req).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ConflictoInformeError);
    expect((e as InstanceType<typeof ConflictoInformeError>).cuerpo).toEqual({
      error: 'ESTADO_INVALIDO', version: 2, estado: 'generado', actualizadoPor: { id: 9, nombre: 'Beto' }, actualizadoEn: '2026-12-02T08:00:00.000Z',
    });
    expect(m.audit).not.toHaveBeenCalled();
  });
  it('inexistente → `InformeNoEncontradoError`', async () => {
    m.update.mockReturnValue(cadenaFalsa([]).cadena);
    m.select.mockReturnValue(cadenaFalsa([]).cadena);
    await expect(svc.confirmarInforme(ID, req)).rejects.toBeInstanceOf(InformeNoEncontradoError);
  });
});

describe('editarHallazgos (D-b4, N5)', () => {
  it('versión vigente: re-render con el texto nuevo, `version + 1`, origen `editado`; estado por la regla D-c4', async () => {
    m.select.mockReturnValue(cadenaFalsa([fila()]).cadena);
    const upd = cadenaFalsa([{ version: 3 }]);
    m.update.mockReturnValue(upd.cadena);
    await svc.editarHallazgos(ID, { version: 2, hallazgos: '  - Nuevo <b>hallazgo</b>  ' }, req);
    expect(m.render).toHaveBeenCalledOnce();
    expect(m.render.mock.calls[0]![0]).toContain('- Nuevo &lt;b&gt;hallazgo&lt;/b&gt;');
    const set = upd.llamadas.find(([k]) => k === 'set')![1][0] as Record<string, unknown>;
    expect(set).toMatchObject({ hallazgos: '- Nuevo <b>hallazgo</b>', hallazgosOrigen: 'editado', pdfStorageKey: 'informes/a/2.pdf', actualizadoPorId: 7 });
    // D-c4: `enviado`/`error_envio` → `generado`; el resto (generado, por_revisar) se queda.
    const estado = new PgDialect().sqlToQuery(set.estado as never).sql;
    expect(estado).toBe(`CASE WHEN "flito_informes"."estado" IN ('enviado','error_envio') THEN 'generado' ELSE "flito_informes"."estado" END`);
    const where = new PgDialect().sqlToQuery(upd.llamadas.find(([k]) => k === 'where')![1][0] as never).sql;
    expect(where).toMatch(/NOT EXISTS \(\s*SELECT 1 FROM "flito_informe_outbox" o WHERE o.informe_id = "flito_informes"."id" AND o.estado = 'pendiente'\)/);
    expect(m.audit).toHaveBeenCalledWith(req, expect.objectContaining({ detail: 'hallazgos editados: v3' }));
  });
  it('versión vieja → 409 `VERSION_DESACTUALIZADA` con la actual, quién y cuándo, sin renderizar', async () => {
    m.select.mockReturnValue(cadenaFalsa([fila()]).cadena);
    const e = await svc.editarHallazgos(ID, { version: 1, hallazgos: 'x' }, req).catch((x: unknown) => x);
    expect((e as InstanceType<typeof ConflictoInformeError>).cuerpo).toMatchObject({ error: 'VERSION_DESACTUALIZADA', version: 2, actualizadoPor: { id: 9, nombre: 'Beto' } });
    expect(m.render).not.toHaveBeenCalled();
  });
  it('otro guardó mientras se renderizaba → 409 y el PDF recién subido se borra', async () => {
    m.select.mockReturnValue(cadenaFalsa([fila()]).cadena);
    m.update.mockReturnValue(cadenaFalsa([]).cadena);
    await expect(svc.editarHallazgos(ID, { version: 2, hallazgos: 'x' }, req)).rejects.toBeInstanceOf(ConflictoInformeError);
    expect(m.borrar).toHaveBeenCalledWith('informes/a/2.pdf');
  });
});

describe('editarHallazgos con envío (c1, D-c4)', () => {
  it('envío pendiente → 409 `ENVIO_EN_CURSO` sin renderizar', async () => {
    m.select.mockReturnValue(cadenaFalsa([fila()]).cadena);
    vi.spyOn(repoEnvio, 'hayPendiente').mockResolvedValue(true);
    await expect(svc.editarHallazgos(ID, { version: 2, hallazgos: 'x' }, req)).rejects.toBeInstanceOf(EnvioEnCursoError);
    expect(m.render).not.toHaveBeenCalled();
  });
  it('carrera: se encoló un envío mientras se renderizaba → 409 `ENVIO_EN_CURSO` y se borra el PDF nuevo', async () => {
    m.select.mockReturnValue(cadenaFalsa([fila()]).cadena);
    m.update.mockReturnValue(cadenaFalsa([]).cadena);
    vi.spyOn(repoEnvio, 'hayPendiente').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(svc.editarHallazgos(ID, { version: 2, hallazgos: 'x' }, req)).rejects.toBeInstanceOf(EnvioEnCursoError);
    expect(m.borrar).toHaveBeenCalledWith('informes/a/2.pdf');
  });
  it.each([
    ['enviado', 'generado'], ['error_envio', 'generado'], ['generado', 'generado'], ['por_revisar', 'por_revisar'],
  ] as const)('estadoTrasEditar(%s) = %s', (antes, despues) => {
    expect(svc.estadoTrasEditar(antes)).toBe(despues);
  });
});

describe('clientes (D-b5)', () => {
  it('activos con `datosFiscalesCompletos`, sin documento', async () => {
    m.base.mockResolvedValue([{ id: 1, nombre: 'Con datos' }, { id: 2, nombre: 'Sin documento' }]);
    vi.spyOn(svc.repoInformes, 'idsConDatosFiscales').mockResolvedValue(new Set([1]));
    expect(await svc.listarClientesInforme()).toEqual({
      clientes: [{ id: 1, nombre: 'Con datos', datosFiscalesCompletos: true }, { id: 2, nombre: 'Sin documento', datosFiscalesCompletos: false }],
    });
  });
});
