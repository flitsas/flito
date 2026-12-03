// FLITO SOAT — verificación de vigencia: la PROGRAMACIÓN de la corrida diaria (Feature #12075,
// HU #12095).
//
// Esto es el ANDAMIAJE, no el recorrido. Aquí vive CUÁNDO arranca (la hora de su interruptor, 00:10 de
// Colombia por defecto), QUIÉN la ejecuta cuando hay más de una instancia (el candado), CÓMO se apaga
// (su interruptor del sistema),
// por qué NO se repite el mismo día aunque el proceso se reinicie (el estado del día, persistido) y
// CUÁNDO se reintenta (cada hora, hasta tres veces). Qué hace la corrida —los vehículos, sus
// columnas de vigencia, el resumen— es de la HU #12096 y entra por `recorrerVigenciaSoat`.
//
// ── Épica #14596, bloque 6: restaurado como proceso aparte ──────────────────────────────────────
//
// En la Épica este archivo se había renombrado a `flito-adquirido-detector.cron.ts`. El bloque 6 lo
// restaura desde `6c6c079c^` con el menor cambio posible (diseño slim b6, D2):
//   · Censo de VIGENCIA (`leerCensoVigencia(dia, 'vigencia')`: SOAT con comprobante) y `marcarAdquirido:
//     false`: como antes de la Épica, no escribe `adquirido_*`. Lo solicitado sin comprobante es del
//     detector.
//   · Tabla propia `flito_soat_vigencia_corridas` (0334); la de la 0177 queda para el detector.
//   · Interruptor y hora propios (`flito_soat_vigencia_interruptor`, RN-D6/RN-D7). No lee los del detector.
//   · El MISMO candado que el detector (`NOMBRE_LOCK`, D3): los dos procesos no consultan el RUNT a la vez.
//   · Las funciones puras de tiempo (`ahoraEnBogota`, `decidirCorrida`) se IMPORTAN del detector.
//   Sin avance en vivo, sin latido de intento y sin reintento manual: eso es del detector.
//
// ── Reglas de negocio ────────────────────────────────────────────────────────────────────────────
//
// RN-D4  La hora es la de COLOMBIA, no la del servidor. El contenedor corre en UTC, así que la hora
//        se resuelve con `Intl` sobre `America/Bogota` y no con `getHours()`: un cron atado al reloj
//        del proceso arrancaría a las 19:10 de Bogotá y nadie lo notaría hasta que la corrida
//        apareciera fechada el día anterior. Mismo mecanismo que `flito-derechos-drive.cron.ts`, con
//        una diferencia: allí la ventana es una hora en punto y aquí tiene minutos, así que el
//        latido baja de 10 a 5 minutos para no llegar tarde a una ventana que empieza en :10.
//
// RN-D6  Interruptor del SISTEMA (bloque 6, D6), no variable de entorno: `SOAT_VIGENCIA_CRON_ENABLED`
//        no vuelve. El cron se programa SIEMPRE y en cada DISPARO (tras `decidirCorrida` = correr) lee
//        `flito_soat_vigencia_interruptor` (sembrado apagado; fila ausente = apagado) ANTES del candado.
//        Apagado: no pide el candado, no escribe corridas y no consulta el RUNT; lo dice en el log una
//        sola vez por (día, intento) y proceso. Error de base al leerlo: falla CERRADO. La razón de la
//        puerta no cambió: esto consulta una fuente externa por cada vehículo con comprobante cargado.
//        Apagar a mitad de una corrida termina la tanda en curso y se detiene (`debeSeguir`, falla
//        cerrado); lo que falta queda pendiente con motivo `apagado`.
//
// RN-D7  La HORA de arranque vive en la misma fila (`hora_corrida`, sembrada 00:10, acotada a
//        00:00–19:00). Se lee en cada latido junto con `encendido` y `decidirCorrida` (la del detector)
//        la recibe: ventana de una hora desde la hora configurada, reintentos cada hora desde el arranque.
//
// CF-08  Un solo servidor hace el trabajo. La corrida ENTERA va dentro de `withLock`; la instancia
//        que no obtiene el candado lo registra y termina sin consultar nada.
//
//        Que el estado del día se lea UNA sola vez, y ANTES del candado, no lo justifica el candado:
//        lo justifica la ESCRITURA DE ENTRADA de `ejecutarIntento`. El día pasa a `en_curso` con el
//        próximo intento ya fechado antes de que arranque el recorrido, así que un latido de otra
//        instancia que caiga a mitad de la corrida ajena lee un reintento no vencido y se va a
//        esperar — aunque no llegue a pedir el candado. Esa escritura doble (entrada y cierre) ES la
//        protección; «simplificarla» a una sola escritura al final, creyendo que el candado ya
//        excluye a los demás, abre exactamente la ventana que hoy no existe: entre el arranque del
//        intento y su cierre, los demás latidos verían un día sin estado y pedirían el candado en
//        cada uno, y un proceso que muriera a mitad dejaría el día sin fecha de retome.
//
// CF-06  Reintento horario y ACOTADO. Un intento que deja vehículos sin verificar reprograma el
//        siguiente a una hora del ARRANQUE del intento —cadencia fija 00:10, 01:10, 02:10, 03:10, no
//        deriva con lo que tarde cada pasada—. Tras `MAX_REINTENTOS` el día se cierra como `parcial`
//        y no vuelve a intentarse: una corrida que reintenta indefinidamente contra una fuente caída
//        deja de ser un reintento y pasa a ser una tormenta.
//
// AC5    La idempotencia del día NO puede vivir en memoria: un reinicio del proceso a las 00:30
//        volvería a lanzar la corrida de un día ya cerrado. El estado del día se persiste y se lee
//        de la base en cada latido.
//
//        DÓNDE se persiste, desde la HU #12096: `flito_soat_verificacion_corridas` (migración
//        0177) y, desde la Épica #14596 bloque 6, su tabla propia `flito_soat_vigencia_corridas`
//        (0334, misma forma), UNA FILA POR CORRIDA con llave (día, intento). Hasta entonces vivía en una sola
//        clave de `system_kv` que el día siguiente SOBRESCRIBÍA: si el 4 cerraba `parcial` con
//        vehículos sin verificar, el 5 a las 00:10 esa constancia desaparecía de la base y solo
//        quedaba en los logs. Servía para DECIDIR («¿corro hoy?») y no para responder «¿qué días
//        quedaron a medias este mes?», que es lo que el AC5 pide al decir «dejando constancia».
//
//        La costura prometía que la #12096 cambiaría el CUERPO de `leerEstadoDelDia` /
//        `guardarEstadoDelDia` y nada más. Se cumplió a medias y conviene que quede escrito: las dos
//        firmas tuvieron que crecer. `leerEstadoDelDia` recibe el DÍA —una tabla con llave (día,
//        intento) no se puede consultar sin él, y resolverlo con `ORDER BY dia DESC LIMIT 1` sería
//        precisamente lo que el mock de la suite no comprueba— y `guardarEstadoDelDia` recibe un
//        segundo parámetro opcional con el resumen del recorrido, que es lo que distingue la
//        escritura de ENTRADA (sin él) de la de CIERRE (con él). `EstadoDelDia` y `decidirCorrida`
//        —la lógica temporal entera— no se tocaron.
//
// AC7    Los logs llevan host, día, intento y totales. Ni placa, ni VIN, ni documento, ni nombre: de
//        este archivo no sale ningún identificador de vehículo ni de persona porque no llega
//        ninguno — `recorrerVigenciaSoat` devuelve conteos, no filas.
//
//        La excepción que sí llegaría es el ERROR del recorrido, y por eso al log va su nombre y no
//        su mensaje (`nombreDeError`): el mensaje lo redacta la HU #12096 y un `Error('RUNT: placa
//        ABC123 …')` colaría la placa por una clave (`err`) que la lista blanca del AC7 permite.

