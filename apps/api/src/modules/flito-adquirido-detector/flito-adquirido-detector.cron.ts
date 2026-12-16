// FLITO SOAT — verificación de vigencia: la PROGRAMACIÓN de la corrida diaria (Feature #12075,
// HU #12095).
//
// Épica #14596, bloque 6 (D1/D2): este cron vuelve a ser SOLO el DETECTOR de adquirido (interruptor
// «Detector RUNT»): SOAT `solicitado` sin marca y sin comprobante, más los derechos aprobados. La
// verificación de vigencia de los SOAT CON comprobante vuelve a su proceso aparte
// (`flito-soat/flito-soat-vigencia.cron.ts`), con su tabla de corridas y su interruptor. Los dos
// comparten el candado (D3) y las funciones puras de tiempo de este archivo.
//
// Esto es el ANDAMIAJE, no el recorrido. Aquí vive CUÁNDO arranca (la hora del interruptor, 00:10 de
// Colombia por defecto, RN-D7), QUIÉN la ejecuta cuando hay más de una instancia (el candado), CÓMO
// se apaga (el interruptor del sistema),
// por qué NO se repite el mismo día aunque el proceso se reinicie (el estado del día, persistido) y
// CUÁNDO se reintenta (cada hora, hasta tres veces). Qué hace la corrida —los vehículos, sus
// columnas de vigencia, el resumen— es de la HU #12096 y entra por `recorrerVigenciaSoat`.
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
// RN-D6  Interruptor del SISTEMA (Épica #14596, bloque 3; adenda de ADR-0055), no variable de entorno:
//        `ADQUIRIDO_DETECTOR_CRON_ENABLED` se retiró. El cron se programa SIEMPRE y en cada DISPARO
//        —la ventana de arranque (RN-D7) o un reintento vencido, es decir, tras `decidirCorrida` = correr— lee
//        `flito_adquirido_detector_interruptor` (sembrado apagado; fila ausente = apagado) ANTES del
//        candado. Apagado: no pide el candado, no escribe corridas y no consulta el RUNT; lo dice en el
//        log una sola vez por (día, intento) y proceso. Error de base al leerlo: falla CERRADO, con
//        `log.error`, y el siguiente latido vuelve a intentarlo. La razón de la puerta no cambió: esto
//        consulta una fuente externa por cada vehículo, y nada debe desatarlo sin que un admin lo pida.
//        Consecuencias:
//          · Apagar a mitad de una corrida TERMINA EL LOTE EN CURSO Y SE DETIENE (Épica #14596, bloque 5,
//            D3; supera al «no la interrumpe» del bloque 3): los recorridos leen el interruptor antes
//            de cada tanda de 20 (`debeSeguir`, falla cerrado) y lo que falta queda pendiente con
//            motivo `apagado`. El cierre es el de cualquier día con pendientes, y el reintento
//            siguiente ya ve el interruptor apagado.
//          · Encender NO lanza una corrida en ese momento: la próxima es la de la hora configurada,
//            o el reintento del día si está vencido. La ventana estricta del AC2 no cambia.
//
// RN-D8  REINTENTO MANUAL (Épica #14596, bloque 5, D5; `flito-adquirido-detector.reintento.service.ts`).
//        Es un intento más del día con su fila y `manual = true`: comparte la llave `(dia, intento)`
//        (`max(intento) + 1`), el candado y el censo (que ya es «lo pendiente del día»). NO consume los
//        tres reintentos automáticos ni mueve su cadencia: `leerEstadoDelDia` cuenta y ancla solo las
//        filas `NOT manual`, y `abrirIntento` calcula el ORDINAL automático aparte de la llave. Cierra
//        `completa` si no deja pendientes ni falla; si no, conserva el estado previo del día: nunca
//        reabre los reintentos de un día `parcial`.
//        Dentro del candado se VUELVE A LEER el estado del día, también en el cron: un latido que leyó
//        antes de un manual completo no debe ganar luego el candado y pisar su fila.
//
// FI     Falla interna ≠ «el RUNT no respondió» (bloque 5, D4). Ningún fallo del RUNT lanza: se cuenta
//        como pendiente. Lo que cae al `catch` es de FLITO: la fila cierra con `fallo_interno = true` y
//        los conteos REALES del avance. `Math.max(1, …)` se conserva SOLO para decidir el cierre (que
//        siga el reintento horario); ya no se persiste como vehículos sin respuesta.
//
// RN-D7  La HORA de arranque es PARAMETRIZABLE (Épica #14596, bloque 3): columna `hora_corrida` de la
//        misma fila del interruptor, sembrada a las 00:10 y acotada a 00:00–19:00 (CHECK) para que la ventana, los
//        tres reintentos horarios caigan el mismo día de Bogotá. Se lee en CADA latido junto con
//        `encendido`, con la misma regla de fallo cerrado, y `decidirCorrida` la recibe como parámetro.
//        La ventana de arranque dura UNA hora desde la hora configurada ([H:M, H:M + 60 min)); con la
//        siembra es 00:10–01:09. Los reintentos cuentan desde el arranque del intento (CF-06), así que
//        con la hora en 06:00 caen a las 07:00, 08:00 y 09:00.
//        Cambiar la hora aplica desde el siguiente latido:
//          · Si hoy ya hay corrida (cerrada o con reintento), la hora no cuenta: no se corre otra vez.
//          · Si hoy no hay corrida y la nueva hora ya pasó, corre SOLO si el reloj sigue dentro de su
//            ventana de una hora (arranque tardío acotado). Pasada la ventana, la primera corrida es
//            mañana a la nueva hora. Decisión del implementador: un arranque tardío sin tope
//            convertiría cualquier cambio de hora (o un reinicio a media mañana) en una verificación
//            masiva fuera de lo programado, que es justo lo que la ventana estricta del AC2 impide.
//
// CF-08  Un solo servidor hace el trabajo. La corrida ENTERA va dentro de `withLock`; la instancia
//        que no obtiene el candado lo registra y termina sin consultar nada.
//
//        Que el estado del día se lea ANTES del candado (y, desde el bloque 5, otra vez DENTRO, RN-D8) no lo justifica el candado:
//        lo justifica la ESCRITURA DE ENTRADA de `abrirIntento`. El día pasa a `en_curso` con el
//        próximo intento ya fechado antes de que arranque el recorrido, así que un latido de otra
//        instancia que caiga a mitad de la corrida ajena lee un reintento no vencido y se va a
//        esperar — aunque no llegue a pedir el candado. Esa escritura doble (entrada y cierre) ES la
//        protección (bloque 5: hay un TERCER escritor, `flito-adquirido-detector.avance.ts`, que solo
//        vuelca conteos y `latido_en` por la llave exacta durante el intento); «simplificarla» a una sola escritura al final, creyendo que el candado ya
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
//        0177), UNA FILA POR CORRIDA con llave (día, intento). Hasta entonces vivía en una sola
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
import { flitoSoatVerificacionCorridas } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { withLock } from '../../shared/utils/lock.js';
import type { ResultadoRecorridoVigencia } from '../flito-soat/flito-soat-vigencia.service.js';
import { recorrerDetectorAdquirido } from './flito-adquirido-detector.service.js';
import { leerConfiguracionDetector } from './flito-adquirido-detector.interruptor.service.js';
import { AvanceIntento } from './flito-adquirido-detector.avance.js';

