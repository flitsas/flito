// Épica #15021, bloque 5 (delta §3.3; P-B5-4) — Alertas diarias de logística: el CÁLCULO y el ENCOLADO. La
// programación (ventana de las 07:00, día hábil, candado) vive en `flito-logistica-alertas.cron.ts`.
//
// ── Reglas de negocio ────────────────────────────────────────────────────────────────────────────
//
// [P-B5-4] Una alerta por usuario, por tipo y por día hábil, AGREGADA al alcance del usuario y sin compañía (una por
//          compañía llenaría la campana y su tope de 50).
//   · Destinatarios por tipo (`FUNCIONES_ALERTA`): `alerta_sin_recoger` y `alerta_ot_abierta` van a Operaciones
//     (`FUNCION_AVISO_OPERACIONES`) y al líder (`FUNCION_AVISO_LIDER`), este con el alcance de su proveedor.
//   · Grupos (la misma lectura de RN-AL2): sin enlace → grupo GLOBAL; enlace a un proveedor P → grupo P; cualquier otro
//     enlace, o un enlace a proveedor sin proveedor, queda fuera. Solo usuarios activos y sin baja lógica. Un admin con
//     `operar` y `asignar` cae una sola vez, en el global.
//   · Cantidad = la cifra que el usuario ve en «Hoy» con su alcance y en el mismo instante: un `poolHoy({}, alcance,
//     { ahora })` por grupo (el global con el alcance sin enlace; P con el de su proveedor).
//       alerta_sin_recoger = `cifras.conAlerta`;  alerta_ot_abierta = OT con `alerta` (`ots[].alerta`).
//   · Clave (RN-AL4): global `<tipo>:<AAAA-MM-DD>` con `proveedorLogisticaId: null` (ningún usuario de proveedor la
//     recibe); grupo P `<tipo>:<P>:<AAAA-MM-DD>` con `proveedorLogisticaId: P`. `usuarioIds` = el grupo; sin `ref`,
//     organismo ni compañía. Las alertas no llevan push (RN-AL3).
//   · Con cantidad 0 no hay aviso. Repetir la corrida no duplica (`ON CONFLICT DO NOTHING`): cada encolado va en su
//     propia transacción corta, así que un fallo a mitad de la corrida no deshace lo ya avisado y el reintento solo
//     completa lo que faltó.
//
// Logs: los escribe el cron con los conteos que devuelve `encolarAlertasLogistica` (por tipo, el día y el host).
// Ningún nombre, placa ni id de persona.
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { HoyRecogidaDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { permisosRoles, users } from '../../db/schema.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { usuariosConFuncion } from '../../shared/permisos-efectivos.js';
import { relojBogota } from '../../shared/utils/reloj-bogota.js';
import {
  FUNCION_AVISO_LIDER, FUNCION_AVISO_OPERACIONES, encolarAvisoLogistica,
} from '../flito-avisos/flito-avisos.escritura.js';
import { poolHoy } from './flito-logistica-recogida.pool.js';

/** Las alertas de la tanda 1 del bloque 5. [tanda 2] suma `alerta_en_flit`. */
export const TIPOS_ALERTA_LOGISTICA = ['alerta_sin_recoger', 'alerta_ot_abierta'] as const;
export type TipoAlertaLogistica = (typeof TIPOS_ALERTA_LOGISTICA)[number];

/** [P-B5-4] Destinatarios por tipo: la unión de quienes tienen cada función. */
export const FUNCIONES_ALERTA: Readonly<Record<TipoAlertaLogistica, readonly string[]>> = Object.freeze({
  alerta_sin_recoger: [FUNCION_AVISO_OPERACIONES, FUNCION_AVISO_LIDER],
  alerta_ot_abierta: [FUNCION_AVISO_OPERACIONES, FUNCION_AVISO_LIDER],
  // [tanda 2] alerta_en_flit: [FUNCION_AVISO_OPERACIONES], solo el grupo global. Su cantidad = los `documentos` con
  // `alerta` de `leerDocumentosEnFlit` de N2 (delta §3.3 paso 3 y §9.1), importada y nunca copiada: aquí no hay una
  // segunda definición de «días en FLIT».
});

/** [P-B5-4] La misma cifra que muestra «Hoy» con el alcance del grupo. */
const CANTIDAD_ALERTA: Readonly<Record<TipoAlertaLogistica, (hoy: HoyRecogidaDto) => number>> = {
  alerta_sin_recoger: (hoy) => hoy.cifras.conAlerta,
  alerta_ot_abierta: (hoy) => hoy.ots.filter((o) => o.alerta).length,
};

/** El alcance del grupo global: el de Operaciones, sin enlace (el `SIN_ENLACE` del pool). */
const ALCANCE_GLOBAL: AlcanceResuelto = { enlace: 'ninguno' };

/** Un grupo de destinatarios de una alerta. `proveedorId = null` es el global. */
export interface GrupoAlerta {
  proveedorId: string | null;
  usuarioIds: number[];
}

export const alcanceDeGrupo = (g: GrupoAlerta): AlcanceResuelto =>
  g.proveedorId === null ? ALCANCE_GLOBAL : { enlace: 'proveedor', proveedorId: g.proveedorId };

/** [P-B5-4] Clave del aviso (RN-AL4): un día por tipo, y por proveedor en el grupo P. */
export const claveAlerta = (tipo: TipoAlertaLogistica, g: GrupoAlerta, dia: string): string =>
  g.proveedorId === null ? `${tipo}:${dia}` : `${tipo}:${g.proveedorId}:${dia}`;

/**
 * [P-B5-4] Los usuarios con alguna de `funciones`, agrupados por alcance (RN-AL2): el global primero y después cada
 * proveedor, en orden fijo. Los ids de cada grupo, de menor a mayor.
 */
export async function gruposDeAlerta(funciones: readonly string[]): Promise<GrupoAlerta[]> {
  const ids = [...new Set((await Promise.all(funciones.map((f) => usuariosConFuncion(f)))).flat())];
  if (ids.length === 0) return [];
  const filas = await db.select({ id: users.id, proveedorId: users.flitoProveedorId, enlace: permisosRoles.tipoEnlace })
    .from(users)
    .innerJoin(permisosRoles, eq(permisosRoles.codigo, users.role))
    .where(and(inArray(users.id, ids), isNull(users.deletedAt), eq(users.active, true)));
  const porGrupo = new Map<string | null, number[]>();
  for (const f of filas) {
    const grupo = f.enlace === 'ninguno' ? null
      : f.enlace === 'proveedor' && f.proveedorId ? f.proveedorId.toLowerCase() : undefined;
    if (grupo === undefined) continue;
    porGrupo.set(grupo, [...(porGrupo.get(grupo) ?? []), f.id]);
  }
  return [...porGrupo.entries()]
    .sort(([a], [b]) => (a === b ? 0 : a === null ? -1 : b === null ? 1 : a.localeCompare(b)))
    .map(([proveedorId, usuarioIds]) => ({ proveedorId, usuarioIds: usuarioIds.sort((x, y) => x - y) }));
}

/** Conteos de una corrida (para el log del cron): ningún id de persona. */
export interface ConteoAlerta {
  /** Grupos con algún destinatario. */
  grupos: number;
  /** Grupos con cantidad > 0 (los que generan aviso). */
  conCantidad: number;
  /** Avisos nuevos (los que ya existían por la clave no cuentan). */
  creados: number;
}

export interface ResultadoAlertas {
  dia: string;
  porTipo: Record<TipoAlertaLogistica, ConteoAlerta>;
}

/**
 * [P-B5-4] Calcula y encola las alertas del día de `ahora` (Bogotá). No mira si el día es hábil: eso es del cron.
 * Idempotente por la clave: dos corridas del mismo día dejan un aviso por usuario y tipo.
 * [tanda 2] `alerta_en_flit` entra aquí como un tipo más, solo con el grupo global y con su cantidad leída de
 * `leerDocumentosEnFlit` (N2), no de «Hoy».
 */
export async function encolarAlertasLogistica(o: { ahora?: Date } = {}): Promise<ResultadoAlertas> {
  const ahora = o.ahora ?? new Date();
  const { dia } = relojBogota(ahora);
  // Un `poolHoy` por grupo, compartido entre los tipos que leen el mismo «Hoy».
  const hoyDeGrupo = new Map<string, Promise<HoyRecogidaDto>>();
  const hoyDe = (g: GrupoAlerta): Promise<HoyRecogidaDto> => {
    const k = g.proveedorId ?? '';
    let hoy = hoyDeGrupo.get(k);
    if (!hoy) {
      hoy = poolHoy({}, alcanceDeGrupo(g), { ahora });
      hoyDeGrupo.set(k, hoy);
    }
    return hoy;
  };
  const gruposDe = new Map<string, Promise<GrupoAlerta[]>>();

  const porTipo = {} as Record<TipoAlertaLogistica, ConteoAlerta>;
  for (const tipo of TIPOS_ALERTA_LOGISTICA) {
    const funciones = FUNCIONES_ALERTA[tipo];
    const k = funciones.join('|');
    if (!gruposDe.has(k)) gruposDe.set(k, gruposDeAlerta(funciones));
    const grupos = await gruposDe.get(k)!;
    const conteo: ConteoAlerta = { grupos: grupos.length, conCantidad: 0, creados: 0 };
    for (const g of grupos) {
      const cantidad = CANTIDAD_ALERTA[tipo](await hoyDe(g));
      if (cantidad <= 0) continue;
      conteo.conCantidad += 1;
      const r = await db.transaction((tx) => encolarAvisoLogistica(tx, {
        tipo, clave: claveAlerta(tipo, g, dia), proveedorLogisticaId: g.proveedorId, cantidad, usuarioIds: g.usuarioIds,
      }));
      conteo.creados += r.creados;
    }
    porTipo[tipo] = conteo;
  }
  return { dia, porTipo };
}
