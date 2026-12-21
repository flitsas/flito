// Épica #15149 (ADR-0067, bloque 2) — pipeline de UN archivo: candado del ledger, hash/tamaño, clasificación → derechos / impuestos
// suelto / impuestos consolidado / desconocido, trámites SIN PII cruda, error saneado (nunca el texto del proveedor o de un fallo
// interno) y «marcar visto». Base, OCR, derechos e impuestos simulados: aquí se prueba el ENRUTAMIENTO y lo que se asienta.
// D14: la carpeta del registro viaja a la guarda de descarga y al ledger (`carpeta_id`, `carpeta_ruta`); sin `buscarMeta`.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

const h = vi.hoisted(() => {
  const colas = { insert: [] as unknown[], update: [] as unknown[] };
  const llamadas = { values: [] as Record<string, unknown>[], set: [] as Record<string, unknown>[], conflicto: [] as Array<{ set: Record<string, unknown> }> };
  const cadena = (resultado: unknown) => {
    const t: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'orderBy', 'limit', 'returning', 'onConflictDoNothing']) t[m] = () => t;
    t.onConflictDoUpdate = (v: { set: Record<string, unknown> }) => { llamadas.conflicto.push(v); return t; };
    t.set = (v: Record<string, unknown>) => { llamadas.set.push(v); return t; };
    t.values = (v: Record<string, unknown>) => { llamadas.values.push(v); return t; };
    t.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
      const p = resultado instanceof Error ? Promise.reject(resultado) : Promise.resolve(resultado);
      return p.then(ok, ko);
    };
    return t;
  };
  const sacar = (cola: unknown[], porDefecto: unknown) => cadena(cola.length > 0 ? cola.shift() : porDefecto);
  const db = {
    insert: vi.fn(() => sacar(colas.insert, [{ id: 'ARCH-1' }])),
    update: vi.fn(() => sacar(colas.update, [])),
    select: vi.fn(() => cadena([])),
  };
  return { colas, llamadas, db, clasificar: vi.fn(), buffer: vi.fn(), recibos: vi.fn() };
});

vi.mock('../../../src/db/client.js', () => ({ db: h.db }));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.clasificador.js', () => ({ clasificarPdf: h.clasificar }));
vi.mock('../../../src/modules/flito-derechos/flito-derechos-drive.buffer.js', () => ({ procesarBufferDeDrive: h.buffer }));
vi.mock('../../../src/modules/flito-impuestos/flito-recibos.service.js', () => ({ cargarRecibos: h.recibos }));
vi.mock('../../../src/modules/drive/procesador.service.js', () => ({
  ProcesadorError: class ProcesadorError extends Error { constructor(public status: number, m: string) { super(m); } },
}));
vi.mock('../../../src/modules/flito-ocr/flito-ocr.service.js', () => ({
  OcrNoDisponibleError: class OcrNoDisponibleError extends Error { constructor(public status: number, m: string) { super(m); } },
}));