// Bloque 6 (D2.6): nombre propio, para que sus logs no se confundan con los de la vigencia SOAT restaurada.
const log = loggerFor('flito-adquirido-detector-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;

/**
 * Lo ÚNICO que un error deja en el log es su NOMBRE (AC7).
 *
 * El mensaje es texto libre y no es nuestro: hoy `recorrerVigenciaSoat` no lanza, pero la HU #12096
 * lo va a llenar con lo que devuelva la fuente externa, y un `Error('RUNT: placa ABC123 sin
 * respuesta')` metería la placa en el log sin que nadie lo note — el aserto del AC7 mira las CLAVES,
 * y `err` es una clave permitida. Cerrar el canal aquí, y no en la #12096, es lo que hace que la
 * regla no dependa de cómo redacte sus excepciones la historia siguiente.
 *
 * El nombre sí es diagnóstico si la #12096 usa clases con nombre propio (`RuntSinRespuestaError`);
 * el detalle irreproducible por el nombre va al conteo de `pendientes`, no al log.
 */
export function nombreDeError(e: unknown): string {
  return e instanceof Error && e.name ? e.name : 'error';
}

/** Zona del negocio. Se resuelve con Intl y no con la del contenedor, que en Docker es UTC (RN-D4). */
const ZONA = 'America/Bogota';

/** Hora de arranque sembrada (RN-D7), la que se usa si la fila del interruptor no existe. */
export const HORA_POR_DEFECTO = '00:10';

/** Duración de la ventana de arranque desde la hora configurada (RN-D7). */
const VENTANA_ARRANQUE_MIN = 60;

/**
 * Cada cuánto se mira el reloj. No es la frecuencia de la corrida —esa es UNA al día— sino el
 * granulado con el que se detectan la ventana de las 00:10 y el vencimiento de un reintento.
 *
 * Cinco minutos y no los diez del barrido del Drive: aquella ventana es «la hora N», que dura 60
 * minutos; esta empieza en el minuto 10 y el reintento se mide en horas. Con 5 minutos, el peor
 * retraso frente a las 00:10 son 5 minutos y el latido sigue siendo despreciable (una lectura por
 * clave primaria).
 */
const LATIDO_MS = 5 * 60_000;

/** Una hora entre intentos (CF-06). */
const REINTENTO_MS = 60 * 60_000;

/**
 * Reintentos, no ejecuciones: la corrida inicial (intento 1) más tres reintentos (intentos 2, 3 y 4).
 * El cuarto reintento no ocurre — el día se cierra como `parcial`.
 */
export const MAX_REINTENTOS = 3;

/**
 * Nombre del candado (CF-08). Cabe en los 50 caracteres de `system_locks.lock_name`. Desde el bloque 6 (D3)
 * lo COMPARTE la verificación de vigencia SOAT (`flito-soat-vigencia.cron.ts`, que lo importa de aquí): el
 * breaker `runt-vehicle` es de proceso y lo usan también los usuarios, así que dos recorridos en paralelo
 * doblarían la concurrencia contra la pasarela. Con el mismo candado, el segundo proceso espera al
 * siguiente latido.
 */
export const NOMBRE_LOCK = 'flito-soat-vigencia';

/**
 * TTL del candado. Deliberadamente MENOR que la hora del reintento: si el dueño muere sin liberar,
 * el candado tiene que haber caducado antes de que toque el intento siguiente, o el fallo de una
 * instancia congelaría la corrida del día entero. La HU #12096 tendrá que revisarlo si el recorrido
 * real puede tardar más de esto: pasarse del TTL es que otra instancia entre en paralelo.
 */
export const LOCK_TTL_MS = 50 * 60_000;

/**
 * La tabla donde vive el estado del día (HU #12096, migración 0177).
 *
 * `KV_CLAVE_CORRIDA` vivía aquí: la clave de `system_kv` que la HU #12095 usó como estado
 * provisional. La 0177 la BORRA de la base, así que la constante se retira del código en el mismo
 * diff — una clave declarada que ya nadie escribe es una invitación a leerla y creerse el vacío.
 */
const corridas = flitoSoatVerificacionCorridas;

/**
 * Cómo terminó la corrida de un día.
 *
 * `en_curso` es también el estado de «hay un reintento programado»: el día no está cerrado y volverá
 * a intentarse. Lo que lo cierra es `completa` (no quedó nada pendiente) o `parcial` (se agotaron
 * los reintentos y quedaron vehículos sin verificar).
 */
export type EstadoCorrida = 'en_curso' | 'completa' | 'parcial';

export interface EstadoDelDia {
  /** Día en Bogotá, `YYYY-MM-DD`. */
  dia: string;
  estado: EstadoCorrida;
  /** Ejecuciones hechas hoy: 1 es la corrida inicial, 2..4 los reintentos. Es la LLAVE (`max(intento)`), manuales incluidos. */
  intentos: number;
  /**
   * Intentos AUTOMÁTICOS del día (`NOT manual`, RN-D8). Es lo que acota los tres reintentos; un reintento
   * manual no lo mueve. Ausente = sin manuales (igual a `intentos`).
   */
  intentosAutomaticos?: number;
  /** Verificados acumulados del día, para el log. */
  verificados: number;
  /** Sin verificar en el último intento. Mayor que cero es lo que reprograma. */
  pendientes: number;
  /** ISO del momento a partir del cual toca reintentar, o `null` si el día no espera nada más. */
  proximoIntentoEn: string | null;
  actualizadoEn: string;
}

/** Lo que el latido mira del reloj. Separado para poder decidir sin depender de `Date`. */
export interface RelojBogota {
  dia: string;
  hora: number;
  minuto: number;
  /** Instante absoluto, para comparar contra `proximoIntentoEn`. */
  ms: number;
}

export type MotivoEspera =
  /** No es la ventana de arranque y no hay reintento pendiente. */
  | 'fuera_de_ventana'
  /** La corrida del día ya se cerró con éxito. */
  | 'dia_cerrado'
  /** Hay un intento reprogramado, pero todavía no le toca. */
  | 'reintento_no_vencido'
  /** Se agotaron los reintentos: el día quedó parcial. */
  | 'reintentos_agotados'
  /** Este proceso tiene un intento en curso (reentrada del `setInterval`). */
  | 'en_vuelo'
  /** No se pudo leer el estado del día; sin él no se decide nada. */
  | 'estado_ilegible'
  /** Tocaba correr, pero el interruptor del sistema está apagado (RN-D6). */
  | 'interruptor_apagado'
  /** Tocaba correr, pero el interruptor no se pudo leer: falla cerrado (RN-D6). */
  | 'interruptor_ilegible';

export type Decision =
  | { accion: 'esperar'; motivo: MotivoEspera }
  | { accion: 'correr'; intento: number; motivo: 'corrida_inicial' | 'reintento' };

/** Fecha y hora en Bogotá, sin depender de la zona del proceso (RN-D4). */
export function ahoraEnBogota(ahora: Date = new Date()): RelojBogota {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(ahora);
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? '';
  return {
    dia: `${v('year')}-${v('month')}-${v('day')}`,
    // `en-CA` con hour12:false devuelve «24» para la medianoche en algunos runtimes de ICU.
    hora: Number(v('hour')) % 24,
    minuto: Number(v('minute')),
    ms: ahora.getTime(),
  };
}

/** Minutos desde la medianoche de una hora `HH:MM`. Una hora mal formada cae a la de por defecto. */
function minutosDe(hora: string): number {
  const m = /^(\d{2}):(\d{2})/.exec(hora) ?? /^(\d{2}):(\d{2})/.exec(HORA_POR_DEFECTO)!;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** ¿El reloj está dentro de la ventana de arranque del día ([H:M, H:M + 60 min), RN-D7)? */
function enVentanaDeArranque(reloj: RelojBogota, hora: string): boolean {
  const inicio = minutosDe(hora);
  const ahora = reloj.hora * 60 + reloj.minuto;
  return ahora >= inicio && ahora < inicio + VENTANA_ARRANQUE_MIN;
}

/**
 * Qué hacer en este latido. Función pura: todo el comportamiento temporal del cron se decide aquí,
 * que es lo que permite probarlo sin esperar a la madrugada.
 *
 * `hora` es la hora de arranque configurada (`HH:MM`, RN-D7); por defecto, la sembrada.
 *
 * La ventana de arranque es estricta a propósito (AC2: «a cualquier otra hora el latido no hace
 * nada»). Si el proceso estuvo caído la hora 0 entera, ese día no hay corrida inicial y la siguiente
 * es la de mañana; no se inventa un arranque a las 09:00 porque una verificación masiva a media
 * mañana es una decisión de operación, no un rescate automático.
 */
export function decidirCorrida(
  estado: EstadoDelDia | null, reloj: RelojBogota, hora: string = HORA_POR_DEFECTO,
): Decision {
  // Día sin estado: o es la ventana de arranque, o no hay nada que hacer. La hora solo cuenta aquí:
  // con corrida hoy, un cambio de hora no la repite (RN-D7).
  if (!estado || estado.dia !== reloj.dia) {
    return enVentanaDeArranque(reloj, hora)
      ? { accion: 'correr', intento: 1, motivo: 'corrida_inicial' }
      : { accion: 'esperar', motivo: 'fuera_de_ventana' };
  }

  if (estado.estado === 'completa') return { accion: 'esperar', motivo: 'dia_cerrado' };
  if (estado.estado === 'parcial') return { accion: 'esperar', motivo: 'reintentos_agotados' };

  // `en_curso`: o hay un intento en vuelo, o hay uno reprogramado. Los dos casos se distinguen por
  // el reloj y no por una bandera, y esa es justamente la propiedad que hace que un proceso que
  // muere a mitad de la corrida no congele el día: el intento siguiente ya estaba fechado ANTES de
  // empezar el actual, así que a la hora se retoma solo.
  if (estado.proximoIntentoEn === null) return { accion: 'esperar', motivo: 'reintentos_agotados' };
  const vence = Date.parse(estado.proximoIntentoEn);
  if (Number.isNaN(vence) || reloj.ms < vence) return { accion: 'esperar', motivo: 'reintento_no_vencido' };

  return { accion: 'correr', intento: estado.intentos + 1, motivo: 'reintento' };
}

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
      // RN-D8: el manual no cuenta en los tres reintentos ni ancla la cadencia.
      intentosAutomaticos: sql<number | null>`(count(*) filter (where not ${corridas.manual}))::int`,
      anclaAutomatica: sql<string | null>`max(${corridas.iniciadaEn}) filter (where not ${corridas.manual})`,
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
  // RN-D8: sin manuales en el día, los dos números coinciden con la llave y con el último arranque.
  const intentosAutomaticos = agregado.intentosAutomaticos == null
    ? ultimoIntento : Number(agregado.intentosAutomaticos);
  const ancla = aFecha(agregado.anclaAutomatica) ?? iniciada;
  const sigueViva = estado === 'en_curso' && intentosAutomaticos <= MAX_REINTENTOS;

  return {
    dia,
    estado,
    intentos: ultimoIntento,
    intentosAutomaticos,
    // Del DÍA entero y no del último intento: los verificados se acumulan sobre las filas del día,
    // que es para lo que la llave lleva el `intento` dentro.
    verificados: Number(agregado.verificados ?? 0),
    // Del ÚLTIMO intento: `pendientes` es «cuántos quedaron sin verificar la última vez», y es lo
    // que decide si hay reintento. Sumarlo sobre el día contaría cuatro veces al mismo vehículo.
    pendientes: Number(fila.fallidos ?? 0),
    proximoIntentoEn: sigueViva && ancla ? new Date(ancla.getTime() + REINTENTO_MS).toISOString() : null,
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
  estado: EstadoDelDia, resumen?: ResultadoRecorridoVigencia, extra: { manual?: boolean; falloInterno?: boolean } = {},
): Promise<void> {
  const marca = new Date(estado.actualizadoEn);

  if (!resumen) {
    // ENTRADA. `cerrada_en: null` explícito: si un intento anterior con el mismo número hubiera
    // cerrado (reintento del mismo número tras un reinicio), dejar la marca vieja diría que este
    // arrancó ya cerrado. Bloque 5: `manual` (RN-D8), el primer latido y `fallo_interno` en falso.
    const entrada = {
      estado: estado.estado, iniciadaEn: marca, cerradaEn: null,
      manual: extra.manual ?? false, latidoEn: marca, falloInterno: false,
    };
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
    // Los REALES del recorrido (FI): con una falla interna, `estado.pendientes` es el `Math.max(1, …)`
    // que solo decide el cierre y no son vehículos sin respuesta del RUNT.
    fallidos: resumen.pendientes,
    adquiridos: resumen.adquiridos ?? 0,
    falloInterno: extra.falloInterno ?? false,
    motivos: resumen.motivos,
  };
  await db.insert(corridas)
    .values({ dia: estado.dia, intento: estado.intentos, iniciadaEn: marca, ...cierre })
    .onConflictDoUpdate({ target: [corridas.dia, corridas.intento], set: cierre });
}

/** Una fila de intento del día, tal como la consume `consolidarCorrida` (bloque 5, D6). Solo conteos. */
export interface FilaCorridaDelDia {
  intento: number;
  manual: boolean;
  estado: string;
  total: number;
  verificados: number;
  adquiridos: number | null;
  fallidos: number;
  iniciadaEn: Date | string | null;
  cerradaEn: Date | string | null;
  latidoEn: Date | string | null;
  falloInterno: boolean;
  /** Bloque 6b (0337): desglose del universo del intento; `null` = desconocido (fila anterior). */
  totalSoat: number | null;
  totalDerechos: number | null;
}

/**
 * Las filas del día (2 a 8). Sin `orderBy`: quien las consume ordena por `intento` en JS, que es lo
 * que el mock passthrough de la suite sí deja comprobar.
 */
export async function leerFilasDelDia(dia: string): Promise<FilaCorridaDelDia[]> {
  return db
    .select({
      intento: corridas.intento,
      manual: corridas.manual,
      estado: corridas.estado,
      total: corridas.total,
      verificados: corridas.verificados,
      adquiridos: corridas.adquiridos,
      fallidos: corridas.fallidos,
      iniciadaEn: corridas.iniciadaEn,
      cerradaEn: corridas.cerradaEn,
      latidoEn: corridas.latidoEn,
      falloInterno: corridas.falloInterno,
      totalSoat: corridas.totalSoat,
      totalDerechos: corridas.totalDerechos,
    })
    .from(corridas)
    .where(eq(corridas.dia, dia));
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

  // RN-D6/RN-D7: encendido y hora, en cada latido (la hora decide la ventana). Ilegible = falla cerrado.
  let config: { encendido: boolean; hora: string };
  try {
    config = await leerConfiguracionDetector();
  } catch (e) {
    log.error(
      { host: HOST_ID, dia: reloj.dia, err: nombreDeError(e) },
      'no se pudo leer el interruptor del detector de adquirido: no corre (falla cerrado)',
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

  // RN-D6: el apagado solo cuenta en los disparos y ANTES del candado: esta instancia no pide nada, no
  // escribe nada y no consulta el RUNT.
  if (!config.encendido) {
    const clave = `${reloj.dia}#${decision.intento}`;
    // Solo silencia el log: la ventana de arranque (una hora) y un reintento vencido repetirían la línea cada
    // latido. La idempotencia de la corrida sigue en la base, no aquí.
    if (ultimoApagadoAnunciado !== clave) {
      ultimoApagadoAnunciado = clave;
      log.info(
        { host: HOST_ID, dia: reloj.dia, intento: decision.intento },
        'detector de adquirido APAGADO por el interruptor del sistema: no corre',
      );
    }
    return { accion: 'esperar', motivo: 'interruptor_apagado' };
  }

  enVuelo = true;
  try {
    const corrio = await withLock(NOMBRE_LOCK, LOCK_TTL_MS, async () => {
      // RN-D8: re-lectura DENTRO del candado. Si un reintento manual cambió el día mientras este latido
      // esperaba, la decisión ya no es la misma y no se escribe nada.
      const releido = await leerEstadoDelDia(reloj.dia);
      const otra = decidirCorrida(releido, reloj, config.hora);
      if (otra.accion !== 'correr' || otra.intento !== decision.intento) {
        log.info(
          { host: HOST_ID, dia: reloj.dia, intento: decision.intento },
          'el estado del día cambió antes del candado: este latido no corre',
        );
        return;
      }
      await correrIntento(await abrirIntento(reloj, decision.intento, releido));
    });
    if (corrio === null) {
      log.info(
        { host: HOST_ID, dia: reloj.dia, intento: decision.intento, lock: NOMBRE_LOCK },
        'otra instancia tiene la corrida de vigencia: esta no consulta nada',
      );
    }
  } finally {
    enVuelo = false;
  }

  return decision;
}

/** Lo que la escritura de entrada deja listo para correr el intento (bloque 5, D5). */
export interface IntentoAbierto {
  reloj: RelojBogota;
  /** La LLAVE de la fila: `max(intento) + 1`, manuales incluidos. */
  intento: number;
  manual: boolean;
  /** Ordinal AUTOMÁTICO de este intento (RN-D8). En un manual, el de los automáticos ya hechos. */
  ordinal: number;
  base: EstadoDelDia;
  acumuladoPrevio: number;
  siguiente: string | null;
  /** Estado del día antes del manual: lo que conserva si no completa (RN-D8). */
  estadoPrevio: EstadoCorrida;
}

/**
 * La escritura de ENTRADA de un intento, ya dentro del candado.
 *
 * El estado se escribe DOS veces y no una: al empezar, con el siguiente intento ya fechado, y al
 * terminar, con el resultado. La escritura de entrada es la que hace que un proceso que muere a
 * mitad no deje el día colgado —a la hora, otra instancia (o esta misma tras reiniciar) ve un
 * reintento vencido y sigue—, y la que impide que un intento que se alargue más de una hora se
 * solape consigo mismo. Sin ella, un `en_curso` sin fecha sería un día muerto.
 *
 * Partida de `correrIntento` (bloque 5) para que el POST del reintento manual responda con la fila ya
 * abierta y corra el recorrido en segundo plano.
 */
export async function abrirIntento(
  reloj: RelojBogota, intento: number, previo: EstadoDelDia | null, opciones: { manual?: boolean } = {},
): Promise<IntentoAbierto> {
  const manual = opciones.manual ?? false;
  // Lo del día de AYER no se arrastra: sin el guardia por día, un intento que muriera a mitad
  // dejaría escritos los pendientes de la corrida anterior como si fueran los de hoy.
  const deHoy = previo && previo.dia === reloj.dia ? previo : null;
  const acumuladoPrevio = deHoy?.verificados ?? 0;
  const automaticosPrevios = deHoy ? (deHoy.intentosAutomaticos ?? deHoy.intentos) : 0;
  // RN-D8: el manual no cuenta; el automático es el siguiente de los automáticos, no de la llave.
  const ordinal = manual ? automaticosPrevios : automaticosPrevios + 1;
  // La cadencia se mide desde el ARRANQUE del intento AUTOMÁTICO: 00:10, 01:10, 02:10, 03:10, pase lo
  // que pase con la duración de cada pasada (CF-06). Un manual conserva la del día.
  const siguiente = manual
    ? (deHoy?.proximoIntentoEn ?? null)
    : (ordinal <= MAX_REINTENTOS ? new Date(reloj.ms + REINTENTO_MS).toISOString() : null);
  const estadoPrevio: EstadoCorrida = manual && deHoy ? deHoy.estado : 'en_curso';

  const base: EstadoDelDia = {
    dia: reloj.dia,
    estado: estadoPrevio,
    intentos: intento,
    intentosAutomaticos: ordinal,
    verificados: acumuladoPrevio,
    pendientes: deHoy?.pendientes ?? 0,
    proximoIntentoEn: siguiente,
    actualizadoEn: new Date(reloj.ms).toISOString(),
  };
  await guardarEstadoDelDia(base, undefined, { manual });

  log.info(
    { host: HOST_ID, dia: reloj.dia, intento, manual, maxReintentos: MAX_REINTENTOS },
    manual
      ? 'corrida de vigencia del SOAT: reintento manual'
      : (ordinal === 1 ? 'corrida de vigencia del SOAT: arranca' : 'corrida de vigencia del SOAT: reintento'),
  );
  return { reloj, intento, manual, ordinal, base, acumuladoPrevio, siguiente, estadoPrevio };
}

/** Bloque 5, D3: ¿se puede tomar la tanda siguiente? Lee el interruptor; ilegible = no (falla cerrado). */
async function detectorSigueEncendido(): Promise<boolean> {
  try {
    return (await leerConfiguracionDetector()).encendido;
  } catch {
    return false;
  }
}

/**
 * El recorrido y la escritura de CIERRE de un intento ya abierto. Con el latido de 60 s mientras corre
 * (bloque 5, D2) y el avance volcado por tanda.
 */
export async function correrIntento(a: IntentoAbierto): Promise<void> {
  const { reloj, intento, manual, ordinal, base, acumuladoPrevio, siguiente } = a;
  const avance = new AvanceIntento(reloj.dia, intento);
  avance.iniciarLatido();

  let resumen: ResultadoRecorridoVigencia;
  let fallo: string | null = null;

  try {
    // Punto de extensión de la HU #12096. De aquí solo salen conteos: ningún identificador de
    // vehículo ni de persona llega a este archivo, que es lo que hace trivial el AC7.
    // ADR-0055 Bloque 2: la corrida hace el SOAT (vigencia + adquirido) y la cola de derechos.
    resumen = await recorrerDetectorAdquirido(
      { dia: reloj.dia, intento }, { avance, debeSeguir: detectorSigueEncendido },
    );
  } catch (e) {
    // El NOMBRE del error, nunca su mensaje: ese texto viene de la #12096 y puede traer una placa.
    fallo = nombreDeError(e);
    // FI: los conteos parciales REALES salen del avance, no de un resumen en cero.
    const parcial = avance.instantanea();
    resumen = {
      considerados: parcial.total, verificados: parcial.verificados, pendientes: parcial.fallidos,
      cambiaron: 0, adquiridos: parcial.adquiridos, motivos: {},
    };
  } finally {
    avance.detenerLatido();
  }

  const { considerados, verificados, cambiaron } = resumen;
  // Un recorrido que revienta es el caso extremo de «quedaron vehículos sin verificar»: para DECIDIR el
  // cierre se trata igual que un pendiente, y así el reintento horario lo cubre (FI). No se persiste así.
  const pendientes = fallo ? Math.max(1, resumen.pendientes) : resumen.pendientes;
  let cierre: EstadoCorrida;
  if (manual) {
    // RN-D8: completa solo si no deja nada ni falla; si no, el estado previo del día.
    cierre = pendientes === 0 ? 'completa' : a.estadoPrevio;
  } else {
    const agotados = ordinal > MAX_REINTENTOS;
    cierre = pendientes === 0 ? 'completa' : (agotados ? 'parcial' : 'en_curso');
  }

  // El resumen viaja al CIERRE y no a la entrada: es lo que distingue las dos escrituras y lo que
  // llena `total`/`verificados`/`cambiaron`/`fallidos`/`motivos` de la fila de esta corrida.
  await guardarEstadoDelDia({
    ...base,
    estado: cierre,
    verificados: acumuladoPrevio + verificados,
    pendientes,
    proximoIntentoEn: cierre === 'en_curso' ? siguiente : null,
    actualizadoEn: new Date().toISOString(),
  }, resumen, { falloInterno: fallo !== null });

  const datos = {
    host: HOST_ID,
    dia: reloj.dia,
    intento,
    manual,
    considerados,
    verificados,
    verificadosDelDia: acumuladoPrevio + verificados,
    // Cuántos CAMBIARON de vigencia esta noche (HU #12096). Es un conteo, como el resto: la lista de
    // cuáles vive en `audit_logs`, con su id de SOAT y sin placa.
    cambiaron,
    adquiridos: resumen.adquiridos,
    pendientes: resumen.pendientes,
    estado: cierre,
    // Vocabulario CERRADO de cuatro tokens más `reintentos` y `apagado` (`ResumenMotivosCorrida`). Es
    // lo que permite distinguir en DEV un timeout de un circuito abierto sin que el mensaje de la
    // pasarela —texto de un tercero, que puede traer una placa dentro— entre nunca en el log.
    ...(Object.keys(resumen.motivos).length > 0 ? { motivos: resumen.motivos } : {}),
    ...(fallo ? { err: fallo, falloInterno: true } : {}),
  };

  if (fallo) {
    log.error(datos, 'corrida de vigencia del SOAT: el recorrido falló (falla interna)');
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

/** Arranca el cron. Se programa siempre: el interruptor del sistema decide en cada disparo (RN-D6). */
export function startAdquiridoDetectorCron(): void {
  if (timer) return;

  log.info({
    host: HOST_ID,
    zona: ZONA,
    horaPorDefecto: HORA_POR_DEFECTO,
    latidoMin: LATIDO_MS / 60_000,
    maxReintentos: MAX_REINTENTOS,
  }, 'detector de adquirido programado; el interruptor del sistema decide en cada disparo');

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
export function stopAdquiridoDetectorCron(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    log.info({ host: HOST_ID }, 'verificación de vigencia del SOAT detenida');
  }
}
