// Épica #14712 (ADR-0060 + delta D1, RN-14) — elegibilidad en LECTURA (motor pull): qué trámites de una compañía
// están listos para enviar y con qué soportes.
//
// RN-14 / Q1 por construcción: la consulta PARTE de `flito_tramites` y alcanza cada soporte por su padre (SOAT del
// trámite / impuestos del trámite / derechos de tránsito del trámite). Un soporte «pendiente de asociar» (cola de
// comprobantes, sin padre) no es alcanzable y su tipo cuenta como falta. Padre `descartado` (SOAT / impuesto) tampoco
// cuenta.
// Q7: el estado del trámite NO filtra; las únicas exclusiones son las del mapeo (padre descartado, tipos que no cuentan).
//
// Un soporte por tipo: el vigente (`soporteVigenteEn`) más reciente ENTRE LOS TIPOS DE BD que cumplen ese tipo
// (decisión B, `TIPOS_BD_POR_TIPO_ENVIO_SOPORTES` de shared-types): SOAT = solo `factura_soat`; impuesto = solo el
// pago (`recibo_caja_impuesto`); derecho de tránsito (`derecho_transito`) = valor de BD `derecho_tramite`.
// La liquidación y el recibo con marca de agua del impuesto, `factura_venta`, `comprobante_pago`, el anexo del SOAT,
// etc. no cuentan ni se adjuntan.
//
// Decisión A (histórico): el automático solo toma trámites que QUEDARON listos en o después de `elegibleDesde` de la
// config. «Quedó listo» = GREATEST, entre los soportes elegidos, de COALESCE(vinculo_cambiado_en, subido_en).
// Además la consulta solo mira trámites con algún soporte de un tipo pedido cuyo vínculo cambió desde
// max(`desde`, `elegibleDesde`) (`flito_soportes.vinculo_cambiado_en`, trigger de 0345: alta, asociación al padre,
// descarte o retiro): con `desde` es el latido (Q2, disparo al asociar); sin él, el barrido del slot (recuperación)
// desde la referencia — nunca el histórico entero de la compañía.
import { sql, type SQL } from 'drizzle-orm';
import { TIPOS_BD_POR_TIPO_ENVIO_SOPORTES } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { soporteVigenteEn } from '../../shared/soportes/soporte-vigente.js';
import {
  CONTENT_TYPES_ADJUNTO,
  LOTE_ENCOLADO_ENVIO_SOPORTES,
  type SoporteElegido,
  type TipoSoporteEnvio,
} from './flito-envio-soportes.tipos.js';

export function filasDe(r: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(r)) return r as Array<Record<string, unknown>>;
  const rows = (r as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [];
}

/** Cómo se alcanza el soporte de un tipo desde el trámite `t`. Todo es SQL del código (nunca dato de usuario). */
export interface MapeoTipoSoporteEnvio {
  tipo: TipoSoporteEnvio;
  /** Alias de la fila elegida (LATERAL) y prefijo de sus columnas. */
  alias: 'so' | 'im' | 'de';
  /** Padre del soporte con su JOIN a `flito_soportes sp`: nunca se lee un soporte suelto (RN-14). */
  padre: string;
  /** Cómo el padre cuelga del trámite `t`. */
  atadoAlTramite: string;
  /** `flito_soportes.tipo` que cumplen el tipo (decisión B); el resto de tipos del padre no cuenta. */
  tiposBd: readonly string[];
  /** Exclusiones del padre (descartado). */
  exclusiones: readonly string[];
}

/** `sp.tipo IN ('a', 'b')`: literales del catálogo del código (nunca dato de usuario), sin comillas que escapar. */
function filtroTiposBd(tiposBd: readonly string[]): string {
  return `sp.tipo IN (${tiposBd.map((t) => `'${t.replace(/'/g, "''")}'`).join(', ')})`;
}

/**
 * EL mapeo tipo de soporte → dominio, en un único lugar. Cambiar qué soporte cuenta para un tipo (o añadir uno) se
 * hace aquí (y en `TIPOS_BD_POR_TIPO_ENVIO_SOPORTES`); las sentencias de candidatos, firma, re-resolución y detección
 * incremental se derivan de esta tabla.
 */
