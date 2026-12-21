// Épica #14712 (bloque 4) + Bug #15151 — bandeja de envíos (UX §2): un trámite por fila de las compañías con
// config abierta (N programaciones plegadas, Bug #15200). Los estados de soporte son del CATÁLOGO completo (presentes), no de `c.tipos_soporte`: la
// config solo manda el automático; el manual elige ≥1 tipo presente. Filtros en el body (placa / ID FLIT no van
// en la query, AGENTS.md §14). Sin correos en la respuesta: del comprador solo el booleano «sin correo».
//
// Segmentos mutuamente excluyentes, en este orden (shared-types):
//   en_cola       hay fila `pendiente` en el outbox
//   con_problema  el último resultado (sin contar «Probar envío») fue error u omitido
//   enviado       hay un envío REAL con la firma de los soportes PRESENTES (prueba no cuenta; firma nueva = por enviar)
//   faltan        ningún tipo del catálogo está listo (sin PDF/JPEG/PNG presente)
//   por_enviar    ≥1 soporte presente y sin envío real con esa firma
// El último envío lleva `reemplazoSoportes` (`reemplazoSoportesSql`): salió solo porque cambió un soporte ya enviado.
import { sql, type SQL } from 'drizzle-orm';
import {
  SEGMENTOS_BANDEJA_ENVIO_SOPORTES, type BandejaEnvioSoportesRespuesta, type EstadoConfigEnvioSoportes,
  type EstadoSoporteBandeja, type FilaBandejaEnvioSoportes, type SegmentoBandejaEnvioSoportes, type TipoSoporteEnvio,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  estadosSoporteCatalogoSql, filasDe, firmaPresentesSql, lateralesSoportesCatalogo, listoManualSql,
  reemplazoSoportesSql,
} from './flito-envio-soportes.elegibilidad.js';
import type { BodyBuscarBandeja } from './flito-envio-soportes.esquemas.js';

/** Columna SQL del estado de cada tipo (`estado_soat`, …); el nombre sale del catálogo del código. */
const columnaEstado = (tipo: TipoSoporteEnvio): string => `estado_${tipo}`;

