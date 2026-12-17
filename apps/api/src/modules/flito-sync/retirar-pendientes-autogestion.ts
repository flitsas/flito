// Épica #14713 (docs/diseno/epica-14713-arranque-por-modalidad.md, «Retirar» + «Delta de ejecución por volumen») —
// RETIRO por conjuntos, en la transacción del guardado, de los SOAT o impuestos `pendiente` que nadie tocó, cuando un
// organismo pasa a `autogestionado` o una compañía pasa a autogestionar el concepto.
//
//   · Solo `pendiente` (también en el DELETE). Nunca solicitados, con novedad, pagados ni descartados.
//   · Se CONSERVA (y el resultado lo dice) lo que tiene algo cargado: `excepcion` (excepción de autogestión o gestión de
//     Operaciones), `conDatos` (liquidación cargada en FLITO —solo `liquidado_en`: el `valor_liquidado` copiado de FLIT
//     en el alta no cuenta, D-1—, envío, pago, extracción, soportes, evidencias, certificaciones, envíos a FLIT 2,
//     compradores o solicitud del canal, o MOVIMIENTO en `flito_estado_historial`), y solo SOAT `compartido` (lo enlaza
//     un trámite de una compañía que sí gestiona SOAT, o lo referencian incompletas, cargas masivas, una renovación o
//     la conciliación). La cascada de las FK NO es mecanismo: solo se borra lo que no tiene dependientes.
//   · Secuencia: (1) cancela el arranque `en_curso` del mismo ámbito y concepto (FOR UPDATE: espera el lote en vuelo);
//     (2) candado EXCLUSIVO `flito-arranque` (los arranques lo toman compartido, `flito-sync.service.ts`); (3) bloquea
//     los pendientes en alcance (FOR UPDATE); (4) clasifica en una consulta APARTE —snapshot nuevo tras el bloqueo: un
//     soporte subido en paralelo que esperaba el bloqueo se ve, o falla por FK tras el commit—; (5) rastro por
//     conjuntos: `flito_estado_historial` (→ `eliminado`), `flito_tramite_historial` (`impuesto_id`/`soat_id` → NULL)
//     y `audit_logs` (radicado y organismo, NUNCA VIN ni placa); (6) solo SOAT: desliga `flito_tramites.soat_id`;
//     (7) DELETE `estado = 'pendiente'`.
//   · El orden (1) antes de (2) evita el interbloqueo con el worker: su lote tiene la fila del trabajo y toma el candado
//     compartido por trámite.
import { sql, type SQL } from 'drizzle-orm';
import type { db } from '../../db/client.js';
import type { RetiroReconciliacion } from '@operaciones/shared-types';
import { CLAVE_CANDADO_ARRANQUE } from './flito-sync.service.js';
import { ESTADOS_FLIT_CON_SOPORTES } from '../flito-tramites/flito-tramites.soportes.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type ConceptoReconciliacion = 'impuesto' | 'soat';
export type AmbitoReconciliacion = { tipo: 'organismo'; organismoCodigo: string } | { tipo: 'compania'; companiaId: number };

export interface ActorRetiro { usuarioId: number | null; usuarioEmail: string }

export interface PedidoRetiro {
  concepto: ConceptoReconciliacion;
  ambito: AmbitoReconciliacion;
  /** Año gravable del alcance (trámites creados desde el 1-ene, hora de Bogotá). */
  anio: number;
  /** Frase del historial: «Retirado: el organismo 25286 pasó a autogestionado. Motivo: …». */
  motivo: string;
  actor: ActorRetiro;
}

/**
 * Alcance de trámite común al arranque y al retiro (ida y vuelta simétricas): vivo, estado FLIT que habilita el arranque
 * (`ESTADOS_FLIT_CON_SOPORTES` de flito-tramites.soportes.ts; Bug #15126: solo Asignado) y creado en el año gravable
 * `anio` (rango sobre `COALESCE(fecha_creacion_flit, created_at)`).
 * `alias` es el alias SQL de `flito_tramites` en la consulta que lo usa.
 */