import { OcrNoDisponibleError } from '../../../src/modules/flito-ocr/flito-ocr.service.js';
import { ProcesadorError } from '../../../src/modules/drive/procesador.service.js';
import type { DriveAdapter } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.js';
import {
  DriveArchivoDemasiadoGrandeError, DriveArchivoNoPdfError, DriveProcesandoError,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.errors.js';
import {
  contextoSistema, marcarOmitidos, procesarArchivoDeConexion, sanearError, tramitesDeDerechos, tramitesDeRecibos,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.procesar.js';

const PDF = Buffer.from('%PDF-1.7 contenido de prueba');
const HASH = crypto.createHash('sha256').update(PDF).digest('hex');
const fila = { id: 'CONEXION-1', organismoCodigo: '05001', proveedor: 'google', googleFolderId: 'RAIZ' } as never;
const meta = { fileId: 'F1', nombre: 'recibo.pdf', tamanoBytes: 28, modificadoEn: '2035-03-01T10:00:00Z', modificadoPor: 'Ana' };
const adaptador = (buffer: Buffer = PDF, nombre = 'recibo.pdf'): DriveAdapter => ({
  listarPdfs: vi.fn().mockResolvedValue([meta]), descargar: vi.fn().mockResolvedValue({ buffer, nombre, meta }), probar: vi.fn(),
  listarHijos: vi.fn(), metaArchivo: vi.fn(), rutaRaizConocida: () => null,
});
const ctx = contextoSistema();
const item = (placa: string | null, idFlit: string | null = null) => ({ archivo: 'x.pdf', placa, idFlit, registroId: null, valor: null, detalle: 'd' });
const vacioDerechos = { registrados: [], enRevision: [], duplicados: [], pendientes: [], omitidas: [], fallidos: [] };
const vacioRecibos = { conciliados: [], enRevision: [], duplicados: [], complementos: [], noAsociados: [], liquidados: [], faseNoCoincide: [], carpetasSinFase: [] };
const ultimoUpdate = () => h.llamadas.set[h.llamadas.set.length - 1]!;

beforeEach(() => {
  h.colas.insert.length = 0; h.colas.update.length = 0; h.llamadas.values.length = 0; h.llamadas.set.length = 0; h.llamadas.conflicto.length = 0;
  for (const f of [h.db.insert, h.db.update, h.db.select, h.clasificar, h.buffer, h.recibos]) f.mockClear();
  h.clasificar.mockReset(); h.buffer.mockReset(); h.recibos.mockReset();
});

describe('derechos', () => {
  beforeEach(() => {
    h.clasificar.mockResolvedValue({ clasificacion: 'derechos', documentos: null, paginas: 13 });
  });
  it('reutiliza el pipeline de derechos con el organismo y la conexión de LA FILA y asienta el ledger sin PII cruda', async () => {
    const resultado = {
      archivo: 'recibo.pdf', totalPaginas: 13, cuentasDetectadas: 3, placasUnicas: 3,
      ...vacioDerechos, registrados: [item('ABC123', 'F-1')], pendientes: [item('XYZ987')], fallidos: [item('QQQ111')], omitidas: [item(null)],
    };
    h.buffer.mockResolvedValue({ resultado, procesamientoId: 77 });
    const r = await procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, meta });

    expect(h.buffer).toHaveBeenCalledWith(
      expect.objectContaining({ buffer: PDF, fileId: 'F1', organismoCodigo: '05001', conexionId: 'CONEXION-1', modificadoPor: 'Ana' }), ctx.derechos,
    );
    expect(h.recibos).not.toHaveBeenCalled();
    expect(r).toMatchObject({ archivoId: 'ARCH-1', estado: 'completado', clasificacion: 'derechos', numTramites: 3 });
    expect(r.derechos).toBe(resultado);
    expect(ultimoUpdate()).toMatchObject({
      estado: 'completado', concepto: 'derechos', clasificacion: 'derechos', tamanoBytes: PDF.length, contentHash: HASH,
      procesamientoCuentasId: 77, error: null,
      tramites: [
        { placa: 'ABC123', flitId: 'F-1', concepto: 'derechos', resultado: 'aplicado' },
        { placa: 'XYZ987', flitId: null, concepto: 'derechos', resultado: 'sin_coincidencia' },
        { placa: 'QQQ111', flitId: null, concepto: 'derechos', resultado: 'error' },
      ],
      resultadoResumen: { paginas: 13, cuentas: 3, placas: 3, registrados: 1, enRevision: 0, duplicados: 0, pendientes: 1, fallidos: 1 },
    });
    // Sin payload OCR ni cédulas en lo asentado.
    expect(JSON.stringify(ultimoUpdate())).not.toMatch(/cedula|propietario|valorTotal/i);
  });
  it('el concepto forzado por el operador llega al clasificador', async () => {
    h.buffer.mockResolvedValue({ resultado: { archivo: 'a', totalPaginas: 1, cuentasDetectadas: 0, placasUnicas: 0, ...vacioDerechos }, procesamientoId: 1 });
    await procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, concepto: 'derechos', meta });
    expect(h.clasificar).toHaveBeenCalledWith(PDF, 'recibo.pdf', 'derechos');
  });
});

