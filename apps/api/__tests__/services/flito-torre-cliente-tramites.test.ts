// Épica #14682 (ADR-0058 addendum D9–D14, diseño §13.5) — «Mis trámites» del enlace público:
// `POST /api/public/torre-cliente/tramites`, `/tramites/soporte` y `/tramites/soportes/zip`.
// Rutas reales sobre `createApp()`. Se sustituyen: el enlace (`repoEnlaces`), la concesión (`companiasDeConcesion`), el
// acceso a `flito_tramites` del módulo (`repoTramitesCliente`, que aquí EVALÚA el `where` renderizado contra una tabla
// en memoria: concesión, ids y placa) y la BD de soportes (`consulta-falsa.ts`), con la lectura pública, el ZIP y el
// registro PII REALES (`logPiiAccessOrThrow` escribe en la BD falsa).
// Cubre: aislamiento por concesión (solo, cabeza con hijas, hija sola) y `compania` solo para la cabeza; periodo,
// paginación, placa por prefijo; `.strict()`; rango > 24 meses; 404 idéntico en los 3 endpoints; descarga (bytes,
// `nosniff`, `no-store`, tipo por bytes) y sus 404 sin oráculo (ajeno, de otro trámite, de dinero); fallo cerrado del
// registro PII en los 3 (503 sin filas / sin bytes con el stream destruido / sin ZIP y con el temporal limpio); la fila
// de `pii_access_log` (cliente, `user_id` NULL, conteo, sin token ni placa); el ZIP (409, tope, `factura_venta` → 400,
// derecho + acta en un PDF por trámite); y la FOTO DEL PROPIETARIO (biométrico, decisión de David) que no se lista, no
// se descarga (404) y no entra en el ZIP.
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import os from 'node:os';
import JSZip from 'jszip';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE, ZIP_SOPORTES_MAX_REGISTROS } from '@operaciones/shared-types';
import { crearBdFalsa, renderizar, type ConsultaFalsa } from '../helpers/consulta-falsa.js';
import { JPEG_1X1, anchosDe, pdfFirma } from '../helpers/pdf-firma.js';

const bd = crearBdFalsa();
vi.mock('../../src/db/client.js', () => ({
  db: bd.db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/shared/middleware/rateLimiter.js', async (orig) => {
  const real = await orig<typeof import('../../src/shared/middleware/rateLimiter.js')>();
  const pasa = (_req: unknown, _res: unknown, next: () => void) => next();
  return {
    ...real, apiLimiter: pasa, torreClienteDetalleLimiter: pasa, torreClienteSoporteLimiter: pasa, torreClienteExportLimiter: pasa,
  };
});
const almacen = vi.hoisted(() => ({ contenido: new Map<string, Buffer>(), abiertos: [] as import('node:stream').Readable[], claves: [] as string[] }));
vi.mock('../../src/services/storage.js', async (orig) => {
  const real = await orig<typeof import('../../src/services/storage.js')>();
  const { Readable: R } = await import('node:stream');
  return {
    ...real,
    getEntityDocumentStream: vi.fn(async (k: string) => {
      const b = almacen.contenido.get(k);
      if (!b) throw new Error('clave inexistente');
      almacen.claves.push(k);
      const s = R.from([b]);
      almacen.abiertos.push(s);
      return s;
    }),
  };
});
vi.mock('../../src/modules/flito-sync/flit.adapter.js', () => ({ getFlitAdapter: () => ({ obtenerUrlFactura: vi.fn(), obtenerTramites: vi.fn() }) }));
const jer = vi.hoisted(() => ({ companiasDeConcesion: vi.fn() }));
vi.mock('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js')>();
  return { ...real, companiasDeConcesion: jer.companiasDeConcesion };
});

const { repoEnlaces } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.enlace.service.js');
const { repoTramitesCliente } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.tramites.service.js');
const { createApp } = await import('../../src/app.js');
const app = createApp();

