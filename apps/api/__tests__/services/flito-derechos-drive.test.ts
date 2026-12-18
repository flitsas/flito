// FLITO Derechos de trámite — el Drive de la secretaría desde el módulo (HU #11010; fachada del catálogo, Épica #15149).
//
// `flito-derechos-drive.service.ts` es ahora una FACHADA: resuelve la conexión de Medellín (05001) del catálogo de Drives y delega
// (listar → adaptador de la conexión; procesar → pipeline del catálogo forzado a «derechos»). Lo que se fija aquí: qué se lista,
// la marca de procesado (ledger + traza heredada), el cron de derechos ya NO barre, y — sobre `procesarBufferDeDrive`, que conserva
// lo delicado de HU #11010 — a qué organismo/conexión se atribuye lo procesado y que un archivo roto quede anotado como error.
//
// El OCR y el cruce por placa no se prueban aquí: viven en flito-derechos.test.ts y este servicio los reusa tal cual.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chain } from '../helpers/db.js';

const selectMock = vi.fn();
const insertMock = vi.fn();
const updateMock = vi.fn();

vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));

const listarPdfsMock = vi.fn();
const crearAdaptadorMock = vi.fn();
vi.mock('../../src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.js', () => ({ crearAdaptador: crearAdaptadorMock }));

const procesarDeConexionMock = vi.fn();
const buscarMetaMock = vi.fn();
vi.mock('../../src/modules/flito-drives-secretarias/flito-drives-secretarias.procesar.js', () => ({
  procesarArchivoDeConexion: procesarDeConexionMock, buscarMeta: buscarMetaMock,
}));

const analizarPdfDeBufferMock = vi.fn();
const separarPorPlacaMock = vi.fn();
vi.mock('../../src/modules/drive/procesador.service.js', async (orig) => {
  const real = await orig() as Record<string, unknown>;
  return { ...real, analizarPdfDeBuffer: analizarPdfDeBufferMock, separarPorPlaca: separarPorPlacaMock };
});

const registrarDesdeExtraccionMock = vi.fn();
vi.mock('../../src/modules/flito-derechos/flito-derechos.service.js', async (orig) => {
  const real = await orig() as Record<string, unknown>;
  return { ...real, registrarDesdeExtraccion: registrarDesdeExtraccionMock };
});

const { archivosDelDrive, procesarArchivoDrive } = await import('../../src/modules/flito-derechos/flito-derechos-drive.service.js');
const { procesarBufferDeDrive } = await import('../../src/modules/flito-derechos/flito-derechos-drive.buffer.js');
const { startDerechosDriveCron, stopDerechosDriveCron } = await import('../../src/modules/flito-derechos/flito-derechos-drive.cron.js');

const ORGANISMO_DRIVE = '05001';
const CONEXION = { id: 'CX-1', organismoCodigo: '05001', proveedor: 'google', estado: 'activa' };

beforeEach(() => {
  for (const m of [selectMock, insertMock, updateMock, listarPdfsMock, crearAdaptadorMock, procesarDeConexionMock, buscarMetaMock,
    analizarPdfDeBufferMock, separarPorPlacaMock, registrarDesdeExtraccionMock]) m.mockReset();
  crearAdaptadorMock.mockResolvedValue({ listarPdfs: listarPdfsMock });
});

const CTX = { userId: 1, username: 'ops@x.io', role: 'admin' };

const archivoDrive = (fileId: string, nombre: string, modificadoEn = '2026-07-18T10:00:00Z') => ({
  fileId, nombre, tamanoBytes: 2048, modificadoEn, modificadoPor: 'carteraitsmedellin',
});

/** Las tres consultas de `archivosDelDrive`: la conexión de Medellín, el ledger del catálogo y la traza heredada. */
const consultas = (ledger: unknown[] = [], heredados: unknown[] = [], conexion: unknown[] = [CONEXION]) => {
  selectMock.mockReturnValueOnce(chain(conexion));
  selectMock.mockReturnValueOnce(chain(ledger));
  selectMock.mockReturnValueOnce(chain(heredados));
};