import os from 'os';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoSoatVigenciaCorridas } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { withLock } from '../../shared/utils/lock.js';
import {
  ahoraEnBogota, decidirCorrida, LOCK_TTL_MS, MAX_REINTENTOS, NOMBRE_LOCK, nombreDeError,
  type Decision, type EstadoCorrida, type EstadoDelDia, type RelojBogota,
} from '../flito-adquirido-detector/flito-adquirido-detector.cron.js';
import {
  leerCensoVigencia, recorrerVigenciaSoat, type ResultadoRecorridoVigencia,
} from './flito-soat-vigencia.service.js';
import { HORA_VIGENCIA_POR_DEFECTO, leerConfiguracionVigencia } from './flito-soat-vigencia.interruptor.service.js';

const log = loggerFor('flito-soat-vigencia-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;

// Funciones puras de tiempo y tipos del día: las del detector, que se comportan igual (bloque 6, D2.5).
// Aquí se queda solo lo atado a la tabla (`leerEstadoDelDia`, `guardarEstadoDelDia`, el intento).

/**
 * Cada cuánto se mira el reloj. No es la frecuencia de la corrida —esa es UNA al día— sino el
 * granulado con el que se detectan la ventana de arranque y el vencimiento de un reintento.
 * Cinco minutos, como el detector: el peor retraso frente a la hora configurada son 5 minutos y el
 * latido sigue siendo despreciable (dos lecturas por clave primaria).
 */
const LATIDO_MS = 5 * 60_000;

/** Una hora entre intentos (CF-06). */
const REINTENTO_MS = 60 * 60_000;

/**
 * La tabla donde vive el estado del día de la VIGENCIA (Épica #14596, bloque 6, migración 0334). Hasta el
 * bloque 6 era `flito_soat_verificacion_corridas` (0177), que desde la Épica es la tabla del detector: las
 * columnas son las mismas, sin las del bloque 5.
 */
const corridas = flitoSoatVigenciaCorridas;

// ─────────────────────────── Estado del día (la costura de la HU #12096) ────────────────────────
//
// Las DOS únicas funciones que saben dónde vive el estado. Traducen entre la tabla —una fila por
// corrida, llave (día, intento)— y el `EstadoDelDia` que `decidirCorrida` consume, que NO cambió.

/** Un `Date` de lo que devuelva el driver, sin fiarse de que ya lo sea. */
function aFecha(v: unknown): Date | null {
  if (v instanceof Date) return v;
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * El estado del día, reconstruido de la tabla de corridas.
 *
 * ── DOS consultas, y ninguna depende del ORDEN ──────────────────────────────────────────────────
 *
 * Lo natural sería `ORDER BY intento DESC LIMIT 1`, y es justo lo que NO se puede escribir: el mock
 * de drizzle de la suite es passthrough en `orderBy` y en `limit`, así que un test sobre esa consulta
 * sería verde con la cláusula quitada. Partirla en un AGREGADO (`max`, `sum`, `count` sobre el día) y
 * una lectura POR LLAVE EXACTA (día + ese máximo) deja las dos comprobables: la primera por lo que
 * calcula, la segunda por lo que liga.
 *
 * El agregado va **sin `GROUP BY`** a propósito. Un `GROUP BY` mal armado aquí no es un detalle de
 * estilo: Drizzle no deduplica literales —el mismo valor interpolado dos veces son DOS parámetros—,
 * así que una expresión repetida entre la proyección y el grupo es `42803` y un 500 en cada llamada
 * (Bug #12058). Sin grupo, la agregación sobre un `WHERE dia = $1` devuelve exactamente una fila.
 *
 * ── `proximoIntentoEn` se DERIVA, no se guarda ──────────────────────────────────────────────────
 *
 * `iniciada_en + 1 h` mientras la corrida siga `en_curso` y queden reintentos. La cadencia se mide
 * desde el ARRANQUE del intento (CF-06), así que la columna sería una resta persistida: un día que
 * dejara de cuadrar con sus sumandos y nadie sabría cuál de los dos creerse.
 *
 * @param dia Día en Bogotá, `YYYY-MM-DD`. Lo calcula el latido con `Intl` (RN-D4).
 */
export async function leerEstadoDelDia(dia: string): Promise<EstadoDelDia | null> {
  const [agregado] = await db
    .select({
      ultimoIntento: sql<number | null>`max(${corridas.intento})`,
      verificados: sql<number | null>`sum(${corridas.verificados})`,
      corridas: sql<number>`count(*)::int`,
    })
    .from(corridas)
    .where(eq(corridas.dia, dia));

  const ultimoIntento = Number(agregado?.ultimoIntento ?? 0);
  // `count(*)` de un día sin corridas es 0 y `max()` es NULL: las dos cosas significan «hoy no ha
  // corrido nada», que es lo que `decidirCorrida` entiende como día sin estado.
  if (!agregado || Number(agregado.corridas ?? 0) === 0 || ultimoIntento === 0) return null;

  const [fila] = await db
    .select({
      estado: corridas.estado,
      fallidos: corridas.fallidos,
      iniciadaEn: corridas.iniciadaEn,
      cerradaEn: corridas.cerradaEn,
    })
    .from(corridas)
    .where(and(eq(corridas.dia, dia), eq(corridas.intento, ultimoIntento)));
  if (!fila) return null;

  const estado = fila.estado as EstadoCorrida;
  const iniciada = aFecha(fila.iniciadaEn);
  const cerrada = aFecha(fila.cerradaEn);
  const sigueViva = estado === 'en_curso' && ultimoIntento <= MAX_REINTENTOS;

  return {
    dia,
    estado,
    intentos: ultimoIntento,
    // Del DÍA entero y no del último intento: los verificados se acumulan sobre las filas del día,
    // que es para lo que la llave lleva el `intento` dentro.
    verificados: Number(agregado.verificados ?? 0),
    // Del ÚLTIMO intento: `pendientes` es «cuántos quedaron sin verificar la última vez», y es lo
    // que decide si hay reintento. Sumarlo sobre el día contaría cuatro veces al mismo vehículo.
    pendientes: Number(fila.fallidos ?? 0),
    proximoIntentoEn: sigueViva && iniciada ? new Date(iniciada.getTime() + REINTENTO_MS).toISOString() : null,
    // `cerrada_en` si el intento cerró; si murió a mitad, su arranque. Nunca `now()`: esta marca
    // dice cuándo se supo algo del día, no cuándo se preguntó.
    actualizadoEn: (cerrada ?? iniciada ?? new Date(0)).toISOString(),
  };
}

/**
 * Escribe el estado del intento. **Dos escrituras por intento, y no son la misma.**
 *
 * `resumen` es lo que las distingue, y es deliberado que sea un parámetro y no una bandera: la
 * escritura de ENTRADA no tiene resumen porque el recorrido todavía no ha ocurrido, y la de CIERRE
 * lo tiene siempre. Un booleano `esCierre` permitiría cerrar sin totales, que es una fila que dice
 * «corrí» y no dice qué hizo.
 *
 * **`iniciada_en` NO se toca en el cierre**, y esa es la línea que hay que mirar dos veces: es el
 * ancla de la cadencia (`proximoIntentoEn = iniciada_en + 1 h`, CF-06). Reescribirla al cerrar haría
 * que el reintento se midiera desde el FINAL del intento y la cadencia derivara con lo que tardara
 * cada pasada — 00:10, 01:47, 03:39. Por eso el `set` del cierre es un objeto propio y no `…fila`.
 *
 * El `target` del upsert son las DOS columnas de la llave. Con `target: corridas.dia` a secas, el
 * cierre del intento 2 machacaría la fila del intento 1 y `sum(verificados)` del día perdería lo que
 * midió la corrida inicial — y en la primera escritura de un día nuevo, la del día anterior.
 */
export async function guardarEstadoDelDia(
  estado: EstadoDelDia, resumen?: ResultadoRecorridoVigencia,
): Promise<void> {
  const marca = new Date(estado.actualizadoEn);

  if (!resumen) {
    // ENTRADA. `cerrada_en: null` explícito: si un intento anterior con el mismo número hubiera
    // cerrado (reintento del mismo número tras un reinicio), dejar la marca vieja diría que este
    // arrancó ya cerrado.
    const entrada = { estado: estado.estado, iniciadaEn: marca, cerradaEn: null };
    await db.insert(corridas)
      .values({ dia: estado.dia, intento: estado.intentos, ...entrada })
      .onConflictDoUpdate({ target: [corridas.dia, corridas.intento], set: entrada });
    return;
  }

  const cierre = {
    estado: estado.estado,
    cerradaEn: marca,
    total: resumen.considerados,
    // De ESTE intento, no el acumulado del día: `leerEstadoDelDia` lo suma sobre las filas. Escribir
    // aquí el acumulado (`estado.verificados`) contaría cuatro veces los del intento 1.
    verificados: resumen.verificados,
    cambiaron: resumen.cambiaron,
    fallidos: estado.pendientes,
    motivos: resumen.motivos,
  };
  await db.insert(corridas)
    .values({ dia: estado.dia, intento: estado.intentos, iniciadaEn: marca, ...cierre })
    .onConflictDoUpdate({ target: [corridas.dia, corridas.intento], set: cierre });
}

// ─────────────────────────────────────── El latido ──────────────────────────────────────────────

let timer: NodeJS.Timeout | null = null;

/**
 * Reentrada DE ESTE PROCESO, no idempotencia del día.
 *
 * Si un intento tarda más que el latido, el `setInterval` volvería a entrar y la misma instancia
 * competiría consigo misma por el candado. Esto lo evita. No sustituye a nada de AC5: la
 * idempotencia entre reinicios y entre instancias la da el estado persistido, que es lo que se lee
 * abajo; esta bandera nace en `false` en cada arranque y no decide si el día ya corrió.
 */
let enVuelo = false;

/** (día#intento) del último «apagado» registrado por este proceso. Solo silencia el log (RN-D6). */
let ultimoApagadoAnunciado: string | null = null;

/**
 * Un latido. Exportado para poder ejercer el comportamiento temporal en los tests sin `setInterval`.
 *
 * @param ahora Instante a evaluar. Por defecto, el real.
 */
export async function latidoVigenciaSoat(ahora: Date = new Date()): Promise<Decision> {
  const reloj = ahoraEnBogota(ahora);

  if (enVuelo) return { accion: 'esperar', motivo: 'en_vuelo' };

  // RN-D6/RN-D7: encendido y hora de la VIGENCIA, en cada latido. Ilegible = falla cerrado.
  let config: { encendido: boolean; hora: string };
  try {
    config = await leerConfiguracionVigencia();
  } catch (e) {
    log.error(
      { host: HOST_ID, dia: reloj.dia, err: nombreDeError(e) },
      'no se pudo leer el interruptor de la vigencia SOAT: no corre (falla cerrado)',
    );
    return { accion: 'esperar', motivo: 'interruptor_ilegible' };
  }

  let estado: EstadoDelDia | null;
  try {
    // La lectura va ANTES del candado y basta con una: lo que impide actuar sobre un estado viejo no
    // es el candado sino la escritura de entrada del intento en curso —el día ya está `en_curso` con
    // el reintento fechado—, así que este latido decide esperar sin necesidad de pedirlo (CF-08).
    // El día se le pasa a la lectura desde la HU #12096: la tabla tiene llave (día, intento) y no se
    // puede consultar sin él. `decidirCorrida` conserva igualmente su guarda `estado.dia !==
    // reloj.dia` —hoy inalcanzable por esta vía— porque es la función pura que se prueba sola.
    estado = await leerEstadoDelDia(reloj.dia);
  } catch (e) {
    log.error(
      { host: HOST_ID, dia: reloj.dia, err: nombreDeError(e) },
      'no se pudo leer el estado de la corrida de vigencia: se reintenta en el próximo latido',
    );
    return { accion: 'esperar', motivo: 'estado_ilegible' };
  }

  const decision = decidirCorrida(estado, reloj, config.hora);
  if (decision.accion === 'esperar') return decision;

  // RN-D6: el apagado solo cuenta en los disparos y ANTES del candado: no pide nada ni consulta el RUNT.
  if (!config.encendido) {
    const clave = `${reloj.dia}#${decision.intento}`;
    if (ultimoApagadoAnunciado !== clave) {
      ultimoApagadoAnunciado = clave;
      log.info(
        { host: HOST_ID, dia: reloj.dia, intento: decision.intento },
        'verificación de vigencia del SOAT APAGADA por su interruptor del sistema: no corre',
      );
    }
    return { accion: 'esperar', motivo: 'interruptor_apagado' };
  }

  enVuelo = true;
  try {
    const corrio = await withLock(NOMBRE_LOCK, LOCK_TTL_MS, () => ejecutarIntento(reloj, decision.intento, estado));
    if (corrio === null) {
      log.info(
        { host: HOST_ID, dia: reloj.dia, intento: decision.intento, lock: NOMBRE_LOCK },
        'el candado del RUNT lo tiene otra instancia u otro proceso (detector): esta no consulta nada',
      );
    }
  } finally {
    enVuelo = false;
  }

  return decision;
}

/** ¿Se toma la tanda siguiente? Relee el interruptor de la vigencia; ilegible = no (falla cerrado). */
async function vigenciaSigueEncendida(): Promise<boolean> {
  try {
    return (await leerConfiguracionVigencia()).encendido;
  } catch {
    return false;
  }
}

/**
 * Un intento completo, ya dentro del candado.
 *
 * El estado se escribe DOS veces y no una: al empezar, con el siguiente intento ya fechado, y al
 * terminar, con el resultado. La escritura de entrada es la que hace que un proceso que muere a
 * mitad no deje el día colgado —a la hora, otra instancia (o esta misma tras reiniciar) ve un
 * reintento vencido y sigue—, y la que impide que un intento que se alargue más de una hora se
 * solape consigo mismo. Sin ella, un `en_curso` sin fecha sería un día muerto.
 */
async function ejecutarIntento(
  reloj: RelojBogota, intento: number, previo: EstadoDelDia | null,
): Promise<void> {
  // Lo del día de AYER no se arrastra: sin el guardia por día, un intento que muriera a mitad
  // dejaría escritos los pendientes de la corrida anterior como si fueran los de hoy.
  const deHoy = previo && previo.dia === reloj.dia ? previo : null;
  const acumuladoPrevio = deHoy?.verificados ?? 0;
  // La cadencia se mide desde el ARRANQUE del intento: 00:10, 01:10, 02:10, 03:10, pase lo que pase
  // con la duración de cada pasada (CF-06).
  const siguiente = intento <= MAX_REINTENTOS ? new Date(reloj.ms + REINTENTO_MS).toISOString() : null;

  const base: EstadoDelDia = {
    dia: reloj.dia,
    estado: 'en_curso',
    intentos: intento,
    verificados: acumuladoPrevio,
    pendientes: deHoy?.pendientes ?? 0,
    proximoIntentoEn: siguiente,
    actualizadoEn: new Date(reloj.ms).toISOString(),
  };
  await guardarEstadoDelDia(base);

  log.info(
    { host: HOST_ID, dia: reloj.dia, intento, maxReintentos: MAX_REINTENTOS },
    intento === 1 ? 'corrida de vigencia del SOAT: arranca' : 'corrida de vigencia del SOAT: reintento',
  );

  let resumen: ResultadoRecorridoVigencia = {
    considerados: 0, verificados: 0, pendientes: 0, cambiaron: 0, motivos: {}, adquiridos: 0,
  };
  let fallo: string | null = null;

  try {
    // Punto de extensión de la HU #12096. De aquí solo salen conteos: ningún identificador de
    // vehículo ni de persona llega a este archivo, que es lo que hace trivial el AC7.
    // Bloque 6 (D1/D2): censo de vigencia (con comprobante), sin marca de adquirido, y `debeSeguir` con el
    // interruptor de la VIGENCIA (ilegible = falla cerrado).
    resumen = await recorrerVigenciaSoat({ dia: reloj.dia, intento }, {
      vehiculos: await leerCensoVigencia(reloj.dia, 'vigencia'),
      marcarAdquirido: false,
      debeSeguir: vigenciaSigueEncendida,
      recursoAuditoria: 'flito_soat_vigencia_corridas',
    });
  } catch (e) {
    // El NOMBRE del error, nunca su mensaje: ese texto viene de la #12096 y puede traer una placa.
    fallo = nombreDeError(e);
    // Un recorrido que revienta es el caso extremo de «quedaron vehículos sin verificar»: se trata
    // igual que un pendiente para que el reintento horario lo cubra. Lo que NO se hace es dar el día
    // por bueno porque la excepción se tragó el conteo.
    resumen = { ...resumen, pendientes: Math.max(1, resumen.pendientes) };
  }

  const { considerados, verificados, pendientes, cambiaron } = resumen;
  const agotados = intento > MAX_REINTENTOS;
  const cierre: EstadoCorrida = pendientes === 0 ? 'completa' : (agotados ? 'parcial' : 'en_curso');

  // El resumen viaja al CIERRE y no a la entrada: es lo que distingue las dos escrituras y lo que
  // llena `total`/`verificados`/`cambiaron`/`fallidos`/`motivos` de la fila de esta corrida.
  await guardarEstadoDelDia({
    ...base,
    estado: cierre,
    verificados: acumuladoPrevio + verificados,
    pendientes,
    proximoIntentoEn: cierre === 'en_curso' ? siguiente : null,
    actualizadoEn: new Date().toISOString(),
  }, resumen);

  const datos = {
    host: HOST_ID,
    dia: reloj.dia,
    intento,
    considerados,
    verificados,
    verificadosDelDia: acumuladoPrevio + verificados,
    // Cuántos CAMBIARON de vigencia esta noche (HU #12096). Es un conteo, como el resto: la lista de
    // cuáles vive en `audit_logs`, con su id de SOAT y sin placa.
    cambiaron,
    pendientes,
    estado: cierre,
    // Vocabulario CERRADO de cuatro tokens más `reintentos` (`ResumenMotivosCorrida`). Es lo que
    // permite distinguir en DEV un timeout de un circuito abierto sin que el mensaje de la pasarela
    // —texto de un tercero, que puede traer una placa dentro— entre nunca en el log.
    ...(Object.keys(resumen.motivos).length > 0 ? { motivos: resumen.motivos } : {}),
    ...(fallo ? { err: fallo } : {}),
  };

  if (fallo) {
    log.error(datos, 'corrida de vigencia del SOAT: el recorrido falló');
  }
  if (cierre === 'completa') {
    log.info(datos, 'corrida de vigencia del SOAT: completa');
  } else if (cierre === 'parcial') {
    log.warn(
      { ...datos, reintentos: MAX_REINTENTOS },
      'corrida de vigencia del SOAT: PARCIAL — reintentos agotados, quedan vehículos sin verificar hasta mañana',
    );
  } else {
    log.warn(
      { ...datos, proximoIntentoEn: siguiente },
      'corrida de vigencia del SOAT: quedan vehículos sin verificar, se reintenta en una hora',
    );
  }
}

// ─────────────────────────────────────── El cron ────────────────────────────────────────────────

/** Arranca el cron. Se programa siempre: su interruptor del sistema decide en cada disparo (RN-D6). */
export function startSoatVigenciaCron(): void {
  if (timer) return;

  log.info({
    host: HOST_ID,
    horaPorDefecto: HORA_VIGENCIA_POR_DEFECTO,
    latidoMin: LATIDO_MS / 60_000,
    maxReintentos: MAX_REINTENTOS,
  }, 'verificación de vigencia del SOAT programada; su interruptor del sistema decide en cada disparo');

  timer = setInterval(() => {
    void latidoVigenciaSoat().catch((e) => log.error(
      { host: HOST_ID, err: nombreDeError(e) },
      'latido de vigencia del SOAT',
    ));
  }, LATIDO_MS);
  timer.unref();
}

/**
 * Detiene el cron. No interrumpe el intento en vuelo (AC3): el estado del día se escribe pase lo que
 * pase, así que apagarlo entre corridas no deja ninguna a medio cerrar — como mucho deja un
 * reintento fechado que nadie recogerá hasta que se vuelva a encender.
 */
export function stopSoatVigenciaCron(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    log.info({ host: HOST_ID }, 'verificación de vigencia del SOAT detenida');
  }
}
