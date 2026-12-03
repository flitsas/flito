/**
 * Épica #14783 (ADR-0052, decisión 3) — Reemplazar la `factura_soat` con un PDF cifrado, con el adaptador real
 * (`flito-soat.soporte-cambio.ts`) y el núcleo contra PostgreSQL de verdad (ROLLBACK):
 *
 *   · PDF cifrado sin `contrasena` → 422 `archivo_protegido`; clave que no abre → 422 `contrasena_incorrecta`;
 *     qpdf no disponible → 503 `ocr_no_disponible`. En los tres: nada archivado ni escrito (el anterior sigue vigente);
 *   · con la clave correcta: se archiva el PDF ABIERTO (hash del abierto, nunca el cifrado) y el modo «nombre como
 *     contraseña» no se usa (`abrirPdf` recibe la clave escrita y CERO candidatos de nombre);
 *   · la clave no aparece en el error, en `audit_logs`, en el historial, en la evidencia ni en la salida de logs.
 * `abrirPdf` (qpdf), el OCR y el storage se simulan; los datos de carga del SOAT se leen de la tx de prueba.
 * Se salta sin `TEST_DATABASE_URL`. Datos sintéticos.
 */
import { createHash } from 'crypto';
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { CampoSoat } from '@operaciones/shared-types';
import { URL_BASE } from '../helpers/base-en-tx.js';
import {
  abrirDrizzle, base, cerrarDrizzle, enTxDrizzle, filas, soat, soporte, tramite, una, vehiculo, type DTx,
} from '../helpers/soportes-cambio-fixtures.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const abrirPdfMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/shared/pdf/pdf-cifrado.js', async (orig) => ({ ...(await orig() as object), abrirPdf: abrirPdfMock }));
const extraerMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/flito-ocr/flito-ocr.service.js', async (orig) => ({ ...(await orig() as object), extraerFacturaSoat: extraerMock }));
const archivarMock = vi.hoisted(() => vi.fn());
const datosMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/flito-soat/flito-soat-factura-datos.js', async (orig) => ({
  ...(await orig() as object), datosCargaPorId: datosMock, facturaDuplicada: vi.fn().mockResolvedValue(false), archivarFactura: archivarMock,
}));
vi.mock('../../src/services/storage.js', async (orig) => ({ ...(await orig() as object), firmarDescargaEntidad: (k: string) => `/f?k=${k}` }));

await import('../../src/modules/flito-soat/flito-soat.soporte-cambio.js');
const { cambiarSoporte } = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.service.js');
const { PdfContrasenaIncorrectaError, QpdfNoDisponibleError } = await import('../../src/shared/pdf/pdf-cifrado.js');

const describeDb = URL_BASE ? describe : describe.skip;
beforeAll(() => { abrirDrizzle(); });
afterAll(async () => { await cerrarDrizzle(); });

const CLAVE = 'Clave-1029384756';
const CIFRADO = Buffer.from('%PDF-1.7 /Encrypt cifrado 14783');
const ABIERTO = Buffer.from('%PDF-1.7 abierto 14783');
const campo = (valor: string) => ({ valor, confianza: 0.99, confiable: true });

let salida: string[] = [];
const espias: { mockRestore(): void }[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  salida = [];
  const capturar = (...a: unknown[]) => { salida.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); return true; };
  espias.push(vi.spyOn(process.stdout, 'write').mockImplementation(capturar as never));
  for (const m of ['log', 'info', 'warn', 'error'] as const) espias.push(vi.spyOn(console, m).mockImplementation(capturar as never));
  archivarMock.mockResolvedValue('t14783/nuevo.pdf');
});
afterEach(() => { while (espias.length) espias.pop()!.mockRestore(); });

/** SOAT `solicitado` con su factura vigente, ligado a un trámite en curso; los datos de carga apuntan a él. */
async function escenario(tx: DTx) {
  const b = await base(tx);
  const v = await vehiculo(tx);
  const s = await soat(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, estado: 'solicitado' });
  await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s });
  const f = await soporte(tx, { tipo: 'factura_soat', soatId: s });
  const { vin } = await una(tx, sql`SELECT vin FROM flito_soat WHERE id = ${s}`);
  datosMock.mockResolvedValue({ soatId: s, vin: String(vin), placa: null, estado: 'solicitado', companiaId: b.companiaA, carpeta: null, umbralOcr: null });
  extraerMock.mockResolvedValue({ [CampoSoat.VIN]: campo(String(vin)) });
  return { b, s, f };
}

const reemplazar = (tx: DTx, e: Awaited<ReturnType<typeof escenario>>, contrasena?: string) => cambiarSoporte({
  accion: 'reemplazar', entrada: { contexto: 'soat', id: e.s }, soporteId: e.f, contrasena,
  actor: { userId: e.b.usuarioId, username: e.b.usuario, role: 'admin' },
  archivo: { buffer: CIFRADO, originalname: 'factura.pdf', mimetype: 'application/pdf', size: CIFRADO.length },
}, tx as never);

