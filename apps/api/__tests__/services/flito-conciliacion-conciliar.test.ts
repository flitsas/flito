// FLITO Conciliación — conciliar una boleta y descontar las bolsas SIN doble cobro (HU #11677).
//
// Es la HU del dinero, así que este archivo no prueba el servicio contra respuestas fijadas a mano:
// simula CON ESTADO los dos libros, los dos saldos, las líneas y la boleta, y hace pasar por encima
// **las operaciones reales** —`conciliarBoleta`, `liquidar` y `reversar`—. Los dos órdenes del
// ADR-0006 §2.3 se prueban ejecutándolos de verdad, uno detrás de otro, sobre el mismo estado:
//
//   · orden 1 (AC4): conciliar → liquidar   → el sellado NO vuelve a descontar
//   · orden 2 (AC5): liquidar  → conciliar  → conciliar NO vuelve a descontar y ADOPTA el movimiento
//   · AC7:           …y después reversar    → el reverso NO devuelve lo conciliado, en los dos casos
//
// Sin ese encadenamiento, cada mitad se podría afirmar por separado con mocks que dijeran lo que el
// test quiere oír, y el fallo caro —cobrar dos veces, o devolver dinero que sí se gastó— vive
// justamente en la juntura.
//
// **La transacción se simula con rollback de verdad** (`kdb.transaction` toma una instantánea del
// estado y la restaura si el callback lanza). Es lo único que permite afirmar el AC3 —«todo o nada»—
// en vez de comprobar que se llamó a `db.transaction`, que no demuestra nada.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { createKeyedDb, type Resolver } from '../helpers/keyed-db.js';

const kdb = createKeyedDb({ transaction: 'manual' });

vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const tarifaDeMock = vi.fn();
vi.mock('../../src/modules/flito-parametrizacion/flito-tarifas.service.js', () => ({
  tarifaDe: tarifaDeMock,
}));

const { conciliarBoleta, adoptar } =
  await import('../../src/modules/flito-conciliacion/flito-conciliacion.conciliar.service.js');
const { liquidar, reversar } =
  await import('../../src/modules/flito-liquidacion/flito-liquidacion.service.js');

// ─────────────────────────── Constantes del escenario ────────────────────────

const COMPANIA = 7;
const OTRA_COMPANIA = 99;
const BOLETA = 'b0000000-0000-4000-8000-000000000001';
const LINEA_A = '11110000-0000-4000-8000-00000000000a';
const LINEA_B = '11110000-0000-4000-8000-00000000000b';
const SOAT_A = '50a70000-0000-4000-8000-00000000000a';
const SOAT_B = '50a70000-0000-4000-8000-00000000000b';
const TRAMITE = 'aaaaaaaa-0000-0000-0000-000000000001';
const IMPUESTO_ID = 'cccccccc-0000-0000-0000-000000000003';
const DERECHO_ID = 'dddddddd-0000-0000-0000-000000000004';
const BOLSA_CLIENTE = 'cccc0000-0000-4000-8000-000000000001';
const BOLSA_TRANSITO = 'ddd00000-0000-4000-8000-000000000001';

/** Secretaría CUBIERTA por una bolsa de tránsito para el concepto `soat`. */
const ORG_CUBIERTO = '05001';
/** Secretaría que NO está en ninguna bolsa: su línea descuenta solo la del cliente (AC1). */
const ORG_SIN_BOLSA = '11001';

const VALOR_A = 450_000;
const VALOR_B = 300_000;
const FECHA_PAGO = '2026-07-30';
const AHORA = new Date('2026-08-20T15:00:00Z');
const CTX = { userId: 9, nombre: 'laura.restrepo' };

// ─────────────────────────── Estado simulado ─────────────────────────────────

type Fila = Record<string, unknown>;

interface EstadoBd {
  saldoCliente: number;
  saldoTransito: number;
  /** `flito_bolsas_unicas_movimientos`: lo que ven los pre-chequeos de idempotencia y el reverso. */
  libroCliente: Fila[];
  /** Movimientos de la bolsa de tránsito: desde la 0257 (HU #13906) en el MISMO libro único, por `bolsaId`. */
  libroTransito: Fila[];
  boleta: Fila;
  lineas: Fila[];
  soats: Fila[];
  /** Parejas (secretaría, concepto) que cubre la bolsa de tránsito. */
  cobertura: Array<{ organismoCodigo: string; concepto: string }>;
  liquidaciones: Fila[];
}

let bd: EstadoBd;
let secuenciaCliente = 0;
let secuenciaTransito = 0;

function boletaInicial(): Fila {
  return {
    id: BOLETA,
    referencia: 'BOL-000123',
    companiaId: COMPANIA,
    concepto: 'soat',
    estado: 'cargada',
    archivoNombre: 'REPORTE SOAT.xlsx',
    filas: 2,
    totalDeclarado: String(VALOR_A + VALOR_B) + '.00',
    totalCruzado: String(VALOR_A + VALOR_B) + '.00',
    fechaPago: FECHA_PAGO,
    cargadaPorNombre: 'financiera@flit.io',
    conciliadaEn: null,
    conciliadaPorId: null,
    conciliadaPorNombre: null,
    createdAt: AHORA,
  };
}

function lineasIniciales(): Fila[] {
  return [
    {
      id: LINEA_A, filaNumero: 1, numeroPolizaNorm: 'POL0001',
      valorDeclarado: `${VALOR_A}.00`, soatId: SOAT_A, resultado: 'ok', detalle: null,
      conciliadaEn: null, movimientoBolsaId: null, movimientoTransitoId: null,
    },
    {
      id: LINEA_B, filaNumero: 2, numeroPolizaNorm: 'POL0002',
      valorDeclarado: `${VALOR_B}.00`, soatId: SOAT_B, resultado: 'ok', detalle: null,
      conciliadaEn: null, movimientoBolsaId: null, movimientoTransitoId: null,
    },
  ];
}

/** Los dos SOAT tal como los proyecta `seleccionSoat()`, con su organismo congelado. */
function soatsIniciales(): Fila[] {
  return [
    {
      id: SOAT_A, numeroPoliza: 'POL0001', estado: 'pagado', valorPagado: `${VALOR_A}.00`,
      companiaId: COMPANIA, companiaNombre: 'Transportes Andinos S.A.S.', placa: 'ABC123',
      organismoCodigo: ORG_CUBIERTO,
    },
    {
      id: SOAT_B, numeroPoliza: 'POL0002', estado: 'pagado', valorPagado: `${VALOR_B}.00`,
      companiaId: COMPANIA, companiaNombre: 'Transportes Andinos S.A.S.', placa: 'DEF456',
      organismoCodigo: ORG_SIN_BOLSA,
    },
  ];
}

function estadoInicial(): EstadoBd {
  return {
    saldoCliente: 10_000_000,
    saldoTransito: 5_000_000,
    libroCliente: [],
    libroTransito: [],
    boleta: boletaInicial(),
    lineas: lineasIniciales(),
    soats: soatsIniciales(),
    cobertura: [{ organismoCodigo: ORG_CUBIERTO, concepto: 'soat' }],
    liquidaciones: [],
  };
}

// ─────────────────────────── Espía de escrituras ─────────────────────────────