/** El alta del registro de auditoría, que toda llamada a `procesarBufferDeDrive` hace primero. */
const altaAuditoria = () => insertMock.mockReturnValueOnce({
  values: () => ({ returning: () => Promise.resolve([{ id: 77 }]) }),
});

/** Captura lo que se escribe al cerrar el registro de auditoría. */
const cierreAuditoria = () => {
  const escrito: Record<string, unknown>[] = [];
  updateMock.mockReturnValue({
    set: (v: Record<string, unknown>) => { escrito.push(v); return { where: () => Promise.resolve(undefined) }; },
  });
  return escrito;
};

const resultadoVacio = () => ({
  registrados: [], enRevision: [], duplicados: [], pendientes: [], omitidas: [], fallidos: [],
});

describe('archivosDelDrive — qué se ofrece para procesar', () => {
  it('lista la carpeta de la conexión de Medellín con su adaptador (tope 100)', async () => {
    listarPdfsMock.mockResolvedValueOnce([archivoDrive('f1', 'FLIT 18-07-2026.pdf')]);
    consultas();

    const out = await archivosDelDrive();

    expect(crearAdaptadorMock).toHaveBeenCalledWith(CONEXION);
    expect(listarPdfsMock).toHaveBeenCalledWith(100);
    expect(out.map((a) => a.nombre)).toEqual(['FLIT 18-07-2026.pdf']);
  });

  it('sin conexión de Medellín en el catálogo → DriveConexionNoEncontradaError (la ruta responde 404)', async () => {
    consultas([], [], []);
    await expect(archivosDelDrive()).rejects.toMatchObject({ name: 'DriveConexionNoEncontradaError' });
    expect(crearAdaptadorMock).not.toHaveBeenCalled();
  });

  it('no consulta el ledger si la carpeta no trae ningún PDF', async () => {
    listarPdfsMock.mockResolvedValueOnce([]);
    selectMock.mockReturnValueOnce(chain([CONEXION]));

    expect(await archivosDelDrive()).toEqual([]);
    expect(selectMock).toHaveBeenCalledTimes(1);
  });

  it('marca el ya procesado con su fecha (ledger), y el resto en null', async () => {
    listarPdfsMock.mockResolvedValueOnce([archivoDrive('f1', 'FLIT 18-07-2026.pdf'), archivoDrive('f2', 'FLIT 19-07-2026.pdf')]);
    consultas([{ fileId: 'f1', estado: 'completado', creadoEn: new Date('2026-07-18T15:00:00Z') }]);

    const out = await archivosDelDrive();

    expect(out.find((a) => a.fileId === 'f1')?.procesadoEn).toBe('2026-07-18T15:00:00.000Z');
    expect(out.find((a) => a.fileId === 'f2')?.procesadoEn).toBeNull();
  });

  it('lo procesado ANTES del catálogo (traza heredada) sigue marcado; la más reciente de cada archivo manda', async () => {
    listarPdfsMock.mockResolvedValueOnce([archivoDrive('f1', 'FLIT 18-07-2026.pdf')]);
    // La traza viene ordenada por fecha descendente: la primera fila es la buena.
    consultas([], [
      { fileId: 'f1', estado: 'completado', createdAt: new Date('2026-07-20T09:00:00Z') },
      { fileId: 'f1', estado: 'completado', createdAt: new Date('2026-07-18T15:00:00Z') },
    ]);

    expect((await archivosDelDrive())[0].procesadoEn).toBe('2026-07-20T09:00:00.000Z');
  });

  it('el ledger del catálogo manda sobre la traza heredada', async () => {
    listarPdfsMock.mockResolvedValueOnce([archivoDrive('f1', 'a.pdf')]);
    consultas(
      [{ fileId: 'f1', estado: 'completado', creadoEn: new Date('2026-08-01T00:00:00Z') }],
      [{ fileId: 'f1', estado: 'completado', createdAt: new Date('2026-07-01T00:00:00Z') }],
    );
    expect((await archivosDelDrive())[0].procesadoEn).toBe('2026-08-01T00:00:00.000Z');
  });
});

