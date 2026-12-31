// FLITO avisos — lectura, «visto», historial y purga (Épica #14707, ADR-0049 §7, diseño §3.3). La escritura vive en
// `flito-avisos.escritura.ts` (la llaman el descarte y, desde la Épica #15021, los eventos de logística, dentro de su
// transacción); el web push, en `flito-avisos-push.*`.
//
// ── Reglas de negocio ────────────────────────────────────────────────────────────────────────────
//
// RN-AV1  Cada usuario ve SOLO sus avisos (`usuario_id` = el del token). Nunca hay un parámetro de usuario.
// RN-AV2  La lectura trae los NO vistos, del más reciente al más antiguo (desempate por id), como mucho
//         `MAX_AVISOS_USUARIO`, y el conteo total de no vistos. La placa y el radicado se resuelven con JOIN
//         al leer (el aviso solo guarda referencias, Ley 1581): la placa es la del trámite (RN-13585-P) y, si
//         el aviso no tiene trámite, la del vehículo del SOAT.
// RN-AV3  «Visto» marca la lista EXACTA de ids que la pantalla mostró (no «todos»: un retiro que llegó después
//         de pintar el aviso no se oculta). Idempotente: un aviso ya visto conserva su `visto_en`. Un id ajeno o
//         inexistente se ignora en silencio: la respuesta solo cuenta lo propio que cambió, sin decir qué no
//         existe (no es un oráculo de pertenencia).
// RN-AV4  Purga (cron diario): se borran los VISTOS con `visto_en` de hace más de 90 días y los NO VISTOS con
//         `creado_en` de hace más de 180. Frontera inclusiva. Lotes acotados por corrida.
// RN-AV5  (Épica #15021) DTO UNIÓN por `tipo`, con la misma forma en las dos variantes: `solicitud_retirada` lleva
//         concepto, motivo, radicado y placa (lo de siempre) y `null` en lo de logística; un aviso de logística lleva
//         sus referencias, el alias del organismo y el nombre de la compañía (JOIN al leer, ADR-0049 §7) y `null` en
//         concepto, motivo, radicado y placa: ningún dato del titular del trámite.
//         `pii_access_log` (lo registra la ruta, que es quien responde): `solicitud_retirada` sigue exenta (placa y
//         radicado, ADR-0049 §8); una página con avisos de logística CON compañía se registra (regla 16 de AGENTS.md:
//         con un cliente persona natural, `clients.name` es su nombre). Este servicio solo devuelve la página.
//         Épica #15202: un aviso de tickets lleva el ticket, su número (JOIN al leer) y la cantidad; nada de quien reportó,
//         así que tampoco se registra.
// RN-AV6  (Épica #15021) Historial: la bitácora personal de los últimos `DIAS_HISTORIAL_AVISOS` días, vistos y no
//         vistos, `MAX_AVISOS_HISTORIAL` por página, del más reciente al más antiguo (desempate por id). El cursor es
//         el id del último aviso de la página anterior; un cursor ajeno o inexistente devuelve una página vacía (no
//         es un oráculo de pertenencia).
// RN-AV7  (Épica #15021, bloque 5) [R6] La lectura admite un `tipo` opcional (un enum de `TIPOS_AVISO_USUARIO`, sin
//         PII): con él, la lista y el total son de ese tipo, con el mismo tope, el mismo orden y el mismo registro en
//         `pii_access_log` que la ruta hace de la página. Es una condición más en el `where`.
// RN-AV8  (Épica #15021, bloque 5) [X1] El conteo es el `count` de los no vistos PROPIOS (RN-AV1): lo que sondea la
//         campana. No proyecta nada del aviso, así que no registra `pii_access_log`.
//
// Logs: conteos e ids de usuario; nunca la placa.
import { and, count, desc, eq, gte, inArray, isNull, lte, sql, type SQL } from 'drizzle-orm';
import {
  DIAS_HISTORIAL_AVISOS, MAX_AVISOS_HISTORIAL, MAX_AVISOS_USUARIO,
  type AvisoUsuarioDto, type AvisosUsuarioRespuesta, type ConteoAvisosRespuesta, type HistorialAvisosRespuesta,
  TIPOS_AVISO_TICKET, type MotivoDescarte, type RefTipoAviso, type TipoAvisoLogistica, type TipoAvisoTicket, type TipoAvisoUsuario,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoAvisosUsuario, flitoTickets, flitoTramites, organismosTransitoConfig } from '../../db/schema.js';