describe('impuestos', () => {
  it('suelto: un solo documento a `cargarRecibos` en fase PAGO; los trámites salen del resultado', async () => {
    h.clasificar.mockResolvedValue({ clasificacion: 'impuestos_suelto', documentos: [{ buffer: PDF, nombre: 'recibo.pdf', contentType: 'application/pdf', paginas: null }], paginas: 1 });
    h.recibos.mockResolvedValue({ ...vacioRecibos, conciliados: [item('ABC123', 'F-9')] });
    const r = await procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, meta });
    expect(h.recibos).toHaveBeenCalledTimes(1);
    const [archivos, fase, ctxImp] = h.recibos.mock.calls[0]!;
    expect(archivos).toEqual([{ originalname: 'recibo.pdf', mimetype: 'application/pdf', buffer: PDF, size: PDF.length }]);
    expect(fase).toBe('pago');
    expect(ctxImp.username).toBe('cron:drives-secretarias');
    expect(h.buffer).not.toHaveBeenCalled();
    expect(r).toMatchObject({ estado: 'completado', clasificacion: 'impuestos_suelto', numTramites: 1 });
    expect(ultimoUpdate()).toMatchObject({ concepto: 'impuestos', procesamientoCuentasId: null, tramites: [{ placa: 'ABC123', flitId: 'F-9', concepto: 'impuestos', resultado: 'aplicado' }] });
  });
  it('consolidado: N sub-documentos en UNA llamada y N trámites (uno por fragmento)', async () => {
    const docs = ['uno', 'dos', 'tres'].map((n) => ({ buffer: Buffer.from(`%PDF-${n}`), nombre: `c - pág ${n}.pdf`, contentType: 'application/pdf', paginas: [1] }));
    h.clasificar.mockResolvedValue({ clasificacion: 'impuestos_consolidado', documentos: docs, paginas: 3 });
    h.recibos.mockResolvedValue({
      ...vacioRecibos, conciliados: [item('AAA111')], duplicados: [item('BBB222')], noAsociados: [item(null)],
    });
    const r = await procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, meta });
    expect(h.recibos).toHaveBeenCalledTimes(1);
    expect(h.recibos.mock.calls[0]![0]).toHaveLength(3);
    expect(r).toMatchObject({ clasificacion: 'impuestos_consolidado', numTramites: 3 });
    expect(ultimoUpdate().resultadoResumen).toMatchObject({ documentos: 3, conciliados: 1, duplicados: 1, noAsociados: 1 });
  });
  it('el concepto `impuestos` forzado se pasa al clasificador', async () => {
    h.clasificar.mockResolvedValue({ clasificacion: 'impuestos_suelto', documentos: [], paginas: 1 });
    h.recibos.mockResolvedValue(vacioRecibos);
    await procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, concepto: 'impuestos', meta });
    expect(h.clasificar).toHaveBeenCalledWith(PDF, 'recibo.pdf', 'impuestos');
  });
});

describe('FLIT 1/2: impuestos solo entran por `cargarRecibos`', () => {
  it('el suelto y CADA fragmento del consolidado van a `cargarRecibos` (→ conciliar → programarEnvioComprobante); el pipeline no usa otra vía', async () => {
    const docs = ['uno', 'dos'].map((n) => ({ buffer: Buffer.from(`%PDF-${n}`), nombre: `c - pág ${n}.pdf`, contentType: 'application/pdf', paginas: [1] }));
    h.clasificar.mockResolvedValueOnce({ clasificacion: 'impuestos_consolidado', documentos: docs, paginas: 2 });
    h.recibos.mockResolvedValue(vacioRecibos);
    await procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, meta });
    expect(h.recibos.mock.calls[0]![0].map((a: { originalname: string }) => a.originalname)).toEqual(['c - pág uno.pdf', 'c - pág dos.pdf']);
    expect(h.buffer).not.toHaveBeenCalled();
    // Prohibido escribir `pagado`/soportes por un camino propio: el módulo no referencia las tablas ni las piezas internas de impuestos.
    const fuente = readFileSync(new URL('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.procesar.ts', import.meta.url), 'utf8')
      .split('\n').filter((l) => /^import /.test(l)).join('\n');
    expect(fuente).not.toMatch(/flitoImpuestos|flitoSoportes|conciliar|insertarSoporte|archivar|programarEnvioComprobante|adjuntarAPagado/);
    expect(fuente).toMatch(/cargarRecibos/);
  });
});

describe('desconocido', () => {
  it('no es derecho ni impuesto: queda `omitido` (visto, sin más OCR), con motivo y sin llamar a ningún pipeline', async () => {
    h.clasificar.mockResolvedValue({ clasificacion: 'desconocido', documentos: null, paginas: 2 });
    const r = await procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, meta });
    expect(r).toMatchObject({ estado: 'omitido', clasificacion: 'desconocido', numTramites: 0 });
    expect(ultimoUpdate()).toMatchObject({ estado: 'omitido', clasificacion: 'desconocido', concepto: null, tramites: [] });
    expect(String(ultimoUpdate().error)).toContain('No se reconoció');
    expect(h.buffer).not.toHaveBeenCalled();
    expect(h.recibos).not.toHaveBeenCalled();
  });
});

