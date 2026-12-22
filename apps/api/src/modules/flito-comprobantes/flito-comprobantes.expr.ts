// Comprobantes universales (Épica #12245, Feature #12606, ADR-0018 §4) — HU #12631: las expresiones
// SQL de la fila documental de los honorarios, para que F3 (#12607) las lleve al reporte de costos y
// a la liquidación sin volver a leer el documento.
//
// Es un LEAF (AC4): no importa nada del módulo de finanzas (reporte de costos) ni del de liquidación
// —son ellos quienes lo importan: el reporte desde la HU #12653 (F3), vía
// `finanzas.valores-documentales.ts`; la liquidación en la HU #12654—. Cada expresión es una subconsulta
// escalar sobre `flito_comprobantes` correlacionada con `flito_tramites.id` (la tabla base del reporte
// y de la liquidación), por concepto, con `estado = 'aplicado' AND es_pago = true`: en trámite digital y
// logística el índice único parcial `idx_flito_comprobantes_valor_documental_td_lg` garantiza a lo sumo
// UNA fila por (trámite, concepto). Servicios adicionales (Bug #12913, 0209) admite VARIAS —una por tipo
// de servicio—: sus lectores usan las fábricas SA de abajo (suma / bool_or / representante), no `documental`.
//
// El literal del concepto va como texto del template (`sql.raw`), nunca como parámetro: Drizzle no
// deduplica literales y en un `GROUP BY` un parámetro repetido es un 42803 (Bug #12058). Ninguna de
// estas expresiones lleva parámetros.

import { sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { ConceptoCosto, MotivoPendienteComprobante } from '@operaciones/shared-types';
import { flitoComprobantes, flitoDerechosTramite, flitoImpuestos, flitoSoat, flitoTramites, users } from '../../db/schema.js';
import { tramiteVivoEn } from '../../shared/tramite-vigente.js';

/**
 * Carpeta S3 de la puerta (HU #12611): no hay compañía conocida al cargar, así que cuelga del lote.
 * Vive aquí, en el leaf, desde la HU #12632: `carga.ts` → `auto.ts` → `aplicar.ts` forman un ciclo y
 * una constante leída al evaluar el módulo (`CARPETA_APLICADOS`) no puede colgar de un módulo del ciclo.
 */
export const CARPETA_COMPROBANTES = 'flito/comprobantes';

export type ConceptoHonorario =
  | typeof ConceptoCosto.TRAMITE_DIGITAL | typeof ConceptoCosto.LOGISTICA | typeof ConceptoCosto.SERVICIOS_ADICIONALES;

/** Los conceptos cuyo pago vive en la propia fila del comprobante (ADR-0018 §4): sin dueño aparte. */
export const CONCEPTOS_HONORARIO: readonly ConceptoCosto[] = [ConceptoCosto.TRAMITE_DIGITAL, ConceptoCosto.LOGISTICA, ConceptoCosto.SERVICIOS_ADICIONALES];

export function esHonorario(concepto: ConceptoCosto): concepto is ConceptoHonorario {
  return CONCEPTOS_HONORARIO.includes(concepto);
}

/** Bug #15217: al tercer rechazo de negocio, el sistema deja de intentarlo. */
export const MAX_AUTO_FALLOS = 3;

const conCampoConfirmado = (columna: AnyPgColumn): SQL =>
  sql`coalesce(jsonb_path_exists(${columna}, '$.*.confirmadoPor ? (@ != null)'), false)`;

/** Los motivos que pueden resolverse solos cuando el trámite aparece, se aprueba o deja de competir con otro. */
export const MOTIVOS_REINTENTO: readonly MotivoPendienteComprobante[] = [
  MotivoPendienteComprobante.LLAVE_NO_CRUZA, MotivoPendienteComprobante.DESTINO_NO_ADMITE, MotivoPendienteComprobante.CRUCE_AMBIGUO,
];

/** Días desde la carga en que se reintenta: más tarde, un recibo viejo podría pagar un trámite posterior de la misma placa. */
export const VENTANA_REINTENTO_DIAS = 60;

/**
 * Pendiente que el sistema seguirá intentando aplicar solo: le falta que el trámite exista o admita el pago, y ninguna
 * persona corrigió nada en él. La usan el reintento (en su WHERE, donde aprovecha el índice parcial) y el listado.
 */
export const CONDICION_REINTENTO: SQL = sql`${flitoComprobantes.estado} = 'pendiente'
  and ${flitoComprobantes.autoEstado} = 'habilitado'
  and ${flitoComprobantes.motivoPendiente} in (${sql.raw(MOTIVOS_REINTENTO.map((m) => `'${m}'`).join(', '))})
  and ${flitoComprobantes.createdAt} >= now() - interval '${sql.raw(String(VENTANA_REINTENTO_DIAS))} days'
  and ${flitoComprobantes.autoFallos} < ${sql.raw(String(MAX_AUTO_FALLOS))}
  and ${flitoComprobantes.cruce} is distinct from 'manual'
  and not ${conCampoConfirmado(flitoComprobantes.extraccion)}
  and not ${conCampoConfirmado(flitoComprobantes.extraccionDestino)}`;

export const EXPR_REINTENTO_AUTOMATICO: SQL = sql`coalesce(${CONDICION_REINTENTO}, false)`;

/** Lo mismo que `veredictoPlaca(evidencia) === 'contradicen'`. */
const PLACAS_CONTRADICEN = sql`(coalesce(${flitoComprobantes.evidencia}->>'claudeInconsistente', '') = 'true'
  or (select count(distinct nullif(upper(regexp_replace(p.value, '[^A-Za-z0-9]', '', 'g')), '')) from jsonb_each_text(${flitoComprobantes.evidencia}->'placas') p) > 1)`;

/**
 * De lo que se reintenta, lo que solo espera a que su trámite avance: la admisión VIGENTE del trámite es
 * `estado_no_permitido` (espejo de `admiteDe`; lo ya pagado o no gestionado necesita a una persona). Con las lecturas en
 * desacuerdo no espera: al avanzar el trámite tampoco se aplicaría solo. La usan la fila y el conteo, para que cuadren.
 */
export const CONDICION_ESPERA: SQL = sql`${CONDICION_REINTENTO}
  and ${flitoComprobantes.motivoPendiente} = 'destino_no_admite' and not ${PLACAS_CONTRADICEN}
  and exists (select 1 from ${flitoTramites} et where et.id = ${flitoComprobantes.tramiteId} and ${tramiteVivoEn(sql`et.estado`)}
    and case ${flitoComprobantes.concepto}
      when 'derecho' then lower(coalesce(et.flit_estado, '')) <> 'aprobado' and not exists (select 1 from ${flitoDerechosTramite} ed where ed.tramite_id = et.id)
      when 'soat' then exists (select 1 from ${flitoSoat} es where es.id = et.soat_id and es.estado not in ('solicitado', 'pagado'))
      when 'impuesto' then exists (select 1 from ${flitoImpuestos} ei where ei.tramite_id = et.id and ei.estado not in ('solicitado', 'pagado'))
      else false end)`;

export const EXPR_ESPERA: SQL = sql`coalesce(${CONDICION_ESPERA}, false)`;

/** El filtro de la fila documental de UN concepto: el pago aplicado de ese trámite y concepto. */
function filaDocumental(concepto: ConceptoHonorario): SQL {
  return sql`${flitoComprobantes.tramiteId} = ${flitoTramites.id} and ${flitoComprobantes.concepto} = ${sql.raw(`'${concepto}'`)} and ${flitoComprobantes.estado} = 'aplicado' and ${flitoComprobantes.esPago} = true`;
}

/**
 * `(SELECT <columna> FROM flito_comprobantes WHERE tramite_id = flito_tramites.id AND concepto = '<c>'
 * AND estado = 'aplicado' AND es_pago = true LIMIT 1)`. El `LIMIT 1` es cinturón sobre el índice único.
 *
 * Exportada desde la HU #12653: el reporte de costos proyecta por concepto la referencia, el número,
 * la fecha y la aceptación de la diferencia (`finanzas.valores-documentales.ts`) con ESTA fábrica, no
 * con una copia — «qué fila documental cuenta» tiene una sola respuesta.
 */
export function documental(columna: AnyPgColumn, concepto: ConceptoHonorario): SQL {
  return sql`(select ${columna} from ${flitoComprobantes} where ${filaDocumental(concepto)} limit 1)`;
}

/**
 * El `username` de quien ACEPTÓ la diferencia de ese concepto (HU #12654 escribe
 * `diferencia_aceptada_por_id`; aquí solo se lee), o NULL. Es el usuario interno, no PII del cliente.
 */
export function documentalAceptadaPorNombre(concepto: ConceptoHonorario): SQL {
  return sql`(select ${users.username} from ${flitoComprobantes} join ${users} on ${users.id} = ${flitoComprobantes.diferenciaAceptadaPorId} where ${filaDocumental(concepto)} limit 1)`;
}


/** El `valor` documental del trámite digital (lo que dice el comprobante de pago aplicado), o NULL. */
export const EXPR_DOC_TD: SQL = documental(flitoComprobantes.valor, ConceptoCosto.TRAMITE_DIGITAL);
/** El `valor` documental de la logística, o NULL. */
export const EXPR_DOC_LG: SQL = documental(flitoComprobantes.valor, ConceptoCosto.LOGISTICA);

/** `diferencia_tarifa` (valor − tarifa de referencia, tolerancia 0) por concepto; NULL sin fila documental. */
export const EXPR_DIF_TD: SQL = documental(flitoComprobantes.diferenciaTarifa, ConceptoCosto.TRAMITE_DIGITAL);
export const EXPR_DIF_LG: SQL = documental(flitoComprobantes.diferenciaTarifa, ConceptoCosto.LOGISTICA);

// ─────────────── Servicios adicionales: N filas por trámite (Bug #12913) ───────────────
// El valor de cada comprobante SA ya está en la puente (lo que suma el dinero); aquí solo se agrega la
// constancia documental para la celda única del reporte y de la liquidación. Sin parámetros (Bug #12058).

const FILAS_SA: SQL = filaDocumental(ConceptoCosto.SERVICIOS_ADICIONALES);

/** `(SELECT sum(<columna>) …)` sobre TODOS los pagos SA aplicados del trámite; NULL sin ninguno. */
export function sumaSa(columna: AnyPgColumn): SQL {
  return sql`(select sum(${columna}) from ${flitoComprobantes} where ${FILAS_SA})`;
}

/**
 * El «representante» SA: primero el que tiene diferencia PENDIENTE de aceptar (el botón «Aceptar
 * diferencia» apunta a él; al aceptarlo pasa al siguiente), luego el más reciente. De él salen id,
 * número, fecha y la constancia de aceptación de la celda.
 */
const ORDEN_REPRESENTANTE_SA: SQL = sql`order by (${flitoComprobantes.marcadoPorDiferencia} and ${flitoComprobantes.diferenciaAceptadaEn} is null) desc, ${flitoComprobantes.aplicadoEn} desc`;

export function representanteSa(columna: AnyPgColumn): SQL {
  return sql`(select ${columna} from ${flitoComprobantes} where ${FILAS_SA} ${ORDEN_REPRESENTANTE_SA} limit 1)`;
}

/** El `username` de quien aceptó la diferencia del representante SA, o NULL. */
export function representanteSaAceptadaPorNombre(): SQL {
  return sql`(select ${users.username} from ${flitoComprobantes} left join ${users} on ${users.id} = ${flitoComprobantes.diferenciaAceptadaPorId} where ${FILAS_SA} ${ORDEN_REPRESENTANTE_SA} limit 1)`;
}

/** Σ `diferencia_tarifa` de los pagos SA del trámite (valor − catálogo del tipo, por comprobante). */
export const EXPR_DIF_SA: SQL = sumaSa(flitoComprobantes.diferenciaTarifa);
/** Σ `tarifa_referencia` SA (el catálogo de cada tipo pagado). */
export const EXPR_TARIFA_SA: SQL = sumaSa(flitoComprobantes.tarifaReferencia);
/** Σ `valor` SA (constancia: el dinero lo lleva la puente). */
export const EXPR_VALOR_SA: SQL = sumaSa(flitoComprobantes.valor);
/**
 * La diferencia SA está ACEPTADA solo si hay al menos una marcada y TODAS las marcadas están aceptadas
 * (con una sola fila equivale a la regla anterior: marcada y aceptada). NULL sin filas SA.
 */
export const EXPR_ACEPTADA_SA: SQL = sql`(select coalesce(bool_or(${flitoComprobantes.marcadoPorDiferencia}), false)
  and not coalesce(bool_or(${flitoComprobantes.marcadoPorDiferencia} and ${flitoComprobantes.diferenciaAceptadaEn} is null), false)
  from ${flitoComprobantes} where ${FILAS_SA} having count(*) > 0)`;

/** `marcado_por_diferencia` por concepto (tarifa sin configurar o diferencia ≠ 0); NULL sin fila documental. */
export const EXPR_MARCADO_TD: SQL = documental(flitoComprobantes.marcadoPorDiferencia, ConceptoCosto.TRAMITE_DIGITAL);
export const EXPR_MARCADO_LG: SQL = documental(flitoComprobantes.marcadoPorDiferencia, ConceptoCosto.LOGISTICA);
/** SA: marcado si ALGUNO de sus pagos lo está (Bug #12913). */
export const EXPR_MARCADO_SA: SQL = sql`(select bool_or(${flitoComprobantes.marcadoPorDiferencia}) from ${flitoComprobantes} where ${FILAS_SA})`;