const A = flitoAvisosUsuario;

/** RN-AV4. */
export const DIAS_PURGA_VISTOS = 90;
export const DIAS_PURGA_NO_VISTOS = 180;
/** Filas por sentencia de purga (RN-AV4): el atraso de un primer encendido se drena en pocas corridas. */
export const LOTE_PURGA_AVISOS = 5000;

const DIA_MS = 24 * 60 * 60 * 1000;

/** RN-AV2: la placa del trámite; si el aviso no tiene trámite, la del vehículo del SOAT descartado. */
const PLACA = sql<string | null>`COALESCE(${flitoTramites.plateComplete},
  (SELECT v.plate FROM vehicles v WHERE v.id = ${flitoTramites.vehiculoId}),
  (SELECT v.plate FROM flito_soat s JOIN vehicles v ON v.id = s.vehiculo_id
     WHERE ${A.concepto} = 'soat' AND s.id = ${A.registroId}))`;

/** RN-AV5: el alias del organismo; sin alias, su código. */
const ORGANISMO_NOMBRE = sql<string | null>`COALESCE(${organismosTransitoConfig.alias}, ${organismosTransitoConfig.codigo})`;

const aIso = (d: Date | string | null): string | null => (d === null ? null : new Date(d).toISOString());

/** Columnas y JOIN comunes a la lectura y al historial. */
function consultaAvisos() {
  return db.select({
    id: A.id, tipo: A.tipo, concepto: A.concepto, motivo: A.motivo, creadoEn: A.creadoEn, vistoEn: A.vistoEn,
    idFlit: flitoTramites.idFlit, placa: PLACA,
    refTipo: A.refTipo, refId: A.refId, cantidad: A.cantidad,
    organismoNombre: ORGANISMO_NOMBRE, companiaNombre: clients.name, numero: flitoTickets.numero,
  }).from(A)
    .leftJoin(flitoTramites, eq(flitoTramites.id, A.tramiteId))
    .leftJoin(organismosTransitoConfig, eq(organismosTransitoConfig.codigo, A.organismoCodigo))
    .leftJoin(clients, eq(clients.id, A.companiaId))
    .leftJoin(flitoTickets, and(eq(A.refTipo, 'ticket'), eq(flitoTickets.id, A.refId)))
    .$dynamic();
}

type FilaAviso = Awaited<ReturnType<typeof consultaAvisos>>[number];

/** RN-AV5: fila → DTO de la unión. */
export function avisoADto(f: FilaAviso): AvisoUsuarioDto {
  const creadoEn = new Date(f.creadoEn).toISOString();
  const vistoEn = aIso(f.vistoEn);
  if (f.tipo === 'solicitud_retirada') {
    return {
      id: f.id, tipo: 'solicitud_retirada', creadoEn, vistoEn,
      // El CHECK `flito_avisos_usuario_solicitud_chk` los exige en este tipo.
      concepto: f.concepto!, motivo: f.motivo! as MotivoDescarte,
      idFlit: f.idFlit ?? null, placa: f.placa ?? null,
      refTipo: null, refId: null, organismoNombre: null, companiaNombre: null, cantidad: null,
    };
  }
  if ((TIPOS_AVISO_TICKET as readonly string[]).includes(f.tipo)) {
    return {
      id: f.id, tipo: f.tipo as TipoAvisoTicket, creadoEn, vistoEn,
      concepto: null, motivo: null, idFlit: null, placa: null, organismoNombre: null, companiaNombre: null,
      refTipo: (f.refTipo ?? null) as 'ticket' | 'incidente' | null, refId: f.refId ?? null, numero: f.numero ?? null, cantidad: f.cantidad ?? null,
    };
  }
  return {
    id: f.id, tipo: f.tipo as TipoAvisoLogistica, creadoEn, vistoEn,
    concepto: null, motivo: null, idFlit: null, placa: null,
    refTipo: (f.refTipo ?? null) as RefTipoAviso | null, refId: f.refId ?? null,
    organismoNombre: f.organismoNombre ?? null, companiaNombre: f.companiaNombre ?? null, cantidad: f.cantidad ?? null,
  };
}