describe('archivosDelDrive — quién modificó', () => {
  it('nombra a quien tocó el archivo, no solo cuándo', async () => {
    // En una carpeta compartida la fecha sola no es accionable: hace falta saber a quién preguntar.
    listarPdfsMock.mockResolvedValueOnce([archivoDrive('f1', 'FLIT 18-07-2026.pdf')]);
    consultas();

    expect((await archivosDelDrive())[0].modificadoPor).toBe('carteraitsmedellin');
  });

  it('sin autor no inventa nada', async () => {
    listarPdfsMock.mockResolvedValueOnce([{ ...archivoDrive('f1', 'a.pdf'), modificadoPor: null }]);
    consultas();

    expect((await archivosDelDrive())[0].modificadoPor).toBeNull();
  });

  it('distingue el dado por visto del nunca mirado', async () => {
    // «Omitido» lo escribe el primer encendido del automático: es distinto de no tener registro.
    listarPdfsMock.mockResolvedValueOnce([archivoDrive('f1', 'visto.pdf'), archivoDrive('f2', 'nuevo.pdf')]);
    consultas([{ fileId: 'f1', estado: 'omitido', creadoEn: new Date('2026-07-29T14:00:00Z') }]);

    const out = await archivosDelDrive();
    const visto = out.find((a) => a.fileId === 'f1')!;
    const nuevo = out.find((a) => a.fileId === 'f2')!;

    expect(visto.omitidoEn).toBe('2026-07-29T14:00:00.000Z');
    expect(visto.procesadoEn).toBeNull();
    expect(nuevo.omitidoEn).toBeNull();
    expect(nuevo.procesadoEn).toBeNull();
  });
});

describe('procesarArchivoDrive — delega en el pipeline del catálogo', () => {
  it('resuelve la conexión de Medellín, lee el meta y procesa FORZADO a «derechos»; devuelve el resultado de derechos', async () => {
    selectMock.mockReturnValueOnce(chain([CONEXION]));
    const adaptador = { listarPdfs: listarPdfsMock };
    crearAdaptadorMock.mockResolvedValue(adaptador);
    const meta = archivoDrive('f1', 'FLIT.pdf');
    buscarMetaMock.mockResolvedValueOnce(meta);
    const derechos = { archivo: 'FLIT.pdf', totalPaginas: 1, cuentasDetectadas: 1, placasUnicas: 1, ...resultadoVacio() };
    procesarDeConexionMock.mockResolvedValueOnce({ archivoId: 'A1', estado: 'completado', clasificacion: 'derechos', numTramites: 1, derechos });

    const out = await procesarArchivoDrive('f1', CTX);

    expect(out).toBe(derechos);
    expect(buscarMetaMock).toHaveBeenCalledWith(adaptador, 'f1');
    expect(procesarDeConexionMock).toHaveBeenCalledWith(CONEXION, adaptador, 'f1', expect.objectContaining({
      concepto: 'derechos', meta, ctx: expect.objectContaining({ derechos: CTX }),
    }));
  });

  it('sin conexión de Medellín → DriveConexionNoEncontradaError, sin tocar el proveedor', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    await expect(procesarArchivoDrive('f1', CTX)).rejects.toMatchObject({ name: 'DriveConexionNoEncontradaError' });
    expect(procesarDeConexionMock).not.toHaveBeenCalled();
  });

  it('si el pipeline no devuelve resultado de derechos, falla en claro (no devuelve undefined)', async () => {
    selectMock.mockReturnValueOnce(chain([CONEXION]));
    buscarMetaMock.mockResolvedValueOnce(archivoDrive('f1', 'a.pdf'));
    procesarDeConexionMock.mockResolvedValueOnce({ archivoId: 'A1', estado: 'omitido', clasificacion: 'desconocido', numTramites: 0 });
    await expect(procesarArchivoDrive('f1', CTX)).rejects.toThrow();
  });
});

describe('cron de derechos-drive', () => {
  it('ya no barre: el automático lo hace el cron del catálogo (start/stop son inertes)', () => {
    expect(() => { startDerechosDriveCron(); stopDerechosDriveCron(); }).not.toThrow();
    expect(selectMock).not.toHaveBeenCalled();
    expect(crearAdaptadorMock).not.toHaveBeenCalled();
  });
});

