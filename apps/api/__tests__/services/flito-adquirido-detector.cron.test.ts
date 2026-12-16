// FLITO SOAT — programación de la verificación diaria de vigencia (Feature #12075, HU #12095).
//
// Lo que se prueba es TIEMPO, y el tiempo se prueba moviendo el reloj: `vi.useFakeTimers` con
// `toFake: ['Date']` y `setSystemTime` sobre instantes UTC reales. Salvo el test unitario de
// `ahoraEnBogota`, ningún test le pasa la hora al cron: la lee del sistema, como en producción.
//
// Para que eso signifique algo, este archivo FIJA el huso del proceso en UTC (ver `TZ` abajo). Sin
// esa línea la garantía sería condicional: en una máquina en `-05` —que es donde se desarrolla— una
// implementación que leyera `getHours()` del proceso daría la misma hora que `America/Bogota` y
// pasaría los 29 tests, para romperse en el contenedor y en CI, que corren en UTC. Con `TZ=UTC` el
// reloj del proceso y el de Bogotá difieren siempre en 5 horas, así que atar la corrida al reloj del
// contenedor en vez de a `America/Bogota` (violar RN-D4) pone rojo este archivo en CUALQUIER máquina.
//
// Por orden de importancia:
//
//   1. **La hora es la de Colombia** (AC2). El contenedor corre en UTC: 00:10 de Bogotá son las
//      05:10 UTC. Se afirma sobre el instante UTC y sobre el DÍA, que a las 23:59 de Bogotá todavía
//      es el de ayer aunque en UTC ya sea el siguiente.
//   2. **El día no se repite** (AC5), y no se repite después de REINICIAR el proceso: el test vuelve
//      a importar el módulo con `resetModules` —memoria limpia— y la corrida sigue sin lanzarse
//      porque el estado se lee de la base.
//   3. **La cadencia del reintento** (AC6): un día completo de latidos de 5 minutos produce
//      exactamente 4 ejecuciones —00:10, 01:10, 02:10, 03:10— y ni una más. El cuarto reintento no
//      ocurre y el día se cierra como `parcial`.
//   4. **El candado** (AC4): la corrida entera va dentro, y la instancia que no lo obtiene no llama
//      al recorrido.
//   5. **El interruptor del sistema** (RN-D6, Épica #14596 bloque 3; reemplazó la puerta por env) y que
//      apagar el cron no deja un día colgado.
//   6. **Los logs no llevan PII** (AC7): se afirma sobre las CLAVES de todo lo logueado, no sobre
//      una línea elegida a mano. Y sobre los VALORES en el único punto por donde puede entrar texto
//      libre —el error del recorrido, que redactará la HU #12096—: una excepción con una placa en el
//      mensaje no debe dejar rastro de ella en ninguna línea.

//
// ── Qué cambió con la HU #12096, y qué NO ───────────────────────────────────────────────────────
//
// El estado del día dejó de vivir en `system_kv` y pasó a `flito_soat_verificacion_corridas`, con
// llave (día, intento). Lo que se movió en ESTE archivo es la SIMULACIÓN DE LA PERSISTENCIA —ahora
// hay una tabla falsa que respeta el `onConflictDoUpdate` real, `set` incluido— y nada más: los 29
// tests, sus instantes y sus asertos son los mismos. Que se pueda decir eso es justamente lo que la
// costura de `leerEstadoDelDia` / `guardarEstadoDelDia` prometía.
//
// La tabla falsa NO es un `chain` que devuelve lo que el test registró: aplica los upserts como los
// aplicaría PostgreSQL, tomando la llave del `target` que el código declara y actualizando SOLO las
// columnas del `set`. Es lo que hace que dos mutantes caros se pongan rojos aquí —un `target` con
// solo `dia` (que machacaría la corrida del día anterior, la deuda que esta HU cierra) y un `set` de
// cierre que reescriba `iniciada_en` (que haría derivar la cadencia horaria)— en vez de sobrevivir
// contra un mock que ignora los dos.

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

/** El candado se mockea para ejercer las dos ramas: la instancia que gana y la que no (AC4). */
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
/** Bloque 5: las opciones que el cron pasa al recorrido (avance y `debeSeguir`), del último llamado. */
let ultimasOpciones: { debeSeguir?: () => Promise<boolean>; avance?: unknown } | undefined;
const recorrerMock = vi.fn(async (p: { dia: string; intento: number }, o?: typeof ultimasOpciones) => {
  ultimasOpciones = o;
  llamadas.push({ ...p, ts: new Date().toISOString() });
  avisarEntrada?.();
  if (bloqueo) await bloqueo;
  if (recorridoLanza) throw recorridoLanza;
  return { considerados: 0, verificados: 0, pendientes: 0, cambiaron: 0, motivos: {}, ...respuesta };
});
// La corrida del cron es el DETECTOR (SOAT + cola de derechos). Se mockea el punto de entrada, no sus
// dos recorridos: el latido, el candado y los reintentos son lo que este archivo mide.
vi.mock('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.service.js', () => ({
  recorrerDetectorAdquirido: (p: { dia: string; intento: number }, o?: typeof ultimasOpciones) => recorrerMock(p, o),
}));

/**
 * El interruptor del sistema (RN-D6). Encendido por defecto para que el resto de la suite mida lo que
 * medía; los casos del interruptor lo apagan o lo hacen fallar. Por variable, no `mockImplementationOnce`
 * (ver la nota de `retry: 1` arriba).
 */