export const MAPEO_TIPOS_SOPORTE_ENVIO: readonly MapeoTipoSoporteEnvio[] = [
  {
    tipo: 'soat', alias: 'so',
    padre: 'flito_soat s JOIN flito_soportes sp ON sp.soat_id = s.id',
    atadoAlTramite: 's.id = t.soat_id',
    tiposBd: TIPOS_BD_POR_TIPO_ENVIO_SOPORTES.soat,
    exclusiones: ["s.estado <> 'descartado'"],
  },
  {
    tipo: 'impuesto', alias: 'im',
    padre: 'flito_impuestos i JOIN flito_soportes sp ON sp.impuesto_id = i.id',
    atadoAlTramite: 'i.tramite_id = t.id',
    tiposBd: TIPOS_BD_POR_TIPO_ENVIO_SOPORTES.impuesto,
    exclusiones: ["i.estado <> 'descartado'"],
  },
  {
    tipo: 'derecho_transito', alias: 'de',
    padre: 'flito_derechos_tramite d JOIN flito_soportes sp ON sp.derecho_id = d.id',
    atadoAlTramite: 'd.tramite_id = t.id',
    tiposBd: TIPOS_BD_POR_TIPO_ENVIO_SOPORTES.derecho_transito,
    exclusiones: [],
  },
];

/** Condiciones del soporte de un tipo alcanzado desde su padre: atado al trámite, tipo de BD que cuenta, padre vivo. */
const condicionesDe = (m: MapeoTipoSoporteEnvio): string =>
  [m.atadoAlTramite, filtroTiposBd(m.tiposBd), ...m.exclusiones].join(' AND ');

/** `listo_en` = desde cuándo el soporte está en su sitio (vínculo; `subido_en` si es histórico sin ese dato). */
const COLUMNAS_SOPORTE = sql.raw('sp.id, sp.hash, sp.content_type, sp.tamano_bytes, sp.storage_key, sp.nombre_archivo, '
  + 'COALESCE(sp.vinculo_cambiado_en, sp.subido_en) AS listo_en');

/**
 * FROM con un soporte por tipo (un LATERAL por fila del mapeo). Cada LATERAL lleva su interruptor dentro del WHERE:
 * un tipo que la config no pide ni se consulta. `t` es `flito_tramites`.
 */
function fromSoportesPorTipo(tipos: readonly TipoSoporteEnvio[]): SQL {
  const laterales = MAPEO_TIPOS_SOPORTE_ENVIO.map((m) => lateralSoporte(m, sql`${tipos.includes(m.tipo)}::boolean`));
  return sql`
    FROM flito_tramites t${sql.join(laterales, sql``)}`;
}

/** El LATERAL de un tipo (un soporte: el vigente más reciente alcanzado por su padre), con su interruptor booleano. */
function lateralSoporte(m: MapeoTipoSoporteEnvio, interruptor: SQL): SQL {
  return sql`
    LEFT JOIN LATERAL (
      SELECT ${COLUMNAS_SOPORTE}
        FROM ${sql.raw(m.padre)}
       WHERE ${interruptor}
         AND ${sql.raw(condicionesDe(m))}
         AND ${soporteVigenteEn('sp')}
       ORDER BY sp.subido_en DESC, sp.id
       LIMIT 1
    ) ${sql.raw(m.alias)} ON true`;
}

/** MIME canónico en SQL (sin parámetros, minúsculas): misma normalización que `formatoAdjunto` (tipos.ts). */
const formatosSql = CONTENT_TYPES_ADJUNTO.map((c) => `'${c}'`).join(', ');

/** ¿El soporte elegido de `alias` tiene un formato adjuntable (PDF/JPEG/PNG)? */
const formatoAdmitido = (a: string): string => `lower(btrim(split_part(${a}.content_type, ';', 1))) IN (${formatosSql})`;

