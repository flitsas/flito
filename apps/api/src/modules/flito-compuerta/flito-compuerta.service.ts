// FLITO Compuerta de entrega (Fase 5 P2). Porta packages/server/src/compuerta/compuerta.servicio.ts.
//
// Dos precisiones del FEATURE_IMPUESTOS §10 que definen el diseño:
//   1. "Resuelto" no es "pagado": un trámite exento por configuración está resuelto sin pagar (CA-12).
//   2. La compuerta HABILITA, no ejecuta. RETENIDO no resuelve (CA-13, "el peor de los dos errores", §6.1).
//
// Épica #14782 (ADR-0057): se retira el «Entregar» de FLITO (ruta, `entregar`, `evaluar`, `listar`). La regla se
// conserva: `decidir()` la usa la bandeja (`listoParaEntregar`) y `elegibleParaLote()` la generación del lote para
// FLIT 2. Su espejo SQL vive en `flito-lotes/flito-lotes.elegibilidad.ts` (`MOTIVO_LOTE`): si cambias una rama aquí,
// cámbiala allá; la paridad la cubre `__tests__/services/flito-lotes.elegibilidad.test.ts`.
//
// Bug #15143 (RN-LOT-01): `decidir()` conserva «resuelto = pagado» (semáforo y `listoParaEntregar` de la bandeja);
// la entrada al lote es otra regla: cada concepto que FLITO gestiona en `solicitado` o `pagado`. Esa regla vive en
// `motivoLote()` / `elegibleParaLote()` y ya no consulta `decidir()`.

import { and, eq, isNotNull } from 'drizzle-orm';
import {
  CampoImpuesto, CampoSoat, EstadoImpuesto, EstadoSoat, EstadoTramiteFlito, type MotivoLote,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  auditLogs, clients, flitoImpuestos, flitoSoat, flitoTramites, vehicles,
} from '../../db/schema.js';
import { CAMPOS_CONDICION, impuestoNoAplica, type CamposCondicionFila } from '../flito-impuestos/flito-impuestos.condicion.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface Veredicto {
  soatResuelto: boolean;
  soatDetalle: string;
  impuestosResueltos: boolean;
  impuestosDetalle: string;
  /** Lo que costó cada cosa, si ya se pagó. null = "no lleva / no pagó", NO cero (base del 4x1000). */
  valorSoat: number | null;
  valorImpuesto: number | null;
  /** Fechas leídas por OCR, para verlas al entregar (§9.3). null si no hay documento leído. */
  fechaExpedicionSoat: string | null;
  vigenciaDesdeSoat: string | null;
  vigenciaHastaSoat: string | null;
  fechaExpedicionImpuesto: string | null;
  habilitado: boolean;
}

// Fila cruda del trámite con todo lo que la regla del §10 necesita, ya cargado por join.
// Épica #14713: `CamposCondicionFila` (tipo de servicio, cilindraje, clase en la lista blanca, factura) para la
// condición del impuesto. Opcionales: quien no los proyecta queda como antes (un `pendiente` no resuelve).
export interface FilaCompuerta extends CamposCondicionFila {
  tramiteId: string;
  idFlit: string;
  estadoTramite: string | null;
  placa: string | null;
  companiaNombre: string | null;
  soatAutogestionable: boolean | null;
  /** El desbloqueo excepcional creó un SOAT que sí hay que resolver, pese a la autogestión. */
  soatExcepcion?: boolean | null;
  impuestosAutogestionable: boolean | null;
  soatEstado: string | null;
  soatValorPagado: string | null;
  soatExtraccion: unknown;
  impuestoEstado: string | null;
  impuestoValorPagado: string | null;
  impuestoMarcadoPorDiferencia: boolean | null;
  impuestoExtraccion: unknown;
  // Épica #14782: lo que la regla de entrada al lote suma a `decidir()`. Opcionales: `decidir()` no los lee.
  soatRegistroId?: string | null;
  impuestoRegistroId?: string | null;
  idFlit2?: string | null;
  flitEstado?: string | null;
  retenido?: boolean | null;
  companiaId?: number | null;
  /** Solo lo proyecta la generación del lote (`EN_LOTE_ABIERTO`). */
  enLoteAbierto?: boolean | null;
}