const interruptor = vi.hoisted(() => ({
  encendido: true as boolean, hora: '00:10', lanza: null as Error | null, lecturas: 0,
}));
vi.mock('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.interruptor.service.js', () => ({
  leerConfiguracionDetector: async () => {
    interruptor.lecturas++;
    if (interruptor.lanza) throw interruptor.lanza;
    return { encendido: interruptor.encendido, hora: interruptor.hora };
  },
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

const RUTA_CRON = '../../src/modules/flito-adquirido-detector/flito-adquirido-detector.cron.js';
const {
  MAX_REINTENTOS,
  abrirIntento,
  ahoraEnBogota,
  correrIntento,
  decidirCorrida,
  latidoVigenciaSoat,
  leerEstadoDelDia,
  stopAdquiridoDetectorCron,
} = await import(RUTA_CRON);
type EstadoDelDia = Awaited<ReturnType<typeof import('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.cron.js')['leerEstadoDelDia']>>;

const espia = crearEspia(kdb);

const TABLA_CORRIDAS = 'flito_soat_verificacion_corridas';

// ── La tabla de corridas, simulada con las reglas de PostgreSQL ─────────────────────────────────

interface FilaCorrida {
  dia: string; intento: number;
  iniciadaEn: Date; cerradaEn: Date | null;
  estado: string;
  total: number; verificados: number; cambiaron: number; fallidos: number;
  motivos: Record<string, number>;
  /** Bloque 5 (0333). */
  manual?: boolean; falloInterno?: boolean; adquiridos?: number | null; latidoEn?: Date | null;
}

/** Los DEFAULT de la 0177: una fila insertada sin ellos nace así, no con `undefined`. */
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
    if (delDia.length === 0) {
      return [{ ultimoIntento: null, verificados: null, corridas: 0, intentosAutomaticos: 0, anclaAutomatica: null }];
    }
    const ultimo = delDia.reduce((a, b) => (b.intento > a.intento ? b : a));
    // Bloque 5 (RN-D8): `count(*) FILTER (WHERE NOT manual)` y `max(iniciada_en) FILTER (WHERE NOT manual)`.
    const automaticas = delDia.filter((f) => !f.manual);
    const ancla = automaticas.reduce<Date | null>(
      (a, f) => (a === null || f.iniciadaEn.getTime() > a.getTime() ? f.iniciadaEn : a), null,
    );
    return [{
      ultimoIntento: ultimo.intento,
      verificados: delDia.reduce((s, f) => s + f.verificados, 0),
      corridas: delDia.length,
      intentosAutomaticos: automaticas.length,
      anclaAutomatica: ancla ? ancla.toISOString() : null,
      estado: ultimo.estado,
      fallidos: ultimo.fallidos,
      iniciadaEn: ultimo.iniciadaEn,
      cerradaEn: ultimo.cerradaEn,
    }];
  });
}