/** «Listo» en SQL: cada tipo pedido tiene soporte adjuntable (Q3). Misma regla que `evaluarSoportes` (tipos.ts). */
function listoSql(tipos: readonly TipoSoporteEnvio[]): SQL {
  const partes = MAPEO_TIPOS_SOPORTE_ENVIO.filter((m) => tipos.includes(m.tipo)).map(({ alias: a }) => sql.raw(
    `(${a}.id IS NOT NULL AND ${formatoAdmitido(a)})`));
  return partes.length === 0 ? sql`false` : sql.join(partes, sql` AND `);
}

// ── Variante «según la config de cada fila» (bandeja, bloque 4): MISMAS reglas, pero los tipos pedidos salen de la
// columna `text[]` de la config unida a cada trámite (`columnaTipos`, SQL del código: nunca dato de usuario), porque la
// bandeja mezcla compañías con configs distintas. `pedido(m)` = `'<tipo>' = ANY(<columnaTipos>)`.
const pedido = (m: MapeoTipoSoporteEnvio, columnaTipos: string): string => `'${m.tipo}' = ANY(${columnaTipos})`;

/** Los LATERAL de los tres tipos, encendidos según la config de la fila (`columnaTipos`, p. ej. `c.tipos_soporte`). */
export function lateralesSoportesSegunConfig(columnaTipos: string): SQL {
  return sql.join(MAPEO_TIPOS_SOPORTE_ENVIO.map((m) => lateralSoporte(m, sql.raw(pedido(m, columnaTipos)))), sql``);
}

/** Estado de cada tipo para la fila: `NULL` si la config no lo pide; si no, tiene | falta | formato_no_admitido. */
export function estadosSoporteSegunConfigSql(columnaTipos: string): Array<{ tipo: TipoSoporteEnvio; sql: SQL }> {
  return MAPEO_TIPOS_SOPORTE_ENVIO.map((m) => ({
    tipo: m.tipo,
    sql: sql.raw(`CASE WHEN NOT (${pedido(m, columnaTipos)}) THEN NULL WHEN ${m.alias}.id IS NULL THEN 'falta' `
      + `WHEN ${formatoAdmitido(m.alias)} THEN 'tiene' ELSE 'formato_no_admitido' END`),
  }));
}

/** «Listo» según la config de la fila: misma regla que `listoSql` (cada tipo pedido con soporte adjuntable). */
export function listoSegunConfigSql(columnaTipos: string): SQL {
  const partes = MAPEO_TIPOS_SOPORTE_ENVIO.map((m) => `(NOT (${pedido(m, columnaTipos)}) `
    + `OR (${m.alias}.id IS NOT NULL AND ${formatoAdmitido(m.alias)}))`);
  return sql.raw(`(cardinality(${columnaTipos}) > 0 AND ${partes.join(' AND ')})`);
}

/** Firma según la config de la fila: misma fórmula que `firmaSql` (los tipos no pedidos son NULL y `concat_ws` los
 * salta, igual que un soporte ausente). */
export function firmaSegunConfigSql(columnaTipos: string): SQL {
  const partes = [...MAPEO_TIPOS_SOPORTE_ENVIO].sort((a, b) => a.tipo.localeCompare(b.tipo))
    .map((m) => `CASE WHEN ${pedido(m, columnaTipos)} THEN '${m.tipo}:' || ${m.alias}.hash END`);
  return sql.raw(`encode(sha256(convert_to(concat_ws('|', ${partes.join(', ')}), 'UTF8')), 'hex')`);
}

// ── Variante «catálogo completo» (bandeja manual, Bug #15151): los tres tipos siempre, sin mirar
// `c.tipos_soporte`. La config solo manda el automático; el manual elige entre los presentes.
const listoTipo = (m: MapeoTipoSoporteEnvio): string =>
  `(${m.alias}.id IS NOT NULL AND ${formatoAdmitido(m.alias)})`;

/** LATERAL de los tres tipos siempre encendidos (bandeja de envío manual). */
export function lateralesSoportesCatalogo(): SQL {
  return sql.join(MAPEO_TIPOS_SOPORTE_ENVIO.map((m) => lateralSoporte(m, sql`true`)), sql``);
}