/**
 * Proyección de la regla: el trámite con su compañía, vehículo, SOAT e impuesto. `clients` con LEFT JOIN: un trámite
 * sin compañía no es de FLITO (motivo `sin_concepto_flito`) y así lo ve también la generación del lote. Sin
 * `DISTINCT` ni agregados (la generación la usa con `FOR SHARE OF flito_tramites`).
 */
export function proyeccionCompuerta(exec: Tx | typeof db = db) {
  return exec.select({
    tramiteId: flitoTramites.id,
    idFlit: flitoTramites.idFlit,
    estadoTramite: flitoTramites.estado,
    createdAt: flitoTramites.createdAt,
    placa: vehicles.plate,
    companiaNombre: clients.name,
    soatAutogestionable: clients.soatAutogestionable,
    impuestosAutogestionable: clients.impuestosAutogestionable,
    soatEstado: flitoSoat.estado,
    soatExcepcion: flitoSoat.excepcionAutogestion,
    soatValorPagado: flitoSoat.valorPagado,
    soatExtraccion: flitoSoat.extraccion,
    impuestoEstado: flitoImpuestos.estado,
    impuestoValorPagado: flitoImpuestos.valorPagado,
    impuestoMarcadoPorDiferencia: flitoImpuestos.marcadoPorDiferencia,
    impuestoExtraccion: flitoImpuestos.extraccion,
    soatRegistroId: flitoSoat.id,
    impuestoRegistroId: flitoImpuestos.id,
    idFlit2: flitoTramites.idFlit2,
    flitEstado: flitoTramites.flitEstado,
    retenido: flitoTramites.retenido,
    companiaId: flitoTramites.companiaId,
    ...CAMPOS_CONDICION, // Épica #14713: `vehicles` ya está unido; el EXISTS es subconsulta en el SELECT
  }).from(flitoTramites)
    .leftJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(flitoSoat, eq(flitoTramites.soatId, flitoSoat.id))
    .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, flitoTramites.id));
}

function leer(extraccion: unknown, campo: string): string | null {
  const e = extraccion as Record<string, { valor: string | null } | undefined> | null | undefined;
  return e?.[campo]?.valor ?? null;
}

/**
 * La regla del §10, sobre una fila ya cargada. Función pura y reutilizable por el módulo unificado de
 * Trámites (P3) para pintar "listo para entregar" sin duplicar la regla.
 *
 * La asimetría SOAT/Impuestos es intencional: Impuestos tiene estado `No aplica` para la exención;
 * SOAT no lo tiene y la exención se representa con el interruptor de la compañía.
 */