describe('procesarBufferDeDrive — el consolidado del día', () => {
  const ENTRADA = {
    buffer: Buffer.from('%PDF-x'), nombre: 'FLIT 18-07-2026.pdf', fileId: 'f1', organismoCodigo: ORGANISMO_DRIVE,
    conexionId: 'CX-1', modificadoPor: 'carteraitsmedellin', modificadoEn: '2026-07-18T10:00:00Z',
  };

  const analizado = () => ({
    name: 'FLIT 18-07-2026.pdf',
    srcDoc: {} as never,
    totalPaginas: 3,
    cuentas: [
      { placa: 'QYS441', valorTotal: 120_000 },
      { placa: 'NOP111', valorTotal: 80_000 },
    ],
    paginasPorPlaca: new Map([['QYS441', [0, 1]], ['NOP111', [2]]]),
  });

  it('la traza queda atada a la conexión del catálogo y al organismo de la fila', async () => {
    const valores: Record<string, unknown>[] = [];
    insertMock.mockReturnValueOnce({ values: (v: Record<string, unknown>) => { valores.push(v); return { returning: () => Promise.resolve([{ id: 77 }]) }; } });
    cierreAuditoria();
    analizarPdfDeBufferMock.mockResolvedValueOnce({ ...analizado(), cuentas: [], paginasPorPlaca: new Map() });
    separarPorPlacaMock.mockResolvedValueOnce(new Map());
    const { procesamientoId } = await procesarBufferDeDrive({ ...ENTRADA, organismoCodigo: '11001', conexionId: 'CX-9' }, CTX);
    expect(procesamientoId).toBe(77);
    expect(valores[0]).toMatchObject({ driveFileId: 'f1', organismoCodigo: '11001', driveConexionId: 'CX-9', modificadoPor: 'carteraitsmedellin', estado: 'procesando' });
  });

  it('atribuye cada recibo a la secretaría del Drive, no a «sin organismo»', async () => {
    altaAuditoria();
    cierreAuditoria();
    analizarPdfDeBufferMock.mockResolvedValueOnce(analizado());
    separarPorPlacaMock.mockResolvedValueOnce(new Map([
      ['QYS441', Buffer.from('%PDF-1')],
      ['NOP111', Buffer.from('%PDF-2')],
    ]));
    registrarDesdeExtraccionMock.mockResolvedValue(resultadoVacio());

    await procesarBufferDeDrive(ENTRADA, CTX);

    expect(registrarDesdeExtraccionMock).toHaveBeenCalledTimes(2);
    for (const llamada of registrarDesdeExtraccionMock.mock.calls) {
      expect(llamada[2]).toMatchObject({ origen: 'drive', organismoCodigo: ORGANISMO_DRIVE });
    }
  });

  it('cada derecho dice de qué consolidado y de qué páginas salió', async () => {
    altaAuditoria();
    cierreAuditoria();
    analizarPdfDeBufferMock.mockResolvedValueOnce(analizado());
    separarPorPlacaMock.mockResolvedValueOnce(new Map([
      ['QYS441', Buffer.from('%PDF-1')],
      ['NOP111', Buffer.from('%PDF-2')],
    ]));
    registrarDesdeExtraccionMock.mockResolvedValue(resultadoVacio());

    await procesarBufferDeDrive(ENTRADA, CTX);

    const porPlaca = new Map(registrarDesdeExtraccionMock.mock.calls.map((c) => [c[0].originalname, c[2]]));
    // El nombre del consolidado y el id del barrido, para poder volver al papel desde la tabla.
    expect(porPlaca.get('QYS441.pdf')).toMatchObject({
      archivoOrigen: 'FLIT 18-07-2026.pdf', procesamientoId: 77,
    });
    // Y las páginas COMO LAS CUENTA UNA PERSONA: `paginasPorPlaca` las trae en base 0 porque es lo
    // que pdf-lib necesita para extraerlas, pero un «página 0» en la traza no significa nada.
    expect(porPlaca.get('QYS441.pdf')).toMatchObject({ paginas: [1, 2] });
    expect(porPlaca.get('NOP111.pdf')).toMatchObject({ paginas: [3] });
  });

  it('varias páginas de una misma placa son un solo recibo, no dos pagos', async () => {
    altaAuditoria();
    cierreAuditoria();
    analizarPdfDeBufferMock.mockResolvedValueOnce({
      ...analizado(),
      // El OCR devuelve una lectura por página: la placa se repite.
      cuentas: [
        { placa: 'QYS441', valorTotal: 120_000 },
        { placa: 'QYS441', valorTotal: 120_000 },
        { placa: 'NOP111', valorTotal: 80_000 },
      ],
    });
    separarPorPlacaMock.mockResolvedValueOnce(new Map([
      ['QYS441', Buffer.from('%PDF-1')],
      ['NOP111', Buffer.from('%PDF-2')],
    ]));
    registrarDesdeExtraccionMock.mockResolvedValue(resultadoVacio());

    const { resultado: out } = await procesarBufferDeDrive(ENTRADA, CTX);

    expect(registrarDesdeExtraccionMock).toHaveBeenCalledTimes(2);
    expect(out.placasUnicas).toBe(2);
    expect(out.cuentasDetectadas).toBe(3);
  });

  it('una placa que falla no tumba el día: el resto se registra igual', async () => {
    altaAuditoria();
    cierreAuditoria();
    analizarPdfDeBufferMock.mockResolvedValueOnce(analizado());
    separarPorPlacaMock.mockResolvedValueOnce(new Map([
      ['QYS441', Buffer.from('%PDF-1')],
      ['NOP111', Buffer.from('%PDF-2')],
    ]));
    registrarDesdeExtraccionMock
      .mockRejectedValueOnce(new Error('MinIO no responde'))
      .mockResolvedValueOnce({ ...resultadoVacio(), registrados: [{ archivo: 'NOP111.pdf' }] });

    const { resultado: out } = await procesarBufferDeDrive(ENTRADA, CTX);

    expect(out.registrados).toHaveLength(1);
    expect(out.fallidos).toEqual([expect.objectContaining({ placa: 'QYS441', detalle: 'MinIO no responde' })]);
  });

  it('cierra el registro de auditoría con el resumen del consolidado', async () => {
    altaAuditoria();
    const escrito = cierreAuditoria();
    analizarPdfDeBufferMock.mockResolvedValueOnce(analizado());
    separarPorPlacaMock.mockResolvedValueOnce(new Map([['QYS441', Buffer.from('%PDF-1')]]));
    registrarDesdeExtraccionMock.mockResolvedValue(resultadoVacio());

    await procesarBufferDeDrive(ENTRADA, CTX);

    expect(escrito).toEqual([expect.objectContaining({
      estado: 'completado',
      nombreArchivo: 'FLIT 18-07-2026.pdf',
      totalPaginas: 3,
      cuentasDetectadas: 2,
      placasUnicas: 1,
      valorTotal: '200000',
      organismoCodigo: ORGANISMO_DRIVE,
    })]);
  });

  it('un PDF ilegible deja el registro en error, no colgado en «procesando»', async () => {
    altaAuditoria();
    const escrito = cierreAuditoria();
    analizarPdfDeBufferMock.mockRejectedValueOnce(new Error('El archivo debe ser PDF'));

    await expect(procesarBufferDeDrive(ENTRADA, CTX)).rejects.toThrow('El archivo debe ser PDF');
    expect(escrito).toEqual([{ estado: 'error', error: 'El archivo debe ser PDF' }]);
  });

  it('si tampoco se puede anotar el error, se propaga el error original y no el del apunte', async () => {
    altaAuditoria();
    updateMock.mockImplementation(() => { throw new Error('la conexión se cayó'); });
    analizarPdfDeBufferMock.mockRejectedValueOnce(new Error('El archivo debe ser PDF'));

    await expect(procesarBufferDeDrive(ENTRADA, CTX)).rejects.toThrow('El archivo debe ser PDF');
  });
});