/** Estado de cada tipo del catálogo: tiene | falta | formato_no_admitido (nunca NULL). */
export function estadosSoporteCatalogoSql(): Array<{ tipo: TipoSoporteEnvio; sql: SQL }> {
  return MAPEO_TIPOS_SOPORTE_ENVIO.map((m) => ({
    tipo: m.tipo,
    sql: sql.raw(`CASE WHEN ${m.alias}.id IS NULL THEN 'falta' `
      + `WHEN ${formatoAdmitido(m.alias)} THEN 'tiene' ELSE 'formato_no_admitido' END`),
  }));
}

/** Listo para envío manual: al menos un tipo del catálogo con soporte adjuntable. */
export function listoManualSql(): SQL {
  return sql.raw(`(${MAPEO_TIPOS_SOPORTE_ENVIO.map(listoTipo).join(' OR ')})`);
}

/** Firma de los tipos presentes (listos); los ausentes no entran (concat_ws salta NULL). */
export function firmaPresentesSql(): SQL {
  const partes = [...MAPEO_TIPOS_SOPORTE_ENVIO].sort((a, b) => a.tipo.localeCompare(b.tipo))
    .map((m) => `CASE WHEN ${listoTipo(m)} THEN '${m.tipo}:' || ${m.alias}.hash END`);
  return sql.raw(`encode(sha256(convert_to(concat_ws('|', ${partes.join(', ')}), 'UTF8')), 'hex')`);
}

/**
 * Decisión A: «quedó listo en o después de la referencia» = el más reciente `listo_en` de los soportes elegidos (los
 * tipos pedidos) ≥ `elegibleDesde`. Un trámite ya listo antes de estrenar la config no entra al automático; si después
 * le reemplazan o asocian un soporte pedido, sí (su `listo_en` pasa a ser posterior).
 */
function listoDespuesDeSql(tipos: readonly TipoSoporteEnvio[], elegibleDesde: Date): SQL {
  const aliases = MAPEO_TIPOS_SOPORTE_ENVIO.filter((m) => tipos.includes(m.tipo)).map((m) => `${m.alias}.listo_en`);
  if (aliases.length === 0) return sql`false`;
  return sql`GREATEST(${sql.raw(aliases.join(', '))}) >= ${elegibleDesde.toISOString()}::timestamptz`;
}

/** Firma en SQL: misma fórmula que `firmaSoportes` (tipos.ts) — `tipo:hash` alfabético por tipo, unidos por `|`. */
export function firmaSql(tipos: readonly TipoSoporteEnvio[]): SQL {
  const partes = [...MAPEO_TIPOS_SOPORTE_ENVIO]
    .filter((m) => tipos.includes(m.tipo))
    .sort((a, b) => a.tipo.localeCompare(b.tipo))
    .map((m) => sql.raw(`'${m.tipo}:' || ${m.alias}.hash`));
  return sql`encode(sha256(convert_to(concat_ws('|', ${sql.join(partes, sql`, `)}), 'UTF8')), 'hex')`;
}

/**
 * Trámites de la compañía con algún soporte de un tipo pedido cuyo vínculo cambió desde `desde` (Q2). Parte del
 * índice parcial `idx_flito_soportes_vinculo_cambiado` y sube al trámite por el padre (mismo mapeo: RN-14). No filtra
 * vigencia: un retiro también puede cambiar la firma (vuelve a regir el soporte anterior). Las filas históricas con
 * `vinculo_cambiado_en` NULL (anteriores a 0345) no entran: son anteriores a cualquier `elegibleDesde`.
 */
function tramitesTocadosSql(companiaId: number, tipos: readonly TipoSoporteEnvio[], desde: Date): SQL {
  const ramas = MAPEO_TIPOS_SOPORTE_ENVIO.filter((m) => tipos.includes(m.tipo)).map((m) => sql`
      SELECT t.id
        FROM ${sql.raw(m.padre)}
        JOIN flito_tramites t ON ${sql.raw(m.atadoAlTramite)}
       WHERE sp.vinculo_cambiado_en >= ${desde.toISOString()}::timestamptz
         AND ${sql.raw(filtroTiposBd(m.tiposBd))}
         AND t.compania_id = ${companiaId}`);
  return ramas.length === 0 ? sql`SELECT NULL::uuid AS id WHERE false` : sql.join(ramas, sql` UNION `);
}