export function decidir(f: FilaCompuerta): Veredicto {
  let soatResuelto: boolean;
  let soatDetalle: string;
  // Autogestiona, salvo que este SOAT se desbloqueara a mano: entonces existe registro y hay que
  // resolverlo como cualquier otro, o la compuerta abriría sin el soporte que se pidió (HU #11021).
  if (f.soatAutogestionable && !f.soatExcepcion) {
    soatResuelto = true;
    soatDetalle = 'La compañía autogestiona su SOAT';
  } else if (!f.soatEstado) {
    soatResuelto = false;
    soatDetalle = 'El trámite aún no tiene registro de SOAT';
  } else if (f.soatEstado === EstadoSoat.PAGADO) {
    soatResuelto = true;
    soatDetalle = 'SOAT pagado con factura validada';
  } else {
    soatResuelto = false;
    soatDetalle = `SOAT en estado "${f.soatEstado}"`;
  }

  // La exención de impuestos ya no es un estado: si FLITO gestiona (compañía no autogestiona +
  // organismo requiere_gestion) el sync crea el registro; si es autogestionado, NO hay registro. Así,
  // "sin registro" = exento (resuelto), y con registro sólo resuelve cuando está Pagado.
  let impuestosResueltos: boolean;
  let impuestosDetalle: string;
  // Épica #14713 (decisión 1 del humano): un `pendiente` que «No aplica» (servicio público, moto ≤125 cc) queda en
  // `pendiente` para siempre —la condición no se persiste— y cuenta como RESUELTO. `verificar` y `sin_factura`, no.
  const noAplica = impuestoNoAplica(f.impuestoEstado, f);
  if (!f.impuestoEstado) {
    impuestosResueltos = true;
    impuestosDetalle = f.impuestosAutogestionable
      ? 'La compañía autogestiona sus impuestos'
      : 'El organismo autogestiona sus impuestos';
  } else if (noAplica) {
    impuestosResueltos = true;
    impuestosDetalle = noAplica;
  } else if (f.impuestoEstado === EstadoImpuesto.PAGADO) {
    impuestosResueltos = true;
    impuestosDetalle = f.impuestoMarcadoPorDiferencia
      ? 'Impuesto pagado, marcado para revisión por diferencia de valor'
      : 'Impuesto pagado y conciliado';
  } else {
    impuestosResueltos = false;
    impuestosDetalle = `Impuesto en estado "${f.impuestoEstado}"`;
  }

  return {
    soatResuelto,
    soatDetalle,
    impuestosResueltos,
    impuestosDetalle,
    valorSoat: f.soatEstado === EstadoSoat.PAGADO && f.soatValorPagado !== null ? Number(f.soatValorPagado) : null,
    valorImpuesto: f.impuestoEstado === EstadoImpuesto.PAGADO && f.impuestoValorPagado !== null ? Number(f.impuestoValorPagado) : null,
    fechaExpedicionSoat: leer(f.soatExtraccion, CampoSoat.FECHA_EXPEDICION),
    vigenciaDesdeSoat: leer(f.soatExtraccion, CampoSoat.VIGENCIA_DESDE),
    vigenciaHastaSoat: leer(f.soatExtraccion, CampoSoat.VIGENCIA_HASTA),
    fechaExpedicionImpuesto: leer(f.impuestoExtraccion, CampoImpuesto.FECHA_PAGO),
    habilitado: soatResuelto && impuestosResueltos && f.estadoTramite === EstadoTramiteFlito.ASIGNADO,
  };
}

/**
 * Épica #14782 §1: el trámite tiene al menos un concepto que FLITO gestiona. SOAT: hay registro y la compañía no
 * autogestiona, o el registro nació por desbloqueo excepcional (HU #11021). Impuesto: existe la fila (el sync solo la
 * crea si FLITO gestiona, o por excepción, HU #10980). Espejo de `TIENE_CONCEPTO_FLITO`.
 */
export function tieneConceptoFlito(f: Pick<FilaCompuerta, 'soatRegistroId' | 'soatAutogestionable' | 'soatExcepcion' | 'impuestoRegistroId'>): boolean {
  const soat = !!f.soatRegistroId && (!f.soatAutogestionable || !!f.soatExcepcion);
  return soat || !!f.impuestoRegistroId;
}

const esFlitEstadoAsignado = (flitEstado: string | null | undefined): boolean =>
  (flitEstado ?? '').trim().toLowerCase() === 'asignado';

/**
 * Bug #15143 (enmienda al ADR-0057 §1): el concepto SOAT no frena la entrada al lote. Autogestionado sin excepción
 * no cuenta; en lo demás basta `solicitado` o `pagado` (antes, solo `pagado`). Espejo de `SOAT_LISTO_PARA_LOTE`.
 */
function soatListoParaLote(f: FilaCompuerta): boolean {
  if (f.soatAutogestionable && !f.soatExcepcion) return true;
  return f.soatEstado === EstadoSoat.SOLICITADO || f.soatEstado === EstadoSoat.PAGADO;
}

