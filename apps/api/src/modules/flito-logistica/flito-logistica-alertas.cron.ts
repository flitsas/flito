// Épica #15021, bloque 5 (delta §3.3; P-B5-4) — PROGRAMACIÓN de las alertas diarias de logística. El cálculo y el
// encolado viven en `flito-logistica-alertas.service.ts`. Molde: `flito-avisos/flito-avisos.cron.ts`.
//
//   · Latido cada 5 minutos; corre en la ventana de 07:00 a 08:00, hora de COLOMBIA (`relojBogota`, no la del
//     contenedor), una vez al día por proceso (`ultimoDia`, `enVuelo`).
//   · Solo en día hábil: `esDiaHabil(hoy, festivos)`, con los festivos de Operaciones (`festivosEntre`). Un fin de semana
//     o un festivo no avisa, y el día queda marcado: no se vuelve a mirar en los latidos siguientes.
//   · Un solo servidor: la corrida va dentro de `withLock('flito-logistica-alertas', 10 min)`; la instancia sin candado
//     lo registra y no encola nada. Repetirla es inocuo: la clave del aviso es idempotente.
//   · Sin variable de entorno: los avisos solo guardan referencias y conteos.
//   · Si ninguna réplica corre en la ventana, ese día no hay alerta (diseño §13.4; riesgo R8): «Hoy» la sigue
//     calculando al leer.
//
// Logs: conteos por tipo, el día y el host. Ningún nombre, placa ni id de persona.
import os from 'os';
import { db } from '../../db/client.js';
import { loggerFor } from '../../shared/logger.js';
import { withLock } from '../../shared/utils/lock.js';
import { relojBogota } from '../../shared/utils/reloj-bogota.js';
import { esDiaHabil } from './flito-logistica.dias-habiles.js';
import { encolarAlertasLogistica, type ResultadoAlertas } from './flito-logistica-alertas.service.js';
import { festivosEntre } from './flito-logistica-recogida.ots.js';

const log = loggerFor('flito-logistica-alertas-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;

export const HORA_ALERTAS_LOGISTICA = 7;
export const LATIDO_ALERTAS_LOGISTICA_MS = 5 * 60_000;
export const NOMBRE_LOCK_ALERTAS_LOGISTICA = 'flito-logistica-alertas';
export const LOCK_TTL_ALERTAS_LOGISTICA_MS = 10 * 60_000;

const nombreDeError = (e: unknown): string => (e instanceof Error && e.name ? e.name : 'error');

let ultimoDia: string | null = null;
let enVuelo = false;

/** Solo para tests: olvida el día corrido. */
export function reiniciarEstadoAlertasLogistica(): void { ultimoDia = null; enVuelo = false; }

export type ResultadoLatidoAlertas =
  | 'fuera_de_ventana' | 'ya_corrio_hoy' | 'en_vuelo' | 'no_habil' | 'otra_instancia' | 'corrida' | 'fallo';

/** Conteos planos para el log: `<tipo>.<conteo>`. */
const conteosParaLog = (r: ResultadoAlertas): Record<string, number> => Object.fromEntries(
  Object.entries(r.porTipo).flatMap(([tipo, c]) => Object.entries(c).map(([k, v]) => [`${tipo}.${k}`, v])),
);

/** Un latido. Exportado para ejercer la programación sin `setInterval`. */
export async function latidoAlertas(ahora: Date = new Date()): Promise<ResultadoLatidoAlertas> {
  const { dia, hora } = relojBogota(ahora);
  if (hora !== HORA_ALERTAS_LOGISTICA) return 'fuera_de_ventana';
  if (ultimoDia === dia) return 'ya_corrio_hoy';
  if (enVuelo) return 'en_vuelo';

  enVuelo = true;
  try {
    // [P-B5-4] Una alerta por día HÁBIL: fin de semana o festivo de Operaciones, sin aviso.
    if (!esDiaHabil(dia, await festivosEntre(db, dia, dia))) {
      ultimoDia = dia;
      log.info({ host: HOST_ID, dia }, 'alertas de logística: hoy no es día hábil, no se avisa');
      return 'no_habil';
    }
    const r = await withLock(NOMBRE_LOCK_ALERTAS_LOGISTICA, LOCK_TTL_ALERTAS_LOGISTICA_MS, () => encolarAlertasLogistica({ ahora }));
    ultimoDia = dia;
    if (r === null) {
      log.info({ host: HOST_ID, dia, lock: NOMBRE_LOCK_ALERTAS_LOGISTICA }, 'otra instancia tiene las alertas de logística: esta no encola nada');
      return 'otra_instancia';
    }
    log.info({ host: HOST_ID, dia, ...conteosParaLog(r) }, 'alertas de logística: corrida completa');
    return 'corrida';
  } catch (e) {
    // Sin marcar el día: el latido siguiente de la ventana lo reintenta (la clave evita duplicados).
    log.error({ host: HOST_ID, dia, err: nombreDeError(e) }, 'alertas de logística: la corrida falló');
    return 'fallo';
  } finally {
    enVuelo = false;
  }
}

let timer: NodeJS.Timeout | null = null;

export function startLogisticaAlertasCron(): void {
  if (timer) return;
  log.info({ host: HOST_ID, hora: HORA_ALERTAS_LOGISTICA }, 'alertas diarias de logística ACTIVAS');
  timer = setInterval(() => {
    void latidoAlertas().catch((e) => log.error({ host: HOST_ID, err: nombreDeError(e) }, 'latido de las alertas de logística'));
  }, LATIDO_ALERTAS_LOGISTICA_MS);
  timer.unref();
}

export function stopLogisticaAlertasCron(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    log.info({ host: HOST_ID }, 'alertas diarias de logística detenidas');
  }
}