/** Alias SQL de `flito_tramites` admitidos (van con `sql.raw`: nunca un string libre). */
export type AliasTramite = 'flito_tramites' | 't';

export function alcanceTramiteSql(alias: AliasTramite, anio: number): SQL {
  const t = sql.raw(alias);
  return sql`(${t}.estado IS DISTINCT FROM 'anulado'
    AND lower(btrim(${t}.flit_estado)) IN (${sql.join(ESTADOS_FLIT_CON_SOPORTES.map((e) => sql`${e}`), sql`, `)})
    AND COALESCE(${t}.fecha_creacion_flit, ${t}.created_at) >= make_timestamptz(${anio}::int, 1, 1, 0, 0, 0, 'America/Bogota'))`;
}

/** Ámbito de un trabajo de `flito_reconciliaciones` (alias `rc`). */
export function ambitoTrabajoSql(a: AmbitoReconciliacion): SQL {
  return a.tipo === 'organismo'
    ? sql`rc.ambito = 'organismo' AND rc.organismo_codigo = ${a.organismoCodigo}`
    : sql`rc.ambito = 'compania' AND rc.compania_id = ${a.companiaId}`;
}

/** Cancela el arranque `en_curso` del ámbito y concepto. Espera el lote en vuelo (FOR UPDATE). Devuelve su id o null. */
export async function cancelarArranqueEnCurso(
  tx: Tx, concepto: ConceptoReconciliacion, ambito: AmbitoReconciliacion,
): Promise<string | null> {
  const filas = await tx.execute<{ id: string }>(sql`SELECT rc.id FROM flito_reconciliaciones rc
    WHERE rc.estado = 'en_curso' AND rc.concepto = ${concepto} AND ${ambitoTrabajoSql(ambito)}
    FOR UPDATE`);
  const id = (filas as unknown as { id: string }[])[0]?.id ?? null;
  if (id === null) return null;
  await tx.execute(sql`UPDATE flito_reconciliaciones
    SET estado = 'cancelado', terminado_en = now(), latido_en = now() WHERE id = ${id}`);
  return id;
}

type Clase = 'borrable' | 'conDatos' | 'excepcion' | 'compartido';

/** Bloquea los pendientes del concepto en ámbito y alcance. */
function sqlBloqueo(p: PedidoRetiro): SQL {
  if (p.concepto === 'impuesto') {
    const ambito = p.ambito.tipo === 'organismo'
      ? sql`i.organismo_codigo = ${p.ambito.organismoCodigo}` : sql`i.compania_id = ${p.ambito.companiaId}`;
    return sql`SELECT i.id FROM flito_impuestos i JOIN flito_tramites t ON t.id = i.tramite_id
      WHERE i.estado = 'pendiente' AND ${ambito} AND ${alcanceTramiteSql('t', p.anio)}
      ORDER BY i.id FOR UPDATE OF i`;
  }
  if (p.ambito.tipo !== 'compania') throw new Error('El retiro de SOAT es por compañía');
  return sql`SELECT s.id FROM flito_soat s
    WHERE s.estado = 'pendiente' AND s.origen = 'tramite' AND s.compania_id = ${p.ambito.companiaId}
      AND EXISTS (SELECT 1 FROM flito_tramites t WHERE t.soat_id = s.id AND ${alcanceTramiteSql('t', p.anio)})
    ORDER BY s.id FOR UPDATE OF s`;
}

const movimiento = (concepto: ConceptoReconciliacion, col: SQL): SQL => sql`EXISTS (SELECT 1 FROM flito_estado_historial h
  WHERE h.concepto = ${concepto} AND h.registro_id = ${col} AND h.estado_anterior IS NOT NULL)`;