export interface CandidatoEnvio {
  tramiteId: string;
  firma: string;
}

/**
 * Candidatos automáticos de una programación (D1 + Bug #15200): listo ∧ sin pendiente viva de ESTA config ∧ sin
 * envío ya hecho con la misma firma **y config_id** (modo real y prueba: multi-programación = dos correos) ∧ sin
 * desenlace error/omitido de la misma firma con ESTA versión. Firma distinta con envío previo = reenvío por reemplazo.
 * Decisión A: solo trámites listos en o después de `elegibleDesde`.
 */
export function sentenciaCandidatos(entrada: {
  companiaId: number;
  configId: string;
  tipos: readonly TipoSoporteEnvio[];
  modo: 'real' | 'prueba';
  /** Referencia del histórico (config `elegible_desde`). */
  elegibleDesde: Date;
  limite?: number;
  desde?: Date;
  /** Programación solo-organismo: únicamente los trámites de estos organismos (Bug #15243). */
  organismosExclusivos?: readonly string[];
}): SQL {
  const limite = entrada.limite ?? LOTE_ENCOLADO_ENVIO_SOPORTES;
  const ventana = entrada.desde && entrada.desde > entrada.elegibleDesde ? entrada.desde : entrada.elegibleDesde;
  const soloOrganismos = entrada.organismosExclusivos
    ? sql`AND t.organismo_codigo = ANY(${sql.param([...entrada.organismosExclusivos])}::varchar[])`
    : sql``;
  return sql`
    WITH listos AS (
      SELECT t.id AS tramite_id, t.created_at, ${firmaSql(entrada.tipos)} AS firma
      ${fromSoportesPorTipo(entrada.tipos)}
       WHERE t.compania_id = ${entrada.companiaId}
         ${soloOrganismos}
         AND t.id IN (${tramitesTocadosSql(entrada.companiaId, entrada.tipos, ventana)})
         AND ${listoSql(entrada.tipos)}
         AND ${listoDespuesDeSql(entrada.tipos, entrada.elegibleDesde)}
    )
    SELECT l.tramite_id, l.firma
      FROM listos l
     WHERE NOT EXISTS (
             SELECT 1 FROM flito_envio_soportes_outbox o
              WHERE o.tramite_id = l.tramite_id AND o.config_id = ${entrada.configId}::uuid
                AND o.estado = 'pendiente')
       AND NOT EXISTS (
             SELECT 1 FROM flito_envio_soportes_registro r
              WHERE r.tramite_id = l.tramite_id AND r.config_id = ${entrada.configId}::uuid
                AND r.firma_soportes = l.firma AND r.resultado = 'enviado' AND r.modo = ${entrada.modo})
       AND NOT EXISTS (
             SELECT 1 FROM flito_envio_soportes_registro r
              WHERE r.tramite_id = l.tramite_id AND r.compania_id = ${entrada.companiaId}
                AND r.firma_soportes = l.firma AND r.resultado IN ('error','omitido') AND r.modo = ${entrada.modo}
                AND r.config_id = ${entrada.configId}::uuid)
     ORDER BY l.created_at, l.tramite_id
     LIMIT ${limite}`;
}

export async function listarCandidatos(entrada: Parameters<typeof sentenciaCandidatos>[0]): Promise<CandidatoEnvio[]> {
  const r = await db.execute(sentenciaCandidatos(entrada));
  return filasDe(r).map((f) => ({ tramiteId: String(f.tramite_id), firma: String(f.firma) }));
}

export interface SoporteParaEnviar extends SoporteElegido {
  storageKey: string;
  nombreArchivo: string;
  /** Placa de su trámite en un correo agrupado (nombra el adjunto). */
  placa?: string | null;
}