/** RN-AV1/RN-AV2: los avisos no vistos del usuario y su conteo total. [R6] RN-AV7: con `tipo`, solo los de ese tipo. */
export async function listarAvisosNoVistos(usuarioId: number, tipo?: TipoAvisoUsuario): Promise<AvisosUsuarioRespuesta> {
  const propiosNoVistos = and(eq(A.usuarioId, usuarioId), isNull(A.vistoEn), tipo ? eq(A.tipo, tipo) : undefined)!;
  const [filas, [total]] = await Promise.all([
    consultaAvisos().where(propiosNoVistos).orderBy(desc(A.creadoEn), desc(A.id)).limit(MAX_AVISOS_USUARIO),
    db.select({ n: count() }).from(A).where(propiosNoVistos),
  ]);
  return { avisos: filas.map(avisoADto), noVistos: Number(total?.n ?? 0) };
}

/** [X1] RN-AV1/RN-AV8: cuántos avisos no vistos tiene el usuario. Usa el índice único que empieza por `usuario_id`. */
export async function contarAvisosNoVistos(usuarioId: number): Promise<ConteoAvisosRespuesta> {
  const [total] = await db.select({ n: count() }).from(A).where(and(eq(A.usuarioId, usuarioId), isNull(A.vistoEn)));
  return { noVistos: Number(total?.n ?? 0) };
}

/** RN-AV1/RN-AV6: una página de la bitácora personal. `antes` = cursor (id del último aviso de la página anterior). */
export async function listarHistorialAvisos(usuarioId: number, antes?: string, ahora: Date = new Date()):
  Promise<HistorialAvisosRespuesta> {
  const desde = new Date(ahora.getTime() - DIAS_HISTORIAL_AVISOS * DIA_MS);
  const condiciones: SQL[] = [eq(A.usuarioId, usuarioId), gte(A.creadoEn, desde)];
  if (antes) {
    // Fila contra fila: el cursor solo vale si es un aviso PROPIO; si no, la comparación es NULL y la página sale vacía.
    condiciones.push(sql`(${A.creadoEn}, ${A.id}) < (SELECT c.creado_en, c.id FROM flito_avisos_usuario c
      WHERE c.id = ${antes}::uuid AND c.usuario_id = ${usuarioId})`);
  }
  const filas = await consultaAvisos().where(and(...condiciones))
    .orderBy(desc(A.creadoEn), desc(A.id)).limit(MAX_AVISOS_HISTORIAL + 1);
  const pagina = filas.slice(0, MAX_AVISOS_HISTORIAL);
  const siguiente = filas.length > MAX_AVISOS_HISTORIAL ? pagina[pagina.length - 1]?.id ?? null : null;
  return { avisos: pagina.map(avisoADto), siguiente };
}

/**
 * RN-AV3: marca como vistos los avisos PROPIOS y aún no vistos de la lista. Devuelve cuántos cambiaron. Los ajenos,
 * los inexistentes y los ya vistos no cambian ni se distinguen entre sí.
 */
export async function marcarAvisosVistos(usuarioId: number, ids: readonly string[], ahora: Date = new Date()): Promise<number> {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return 0;
  const filas = await db.update(A).set({ vistoEn: ahora })
    .where(and(eq(A.usuarioId, usuarioId), inArray(A.id, unicos), isNull(A.vistoEn)))
    .returning({ id: A.id });
  return filas.length;
}

export interface ResultadoPurgaAvisos { vistos: number; noVistos: number }

/** RN-AV4: una corrida de la purga. `ahora` inyectable para el test. */
export async function purgarAvisos(o: { ahora?: Date; lote?: number } = {}): Promise<ResultadoPurgaAvisos> {
  const ahora = o.ahora ?? new Date();
  const lote = o.lote ?? LOTE_PURGA_AVISOS;
  const limiteVistos = new Date(ahora.getTime() - DIAS_PURGA_VISTOS * DIA_MS);
  const limiteNoVistos = new Date(ahora.getTime() - DIAS_PURGA_NO_VISTOS * DIA_MS);

  const idsVistos = db.select({ id: A.id }).from(A)
    .where(and(sql`${A.vistoEn} IS NOT NULL`, lte(A.vistoEn, limiteVistos))).limit(lote);
  const vistos = await db.delete(A).where(inArray(A.id, idsVistos)).returning({ id: A.id });

  const idsNoVistos = db.select({ id: A.id }).from(A)
    .where(and(isNull(A.vistoEn), lte(A.creadoEn, limiteNoVistos))).limit(lote);
  const noVistos = await db.delete(A).where(inArray(A.id, idsNoVistos)).returning({ id: A.id });

  return { vistos: vistos.length, noVistos: noVistos.length };
}