async function rechazo(p: Promise<unknown>): Promise<{ status: number; codigo: string; texto: string }> {
  try { await p; } catch (e) {
    const err = e as { status: number; codigo: string };
    return { status: err.status, codigo: err.codigo, texto: JSON.stringify(e) + String((e as Error).message) };
  }
  throw new Error('se esperaba un rechazo');
}

/** Nada cambió: el anterior sigue vigente, sin soporte nuevo, sin evidencia; nada se archivó. */
async function nadaCambio(tx: DTx, e: Awaited<ReturnType<typeof escenario>>) {
  expect((await una(tx, sql`SELECT retirado_en FROM flito_soportes WHERE id = ${e.f}`)).retirado_en).toBeNull();
  expect(await filas(tx, sql`SELECT 1 FROM flito_soportes WHERE soat_id = ${e.s}`)).toHaveLength(1);
  expect(await filas(tx, sql`SELECT 1 FROM flito_soporte_evidencias WHERE soporte_anterior_id = ${e.f}`)).toHaveLength(0);
  expect(archivarMock).not.toHaveBeenCalled();
}

describeDb('Épica #14783 — Reemplazar la factura de SOAT con contraseña (PostgreSQL real, ROLLBACK)', () => {
  it('PDF cifrado sin contraseña → 422 archivo_protegido; nada archivado ni escrito', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx);
      abrirPdfMock.mockResolvedValue({ estado: 'requiere-contrasena' });
      expect(await rechazo(reemplazar(tx, e))).toMatchObject({ status: 422, codigo: 'archivo_protegido' });
      await nadaCambio(tx, e);
      expect(extraerMock).not.toHaveBeenCalled();
    });
  });

  it('clave que no abre → 422 contrasena_incorrecta; la clave no va en el error; nada archivado', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx);
      abrirPdfMock.mockRejectedValue(new PdfContrasenaIncorrectaError());
      const r = await rechazo(reemplazar(tx, e, CLAVE));
      expect(r).toMatchObject({ status: 422, codigo: 'contrasena_incorrecta' });
      expect(r.texto).not.toContain(CLAVE);
      await nadaCambio(tx, e);
      expect(salida.join('\n')).not.toContain(CLAVE);
    });
  });

  it('qpdf no disponible → 503 ocr_no_disponible; nada archivado', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx);
      abrirPdfMock.mockRejectedValue(new QpdfNoDisponibleError());
      expect(await rechazo(reemplazar(tx, e, CLAVE))).toMatchObject({ status: 503, codigo: 'ocr_no_disponible' });
      await nadaCambio(tx, e);
    });
  });

  it('clave correcta → reemplaza con el PDF ABIERTO (hash del abierto), sin modo nombre; la clave no queda en ningún rastro', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx);
      abrirPdfMock.mockResolvedValue({ estado: 'abierto', buffer: ABIERTO });
      const r = await reemplazar(tx, e, CLAVE);

      expect(r.accion).toBe('reemplazado');
      expect(abrirPdfMock).toHaveBeenCalledWith(CIFRADO, CLAVE, []);
      expect(archivarMock.mock.calls[0]![1]).toMatchObject({ buffer: ABIERTO, size: ABIERTO.length });
      expect(archivarMock.mock.calls[0]![1]).not.toHaveProperty('contrasena');
      const nuevo = await una(tx, sql`SELECT hash, tamano_bytes, soat_id FROM flito_soportes WHERE id = ${r.soporteVigente!.id}`);
      expect(nuevo).toMatchObject({ hash: createHash('sha256').update(ABIERTO).digest('hex'), soat_id: e.s });
      expect(Number(nuevo.tamano_bytes)).toBe(ABIERTO.length);
      expect((await una(tx, sql`SELECT retirado_en IS NOT NULL AS r FROM flito_soportes WHERE id = ${e.f}`)).r).toBe(true);

      const rastro = [
        ...(await filas(tx, sql`SELECT detail AS t FROM audit_logs WHERE resource_id = ${e.s}`)),
        ...(await filas(tx, sql`SELECT row_to_json(h)::text AS t FROM flito_tramite_historial h
          WHERE tramite_id IN (SELECT id FROM flito_tramites WHERE soat_id = ${e.s})`)),
        ...(await filas(tx, sql`SELECT row_to_json(v)::text AS t FROM flito_soporte_evidencias v WHERE soporte_anterior_id = ${e.f}`)),
      ].map((f) => String(f.t));
      expect(rastro.length).toBeGreaterThan(0);
      for (const t of rastro) expect(t).not.toContain(CLAVE);
      expect(salida.join('\n')).not.toContain(CLAVE);
    });
  });
});