describe('candado y validaciones del archivo', () => {
  it('el archivo ya está procesándose (candado vigente) → DriveProcesandoError y NO se descarga', async () => {
    h.colas.insert.push([]);
    const ad = adaptador();
    await expect(procesarArchivoDeConexion(fila, ad, 'F1', { ctx, meta })).rejects.toBeInstanceOf(DriveProcesandoError);
    expect(ad.descargar).not.toHaveBeenCalled();
    expect(h.clasificar).not.toHaveBeenCalled();
  });
  it('toma el candado como `procesando` con el nombre y el autor del listado', async () => {
    h.clasificar.mockResolvedValue({ clasificacion: 'desconocido', documentos: null, paginas: 1 });
    await procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, meta });
    expect(h.llamadas.values[0]).toMatchObject({ conexionId: 'CONEXION-1', proveedorFileId: 'F1', estado: 'procesando', nombreArchivo: 'recibo.pdf', modificadoPor: 'Ana' });
  });
  it('lo descargado no es un PDF → error saneado en el ledger, DriveArchivoNoPdfError, sin OCR', async () => {
    await expect(procesarArchivoDeConexion(fila, adaptador(Buffer.from('MZ ejecutable')), 'F1', { ctx, meta })).rejects.toBeInstanceOf(DriveArchivoNoPdfError);
    expect(ultimoUpdate()).toMatchObject({ estado: 'error', error: 'Solo se procesan archivos PDF.' });
    expect(h.clasificar).not.toHaveBeenCalled();
  });
  it('por encima del tope → DriveArchivoDemasiadoGrandeError', async () => {
    const grande = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(40 * 1024 * 1024)]);
    await expect(procesarArchivoDeConexion(fila, adaptador(grande), 'F1', { ctx, meta })).rejects.toBeInstanceOf(DriveArchivoDemasiadoGrandeError);
    expect(ultimoUpdate()).toMatchObject({ estado: 'error' });
  });
});

describe('errores: asentados saneados y relanzados', () => {
  it('un fallo interno con texto sensible queda como mensaje fijo; el error ORIGINAL se relanza; el hash ya se asentó', async () => {
    h.clasificar.mockResolvedValue({ clasificacion: 'impuestos_suelto', documentos: [], paginas: 1 });
    h.recibos.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432 password=SECRETO placa ABC123'));
    await expect(procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, meta })).rejects.toThrow('ECONNREFUSED');
    expect(ultimoUpdate()).toMatchObject({ estado: 'error', error: 'No se pudo procesar el archivo.', clasificacion: 'impuestos_suelto', contentHash: HASH });
    expect(JSON.stringify(h.llamadas.set)).not.toContain('SECRETO');
  });
  it('si ni siquiera se puede asentar el error, se propaga el error original', async () => {
    h.clasificar.mockRejectedValue(new Error('original'));
    h.colas.update.push(new Error('BD caída'));
    await expect(procesarArchivoDeConexion(fila, adaptador(), 'F1', { ctx, meta })).rejects.toThrow('original');
  });
  it('sanearError: mensajes fijos del módulo; OCR caído sin el texto del proveedor; el resto, genérico', () => {
    expect(sanearError(new ProcesadorError(400, 'El PDF tiene 200 páginas. Máximo soportado: 150'))).toBe('El PDF tiene 200 páginas. Máximo soportado: 150');
    expect(sanearError(new OcrNoDisponibleError(503, 'sk-ant-SECRETO overloaded'))).not.toContain('SECRETO');
    expect(sanearError(new DriveProcesandoError())).toBe('Ese archivo ya se está procesando.');
    expect(sanearError(new Error('stack con /home/usuario y cédula 123'))).toBe('No se pudo procesar el archivo.');
    expect(sanearError('cadena')).toBe('No se pudo procesar el archivo.');
  });
});