/** Clasifica los ids bloqueados (consulta aparte, snapshot posterior al bloqueo). */
function sqlClasificacion(concepto: ConceptoReconciliacion, ids: string[]): SQL {
  const lista = sql`${sql.param(ids)}::uuid[]`;
  if (concepto === 'impuesto') {
    return sql`SELECT i.id, CASE
        WHEN i.excepcion_autogestion OR i.gestion_operaciones THEN 'excepcion'
        WHEN i.liquidado_en IS NOT NULL OR i.valor_pagado IS NOT NULL OR i.pagado_en IS NOT NULL
          OR i.enviado_en IS NOT NULL OR i.enviado_por_id IS NOT NULL OR i.factura_venta_soporte_id IS NOT NULL
          OR i.extraccion IS NOT NULL OR i.extraccion_factura_venta IS NOT NULL OR i.analisis_estado IS NOT NULL
          OR i.direccion_fuente IS NOT NULL OR i.adquirido_fuente IS NOT NULL OR i.motivo_rechazo IS NOT NULL
          OR EXISTS (SELECT 1 FROM flito_soportes x WHERE x.impuesto_id = i.id)
          OR EXISTS (SELECT 1 FROM flito_soporte_evidencias x WHERE x.impuesto_id = i.id)
          OR EXISTS (SELECT 1 FROM flito_impuesto_certificaciones x WHERE x.impuesto_id = i.id)
          OR EXISTS (SELECT 1 FROM flito_impuesto_envios_flit2 x WHERE x.impuesto_id = i.id)
          OR ${movimiento('impuesto', sql`i.id`)} THEN 'conDatos'
        ELSE 'borrable' END AS clase
      FROM flito_impuestos i WHERE i.id = ANY(${lista}) AND i.estado = 'pendiente'`;
  }
  // SOAT: la compañía del cambio ya quedó actualizada en esta tx, así que «gestiona SOAT» se lee tras el cambio.
  return sql`SELECT s.id, CASE
      WHEN s.excepcion_autogestion OR s.gestion_operaciones THEN 'excepcion'
      WHEN EXISTS (SELECT 1 FROM flito_tramites t2 LEFT JOIN clients c2 ON c2.id = t2.compania_id
            WHERE t2.soat_id = s.id AND (c2.id IS NULL OR c2.soat_autogestionable = false))
        OR EXISTS (SELECT 1 FROM flito_soat_incompletas x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_soat_masivo_filas x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_soat_solicitud x WHERE x.soat_anterior_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_conciliacion_lineas x WHERE x.soat_id = s.id) THEN 'compartido'
      WHEN s.proveedor_soat_id IS NOT NULL OR s.proveedor_sobrescrito OR s.enviado_en IS NOT NULL
        OR s.valor_pagado IS NOT NULL OR s.extraccion IS NOT NULL OR s.numero_poliza IS NOT NULL
        OR s.verificada_en IS NOT NULL OR s.adquirido_fuente IS NOT NULL OR s.vence_el IS NOT NULL
        OR s.poliza_runt IS NOT NULL
        OR EXISTS (SELECT 1 FROM flito_soportes x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_soporte_evidencias x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_compradores x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_soat_solicitud x WHERE x.soat_id = s.id)
        OR ${movimiento('soat', sql`s.id`)} THEN 'conDatos'
      ELSE 'borrable' END AS clase
    FROM flito_soat s WHERE s.id = ANY(${lista}) AND s.estado = 'pendiente'`;
}