const BASE = '/api/public/torre-cliente/tramites';
const token = (c: string) => c.repeat(43);
const T_SOLO = token('A'); const T_CABEZA = token('B'); const T_HIJA = token('C');
const T_INACTIVO = token('D'); const T_DESACTIVADO = token('E'); const T_DESCONOCIDO = token('G');
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
const ENLACES: Record<string, { clienteId: number; activa: boolean; clienteActivo: boolean }> = {
  [sha(T_SOLO)]: { clienteId: 42, activa: true, clienteActivo: true },
  [sha(T_CABEZA)]: { clienteId: 50, activa: true, clienteActivo: true },
  [sha(T_HIJA)]: { clienteId: 51, activa: true, clienteActivo: true },
  [sha(T_INACTIVO)]: { clienteId: 42, activa: false, clienteActivo: true },
  [sha(T_DESACTIVADO)]: { clienteId: 42, activa: true, clienteActivo: false },
};
const CONCESIONES: Record<number, { esCabeza: boolean; companias: { id: number; nombre: string }[] }> = {
  42: { esCabeza: false, companias: [{ id: 42, nombre: 'Cliente Solo' }] },
  50: { esCabeza: true, companias: [{ id: 50, nombre: 'Cabeza' }, { id: 51, nombre: 'Hija Uno' }, { id: 52, nombre: 'Hija Dos' }] },
  51: { esCabeza: false, companias: [{ id: 51, nombre: 'Hija Uno' }] },
};

