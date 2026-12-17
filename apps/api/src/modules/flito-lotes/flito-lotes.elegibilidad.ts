// FLITO Lotes — regla de entrada al lote «entregado» para FLIT 2 en SQL (Épica #14782, ADR-0057 §1).
//
// Este archivo es dueño de los fragmentos; los importan `flito-lotes` (previsualización y generación) y
// `flito-tramites` (columna `lote` de la bandeja y filtro «Listos para entregar»). Son el ESPEJO SQL de
// `motivoLote()` / `elegibleParaLote()` (`flito-compuerta.service.ts`, junto a `decidir()`): si cambias una rama aquí,
// cámbiala allá. La paridad la cubre `__tests__/services/flito-lotes.elegibilidad.test.ts` (molde ADR-0056).
//
// RN-LOT-01: entra el trámite que viene de FLIT 2, está en `asignado` en FLITO **y** en «Asignado» en FLIT 2 (R1), no
//   está retenido, no está pendiente en otro lote vigente, tiene al menos un concepto FLITO y cada concepto que FLITO
//   gestiona está SOLICITADO o PAGADO (Bug #15143; antes exigía pagado). Un impuesto `pendiente` con condición
//   «No aplica» y un SOAT autogestionado sin excepción no cuentan como pendientes. `pendiente`, `con_novedad` y
//   `descartado` en un concepto gestionado no dejan entrar. Los motivos `soat_pendiente` / `impuesto_pendiente`
//   significan ahora «falta solicitar» (las claves no se renombran: contrato y filas históricas).
// RN-LOT-02: precedencia fija del motivo (`MOTIVOS_LOTE` de shared-types).
//
// Requiere en la consulta: `flito_tramites`, `clients` (LEFT), `vehicles` (INNER), `flito_soat` por `soat_id` (LEFT) y
// `flito_impuestos` por `tramite_id` (LEFT): los joins de la proyección del listado, `conteoBase` y `proyeccionCompuerta`.
import { sql } from 'drizzle-orm';
import { EstadoImpuesto, EstadoSoat, EstadoTramiteFlito, type MotivoLote } from '@operaciones/shared-types';
import {
  clients, flitoImpuestos, flitoLotesCambioEstado, flitoLotesCambioEstadoItems, flitoSoat, flitoTramites,
} from '../../db/schema.js';
import { EXPR_CONDICION_IMPUESTO } from '../flito-impuestos/flito-impuestos.condicion.js';

const T = flitoTramites, S = flitoSoat, I = flitoImpuestos, C = clients;
const L = flitoLotesCambioEstado, IT = flitoLotesCambioEstadoItems;

// Concepto SOAT de FLITO: hay registro y, o la compañía NO autogestiona, o el registro nació por desbloqueo
// excepcional (HU #11021). Un registro con compañía autogestionada y sin excepción no es de FLITO (decidir() lo ignora).
export const SOAT_CONCEPTO_FLITO = sql<boolean>`(${S.id} IS NOT NULL AND (NOT COALESCE(${C.soatAutogestionable}, false) OR COALESCE(${S.excepcionAutogestion}, false)))`;
// Concepto impuesto de FLITO: existe la fila (uno por trámite). El sync la crea solo si FLITO gestiona, o por
// excepcionAutogestion (HU #10980). Un `pendiente` «No aplica» también es concepto, y resuelto.
export const IMPUESTO_CONCEPTO_FLITO = sql<boolean>`(${I.id} IS NOT NULL)`;
export const TIENE_CONCEPTO_FLITO = sql<boolean>`(${SOAT_CONCEPTO_FLITO} OR ${IMPUESTO_CONCEPTO_FLITO})`;

// Bug #15143 (enmienda al ADR-0057 §1): para entrar al lote basta con que cada concepto que FLITO gestiona esté
// SOLICITADO o PAGADO (antes exigía PAGADO). `pendiente`, `con_novedad` y `descartado` no dejan entrar. Es la misma
// semántica que `decidir()` en sus ramas de autogestión / sin fila / `no_aplica`, con `solicitado` aceptado como paso
// suficiente. `decidir()` (semáforo y `listoParaEntregar` de la bandeja) conserva su criterio «resuelto = pagado».
// COALESCE en cada comparación: un NULL dentro del CASE de MOTIVO_LOTE haría saltar la rama en silencio (NOT NULL es
// NULL) y daría por listo lo que no lo está.
export const SOAT_LISTO_PARA_LOTE = sql<boolean>`((COALESCE(${C.soatAutogestionable}, false) AND NOT COALESCE(${S.excepcionAutogestion}, false))
  OR COALESCE(${S.estado} IN (${EstadoSoat.SOLICITADO}, ${EstadoSoat.PAGADO}), false))`;
export const IMPUESTO_LISTO_PARA_LOTE = sql<boolean>`(${I.estado} IS NULL OR ${I.estado} IN (${EstadoImpuesto.SOLICITADO}, ${EstadoImpuesto.PAGADO})
  OR (${I.estado} = ${EstadoImpuesto.PENDIENTE} AND COALESCE(${EXPR_CONDICION_IMPUESTO} = 'no_aplica', false)))`;

/** El trámite está pendiente en un lote vigente (el barrido aún no expiró los vencidos: por eso `vence_en > now()`). */
export const EN_LOTE_ABIERTO = sql<boolean>`EXISTS (SELECT 1 FROM ${IT} JOIN ${L} ON ${L.id} = ${IT.loteId}
  WHERE ${IT.tramiteId} = ${T.id} AND ${IT.resultado} = 'pendiente' AND ${L.venceEn} > now())`;

/** Estado FLITO `asignado` y no retenido. */
export const ES_ASIGNADO_FLITO = sql<boolean>`(COALESCE(${T.estado} = ${EstadoTramiteFlito.ASIGNADO}, false) AND NOT ${T.retenido})`;
/** R1: FLIT 2 lo tiene hoy en «Asignado» (el sync no retrocede `estado`, RN-06). */
export const FLIT_ESTADO_ASIGNADO = sql<boolean>`(LOWER(TRIM(COALESCE(${T.flitEstado}, ''))) = 'asignado')`;
export const ES_ASIGNADO_FLIT2 = sql<boolean>`(${T.idFlit2} IS NOT NULL AND ${ES_ASIGNADO_FLITO} AND ${FLIT_ESTADO_ASIGNADO})`;

/** Motivo único, con precedencia fija (RN-LOT-02). 'elegible' = entra. Lo usan la previsualización y la generación. */
export const MOTIVO_LOTE = sql<MotivoLote>`(CASE
  WHEN ${T.idFlit2} IS NULL THEN 'no_flit2'
  WHEN NOT ${ES_ASIGNADO_FLITO} THEN 'no_asignado'
  WHEN NOT ${FLIT_ESTADO_ASIGNADO} THEN 'flit2_no_asignado'
  WHEN ${EN_LOTE_ABIERTO} THEN 'en_lote_abierto'
  WHEN ${C.id} IS NULL OR NOT ${TIENE_CONCEPTO_FLITO} THEN 'sin_concepto_flito'
  WHEN NOT ${SOAT_LISTO_PARA_LOTE} THEN 'soat_pendiente'
  WHEN NOT ${IMPUESTO_LISTO_PARA_LOTE} THEN 'impuesto_pendiente'
  ELSE 'elegible' END)`;
export const ELEGIBLE_LOTE = sql<boolean>`(${MOTIVO_LOTE} = 'elegible')`;
