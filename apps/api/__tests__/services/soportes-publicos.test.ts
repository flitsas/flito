// Épica #14682 (ADR-0058 D10, diseño §13.5) — soportes PÚBLICOS de «Mis trámites» (`shared/soportes/soportes-publicos.ts`).
// Cubre: lista blanca origen × tipo; CENTINELA (todo origen de `soportes-consulta.ts` está clasificado como público o
// no público con motivo); PARIDAD con `soportesDeTramite(id, { conHermanos: true })` filtrado por la lista blanca (SOAT
// compartido, impuesto propio y compartido, derecho, logística, y lo de dinero que NO sale); y LOTE (número fijo de
// consultas para N trámites). La BD es falsa (`consulta-falsa.ts`): responde por lo que dice cada consulta renderizada.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ORIGENES_SOPORTE_TORRE_CLIENTE, SOPORTES_POR_TIPO_ZIP_TORRE_CLIENTE, TIPOS_ZIP_TORRE_CLIENTE,
  tipoZipDeSoporteTorreCliente,
} from '@operaciones/shared-types';
import { crearBdFalsa, type ConsultaFalsa } from '../helpers/consulta-falsa.js';

const bd = crearBdFalsa();
vi.mock('../../src/db/client.js', () => ({
  db: bd.db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/services/storage.js', async (orig) => {
  const real = await orig<typeof import('../../src/services/storage.js')>();
  return { ...real, firmarDescargaEntidad: (k: string) => `/api/files?key=${k}` };
});

const {
  ORIGENES_SOPORTE_NO_PUBLICOS, SOPORTES_PUBLICOS_TORRE_CLIENTE, TIPO_SOPORTE_DERECHO_TRAMITE, esSoportePublico,
  soportesPublicosDeTramites,
} = await import('../../src/shared/soportes/soportes-publicos.js');
const { soportesDeTramite } = await import('../../src/shared/soportes/soportes-consulta.js');
const { TIPO_SOPORTE_DERECHO } = await import('../../src/modules/flito-derechos/flito-derechos.service.js');

// ── Fixture: un trámite con todo ─────────────────────────────────────────────────────────────────
const T1 = 't1'; const T0 = 't0-origen-soat'; const T2 = 't2-dueno-impuesto'; const T3 = 't3';
const S1 = 'soat-1'; const I1 = 'imp-1'; const I2 = 'imp-2-compartido'; const D1 = 'der-1'; const FAC = 'fac-siigo-1';
const F = (d: number) => new Date(Date.UTC(2026, 10, d, 12));

interface Tramite { tramiteId: string; soatId: string | null; impuestoId: string | null; derechoId: string | null; companiaId: number | null }
const TRAMITES: Record<string, Tramite> = {
  [T1]: { tramiteId: T1, soatId: S1, impuestoId: I1, derechoId: D1, companiaId: 42 },
  [T3]: { tramiteId: T3, soatId: null, impuestoId: null, derechoId: null, companiaId: 42 },
  t4: { tramiteId: 't4', soatId: S1, impuestoId: null, derechoId: null, companiaId: 42 },
};
/** Origen del SOAT: otro trámite de la MISMA compañía → los soportes del SOAT salen como heredados. */
const ORIGEN_SOAT = { soatId: S1, id: T0, idFlit: 'F-0', companiaId: 42 };

const sop = (id: string, tipo: string, ancla: Partial<Record<'soatId' | 'impuestoId' | 'derechoId' | 'siigoFacturaId', string>>, d = 1) => ({
  id, tipo, nombreArchivo: `${id}.pdf`, storageKey: `k/${id}`, subidoEn: F(d),
  soatId: null, impuestoId: null, derechoId: null, siigoFacturaId: null, ...ancla,
});
const SOPORTES = [
  sop('sp1', 'factura_soat', { soatId: S1 }, 2),
  sop('sp2', 'comprobante_pago', { soatId: S1 }, 3), // dinero colgado de soat_id (HU #12629): NO sale
  sop('sp3', 'factura_venta', { soatId: S1 }, 4), // la del vehículo: SÍ sale
  sop('sp4', 'recibo_impuesto', { impuestoId: I1 }, 5),
  sop('sp5', 'recibo_caja_impuesto', { impuestoId: I1 }, 6),
  sop('sp6', 'recibo_impuesto_sin_marca_agua', { impuestoId: I2 }, 7), // heredado del hermano T2
  sop('sp7', 'derecho_tramite', { derechoId: D1 }, 8),
  sop('sp8', 'comprobante_pago', { derechoId: D1 }, 9), // dinero colgado de derecho_id: NO sale
  sop('sp9', 'factura_electronica_pdf', { siigoFacturaId: FAC }, 10), // Siigo: NO sale
];
const COMPROBANTE_APLICADO = sop('sp10', 'comprobante_pago', {}, 11); // origen `comprobante`: NO sale
const LOGISTICA = [
  { tramiteId: T1, id: 'L1', tipo: 'licencia_transito', foto: 'k/L1', createdAt: F(12), actaPdf: 'k/A1', actaEn: F(13), actaId: 'A1' },
  { tramiteId: T1, id: 'L2', tipo: 'placas', foto: 'k/L2', createdAt: F(12), actaPdf: 'k/A1', actaEn: F(13), actaId: 'A1' },
];
const COMPARTIDOS = [
  { tramite_b_id: T1, impuesto_id: I2, tramite_id: T2, id_flit: 'F-2' },
  { tramite_b_id: T1, impuesto_id: I1, tramite_id: 't-x', id_flit: 'F-X' }, // el propio: no se repite
];

const ANCLA_RE = /"flito_soportes"\."(soat_id|impuesto_id|derecho_id|siigo_factura_id)" = \$(\d+)/;
const CAMPO_ANCLA: Record<string, keyof (typeof SOPORTES)[number]> = {
  soat_id: 'soatId', impuesto_id: 'impuestoId', derecho_id: 'derechoId', siigo_factura_id: 'siigoFacturaId',
};

function responder(q: ConsultaFalsa): unknown[] {
  const p = q.where.params;
  switch (q.tabla) {
    case 'flito_tramites':
      if (q.tipo === 'distinctOn' || q.ordenada) return p.includes(S1) ? [ORIGEN_SOAT] : [];
      return Object.values(TRAMITES).filter((t) => p.includes(t.tramiteId));
    case 'flito_logistica_documentos':
      return LOGISTICA.filter((d) => p.includes(d.tramiteId));
    case 'siigo_factura_tramites':
      return p.includes(T1) ? [{ facturaId: FAC }] : [];
    case 'flito_comprobantes':
      return p.includes(T1) ? [COMPROBANTE_APLICADO] : [];
    case 'flito_soportes': {
      // Lectura pública (pide las anclas): se devuelve por ancla SIN recortar el tipo, para probar el filtro en memoria.
      if (q.campos.includes('soatId')) {
        return SOPORTES.filter((s) => [s.soatId, s.impuestoId, s.derechoId].some((a) => a !== null && p.includes(a)));
      }
      const m = ANCLA_RE.exec(q.where.sql);
      if (!m) return [];
      const valor = p[Number(m[2]) - 1];
      return SOPORTES.filter((s) => s[CAMPO_ANCLA[m[1]!]!] === valor);
    }
    default:
      return [];
  }
}

beforeEach(() => {
  bd.reiniciar();
  bd.alResponder(responder);
  bd.alEjecutar((s) => COMPARTIDOS.filter((c) => s.params.includes(c.tramite_b_id)));
});

describe('D10 — lista blanca origen × tipo', () => {
  it('admite lo del vehículo y rechaza lo de dinero aunque cuelgue de un ancla pública', () => {
    expect(esSoportePublico('soat', 'factura_soat')).toBe(true);
    expect(esSoportePublico('soat', 'factura_venta')).toBe(true);
    expect(esSoportePublico('impuesto', 'recibo_impuesto')).toBe(true);
    expect(esSoportePublico('impuesto', 'recibo_impuesto_sin_marca_agua')).toBe(true);
    expect(esSoportePublico('impuesto', 'recibo_caja_impuesto')).toBe(true);
    expect(esSoportePublico('derecho', 'derecho_tramite')).toBe(true);
    expect(esSoportePublico('logistica', 'acta_entrega')).toBe(true);
    // La foto del propietario (documento de logística con foto) NO sale: biométrico, decisión de David.
    expect(esSoportePublico('logistica', 'licencia_transito')).toBe(false);
    expect(esSoportePublico('logistica', 'placas')).toBe(false);
    expect(esSoportePublico('soat', 'comprobante_pago')).toBe(false);
    expect(esSoportePublico('derecho', 'comprobante_pago')).toBe(false);
    expect(esSoportePublico('soat', 'comprobante_pse')).toBe(false);
    expect(esSoportePublico('soat', 'documento_adicional_soat')).toBe(false);
    expect(esSoportePublico('factura_electronica', 'factura_electronica_pdf')).toBe(false);
    expect(esSoportePublico('comprobante', 'documento_tramite')).toBe(false);
    expect(esSoportePublico('conciliacion', 'comprobante_pse')).toBe(false);
    expect(esSoportePublico('origen_inventado', 'factura_soat')).toBe(false);
  });

  it('la lista cubre exactamente los orígenes públicos del contrato, y el tipo del derecho es el del módulo', () => {
    expect(Object.keys(SOPORTES_PUBLICOS_TORRE_CLIENTE).sort()).toEqual([...ORIGENES_SOPORTE_TORRE_CLIENTE].sort());
    expect(TIPO_SOPORTE_DERECHO_TRAMITE).toBe(TIPO_SOPORTE_DERECHO);
    for (const motivo of Object.values(ORIGENES_SOPORTE_NO_PUBLICOS)) expect(motivo.length).toBeGreaterThan(20);
  });
});

describe('RN-TC-T12 — mapa tipo-ZIP ↔ lista blanca D10 (los dos sentidos)', () => {
  const pares = Object.entries(SOPORTES_PUBLICOS_TORRE_CLIENTE).flatMap(([origen, tipos]) => tipos.map((tipo) => [origen, tipo] as const));

  it('todo (origen, tipo) público tiene un tipo de ZIP (si no, el soporte se vería en la lista y no entraría al ZIP)', () => {
    for (const [origen, tipo] of pares) {
      expect(tipoZipDeSoporteTorreCliente(origen, tipo), `${origen}/${tipo}`).not.toBeNull();
    }
  });

  it('todo par del mapa de ZIP es público y devuelve su mismo tipo de ZIP (ida y vuelta)', () => {
    for (const tipoZip of TIPOS_ZIP_TORRE_CLIENTE) {
      const destinos = SOPORTES_POR_TIPO_ZIP_TORRE_CLIENTE[tipoZip];
      expect(destinos.length, tipoZip).toBeGreaterThan(0);
      for (const { origen, tipo } of destinos) {
        expect(esSoportePublico(origen, tipo), `${origen}/${tipo}`).toBe(true);
        expect(tipoZipDeSoporteTorreCliente(origen, tipo)).toBe(tipoZip);
      }
    }
  });

  it('los pares del mapa son exactamente los de la lista blanca, sin repetidos', () => {
    const delMapa = TIPOS_ZIP_TORRE_CLIENTE.flatMap((t) => SOPORTES_POR_TIPO_ZIP_TORRE_CLIENTE[t].map((d) => `${d.origen}/${d.tipo}`));
    expect(new Set(delMapa).size).toBe(delMapa.length);
    expect([...delMapa].sort()).toEqual(pares.map(([o, t]) => `${o}/${t}`).sort());
  });

  it('lo que no es público no tiene tipo de ZIP', () => {
    expect(tipoZipDeSoporteTorreCliente('logistica', 'licencia_transito')).toBeNull();
    expect(tipoZipDeSoporteTorreCliente('factura_electronica', 'factura_electronica_pdf')).toBeNull();
  });
});

describe('D10 — centinela: todo origen de Gestión está clasificado', () => {
  it('cada `origen` literal de `soportes-consulta.ts` es público o no público con motivo', () => {
    const fuente = readFileSync(fileURLToPath(new URL('../../src/shared/soportes/soportes-consulta.ts', import.meta.url)), 'utf8');
    const literales = new Set<string>([
      ...[...fuente.matchAll(/origen: '([a-z_]+)'/g)].map((m) => m[1]!),
      // `porRegistro(columna, id, '<origen>', …)`: el origen va posicional.
      ...[...fuente.matchAll(/porRegistro\([^;]*?, '([a-z_]+)'/g)].map((m) => m[1]!),
    ]);
    // Si el regex deja de ver los conocidos, la centinela no vale nada: se exige el conjunto de hoy.
    expect([...literales].sort()).toEqual(
      expect.arrayContaining(['comprobante', 'conciliacion', 'derecho', 'factura_electronica', 'impuesto', 'logistica', 'soat']),
    );
    const clasificados = new Set<string>([...ORIGENES_SOPORTE_TORRE_CLIENTE, ...Object.keys(ORIGENES_SOPORTE_NO_PUBLICOS)]);
    const sinDecidir = [...literales].filter((o) => !clasificados.has(o));
    expect(sinDecidir, 'origen nuevo en Gestión: decidir en soportes-publicos.ts si es público o no').toEqual([]);
  });
});

describe('D10 — paridad con Gestión (`soportesDeTramite` con hermanos)', () => {
  it('los ids públicos son los de Gestión filtrados por la lista blanca, con el mismo heredado', async () => {
    const gestion = await soportesDeTramite(T1, { conHermanos: true });
    const esperados = gestion!.filter((s) => esSoportePublico(s.origen, s.tipo));
    const publicos = (await soportesPublicosDeTramites([T1])).get(T1)!;

    expect(publicos.map((s) => s.id).sort()).toEqual(esperados.map((s) => s.id).sort());
    expect(publicos.map((s) => s.id).sort()).toEqual(['A1', 'sp1', 'sp3', 'sp4', 'sp5', 'sp6', 'sp7']);
    // Lo de dinero y la foto del propietario existen en Gestión y NO salen.
    expect(gestion!.map((s) => s.id)).toEqual(expect.arrayContaining(['sp2', 'sp8', 'sp9', 'sp10', 'L1', 'L2']));
    for (const p of publicos) {
      const g = esperados.find((s) => s.id === p.id)!;
      expect(p.origen).toBe(g.origen);
      expect(p.tipo).toBe(g.tipo);
      expect(p.heredadoDeIdFlit).toBe(g.heredadoDe?.idFlit ?? null);
    }
    expect(publicos.find((s) => s.id === 'sp1')!.heredadoDeIdFlit).toBe('F-0');
    expect(publicos.find((s) => s.id === 'sp6')!.heredadoDeIdFlit).toBe('F-2');
    expect(publicos.find((s) => s.id === 'sp4')!.heredadoDeIdFlit).toBeNull();
    // Del más reciente al más antiguo, y el `storageKey` solo en el tipo interno.
    expect(publicos.map((s) => s.subidoEn)).toEqual([...publicos.map((s) => s.subidoEn)].sort().reverse());
  });

  it('no consulta Siigo, comprobantes aplicados ni conciliación; el tipo va en lista blanca DENTRO del where', async () => {
    await soportesPublicosDeTramites([T1]);
    const tablas = bd.consultas.map((q) => q.tabla);
    expect(tablas).not.toContain('siigo_factura_tramites');
    expect(tablas).not.toContain('flito_comprobantes');
    expect(tablas).not.toContain('flito_conciliacion_lineas');
    const q = bd.consultas.find((c) => c.tabla === 'flito_soportes')!;
    expect(q.where.params).toEqual(expect.arrayContaining(['factura_soat', 'recibo_impuesto', 'derecho_tramite', 'documento_adicional_soat']));
    expect(q.where.params).not.toContain('comprobante_pago');
    expect(q.where.sql).toContain('"descartado" = false');
    expect(q.where.sql).toContain('"retirado_en" IS NULL');
    // El acta de organismo no se lee (el join exige `punto = 'cliente'`) y la foto del propietario ni se proyecta.
    const log = bd.consultas.find((c) => c.tabla === 'flito_logistica_documentos')!;
    expect(log.joins[0]!.on.params).toContain('cliente');
    expect(log.campos).not.toContain('foto');
    expect(log.campos.some((c) => /foto/i.test(c))).toBe(false);
  });

  it('un trámite sin anclas da lista vacía; un id inexistente no aparece', async () => {
    const m = await soportesPublicosDeTramites([T3, 'no-existe']);
    expect(m.get(T3)).toEqual([]);
    expect(m.has('no-existe')).toBe(false);
  });
});

describe('§13.3 — lote: número fijo de consultas', () => {
  it('1 trámite y 3 trámites emiten las mismas consultas (sin N+1)', async () => {
    await soportesPublicosDeTramites([T1]);
    const uno = bd.consultas.length;
    bd.consultas.length = 0;
    await soportesPublicosDeTramites([T1, T3, 't4']);
    expect(bd.consultas.length).toBe(uno);
    expect(uno).toBeLessThanOrEqual(5);
  });

  it('sin ids no consulta nada', async () => {
    expect((await soportesPublicosDeTramites([])).size).toBe(0);
    expect(bd.consultas).toHaveLength(0);
  });
});