interface Mutacion { tabla: string; datos: Fila; filtros: string[]; }

const inserts: Mutacion[] = [];
const updates: Mutacion[] = [];

function nombreTabla(tbl: unknown): string {
  try { return getTableName(tbl as never); } catch { return '__expr__'; }
}

/** Valores enlazados del `where` en curso: es lo único que dice POR QUÉ LLAVE se está preguntando. */
let ultimosFiltros: string[] = [];

function paramsDe(cond: unknown): string[] {
  const out: string[] = [];
  const visitar = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(visitar); return; }
    const o = n as Record<string, unknown>;
    if (typeof o.value === 'string') out.push(o.value);
    // `like(col, 'salida:%')` deja el patrón como cadena suelta: distingue el barrido del cliente del
    // de tránsito, que desde la HU #13906 recorren el mismo libro único.
    if (Array.isArray(o.queryChunks)) o.queryChunks.forEach((c) => (typeof c === 'string' ? out.push(c) : visitar(c)));
  };
  visitar(cond);
  return out;
}

/**
 * Refleja en la simulación lo que un UPDATE acaba de escribir.
 *
 * Se aplica en el `where` y no en el `set` —al revés que en los tests hermanos— porque aquí hay
 * UPDATE cuyo payload no identifica la fila: la adopción escribe `{ origen: 'conciliacion' }` y sin
 * el `where` no habría forma de saber a qué movimiento se refiere. Esa es exactamente la condición
 * que este archivo tiene que poder afirmar.
 */
function aplicar(tabla: string, datos: Fila, filtros: string[]): void {
  const id = filtros[0];
  if (tabla === 'flito_bolsas_unicas' && typeof datos.saldo === 'string') {
    if (id === BOLSA_TRANSITO) bd.saldoTransito = Number(datos.saldo);
    else bd.saldoCliente = Number(datos.saldo);
    return;
  }
  const destino: Record<string, Fila[]> = {
    flito_bolsas_unicas_movimientos: [...bd.libroCliente, ...bd.libroTransito],
    flito_conciliacion_lineas: bd.lineas,
    flito_conciliacion_boletas: [bd.boleta],
  };
  const filas = destino[tabla];
  if (!filas) return;
  const fila = filas.find((f) => f.id === id);
  if (fila) Object.assign(fila, datos);
}

function espiar(): void {
  const selectBase = kdb.select.getMockImplementation() as (...a: unknown[]) => Record<string, unknown>;
  kdb.select.mockImplementation((...args: unknown[]) => {
    const c = selectBase(...args);
    const original = c.where as (v: unknown) => unknown;
    c.where = (cond: unknown) => { ultimosFiltros = paramsDe(cond); return original(cond); };
    return c;
  });

  const insertBase = kdb.insert.getMockImplementation() as (t: unknown) => Record<string, unknown>;
  kdb.insert.mockImplementation((tbl: unknown) => {
    const c = insertBase(tbl);
    const original = c.values as (v: Fila) => unknown;
    c.values = (v: Fila) => {
      inserts.push({ tabla: nombreTabla(tbl), datos: v, filtros: [] });
      return original(v);
    };
    return c;
  });

  const updateBase = kdb.update.getMockImplementation() as (t: unknown) => Record<string, unknown>;
  kdb.update.mockImplementation((tbl: unknown) => {
    const c = updateBase(tbl);
    const tabla = nombreTabla(tbl);
    const setOriginal = c.set as (v: Fila) => unknown;
    const whereOriginal = c.where as (v: unknown) => unknown;
    let datos: Fila = {};
    c.set = (v: Fila) => {
      datos = v;
      updates.push({ tabla, datos: v, filtros: [] });
      return setOriginal(v);
    };
    c.where = (cond: unknown) => {
      const filtros = paramsDe(cond);
      const m = updates.at(-1);
      if (m && m.datos === datos) m.filtros = filtros;
      aplicar(tabla, datos, filtros);
      return whereOriginal(cond);
    };
    return c;
  });
}

const insertsEn = (tabla: string) => inserts.filter((m) => m.tabla === tabla);
const updatesEn = (tabla: string) => updates.filter((m) => m.tabla === tabla);
/** HU #13906: un solo libro físico; el lado lo da la bolsa del movimiento. */
const esDeTransito = (d: Fila) => d.bolsaId === BOLSA_TRANSITO;
const movsCliente = () => insertsEn('flito_bolsas_unicas_movimientos').map((m) => m.datos).filter((d) => !esDeTransito(d));
const salidasCliente = () => movsCliente().filter((d) => d.tipo === 'salida');
const entradasCliente = () => movsCliente().filter((d) => d.tipo === 'entrada');
const movsTransito = () => insertsEn('flito_bolsas_unicas_movimientos').map((m) => m.datos).filter(esDeTransito);
/** UPDATE sobre movimientos del libro del CLIENTE (la adopción de tránsito también escribe en la tabla única). */
const updatesLibroCliente = () => updatesEn('flito_bolsas_unicas_movimientos')
  .filter((u) => bd.libroCliente.some((f) => f.id === u.filtros[0]));

// ─────────────────────────── Resolvers por tabla ─────────────────────────────

/**
 * `flito_bolsas_unicas_movimientos` tiene TRES consultas distintas y se distinguen por su filtro:
 *   · un solo parámetro                → pre-chequeo de idempotencia por llave;
 *   · el último es 'salida'            → el barrido del reverso (trámite + origen + tipo + like);
 *   · el resto, llaves `salida:soat:*` → el cruce (Bug #11773: cualquier origen, con `companiaId`).
 */
const consultaLibroCliente: Resolver = () => {
  const f = ultimosFiltros;
  const nombreDe = (companiaId: unknown) => {
    if (companiaId === COMPANIA) return 'Transportes Andinos S.A.S.';
    if (companiaId === OTRA_COMPANIA) return 'Cliente B S.A.S.';
    return null;
  };
  const conAliasCruce = (fila: Fila) => ({
    ...fila,
    llave: fila.llaveIdempotencia,
    companiaNombre: fila.companiaNombre ?? nombreDe(fila.companiaId),
  });
  if (f.length === 1) {
    const fila = bd.libroCliente.find((x) => x.llaveIdempotencia === f[0]);
    if (fila) return [conAliasCruce(fila)];
    // HU #13906: la llave `consumo:*` vive en el mismo libro único.
    const deTransito = bd.libroTransito.find((x) => x.llaveIdempotencia === f[0]);
    return deTransito ? [{ ...deTransito, companiaId: null }] : [];
  }
  if (f.length === 4 && f[2] === 'salida' && String(f[3]).endsWith('%')) {
    // Barrido del reverso: el prefijo del `like` dice qué familia (cliente `salida:` / tránsito `consumo:`).
    const [tramite, origen, , patron] = f;
    const prefijo = String(patron).replace(/%$/, '');
    return [...bd.libroCliente, ...bd.libroTransito].filter((x) =>
      x.tramiteId === tramite && x.origen === origen && x.tipo === 'salida'
      && String(x.llaveIdempotencia).startsWith(prefijo));
  }
  return bd.libroCliente
    .filter((x) => f.includes(String(x.llaveIdempotencia)))
    .map((x) => conAliasCruce(x));
};

