// Épica #14682 (ADR-0058 D12, diseño §13.7) — catálogo del ZIP ampliado con `derecho_transito` y `logistica_entrega`.
// Cubre: el recibo del derecho vigente sale y no salen el descartado ni un `comprobante_pago` con `derecho_id`;
// `logistica_entrega` = SOLO el acta `punto='cliente'` (acta de organismo nunca, acta compartida una vez, registro sin
// `tramiteId` no aporta) y la foto del propietario NUNCA (ni se lee: biométrico, decisión de David); y el orden del
// PDF consolidado: liquidación → pago → SOAT → derecho → acta.
// La regresión de las superficies internas (los tipos nuevos dan 400) vive en `flito-soportes-zip.test.ts`, que ya
// monta los tres routers con sesión.
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORDEN_TIPOS_SOPORTE_ZIP, TipoSoporteZip } from '@operaciones/shared-types';
import { crearBdFalsa, type ConsultaFalsa } from '../helpers/consulta-falsa.js';
import { JPEG_1X1, anchosDe, pdfFirma } from '../helpers/pdf-firma.js';

const bd = crearBdFalsa();
vi.mock('../../src/db/client.js', () => ({
  db: bd.db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const contenido = new Map<string, Buffer>();
vi.mock('../../src/services/storage.js', async (orig) => {
  const real = await orig<typeof import('../../src/services/storage.js')>();
  return {
    ...real,
    getEntityDocumentStream: vi.fn(async (k: string) => {
      const b = contenido.get(k);
      if (!b) throw new Error('clave inexistente');
      return Readable.from([b]);
    }),
  };
});
vi.mock('../../src/modules/flito-sync/flit.adapter.js', () => ({ getFlitAdapter: () => ({ obtenerUrlFactura: vi.fn() }) }));

const { resolverEntradasZip, ZipSinSoportesError } = await import('../../src/shared/soportes/soportes-zip.js');
const { consolidarPorRegistro } = await import('../../src/shared/soportes/soportes-zip-consolidar.js');
type RegistroZip = import('../../src/shared/soportes/soportes-zip.js').RegistroZip;

const PDF_LIQ = await pdfFirma([201]);
const PDF_PAGO = await pdfFirma([202]);
const PDF_SOAT = await pdfFirma([301]);
const PDF_DERECHO = await pdfFirma([401]);
const PDF_ACTA = await pdfFirma([601]);

const F = (d: number) => new Date(Date.UTC(2026, 10, d, 12));
const T1 = 'tram-1';

interface FilaSoporte {
  id: string; tipo: string; soatId?: string; impuestoId?: string; derechoId?: string; descartado?: boolean; retiradoEn?: Date | null;
  nombreArchivo: string; contentType: string; storageKey: string; tamanoBytes: number; subidoEn: Date;
}
const sop = (id: string, tipo: string, ancla: Partial<FilaSoporte>, bytes: Buffer, d = 1): FilaSoporte => {
  contenido.set(`k/${id}`, bytes);
  return { id, tipo, nombreArchivo: `${id}.pdf`, contentType: 'application/pdf', storageKey: `k/${id}`, tamanoBytes: bytes.length, subidoEn: F(d), ...ancla };
};

interface FilaLogistica { tramiteId: string; id: string; foto: string | null; createdAt: Date; actaId: string | null; actaPdf: string | null; punto: string | null }
let SOPORTES: FilaSoporte[] = [];
let LOGISTICA: FilaLogistica[] = [];
const foto = (tramiteId: string, id: string, bytes: Buffer, d: number, acta?: { id: string; punto: string }): FilaLogistica => {
  contenido.set(`k/${id}`, bytes);
  if (acta) contenido.set(`k/${acta.id}`, PDF_ACTA);
  return { tramiteId, id, foto: `k/${id}`, createdAt: F(d), actaId: acta?.id ?? null, actaPdf: acta ? `k/${acta.id}` : null, punto: acta?.punto ?? null };
};

const ANCLA = /"flito_soportes"\."(soat_id|impuesto_id|derecho_id)" in/;
const CAMPO = { soat_id: 'soatId', impuesto_id: 'impuestoId', derecho_id: 'derechoId' } as const;

function responder(q: ConsultaFalsa): unknown[] {
  const p = q.where.params;
  if (q.tabla === 'flito_soportes') {
    const m = ANCLA.exec(q.where.sql);
    if (!m) return [];
    const campo = CAMPO[m[1] as keyof typeof CAMPO];
    const vigencia = q.where.sql.includes('"descartado" = false') && q.where.sql.includes('"retirado_en" IS NULL');
    return SOPORTES
      .filter((s) => s[campo] !== undefined && p.includes(s[campo]) && p.includes(s.tipo))
      .filter((s) => !vigencia || (!s.descartado && !s.retiradoEn))
      .map((s) => ({ ...s, ancla: s[campo] }));
  }
  if (q.tabla === 'flito_logistica_documentos') {
    const soloCliente = q.joins[0]?.on.params.includes('cliente') === true;
    const filas = LOGISTICA.filter((d) => p.includes(d.tramiteId)).map((d) => {
      const actaVisible = d.actaId !== null && (!soloCliente || d.punto === 'cliente');
      return { tramiteId: d.tramiteId, id: d.id, foto: d.foto, actaId: actaVisible ? d.actaId : null, actaPdf: actaVisible ? d.actaPdf : null, createdAt: d.createdAt };
    });
    return q.ordenada ? filas.sort((a, b) => (a.createdAt.getTime() - b.createdAt.getTime()) || a.id.localeCompare(b.id)) : filas;
  }
  return [];
}

const registro = (over: Partial<RegistroZip> = {}): RegistroZip => ({
  registroId: T1, placa: 'ABC123', organismoAlias: null, organismoCodigo: null, createdAt: F(1), tramiteId: T1, ...over,
});

beforeEach(() => {
  bd.reiniciar();
  bd.alResponder(responder);
  SOPORTES = []; LOGISTICA = [];
});

describe('§13.7 — catálogo', () => {
  it('los dos tipos nuevos van AL FINAL: el orden de los cuatro anteriores no se mueve', () => {
    expect(ORDEN_TIPOS_SOPORTE_ZIP).toEqual([
      TipoSoporteZip.FACTURA_VENTA, TipoSoporteZip.LIQUIDACION_IMPUESTO, TipoSoporteZip.PAGO_IMPUESTO,
      TipoSoporteZip.FACTURA_SOAT, TipoSoporteZip.DERECHO_TRANSITO, TipoSoporteZip.LOGISTICA_ENTREGA,
    ]);
  });
});

describe('§13.7 — derecho_transito', () => {
  it('sale el `derecho_tramite` vigente; no salen el descartado ni un `comprobante_pago` con `derecho_id`', async () => {
    SOPORTES = [
      sop('d-ok', 'derecho_tramite', { derechoId: 'der-1' }, PDF_DERECHO, 2),
      sop('d-descartado', 'derecho_tramite', { derechoId: 'der-1', descartado: true }, PDF_DERECHO, 3),
      sop('d-retirado', 'derecho_tramite', { derechoId: 'der-1', retiradoEn: F(4) }, PDF_DERECHO, 4),
      sop('d-pago', 'comprobante_pago', { derechoId: 'der-1' }, PDF_DERECHO, 5),
    ];
    const entradas = await resolverEntradasZip([registro({ derechoId: 'der-1' })], [TipoSoporteZip.DERECHO_TRANSITO]);
    expect(entradas).toHaveLength(1);
    expect(entradas[0]!.tipo).toBe(TipoSoporteZip.DERECHO_TRANSITO);
    const q = bd.consultas.find((c) => c.tabla === 'flito_soportes')!;
    expect(q.where.params).toContain('derecho_tramite');
    expect(q.where.params).not.toContain('comprobante_pago');
  });

  it('sin `derechoId` no aporta nada → 409', async () => {
    SOPORTES = [sop('d-ok', 'derecho_tramite', { derechoId: 'der-1' }, PDF_DERECHO)];
    await expect(resolverEntradasZip([registro()], [TipoSoporteZip.DERECHO_TRANSITO])).rejects.toBeInstanceOf(ZipSinSoportesError);
  });
});

describe('§13.7 — logistica_entrega = acta de entrega al cliente', () => {
  it('solo el acta `cliente`, UNA vez aunque cubra varios documentos; el acta de organismo nunca', async () => {
    LOGISTICA = [
      foto(T1, 'L1', JPEG_1X1, 2, { id: 'AC', punto: 'cliente' }),
      foto(T1, 'L2', JPEG_1X1, 3, { id: 'AC', punto: 'cliente' }),
      foto(T1, 'L3', JPEG_1X1, 4, { id: 'AO', punto: 'organismo' }),
    ];
    const entradas = await resolverEntradasZip([registro()], [TipoSoporteZip.LOGISTICA_ENTREGA]);
    expect(entradas).toHaveLength(1);
    expect(entradas[0]!.tipo).toBe(TipoSoporteZip.LOGISTICA_ENTREGA);
    expect((await entradas[0]!.abrir()).extension).toBe('pdf');
    const log = bd.consultas.find((c) => c.tabla === 'flito_logistica_documentos')!;
    expect(log.joins[0]!.on.params).toContain('cliente');
  });

  it('la foto del propietario no entra: ni se proyecta en la consulta, ni se abre; sin acta → 409', async () => {
    LOGISTICA = [foto(T1, 'L1', JPEG_1X1, 2)];
    await expect(resolverEntradasZip([registro()], [TipoSoporteZip.LOGISTICA_ENTREGA])).rejects.toBeInstanceOf(ZipSinSoportesError);
    const log = bd.consultas.find((c) => c.tabla === 'flito_logistica_documentos')!;
    expect(log.campos.some((c) => /foto/i.test(c))).toBe(false);
  });

  it('un registro sin `tramiteId` no aporta entradas (→ 409)', async () => {
    LOGISTICA = [foto(T1, 'L1', JPEG_1X1, 2, { id: 'AC', punto: 'cliente' })];
    await expect(resolverEntradasZip([registro({ tramiteId: null })], [TipoSoporteZip.LOGISTICA_ENTREGA]))
      .rejects.toBeInstanceOf(ZipSinSoportesError);
  });
});

describe('§13.7 — consolidación y orden del PDF', () => {
  it('liquidación → pago → SOAT → derecho → acta, en UN `PLACA.pdf`; la foto del propietario no está', async () => {
    SOPORTES = [
      sop('liq', 'recibo_impuesto_sin_marca_agua', { impuestoId: 'imp-1' }, PDF_LIQ),
      sop('pago', 'recibo_impuesto', { impuestoId: 'imp-1' }, PDF_PAGO),
      sop('soat', 'factura_soat', { soatId: 'soat-1' }, PDF_SOAT),
      sop('der', 'derecho_tramite', { derechoId: 'der-1' }, PDF_DERECHO),
    ];
    LOGISTICA = [foto(T1, 'L1', JPEG_1X1, 2, { id: 'AC', punto: 'cliente' })];
    const tipos = [
      TipoSoporteZip.LOGISTICA_ENTREGA, TipoSoporteZip.DERECHO_TRANSITO, TipoSoporteZip.FACTURA_SOAT,
      TipoSoporteZip.PAGO_IMPUESTO, TipoSoporteZip.LIQUIDACION_IMPUESTO,
    ];
    const entradas = await resolverEntradasZip(
      [registro({ impuestoId: 'imp-1', soatId: 'soat-1', derechoId: 'der-1' })], tipos,
    );
    expect(entradas.map((e) => e.tipo)).toEqual([
      'liquidacion_impuesto', 'pago_impuesto', 'factura_soat', 'derecho_transito', 'logistica_entrega',
    ]);
    const zc = await consolidarPorRegistro(entradas);
    try {
      expect(zc.entradas).toHaveLength(1);
      expect(zc.entradas[0]!.nombreBase).toBe('ABC123');
      const { stream } = await zc.entradas[0]!.abrir();
      const trozos: Buffer[] = [];
      for await (const c of stream) trozos.push(c as Buffer);
      expect(await anchosDe(Buffer.concat(trozos))).toEqual([201, 202, 301, 401, 601]);
      expect(zc.incluidos).toBe(5);
      expect(zc.omitidos).toBe(0);
    } finally {
      await zc.limpiar();
    }
  });
});
