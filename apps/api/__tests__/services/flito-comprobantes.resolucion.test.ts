// Bug #15217 — qué le falta a cada pendiente (`resolucion`) y el conteo de la cola. Las consultas reales, en
// `__tests__/db/flito-comprobantes.resolucion-sql.test.ts`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { FaltaComprobante, type AdmisionConcepto, type CandidatoTramiteDto } from '@operaciones/shared-types';
import { createKeyedDb } from '../helpers/keyed-db.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn(), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn() }));

const { env } = await import('../../src/config/env.js');
const { flitoComprobantes, flitoTramites } = await import('../../src/db/schema.js');
const { detalle, listar } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');
const { faltaDe } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.resolucion.js');
const { lecturaSeguraDe } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.motivo.js');
const T_COMP = getTableName(flitoComprobantes);
const T_TRAM = getTableName(flitoTramites);

const PLACA = 'QZX481';
const campo = (valor: string | null, confianza = 0.95) => ({ valor, confianza, confiable: valor !== null && confianza >= 0.85 });
const extraccion = (over: Record<string, unknown> = {}) => ({
  tipoDocumento: campo('recibo_derecho'), esComprobantePago: campo('true'), concepto: campo('derecho'), placa: campo(PLACA), valorTotal: campo('90000'), ...over,
});
const evidencia = (placas: Record<string, string | null> = {}, local: Record<string, unknown> = {}) => ({
  v: 1 as const, placas: { claude: PLACA, local: PLACA, nombre: null, ...placas }, claudeInconsistente: false,
  local: { estado: 'corrida' as const, formato: null, valor: null, valorVerificado: false, esPago: null, ...local },
});

// ═════════════════ falta ═════════════════