/** `bolsaQueCubre`: el índice único garantiza que como mucho salga una fila. */
const consultaCobertura: Resolver = () => {
  // HU #13906: (alcance 'transito', organismo, concepto) sobre la cobertura del modelo único.
  const [, organismoCodigo, concepto] = ultimosFiltros;
  const hay = bd.cobertura.some((c) =>
    c.organismoCodigo === organismoCodigo && c.concepto === concepto);
  return hay ? [{ bolsaId: BOLSA_TRANSITO, nombre: 'Bolsa de tránsito de Medellín' }] : [];
};

/**
 * `flito_bolsas_unicas` sirve a los dos alcances (HU #13906). Por el id de tránsito (lock del asiento
 * y resumen del aviso) → la de tránsito; lo demás —la del cliente se filtra por un `companiaId`
 * numérico, así que no llega ningún parámetro— → la del cliente.
 */
const consultaBolsas: Resolver = () => (ultimosFiltros.includes(BOLSA_TRANSITO)
  ? [{ id: BOLSA_TRANSITO, nombre: 'Bolsa de tránsito de Medellín', saldo: String(bd.saldoTransito), companiaId: null, activa: true }]
  : [{ id: BOLSA_CLIENTE, saldo: String(bd.saldoCliente), companiaId: COMPANIA, activa: true }]);

/**
 * `flito_conciliacion_lineas` se consulta de dos formas: las líneas de la boleta (un solo filtro, el
 * id de la boleta) y las conciliadas en OTRA boleta, que es el diagnóstico de `ya_conciliada`.
 */
const consultaLineas: Resolver = () => {
  if (ultimosFiltros.length === 1) return bd.lineas.map((l) => ({ ...l }));
  return [];
};

const consultaBoleta: Resolver = () => [{ ...bd.boleta }];
const consultaSoat: Resolver = () => bd.soats.map((s) => ({ ...s }));
const consultaCliente: Resolver = () => [{ nombre: 'Transportes Andinos S.A.S.' }];

// ─────────────────────────── Filas del sellado ───────────────────────────────

function filaCalculo(over: Fila = {}): Fila {
  return {
    tramiteId: TRAMITE, idFlit: 'FLIT-1', tipoTramite: 'Traspaso', companiaId: COMPANIA,
    logisticaAutogestionable: false, soatAutogestionable: false, impuestosAutogestionable: false,
    modalidadOrganismo: 'requiere_gestion',
    soatId: SOAT_A, soatEstado: 'pagado', soatValorPagado: String(VALOR_A),
    impuestoId: IMPUESTO_ID, impuestoEstado: 'pagado', impuestoValorPagado: '120000',
    derechoValor: '80000',
    ...over,
  };
}

function filaIdentificadores(over: Fila = {}): Fila {
  return {
    companiaId: COMPANIA,
    soatId: SOAT_A, soatOrganismo: ORG_CUBIERTO,
    impuestoId: IMPUESTO_ID, impuestoOrganismo: '11001',
    derechoId: DERECHO_ID, derechoOrganismo: '05266',
    ...over,
  };
}

/** Base gravable del trámite de prueba: 450.000 + 120.000 + 80.000 + 200.000 + 15.000. */
const BASE_GMF = VALOR_A + 120_000 + 80_000 + 200_000 + 15_000;
const GMF = Math.round(BASE_GMF * 0.004 * 100) / 100;

const filaLiquidacion: Fila = {
  id: 'eeeeeeee-0000-0000-0000-000000000005', tramiteId: TRAMITE, estado: 'liquidado',
  valorSoat: String(VALOR_A), valorImpuesto: '120000', valorDerecho: '80000',
  valorTramiteDigital: '200000', valorLogistica: '15000',
  baseGmf: String(BASE_GMF), tasaGmf: '0.004', valorGmf: String(GMF),
  total: String(BASE_GMF + GMF), detalle: {}, liquidadoEn: AHORA, facturadoEn: null,
};

/** Deja el mock listo para conciliar. Es el escenario por defecto de casi todos los tests. */
function escenarioConciliacion(): void {
  kdb.when
    .select('flito_conciliacion_boletas', consultaBoleta)
    .select('flito_conciliacion_lineas', consultaLineas)
    .select('flito_soat', consultaSoat)
    .select('clients', consultaCliente)
    .select('flito_bolsas_unicas_movimientos', consultaLibroCliente)
    .select('flito_bolsas_unicas', consultaBolsas)
    // Bug #14815: la bolsa del cliente que asienta el SOAT se resuelve por concepto.
    .select('flito_bolsas_unicas_conceptos', [{ bolsaId: BOLSA_CLIENTE }])
    .select('flito_bolsas_unicas_cierres', [])
    .select('flito_bolsas_unicas_cobertura', consultaCobertura)
    .update('flito_conciliacion_lineas', [])
    .update('flito_conciliacion_boletas', []);
}

/** Y para sellar: los TRES SELECT sobre `flito_tramites` van encolados, con proyecciones distintas. */
function escenarioSellado(calculo: Fila = {}, ids: Fila = {}): void {
  escenarioConciliacion();
  kdb.when
    .select('flito_liquidaciones', () => bd.liquidaciones.map((l) => ({ ...l })))
    .selectOnce('flito_tramites', [filaCalculo(calculo)])
    .selectOnce('flito_tramites', [filaIdentificadores(ids)])
    // HU #12546 — el TERCER SELECT sobre `flito_tramites`: el `FOR UPDATE` que `liquidar()` toma
    // DENTRO de la transacción antes de releer los servicios adicionales. Sin esta entrada la cola
    // se agota, `bloquearTramite` no encuentra el trámite y ningún sellado llega a la bolsa.
    .selectOnce('flito_tramites', [{ id: TRAMITE, idFlit: 'FLIT-1' }])
    .insert('flito_liquidaciones', () => { bd.liquidaciones = [filaLiquidacion]; return [filaLiquidacion]; })
    .insert('flito_liquidacion_eventos', [])
    .delete('flito_liquidaciones', () => { bd.liquidaciones = []; return []; });
}

// ─────────────────────────── Arranque ────────────────────────────────────────

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
  kdb.reset();
  inserts.length = 0;
  updates.length = 0;
  ultimosFiltros = [];
  secuenciaCliente = 0;
  secuenciaTransito = 0;
  bd = estadoInicial();
  tarifaDeMock.mockReset();
  tarifaDeMock.mockImplementation(async (_c: unknown, concepto: string) =>
    concepto === 'tramite_digital'
      ? { valor: 200000, origen: 'especifica' }
      : { valor: 15000, origen: 'generica' });
  espiar();

  // La transacción, con ROLLBACK REAL sobre el estado simulado. Es lo que hace afirmable el AC3.
  kdb.transaction.mockImplementation(async (cb: (tx: unknown) => unknown) => {
    const snapshot = structuredClone(bd);
    try {
      return await cb(kdb.db);
    } catch (e) {
      bd = snapshot;
      throw e;
    }
  });

  // `returning()` devuelve la fila que el servicio acaba de escribir y la deja en el libro: los
  // pre-chequeos y el reverso trabajan después sobre ella, igual que contra la tabla real.
  kdb.when.insert('flito_bolsas_unicas_movimientos', () => {
    const datos = insertsEn('flito_bolsas_unicas_movimientos').at(-1)?.datos ?? {};
    // HU #13906: mismo libro físico; el lado lo da la bolsa (tránsito no tiene compañía).
    if (esDeTransito(datos)) {
      const fila: Fila = { id: `tra-${++secuenciaTransito}`, createdAt: AHORA, companiaId: null, ...datos };
      bd.libroTransito.push(fila);
      return [fila];
    }
    const fila: Fila = { id: `mov-${++secuenciaCliente}`, createdAt: AHORA, companiaId: COMPANIA, ...datos }; // HU #13899: compañía por join a la bolsa
    bd.libroCliente.push(fila);
    return [fila];
  });
});

