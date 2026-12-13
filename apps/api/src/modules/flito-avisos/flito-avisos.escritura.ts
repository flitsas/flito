// FLITO avisos — escritura (Épica #14707, ADR-0049 §7, D6). Módulo `flito-avisos` (`/api/flito/avisos`).
//
// `solicitud_retirada`: se descartó un SOAT o un impuesto que estaba `solicitado` porque su trámite murió en FLIT, y
// se avisa SOLO a quien lo envió (`enviado_por_id`; decisión cerrada 7: ni al gestor ni al proveedor). El aviso guarda
// solo referencias (Ley 1581): la placa y el radicado se resuelven con JOIN al leer. Idempotente: `ON CONFLICT DO
// NOTHING` sobre `(usuario_id, tipo, concepto, registro_id)`.
//
// Épica #15021 (ADR-0062 (i) AV1, diseño §3.11 y §5.5): `encolarAvisoLogistica`, los avisos de logística. Corre DENTRO
// de la transacción del negocio (la campana nace con el commit); el push sale después, con la patada al despacho.
//
// ── Reglas de negocio ────────────────────────────────────────────────────────────────────────────
//
// RN-AL1  Destinatarios por evento (`DESTINATARIOS_AVISO_LOGISTICA`, columna «Avisos» de §3.11 + AV1): los grupos
//         por función (`usuariosConFuncion`) más los destinatarios EXPLÍCITOS del evento (el mensajero asignado, o
//         los usuarios de una alerta agregada por un cron), sin duplicados.
//           · Operaciones = quien tiene `logistica.recogida.operar`; líder = `logistica.recogida.asignar`;
//           · «proveedor» = quien tiene `logistica.recogida.ver` Y enlace al proveedor del evento (no el personal FLIT).
//           · `ot_cerrada` y `novedad_recogida` van a Operaciones y al líder (decisión de S1, diseño §«Cerrar OT» y
//             novedades): el líder con enlace solo si es del proveedor del evento (RN-AL2).
// RN-AL2  Alcance (falla cerrado), para TODO destinatario, explícito o no: sin enlace → recibe; enlace a un proveedor
//         → solo si es el proveedor del evento (`proveedorLogisticaId`; con `null` no recibe ningún usuario de
//         proveedor); enlace a compañía u organismo → nunca (logística es `soloSinEnlaceOProveedor`). Solo usuarios
//         activos y sin baja lógica.
// RN-AL3  Push: `pendiente` solo para los destinatarios explícitos de `ot_asignada`, `entrega_programada` y
//         `entrega_anulada` (el mensajero, AV1; N2 `[DECIDIDO-EQUIPO P13]`) y con el push encendido (RN-PU1); en otro
//         caso `no_aplica`. Un push aún en cola de un aviso superado (la programada de una entrega que se anula) se
//         cierra sin enviar con `no_aplica`, el cierre terminal del despacho para lo que no se manda
//         (`descartarPushPendientes`): si saliera después, su `tag` taparía al del aviso nuevo.
// RN-AL4  Idempotencia por usuario: `clave` = `<tipo>:<seg>(:<seg>)*` (máx. 160), único `(usuario_id, clave)` con
//         `ON CONFLICT DO NOTHING`. Repetir el evento no duplica avisos ni pushes. Cada `<seg>` es un uuid, una fecha
//         `AAAA-MM-DD` o un entero positivo sin ceros a la izquierda (hasta 10 dígitos): nunca entra una placa ni un
//         nombre (RN-AL5).
// RN-AL5  Solo referencias (ADR-0049 §7): `ref_tipo` + `ref_id`, organismo, compañía y cantidad. Nunca placa, nombres
//         ni direcciones.
import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  TIPOS_AVISO_LOGISTICA, type MotivoDescarte, type RefTipoAviso, type TipoAvisoLogistica,
} from '@operaciones/shared-types';
import { flitoAvisosUsuario, permisosRoles, users } from '../../db/schema.js';
import type { db } from '../../db/client.js';
import { usuariosConFuncion } from '../../shared/permisos-efectivos.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface AvisoSolicitudRetirada {
  usuarioId: number;
  concepto: 'soat' | 'impuesto';
  registroId: string;
  tramiteId: string | null;
  motivo: MotivoDescarte;
}