describe('falta — la primera que se cumpla, con el cruce vigente', () => {
  const candidato = (admision: AdmisionConcepto, concepto = 'derecho'): CandidatoTramiteDto => ({
    tramiteId: 't-1', idFlit: 'FLIT-1', placa: PLACA, vin: null, tipoTramite: null, empresa: null, flitEstado: null, liquidado: false,
    admite: { ...Object.fromEntries(['soat', 'impuesto', 'derecho', 'tramite_digital', 'logistica', 'servicios_adicionales'].map((c) => [c, 'no_gestionado'])), [concepto]: admision } as never,
  });
  const ADMITE = [candidato('admite')];
  const falta = (o: { p?: Record<string, unknown>; l?: Record<string, unknown>; vigentes?: CandidatoTramiteDto[] } = {}) => {
    const p = {
      id: 'c-1', estado: 'pendiente', tipoDocumento: 'recibo_derecho', concepto: 'derecho', esPago: true, placaLeida: PLACA, vinLeido: null, idFlitLeido: null,
      detallePendiente: null, createdAt: new Date(), otroRecibo: false, seReintenta: false, esperaTramite: false, ...o.p,
    } as never as Parameters<typeof faltaDe>[0];
    const l = { estado: 'pendiente', tipoDocumento: p.tipoDocumento, concepto: p.concepto, esPago: true, extraccion: extraccion(), extraccionDestino: null, evidencia: evidencia(), ...o.l } as never as Parameters<typeof faltaDe>[1];
    return faltaDe(p, l, lecturaSeguraDe(l), o.vigentes ?? ADMITE);
  };
  const IMPUESTO = { p: { concepto: 'impuesto', tipoDocumento: 'recibo_impuesto' }, vigentes: [candidato('admite', 'impuesto')] };

  it.each<[FaltaComprobante | null, Parameters<typeof falta>[0]]>([
    ['sin_lectura', { l: { extraccion: {}, evidencia: null } }],
    ['otro_recibo', { p: { otroRecibo: true } }],
    [null, { p: { detallePendiente: 'Desaplicado: era de otro' } }],
    ['placas_distintas', { l: { evidencia: evidencia({ local: 'ABC123' }) } }],
    ['placas_distintas', { l: { evidencia: { ...evidencia(), claudeInconsistente: true } } }],
    ['sin_placa', { p: { placaLeida: null }, l: { evidencia: evidencia({ claude: null, local: null }) }, vigentes: [] }],
    ['placa_no_existe', { vigentes: [] }],
    ['varios_tramites', { vigentes: [candidato('admite'), candidato('admite')] }],
    ['varios_tramites', { vigentes: [candidato('estado_no_permitido'), candidato('estado_no_permitido')] }],
    ['tramite_sin_aprobar', { vigentes: [candidato('estado_no_permitido')] }],
    ['ya_pagado', { vigentes: [candidato('ya_pagado')] }],
    ['no_admite', { vigentes: [candidato('no_gestionado')] }],
    ['no_admite', { ...IMPUESTO, vigentes: [candidato('estado_no_permitido', 'impuesto')] }],
    ['no_admite', { ...IMPUESTO, vigentes: [candidato('sin_registro', 'impuesto')] }],
    ['sin_sello', IMPUESTO],
    ['una_lectura', { l: { evidencia: evidencia({ local: null }) } }],
    ['una_lectura', { l: { evidencia: null } }],
    ['valor_dudoso', { l: { extraccion: extraccion({ valorTotal: campo('90000', 0.5) }) } }],
    ['valor_dudoso', { l: { evidencia: evidencia({}, { valor: '91000', valorVerificado: true }) } }],
    ['sin_concepto', { p: { concepto: null } }],
    ['revisar', {}],
  ])('%s', (esperada, caso) => { expect(falta(caso)).toBe(esperada); });

  it('dos trámites y solo uno admite: ya no son «varios»', () => {
    expect(falta({ vigentes: [candidato('ya_pagado'), candidato('admite')] })).toBe('revisar');
  });

  it('el orden del contrato: con todo mal, gana la primera', () => {
    const todoMal = { p: { otroRecibo: true, detallePendiente: 'x' }, l: { evidencia: evidencia({ local: 'ABC123' }) }, vigentes: [] };
    expect(falta(todoMal)).toBe('otro_recibo');
    expect(falta({ ...todoMal, p: { detallePendiente: 'x' } })).toBeNull();
    expect(falta({ ...todoMal, p: {} })).toBe('placas_distintas');
    expect(falta({ ...IMPUESTO, l: { evidencia: evidencia({ local: null }), extraccion: extraccion({ valorTotal: campo(null, 0) }) } })).toBe('sin_sello');
    expect(Object.values(FaltaComprobante).indexOf('sin_sello')).toBeLessThan(Object.values(FaltaComprobante).indexOf('una_lectura'));
  });
});

// ═════════════════ el listado ═════════════════

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const filaLista = (n: number, over: Record<string, unknown> = {}) => ({
  id: uuid(n), loteId: uuid(9999), estado: 'pendiente', motivoPendiente: 'llave_no_cruza', detallePendiente: null, tipoDocumento: 'recibo_derecho', esPago: true, concepto: 'derecho',
  tramiteId: null, tramiteIdFlit: null, tramitePlaca: null, cruce: null, placaLeida: 'QZX461', vinLeido: null, idFlitLeido: null, createdAt: new Date(Date.now() - 86_400_000 * 1.5),
  reintentoAutomatico: false, esperaTramite: false, extraccion: extraccion(), evidencia: evidencia(), ...over,
});
const filaTramite = (over: Record<string, unknown> = {}) => ({
  tramiteId: uuid(500), idFlit: 'FLIT-500', placa: PLACA, vin: 'VIN-SECRETO', tipoTramite: 'TRASPASO', empresa: 'Acme', flitEstado: 'Aprobado', soatId: null, soatEstado: null,
  impuestosAutogestionable: false, organismoCodigo: '11001', organismoAutogestiona: false,
  impuestoEstado: null, derechoId: null, liquidacionId: null, docTramiteDigital: false, docLogistica: false, createdAt: new Date(), ...over,
});
/** El orden en que `listar` pregunta por `flito_comprobantes`: total, página, en espera y lecturas. */
function armar(filas: ReturnType<typeof filaLista>[], o: { total?: number; esperan?: string[]; tramites?: unknown[]; parecidos?: unknown[]; repetidos?: string[]; lectura?: Record<string, unknown>; sinResumen?: boolean } = {}) {
  kdb.when.selectOnce(T_COMP, [{ total: o.total ?? filas.length }]).selectOnce(T_COMP, filas);
  if (!o.sinResumen) kdb.when.selectOnce(T_COMP, (o.esperan ?? []).map((id) => ({ id })));
  kdb.when.selectOnce(T_COMP, filas.map((f) => ({ id: f.id, extraccion: extraccion({ placa: campo('QZX461') }), extraccionDestino: null, evidencia: evidencia({ claude: 'QZX461', local: 'QZX461' }), ...o.lectura })))
    .select('__expr__', (o.repetidos ?? []).map((id) => ({ id })))
    .selectOnce(T_TRAM, o.tramites ?? []).selectOnce(T_TRAM, o.parecidos ?? []);
}
const PENDIENTES = { estado: 'pendiente' as const, page: 1, pageSize: 200 };
const SIN_ENLACE = { enlace: 'ninguno' } as const;