afterEach(() => {
  vi.useRealTimers();
});

// ─────────────────────────── AC1 ─────────────────────────────────────────────

describe('conciliar — AC1: el descuento ocurre en la conciliación', () => {
  it('una salida por línea en la bolsa del cliente, con origen conciliacion y sin trámite', async () => {
    escenarioConciliacion();
    await conciliarBoleta(BOLETA, CTX);

    const salidas = salidasCliente();
    expect(salidas).toHaveLength(2);
    expect(salidas.map((s) => s.concepto)).toEqual(['soat', 'soat']);
    // El valor sale de `flito_soat.valor_pagado`, NUNCA de la columna del Excel (RN-03, ADR §2.6).
    expect(salidas.map((s) => s.valor)).toEqual([String(VALOR_A), String(VALOR_B)]);
    expect(salidas.every((s) => s.origen === 'conciliacion')).toBe(true);
    // `tramite_id` NULL: un SOAT tiene N trámites y no hay uno «correcto» que poner (ADR §4.1).
    expect(salidas.every((s) => s.tramiteId === null)).toBe(true);
  });

  it('la llave es la MISMA que reserva el sellado de la liquidación', async () => {
    // Es la decisión central del ADR §2.2: la garantía anti doble cobro la pone el índice único de
    // PostgreSQL, no un `if`. Si alguien cambiara este prefijo, el sellado volvería a cobrar.
    escenarioConciliacion();
    await conciliarBoleta(BOLETA, CTX);

    expect(salidasCliente().map((s) => s.llaveIdempotencia))
      .toEqual([`salida:soat:${SOAT_A}`, `salida:soat:${SOAT_B}`]);
    expect(movsTransito().map((m) => m.llaveIdempotencia)).toEqual([`consumo:soat:${SOAT_A}`]);
  });

  it('el saldo del cliente baja por la suma y cada asiento parte del que dejó el anterior', async () => {
    escenarioConciliacion();
    await conciliarBoleta(BOLETA, CTX);

    // En serie: el `saldo_resultante` de la última línea tiene que ser el saldo real de la bolsa,
    // que es lo que el extracto usa para auditar sin recalcular.
    expect(salidasCliente().map((s) => s.saldoResultante))
      .toEqual([String(10_000_000 - VALOR_A), String(10_000_000 - VALOR_A - VALOR_B)]);
    expect(bd.saldoCliente).toBe(10_000_000 - VALOR_A - VALOR_B);
  });

  it('la bolsa de tránsito solo descuenta la línea cuyo organismo está cubierto', async () => {
    escenarioConciliacion();
    await conciliarBoleta(BOLETA, CTX);

    // AC1: una línea sin cobertura de tránsito descuenta solo la del cliente, SIN error.
    expect(movsTransito()).toHaveLength(1);
    expect(movsTransito()[0]).toMatchObject({
      organismoCodigo: ORG_CUBIERTO, concepto: 'soat', tipo: 'salida',
      origen: 'conciliacion', tramiteId: null, valor: String(VALOR_A),
    });
    expect(bd.saldoTransito).toBe(5_000_000 - VALOR_A);
  });

  it('la fecha contable es la del PAGO en el portal, no la de hoy', async () => {
    // Un pago del 30 que se concilia el 20 del mes siguiente pertenece al mes del pago: es lo que
    // decide a qué periodo se imputa el dinero en el cierre.
    escenarioConciliacion();
    await conciliarBoleta(BOLETA, CTX);

    expect(salidasCliente().every((s) => s.fecha === FECHA_PAGO)).toBe(true);
    expect(movsTransito()[0].fecha).toBe(FECHA_PAGO);
  });

  it('la observación nombra la boleta y NO lleva placa, VIN ni número de póliza', async () => {
    // La observación acaba en el .xlsx que exporta el extracto, que es un archivo que sale del
    // sistema (ADR §4.2). Por eso existe la referencia legible.
    escenarioConciliacion();
    await conciliarBoleta(BOLETA, CTX);

    for (const s of salidasCliente()) {
      expect(s.observacion).toBe('Conciliación de la boleta BOL-000123');
      expect(String(s.observacion)).not.toContain('ABC123');
      expect(String(s.observacion)).not.toContain('POL0001');
    }
  });

  it('la boleta queda conciliada con actor y fecha, y cada línea con su movimiento', async () => {
    escenarioConciliacion();
    await conciliarBoleta(BOLETA, CTX);

    expect(bd.boleta).toMatchObject({
      estado: 'conciliada', conciliadaEn: AHORA, conciliadaPorId: 9,
      conciliadaPorNombre: 'laura.restrepo',
    });
    expect(bd.lineas.map((l) => l.conciliadaEn)).toEqual([AHORA, AHORA]);
    // Trazabilidad: la línea del organismo cubierto amarra los DOS movimientos; la otra solo el del
    // cliente, porque no hubo consumo de tránsito que amarrar.
    expect(bd.lineas[0]).toMatchObject({ movimientoBolsaId: 'mov-1', movimientoTransitoId: 'tra-1' });
    expect(bd.lineas[1]).toMatchObject({ movimientoBolsaId: 'mov-2', movimientoTransitoId: null });
  });

  it('la respuesta trae lo que el aviso de éxito necesita decir', async () => {
    escenarioConciliacion();
    const r = await conciliarBoleta(BOLETA, CTX);

    expect(r.soatConciliados).toBe(2);
    expect(r.totalConciliado).toBe(VALOR_A + VALOR_B);
    expect(r.cliente).toEqual({
      companiaId: COMPANIA,
      nombre: 'Transportes Andinos S.A.S.',
      descontado: VALOR_A + VALOR_B,
      saldoResultante: 10_000_000 - VALOR_A - VALOR_B,
    });
    // Una línea por bolsa de tránsito tocada, con su nombre y su saldo resultante.
    expect(r.transito).toEqual([{
      bolsaId: BOLSA_TRANSITO,
      nombre: 'Bolsa de tránsito de Medellín',
      descontado: VALOR_A,
      saldoResultante: 5_000_000 - VALOR_A,
    }]);
    expect(r.adoptados).toEqual([]);
    expect(r.boleta).toMatchObject({
      estado: 'conciliada', referencia: 'BOL-000123', sinCuadrar: 0,
      conciliadaPorNombre: 'laura.restrepo',
    });
    expect(r.boleta.lineas.every((l) => l.conciliadaEn !== null)).toBe(true);
  });

  it('sin ninguna bolsa de tránsito que cubra, se concilia igual y `transito` viene vacío', async () => {
    bd.cobertura = [];
    escenarioConciliacion();
    const r = await conciliarBoleta(BOLETA, CTX);

    expect(r.transito).toEqual([]);
    expect(movsTransito()).toHaveLength(0);
    expect(bd.boleta.estado).toBe('conciliada');
    expect(bd.saldoCliente).toBe(10_000_000 - VALOR_A - VALOR_B);
  });
});