/** Registra el aviso en la tx del descarte. Devuelve `true` si lo creó (`false` = ya existía). */
export async function registrarAvisoSolicitudRetirada(tx: Tx, a: AvisoSolicitudRetirada): Promise<boolean> {
  const filas = await tx.insert(flitoAvisosUsuario).values({
    usuarioId: a.usuarioId, tipo: 'solicitud_retirada', concepto: a.concepto,
    registroId: a.registroId, tramiteId: a.tramiteId, motivo: a.motivo,
  }).onConflictDoNothing().returning({ id: flitoAvisosUsuario.id });
  return filas.length > 0;
}

// ── Avisos de logística (Épica #15021) ──────────────────────────────────────────────────────────────

/** RN-AL1. Las funciones llegan con el bloque 1 de la Épica (migración de permisos de la recogida). */
export const FUNCION_AVISO_OPERACIONES = 'logistica.recogida.operar';
export const FUNCION_AVISO_LIDER = 'logistica.recogida.asignar';
export const FUNCION_AVISO_PROVEEDOR = 'logistica.recogida.ver';

export type GrupoDestinatariosAviso = 'operaciones' | 'lider' | 'proveedor';

const FUNCION_DE_GRUPO: Readonly<Record<GrupoDestinatariosAviso, string>> = {
  operaciones: FUNCION_AVISO_OPERACIONES,
  lider: FUNCION_AVISO_LIDER,
  proveedor: FUNCION_AVISO_PROVEEDOR,
};

export interface ReglaDestinatariosAviso {
  /** Grupos por función. Los destinatarios explícitos del evento se suman siempre. */
  grupos: readonly GrupoDestinatariosAviso[];
  /** RN-AL3: los explícitos reciben también push. */
  pushExplicitos: boolean;
}

/**
 * RN-AL1: tipo → destinatarios (diseño §3.11, columna «Avisos»; ADR-0062 (i) AV1).
 *   · `ot_asignada`: el mensajero (envío de la OT y reasignación), campana + push.
 *   · `entrega_programada`: el mensajero de la entrega, campana + push.
 *   · `entrega_anulada` (N2, P13): el mensajero del acta cuya entrega desde FLIT se anuló antes del despacho, campana +
 *     push. Clave `entrega_anulada:<trasladoId>`.
 *   · `ot_cerrada` (cerrar OT): Operaciones y líder.
 *   · `novedad_recogida`: Operaciones y líder (decisión de S1, diseño §«Cerrar OT» y novedades).
 *   · `llegada_flit` (recibir en FLIT y por correo): Operaciones y el proveedor del evento (por correo no hay
 *     proveedor: solo Operaciones).
 *   · `entregado` (al cliente o a un tercero): Operaciones.
 *   · Alertas: solo los explícitos que calcula su cron (agregadas por usuario).
 */
export const DESTINATARIOS_AVISO_LOGISTICA: Readonly<Record<TipoAvisoLogistica, ReglaDestinatariosAviso>> = Object.freeze({
  ot_asignada: { grupos: [], pushExplicitos: true },
  entrega_programada: { grupos: [], pushExplicitos: true },
  entrega_anulada: { grupos: [], pushExplicitos: true },
  ot_cerrada: { grupos: ['operaciones', 'lider'], pushExplicitos: false },
  novedad_recogida: { grupos: ['operaciones', 'lider'], pushExplicitos: false },
  llegada_flit: { grupos: ['operaciones', 'proveedor'], pushExplicitos: false },
  entregado: { grupos: ['operaciones'], pushExplicitos: false },
  alerta_sin_recoger: { grupos: [], pushExplicitos: false },
  alerta_ot_abierta: { grupos: [], pushExplicitos: false },
  alerta_en_flit: { grupos: [], pushExplicitos: false },
});

export const MAX_LARGO_CLAVE_AVISO = 160;

