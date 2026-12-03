// FLITO SOAT — la verificación diaria de vigencia, restaurada como proceso aparte (Épica #14596, bloque 6, D2).
//
// Parte del test anterior a la Épica (`git show 6c6c079c^:…/flito-soat-vigencia.cron.test.ts`, HU #12095 y
// #12096), con su harness de tiempo (reloj falso en UTC, `TZ=UTC`) y su tabla de corridas simulada con las
// reglas de PostgreSQL, recortado a lo que cambia en el bloque 6:
//
//   · apagado no corre ni pide el candado; interruptor ilegible → falla cerrado;
//   · la hora configurada de la VIGENCIA abre la ventana (no la del detector, que ni se lee);
//   · reintento horario;
//   · apagar a mitad → `debeSeguir` relee el interruptor de la vigencia (el corte por tanda lo prueba el
//     recorrido, `flito-soat-vigencia.recorrido.test.ts`);
//   · escribe en `flito_soat_vigencia_corridas` y NO en `flito_soat_verificacion_corridas`;
//   · censo de vigencia, sin marca de adquirido;
//   · el mismo candado que el detector.
//
// La lógica temporal (`decidirCorrida`, `ahoraEnBogota`) es la del detector y la cubre su propio test.

import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { crearEspia } from '../helpers/espia-drizzle.js';

/** El nombre real de la tabla de drizzle; `''` si lo que llega no es una tabla. */
function nombreDeTabla(tbl: unknown): string {
  try { return getTableName(tbl as never); } catch { return ''; }
}

// ── El huso del PROCESO, fijado a UTC para todo este archivo ────────────────────────────────────
//
// Lo que se verifica aquí es que la hora del negocio salga de `Intl`/`America/Bogota` y no del reloj
// del proceso (RN-D4). En una máquina en `-05` las dos coinciden y el aserto no distingue nada: el
// archivo entero pasa a ser un control positivo vacío. Se fija UTC —el huso del contenedor y el de
// CI— antes de importar el cron, para que la garantía no dependa de dónde se corra la suite.
//
// Node re-lee `process.env.TZ` en cada `Date` a partir de la v16, así que basta con asignarlo aquí;
// se restaura al terminar porque con `fileParallelism: false` el proceso se reutiliza entre archivos
// y el huso no es nuestro para cambiárselo a los demás specs.
const TZ_ORIGINAL = process.env.TZ;
process.env.TZ = 'UTC';
afterAll(() => {
  if (TZ_ORIGINAL === undefined) delete process.env.TZ;
  else process.env.TZ = TZ_ORIGINAL;
});

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({
  db: kdb.db,
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));