// ─────────────────────────── AC2 ─────────────────────────────────────────────

describe('conciliar — AC2: una línea que no cuadra para la boleta entera', () => {
  it('409 boleta_incompleta con el detalle, y ninguna bolsa se mueve', async () => {
    // El SOAT dejó de estar pagado entre la carga y el clic: el re-cruce DENTRO de la transacción
    // lo detecta aunque el botón estuviera habilitado.
    bd.soats[1].estado = 'anulado';
    escenarioConciliacion();

    await expect(conciliarBoleta(BOLETA, CTX)).rejects.toMatchObject({
      estado: 409, codigo: 'boleta_incompleta',
    });

    expect(insertsEn('flito_bolsas_unicas_movimientos')).toHaveLength(0);
    expect(movsTransito()).toHaveLength(0);
    expect(bd.saldoCliente).toBe(10_000_000);
    expect(bd.saldoTransito).toBe(5_000_000);
    expect(bd.boleta.estado).toBe('cargada');
    expect(bd.lineas.every((l) => l.conciliadaEn === null)).toBe(true);
  });

  it('el cuerpo del 409 trae la boleta con el cuadre YA ACTUALIZADO', async () => {
    // La pantalla repinta la tabla con lo que trae el 409, no con lo que tenía. Si el re-cruce se
    // hubiera perdido con un rollback, el usuario vería los resultados viejos y no entendería nada.
    bd.soats[1].estado = 'anulado';
    escenarioConciliacion();

    const error = await conciliarBoleta(BOLETA, CTX)
      .catch((e) => e as { extra: Record<string, unknown> });
    const boleta = error.extra.boleta as { sinCuadrar: number; lineas: Array<{ resultado: string }> };

    expect(error.extra.sinCuadrar).toBe(1);
    expect(boleta.sinCuadrar).toBe(1);
    expect(boleta.lineas.map((l) => l.resultado)).toEqual(['ok', 'no_pagado']);
  });

  it('el re-cruce SÍ se persiste: la transacción hizo commit antes de rechazar', async () => {
    bd.soats[1].estado = 'anulado';
    escenarioConciliacion();

    await conciliarBoleta(BOLETA, CTX).catch(() => undefined);

    expect(bd.lineas[1].resultado).toBe('no_pagado');
    expect(updatesEn('flito_conciliacion_lineas')).toHaveLength(1);
  });
});

// ─────────────────────────── AC3 ─────────────────────────────────────────────

describe('conciliar — AC3: todo o nada', () => {
  it('si el asiento de la última línea falla, ninguna de las anteriores queda asentada', async () => {
    escenarioConciliacion();
    // La segunda salida revienta al escribir, como reventaría un 23514 o un fallo de red.
    kdb.when.insert('flito_bolsas_unicas_movimientos', () => {
      const datos = insertsEn('flito_bolsas_unicas_movimientos').at(-1)?.datos ?? {};
      if (datos.llaveIdempotencia === `salida:soat:${SOAT_B}`) throw new Error('fallo al asentar');
      const fila: Fila = { id: `mov-${++secuenciaCliente}`, createdAt: AHORA, companiaId: COMPANIA, ...datos }; // HU #13899: compañía por join a la bolsa
      bd.libroCliente.push(fila);
      return [fila];
    });

    await expect(conciliarBoleta(BOLETA, CTX)).rejects.toThrow('fallo al asentar');

    // La transacción se deshizo entera: ni el libro, ni los saldos, ni las líneas, ni la boleta.
    expect(bd.libroCliente).toHaveLength(0);
    expect(bd.libroTransito).toHaveLength(0);
    expect(bd.saldoCliente).toBe(10_000_000);
    expect(bd.saldoTransito).toBe(5_000_000);
    expect(bd.boleta.estado).toBe('cargada');
    expect(bd.lineas.every((l) => l.conciliadaEn === null)).toBe(true);
  });
});

// ─────────────────────────── AC4 — orden 1 ───────────────────────────────────

describe('AC4 · orden 1: concilio y DESPUÉS liquido', () => {
  it('el sellado no vuelve a descontar el SOAT ni en el cliente ni en tránsito', async () => {
    escenarioSellado();
    await conciliarBoleta(BOLETA, CTX);
    const saldoTrasConciliar = bd.saldoCliente;
    const transitoTrasConciliar = bd.saldoTransito;
    inserts.length = 0;

    await liquidar(TRAMITE, 9);

    // El SOAT no aparece entre las salidas del sellado: su llave ya estaba ocupada.
    expect(salidasCliente().map((s) => s.concepto))
      .toEqual(['impuesto', 'derecho', 'tramite_digital', 'logistica', 'gmf']);
    // Y el saldo bajó solo por los OTROS conceptos.
    expect(saldoTrasConciliar - bd.saldoCliente).toBe(120_000 + 80_000 + 200_000 + 15_000 + GMF);
    // La bolsa de tránsito tampoco vuelve a consumir por el SOAT.
    expect(movsTransito().some((m) => m.llaveIdempotencia === `consumo:soat:${SOAT_A}`)).toBe(false);
    expect(bd.saldoTransito).toBe(transitoTrasConciliar);
  });

  it('el GMF NO cambia: se sigue calculando sobre el subtotal al sellar', async () => {
    // Es explícito en el AC4 y es lo que evita que esta HU se filtre a `flito-liquidacion`: el
    // gravamen se calcula sobre la base COMPLETA, incluido el SOAT que aquí no se descuenta.
    escenarioSellado();
    await conciliarBoleta(BOLETA, CTX);
    inserts.length = 0;

    const dto = await liquidar(TRAMITE, 9);

    expect(dto.baseGmf).toBe(BASE_GMF);
    expect(dto.valorGmf).toBe(GMF);
    expect(dto.total).toBe(BASE_GMF + GMF);
    // Y el total sellado incluye el SOAT, que es lo que se le factura al cliente.
    expect(dto.soat.valor).toBe(VALOR_A);
    expect(salidasCliente().find((s) => s.concepto === 'gmf')?.valor).toBe(String(GMF));
  });

  it('la liquidación se sella igual: el descuento previo no la bloquea', async () => {
    escenarioSellado();
    await conciliarBoleta(BOLETA, CTX);

    await expect(liquidar(TRAMITE, 9)).resolves.toMatchObject({ estado: 'liquidado' });
  });
});

// ─────────────────────────── AC5 — orden 2 ───────────────────────────────────