/**
 * Bug #15143: el concepto impuesto no frena la entrada al lote si no hay fila (`estado` nulo), está `solicitado` o
 * `pagado`, o está `pendiente` con condición «No aplica» (Épica #14713). `pendiente` con otra condición, `con_novedad`
 * y `descartado` sí frenan. Espejo de `IMPUESTO_LISTO_PARA_LOTE`.
 */
function impuestoListoParaLote(f: FilaCompuerta): boolean {
  if (!f.impuestoEstado) return true;
  if (f.impuestoEstado === EstadoImpuesto.SOLICITADO || f.impuestoEstado === EstadoImpuesto.PAGADO) return true;
  return f.impuestoEstado === EstadoImpuesto.PENDIENTE && !!impuestoNoAplica(f.impuestoEstado, f);
}

/**
 * Épica #14782 §1 (+ R1, Bug #15143): motivo único de entrada al lote, con la precedencia de `MOTIVO_LOTE` (SQL).
 * `elegible` = entra. Desbloquear solo la logística no cuenta: hace falta al menos un concepto FLITO y que cada
 * concepto que FLITO gestiona esté solicitado o pagado. `soat_pendiente` / `impuesto_pendiente` = «falta solicitar».
 */
export function motivoLote(f: FilaCompuerta): MotivoLote {
  if (!f.idFlit2) return 'no_flit2';
  if (f.estadoTramite !== EstadoTramiteFlito.ASIGNADO || f.retenido) return 'no_asignado';
  if (!esFlitEstadoAsignado(f.flitEstado)) return 'flit2_no_asignado';
  if (f.enLoteAbierto) return 'en_lote_abierto';
  if (f.companiaId == null || !tieneConceptoFlito(f)) return 'sin_concepto_flito';
  if (!soatListoParaLote(f)) return 'soat_pendiente';
  if (!impuestoListoParaLote(f)) return 'impuesto_pendiente';
  return 'elegible';
}

/**
 * Épica #14782: el trámite entra al lote «entregado» para FLIT 2. Revalidación en TS de `ELEGIBLE_LOTE`. Bug #15143:
 * ya no pasa por `decidir().habilitado` (exige pagado): `motivoLote()` ya verifica el estado `asignado`.
 */
export function elegibleParaLote(f: FilaCompuerta): boolean {
  return motivoLote(f) === 'elegible';
}

/**
 * Reemplazo de los `@OnEvent('soat.pagado'|'impuestos.pagado'|'impuestos.no_aplica')` por llamada
 * directa (§4.4): SOAT/Impuestos invocan esto tras resolver una condición. No entrega nada — solo deja
 * constancia (actor sistema) de que la compuerta quedó habilitada. Épica #14782: el trámite entra al lote para
 * FLIT 2, que es quien aplica el cambio a Entregado. Sin efecto funcional (la generación del lote revalida igual).
 */
export async function registrarHabilitaciones(carga: { soatId?: string; tramiteId?: string }, exec: Tx | typeof db = db): Promise<void> {
  if (!carga.tramiteId && !carga.soatId) return;
  const cond = carga.tramiteId
    ? eq(flitoTramites.id, carga.tramiteId)
    : eq(flitoTramites.soatId, carga.soatId!);
  const rows = await proyeccionCompuerta()
    .where(and(eq(flitoTramites.estado, EstadoTramiteFlito.ASIGNADO), isNotNull(flitoTramites.companiaId), cond));

  for (const f of rows) {
    const veredicto = decidir(f);
    if (!veredicto.habilitado) continue;
    await exec.insert(auditLogs).values({
      userId: null, userEmail: 'sistema', action: 'update', resource: 'flito_tramite', resourceId: f.tramiteId,
      detail: `Compuerta habilitada. FLIT ${f.idFlit}. SOAT: ${veredicto.soatDetalle}. Impuestos: ${veredicto.impuestosDetalle}. ` +
        'Entra al lote para FLIT 2.',
    });
  }
}