/** Upserts sobre la tabla de corridas, en orden. */
function escrituras(): Upsert[] {
  return upserts;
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
  withLockMock.mockReset();
  withLockMock.mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
  recorrerMock.mockClear();
  llamadas.length = 0;
  registros.length = 0;
  respuesta = {};
  recorridoLanza = null;
  bloqueo = null;
  avisarEntrada = null;
  ultimasOpciones = undefined;
  interruptor.encendido = true;
  interruptor.hora = '00:10';
  interruptor.lanza = null;
  interruptor.lecturas = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

// ─────────────────────────── AC2 — hora fija de Colombia sobre reloj UTC ────────────────────────

describe('AC2 — la hora es la de Bogotá, no la del contenedor', () => {
  it('el harness corre en UTC: el reloj del proceso y el de Bogotá NUNCA coinciden', () => {
    // Control del control. Si alguien quita el `TZ = 'UTC'` de arriba, todo lo que sigue puede
    // volverse verde vacío en una máquina en `-05`; esto lo cuenta antes de que pase.
    expect(process.env.TZ).toBe('UTC');
    const t = new Date('2026-09-04T05:10:00Z');
    expect(t.getHours()).toBe(5);            // el reloj del proceso
    expect(ahoraEnBogota(t).hora).toBe(0);   // el del negocio, cinco horas atrás
  });

  it('05:10 UTC son las 00:10 del día en Bogotá (y 04:59 UTC todavía es el día anterior)', () => {
    expect(ahoraEnBogota(new Date('2026-09-04T05:10:00Z')))
      .toMatchObject({ dia: '2026-09-04', hora: 0, minuto: 10 });
    // La frontera del día: en UTC ya es el 4, en Bogotá siguen siendo las 23:59 del 3.
    expect(ahoraEnBogota(new Date('2026-09-04T04:59:00Z')))
      .toMatchObject({ dia: '2026-09-03', hora: 23, minuto: 59 });
  });

  it('a las 00:10 de Bogotá la corrida arranca (intento 1, con el día de Bogotá)', async () => {
    enUtc('2026-09-04T05:10:00Z');
    const d = await latidoVigenciaSoat();

    expect(d).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(recorrerMock).toHaveBeenCalledTimes(1);
    expect(llamadas[0]).toMatchObject({ dia: '2026-09-04', intento: 1 });
  });

  it('a las 00:05 de Bogotá (antes del minuto 10) el latido no hace nada', async () => {
    enUtc('2026-09-04T05:05:00Z');
    const d = await latidoVigenciaSoat();

    expect(d).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
    expect(recorrerMock).not.toHaveBeenCalled();
    expect(withLockMock).not.toHaveBeenCalled();
    expect(escrituras()).toHaveLength(0);
  });

  it('a las 10:00 de Bogotá el latido no hace nada', async () => {
    enUtc('2026-09-04T15:00:00Z');
    const d = await latidoVigenciaSoat();

    expect(d).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
    expect(recorrerMock).not.toHaveBeenCalled();
    expect(withLockMock).not.toHaveBeenCalled();
  });

  it('a las 00:10 UTC (19:10 del día anterior en Bogotá) NO arranca: el reloj del contenedor no manda', async () => {
    enUtc('2026-09-04T00:10:00Z');
    const d = await latidoVigenciaSoat();

    expect(d).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
    expect(recorrerMock).not.toHaveBeenCalled();
  });

  it('dentro de la hora 0 pero ya corrida, el segundo latido del día no relanza', async () => {
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();
    expect(recorrerMock).toHaveBeenCalledTimes(1);

    enUtc('2026-09-04T05:40:00Z'); // 00:40 Bogotá, misma ventana
    const d = await latidoVigenciaSoat();

    expect(d).toEqual({ accion: 'esperar', motivo: 'dia_cerrado' });
    expect(recorrerMock).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────── RN-D7 — la hora de arranque es parametrizable ──────────────────────

describe('RN-D7 — la hora de arranque sale del interruptor', () => {
  it('hora 06:00: a las 05:55 de Bogotá no corre; a las 06:00 sí (intento 1)', async () => {
    interruptor.hora = '06:00';
    enUtc('2026-09-04T10:55:00Z'); // 05:55 Bogotá
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
    enUtc('2026-09-04T11:00:00Z'); // 06:00 Bogotá
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toMatchObject({ dia: '2026-09-04', intento: 1 });
  });

  it('hora 06:00: las 00:10 ya no arrancan nada', async () => {
    interruptor.hora = '06:00';
    enUtc('2026-09-04T05:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
    expect(recorrerMock).not.toHaveBeenCalled();
  });

  it('hora 06:00 con el RUNT caído: un día de latidos da 06:00, 07:00, 08:00 y 09:00, y ninguna más', async () => {
    interruptor.hora = '06:00';
    respuesta = { considerados: 10, verificados: 4, pendientes: 6 };
    const arranque = Date.parse('2026-09-04T05:00:00Z'); // 00:00 Bogotá
    for (let i = 0; i <= 14 * 12; i++) {
      vi.setSystemTime(arranque + i * 5 * 60_000);
      await latidoVigenciaSoat();
    }
    expect(llamadas.map((l) => l.ts)).toEqual([
      '2026-09-04T11:00:00.000Z', // 06:00 Bogotá — corrida inicial
      '2026-09-04T12:00:00.000Z', // 07:00 — reintento 1
      '2026-09-04T13:00:00.000Z', // 08:00 — reintento 2
      '2026-09-04T14:00:00.000Z', // 09:00 — reintento 3
    ]);
    expect(await persistido()).toMatchObject({ dia: '2026-09-04', estado: 'parcial', intentos: 4 });
  });

  it('la ventana dura una hora desde la hora configurada: 06:59 aún arranca, 07:00 ya no', async () => {
    interruptor.hora = '06:00';
    enUtc('2026-09-04T12:00:00Z'); // 07:00 Bogotá
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
    enUtc('2026-09-04T11:59:00Z'); // 06:59 Bogotá
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
  });

  it('cambiar la hora a una posterior cuando hoy ya corrió NO repite la corrida', async () => {
    respuesta = { considerados: 2, verificados: 2, pendientes: 0 };
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();
    interruptor.hora = '06:00';
    enUtc('2026-09-04T11:00:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'dia_cerrado' });
    expect(recorrerMock).toHaveBeenCalledTimes(1);
  });

  it('cambiar la hora a una que ya pasó, sin corrida hoy: arranque tardío solo dentro de su ventana de una hora', async () => {
    interruptor.hora = '06:00';
    enUtc('2026-09-04T11:20:00Z'); // 06:20 Bogotá: dentro de [06:00, 07:00)
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });

    tabla.length = 0; // otro día sin corrida, mismo reloj
    interruptor.hora = '03:00';
    enUtc('2026-09-04T11:25:00Z'); // 06:25 Bogotá: la ventana de las 03:00 ya cerró
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
  });

  it('decidirCorrida es pura y recibe la hora: por defecto la sembrada (00:10)', () => {
    const r = (hora: number, minuto: number) => ({ dia: '2026-09-04', hora, minuto, ms: 0 });
    expect(decidirCorrida(null, r(0, 10))).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(decidirCorrida(null, r(0, 10), '06:00')).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
    expect(decidirCorrida(null, r(6, 0), '06:00')).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(decidirCorrida(null, r(19, 59), '19:00')).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(decidirCorrida(null, r(20, 0), '19:00')).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
  });
});

// ─────────────────────────── AC5 — idempotencia del día, fuera de memoria ───────────────────────

describe('AC5 — la corrida del día no se repite, tampoco tras reiniciar el proceso', () => {
  it('el estado del día se PERSISTE (no es una variable): la corrida deja fila en la tabla de corridas', async () => {
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    // Las DOS escrituras del intento —entrada y cierre— van a la MISMA fila, y esa fila lleva el día
    // de Bogotá y el número de intento. Es lo que sustituye a la clave única del KV.
    expect(escrituras().length).toBeGreaterThan(0);
    for (const u of escrituras()) {
      expect(u.valores).toMatchObject({ dia: '2026-09-04', intento: 1 });
      // El `target` del upsert son las DOS columnas de la llave. Con solo `dia`, el cierre del
      // intento 2 machacaría la fila del 1 y —el día siguiente— la del día anterior.
      expect(u.llave).toEqual(['dia', 'intento']);
    }
    expect(tabla).toHaveLength(1);
    expect(await persistido()).toMatchObject({ dia: '2026-09-04', estado: 'completa', intentos: 1 });
  });

  it('reinicio dentro de la ventana → módulo recién importado (memoria limpia) y NO relanza', async () => {
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();
    expect(recorrerMock).toHaveBeenCalledTimes(1);

    // El reinicio: se tira el módulo y se vuelve a importar. Todo lo que viviera en una variable de
    // este archivo (banderas de «ya corrí hoy») nace de cero. Lo único que sobrevive es la base.
    vi.resetModules();
    const recargado = await import(RUTA_CRON);

    enUtc('2026-09-04T05:35:00Z'); // 00:35 Bogotá, todavía la ventana del mismo día
    const d = await recargado.latidoVigenciaSoat();

    expect(d).toEqual({ accion: 'esperar', motivo: 'dia_cerrado' });
    expect(recorrerMock).toHaveBeenCalledTimes(1);
    expect(withLockMock).toHaveBeenCalledTimes(1); // el del primer latido, no el del reinicio
  });

  it('al día SIGUIENTE sí vuelve a correr', async () => {
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    enUtc('2026-09-05T05:10:00Z');
    const d = await latidoVigenciaSoat();

    expect(d).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(llamadas.map((l) => l.dia)).toEqual(['2026-09-04', '2026-09-05']);
  });

  it('si el estado del día no se puede leer, no se corre a ciegas', async () => {
    kdb.reset();
    espia.reiniciar();
    kdb.when.selectThrow(TABLA_CORRIDAS, new Error('base caída'));

    enUtc('2026-09-04T05:10:00Z');
    const d = await latidoVigenciaSoat();

    expect(d).toEqual({ accion: 'esperar', motivo: 'estado_ilegible' });
    expect(recorrerMock).not.toHaveBeenCalled();
  });
});

// ───────────────────────────────── AC4 — un solo servidor ───────────────────────────────────────

describe('AC4 — el candado decide quién ejecuta', () => {
  it('la corrida ENTERA va dentro de withLock: nada se recorre antes de tenerlo', async () => {
    let recorridosAntesDelCandado = -1;
    withLockMock.mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => {
      recorridosAntesDelCandado = recorrerMock.mock.calls.length;
      return fn();
    });

    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    expect(recorridosAntesDelCandado).toBe(0);
    expect(recorrerMock).toHaveBeenCalledTimes(1);
    expect(withLockMock.mock.calls[0][0]).toBe('flito-soat-vigencia');
    // TTL menor que la hora del reintento: un dueño muerto no puede congelar el intento siguiente.
    expect(withLockMock.mock.calls[0][1]).toBeLessThan(60 * 60_000);
  });

  it('la instancia que NO obtiene el candado no consulta nada y lo registra', async () => {
    withLockMock.mockResolvedValue(null);

    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    expect(withLockMock).toHaveBeenCalledTimes(1);
    expect(recorrerMock).not.toHaveBeenCalled();
    expect(registros.some((r) => String(r[1]).includes('otra instancia'))).toBe(true);
  });
});

// ─────────────────────────────── AC6 — reintento horario, hasta tres ────────────────────────────

describe('AC6 — reintento cada hora, tope de tres', () => {
  it('un día entero de latidos con el RUNT caído: 4 ejecuciones a 00:10, 01:10, 02:10 y 03:10, y ninguna más', async () => {
    respuesta = { considerados: 10, verificados: 4, pendientes: 6 };

    // Latidos reales, cada 5 minutos, desde las 00:00 hasta las 08:00 de Bogotá.
    const arranque = Date.parse('2026-09-04T05:00:00Z');
    for (let i = 0; i <= 8 * 12; i++) {
      vi.setSystemTime(arranque + i * 5 * 60_000);
      await latidoVigenciaSoat();
    }

    expect(llamadas.map((l) => l.ts)).toEqual([
      '2026-09-04T05:10:00.000Z', // 00:10 Bogotá — corrida inicial
      '2026-09-04T06:10:00.000Z', // 01:10 — reintento 1
      '2026-09-04T07:10:00.000Z', // 02:10 — reintento 2
      '2026-09-04T08:10:00.000Z', // 03:10 — reintento 3
    ]);
    expect(llamadas.map((l) => l.intento)).toEqual([1, 2, 3, 4]);
    expect(llamadas.every((l) => l.dia === '2026-09-04')).toBe(true);
    expect(MAX_REINTENTOS).toBe(3);

    // El cuarto reintento no ocurre: el día se cierra como parcial y deja constancia.
    expect(await persistido()).toMatchObject({
      dia: '2026-09-04', estado: 'parcial', intentos: 4, pendientes: 6, proximoIntentoEn: null,
    });
    expect(registros.some((r) => String(r[1]).includes('PARCIAL'))).toBe(true);
  });

  it('a los 55 minutos el reintento todavía no toca; a los 60, sí', async () => {
    respuesta = { considerados: 3, verificados: 1, pendientes: 2 };

    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();
    expect(await persistido()).toMatchObject({
      estado: 'en_curso', intentos: 1, proximoIntentoEn: '2026-09-04T06:10:00.000Z',
    });

    enUtc('2026-09-04T06:05:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'reintento_no_vencido' });
    expect(recorrerMock).toHaveBeenCalledTimes(1);

    enUtc('2026-09-04T06:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'correr', intento: 2, motivo: 'reintento' });
    expect(recorrerMock).toHaveBeenCalledTimes(2);
  });

  it('sin pendientes NO se reintenta: el día se cierra completo en el primer intento', async () => {
    respuesta = { considerados: 9, verificados: 9, pendientes: 0 };

    const arranque = Date.parse('2026-09-04T05:00:00Z');
    for (let i = 0; i <= 5 * 12; i++) {
      vi.setSystemTime(arranque + i * 5 * 60_000);
      await latidoVigenciaSoat();
    }

    expect(recorrerMock).toHaveBeenCalledTimes(1);
    expect(await persistido()).toMatchObject({ estado: 'completa', intentos: 1, proximoIntentoEn: null });
  });

  it('el reintento lleva el MISMO día y el intento siguiente: con eso el recorrido (HU #12096) excluye lo ya verificado', async () => {
    respuesta = { considerados: 5, verificados: 2, pendientes: 3 };

    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();
    enUtc('2026-09-04T06:10:00Z');
    await latidoVigenciaSoat();

    expect(llamadas).toMatchObject([
      { dia: '2026-09-04', intento: 1 },
      { dia: '2026-09-04', intento: 2 },
    ]);
    // Los verificados se ACUMULAN en el día: el reintento no vuelve a contar los de antes.
    expect(await persistido()).toMatchObject({ verificados: 4, pendientes: 3 });
  });

  it('un recorrido que revienta cuenta como intento con pendientes: se reprograma, no se da el día por bueno', async () => {
    recorridoLanza = new Error('RUNT no responde');

    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    expect(await persistido()).toMatchObject({
      estado: 'en_curso', intentos: 1, proximoIntentoEn: '2026-09-04T06:10:00.000Z',
    });
    expect(registros.some((r) => String(r[1]).includes('el recorrido falló'))).toBe(true);

    recorridoLanza = null;
    respuesta = { considerados: 2, verificados: 2, pendientes: 0 };
    enUtc('2026-09-04T06:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'correr', intento: 2, motivo: 'reintento' });
    expect(await persistido()).toMatchObject({ estado: 'completa' });
  });

  it('el intento siguiente se fecha ANTES de empezar: un proceso que muere a mitad no congela el día', async () => {
    let soltar!: () => void;
    bloqueo = new Promise<void>((res) => { soltar = res; });
    const entroElRecorrido = new Promise<void>((res) => { avisarEntrada = res; });

    enUtc('2026-09-04T05:10:00Z');
    const enCurso = latidoVigenciaSoat();
    await entroElRecorrido;

    // El intento está en vuelo y todavía no hay cierre, pero el estado YA dice cuándo se retoma: si
    // el proceso muriera ahora, a las 01:10 cualquier instancia ve un reintento vencido y sigue.
    // Una sola escritura: la de ENTRADA. El cierre todavía no ha ocurrido.
    expect(escrituras()).toHaveLength(1);
    expect(await persistido()).toMatchObject({
      estado: 'en_curso', intentos: 1, proximoIntentoEn: '2026-09-04T06:10:00.000Z',
    });

    soltar();
    await enCurso; // se deja terminar: un latido colgado dejaría el módulo con un intento en vuelo
  });

  it('un intento que TARDA no mueve la cadencia: el reintento sigue siendo arranque + 1 h', async () => {
    // ── Este test existe porque un mutante SOBREVIVIÓ a los otros 32 ──────────────────────────────
    //
    // El mutante: que el `set` del CIERRE reescriba `iniciada_en`. Medido, sobrevivía a todo el
    // archivo, y la razón es que en los demás tests el reloj está CONGELADO mientras el recorrido
    // corre —el mock devuelve al instante—, así que la marca del cierre y la de la entrada son la
    // MISMA y reescribirla no cambia nada. En producción no lo son: entre las dos hay una corrida
    // contra el RUNT que puede durar media hora.
    //
    // Con el reloj movido, el mutante da 06:35 en vez de 06:10 y la cadencia horaria deja de ser
    // fija: 00:10, 01:47, 03:39… — que es exactamente lo que CF-06 dice que NO puede pasar, porque
    // el reintento derivaría con lo que tarde cada pasada hasta salirse del día.
    respuesta = { considerados: 3, verificados: 1, pendientes: 2 };
    let soltar!: () => void;
    bloqueo = new Promise<void>((res) => { soltar = res; });
    const entroElRecorrido = new Promise<void>((res) => { avisarEntrada = res; });

    enUtc('2026-09-04T05:10:00Z');
    const enCurso = latidoVigenciaSoat();
    await entroElRecorrido;

    // El recorrido tarda 25 minutos: el cierre ocurre a las 00:35 de Bogotá, no a las 00:10.
    enUtc('2026-09-04T05:35:00Z');
    soltar();
    await enCurso;

    const estado = (await persistido())!;
    expect(estado.estado).toBe('en_curso');
    // Desde el ARRANQUE (05:10Z), no desde el cierre (05:35Z).
    expect(estado.proximoIntentoEn).toBe('2026-09-04T06:10:00.000Z');
    // Y `actualizadoEn` SÍ es la del cierre: son dos marcas distintas y cada una dice lo suyo.
    expect(estado.actualizadoEn).toBe('2026-09-04T05:35:00.000Z');
  });

  it('mientras un intento está en vuelo, el latido siguiente no lanza otro', async () => {
    respuesta = { considerados: 1, verificados: 1, pendientes: 0 };
    let soltar!: () => void;
    bloqueo = new Promise<void>((res) => { soltar = res; });
    const entroElRecorrido = new Promise<void>((res) => { avisarEntrada = res; });

    enUtc('2026-09-04T05:10:00Z');
    const enCurso = latidoVigenciaSoat();
    await entroElRecorrido;

    enUtc('2026-09-04T05:15:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'en_vuelo' });
    expect(recorrerMock).toHaveBeenCalledTimes(1);

    soltar();
    await enCurso;
    expect(await persistido()).toMatchObject({ estado: 'completa' });
  });
});

// ─────────────────────────── decidirCorrida — la tabla de decisión, aislada ─────────────────────

describe('decidirCorrida — la decisión, sin base ni candado de por medio', () => {
  const reloj = (dia: string, hora: number, minuto: number, ms = 0) => ({ dia, hora, minuto, ms });

  it('día parcial → no se toca más hasta mañana', () => {
    const estado = {
      dia: '2026-09-04', estado: 'parcial' as const, intentos: 4, verificados: 1, pendientes: 2,
      proximoIntentoEn: null, actualizadoEn: '2026-09-04T08:10:00.000Z',
    };
    expect(decidirCorrida(estado, reloj('2026-09-04', 9, 0, Date.parse('2026-09-04T14:00:00Z'))))
      .toEqual({ accion: 'esperar', motivo: 'reintentos_agotados' });
  });

  it('en_curso sin fecha de reintento → no se relanza (los reintentos ya se gastaron)', () => {
    const estado = {
      dia: '2026-09-04', estado: 'en_curso' as const, intentos: 4, verificados: 0, pendientes: 1,
      proximoIntentoEn: null, actualizadoEn: '2026-09-04T08:10:00.000Z',
    };
    expect(decidirCorrida(estado, reloj('2026-09-04', 4, 0, Date.parse('2026-09-04T09:00:00Z'))))
      .toEqual({ accion: 'esperar', motivo: 'reintentos_agotados' });
  });

  it('un reintento vencido se atiende a cualquier hora: la ventana de las 00:10 es solo para el arranque', () => {
    const estado = {
      dia: '2026-09-04', estado: 'en_curso' as const, intentos: 2, verificados: 0, pendientes: 5,
      proximoIntentoEn: '2026-09-04T07:10:00.000Z', actualizadoEn: '2026-09-04T06:10:00.000Z',
    };
    expect(decidirCorrida(estado, reloj('2026-09-04', 2, 15, Date.parse('2026-09-04T07:15:00Z'))))
      .toEqual({ accion: 'correr', intento: 3, motivo: 'reintento' });
  });

  it('estado de OTRO día → manda la ventana de arranque de hoy', () => {
    const ayer = {
      dia: '2026-09-03', estado: 'parcial' as const, intentos: 4, verificados: 0, pendientes: 9,
      proximoIntentoEn: null, actualizadoEn: '2026-09-03T08:10:00.000Z',
    };
    expect(decidirCorrida(ayer, reloj('2026-09-04', 0, 10, Date.parse('2026-09-04T05:10:00Z'))))
      .toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(decidirCorrida(ayer, reloj('2026-09-04', 6, 0, Date.parse('2026-09-04T11:00:00Z'))))
      .toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
  });
});

// ────────────────────────── AC3 — interruptor y apagado sin corridas colgadas ───────────────────

describe('AC3 / RN-D6 — el interruptor del sistema decide en cada disparo', () => {
  it('start programa SIEMPRE el latido (sin variable de entorno), y stop lo detiene', async () => {
    vi.resetModules();
    const cron = await import(RUTA_CRON);

    const espiaInterval = vi.spyOn(globalThis, 'setInterval');
    const espiaClear = vi.spyOn(globalThis, 'clearInterval');
    cron.startAdquiridoDetectorCron();

    expect(espiaInterval).toHaveBeenCalledTimes(1);
    expect(registros.some((r) => String(r[1]).includes('el interruptor del sistema decide en cada disparo'))).toBe(true);

    cron.stopAdquiridoDetectorCron();
    expect(espiaClear).toHaveBeenCalledTimes(1);
    espiaInterval.mockRestore();
    espiaClear.mockRestore();
  });

  it('apagado → no corre: sin candado, sin escribir corridas, sin recorrido; una sola línea de log en dos latidos', async () => {
    interruptor.encendido = false;
    enUtc('2026-09-04T05:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'interruptor_apagado' });
    enUtc('2026-09-04T05:15:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'interruptor_apagado' });

    expect(withLockMock).not.toHaveBeenCalled();
    expect(recorrerMock).not.toHaveBeenCalled();
    expect(escrituras()).toHaveLength(0);
    expect(await persistido()).toBeNull();
    expect(registros.filter((r) => String(r[1]).includes('APAGADO por el interruptor'))).toHaveLength(1);
  });

  it('el interruptor (encendido y hora) se lee en CADA latido; apagado fuera de la ventana sigue siendo fuera_de_ventana y no loguea', async () => {
    interruptor.encendido = false;
    enUtc('2026-09-04T11:00:00Z'); // 06:00 de Bogotá
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'fuera_de_ventana' });
    expect(interruptor.lecturas).toBe(1);
    expect(registros.filter((r) => String(r[1]).includes('APAGADO'))).toHaveLength(0);
  });

  it('fila ausente (el servicio responde apagado) → mismo resultado que apagado: no corre', async () => {
    // RN-I1 vive en el servicio (`flito-adquirido-detector.interruptor.test.ts`); aquí, su consecuencia.
    interruptor.encendido = false;
    enUtc('2026-09-04T05:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'interruptor_apagado' });
    expect(recorrerMock).not.toHaveBeenCalled();
  });

  it('error de base al leer el interruptor → falla cerrado también FUERA de la ventana (sin estado del día)', async () => {
    interruptor.lanza = new Error('x');
    enUtc('2026-09-04T11:00:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'interruptor_ilegible' });
    expect(recorrerMock).not.toHaveBeenCalled();
  });

  it('error de base al leer el interruptor → falla cerrado: no corre y lo deja en log.error sin el mensaje', async () => {
    interruptor.lanza = Object.assign(new Error('conexión caída placa ABC123'), { name: 'ErrorDeBase' });
    enUtc('2026-09-04T05:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'interruptor_ilegible' });

    expect(withLockMock).not.toHaveBeenCalled();
    expect(recorrerMock).not.toHaveBeenCalled();
    expect(escrituras()).toHaveLength(0);
    const linea = registros.find((r) => String(r[1]).includes('falla cerrado'));
    expect(linea).toBeDefined();
    expect((linea![0] as { err: string }).err).toBe('ErrorDeBase');
    expect(JSON.stringify(registros)).not.toContain('ABC123');
  });

  it('encendido → corre como siempre (candado + recorrido + corrida escrita)', async () => {
    respuesta = { considerados: 2, verificados: 2, pendientes: 0 };
    enUtc('2026-09-04T05:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(withLockMock).toHaveBeenCalledTimes(1);
    expect(recorrerMock).toHaveBeenCalledTimes(1);
    expect((await persistido())!.estado).toBe('completa');
  });

  it('encenderlo después de un disparo apagado corre en el siguiente latido de la misma ventana', async () => {
    interruptor.encendido = false;
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();
    interruptor.encendido = true;
    enUtc('2026-09-04T05:15:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'correr', intento: 1, motivo: 'corrida_inicial' });
    expect(recorrerMock).toHaveBeenCalledTimes(1);
  });

  it('apagarlo entre corridas no deja ninguna a medio cerrar: el estado persistido es un intento cerrado', async () => {
    respuesta = { considerados: 4, verificados: 1, pendientes: 3 };
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    stopAdquiridoDetectorCron();

    const estado = (await persistido())!;
    expect(estado.estado).toBe('en_curso');
    expect(estado.intentos).toBe(1);
    // Lo único que sería «a medio cerrar» es un en_curso sin fecha de retome: nadie lo recogería.
    expect(estado.proximoIntentoEn).toBe('2026-09-04T06:10:00.000Z');
    expect(estado.pendientes).toBe(3);
  });
});

// ─────────────────────────────────── AC7 — logs sin PII ─────────────────────────────────────────

describe('AC7 — los logs llevan host, día, intento y totales, y nada más', () => {
  it('ninguna línea del cron lleva placa, VIN, documento ni nombre', async () => {
    // Con `motivos` puesto, que es la clave nueva de la HU #12096 y el único sitio por donde podría
    // colarse texto libre del RUNT en un log: su vocabulario es CERRADO y sus valores son conteos.
    respuesta = {
      considerados: 12, verificados: 7, pendientes: 5, cambiaron: 2,
      motivos: { timeout: 3, red: 2, reintentos: 5 },
    };

    const arranque = Date.parse('2026-09-04T05:00:00Z');
    for (let i = 0; i <= 5 * 12; i++) {
      vi.setSystemTime(arranque + i * 5 * 60_000);
      await latidoVigenciaSoat();
    }
    // Y la rama del candado perdido, que también loguea.
    withLockMock.mockResolvedValue(null);
    enUtc('2026-09-05T05:10:00Z');
    await latidoVigenciaSoat();

    const permitidas = new Set([
      'host', 'dia', 'intento', 'maxReintentos', 'reintentos', 'considerados', 'verificados',
      'verificadosDelDia', 'pendientes', 'estado', 'proximoIntentoEn', 'lock', 'err',
      'zona', 'hora', 'latidoMin',
      // Los DOS que añade la HU #12096. `cambiaron` es un conteo como el resto; `motivos` es el
      // único valor ANIDADO de esta lista y por eso se le mira también por dentro, abajo.
      'cambiaron', 'motivos',
      // Épica #14596, bloque 5: conteos y banderas, ninguno identifica un vehículo.
      'manual', 'adquiridos', 'falloInterno',
    ]);
    const prohibidas = ['placa', 'vin', 'documento', 'nombre', 'cedula', 'nit', 'correo', 'email'];
    // Vocabulario CERRADO de `ResumenMotivosCorrida`. Un aserto sobre las claves de PRIMER nivel
    // daría verde con `motivos: { 'RUNT: placa ABC123 sin respuesta': 1 }` dentro — que es
    // exactamente lo que pasaría si alguien usara `err.message` como clave del mapa.
    const motivosPermitidos = new Set(['timeout', 'red', 'circuito', 'otro', 'reintentos', 'apagado']);

    expect(registros.length).toBeGreaterThan(3);
    for (const [datos] of registros) {
      const claves = Object.keys(datos as Record<string, unknown>);
      expect(claves.filter((k) => !permitidas.has(k))).toEqual([]);
      for (const p of prohibidas) {
        expect(claves.map((k) => k.toLowerCase())).not.toContain(p);
      }
      const motivos = (datos as { motivos?: Record<string, unknown> }).motivos;
      if (motivos) {
        expect(Object.keys(motivos).filter((k) => !motivosPermitidos.has(k))).toEqual([]);
        for (const v of Object.values(motivos)) expect(typeof v).toBe('number');
      }
    }
  });

  it('un recorrido que revienta con una placa en el mensaje NO deja la placa en ningún log', async () => {
    // El agujero que esto tapa: `err` es una clave PERMITIDA por la lista blanca de arriba, y su
    // valor lo redactará la HU #12096. Un aserto sobre claves da verde aunque el valor traiga la
    // placa entera; este mira los VALORES de todo lo logueado.
    class RuntSinRespuestaError extends Error {
      override name = 'RuntSinRespuestaError';
    }
    recorridoLanza = new RuntSinRespuestaError('RUNT: placa ABC123 sin respuesta (doc 1098765432)');

    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    const fallo = registros.find((r) => String(r[1]).includes('el recorrido falló'))?.[0] as Record<string, unknown>;
    expect(fallo).toBeDefined();
    // Del error sobrevive el NOMBRE —diagnóstico suficiente— y nada del mensaje.
    expect(fallo.err).toBe('RuntSinRespuestaError');

    const todoLoLogueado = JSON.stringify(registros);
    expect(todoLoLogueado).not.toContain('ABC123');
    expect(todoLoLogueado).not.toContain('1098765432');
    expect(todoLoLogueado).not.toContain('sin respuesta');
  });

  it('tampoco la deja el error de LECTURA del estado, que viene de la base', async () => {
    kdb.reset();
    espia.reiniciar();
    kdb.when.selectThrow(TABLA_CORRIDAS, new Error('timeout consultando placa ABC123'));

    enUtc('2026-09-04T05:10:00Z');
    expect(await latidoVigenciaSoat()).toEqual({ accion: 'esperar', motivo: 'estado_ilegible' });

    const lectura = registros.find((r) => String(r[1]).includes('no se pudo leer'))?.[0] as Record<string, unknown>;
    expect(lectura.err).toBe('Error');
    expect(JSON.stringify(registros)).not.toContain('ABC123');
  });

  it('la línea de cierre trae el día, el intento y los totales (que es para lo que se lee)', async () => {
    respuesta = { considerados: 12, verificados: 12, pendientes: 0 };
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    const cierre = registros.find((r) => String(r[1]).includes('completa'))?.[0] as Record<string, unknown>;
    expect(cierre).toMatchObject({
      dia: '2026-09-04', intento: 1, considerados: 12, verificados: 12, pendientes: 0, estado: 'completa',
    });
    expect(typeof cierre.host).toBe('string');
  });
});

// ───────────── Épica #14596, bloque 5 — reintento manual, falla interna y apagado a mitad ────────

describe('bloque 5 — RN-D8: el reintento manual no consume los tres automáticos ni mueve su hora', () => {
  /** Una fila manual del día, ya cerrada, como la dejaría el POST de reintento. */
  function filaManual(intento: number, iniciada: string, estado = 'en_curso', fallidos = 6): void {
    tabla.push({
      ...DEFECTOS, dia: '2026-09-04', intento, iniciadaEn: new Date(iniciada),
      cerradaEn: new Date(Date.parse(iniciada) + 5 * 60_000), estado, fallidos, verificados: 0, manual: true,
    });
  }

  it('con un manual a las 00:30, los automáticos siguen a 01:10, 02:10 y 03:10 (llaves 3, 4 y 5) y luego parcial', async () => {
    respuesta = { considerados: 10, verificados: 4, pendientes: 6 };
    const arranque = Date.parse('2026-09-04T05:00:00Z');
    for (let i = 0; i <= 8 * 12; i++) {
      vi.setSystemTime(arranque + i * 5 * 60_000);
      if (i === 6) filaManual(2, '2026-09-04T05:30:00Z'); // 00:30 Bogotá, entre la corrida y el 1.er reintento
      await latidoVigenciaSoat();
    }

    // MUTANTE — contar el manual en `intentosAutomaticos`: el tercer reintento automático (03:10) no ocurriría.
    // MUTANTE — anclar la cadencia en el manual: el primero caería a las 01:30 y no a las 01:10.
    expect(llamadas.map((l) => l.ts)).toEqual([
      '2026-09-04T05:10:00.000Z',
      '2026-09-04T06:10:00.000Z',
      '2026-09-04T07:10:00.000Z',
      '2026-09-04T08:10:00.000Z',
    ]);
    expect(llamadas.map((l) => l.intento)).toEqual([1, 3, 4, 5]);
    expect(await persistido()).toMatchObject({ estado: 'parcial', intentos: 5, intentosAutomaticos: 4, proximoIntentoEn: null });
  });

  it('un manual en vuelo deja el próximo automático anclado en el último automático (+1 h)', async () => {
    respuesta = { considerados: 3, verificados: 1, pendientes: 2 };
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    enUtc('2026-09-04T05:40:00Z');
    const previo = await persistido();
    const abierto = await abrirIntento(ahoraEnBogota(), previo!.intentos + 1, previo, { manual: true });

    expect(abierto).toMatchObject({ intento: 2, manual: true, ordinal: 1 });
    expect(tabla.find((f) => f.intento === 2)).toMatchObject({ manual: true, cerradaEn: null, estado: 'en_curso' });
    expect(await persistido()).toMatchObject({ intentos: 2, intentosAutomaticos: 1, proximoIntentoEn: '2026-09-04T06:10:00.000Z' });
  });

  it('cierre del manual: completa si no deja pendientes; si no, conserva el estado previo (nunca reabre un parcial)', async () => {
    tabla.push({
      ...DEFECTOS, dia: '2026-09-04', intento: 4, iniciadaEn: new Date('2026-09-04T08:10:00Z'),
      cerradaEn: new Date('2026-09-04T08:20:00Z'), estado: 'parcial', fallidos: 3,
    });
    enUtc('2026-09-04T10:00:00Z');
    respuesta = { considerados: 3, verificados: 1, pendientes: 2 };
    let previo = await persistido();
    await correrIntento(await abrirIntento(ahoraEnBogota(), 5, previo, { manual: true }));
    expect(tabla.find((f) => f.intento === 5)).toMatchObject({ manual: true, estado: 'parcial' });
    expect(await persistido()).toMatchObject({ estado: 'parcial', proximoIntentoEn: null });

    respuesta = { considerados: 2, verificados: 2, pendientes: 0 };
    previo = await persistido();
    await correrIntento(await abrirIntento(ahoraEnBogota(), 6, previo, { manual: true }));
    expect(await persistido()).toMatchObject({ estado: 'completa' });
  });

  it('re-lectura DENTRO del candado: si un manual cerró el día mientras el latido esperaba, el latido no corre ni escribe', async () => {
    respuesta = { considerados: 3, verificados: 1, pendientes: 2 };
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();
    const antes = escrituras().length;

    withLockMock.mockImplementation(async (_n: string, _t: number, fn: () => Promise<unknown>) => {
      filaManual(2, '2026-09-04T06:00:00Z', 'completa', 0); // el manual ganó la carrera
      return fn();
    });
    enUtc('2026-09-04T06:10:00Z');
    await latidoVigenciaSoat();

    expect(recorrerMock).toHaveBeenCalledTimes(1);
    expect(escrituras()).toHaveLength(antes);
    expect(registros.some((r) => String(r[1]).includes('el estado del día cambió antes del candado'))).toBe(true);
  });
});

describe('bloque 5 — FI: una falla interna no se cuenta como «el RUNT no respondió»', () => {
  it('el catch cierra con fallo_interno = true y fallidos REALES (0), y aun así reprograma el reintento', async () => {
    recorridoLanza = new Error('RecorridoVigenciaError');
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();

    const fila = tabla.find((f) => f.intento === 1)!;
    // MUTANTE — persistir el `Math.max(1, …)`: `fallidos` sería 1, un vehículo sin respuesta inventado (H3).
    expect(fila).toMatchObject({ falloInterno: true, fallidos: 0, estado: 'en_curso' });
    expect(await persistido()).toMatchObject({ estado: 'en_curso', proximoIntentoEn: '2026-09-04T06:10:00.000Z' });
  });

  it('sin excepción, el cierre deja fallo_interno = false y adquiridos del resumen', async () => {
    respuesta = { considerados: 3, verificados: 3, pendientes: 0, adquiridos: 2 } as never;
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();
    expect(tabla.find((f) => f.intento === 1)).toMatchObject({ falloInterno: false, adquiridos: 2, manual: false });
  });
});

describe('bloque 5 — D3: el cron le pasa al recorrido un `debeSeguir` que lee el interruptor', () => {
  it('encendido → sigue; apagado o ilegible → para (falla cerrado)', async () => {
    enUtc('2026-09-04T05:10:00Z');
    await latidoVigenciaSoat();
    const debeSeguir = ultimasOpciones!.debeSeguir!;
    expect(ultimasOpciones!.avance).toBeDefined();

    expect(await debeSeguir()).toBe(true);
    interruptor.encendido = false;
    expect(await debeSeguir()).toBe(false);
    interruptor.encendido = true;
    interruptor.lanza = new Error('base caída');
    expect(await debeSeguir()).toBe(false);
  });
});