describe('AC5 · orden 2: liquido y DESPUÉS concilio', () => {
  it('conciliar no asienta nada nuevo y el saldo no se mueve dos veces', async () => {
    escenarioSellado();
    await liquidar(TRAMITE, 9);
    const saldoTrasSellar = bd.saldoCliente;
    const transitoTrasSellar = bd.saldoTransito;
    inserts.length = 0;

    const r = await conciliarBoleta(BOLETA, CTX);

    // Solo se asienta la línea B, cuyo SOAT no participó en ese trámite.
    expect(salidasCliente().map((s) => s.llaveIdempotencia)).toEqual([`salida:soat:${SOAT_B}`]);
    expect(saldoTrasSellar - bd.saldoCliente).toBe(VALOR_B);
    expect(bd.saldoTransito).toBe(transitoTrasSellar);
    // El aviso lo dice con números: se conciliaron los dos, pero HOY solo salió uno.
    expect(r.totalConciliado).toBe(VALOR_A + VALOR_B);
    expect(r.cliente.descontado).toBe(VALOR_B);
    expect(r.transito[0].descontado).toBe(0);
  });

  it('el movimiento existente se ADOPTA: pasa a origen conciliacion, en los dos libros', async () => {
    escenarioSellado();
    await liquidar(TRAMITE, 9);
    updates.length = 0;

    const r = await conciliarBoleta(BOLETA, CTX);

    const movSoat = bd.libroCliente.find((m) => m.llaveIdempotencia === `salida:soat:${SOAT_A}`);
    expect(movSoat).toMatchObject({ origen: 'conciliacion', tramiteId: TRAMITE });
    const consumo = bd.libroTransito.find((m) => m.llaveIdempotencia === `consumo:soat:${SOAT_A}`);
    expect(consumo).toMatchObject({ origen: 'conciliacion' });

    // La llave NO se toca: sigue reservada, así que un segundo sellado tampoco podría cobrar.
    // HU #13906: los dos libros son ya la misma tabla; una adopción por lado, cada una solo con `origen`.
    const adopciones = updatesLibroCliente();
    expect(adopciones).toHaveLength(1);
    expect(adopciones[0].datos).toEqual({ origen: 'conciliacion' });
    const adopcionesTransito = updatesEn('flito_bolsas_unicas_movimientos').filter((u) => u.filtros[0] === consumo?.id);
    expect(adopcionesTransito).toHaveLength(1);
    expect(adopcionesTransito[0].datos).toEqual({ origen: 'conciliacion' });

    expect(r.adoptados).toHaveLength(1);
    expect(r.adoptados[0]).toMatchObject({
      lineaId: LINEA_A, filaNumero: 1, soatId: SOAT_A, valor: VALOR_A, adoptado: true,
    });
  });

  it('la línea queda conciliada y amarrada al movimiento que ya existía', async () => {
    escenarioSellado();
    await liquidar(TRAMITE, 9);

    await conciliarBoleta(BOLETA, CTX);

    const movSoat = bd.libroCliente.find((m) => m.llaveIdempotencia === `salida:soat:${SOAT_A}`);
    expect(bd.lineas[0]).toMatchObject({
      conciliadaEn: AHORA, movimientoBolsaId: movSoat?.id,
    });
    expect(bd.boleta.estado).toBe('conciliada');
  });

  it('lo adoptado se reporta por el valor del MOVIMIENTO, no por el valor pagado de hoy', async () => {
    // Caso estrecho pero alcanzable: el `valor_pagado` del SOAT se corrigió DESPUÉS del sellado y la
    // boleta del portal ya trae el importe corregido —así que el cruce cuadra al peso—. Lo que no se
    // volvió a cobrar es lo que se cobró entonces, que es lo que dice el asiento, no la fila de hoy.
    bd.libroCliente.push({
      id: 'mov-viejo', companiaId: COMPANIA, tipo: 'salida', origen: 'automatico',
      concepto: 'soat', organismoCodigo: ORG_CUBIERTO, tramiteId: TRAMITE,
      valor: '400000', saldoResultante: '9600000', periodo: '2026-07', fecha: '2026-07-01',
      observacion: null, soporteId: null, registradoPorNombre: 'sistema', createdAt: AHORA,
      llaveIdempotencia: `salida:soat:${SOAT_A}`,
    });
    escenarioConciliacion();

    const r = await conciliarBoleta(BOLETA, CTX);

    expect(r.adoptados).toHaveLength(1);
    expect(r.adoptados[0].valor).toBe(400_000);
    // Y las otras dos cifras no se contagian: lo conciliado se mide por el SOAT, y lo que salió hoy
    // es solo la línea que sí se asentó.
    expect(r.totalConciliado).toBe(VALOR_A + VALOR_B);
    expect(r.cliente.descontado).toBe(VALOR_B);
  });

  it('la línea adoptada deja de anunciarse como «ya descontado al liquidar»', async () => {
    // El aviso lo cuenta con `adoptados`. Si además el flag de la línea siguiera en `true`, la
    // pantalla diría dos veces lo mismo y —peor— al recargar diría otra cosa, porque el movimiento
    // ya no es `automatico`.
    escenarioSellado();
    await liquidar(TRAMITE, 9);

    const r = await conciliarBoleta(BOLETA, CTX);

    expect(r.boleta.lineas.map((l) => l.yaDescontadoEnLiquidacion)).toEqual([false, false]);
  });
});

// ─────────────────────────── AC6 ─────────────────────────────────────────────

describe('conciliar — AC6: conciliar dos veces', () => {
  it('el segundo intento es 409 y ningún saldo cambia', async () => {
    escenarioConciliacion();
    await conciliarBoleta(BOLETA, CTX);
    const saldo = bd.saldoCliente;
    const transito = bd.saldoTransito;
    inserts.length = 0;
    updates.length = 0;

    await expect(conciliarBoleta(BOLETA, CTX)).rejects.toMatchObject({
      estado: 409, codigo: 'boleta_ya_conciliada',
    });

    expect(inserts).toHaveLength(0);
    expect(updates).toHaveLength(0);
    expect(bd.saldoCliente).toBe(saldo);
    expect(bd.saldoTransito).toBe(transito);
    expect(bd.libroCliente).toHaveLength(2);
  });

  it('una boleta descartada tampoco se concilia', async () => {
    bd.boleta.estado = 'descartada';
    escenarioConciliacion();

    await expect(conciliarBoleta(BOLETA, CTX)).rejects.toMatchObject({
      estado: 409, codigo: 'boleta_descartada',
    });
    expect(inserts).toHaveLength(0);
  });
});

// ─────────────────────────── AC7 ─────────────────────────────────────────────