describe('mapeo a trámites y utilidades', () => {
  it('derechos: en revisión cuenta como aplicado; las páginas omitidas no son trámites', () => {
    const t = tramitesDeDerechos({ ...vacioDerechos, enRevision: [item('A')], omitidas: [item(null), item(null)], duplicados: [item('B')] });
    expect(t.map((x) => x.resultado)).toEqual(['aplicado', 'duplicado']);
  });
  it('impuestos: fase que no coincide → omitido; no asociado → sin_coincidencia', () => {
    const t = tramitesDeRecibos({ ...vacioRecibos, faseNoCoincide: [item('A')], noAsociados: [item('B')], complementos: [item('C')], liquidados: [item('D')] });
    expect(t.map((x) => x.resultado)).toEqual(['aplicado', 'aplicado', 'sin_coincidencia', 'omitido']);
  });
  it('contextoSistema: usuario `cron:drives-secretarias`, sin alcance acotado', () => {
    expect(ctx.derechos.username).toBe('cron:drives-secretarias');
    expect(ctx.impuestos).toMatchObject({ role: 'admin', organismos: [], alcance: { enlace: 'ninguno' } });
  });
});

describe('carpeta del archivo (D14)', () => {
  beforeEach(() => { h.clasificar.mockResolvedValue({ clasificacion: 'desconocido', documentos: null, paginas: 1 }); });
  it('sin carpeta = raíz: la guarda usa la carpeta de LA FILA y el ledger queda sin carpeta (NULL = raíz)', async () => {
    const ad = adaptador();
    await procesarArchivoDeConexion(fila, ad, 'F1', { ctx, meta });
    expect(ad.descargar).toHaveBeenCalledWith('F1', 'RAIZ');
    expect(h.llamadas.values[0]).toMatchObject({ carpetaId: null, carpetaRuta: null });
  });
  it('con carpeta: la guarda usa SU id del proveedor y el ledger guarda uuid y ruta (también al reprocesar)', async () => {
    const ad = adaptador();
    await procesarArchivoDeConexion(fila, ad, 'F1', { ctx, carpeta: { proveedorId: 'P-SUB', id: 'CARP-1', ruta: 'Raíz › 2026' } });
    expect(ad.descargar).toHaveBeenCalledWith('F1', 'P-SUB');
    expect(h.llamadas.values[0]).toMatchObject({ carpetaId: 'CARP-1', carpetaRuta: 'Raíz › 2026' });
    expect(h.llamadas.conflicto[0]!.set).toMatchObject({ carpetaId: 'CARP-1', carpetaRuta: 'Raíz › 2026' }); // reproceso
  });
  it('a mano (sin meta del listado): autor y fecha salen de la guarda de la descarga, sin listar la carpeta', async () => {
    const ad = adaptador();
    await procesarArchivoDeConexion(fila, ad, 'F1', { ctx });
    expect(ad.listarPdfs).not.toHaveBeenCalled();
    expect(ultimoUpdate()).toMatchObject({ modificadoPor: 'Ana', driveModifiedTime: new Date('2035-03-01T10:00:00Z') });
  });
});

describe('marcarOmitidos (primer encendido, D9)', () => {
  it('inserta `omitido` SIN OCR, idempotente, en lotes, y devuelve cuántos insertó', async () => {
    const archivos = Array.from({ length: 450 }, (_, i) => ({ ...meta, fileId: `F${i}` }));
    h.colas.insert.push(new Array(200).fill({ id: 'x' }), new Array(200).fill({ id: 'x' }), new Array(40).fill({ id: 'x' }));
    const n = await marcarOmitidos('CONEXION-1', archivos);
    expect(n).toBe(440);
    expect(h.db.insert).toHaveBeenCalledTimes(3);
    const lote = h.llamadas.values[0] as unknown as Record<string, unknown>[];
    expect(lote).toHaveLength(200);
    expect(lote[0]).toMatchObject({ conexionId: 'CONEXION-1', proveedorFileId: 'F0', estado: 'omitido', modificadoPor: 'Ana' });
    expect(h.clasificar).not.toHaveBeenCalled();
    expect(h.buffer).not.toHaveBeenCalled();
  });
  it('con carpeta: cada fila lleva `carpeta_id` y `carpeta_ruta`', async () => {
    h.colas.insert.push([{ id: 'x' }]);
    await marcarOmitidos('CONEXION-1', [meta], { id: 'CARP-1', ruta: 'Raíz › 2026' });
    expect((h.llamadas.values[0] as unknown as Record<string, unknown>[])[0]).toMatchObject({ carpetaId: 'CARP-1', carpetaRuta: 'Raíz › 2026' });
  });
  it('sin archivos no toca la base', async () => {
    expect(await marcarOmitidos('CONEXION-1', [])).toBe(0);
    expect(h.db.insert).not.toHaveBeenCalled();
  });
});