/** Rastro por conjuntos de los borrables: historial de estado, historial del trámite y auditoría. */
async function dejarRastro(tx: Tx, p: PedidoRetiro, ids: string[]): Promise<void> {
  const lista = sql`${sql.param(ids)}::uuid[]`;
  const { usuarioId, usuarioEmail } = p.actor;
  await tx.execute(sql`INSERT INTO flito_estado_historial
      (concepto, registro_id, estado_anterior, estado_nuevo, motivo, usuario_id, usuario_email, origen)
    SELECT ${p.concepto}::text, x.id, 'pendiente', 'eliminado', ${p.motivo}::text, ${usuarioId}::int, ${usuarioEmail}::text, 'usuario'
    FROM unnest(${lista}) AS x(id)`);
  if (p.concepto === 'impuesto') {
    await tx.execute(sql`INSERT INTO flito_tramite_historial (tramite_id, campo, valor_anterior, valor_nuevo, origen, usuario_id)
      SELECT i.tramite_id, 'impuesto_id', i.id::text, NULL, 'usuario', ${usuarioId}::int
      FROM flito_impuestos i WHERE i.id = ANY(${lista})`);
    await tx.execute(sql`INSERT INTO audit_logs (user_id, user_email, action, resource, resource_id, detail)
      SELECT ${usuarioId}::int, ${usuarioEmail}::text, 'delete'::audit_action, 'flito_impuesto', i.id::text,
        'Impuesto pendiente retirado (trámite ' || t.id_flit || ', organismo ' || COALESCE(i.organismo_codigo, 'sin organismo') || '). ' || ${p.motivo}::text
      FROM flito_impuestos i JOIN flito_tramites t ON t.id = i.tramite_id WHERE i.id = ANY(${lista})`);
    return;
  }
  await tx.execute(sql`INSERT INTO flito_tramite_historial (tramite_id, campo, valor_anterior, valor_nuevo, origen, usuario_id)
    SELECT t.id, 'soat_id', t.soat_id::text, NULL, 'usuario', ${usuarioId}::int
    FROM flito_tramites t WHERE t.soat_id = ANY(${lista})`);
  await tx.execute(sql`INSERT INTO audit_logs (user_id, user_email, action, resource, resource_id, detail)
    SELECT ${usuarioId}::int, ${usuarioEmail}::text, 'delete'::audit_action, 'flito_soat', s.id::text,
      'SOAT pendiente retirado (trámites ' || COALESCE((SELECT string_agg(t.id_flit, ', ' ORDER BY t.id_flit)
        FROM flito_tramites t WHERE t.soat_id = s.id), 'sin trámite') || '). ' || ${p.motivo}::text
    FROM flito_soat s WHERE s.id = ANY(${lista})`);
}

/**
 * Retira los pendientes sin gestión del concepto en el ámbito. Corre DENTRO de la transacción del guardado, DESPUÉS de
 * escribir la configuración nueva (la clasificación del SOAT `compartido` lee las banderas ya cambiadas).
 */
export async function retirarPendientes(tx: Tx, p: PedidoRetiro): Promise<RetiroReconciliacion> {
  const r: RetiroReconciliacion = {
    concepto: p.concepto, revisados: 0, borrados: 0, conservados: { conDatos: 0, excepcion: 0, compartido: 0 },
  };
  await cancelarArranqueEnCurso(tx, p.concepto, p.ambito);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${CLAVE_CANDADO_ARRANQUE}))`);

  const bloqueados = (await tx.execute<{ id: string }>(sqlBloqueo(p))) as unknown as { id: string }[];
  r.revisados = bloqueados.length;
  if (bloqueados.length === 0) return r;

  const clases = (await tx.execute<{ id: string; clase: Clase }>(
    sqlClasificacion(p.concepto, bloqueados.map((b) => b.id)),
  )) as unknown as { id: string; clase: Clase }[];
  const borrables: string[] = [];
  for (const c of clases) {
    if (c.clase === 'borrable') borrables.push(c.id);
    else r.conservados[c.clase] += 1;
  }
  if (borrables.length === 0) return r;

  await dejarRastro(tx, p, borrables);
  const lista = sql`${sql.param(borrables)}::uuid[]`;
  if (p.concepto === 'soat') {
    await tx.execute(sql`UPDATE flito_tramites SET soat_id = NULL, updated_at = now() WHERE soat_id = ANY(${lista})`);
    const borrados = await tx.execute(sql`DELETE FROM flito_soat WHERE id = ANY(${lista}) AND estado = 'pendiente' RETURNING id`);
    r.borrados = (borrados as unknown as unknown[]).length;
  } else {
    const borrados = await tx.execute(sql`DELETE FROM flito_impuestos WHERE id = ANY(${lista}) AND estado = 'pendiente' RETURNING id`);
    r.borrados = (borrados as unknown as unknown[]).length;
  }
  return r;
}