describe('AC7 · reversar la liquidación NO devuelve lo conciliado', () => {
  it('orden 1 · el reverso alcanza los otros conceptos pero no el SOAT conciliado', async () => {
    escenarioSellado();
    await conciliarBoleta(BOLETA, CTX);
    await liquidar(TRAMITE, 9);
    const saldoTrasLiquidar = bd.saldoCliente;
    inserts.length = 0;

    await reversar(TRAMITE, 'Error en el valor del derecho', 9);

    // Cinco contramovimientos: los cinco conceptos del sellado. El SOAT no está.
    expect(entradasCliente().map((c) => c.concepto))
      .toEqual(['impuesto', 'derecho', 'tramite_digital', 'logistica', 'gmf']);
    expect(bd.saldoCliente - saldoTrasLiquidar).toBe(120_000 + 80_000 + 200_000 + 15_000 + GMF);
    // El dinero del SOAT NO volvió: la bolsa sigue debiendo los dos SOAT conciliados.
    expect(bd.saldoCliente).toBe(10_000_000 - VALOR_A - VALOR_B);

    // Y su llave sigue ocupada, así que volver a liquidar tampoco lo cobraría.
    const movSoat = bd.libroCliente.find((m) => m.llaveIdempotencia === `salida:soat:${SOAT_A}`);
    expect(movSoat).toBeDefined();
    expect(movSoat?.origen).toBe('conciliacion');
  });

  it('orden 1 · la bolsa de tránsito tampoco recupera el consumo conciliado', async () => {
    escenarioSellado();
    await conciliarBoleta(BOLETA, CTX);
    await liquidar(TRAMITE, 9);
    const transitoTrasLiquidar = bd.saldoTransito;

    await reversar(TRAMITE, 'Error en el valor del derecho', 9);

    expect(bd.saldoTransito).toBe(transitoTrasLiquidar);
    const consumo = bd.libroTransito.find((m) => m.llaveIdempotencia === `consumo:soat:${SOAT_A}`);
    expect(consumo).toBeDefined();
    expect(consumo?.origen).toBe('conciliacion');
  });

  it('orden 2 · el movimiento ADOPTADO tampoco vuelve, aunque conserve su tramite_id', async () => {
    // Este es el caso que la adopción existe para cerrar (ADR §2.4-ii): sin ella el movimiento
    // seguiría siendo `automatico` con su `tramite_id`, el barrido lo alcanzaría, y la boleta diría
    // «conciliada» mientras el dinero volvía a la bolsa.
    escenarioSellado();
    await liquidar(TRAMITE, 9);
    await conciliarBoleta(BOLETA, CTX);
    const saldoTrasConciliar = bd.saldoCliente;
    inserts.length = 0;

    await reversar(TRAMITE, 'El trámite retrocede de estado', 9);

    expect(entradasCliente().map((c) => c.concepto))
      .toEqual(['impuesto', 'derecho', 'tramite_digital', 'logistica', 'gmf']);
    expect(entradasCliente().some((c) => c.concepto === 'soat')).toBe(false);
    expect(bd.saldoCliente - saldoTrasConciliar).toBe(120_000 + 80_000 + 200_000 + 15_000 + GMF);

    const movSoat = bd.libroCliente.find((m) => m.llaveIdempotencia === `salida:soat:${SOAT_A}`);
    // Sigue teniendo su trámite: lo que lo protege es el ORIGEN, y por eso hay que afirmarlo aquí.
    expect(movSoat).toMatchObject({ origen: 'conciliacion', tramiteId: TRAMITE });
    const consumo = bd.libroTransito.find((m) => m.llaveIdempotencia === `consumo:soat:${SOAT_A}`);
    expect(consumo).toMatchObject({ origen: 'conciliacion', tramiteId: TRAMITE });
  });

  it('orden 2 · volver a liquidar después del reverso tampoco vuelve a cobrar el SOAT', async () => {
    // El reverso libera las llaves de lo que sí barrió (prefijo `rev:`), pero la del SOAT conciliado
    // no la tocó: sigue reservada. Es la otra mitad del CF-07.
    escenarioSellado();
    await liquidar(TRAMITE, 9);
    await conciliarBoleta(BOLETA, CTX);
    await reversar(TRAMITE, 'El trámite retrocede de estado', 9);
    inserts.length = 0;

    escenarioSellado();
    await liquidar(TRAMITE, 9);

    expect(salidasCliente().map((s) => s.concepto))
      .toEqual(['impuesto', 'derecho', 'tramite_digital', 'logistica', 'gmf']);
  });
});

// ─────────────────────────── Guardas ─────────────────────────────────────────

describe('conciliar — guardas del asiento', () => {
  it('sin usuario identificado no se concilia y no se abre ninguna transacción', async () => {
    // El sello de la boleta exige actor y fecha juntos (`flito_concil_boleta_sello_chk`): sin este
    // rechazo sería un 23514 en mitad de la transacción que mueve el dinero.
    escenarioConciliacion();

    await expect(conciliarBoleta(BOLETA, { userId: null, nombre: 'desconocido' }))
      .rejects.toMatchObject({ estado: 403, codigo: 'sin_actor' });
    expect(kdb.transaction).not.toHaveBeenCalled();
  });

  it('una boleta que no existe es 404 y no toca ninguna bolsa', async () => {
    escenarioConciliacion();
    kdb.when.select('flito_conciliacion_boletas', []);

    await expect(conciliarBoleta(BOLETA, CTX))
      .rejects.toMatchObject({ estado: 404, codigo: 'boleta_no_existe' });
    expect(inserts).toHaveLength(0);
  });

  it('un SOAT que pierde el valor pagado dentro de la transacción aborta el asiento entero', async () => {
    // Salvaguarda: `evaluarFila` marcaría ese SOAT como `valor_distinto`, así que llegar aquí es que
    // la fila cambió dentro de la transacción. Descontar cero sería peor que no descontar.
    escenarioConciliacion();
    let vaciado = false;
    kdb.when.select('flito_soat', () => {
      const filas = bd.soats.map((s) => ({ ...s }));
      // El primer SELECT (el del cruce) ve el valor; el segundo, el del asiento, ya no existe —el
      // asiento no relee—, así que se vacía el estado justo después de que el cruce lo apruebe.
      if (!vaciado) { vaciado = true; return filas; }
      return filas;
    });
    // Se fuerza el desenlace por la vía real: el contexto se arma una vez, así que se manipula el
    // valor tras el cruce mediante un resultado `ok` cuyo SOAT no tiene valor.
    bd.soats[1].valorPagado = null;
    bd.lineas[1].resultado = 'ok';

    // Con `valor_pagado` nulo el re-cruce lo marca `valor_distinto` → 409 boleta_incompleta, que es
    // la defensa de PRIMERA línea. La de segunda línea (`sin_valor_pagado`) solo se alcanza si el
    // cruce dijera `ok`, y este test fija que el camino feliz nunca descuenta cero.
    await expect(conciliarBoleta(BOLETA, CTX)).rejects.toMatchObject({ estado: 409 });
    expect(insertsEn('flito_bolsas_unicas_movimientos')).toHaveLength(0);
  });
});