beforeEach(() => { kdb.reset(); env.COMPROBANTES_REINTENTO_CRON_ENABLED = true; env.COMPROBANTES_AUTO_APLICAR = '1'; });

describe('listar con resolución', () => {
  it('200 filas cuestan las mismas siete consultas que una', async () => {
    for (const n of [1, 200]) {
      kdb.reset();
      armar(Array.from({ length: n }, (_, i) => filaLista(i + 1)));
      const r = await listar(PENDIENTES, SIN_ENLACE, true);
      expect(r.items).toHaveLength(n);
      expect(r.items.every((i) => i.resolucion !== null)).toBe(true);
      expect(kdb.select, `${n} filas`).toHaveBeenCalledTimes(7);
    }
  });

  it.each([['con enlace a una compañía', { enlace: 'compania', companiaId: 3 } as never, true], ['sin permiso de aplicar', SIN_ENLACE, false]])(
    '%s: resolucion y resumen null, y ni una consulta de más', async (_q, alcance, puede) => {
      kdb.when.selectOnce(T_COMP, [{ total: 1 }]).selectOnce(T_COMP, [filaLista(1)]);
      const r = await listar(PENDIENTES, alcance, puede);
      expect(r.resumen).toBeNull();
      expect(r.items[0]!.resolucion).toBeNull();
      expect(kdb.select).toHaveBeenCalledTimes(3);
    });

  it('un aplicado no lleva resolución; sin filtrar por pendientes no hay resumen', async () => {
    armar([filaLista(1, { estado: 'aplicado' })], { sinResumen: true });
    const r = await listar({ page: 1, pageSize: 50 }, SIN_ENLACE, true);
    expect(r.items[0]!.resolucion).toBeNull();
    expect(r.resumen).toBeNull();
  });

  it('placa que no existe: necesita ayuda (no espera, aunque se reintente), con los días que quedan y la parecida sugerida', async () => {
    armar([filaLista(1, { reintentoAutomatico: true })], { parecidos: [filaTramite()] });
    const r = await listar(PENDIENTES, SIN_ENLACE, true);
    expect(r.items[0]).toMatchObject({ reintentoAutomatico: true, tramite: null, resolucion: { falta: 'placa_no_existe', espera: false, diasReintento: 59, candidatos: [], seguro: { placa: 'QZX461' } } });
    expect(r.items[0]!.resolucion!.sugeridos.map((s) => s.placa)).toEqual([PLACA]);
    expect(r.resumen).toEqual({ ayuda: 1, esperan: 0 });
  });

  it('una parecida que no admite el concepto no se sugiere', async () => {
    armar([filaLista(1)], { parecidos: [filaTramite({ derechoId: 'd-1' })] });
    expect((await listar(PENDIENTES, SIN_ENLACE, true)).items[0]!.resolucion!.sugeridos).toEqual([]);
  });

  it('lecturas en desacuerdo: sin candidatos, y se sugieren los trámites de las placas leídas que existen', async () => {
    const [leida, otra] = [filaTramite({ tramiteId: uuid(501), placa: 'QZX461', flitEstado: 'En trámite' }), filaTramite({ tramiteId: uuid(502), placa: 'ABC-123' })];
    armar([filaLista(1)], { tramites: [leida], parecidos: [leida, otra], lectura: { evidencia: evidencia({ claude: 'QZX461', local: 'ABC123' }) } });
    const { resolucion } = (await listar(PENDIENTES, SIN_ENLACE, true)).items[0]!;
    expect(resolucion).toMatchObject({ falta: 'placas_distintas', candidatos: [], seguro: { placa: null } });
    expect(resolucion!.sugeridos.map((s) => s.tramiteId)).toEqual([uuid(501), uuid(502)]);
  });

  it('el resumen cuenta todo el filtro; lo que tiene otro recibo igual no espera ni se reintenta', async () => {
    const espera = { reintentoAutomatico: true, esperaTramite: true, placaLeida: PLACA };
    armar([filaLista(1, espera), filaLista(2, espera)], {
      total: 40, esperan: [uuid(1), uuid(2), uuid(77)], repetidos: [uuid(2)], tramites: [filaTramite({ flitEstado: 'En trámite' })], lectura: { evidencia: evidencia(), extraccion: extraccion() },
    });
    const r = await listar(PENDIENTES, SIN_ENLACE, true);
    expect(r.resumen).toEqual({ ayuda: 38, esperan: 2 });
    expect(r.items.map((i) => i.resolucion)).toMatchObject([
      { falta: 'tramite_sin_aprobar', espera: true, diasReintento: 59 }, { falta: 'otro_recibo', espera: false, diasReintento: null },
    ]);
  });

  it('con el reintento apagado nadie espera', async () => {
    env.COMPROBANTES_REINTENTO_CRON_ENABLED = false;
    armar([filaLista(1, { reintentoAutomatico: true, esperaTramite: true })], { sinResumen: true });
    const r = await listar(PENDIENTES, SIN_ENLACE, true);
    expect(r.items[0]!.resolucion).toMatchObject({ espera: false, diasReintento: null });
    expect(r.resumen).toEqual({ ayuda: 1, esperan: 0 });
  });

  it('ni la extracción ni la evidencia salen, ni el VIN y la empresa de un candidato', async () => {
    armar([filaLista(1, { placaLeida: PLACA })], { tramites: [filaTramite()], lectura: { extraccion: extraccion({ emisor: campo('EMISOR-LEIDO') }) } });
    const r = await listar(PENDIENTES, SIN_ENLACE, true);
    expect(r.items[0]!.resolucion!.candidatos).toHaveLength(1);
    const json = JSON.stringify(r);
    for (const no of ['"extraccion"', '"extraccionDestino"', '"evidencia"', 'claudeInconsistente', 'EMISOR-LEIDO', 'VIN-SECRETO', 'Acme']) expect(json).not.toContain(no);
  });
});