// ── Tabla en memoria ─────────────────────────────────────────────────────────────────────────────
const uid = (n: number) => `${String(n).repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TR_PROPIO = uid(1); const TR_AJENO = uid(2); const TR_HIJA = uid(3); const TR_VACIO = uid(4);
interface Tramite { id: string; companiaId: number; placa: string; soatId: string | null; impuestoId: string | null; derechoId: string | null }
const TRAMITES: Tramite[] = [
  { id: TR_PROPIO, companiaId: 42, placa: 'ABC123', soatId: 'soat-1', impuestoId: null, derechoId: 'der-1' },
  { id: TR_AJENO, companiaId: 50, placa: 'XYZ999', soatId: 'soat-2', impuestoId: null, derechoId: null },
  { id: TR_HIJA, companiaId: 51, placa: 'HIJ111', soatId: null, impuestoId: null, derechoId: null },
  { id: TR_VACIO, companiaId: 42, placa: 'VAC000', soatId: null, impuestoId: null, derechoId: null },
];
const S_SOAT = uid(11); const S_DINERO = uid(12); const S_AJENO = uid(13); const S_DER = uid(14);
/** `L_FOTO` = documento de logística con la foto del PROPIETARIO (biométrico): nunca sale. */
const L_FOTO = uid(21); const L_ACTA = uid(22); const S_SIIGO = uid(23); const S_IMG = uid(24);
const F = (d: number) => new Date(Date.UTC(2026, 10, d, 12));
const PDF_SOAT = await pdfFirma([301]);
const PDF_DERECHO = await pdfFirma([401]);
const PDF_ACTA = await pdfFirma([601]);
const SOPORTES = [
  { id: S_SOAT, tipo: 'factura_soat', soatId: 'soat-1', derechoId: null, impuestoId: null, bytes: PDF_SOAT, d: 2 },
  { id: S_DINERO, tipo: 'comprobante_pago', soatId: 'soat-1', derechoId: null, impuestoId: null, bytes: PDF_SOAT, d: 3 },
  { id: S_AJENO, tipo: 'factura_soat', soatId: 'soat-2', derechoId: null, impuestoId: null, bytes: PDF_SOAT, d: 4 },
  { id: S_DER, tipo: 'derecho_tramite', soatId: null, derechoId: 'der-1', impuestoId: null, bytes: PDF_DERECHO, d: 5 },
  // La factura de venta del vehículo subida como imagen: el `Content-Type` sale de los bytes.
  { id: S_IMG, tipo: 'factura_venta', soatId: 'soat-1', derechoId: null, impuestoId: null, bytes: JPEG_1X1, d: 6 },
].map((s) => ({
  ...s, nombreArchivo: `Póliza "${s.id.slice(0, 4)}"/v1.pdf`, contentType: 'application/pdf', storageKey: `k/${s.id}`,
  tamanoBytes: s.bytes.length, subidoEn: F(s.d),
}));
const LOGISTICA = [{ tramiteId: TR_PROPIO, id: L_FOTO, tipo: 'licencia_transito', foto: `k/${L_FOTO}`, createdAt: F(6), actaId: L_ACTA, actaPdf: `k/${L_ACTA}`, actaEn: F(7) }];

function responder(q: ConsultaFalsa): unknown[] {
  const p = q.where.params;
  if (q.tabla === 'flito_tramites') {
    if (q.tipo === 'distinctOn') return [];
    return TRAMITES.filter((t) => p.includes(t.id)).map((t) => ({
      tramiteId: t.id, soatId: t.soatId, impuestoId: t.impuestoId, derechoId: t.derechoId, companiaId: t.companiaId,
    }));
  }
  if (q.tabla === 'flito_soportes') {
    const conTipo = (s: (typeof SOPORTES)[number]) => p.includes(s.tipo);
    if (q.campos.includes('ancla')) { // ZIP: `soportesDeLote` por `derecho_id`
      return SOPORTES.filter((s) => s.derechoId && p.includes(s.derechoId) && conTipo(s)).map((s) => ({ ...s, ancla: s.derechoId }));
    }
    return SOPORTES.filter((s) => [s.soatId, s.derechoId].some((a) => a && p.includes(a)));
  }
  if (q.tabla === 'flito_logistica_documentos') return LOGISTICA.filter((d) => p.includes(d.tramiteId));
  return [];
}

/** Lo que el `where` del módulo dice: compañías (números), ids (uuid) y el prefijo de placa (`XXX%`). */
function filtroDe(cond: SQL): (t: Tramite) => boolean {
  const { params } = renderizar(cond);
  const companias = params.filter((v): v is number => typeof v === 'number');
  const ids = params.filter((v) => typeof v === 'string' && /^[0-9a-f]{8}-/.test(v));
  const placa = params.find((v): v is string => typeof v === 'string' && v.endsWith('%'));
  return (t) => companias.includes(t.companiaId) && (ids.length === 0 || ids.includes(t.id))
    && (!placa || t.placa.startsWith(placa.slice(0, -1)));
}

const filasPii: Record<string, unknown>[] = [];
let piiFalla = false;
const condiciones: SQL[] = [];

beforeEach(() => {
  vi.restoreAllMocks();
  bd.reiniciar();
  bd.alResponder(responder);
  filasPii.length = 0; piiFalla = false; condiciones.length = 0; almacen.abiertos.length = 0; almacen.claves.length = 0;
  bd.alInsertar((tabla, v) => {
    if (tabla !== 'pii_access_log') return;
    if (piiFalla) throw new Error('pii caído');
    filasPii.push(v);
  });
  almacen.contenido.clear();
  for (const s of SOPORTES) almacen.contenido.set(s.storageKey, s.bytes);
  almacen.contenido.set(`k/${L_FOTO}`, JPEG_1X1);
  almacen.contenido.set(`k/${L_ACTA}`, PDF_ACTA);
  vi.spyOn(repoEnlaces, 'buscarPorHash').mockImplementation(async (hash) => {
    const e = ENLACES[hash];
    return e ? { enlaceId: `00000000-0000-4000-8000-${String(e.clienteId).padStart(12, '0')}`, ...e } : null;
  });
  jer.companiasDeConcesion.mockReset();
  jer.companiasDeConcesion.mockImplementation(async (id: number) => CONCESIONES[id] ?? { esCabeza: false, companias: [] });
  vi.spyOn(repoTramitesCliente, 'pagina').mockImplementation(async (cond, limite, desde) => {
    condiciones.push(cond);
    return TRAMITES.filter(filtroDe(cond)).slice(desde, desde + limite).map((t) => ({
      id: t.id, placa: t.placa, idFlit: `F-${t.placa}`, tipoTramite: 'TRASPASO', estado: 'EN_CURSO', creadoEn: F(1), companiaId: t.companiaId,
    }));
  });
  vi.spyOn(repoTramitesCliente, 'total').mockImplementation(async (cond) => TRAMITES.filter(filtroDe(cond)).length);
  vi.spyOn(repoTramitesCliente, 'existe').mockImplementation(async (cond) => TRAMITES.some(filtroDe(cond)));
  vi.spyOn(repoTramitesCliente, 'registrosZip').mockImplementation(async (cond) => TRAMITES.filter(filtroDe(cond)).map((t) => ({
    id: t.id, placa: t.placa, organismoAlias: null, organismoCodigo: null, creadoEn: F(1), soatId: t.soatId, impuestoId: t.impuestoId, derechoId: t.derechoId,
  })));
});

const listar = (body: object) => request(app).post(BASE).send(body);
const descargar = (body: object) => request(app).post(`${BASE}/soporte`).responseType('blob').send(body);
const zip = (body: object) => request(app).post(`${BASE}/soportes/zip`).responseType('blob').send(body);
const temporales = (): string[] => readdirSync(os.tmpdir()).filter((n) => n.startsWith('flito-zip-'));
const cuerpoJson = (r: request.Response) => JSON.parse(Buffer.isBuffer(r.body) ? r.body.toString('utf8') : JSON.stringify(r.body));

describe('POST /tramites — alcance de la concesión (D9)', () => {
  it('el cliente solo ve sus trámites, sin `compania`, con sus soportes públicos y sin storageKey ni URL', async () => {
    const r = await listar({ token: T_SOLO, pagina: 1, tamano: 25 });
    expect(r.status).toBe(200);
    expect(r.body.filas.map((f: { id: string }) => f.id).sort()).toEqual([TR_PROPIO, TR_VACIO].sort());
    expect(r.body.total).toBe(2);
    const propio = r.body.filas.find((f: { id: string }) => f.id === TR_PROPIO);
    expect(propio.compania).toBeNull();
    expect(propio.soportes.map((s: { id: string }) => s.id).sort()).toEqual([L_ACTA, S_DER, S_IMG, S_SOAT].sort());
    expect(r.body.filas.find((f: { id: string }) => f.id === TR_VACIO).soportes).toEqual([]);
    const json = JSON.stringify(r.body);
    expect(json).not.toContain('storageKey');
    expect(json).not.toContain('k/');
    expect(json).not.toContain('/api/files');
    expect(json).not.toContain(S_DINERO);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['x-robots-tag']).toBe('noindex, nofollow');
    const { sql, params } = renderizar(condiciones[0]);
    expect(params.filter((v) => typeof v === 'number')).toEqual([42]);
    expect(sql).toContain('COALESCE');
  });

  it('la cabeza ve los de sus hijas con el nombre de la compañía; la hija sola no ve la cabeza', async () => {
    const cabeza = await listar({ token: T_CABEZA, pagina: 1, tamano: 25 });
    expect(cabeza.body.filas.map((f: { compania: string }) => f.compania).sort()).toEqual(['Cabeza', 'Hija Uno']);
    expect(renderizar(condiciones[0]).params.filter((v) => typeof v === 'number')).toEqual([50, 51, 52]);
    const hija = await listar({ token: T_HIJA, pagina: 1, tamano: 25 });
    expect(hija.body.filas.map((f: { id: string }) => f.id)).toEqual([TR_HIJA]);
    expect(hija.body.filas[0].compania).toBeNull();
  });

  it('periodo por creación (mismo predicado del motor), paginación y placa por prefijo', async () => {
    const r = await listar({ token: T_SOLO, desde: '2026-11-01', hasta: '2026-11-30', placa: ' abc ', pagina: 2, tamano: 25 });
    expect(r.status).toBe(200);
    expect(r.body.rango).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    expect(r.body).toMatchObject({ pagina: 2, tamano: 25, total: 1, filas: [] });
    expect(repoTramitesCliente.pagina).toHaveBeenCalledWith(expect.anything(), 25, 25);
    const { sql, params } = renderizar(condiciones[0]);
    expect(params).toEqual(expect.arrayContaining(['2026-11-01', '2026-11-30', 'ABC%']));
    expect(sql).toContain('upper(');
    expect(sql).toContain('AT TIME ZONE');
  });

  it('`.strict()`, tamaño fuera de 25/50/100 y rango > 24 meses → 400', async () => {
    expect((await listar({ token: T_SOLO, pagina: 1, tamano: 25, companiaIds: [50] })).status).toBe(400);
    expect((await listar({ token: T_SOLO, pagina: 1, tamano: 30 })).status).toBe(400);
    expect((await listar({ token: T_SOLO, pagina: 0, tamano: 25 })).status).toBe(400);
    expect((await listar({ token: T_SOLO, pagina: 1, tamano: 25, placa: 'A%' })).status).toBe(400);
    const r = await listar({ token: T_SOLO, desde: '2023-01-01', hasta: '2026-11-30', pagina: 1, tamano: 25 });
    expect(r.status).toBe(400);
    expect(r.body.motivo).toBe('RANGO_EXCEDIDO');
  });

  it('PII: una fila por página (cliente, `user_id` NULL, conteo en motivo, sin token ni placa); si falla → 503 sin filas', async () => {
    await listar({ token: T_SOLO, placa: 'ABC', pagina: 1, tamano: 25 });
    expect(filasPii).toHaveLength(1);
    expect(filasPii[0]).toMatchObject({
      userId: null, resourceTipo: 'flito_tramite', resourceId: 42, accion: 'read', camposAccedidos: ['placa'],
      motivo: 'Enlace público torre cliente · mis_tramites · filas=1/1 · filtro=placa',
    });
    expect(JSON.stringify(filasPii[0])).not.toContain(T_SOLO);
    expect(JSON.stringify(filasPii[0])).not.toContain('ABC');
    piiFalla = true;
    const r = await listar({ token: T_SOLO, pagina: 1, tamano: 25 });
    expect(r.status).toBe(503);
    expect(r.body.filas).toBeUndefined();
  });
});

describe('los 3 endpoints — 404 idéntico, sin oráculo', () => {
  const cuerpos = (t: unknown) => [
    () => listar({ token: t, pagina: 1, tamano: 25 }),
    () => descargar({ token: t, tramiteId: TR_PROPIO, soporteId: S_SOAT }),
    () => zip({ token: t, tramiteIds: [TR_PROPIO], tipos: ['factura_soat'] }),
  ];
  it('mal formado, desconocido, torre inactiva y cliente desactivado', async () => {
    for (const t of ['corto', T_DESCONOCIDO, T_INACTIVO, T_DESACTIVADO]) {
      for (const pedir of cuerpos(t)) {
        const r = await pedir();
        expect(r.status).toBe(404);
        expect(cuerpoJson(r)).toEqual({ error: MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE });
      }
    }
    expect(filasPii).toHaveLength(0);
  });
});

describe('POST /tramites/soporte — descarga individual (D11)', () => {
  it('un soporte público propio → 200 con los bytes, tipo por bytes, `nosniff`, `no-store` y nombre saneado', async () => {
    const r = await descargar({ token: T_SOLO, tramiteId: TR_PROPIO, soporteId: S_SOAT });
    expect(r.status).toBe(200);
    expect(Buffer.compare(r.body as Buffer, PDF_SOAT)).toBe(0);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('no-store');
    const cd = r.headers['content-disposition'] as string;
    expect(cd).toMatch(/^attachment; filename="[A-Za-z0-9._ -]+"; filename\*=UTF-8''/);
    expect(cd).not.toMatch(/[/\\]|"[^;]*"[^;]*"/);
    expect(filasPii[0]).toMatchObject({
      userId: null, resourceId: 42, accion: 'export',
      motivo: `Enlace público torre cliente · mis_tramites · soporte=${S_SOAT} · origen=soat · tipo=factura_soat`,
    });
    expect(JSON.stringify(filasPii[0])).not.toContain('ABC123');
  });

  it('una imagen sale como `image/jpeg` (por bytes, no por el nombre)', async () => {
    const r = await descargar({ token: T_SOLO, tramiteId: TR_PROPIO, soporteId: S_IMG });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('image/jpeg');
  });

  it('el acta de entrega al cliente sale como PDF', async () => {
    const r = await descargar({ token: T_SOLO, tramiteId: TR_PROPIO, soporteId: L_ACTA });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
  });

  it('ajeno, de otro trámite, de dinero o inexistente → el MISMO 404 de enlace, sin abrir nada', async () => {
    const casos = [
      { tramiteId: TR_AJENO, soporteId: S_AJENO }, // trámite de otro cliente
      { tramiteId: TR_PROPIO, soporteId: S_AJENO }, // soporte de otro trámite
      { tramiteId: TR_PROPIO, soporteId: S_DINERO }, // comprobante_pago con soat_id
      { tramiteId: TR_PROPIO, soporteId: S_SIIGO }, // factura electrónica: ni se lee
      { tramiteId: TR_PROPIO, soporteId: L_FOTO }, // foto del propietario (biométrico): ni se lee
    ];
    for (const c of casos) {
      const r = await descargar({ token: T_SOLO, ...c });
      expect(r.status).toBe(404);
      expect(cuerpoJson(r)).toEqual({ error: MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE });
    }
    expect(almacen.abiertos).toHaveLength(0);
    expect(filasPii).toHaveLength(0);
  });

  it('ids que no son uuid → 400', async () => {
    expect((await descargar({ token: T_SOLO, tramiteId: 'x', soporteId: S_SOAT })).status).toBe(400);
  });

  it('PII falla → 503 sin bytes y con el stream destruido', async () => {
    piiFalla = true;
    const r = await descargar({ token: T_SOLO, tramiteId: TR_PROPIO, soporteId: S_SOAT });
    expect(r.status).toBe(503);
    expect(r.headers['content-type']).toMatch(/json/);
    expect(almacen.abiertos).toHaveLength(1);
    expect(almacen.abiertos[0]!.destroyed).toBe(true);
  });
});

describe('POST /tramites/soportes/zip — ZIP público (D12)', () => {
  it('derecho + logística → un PDF por trámite con el recibo, la foto (A4) y el acta; PII con conteo', async () => {
    const r = await zip({ token: T_SOLO, tramiteIds: [TR_PROPIO], tipos: ['derecho_transito', 'logistica_entrega'] });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/zip');
    const z = await JSZip.loadAsync(r.body as Buffer);
    expect(Object.keys(z.files)).toEqual(['ABC123.pdf']);
    expect(await anchosDe(await z.file('ABC123.pdf')!.async('uint8array'))).toEqual([401, 601]);
    expect(almacen.claves).not.toContain(`k/${L_FOTO}`);
    expect(filasPii[0]).toMatchObject({
      userId: null, resourceId: 42, accion: 'export',
      motivo: 'Enlace público torre cliente · mis_tramites · zip · tipos=derecho_transito,logistica_entrega · registros=1 · pdfs=1',
    });
  });

  it('ids ajenos (descartados en silencio) y selección sin soportes → 409 con `codigo`', async () => {
    const ajenos = await zip({ token: T_SOLO, tramiteIds: [TR_AJENO], tipos: ['factura_soat'] });
    expect(ajenos.status).toBe(409);
    expect(cuerpoJson(ajenos).codigo).toBe('zip_sin_soportes');
    const vacio = await zip({ token: T_SOLO, tramiteIds: [TR_VACIO], tipos: ['derecho_transito'] });
    expect(vacio.status).toBe(409);
    expect(cuerpoJson(vacio)).toEqual(cuerpoJson(ajenos));
  });

  it('más de `ZIP_SOPORTES_MAX_REGISTROS` → error con `codigo` antes de tocar la base; `factura_venta` → 400', async () => {
    const ids = Array.from({ length: ZIP_SOPORTES_MAX_REGISTROS + 1 }, (_, i) => uid(100 + i));
    const r = await zip({ token: T_SOLO, tramiteIds: ids, tipos: ['factura_soat'] });
    expect(r.status).toBe(400);
    expect(cuerpoJson(r).codigo).toBe('zip_demasiados_registros');
    expect(repoTramitesCliente.registrosZip).not.toHaveBeenCalled();
    expect((await zip({ token: T_SOLO, tramiteIds: [TR_PROPIO], tipos: ['factura_venta'] })).status).toBe(400);
    expect((await zip({ token: T_SOLO, tramiteIds: [TR_PROPIO], tipos: [] })).status).toBe(400);
  });

  it('PII falla → 503 sin ZIP y con el temporal limpio', async () => {
    const antes = temporales().length;
    piiFalla = true;
    const r = await zip({ token: T_SOLO, tramiteIds: [TR_PROPIO], tipos: ['derecho_transito'] });
    expect(r.status).toBe(503);
    expect(r.headers['content-type']).toMatch(/json/);
    expect(temporales().length).toBe(antes);
  });
});

describe('foto del propietario (biométrico, decisión de David 2026-12-11): fuera del enlace público', () => {
  it('no se lista, su id da el 404 de enlace en `/soporte` y no entra en el ZIP; storage nunca la abre', async () => {
    const lista = await listar({ token: T_SOLO, pagina: 1, tamano: 25 });
    expect(JSON.stringify(lista.body)).not.toContain(L_FOTO);
    expect(JSON.stringify(lista.body)).not.toContain('licencia_transito');

    const descarga = await descargar({ token: T_SOLO, tramiteId: TR_PROPIO, soporteId: L_FOTO });
    expect(descarga.status).toBe(404);
    expect(cuerpoJson(descarga)).toEqual({ error: MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE });

    const z = await zip({ token: T_SOLO, tramiteIds: [TR_PROPIO], tipos: ['logistica_entrega'] });
    expect(z.status).toBe(200);
    expect(await anchosDe(await (await JSZip.loadAsync(z.body as Buffer)).file('ABC123.pdf')!.async('uint8array'))).toEqual([601]);

    expect(almacen.claves).not.toContain(`k/${L_FOTO}`);
    const log = bd.consultas.filter((q) => q.tabla === 'flito_logistica_documentos');
    expect(log.length).toBeGreaterThan(0);
    for (const q of log) expect(q.campos.some((c) => /foto/i.test(c))).toBe(false);
  });
});