/** El candado se mockea para ejercer las dos ramas: el proceso que gana y el que no (D3). */
const withLockMock = vi.fn(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
vi.mock('../../src/shared/utils/lock.js', () => ({
  withLock: (n: string, t: number, fn: () => Promise<unknown>) => withLockMock(n, t, fn),
  acquireLock: vi.fn(),
  releaseLock: vi.fn(),
}));

interface Llamada { dia: string; intento: number; ts: string }
const llamadas: Llamada[] = [];
/**
 * Lo que devuelve el recorrido. Se declara PARCIAL y el mock rellena el resto: `cambiaron` y
 * `motivos` los añadió la HU #12096 y ningún test del andamiaje afirma sobre ellos —de este archivo
 * lo que se prueba es el TIEMPO—, así que obligarlos en cada literal sería ruido que además haría
 * ilegible qué conteo importa en cada caso.
 */
let respuesta: Partial<{
  considerados: number; verificados: number; pendientes: number; cambiaron: number;
  motivos: Record<string, number>;
}> = {};
let recorridoLanza: Error | null = null;
/** Si está puesto, el recorrido se queda esperando aquí: simula un intento en vuelo. */
let bloqueo: Promise<void> | null = null;
/** Se avisa en cuanto el recorrido ENTRA, que es el punto en el que la escritura de entrada ya ocurrió. */
let avisarEntrada: (() => void) | null = null;

/**
 * El recorrido es el punto de extensión de la HU #12096 y aquí se mockea: esta HU entrega el
 * andamiaje, no el recorrido. Se registra el instante de cada llamada porque la cadencia horaria del
 * AC6 se afirma sobre ESO y no sobre el número de llamadas.
 *
 * El control del bloqueo va por variables y NO por `mockImplementationOnce`: con `retry: 1` en la
 * configuración de vitest, una implementación de un solo uso que no se consume sobrevive al test y
 * se la come el siguiente.
 */
const recorrerMock = vi.fn(async (p: { dia: string; intento: number }, _o?: OpcionesRecorrido) => {
  llamadas.push({ ...p, ts: new Date().toISOString() });
  avisarEntrada?.();
  if (bloqueo) await bloqueo;
  if (recorridoLanza) throw recorridoLanza;
  return { considerados: 0, verificados: 0, pendientes: 0, cambiaron: 0, motivos: {}, adquiridos: 0, ...respuesta };
});
interface OpcionesRecorrido {
  vehiculos?: unknown[]; marcarAdquirido?: boolean; debeSeguir?: () => Promise<boolean>; recursoAuditoria?: string;
}
const CENSO_FALSO = [{ soatId: 's-1', vin: 'VIN-SINTETICO', vehiculoId: 1, estadoVigencia: 'vigente', adquiridoEn: null }];
const leerCensoMock = vi.fn(async (_dia: string, _censo?: string) => CENSO_FALSO);
vi.mock('../../src/modules/flito-soat/flito-soat-vigencia.service.js', () => ({
  PRESUPUESTO_CORRIDA_MS: 40 * 60_000,
  recorrerVigenciaSoat: (p: { dia: string; intento: number }, o?: OpcionesRecorrido) => recorrerMock(p, o),
  leerCensoVigencia: (dia: string, censo?: string) => leerCensoMock(dia, censo),
}));
// El cron del detector (de donde salen las funciones puras y el candado) importa su recorrido; aquí no se usa.
vi.mock('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.service.js', () => ({
  recorrerDetectorAdquirido: vi.fn(),
}));

/** El interruptor de la VIGENCIA, controlable por test. `null` = la lectura revienta (falla cerrado). */
let configVigencia: { encendido: boolean; hora: string } | null = { encendido: true, hora: '00:10' };
const leerConfigVigenciaMock = vi.fn(async () => {
  if (!configVigencia) throw new Error('conexión caída');
  return configVigencia;
});
vi.mock('../../src/modules/flito-soat/flito-soat-vigencia.interruptor.service.js', () => ({
  HORA_VIGENCIA_POR_DEFECTO: '00:10',
  leerConfiguracionVigencia: () => leerConfigVigenciaMock(),
}));
/** El interruptor del DETECTOR: la vigencia nunca debe leerlo. */
const leerConfigDetectorMock = vi.fn(async () => ({ encendido: true, hora: '00:10' }));
vi.mock('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.interruptor.service.js', () => ({
  leerConfiguracionDetector: () => leerConfigDetectorMock(),
}));

const registros: unknown[][] = [];
const loggerFalso = {
  debug: (...a: unknown[]) => { registros.push(a); },
  info: (...a: unknown[]) => { registros.push(a); },
  warn: (...a: unknown[]) => { registros.push(a); },
  error: (...a: unknown[]) => { registros.push(a); },
  child: () => loggerFalso,
};
vi.mock('../../src/shared/logger.js', () => ({ logger: loggerFalso, loggerFor: () => loggerFalso }));

const RUTA_CRON = '../../src/modules/flito-soat/flito-soat-vigencia.cron.js';
const {
  latidoVigenciaSoat,
  leerEstadoDelDia,
  startSoatVigenciaCron,
  stopSoatVigenciaCron,
} = await import(RUTA_CRON);
const { ahoraEnBogota, NOMBRE_LOCK: NOMBRE_LOCK_DETECTOR } = await import(
  '../../src/modules/flito-adquirido-detector/flito-adquirido-detector.cron.js');
type EstadoDelDia = Awaited<ReturnType<typeof import('../../src/modules/flito-soat/flito-soat-vigencia.cron.js')['leerEstadoDelDia']>>;

const espia = crearEspia(kdb);

const TABLA_CORRIDAS = 'flito_soat_vigencia_corridas';
const TABLA_DETECTOR = 'flito_soat_verificacion_corridas';
/** Tablas sobre las que el cron intentó un `insert`, en orden. */
const insertados: string[] = [];

// ── La tabla de corridas, simulada con las reglas de PostgreSQL ─────────────────────────────────

interface FilaCorrida {
  dia: string; intento: number;
  iniciadaEn: Date; cerradaEn: Date | null;
  estado: string;
  total: number; verificados: number; cambiaron: number; fallidos: number;
  motivos: Record<string, number>;
}

/** Los DEFAULT de la 0334 (los mismos de la 0177): una fila insertada sin ellos nace así. */
const DEFECTOS: Omit<FilaCorrida, 'dia' | 'intento' | 'iniciadaEn'> = {
  cerradaEn: null, estado: 'en_curso', total: 0, verificados: 0, cambiaron: 0, fallidos: 0, motivos: {},
};

const tabla: FilaCorrida[] = [];

interface Upsert {
  valores: Record<string, unknown>;
  /** Columnas del `target`, por su nombre EN LA BASE. */
  llave: string[];
  set: Record<string, unknown>;
}
const upserts: Upsert[] = [];

/** Nombre de columna en la base -> clave del objeto de drizzle. Solo las de la llave. */
const CLAVE_DE: Record<string, 'dia' | 'intento'> = { dia: 'dia', intento: 'intento' };

/**
 * Aplica el upsert COMO LO HARÍA POSTGRES: busca el conflicto por las columnas del `target` que el
 * código declaró y, si lo encuentra, actualiza SOLO las columnas del `set`.
 *
 * Las dos mitades son asertos disfrazados de simulación:
 *
 *   · Tomar la llave del `target` REAL hace que un `target: corridas.dia` a secas colapse las cuatro
 *     corridas del día en una fila —y, en la primera escritura de un día nuevo, se lleve la del día
 *     anterior—, que es el mutante que esta HU viene a impedir. Con la llave escrita a mano aquí,
 *     ese mutante sobreviviría.
 *   · Actualizar solo el `set` hace que un cierre que reescribiera `iniciada_en` mueva el
 *     `proximoIntentoEn` derivado y ponga rojos los tests de cadencia.
 */
function aplicarUpsert(u: Upsert): void {
  const v = u.valores as Partial<FilaCorrida>;
  const i = tabla.findIndex((f) => u.llave.every((col) => {
    const k = CLAVE_DE[col];
    return k !== undefined && f[k] === v[k];
  }));
  if (i === -1) {
    tabla.push({ ...DEFECTOS, ...(v as FilaCorrida) });
    return;
  }
  Object.assign(tabla[i]!, u.set);
}

/**
 * Engancha `db.insert` sobre la tabla de corridas para capturar `values` + `onConflictDoUpdate`.
 *
 * El espía de `espia-drizzle` no mira `onConflictDoUpdate` —no lo necesitaba con el KV, donde el
 * target era la clave primaria y el `set` era el mismo objeto que los `values`—, así que este
 * envoltorio va ENCIMA del suyo: se instala después de `espia.reiniciar()` y delega en él.
 */
function instalarTablaCorridas(): void {
  const base = kdb.insert.getMockImplementation() as (t: unknown) => Record<string, unknown>;
  kdb.insert.mockImplementation((tbl: unknown) => {
    const chain = base(tbl);
    insertados.push(nombreDeTabla(tbl));
    if (nombreDeTabla(tbl) !== TABLA_CORRIDAS) return chain;

    const values0 = chain.values as (v: unknown) => Record<string, unknown>;
    chain.values = (v: Record<string, unknown>) => {
      const siguiente = values0(v);
      const occ0 = siguiente.onConflictDoUpdate as (o: unknown) => unknown;
      siguiente.onConflictDoUpdate = (o: { target?: unknown; set?: Record<string, unknown> }) => {
        const cols = (Array.isArray(o.target) ? o.target : [o.target])
          .map((c) => (c as { name?: string } | undefined)?.name)
          .filter((n): n is string => typeof n === 'string');
        const u: Upsert = { valores: v, llave: cols, set: o.set ?? {} };
        upserts.push(u);
        aplicarUpsert(u);
        return occ0(o);
      };
      return siguiente;
    };
    return chain;
  });
}

/**
 * Las DOS lecturas del cron, servidas de la tabla simulada.
 *
 * El agregado del día y la fila del último intento vuelven en el MISMO objeto: el mock enruta por
 * tabla y las dos consultas van a la misma. Que esto no distinga una de otra es sabido y no es
 * silencioso — lo que ata cada consulta a su forma (el agregado sin `GROUP BY`, la lectura por llave
 * exacta) se comprueba sobre el SQL renderizado en `flito-soat-vigencia.corridas.test.ts`. Aquí lo
 * que se prueba es que el estado del día SOBREVIVE, que es el AC5.
 */
function registrarCorridasPersistentes(): void {
  kdb.when.select(TABLA_CORRIDAS, () => {
    const dia = espia.filtros().find((v) => /^\d{4}-\d{2}-\d{2}$/.test(v));
    if (dia === undefined) return [];
    const delDia = tabla.filter((f) => f.dia === dia);
    // Un agregado sin GROUP BY sobre un día sin filas devuelve UNA fila con `max` nulo y `count` 0,
    // no cero filas. Simularlo mal haría que `leerEstadoDelDia` pareciera correcto por el camino
    // equivocado.
    if (delDia.length === 0) return [{ ultimoIntento: null, verificados: null, corridas: 0 }];
    const ultimo = delDia.reduce((a, b) => (b.intento > a.intento ? b : a));
    return [{
      ultimoIntento: ultimo.intento,
      verificados: delDia.reduce((s, f) => s + f.verificados, 0),
      corridas: delDia.length,
      estado: ultimo.estado,
      fallidos: ultimo.fallidos,
      iniciadaEn: ultimo.iniciadaEn,
      cerradaEn: ultimo.cerradaEn,
    }];
  });
}

/**
 * El estado del día tal como lo LEERÍA el cron: no el payload que se escribió.
 *
 * Es a propósito más caro que mirar el último insert. Lo que interesa afirmar es el `EstadoDelDia`
 * reconstruido —con `proximoIntentoEn` DERIVADO de `iniciada_en` y `verificados` SUMADOS sobre el
 * día—, que es lo que `decidirCorrida` consume. Mirar el payload dejaría sin comprobar justamente
 * las dos operaciones que la HU #12096 añadió.
 */
async function persistido(dia?: string): Promise<NonNullable<EstadoDelDia> | null> {
  return await leerEstadoDelDia(dia ?? ahoraEnBogota().dia);
}

/** Instante UTC. Bogotá es UTC-5 todo el año (Colombia no tiene horario de verano). */
function enUtc(iso: string): void {
  vi.setSystemTime(Date.parse(iso));
}

beforeEach(() => {
  kdb.reset();
  espia.reiniciar();
  // ENCIMA del espía y después de él: delega en su `values` para no perder lo que registra.
  instalarTablaCorridas();
  registrarCorridasPersistentes();
  tabla.length = 0;
  upserts.length = 0;
  insertados.length = 0;
  configVigencia = { encendido: true, hora: '00:10' };
  leerConfigVigenciaMock.mockClear();
  leerConfigDetectorMock.mockClear();
  leerCensoMock.mockClear();
  withLockMock.mockReset();
  withLockMock.mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
  recorrerMock.mockClear();
  llamadas.length = 0;
  registros.length = 0;
  respuesta = {};
  recorridoLanza = null;
  bloqueo = null;
  avisarEntrada = null;
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});


// ─────────────────────────────── Interruptor propio (RN-D6/RN-D7) ───────────────────────────────

describe('RN-D6 — el interruptor de la VIGENCIA decide en cada disparo', () => {
  it('apagado: en la ventana no corre, no pide el candado, no consulta y lo dice una sola vez', async () => {
    configVigencia = { encendido: false, hora: '00:10' };
    enUtc('2026-12-03T05:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'interruptor_apagado' });
    enUtc('2026-12-03T05:15:00Z');
    await latidoVigenciaSoat();

    expect(withLockMock).not.toHaveBeenCalled();
    expect(recorrerMock).not.toHaveBeenCalled();
    expect(insertados).toEqual([]);
    expect(registros.filter((r) => String(r[1]).includes('APAGADA'))).toHaveLength(1);
  });

  it('interruptor ilegible → falla cerrado: no corre ni pide el candado, y lo registra como error', async () => {
    configVigencia = null;
    enUtc('2026-12-03T05:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'interruptor_ilegible' });
    expect(withLockMock).not.toHaveBeenCalled();
    expect(recorrerMock).not.toHaveBeenCalled();
    expect(registros.some((r) => String(r[1]).includes('falla cerrado'))).toBe(true);
  });

  it('la hora configurada de la vigencia abre la ventana: con 02:00, a las 00:10 no corre y a las 02:00 sí', async () => {
    configVigencia = { encendido: true, hora: '02:00' };
    enUtc('2026-12-03T05:10:00Z'); // 00:10 Bogotá
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
    enUtc('2026-12-03T07:00:00Z'); // 02:00 Bogotá
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(llamadas).toEqual([{ dia: '2026-12-03', intento: 1, ts: '2026-12-03T07:00:00.000Z' }]);
  });

  it('no lee el interruptor ni la hora del DETECTOR', async () => {
    enUtc('2026-12-03T05:10:00Z');
    await latidoVigenciaSoat();
    expect(recorrerMock).toHaveBeenCalledTimes(1);
    expect(leerConfigVigenciaMock).toHaveBeenCalled();
    expect(leerConfigDetectorMock).not.toHaveBeenCalled();
  });

  it('start programa el latido siempre (sin variable de entorno) y stop lo detiene', () => {
    startSoatVigenciaCron();
    expect(registros.some((r) => String(r[1]).includes('programada'))).toBe(true);
    stopSoatVigenciaCron();
    expect(registros.some((r) => String(r[1]).includes('detenida'))).toBe(true);
  });
});

// ────────────────────────────── Recorrido: censo, marca y apagado ───────────────────────────────

describe('D1/D2 — el recorrido de la vigencia', () => {
  it('toma el censo de VIGENCIA, no marca adquirido y audita sobre su tabla de corridas', async () => {
    enUtc('2026-12-03T05:10:00Z');
    await latidoVigenciaSoat();
    expect(leerCensoMock).toHaveBeenCalledWith('2026-12-03', 'vigencia');
    const opciones = recorrerMock.mock.calls[0]![1]!;
    expect(opciones.vehiculos).toBe(CENSO_FALSO);
    expect(opciones.marcarAdquirido).toBe(false);
    expect(opciones.recursoAuditoria).toBe('flito_soat_vigencia_corridas');
  });

  it('apagar a mitad: `debeSeguir` relee el interruptor de la VIGENCIA (ilegible = no sigue)', async () => {
    enUtc('2026-12-03T05:10:00Z');
    await latidoVigenciaSoat();
    const { debeSeguir } = recorrerMock.mock.calls[0]![1]!;
    expect(debeSeguir).toBeTypeOf('function');
    expect(await debeSeguir!()).toBe(true);
    configVigencia = { encendido: false, hora: '00:10' };
    expect(await debeSeguir!()).toBe(false);
    configVigencia = null;
    expect(await debeSeguir!()).toBe(false);
    expect(leerConfigDetectorMock).not.toHaveBeenCalled();
  });

  it('el apagado a mitad deja pendientes y el día con reintento; el siguiente latido ya no corre', async () => {
    respuesta = { considerados: 40, verificados: 20, pendientes: 20, motivos: { apagado: 20 } };
    enUtc('2026-12-03T05:10:00Z');
    await latidoVigenciaSoat();
    expect(await persistido()).toMatchObject({ estado: 'en_curso', intentos: 1, pendientes: 20 });
    configVigencia = { encendido: false, hora: '00:10' };
    enUtc('2026-12-03T06:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'interruptor_apagado' });
    expect(recorrerMock).toHaveBeenCalledTimes(1);
  });
});

// ───────────────────────────────────── Tabla propia ─────────────────────────────────────────────

describe('D2 — escribe en flito_soat_vigencia_corridas, nunca en la tabla del detector', () => {
  it('entrada y cierre del intento van a su tabla; ningún insert a flito_soat_verificacion_corridas', async () => {
    respuesta = { considerados: 9, verificados: 9, pendientes: 0 };
    enUtc('2026-12-03T05:10:00Z');
    await latidoVigenciaSoat();
    expect(upserts).toHaveLength(2);
    expect(insertados.filter((t) => t === TABLA_CORRIDAS)).toHaveLength(2);
    expect(insertados).not.toContain(TABLA_DETECTOR);
    expect(await persistido()).toMatchObject({ dia: '2026-12-03', estado: 'completa', intentos: 1, verificados: 9 });
    expect(tabla[0]).toMatchObject({ total: 9, verificados: 9, fallidos: 0 });
  });
});

// ─────────────────────────────── Reintento horario (CF-06) ──────────────────────────────────────

describe('CF-06 — reintento cada hora, tope de tres', () => {
  it('a los 55 minutos el reintento todavía no toca; a los 60, sí', async () => {
    respuesta = { considerados: 3, verificados: 1, pendientes: 2 };

    enUtc('2026-12-03T05:10:00Z');
    await latidoVigenciaSoat();
    expect(await persistido()).toMatchObject({
      estado: 'en_curso', intentos: 1, proximoIntentoEn: '2026-12-03T06:10:00.000Z',
    });

    enUtc('2026-12-03T06:05:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'reintento_no_vencido' });
    expect(recorrerMock).toHaveBeenCalledTimes(1);

    enUtc('2026-12-03T06:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'correr', intento: 2, motivo: 'reintento' });
    expect(recorrerMock).toHaveBeenCalledTimes(2);
    expect(llamadas.map((l) => l.intento)).toEqual([1, 2]);
  });

  it('un día entero con el RUNT caído: 4 ejecuciones a 00:10, 01:10, 02:10 y 03:10, y el día queda parcial', async () => {
    respuesta = { considerados: 10, verificados: 4, pendientes: 6 };
    const arranque = Date.parse('2026-12-03T05:00:00Z');
    for (let i = 0; i <= 8 * 12; i++) {
      vi.setSystemTime(arranque + i * 5 * 60_000);
      await latidoVigenciaSoat();
    }
    expect(llamadas.map((l) => l.ts)).toEqual([
      '2026-12-03T05:10:00.000Z', '2026-12-03T06:10:00.000Z', '2026-12-03T07:10:00.000Z', '2026-12-03T08:10:00.000Z',
    ]);
    expect(await persistido()).toMatchObject({ estado: 'parcial', intentos: 4, pendientes: 6, proximoIntentoEn: null });
  });
});

// ───────────────────────────────── Candado compartido (D3) ──────────────────────────────────────

describe('D3 — el mismo candado que el detector', () => {
  it('la corrida va dentro de withLock con el MISMO nombre que el detector (flito-soat-vigencia)', async () => {
    enUtc('2026-12-03T05:10:00Z');
    await latidoVigenciaSoat();
    expect(withLockMock).toHaveBeenCalledTimes(1);
    expect(withLockMock.mock.calls[0]![0]).toBe(NOMBRE_LOCK_DETECTOR);
    expect(withLockMock.mock.calls[0]![0]).toBe('flito-soat-vigencia');
    expect(withLockMock.mock.calls[0]![1]).toBeLessThan(60 * 60_000);
  });

  it('con el candado tomado (p. ej. por el detector) no consulta ni escribe nada, y lo registra', async () => {
    withLockMock.mockResolvedValue(null);
    enUtc('2026-12-03T05:10:00Z');
    await latidoVigenciaSoat();
    expect(recorrerMock).not.toHaveBeenCalled();
    expect(insertados).toEqual([]);
    expect(registros.some((r) => String(r[1]).includes('candado del RUNT'))).toBe(true);
  });
});
