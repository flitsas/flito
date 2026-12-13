// Épica #14821 (ADR-0054 enmienda): «Concesión» en los listados (SOAT, Impuestos, Trámites, Costos).
// Pruebas puras: el predicado, la columna del catálogo, el Excel y el pliegue del consolidado. La ruta 400 y las
// facetas por alcance necesitan BD o HTTP y se cubren en los tests de rutas del módulo y en el E2E.
import { describe, expect, it, vi } from 'vitest';
import type { SoatCtx } from '../../src/modules/flito-soat/flito-soat.service.js';
import { condicionesCola } from '../../src/modules/flito-soat/flito-soat.service.js';
import { construirCondiciones } from '../../src/modules/flito-tramites/flito-tramites.service.js';
import { condiciones } from '../../src/modules/finanzas/finanzas.service.js';
import {
  COLUMNAS_EXPORT_CONSOLIDADO, COLUMNAS_EXPORT_DETALLE,
} from '../../src/modules/finanzas/finanzas.export-excel.js';
import { plegarConsolidado, type GrupoConsolidado } from '../../src/modules/finanzas/finanzas.consolidado.js';
import { TABLAS_VISTAS } from '../../src/modules/flito-vistas-columnas/flito-vistas-columnas.catalogo.js';
import { FiltroConcesionInvalidoError, parseFiltroConcesion } from '../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js';

// `finanzas.service` llega a `cola-flito-excel` → `rateLimiter` → `shared/redis.js`: sin este mock, ioredis intenta
// conectar en CI y deja «Unhandled Rejection MaxRetriesPerRequestError» que tumba el shard (mismo arreglo que e2d3c424).
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));

// Contexto de cola con alcance «compañía» por enlace: el nombre del rol no decide nada (se decide por el alcance).
const ctxCompania = {
  userId: 1, username: 'externo', role: 'Auditoría externa', proyeccionCliente: true,
  alcance: 'compania', proveedorSoatId: null, companiaId: 7,
} as unknown as SoatCtx;
const ctxTodo = {
  userId: 1, username: 'admin', role: 'admin', proyeccionCliente: false,
  alcance: 'todo', proveedorSoatId: null, companiaId: null,
} as unknown as SoatCtx;

describe('Épica #14821 — parseFiltroConcesion', () => {
  it('acepta ids de cabeza y «sin concesión»', () => {
    expect(parseFiltroConcesion({ concesiones: [3, 9], sinConcesion: true })).toEqual({ concesiones: [3, 9], sinConcesion: true });
  });

  it('rechaza un id que no es entero positivo con 400', () => {
    expect(() => parseFiltroConcesion({ concesiones: [0] })).toThrow(FiltroConcesionInvalidoError);
    expect(() => parseFiltroConcesion({ concesiones: [Number.NaN] })).toThrow(FiltroConcesionInvalidoError);
  });
});

describe('Épica #14821 — predicado «Concesión» en SOAT (solo acota)', () => {
  it('añade una condición cuando hay concesiones, y ninguna sin filtro', () => {
    const base = condicionesCola(ctxTodo, {});
    const conFiltro = condicionesCola(ctxTodo, { concesiones: [3] });
    expect(base).not.toBeNull();
    expect(conFiltro!.length).toBe(base!.length + 1);
  });

  it('con alcance compañía sigue siendo un AND: añade condición, nunca quita la frontera', () => {
    const base = condicionesCola(ctxCompania, {});
    const conFiltro = condicionesCola(ctxCompania, { concesiones: [3], sinConcesion: true });
    expect(base).not.toBeNull();
    expect(conFiltro!.length).toBe(base!.length + 1);
  });
});

describe('Épica #14821 — predicado «Concesión» en Trámites y Costos', () => {
  it('Trámites: concesiones y sinConcesion se añaden como una condición', () => {
    const base = construirCondiciones({});
    expect(construirCondiciones({ concesiones: [3, 9] }).length).toBe(base.length + 1);
    expect(construirCondiciones({ sinConcesion: true }).length).toBe(base.length + 1);
    expect(construirCondiciones({ concesiones: [3], sinConcesion: true }).length).toBe(base.length + 1);
  });

  it('Costos: el filtro se añade a las condiciones del reporte; sin filtro no cambia', () => {
    const base = condiciones({});
    expect(condiciones({ concesiones: [3] }).length).toBe(base.length + 1);
    expect(condiciones({}).length).toBe(base.length);
  });
});

describe('Épica #14821 — columna «Concesión» en el Excel de costos', () => {
  it('detalle: 40 columnas, «Concesión» justo después de «cliente»', () => {
    expect(COLUMNAS_EXPORT_DETALLE).toHaveLength(40);
    const i = COLUMNAS_EXPORT_DETALLE.findIndex((c) => c.key === 'cliente');
    expect(COLUMNAS_EXPORT_DETALLE[i + 1]).toMatchObject({ header: 'Concesión', key: 'concesion' });
  });

  it('consolidado: «Concesión» justo después de «Cliente»', () => {
    const i = COLUMNAS_EXPORT_CONSOLIDADO.findIndex((c) => c.key === 'cliente');
    expect(COLUMNAS_EXPORT_CONSOLIDADO[i + 1]).toMatchObject({ header: 'Concesión', key: 'concesion' });
  });
});

describe('Épica #14821 — consolidado: la concesión es informativa, los totales no cambian', () => {
  const grupo: GrupoConsolidado = {
    companiaId: 7, companiaNit: '900111222', periodo: '2026-10',
    tramites: 2, soat: 100, impuesto: 50, derechoTramite: 0, tramiteDigital: 0, logistica: 0, gmf: 0,
    serviciosAdicionales: 0, total: 150, totalReintegro: 0, totalServicio: 0, filasIncompletas: 0,
    costoProveedorSoat: 0, costoProveedorLogistica: 0, costoProveedorTotal: 0, tramitesCostoSinConfigurar: 0,
  };

  it('pone la concesión de la compañía en la fila del cliente', () => {
    const { items } = plegarConsolidado([grupo], [], new Map([[7, 'Concesión Norte']]));
    expect(items[0].concesion).toBe('Concesión Norte');
  });

  it('sin concesión la fila va en null y los totales son idénticos', () => {
    const sin = plegarConsolidado([grupo], []);
    const con = plegarConsolidado([grupo], [], new Map([[7, 'Concesión Norte']]));
    expect(sin.items[0].concesion).toBeNull();
    expect(con.totales).toEqual(sin.totales);
    expect(con.items[0].total).toBe(sin.items[0].total);
  });
});

describe('Épica #14821 — catálogo de vistas: SOAT, Impuestos y Trámites con «Concesión»', () => {
  it('cada tabla de vistas expone la columna «Concesión» como no fija y no PII', () => {
    for (const id of ['flito-soat', 'flito-impuestos', 'flito-tramites'] as const) {
      const col = TABLAS_VISTAS[id].columnas.find((c) => c.clave === 'concesion');
      expect(col, id).toMatchObject({ etiqueta: 'Concesión', fija: false, pii: false });
      expect(TABLAS_VISTAS[id].columnasSistema).toContain('concesion');
    }
  });
});
