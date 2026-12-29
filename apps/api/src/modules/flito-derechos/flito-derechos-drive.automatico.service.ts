// Corrida automática del Drive de derechos (Épica #15156): interruptor, hora y barrido.
//
// El interruptor vive en `flito_derechos_drive_automatico` (una fila, nace apagada). La corrida solo
// toma lo NO procesado y modificado después del último encendido: encender no gasta OCR sobre el
// histórico acumulado; eso se hace a pedido con «Procesar todo».

import { and, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import {
  ESTADO_PROCESAMIENTO, flitoDerechosDriveAutomatico as tabla, procesamientoCuentas, users,
} from '../../db/schema.js';
import { SessionExpiredError, SittiConfigError, SittiNoAccessError, sittiDriveConfigured } from '../../services/sittiDrive.js';
import { loggerFor } from '../../shared/logger.js';
import { archivosDelDrive, procesarArchivoDrive, yaProcesado } from './flito-derechos-drive.service.js';
import type { DerechoCtx } from './flito-derechos.service.js';

const log = loggerFor('flito-derechos-drive-automatico');

/** Fallos de un archivo desde el último encendido a partir de los cuales la corrida lo deja. */
export const MAX_FALLOS_CORRIDA = 3;

/** La sesión, el acceso o la configuración de SITTI caídos no son culpa del archivo: no cuentan. */
const ERRORES_DE_SITTI = new Set([
  new SessionExpiredError().message, new SittiNoAccessError().message, new SittiConfigError().message,
]);

/** Ids que ya agotaron sus intentos automáticos. Apagar y encender mueve `desde` y los libera. */
async function agotados(fileIds: string[], desde: Date): Promise<Set<string>> {
  if (fileIds.length === 0) return new Set();
  const filas = await db.select({ fileId: procesamientoCuentas.driveFileId, error: procesamientoCuentas.error })
    .from(procesamientoCuentas)
    .where(and(
      eq(procesamientoCuentas.estado, ESTADO_PROCESAMIENTO.ERROR),
      inArray(procesamientoCuentas.driveFileId, fileIds),
      gt(procesamientoCuentas.createdAt, desde),
    ));
  const fallos = new Map<string, number>();
  for (const f of filas) {
    if (f.fileId && !ERRORES_DE_SITTI.has(f.error ?? '')) fallos.set(f.fileId, (fallos.get(f.fileId) ?? 0) + 1);
  }
  return new Set([...fallos].filter(([, n]) => n >= MAX_FALLOS_CORRIDA).map(([id]) => id));
}

/** Zona del negocio. Se resuelve con Intl y no con la del contenedor, que en Docker es UTC. */
const ZONA = 'America/Bogota';

/** Fecha y hora en Bogotá, sin depender de la zona del proceso. */
export function ahoraEnBogota(): { dia: string; hora: number } {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? '';
  return { dia: `${v('year')}-${v('month')}-${v('day')}`, hora: Number(v('hour')) };
}

export interface EstadoAutomatico {
  activo: boolean;
  hora: number;
  activadoDesde: string | null;
  actualizadoEn: string | null;
  actualizadoPor: string | null;
  /** La corrida de hoy (Bogotá) ya se hizo: la próxima es mañana, sea cual sea la hora. */
  corridaHoy: boolean;
  /** false = SITTI sin configurar: el interruptor se puede guardar, pero no corre nada. */
  disponible: boolean;
}

export async function leerAutomatico(): Promise<EstadoAutomatico> {
  const [fila] = await db.select({
    activo: tabla.activo, hora: tabla.hora, activadoDesde: tabla.activadoDesde,
    actualizadoEn: tabla.actualizadoEn, actualizadoPor: users.name, ultimaCorridaDia: tabla.ultimaCorridaDia,
  }).from(tabla).leftJoin(users, eq(users.id, tabla.actualizadoPor)).where(eq(tabla.id, 1)).limit(1);
  return {
    activo: fila?.activo ?? false,
    hora: fila?.hora ?? 9,
    activadoDesde: fila?.activadoDesde?.toISOString() ?? null,
    actualizadoEn: fila?.actualizadoEn?.toISOString() ?? null,
    actualizadoPor: fila?.actualizadoPor ?? null,
    corridaHoy: fila?.ultimaCorridaDia === ahoraEnBogota().dia,
    disponible: sittiDriveConfigured(),
  };
}

export async function guardarAutomatico(activo: boolean, hora: number, userId: number): Promise<EstadoAutomatico> {
  const ahora = new Date();
  // El corte se mueve solo al pasar de apagado a encendido; cambiar la hora estando encendido lo
  // conserva. En el `SET` de Postgres, `tabla.activo` es el valor ANTERIOR de la fila.
  const corte = activo
    ? sql`CASE WHEN ${tabla.activo} THEN ${tabla.activadoDesde} ELSE now() END`
    : sql`NULL`;
  await db.insert(tabla)
    .values({ id: 1, activo, hora, activadoDesde: activo ? ahora : null, actualizadoEn: ahora, actualizadoPor: userId })
    .onConflictDoUpdate({
      target: tabla.id,
      set: { activo, hora, activadoDesde: corte, actualizadoEn: ahora, actualizadoPor: userId },
    });
  return leerAutomatico();
}

/**
 * Reclama la corrida del día en una sola sentencia: devuelve el corte si está encendida, es la hora y
 * ese día no se había corrido. Al vivir en la base, un reinicio del proceso no la repite.
 */
export async function reclamarCorrida(dia: string, hora: number): Promise<Date | null> {
  const [fila] = await db.update(tabla)
    .set({ ultimaCorridaDia: dia })
    .where(and(
      eq(tabla.id, 1), eq(tabla.activo, true), eq(tabla.hora, hora),
      or(isNull(tabla.ultimaCorridaDia), ne(tabla.ultimaCorridaDia, dia)),
    ))
    .returning({ activadoDesde: tabla.activadoDesde });
  return fila?.activadoDesde ?? null;
}

export interface ResultadoBarrido {
  candidatos: number;
  procesados: string[];
  fallidos: Array<{ archivo: string; detalle: string }>;
}

/** Procesa lo no procesado, modificado después de `desde` y que aún no agotó sus intentos. */
export async function barrerDrive(ctx: DerechoCtx, desde: Date): Promise<ResultadoBarrido> {
  const nuevos = (await archivosDelDrive()).filter((a) =>
    !a.procesadoEn && a.modificadoEn !== null && new Date(a.modificadoEn) > desde);
  const sinIntentos = await agotados(nuevos.map((a) => a.fileId), desde);
  const pendientes = nuevos.filter((a) => !sinIntentos.has(a.fileId));

  const res: ResultadoBarrido = { candidatos: pendientes.length, procesados: [], fallidos: [] };
  for (const a of pendientes) {
    try {
      // Apagar el interruptor detiene la corrida en curso antes del siguiente archivo.
      if (!(await leerAutomatico()).activo) break;
      if (await yaProcesado(a.fileId)) continue;
      await procesarArchivoDrive(a.fileId, ctx);
      res.procesados.push(a.nombre);
    } catch (e) {
      // Un consolidado que falla no detiene los demás; una sesión caída sí, fallarían todos.
      const detalle = e instanceof Error ? e.message : 'Error desconocido';
      res.fallidos.push({ archivo: a.nombre, detalle });
      if (e instanceof SessionExpiredError || e instanceof SittiNoAccessError || e instanceof SittiConfigError) break;
    }
  }
  // Solo conteos: el detalle de un fallo puede traer parámetros SQL con nombres de persona.
  log.info({
    candidatos: res.candidatos, procesados: res.procesados.length, fallidos: res.fallidos.length, sinIntentos: sinIntentos.size,
  }, 'Barrido del Drive completado');
  return res;
}