export interface EventoAvisoLogistica {
  tipo: TipoAvisoLogistica;
  /**
   * RN-AL4: `<tipo>:<seg>(:<seg>)*` con segmentos uuid, `AAAA-MM-DD` o entero positivo, p. ej.
   * `ot_asignada:<otId>:<mensajeroId>` o `alerta_sin_recoger:<AAAA-MM-DD>`.
   */
  clave: string;
  /**
   * RN-AL2: proveedor logístico del evento (el de la OT, o el de la compañía en los tramos FLIT → cliente). `null` =
   * el evento no tiene proveedor: ningún usuario con enlace a proveedor lo recibe. Obligatorio a propósito.
   */
  proveedorLogisticaId: string | null;
  ref?: { tipo: RefTipoAviso; id: string } | null;
  organismoCodigo?: string | null;
  companiaId?: number | null;
  cantidad?: number | null;
  /** RN-AL1: destinatarios explícitos (el mensajero asignado; los usuarios de una alerta agregada). */
  usuarioIds?: readonly number[];
}

export interface ResultadoEncolarAviso {
  /** Avisos nuevos (los repetidos por `clave` no cuentan). */
  creados: number;
  /** De esos, cuántos esperan push: si es > 0, el emisor llama a `patearDespachoPush()` DESPUÉS del commit. */
  pushPendientes: number;
}

export class AvisoLogisticaInvalidoError extends Error {
  constructor(motivo: string) {
    super(`Aviso de logística inválido: ${motivo}`);
    this.name = 'AvisoLogisticaInvalidoError';
  }
}

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RN-AL4: un segmento es un uuid, una fecha `AAAA-MM-DD` o un entero positivo (≤ 10 dígitos, sin 0 a la izquierda). */
const SEGMENTO_CLAVE = '(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
  + '|\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])'
  + '|[1-9]\\d{0,9})';
const RE_REFERENCIA_CLAVE = new RegExp(`^${SEGMENTO_CLAVE}(?::${SEGMENTO_CLAVE})*$`, 'i');

/** RN-AL4: `<tipo>:<seg>(:<seg>)*`, máx. `MAX_LARGO_CLAVE_AVISO`. Pura. */
/**
 * RN-AL3: cierra sin enviar (`no_aplica`, sin próximo intento) los push `pendiente` de un aviso de logística superado,
 * por tipo, objeto referenciado y usuarios. En la transacción del negocio; una fila que un despachador tiene tomada
 * deja de ser suya (su cierre exige `pendiente`, RN-PD2). Devuelve cuántos cerró.
 */
export async function descartarPushPendientes(
  tx: Tx, f: { tipo: TipoAvisoLogistica; ref: { tipo: RefTipoAviso; id: string }; usuarioIds: readonly number[] },
): Promise<number> {
  if (!f.usuarioIds.length) return 0;
  const A = flitoAvisosUsuario;
  const cerrados = await tx.update(A).set({ pushEstado: 'no_aplica', pushProximoEn: null }).where(and(
    eq(A.tipo, f.tipo), eq(A.refTipo, f.ref.tipo), eq(A.refId, f.ref.id), inArray(A.usuarioId, [...f.usuarioIds]),
    eq(A.pushEstado, 'pendiente'),
  )).returning({ id: A.id });
  return cerrados.length;
}

export function claveAvisoValida(tipo: TipoAvisoLogistica, clave: string): boolean {
  if (clave.length > MAX_LARGO_CLAVE_AVISO || !clave.startsWith(`${tipo}:`)) return false;
  return RE_REFERENCIA_CLAVE.test(clave.slice(tipo.length + 1));
}

/** Errores de programación del emisor: se lanzan para que su transacción no siga con un aviso mal formado. */
export function validarEventoAvisoLogistica(e: EventoAvisoLogistica): void {
  if (!(TIPOS_AVISO_LOGISTICA as readonly string[]).includes(e.tipo)) throw new AvisoLogisticaInvalidoError('tipo');
  if (!claveAvisoValida(e.tipo, e.clave)) throw new AvisoLogisticaInvalidoError('clave');
  if (e.proveedorLogisticaId !== null && !RE_UUID.test(e.proveedorLogisticaId)) {
    throw new AvisoLogisticaInvalidoError('proveedorLogisticaId');
  }
  if (e.ref && !RE_UUID.test(e.ref.id)) throw new AvisoLogisticaInvalidoError('ref');
  if (e.cantidad !== undefined && e.cantidad !== null && (!Number.isInteger(e.cantidad) || e.cantidad < 0)) {
    throw new AvisoLogisticaInvalidoError('cantidad');
  }
  if ((e.usuarioIds ?? []).some((id) => !Number.isInteger(id) || id <= 0)) throw new AvisoLogisticaInvalidoError('usuarioIds');
}