describe('detalle — quién recibe la resolución', () => {
  // La misma base en los tres casos, con un trámite candidato que saldría en `resolucion` si se calculara de más.
  const pedir = (alcance: Parameters<typeof detalle>[1], puedeAplicar: boolean) => {
    const fila = filaLista(1, { placaLeida: PLACA, extraccionDestino: null });
    kdb.when.select(T_COMP, [fila]).select(T_TRAM, [filaTramite()]);
    return detalle(uuid(1), alcance, puedeAplicar);
  };

  it('sin enlace y puede aplicar: viene, con su candidato', async () => {
    const { resolucion } = await pedir(SIN_ENLACE, true);
    expect(resolucion).toMatchObject({ falta: 'revisar', seguro: { placa: PLACA } });
    expect(resolucion!.candidatos.map((c) => c.tramiteId)).toEqual([uuid(500)]);
  });

  it('sin enlace y sin permiso de aplicar: null', async () => {
    expect((await pedir(SIN_ENLACE, false)).resolucion).toBeNull();
  });

  it('con enlace a una compañía, aunque pueda aplicar: null, y el trámite candidato no aparece en ningún campo', async () => {
    const r = await pedir({ enlace: 'compania', companiaId: 3 } as never, true);
    expect(r.resolucion).toBeNull();
    expect(JSON.stringify(r)).not.toContain(uuid(500));
  });
});