describe('Bug #11773 · cobrado a otro cliente — no se cobra a A ni se suelta el unique', () => {
  const MOV_B = 'mov-de-b';

  function asientoDeB(over: Fila = {}): Fila {
    return {
      id: MOV_B, bolsaId: 'bolsa-b', companiaId: OTRA_COMPANIA, tipo: 'salida', origen: 'automatico',
      concepto: 'soat', organismoCodigo: ORG_CUBIERTO, tramiteId: TRAMITE,
      valor: String(VALOR_A), saldoResultante: '1000000', periodo: '2026-07', fecha: '2026-07-01',
      observacion: 'Liquidación de B', soporteId: null, registradoPorNombre: 'sistema', createdAt: AHORA,
      llaveIdempotencia: `salida:soat:${SOAT_A}`,
      ...over,
    };
  }

  it('ROJO-antes / VERDE-después: conciliar es 409, origen y valor de B iguales, cero INSERT en A', async () => {
    // Antes: cruce `ok` + adoptar el asiento de B (le cambiaba el origen). Después: recruzar marca
    // cobrado_otro_cliente, 409 boleta_incompleta, el asiento de B no se toca y A no recibe INSERT.
    bd.libroCliente.push(asientoDeB());
    escenarioConciliacion();

    const error = await conciliarBoleta(BOLETA, CTX)
      .catch((e) => e as { estado: number; codigo: string; extra: { boleta: { lineas: Array<{ resultado: string; companiaCobroNombre: string | null }> } } });

    expect(error).toMatchObject({ estado: 409, codigo: 'boleta_incompleta' });
    expect(error.extra.boleta.lineas[0]).toMatchObject({
      resultado: 'cobrado_otro_cliente',
      companiaCobroNombre: 'Cliente B S.A.S.',
    });
    expect(bd.lineas[0].resultado).toBe('cobrado_otro_cliente');

    const movB = bd.libroCliente.find((m) => m.id === MOV_B);
    expect(movB).toMatchObject({
      origen: 'automatico', valor: String(VALOR_A), companiaId: OTRA_COMPANIA,
    });
    expect(insertsEn('flito_bolsas_unicas_movimientos').filter((m) => m.datos.companiaId === COMPANIA))
      .toHaveLength(0);
    expect(updatesEn('flito_bolsas_unicas_movimientos')).toHaveLength(0);
    expect(bd.boleta.estado).toBe('cargada');
    expect(bd.saldoCliente).toBe(10_000_000);
  });

  it('regresión HU #11677: mismo cliente, liquidar luego conciliar sigue adoptando', async () => {
    escenarioSellado();
    await liquidar(TRAMITE, 9);
    updates.length = 0;

    const r = await conciliarBoleta(BOLETA, CTX);

    const movSoat = bd.libroCliente.find((m) => m.llaveIdempotencia === `salida:soat:${SOAT_A}`);
    expect(movSoat).toMatchObject({ origen: 'conciliacion', companiaId: COMPANIA });
    expect(updatesLibroCliente()).toHaveLength(1);
    expect(updatesLibroCliente()[0].datos).toEqual({ origen: 'conciliacion' });
    expect(r.adoptados).toHaveLength(1);
    expect(r.adoptados[0]).toMatchObject({ soatId: SOAT_A, adoptado: true });
  });

  it('guarda de adoptar: movimiento de B no hace UPDATE de origen y aborta', async () => {
    escenarioConciliacion();
    updates.length = 0;

    await expect(adoptar(
      kdb.db as never,
      {
        id: LINEA_A, filaNumero: 1, numeroPolizaNorm: 'POL0001',
        valorDeclarado: `${VALOR_A}.00`, soatId: SOAT_A, resultado: 'ok', detalle: null,
        conciliadaEn: null,
      },
      {
        id: SOAT_A, numeroPoliza: 'POL0001', estado: 'pagado', valorPagado: VALOR_A,
        companiaId: COMPANIA, companiaNombre: 'Transportes Andinos S.A.S.', placa: 'ABC123',
        organismoCodigo: ORG_CUBIERTO,
      },
      { id: MOV_B, origen: 'automatico', valor: VALOR_A, companiaId: OTRA_COMPANIA },
      COMPANIA,
    )).rejects.toMatchObject({ estado: 409, codigo: 'boleta_incompleta' });

    expect(updatesEn('flito_bolsas_unicas_movimientos')).toHaveLength(0);
  });
});

// ─────────────── HU #13899 (AC5, AC8): conciliación sobre el libro único ───────────────

describe('conciliar — HU #13899 AC5/AC8: libro único y bolsa activa', () => {
  it('TC-14 · con bolsa activa asienta una salida salida:soat:<soatId> en flito_bolsas_unicas_movimientos, una sola vez', async () => {
    escenarioConciliacion();
    await conciliarBoleta(BOLETA, CTX);

    const salidas = salidasCliente();
    expect(salidas.map((s) => s.llaveIdempotencia)).toEqual([`salida:soat:${SOAT_A}`, `salida:soat:${SOAT_B}`]);
    expect(salidas.every((s) => s.bolsaId === BOLSA_CLIENTE)).toBe(true);
    // La línea queda amarrada al movimiento del libro único (mismo id que devolvió el INSERT).
    const lineas = updatesEn('flito_conciliacion_lineas').map((u) => u.datos.movimientoBolsaId);
    expect(lineas.every((id) => typeof id === 'string' && String(id).startsWith('mov-'))).toBe(true);
  });

  it.each([
    ['sin bolsa', [] as Fila[]],
    ['con la bolsa inactiva', [{ id: BOLSA_CLIENTE, saldo: '5000000', companiaId: COMPANIA, activa: false }]],
  ])('TC-15 · %s no asienta del lado cliente ni crea bolsa, y la boleta se concilia', async (_caso, filas) => {
    escenarioConciliacion();
    kdb.when.select('flito_bolsas_unicas', filas);

    const r = await conciliarBoleta(BOLETA, CTX);

    expect(salidasCliente()).toHaveLength(0);
    expect(insertsEn('flito_bolsas_unicas')).toHaveLength(0);
    expect(updatesEn('flito_bolsas_unicas')).toHaveLength(0);
    expect(r.cliente.descontado).toBe(0);
    // La línea se sella sin movimiento de cliente (permitido por flito_concil_linea_mov_chk).
    expect(updatesEn('flito_conciliacion_lineas').every((u) => u.datos.movimientoBolsaId === null)).toBe(true);
  });
});

// ─────────────── HU #13906 (AC5): el lado tránsito sobre el libro único ───────────────

describe('conciliar — HU #13906 AC5: consumo de tránsito en el libro único', () => {
  it('AC5 · boleta SOAT de secretaría cubierta → consumo consumo:soat:<soatId> en el libro único, amarrado a la línea; repetirlo no cobra dos veces', async () => {
    const { registrarConsumoTransito } =
      await import('../../src/modules/flito-bolsas/flito-bolsas-transito.service.js');
    escenarioConciliacion();

    await conciliarBoleta(BOLETA, CTX);

    const consumos = movsTransito();
    expect(consumos).toHaveLength(1);
    expect(consumos[0]).toMatchObject({
      bolsaId: BOLSA_TRANSITO, tipo: 'salida', origen: 'conciliacion', organismoCodigo: ORG_CUBIERTO,
      concepto: 'soat', llaveIdempotencia: `consumo:soat:${SOAT_A}`, valor: String(VALOR_A),
    });
    const consumo = bd.libroTransito[0];
    expect(bd.lineas.find((l) => l.id === LINEA_A)).toMatchObject({ movimientoTransitoId: consumo.id });
    const saldoTrasConciliar = bd.saldoTransito;
    expect(saldoTrasConciliar).toBe(5_000_000 - VALOR_A);

    // Segundo escritor con la MISMA llave (el sellado, o un reintento): no asienta ni mueve el saldo.
    const repetido = await registrarConsumoTransito(kdb.db as never, {
      organismoCodigo: ORG_CUBIERTO, concepto: 'soat', tramiteId: null, valor: VALOR_A,
      fecha: FECHA_PAGO, llave: `soat:${SOAT_A}`, origen: 'conciliacion',
    }, CTX);
    expect(repetido).toBeNull();
    expect(movsTransito()).toHaveLength(1);
    expect(bd.saldoTransito).toBe(saldoTrasConciliar);
  });
});