export interface TramiteParaEnviar {
  tramiteId: string;
  companiaId: number | null;
  placa: string | null;
  /** Datos del asunto (`{tramite}`, `{compania}`, `{tipoTramite}`), en la misma lectura: sin N+1. */
  idFlit: string | null;
  tipoTramite: string | null;
  compania: string | null;
  porTipo: Map<TipoSoporteEnvio, SoporteParaEnviar>;
}

/** Sentencia de re-resolución al enviar (el outbox solo guarda referencias). Columnas `<alias>_<campo>` por tipo. */
export function sentenciaSoportesDeTramite(tramiteId: string, tipos: readonly TipoSoporteEnvio[]): SQL {
  const columnas = MAPEO_TIPOS_SOPORTE_ENVIO.map(({ alias: a }) => `${a}.id AS ${a}_id, ${a}.hash AS ${a}_hash, `
    + `${a}.content_type AS ${a}_ct, ${a}.tamano_bytes AS ${a}_tam, ${a}.storage_key AS ${a}_key, `
    + `${a}.nombre_archivo AS ${a}_nom`).join(',\n           ');
  return sql`
    SELECT t.id AS tramite_id, t.compania_id, t.plate_complete, t.id_flit, t.tipo_tramite,
           (SELECT cl.name FROM clients cl WHERE cl.id = t.compania_id) AS compania_nombre,
           ${sql.raw(columnas)}
    ${fromSoportesPorTipo(tipos)}
     WHERE t.id = ${tramiteId}::uuid
     LIMIT 1`;
}

/**
 * «Soporte reemplazado» (decisión de David) del acta con alias `r`: intento AUTOMÁTICO y REAL cuyos soportes tienen
 * otra firma que un envío REAL previo (enviado) del mismo trámite y compañía. Se deriva del acta al leer, sin columna:
 * el acta es WORM, así que el valor de cada fila no cambia nunca. EXISTS sobre `idx_flito_envio_soportes_reg_tramite`.
 */
export function reemplazoSoportesSql(r: string): SQL {
  const a = sql.raw(r);
  return sql`(${a}.origen = 'automatico' AND ${a}.modo = 'real' AND ${a}.firma_soportes IS NOT NULL AND EXISTS (
      SELECT 1 FROM flito_envio_soportes_registro pr
       WHERE pr.tramite_id = ${a}.tramite_id AND pr.compania_id = ${a}.compania_id
         AND pr.resultado = 'enviado' AND pr.modo = 'real' AND pr.created_at < ${a}.created_at
         AND pr.firma_soportes <> ${a}.firma_soportes))`;
}

const textoONulo = (v: unknown): string | null => (v == null ? null : String(v));

/** Soportes vigentes del trámite por tipo, re-resueltos al enviar (`storageKey`, vigencia y padre al día). */
export async function soportesDeTramite(
  tramiteId: string,
  tipos: readonly TipoSoporteEnvio[],
): Promise<TramiteParaEnviar | null> {
  const f = filasDe(await db.execute(sentenciaSoportesDeTramite(tramiteId, tipos)))[0];
  if (!f) return null;
  const porTipo = new Map<TipoSoporteEnvio, SoporteParaEnviar>();
  for (const { tipo, alias: p } of MAPEO_TIPOS_SOPORTE_ENVIO) {
    if (!tipos.includes(tipo) || f[`${p}_id`] == null) continue;
    porTipo.set(tipo, {
      soporteId: String(f[`${p}_id`]),
      tipo,
      hash: String(f[`${p}_hash`]),
      contentType: String(f[`${p}_ct`]),
      tamanoBytes: Number(f[`${p}_tam`]) || 0,
      storageKey: String(f[`${p}_key`]),
      nombreArchivo: String(f[`${p}_nom`] ?? ''),
    });
  }
  return {
    tramiteId: String(f.tramite_id),
    companiaId: f.compania_id == null ? null : Number(f.compania_id),
    placa: textoONulo(f.plate_complete),
    idFlit: textoONulo(f.id_flit),
    tipoTramite: textoONulo(f.tipo_tramite),
    compania: textoONulo(f.compania_nombre),
    porTipo,
  };
}