/** Escapa `%`, `_` y `\` para un ILIKE «contiene» con un texto del usuario (va como parámetro). */
export function patronContiene(texto: string): string {
  return `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Bug #15200 — las N programaciones abiertas de la compañía plegadas en UNA fila (un JOIN directo repetiría cada
 * trámite N veces): estado `activa` si alguna lo está, si no `en_prueba`, si no `pausada`; `pide_comprador` si alguna
 * lo lleva en Para o CC. `HAVING` deja fuera a las compañías sin ninguna abierta.
 */
const configsPlegadasSql = (): SQL => sql`
        JOIN LATERAL (
          SELECT CASE WHEN bool_or(cfg.estado = 'activa') THEN 'activa'
                      WHEN bool_or(cfg.estado = 'en_prueba') THEN 'en_prueba'
                      ELSE 'pausada' END AS estado,
                 bool_or('comprador' = ANY(cfg.para_origenes) OR 'comprador' = ANY(cfg.cc_origenes)) AS pide_comprador
            FROM flito_envio_soportes_config cfg
           WHERE cfg.compania_id = t.compania_id AND cfg.vigente_hasta IS NULL
          HAVING count(*) > 0
        ) c ON true`;

/** CTE `seg`: una fila por trámite con sus estados y su segmento, con los filtros que no son de segmento. */
export function sentenciaBaseBandeja(f: Omit<BodyBuscarBandeja, 'pagina' | 'tamano' | 'segmento'>): SQL {
  const estados = estadosSoporteCatalogoSql()
    .map(({ tipo, sql: s }) => sql`${s} AS ${sql.raw(columnaEstado(tipo))}`);
  const filtrosBase: SQL[] = [];
  if (f.companiaId) filtrosBase.push(sql`t.compania_id = ${f.companiaId}`);
  if (f.texto) {
    const p = patronContiene(f.texto);
    filtrosBase.push(sql`(t.plate_complete ILIKE ${p} OR t.id_flit ILIKE ${p})`);
  }
  const filtrosSeg: SQL[] = [];
  if (f.tipoFalta) filtrosSeg.push(sql`b.${sql.raw(columnaEstado(f.tipoFalta))} IN ('falta','formato_no_admitido')`);
  if (f.ultimoEnvioDesde) filtrosSeg.push(sql`b.ue_fecha >= ${f.ultimoEnvioDesde}::timestamptz`);
  const where = (xs: SQL[]) => (xs.length === 0 ? sql`` : sql`WHERE ${sql.join(xs, sql` AND `)}`);
  return sql`
    WITH base AS (
      SELECT t.id AS tramite_id, t.id_flit, t.tipo_tramite, t.plate_complete, t.compania_id, t.created_at,
             cl.name AS compania_nombre, c.estado AS estado_config,
             ${sql.join(estados, sql`, `)},
             ${listoManualSql()} AS listo,
             ${firmaPresentesSql()} AS firma,
             (c.pide_comprador
               AND (cpr.correo IS NULL OR position('@' IN cpr.correo) = 0)) AS sin_correo_comprador,
             oc.created_at AS en_cola_desde, oc.proximo_intento_en,
             ur.created_at AS ue_fecha, ur.resultado AS ue_resultado, ur.origen AS ue_origen, ur.modo AS ue_modo,
             ur.codigo AS ue_codigo, ur.solicitado_por AS ue_por_id, up.name AS ue_por_nombre,
             ur.reemplazo AS ue_reemplazo
        FROM flito_tramites t
        ${configsPlegadasSql()}
        JOIN clients cl ON cl.id = t.compania_id${lateralesSoportesCatalogo()}
        LEFT JOIN LATERAL (
          SELECT cp.correo FROM flito_compradores cp WHERE cp.tramite_id = t.id ORDER BY cp.orden, cp.id LIMIT 1
        ) cpr ON true
        LEFT JOIN LATERAL (
          SELECT o.created_at, o.proximo_intento_en FROM flito_envio_soportes_outbox o
           WHERE o.tramite_id = t.id AND o.compania_id = t.compania_id AND o.estado = 'pendiente' LIMIT 1
        ) oc ON true
        LEFT JOIN LATERAL (
          SELECT r.created_at, r.resultado, r.origen, r.modo, r.codigo, r.solicitado_por,
                 ${reemplazoSoportesSql('r')} AS reemplazo
            FROM flito_envio_soportes_registro r
           WHERE r.tramite_id = t.id AND r.compania_id = t.compania_id AND r.origen <> 'probar'
           ORDER BY r.created_at DESC, r.id DESC LIMIT 1
        ) ur ON true
        LEFT JOIN users up ON up.id = ur.solicitado_por
        ${where(filtrosBase)}
    ), seg AS (
      SELECT b.*,
             CASE WHEN b.en_cola_desde IS NOT NULL THEN 'en_cola'
                  WHEN b.ue_resultado IN ('error','omitido') THEN 'con_problema'
                  WHEN EXISTS (
                    SELECT 1 FROM flito_envio_soportes_registro r
                     WHERE r.tramite_id = b.tramite_id AND r.compania_id = b.compania_id AND r.firma_soportes = b.firma
                       AND r.resultado = 'enviado' AND r.modo = 'real') THEN 'enviado'
                  WHEN NOT b.listo THEN 'faltan'
                  ELSE 'por_enviar' END AS segmento
        FROM base b
        ${where(filtrosSeg)}
    )`;
}

export function sentenciaConteosBandeja(f: Parameters<typeof sentenciaBaseBandeja>[0]): SQL {
  return sql`${sentenciaBaseBandeja(f)}
    SELECT segmento, count(*)::int AS n FROM seg GROUP BY segmento`;
}

export function sentenciaPaginaBandeja(f: BodyBuscarBandeja): SQL {
  const seg = f.segmento ? sql`WHERE segmento = ${f.segmento}` : sql``;
  return sql`${sentenciaBaseBandeja(f)}
    SELECT * FROM seg ${seg}
     ORDER BY created_at DESC, tramite_id
     LIMIT ${f.tamano} OFFSET ${(f.pagina - 1) * f.tamano}`;
}

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString());
const texto = (v: unknown): string | null => (v == null ? null : String(v));

/** Fila cruda → DTO. Catálogo completo (Bug #15151); el UI filtra «presentes» para el modal. */
export function aFilaBandeja(f: Record<string, unknown>): FilaBandejaEnvioSoportes {
  const soportes = (['soat', 'impuesto', 'derecho_transito'] as const)
    .filter((t) => f[columnaEstado(t)] != null)
    .map((t) => ({ tipo: t, estado: String(f[columnaEstado(t)]) as EstadoSoporteBandeja }));
  return {
    tramiteId: String(f.tramite_id),
    idFlit: texto(f.id_flit),
    tipoTramite: texto(f.tipo_tramite),
    placa: texto(f.plate_complete),
    companiaId: Number(f.compania_id),
    companiaNombre: String(f.compania_nombre ?? ''),
    estadoConfig: String(f.estado_config) as EstadoConfigEnvioSoportes,
    soportes,
    sinCorreoComprador: f.sin_correo_comprador === true,
    segmento: String(f.segmento) as SegmentoBandejaEnvioSoportes,
    enColaDesde: iso(f.en_cola_desde),
    proximoIntentoEn: iso(f.proximo_intento_en),
    ultimoEnvio: f.ue_fecha == null ? null : {
      fecha: iso(f.ue_fecha)!,
      resultado: String(f.ue_resultado) as 'enviado' | 'error' | 'omitido',
      origen: String(f.ue_origen) as 'automatico' | 'manual' | 'probar' | 'reenvio',
      modo: String(f.ue_modo) as 'real' | 'prueba',
      codigo: texto(f.ue_codigo),
      reemplazoSoportes: f.ue_reemplazo === true,
      solicitadoPor: f.ue_por_id == null ? null : { id: Number(f.ue_por_id), nombre: String(f.ue_por_nombre ?? '') },
    },
  };
}

export async function buscarBandejaEnvioSoportes(f: BodyBuscarBandeja): Promise<BandejaEnvioSoportesRespuesta> {
  const [conteosRaw, paginaRaw, hay] = await Promise.all([
    db.execute(sentenciaConteosBandeja(f)),
    db.execute(sentenciaPaginaBandeja(f)),
    db.execute(sql`SELECT EXISTS (SELECT 1 FROM flito_envio_soportes_config WHERE vigente_hasta IS NULL) AS hay`),
  ]);
  const conteos = Object.fromEntries(SEGMENTOS_BANDEJA_ENVIO_SOPORTES.map((s) => [s, 0])) as
    Record<SegmentoBandejaEnvioSoportes, number>;
  for (const c of filasDe(conteosRaw)) {
    const s = String(c.segmento) as SegmentoBandejaEnvioSoportes;
    if (s in conteos) conteos[s] = Number(c.n) || 0;
  }
  const todos = Object.values(conteos).reduce((a, n) => a + n, 0);
  return {
    filas: filasDe(paginaRaw).map(aFilaBandeja),
    total: f.segmento ? conteos[f.segmento] : todos,
    pagina: f.pagina,
    tamano: f.tamano,
    conteos: { ...conteos, todos },
    hayConfiguradas: filasDe(hay)[0]?.hay === true,
  };
}
