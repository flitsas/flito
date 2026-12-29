// Épica #15156: corrida automática (corte por último encendido) y «Procesar todo».
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  archivos: vi.fn(), procesar: vi.fn(), ya: vi.fn(), select: vi.fn(), update: vi.fn(),
}));
vi.mock('../../src/db/client.js', () => ({
  db: { select: h.select, update: h.update, insert: vi.fn() }, getPoolStats: vi.fn(),
}));
vi.mock('../../src/modules/flito-derechos/flito-derechos-drive.service.js', () => ({
  archivosDelDrive: h.archivos, procesarArchivoDrive: h.procesar, yaProcesado: h.ya,
  ProcesadorError: class ProcesadorError extends Error { constructor(public status: number, m: string) { super(m); } },
}));

const { barrerDrive, reclamarCorrida } =
  await import('../../src/modules/flito-derechos/flito-derechos-drive.automatico.service.js');
const lote = await import('../../src/modules/flito-derechos/flito-derechos-drive.lote.service.js');
const { SessionExpiredError, SittiConfigError, SittiNoAccessError } = await import('../../src/services/sittiDrive.js');
const { chain } = await import('../helpers/db.js');

const CTX = { userId: 1, username: 'ops@x.io', role: 'admin' };
const archivo = (fileId: string, nombre: string, modificadoEn = '2026-07-18T10:00:00Z', extra: object = {}) => ({
  fileId, nombre, modificadoEn, tamanoBytes: 1, modificadoPor: null, procesadoEn: null, omitidoEn: null, ...extra,
});
const terminado = () => vi.waitFor(() => expect(lote.estadoLote().estado).not.toBe('en_curso'));
/** La consulta de fallos proyecta `error`; la del interruptor, `activo`. */
const encendido = (activo = true, fallos: object[] = []) => h.select.mockImplementation(
  (campos: object) => chain('error' in campos ? fallos : [{ activo, hora: 9 }]));

beforeEach(() => {
  Object.values(h).forEach((m) => m.mockReset());
  h.ya.mockResolvedValue(false);
  h.procesar.mockResolvedValue({});
  lote.reiniciarLote();
});

describe('corrida automática', () => {
  it('solo toma lo no procesado y modificado después del último encendido', async () => {
    encendido();
    h.archivos.mockResolvedValue([
      archivo('viejo', 'a.pdf', '2026-07-01T00:00:00Z'),
      archivo('nuevo', 'b.pdf', '2026-07-20T00:00:00Z'),
      archivo('hecho', 'c.pdf', '2026-07-21T00:00:00Z', { procesadoEn: '2026-07-21T01:00:00Z' }),
    ]);
    const r = await barrerDrive(CTX, new Date('2026-07-10T00:00:00Z'));
    expect(h.procesar.mock.calls.map((c) => c[0])).toEqual(['nuevo']);
    expect(r).toMatchObject({ candidatos: 1, procesados: ['b.pdf'], fallidos: [] });
  });

  it('tres fallos desde el encendido sacan el archivo; los de sesión o acceso SITTI no cuentan', async () => {
    const fallo = (fileId: string, error: string) => ({ fileId, error });
    encendido(true, [
      ...Array.from({ length: 3 }, () => fallo('roto', 'PDF dañado')),
      fallo('dos', 'PDF dañado'), fallo('dos', 'PDF dañado'),
      fallo('dos', new SessionExpiredError().message), fallo('dos', new SittiNoAccessError().message),
      fallo('dos', new SittiConfigError().message),
    ]);
    h.archivos.mockResolvedValue([archivo('roto', 'a.pdf'), archivo('dos', 'b.pdf')]);
    const r = await barrerDrive(CTX, new Date('2026-07-10T00:00:00Z'));
    expect(h.procesar.mock.calls.map((c) => c[0])).toEqual(['dos']);
    expect(r.candidatos).toBe(1);
  });

  it('el tope no aplica a «Procesar todo»', async () => {
    encendido(true, Array.from({ length: 5 }, () => ({ fileId: 'a', error: 'PDF dañado' })));
    h.archivos.mockResolvedValue([archivo('a', 'a.pdf')]);
    expect(await lote.pendientesDeLote()).toHaveLength(1);
  });

  it('apagada a mitad de corrida no gasta más OCR', async () => {
    encendido(false);
    h.archivos.mockResolvedValue([archivo('n', 'b.pdf')]);
    await barrerDrive(CTX, new Date('2026-07-01T00:00:00Z'));
    expect(h.procesar).not.toHaveBeenCalled();
  });

  it('sin fila reclamada (apagada, otra hora o ya corrida hoy) no hay corte', async () => {
    const corte = new Date('2026-07-10T00:00:00Z');
    const respuesta = (filas: unknown[]) => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve(filas) }) }) });
    h.update.mockReturnValueOnce(respuesta([])).mockReturnValueOnce(respuesta([{ activadoDesde: corte }]));
    expect(await reclamarCorrida('2026-07-20', 9)).toBeNull();
    expect(await reclamarCorrida('2026-07-20', 9)).toBe(corte);
  });
});