/**
 * Encola los avisos de un evento de logística en la transacción del negocio (RN-AL1..AL5). Devuelve lo necesario para
 * la patada al despacho después del commit.
 */
export async function encolarAvisoLogistica(tx: Tx, evento: EventoAvisoLogistica): Promise<ResultadoEncolarAviso> {
  validarEventoAvisoLogistica(evento);
  const regla = DESTINATARIOS_AVISO_LOGISTICA[evento.tipo];
  const explicitos = [...new Set(evento.usuarioIds ?? [])];
  const porGrupo = await Promise.all(regla.grupos.map(async (grupo) => ({
    grupo, ids: await usuariosConFuncion(FUNCION_DE_GRUPO[grupo]),
  })));
  const candidatos = [...new Set([...explicitos, ...porGrupo.flatMap((g) => g.ids)])];
  if (candidatos.length === 0) return { creados: 0, pushPendientes: 0 };

  // RN-AL2: enlace y proveedor de cada candidato, leídos en la transacción del negocio.
  const filas = await tx.select({ id: users.id, proveedorId: users.flitoProveedorId, enlace: permisosRoles.tipoEnlace })
    .from(users)
    .innerJoin(permisosRoles, eq(permisosRoles.codigo, users.role))
    .where(and(inArray(users.id, candidatos), isNull(users.deletedAt), eq(users.active, true)));
  const proveedorEvento = evento.proveedorLogisticaId?.toLowerCase() ?? null;
  const alcance = new Map(filas.map((f) => [f.id, f]));
  const enAlcance = (id: number, soloProveedor: boolean): boolean => {
    const f = alcance.get(id);
    if (!f) return false;
    if (f.enlace === 'proveedor') return proveedorEvento !== null && f.proveedorId?.toLowerCase() === proveedorEvento;
    return !soloProveedor && f.enlace === 'ninguno';
  };

  const destinatarios = new Set<number>();
  const conPush = new Set<number>();
  for (const id of explicitos) {
    if (!enAlcance(id, false)) continue;
    destinatarios.add(id);
    if (regla.pushExplicitos) conPush.add(id);
  }
  for (const { grupo, ids } of porGrupo) {
    for (const id of ids) if (enAlcance(id, grupo === 'proveedor')) destinatarios.add(id);
  }
  if (destinatarios.size === 0) return { creados: 0, pushPendientes: 0 };

  // Import diferido: esta escritura la importan los servicios de SOAT, impuestos y trámites (vía el descarte), y el
  // servicio de push carga `web-push`. Solo hace falta aquí, cuando un aviso llega a crearse; Node lo cachea.
  const { pushEncendido } = await import('./flito-avisos-push.service.js');
  const push = pushEncendido();
  const ahora = new Date();
  // Orden fijo por usuario: dos transacciones con el mismo evento toman el índice único en el mismo orden.
  const valores = [...destinatarios].sort((x, y) => x - y).map((usuarioId) => {
    const pendiente = push && conPush.has(usuarioId);
    return {
      usuarioId,
      tipo: evento.tipo,
      refTipo: evento.ref?.tipo ?? null,
      refId: evento.ref?.id ?? null,
      organismoCodigo: evento.organismoCodigo ?? null,
      companiaId: evento.companiaId ?? null,
      cantidad: evento.cantidad ?? null,
      clave: evento.clave,
      pushEstado: pendiente ? 'pendiente' as const : 'no_aplica' as const,
      pushProximoEn: pendiente ? ahora : null,
    };
  });
  const creados = await tx.insert(flitoAvisosUsuario).values(valores).onConflictDoNothing()
    .returning({ id: flitoAvisosUsuario.id, pushEstado: flitoAvisosUsuario.pushEstado });
  return { creados: creados.length, pushPendientes: creados.filter((c) => c.pushEstado === 'pendiente').length };
}