describe('Procesar todo', () => {
  it('la fecha sale del nombre y, si no la trae, de la modificación en Bogotá', () => {
    expect(lote.fechaConsolidado(archivo('1', 'FLIT 05-07-2026.pdf'))).toBe('2026-07-05');
    expect(lote.fechaConsolidado(archivo('2', 'cuentas.pdf', '2026-07-18T02:00:00Z'))).toBe('2026-07-17');
    expect(lote.fechaConsolidado(archivo('3', 'FLIT 31-02-2026.pdf'))).toBe('2026-07-18');
  });

  it('toma los nunca procesados (incluye omitidos) desde la fecha, inclusive', async () => {
    h.archivos.mockResolvedValue([
      archivo('a', 'FLIT 04-07-2026.pdf'),
      archivo('b', 'FLIT 06-07-2026.pdf', undefined, { omitidoEn: '2026-07-07T00:00:00Z' }),
      archivo('c', 'FLIT 05-07-2026.pdf'),
      archivo('d', 'FLIT 07-07-2026.pdf', undefined, { procesadoEn: '2026-07-08T00:00:00Z' }),
    ]);
    expect((await lote.pendientesDeLote('2026-07-05')).map((x) => x.fileId)).toEqual(['c', 'b']);
  });

  it('un fallo no detiene los demás y no expone el error interno', async () => {
    h.archivos.mockResolvedValue([archivo('a', 'FLIT 01-07-2026.pdf'), archivo('b', 'FLIT 02-07-2026.pdf')]);
    h.procesar.mockRejectedValueOnce(new Error('insert into secreto'));
    await lote.iniciarLote(CTX);
    await terminado();
    expect(lote.estadoLote()).toMatchObject({
      estado: 'terminado', total: 2, procesados: 1, actual: null, codigo: null,
      fallidos: [{ archivo: 'FLIT 01-07-2026.pdf', detalle: 'Error interno al procesar el archivo.' }],
    });
  });

  it('la sesión SITTI caída detiene el lote con ese motivo', async () => {
    h.archivos.mockResolvedValue([archivo('a', 'FLIT 01-07-2026.pdf'), archivo('b', 'FLIT 02-07-2026.pdf')]);
    h.procesar.mockRejectedValueOnce(new SessionExpiredError());
    await lote.iniciarLote(CTX);
    await terminado();
    expect(h.procesar).toHaveBeenCalledTimes(1);
    expect(lote.estadoLote()).toMatchObject({ estado: 'detenido', motivo: new SessionExpiredError().message, codigo: 'SessionExpiredError', procesados: 0 });
  });

  it('solo un lote a la vez, también mientras se arma la lista', async () => {
    h.archivos.mockResolvedValue([]);
    const primero = lote.iniciarLote(CTX);
    await expect(lote.iniciarLote(CTX)).rejects.toBeInstanceOf(lote.LoteEnCursoError);
    await primero;
  });

  it('detener deja terminar el archivo en curso y no empieza el siguiente', async () => {
    h.archivos.mockResolvedValue([archivo('a', 'FLIT 01-07-2026.pdf'), archivo('b', 'FLIT 02-07-2026.pdf')]);
    let soltar!: () => void;
    h.procesar.mockReturnValueOnce(new Promise<void>((ok) => { soltar = ok; }));
    await lote.iniciarLote(CTX);
    await vi.waitFor(() => expect(h.procesar).toHaveBeenCalledTimes(1));
    expect(lote.detenerLote().estado).toBe('en_curso');
    soltar();
    await terminado();
    expect(h.procesar).toHaveBeenCalledTimes(1);
    expect(lote.estadoLote()).toMatchObject({
      estado: 'detenido', motivo: 'Detenido por el usuario', codigo: 'DetenidoPorUsuario', procesados: 1,
    });
    expect(() => lote.detenerLote()).toThrow(lote.SinLoteEnCursoError);
  });
});

describe('logs', () => {
  it('de un error solo quedan nombre y código, nunca el mensaje con sus parámetros', async () => {
    const { errorSinPii } = await import('../../src/modules/flito-derechos/flito-derechos-drive.log.js');
    const e = new Error('Failed query: insert … params: MARIA PEREZ', { cause: { code: '23505' } });
    expect(errorSinPii(e)).toEqual({ err: 'Error', code: '23505' });
  });
});
